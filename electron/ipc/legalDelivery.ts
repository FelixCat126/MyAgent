import { app, ipcMain } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PDFDocument } from 'pdf-lib';
import type { FileInfo } from '../../src/types/message';
import type { RuntimeTask, TaskKind } from '../../src/features/runtime/api';
import type { LegalIntakeCheckpoint, LegalIntakeResult, LegalSourceDocument } from '../../src/features/legalIntake/types';
import type { LegalDeliveryArtifact, LegalDeliveryManifest, LegalDeliveryRecord, LegalDeliveryRequest, LegalDeliveryResult } from '../../src/features/legalDelivery/types';
import { fingerprintLegalIntakeResult } from '../../src/features/legalDelivery/fingerprint';
import { legalDeliveryReadiness } from '../../professional-packages/lawyer-cn/src/legalDelivery/readiness';
import type { LegalIntakeResult as PackLegalIntakeResult } from '../../professional-packages/lawyer-cn/src/legalIntake/types';
import { assertEntitlementEnabled } from './entitlement';
import { documentBuffer, safeBaseName } from '../utils/documentBuffer';
import { matterMarkdown } from './legalIntake';
import { assembleLegalDeliveryPdf } from '../legal-delivery/pdfAssembly';
import { createLegalDeliveryArchive, hashFileSha256 } from '../legal-delivery/archive';
import { getRuntimeLedger, notifyRuntimeChanged, registerRuntimeTaskCanceller, registerRuntimeTaskExecutor } from '../workbench-runtime';

export const LEGAL_DELIVERY_TASK_KIND = 'legal-delivery' as TaskKind;
const controllers = new Map<string, AbortController>();

interface DeliveryCheckpoint {
  version: 1;
  sourceTaskId: string;
  sourceFingerprint: string;
  generationId: string;
}

interface HearingTaskResult {
  sourceTaskId: string;
  sourceFingerprint: string;
  files: FileInfo[];
}

function currentHearingTask(ledger: Awaited<ReturnType<typeof getRuntimeLedger>>, sourceTaskId: string, sourceFingerprint: string): RuntimeTask | undefined {
  return ledger.state.tasks.filter((task) => task.kind === 'legal-hearing' && task.status === 'completed' && task.parentTaskId === sourceTaskId)
    .filter((task) => (task.result as HearingTaskResult | undefined)?.sourceFingerprint === sourceFingerprint)
    .sort((left, right) => right.updatedAt - left.updatedAt)[0];
}

function throwIfCancelled(signal: AbortSignal): void {
  if (signal.aborted) throw signal.reason instanceof Error ? signal.reason : new Error('交付包生成已取消');
}

function mimeFor(name: string): string {
  const extension = path.extname(name).toLowerCase();
  return extension === '.pdf' ? 'application/pdf'
    : extension === '.zip' ? 'application/zip'
      : extension === '.json' ? 'application/json'
        : extension === '.md' ? 'text/markdown'
          : extension === '.docx' ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
            : extension === '.xlsx' ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
              : extension === '.png' ? 'image/png'
                : extension === '.jpg' || extension === '.jpeg' ? 'image/jpeg' : 'application/octet-stream';
}

async function fileInfo(filePath: string, name = path.basename(filePath)): Promise<FileInfo> {
  const stat = await fs.stat(filePath);
  return { name, path: filePath, type: mimeFor(name), size: stat.size };
}

async function copyExclusive(source: string, destination: string): Promise<void> {
  await fs.mkdir(path.dirname(destination), { recursive: true });
  await fs.copyFile(source, destination, fs.constants.COPYFILE_EXCL);
}

async function writeExclusive(destination: string, data: Uint8Array | string): Promise<void> {
  await fs.mkdir(path.dirname(destination), { recursive: true });
  await fs.writeFile(destination, data, { flag: 'wx', mode: 0o600 });
}

async function listRelativeFiles(root: string): Promise<string[]> {
  const output: string[] = [];
  const walk = async (directory: string) => {
    const entries = await fs.readdir(directory, { withFileTypes: true });
    entries.sort((left, right) => left.name.localeCompare(right.name));
    for (const entry of entries) {
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) await walk(absolute);
      else if (entry.isFile()) output.push(path.relative(root, absolute).split(path.sep).join('/'));
    }
  };
  await walk(root);
  return output;
}

async function publishDirectory(staging: string, final: string): Promise<void> {
  await fs.mkdir(final, { recursive: false, mode: 0o700 });
  for (const relative of await listRelativeFiles(staging)) {
    const destination = path.join(final, relative);
    await fs.mkdir(path.dirname(destination), { recursive: true });
    await fs.link(path.join(staging, relative), destination);
  }
}

function materialName(source: LegalSourceDocument, index: number): string {
  const original = safeBaseName(source.name);
  const extension = path.extname(original) || path.extname(source.path);
  const base = safeBaseName(original.slice(0, original.length - (path.extname(original).length || 0)));
  return `${String(index + 1).padStart(2, '0')}-${base}${extension}`;
}

async function imagePdf(source: LegalSourceDocument): Promise<Uint8Array> {
  const bytes = await fs.readFile(source.path);
  const document = await PDFDocument.create();
  const extension = path.extname(source.path).toLowerCase();
  const image = extension === '.png' ? await document.embedPng(bytes) : await document.embedJpg(bytes);
  const page = document.addPage([595.28, 841.89]);
  const margin = 28;
  const scale = Math.min((page.getWidth() - margin * 2) / image.width, (page.getHeight() - margin * 2) / image.height, 1);
  const width = image.width * scale, height = image.height * scale;
  page.drawImage(image, { x: (page.getWidth() - width) / 2, y: (page.getHeight() - height) / 2, width, height });
  return document.save();
}

async function executeLegalDeliveryTask(task: RuntimeTask): Promise<void> {
  const ledger = await getRuntimeLedger();
  const checkpoint = task.checkpoint as unknown as DeliveryCheckpoint;
  const controller = new AbortController();
  controllers.set(task.id, controller);
  let staging = '';
  let final = '';
  try {
    await assertEntitlementEnabled('legal.intake');
    const sourceTask = ledger.task(checkpoint.sourceTaskId);
    const sourceCheckpoint = sourceTask.checkpoint as unknown as LegalIntakeCheckpoint;
    const result = sourceTask.result as LegalIntakeResult;
    if (!result?.matter || !sourceCheckpoint?.outputDirectory) throw new Error('来源案件成果不完整');
    if (fingerprintLegalIntakeResult(result) !== checkpoint.sourceFingerprint) throw new Error('来源案件已变化，请基于最新修订重新生成工作包');
    const readiness = legalDeliveryReadiness(result as unknown as PackLegalIntakeResult);
    const hearingTask = currentHearingTask(ledger, sourceTask.id, checkpoint.sourceFingerprint);
    const root = process.env.MYAGENT_TEST_MODE === '1' && sourceCheckpoint.request.outputDirectory
      ? path.join(sourceCheckpoint.outputDirectory, 'deliveries')
      : path.join(app.getPath('documents'), 'MyAgent', 'LegalDelivery', sourceTask.workspaceId ?? sourceTask.id);
    staging = path.join(root, `.staging-${checkpoint.generationId}`);
    final = path.join(root, checkpoint.generationId);
    await fs.mkdir(root, { recursive: true });
    await fs.mkdir(staging, { recursive: false, mode: 0o700 });

    const artifacts = new Map<string, LegalDeliveryArtifact['kind']>();
    const sources = result.matter.sources.filter((source) => !source.duplicateOf);
    for (let index = 0; index < sources.length; index += 1) {
      throwIfCancelled(controller.signal);
      const source = sources[index];
      const relative = `01-材料/${materialName(source, index)}`;
      await copyExclusive(source.path, path.join(staging, relative));
      artifacts.set(relative, 'source-material');
    }
    for (const file of result.artifacts) {
      throwIfCancelled(controller.signal);
      const relative = `02-成果/${safeBaseName(file.name)}`;
      await copyExclusive(file.path, path.join(staging, relative));
      artifacts.set(relative, 'work-product');
    }

    if (hearingTask) {
      for (const file of (hearingTask.result as HearingTaskResult).files) {
        throwIfCancelled(controller.signal);
        const relative = `05-开庭准备/${safeBaseName(file.name)}`;
        await copyExclusive(file.path, path.join(staging, relative));
        artifacts.set(relative, 'work-product');
      }
    }

    const readingRelative = '03-阅读版/案件工作底稿（阅读版）.pdf';
    const readingMarkdown = `# 阅读版说明\n\n本文件用于合并阅读和检索，不替代原始 DOCX、XLSX 或证据原件，也不宣称与官方 Word 模板版式一致。\n\n${matterMarkdown(result).replace(/<br\s*\/?\s*>/gi, '；')}`;
    const readingBytes = await documentBuffer({ format: 'pdf', content: readingMarkdown, defaultBaseName: '案件工作底稿（阅读版）' }, controller.signal, { pdfFooter: false });
    await writeExclusive(path.join(staging, readingRelative), readingBytes);
    artifacts.set(readingRelative, 'reading-copy');

    const parts: Array<{ title: string; data: Uint8Array }> = [{ title: '案件工作底稿（阅读版）', data: readingBytes }];
    for (const source of sources) {
      throwIfCancelled(controller.signal);
      const extension = path.extname(source.path).toLowerCase();
      if (extension === '.pdf') parts.push({ title: source.name, data: await fs.readFile(source.path) });
      else if (['.png', '.jpg', '.jpeg'].includes(extension)) parts.push({ title: source.name, data: await imagePdf(source) });
    }
    const assembled = await assembleLegalDeliveryPdf(parts);
    const assemblyRelative = '04-汇编/案件材料汇编.pdf';
    await writeExclusive(path.join(staging, assemblyRelative), assembled.bytes);
    artifacts.set(assemblyRelative, 'assembly');

    const checklist = ['# 交付清单（工作草稿）', '', `案件：${result.matter.title}`, `版本：v${result.revision ?? 1}`, `来源指纹：${checkpoint.sourceFingerprint}`, '交付模式：draft；未决复核或待核验依据不会被视为正式完成。', '', '## 汇编页码', ...assembled.parts.map((part) => `- ${part.title}：第 ${part.startPage}–${part.endPage} 页，共 ${part.pageCount} 页`), '', '## 边界', '- 阅读版仅用于检索和合并阅读，不替代原始工作成果或证据原件。', ...(result.rejectedSources?.length ? [`- ${result.rejectedSources.length} 份材料未能解析，详见统一复核。`] : []), '- 未决复核事项不会因生成交付包而自动批准。'].join('\n');
    await writeExclusive(path.join(staging, '交付清单.md'), checklist);
    artifacts.set('交付清单.md', 'manifest');
    throwIfCancelled(controller.signal);
    await publishDirectory(staging, final);

    const manifestArtifacts: LegalDeliveryArtifact[] = [];
    for (const [relativePath, kind] of artifacts) {
      const absolute = path.join(final, relativePath);
      const hash = await hashFileSha256(absolute);
      const part = relativePath === assemblyRelative ? undefined : assembled.parts.find((item) => item.title === (relativePath === readingRelative ? '案件工作底稿（阅读版）' : sources.find((source) => relativePath.endsWith(safeBaseName(source.name)))?.name));
      manifestArtifacts.push({
        id: `${checkpoint.generationId}:${relativePath}`,
        kind,
        relativePath,
        sha256: hash.sha256,
        ...(await fileInfo(absolute)),
        ...(relativePath === assemblyRelative ? { pageCount: assembled.pageCount } : part ? { pageCount: part.pageCount, startPage: part.startPage, endPage: part.endPage } : {}),
      });
    }
    const manifest: LegalDeliveryManifest = {
      schemaVersion: 1,
      generationId: checkpoint.generationId,
      ...(sourceTask.workspaceId ? { matterId: sourceTask.workspaceId } : {}),
      sourceTaskId: sourceTask.id,
      lineageId: result.lineageId ?? sourceTask.id,
      revision: result.revision ?? 1,
      createdAt: Date.now(),
      sourceFingerprint: checkpoint.sourceFingerprint,
      ...(hearingTask ? { hearingTaskId: hearingTask.id } : {}),
      generatorVersion: 'legal-delivery-1.7.0',
      mode: 'draft',
      testDraft: false,
      readyForFinalDelivery: readiness.readyForFinalDelivery,
      artifacts: manifestArtifacts,
      warnings: ['工作草稿不得冒充正式交付；阅读版不替代原始工作成果或证据原件', ...(result.rejectedSources?.length ? [`${result.rejectedSources.length} 份材料未能解析，详见统一复核`] : [])],
    };
    const manifestPath = path.join(final, 'manifest.json');
    await writeExclusive(manifestPath, JSON.stringify(manifest, null, 2));
    const archivePath = path.join(final, `${safeBaseName(result.matter.title)}-v${result.revision ?? 1}-交付工作包.zip`);
    await createLegalDeliveryArchive({
      targetPath: archivePath,
      files: [...artifacts.keys(), 'manifest.json'].map((relative) => ({ path: relative, sourcePath: path.join(final, relative) })),
    });
    const archiveInfo = await fileInfo(archivePath);
    const assemblyInfo = await fileInfo(path.join(final, assemblyRelative));
    const record: LegalDeliveryRecord = {
      published: true,
      generationId: checkpoint.generationId,
      sourceTaskId: sourceTask.id,
      lineageId: manifest.lineageId,
      revision: manifest.revision,
      createdAt: manifest.createdAt,
      sourceFingerprint: manifest.sourceFingerprint,
      mode: 'draft',
      testDraft: false,
      readyForFinalDelivery: readiness.readyForFinalDelivery,
      ...(hearingTask ? { hearingTaskId: hearingTask.id } : {}),
      directory: final,
      manifestPath,
      archive: archiveInfo,
      assembly: assemblyInfo,
      artifactCount: manifestArtifacts.length,
    };
    await ledger.updateCompletedLegalTask(sourceTask.id, (current) => {
      const currentResult = current.result as LegalIntakeResult;
      if (fingerprintLegalIntakeResult(currentResult) !== checkpoint.sourceFingerprint) throw new Error('来源案件已变化，请基于最新修订重新生成工作包');
      const currentCheckpoint = current.checkpoint as unknown as LegalIntakeCheckpoint;
      const deliveries = [...(currentCheckpoint.deliveries ?? currentResult.deliveries ?? []).filter((item) => item.generationId !== record.generationId), record];
      currentCheckpoint.deliveries = deliveries;
      currentCheckpoint.sourceFingerprint = checkpoint.sourceFingerprint;
      current.result = { ...currentResult, sourceFingerprint: checkpoint.sourceFingerprint, deliveries };
    });
    await ledger.finish(task.id, { manifest, record } satisfies LegalDeliveryResult);
    notifyRuntimeChanged();
  } catch (error) {
    if (final) await fs.rm(final, { recursive: true, force: true }).catch(() => undefined);
    if ((error as Error & { code?: string }).code === 'ENTITLEMENT_REQUIRED') await ledger.awaitAction(task.id);
    else await ledger.finish(task.id, undefined, error instanceof Error ? error.message : String(error));
    notifyRuntimeChanged();
  } finally {
    if (staging) await fs.rm(staging, { recursive: true, force: true }).catch(() => undefined);
    controllers.delete(task.id);
  }
}

registerRuntimeTaskExecutor(LEGAL_DELIVERY_TASK_KIND, executeLegalDeliveryTask);
registerRuntimeTaskCanceller(LEGAL_DELIVERY_TASK_KIND, (task) => { controllers.get(task.id)?.abort(new Error('交付包生成已取消')); });

export async function startLegalDelivery(input: LegalDeliveryRequest): Promise<{ ok: true; taskId: string }> {
  await assertEntitlementEnabled('legal.intake');
  const ledger = await getRuntimeLedger();
  const sourceTask = ledger.task(input.taskId);
  if (!['legal-intake', 'legal-intake-revision'].includes(sourceTask.kind) || sourceTask.status !== 'completed') throw new Error('只能为已完成材料受理版本生成交付包');
  const result = sourceTask.result as LegalIntakeResult;
  const sourceFingerprint = fingerprintLegalIntakeResult(result);
  const hearingTask = currentHearingTask(ledger, sourceTask.id, sourceFingerprint);
  const task = await ledger.create({
    title: `${result.matter.title} · 一键交付 v${result.revision ?? 1}`,
    kind: LEGAL_DELIVERY_TASK_KIND,
    ...(sourceTask.workspaceId ? { workspaceId: sourceTask.workspaceId } : {}),
    parentTaskId: sourceTask.id,
    idempotencyKey: `legal-delivery:${sourceTask.id}:${sourceFingerprint}:${hearingTask?.id ?? 'no-hearing'}`,
    checkpoint: { version: 1, sourceTaskId: sourceTask.id, sourceFingerprint, generationId: randomUUID() } satisfies DeliveryCheckpoint,
  });
  if (task.status !== 'queued') {
    if (['failed', 'cancelled', 'interrupted', 'awaiting_action'].includes(task.status)) throw new Error('相同交付任务已存在，请从任务中心继续原任务');
    return { ok: true, taskId: task.id };
  }
  const running = await ledger.start(task.id);
  notifyRuntimeChanged();
  void executeLegalDeliveryTask(running);
  return { ok: true, taskId: task.id };
}

ipcMain.handle('legal-delivery:run', async (_event, input: LegalDeliveryRequest) => {
  try { return await startLegalDelivery(input); }
  catch (error) { return { ok: false as const, error: error instanceof Error ? error.message : String(error) }; }
});
