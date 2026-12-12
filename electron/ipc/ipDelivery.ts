import { ipcMain } from 'electron';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { RuntimeTask, TaskKind } from '../../src/features/runtime/api';
import {
  IP_CN_GENERATOR_VERSION,
  IP_DELIVERY_RUN_CHANNEL,
  type IpDeliveryArtifact,
  type IpDeliveryFile,
  type IpDeliveryManifest,
  type IpDeliveryRecord,
  type IpDeliveryResult,
  type IpDeliveryRunInput,
  type IpMaterialRecord,
  type IpReviewResult,
  type IpTaskStartResult,
} from '../../src/features/ipCn/api';
import { assertEntitlementEnabled } from './entitlement';
import { fingerprintIpReviewResult, type IpReviewCheckpoint } from './ipReview';
import { getRuntimeLedger, notifyRuntimeChanged, registerRuntimeTaskCanceller, registerRuntimeTaskExecutor } from '../workbench-runtime';
import { archivePathFor, createIpDeliveryArchive, verifyIpDeliveryArchive } from '../ip-delivery/archive';
import { fileInfo, hashFile, listRelativeFiles, publishDirectory, sha256, writeExclusiveOrSame } from '../ip-delivery/files';
import { renderIpReviewDocx, renderIpReviewPdf } from '../ip-delivery/render';

export const IP_DELIVERY_TASK_KIND = 'ip-delivery' as TaskKind;
const controllers = new Map<string, AbortController>();

interface IpDeliveryCheckpoint {
  version: 1;
  reviewTaskId: string;
  sourceFingerprint: string;
  lineageId: string;
  revision: number;
  kind: IpReviewResult['kind'];
  generationId: string;
  createdAt: number;
  stagingDirectory: string;
  outputDirectory: string;
  archivePath: string;
  copiedMaterials: string[];
  renderedArtifacts: string[];
  completedResult?: IpDeliveryResult;
}

function names(kind: IpReviewResult['kind']): { docx: string; pdf: string; json: string } {
  const base = kind === 'patent' ? '专利权利要求对照表' : kind === 'trademark' ? '商标材料对比表' : '作品证据时间线';
  return { docx: `${base}.docx`, pdf: `${base}.pdf`, json: `${base}.json` };
}

function throwIfCancelled(signal: AbortSignal): void {
  if (signal.aborted) throw signal.reason instanceof Error ? signal.reason : new Error('知识产权交付已取消');
}

async function deliveryFile(filePath: string): Promise<IpDeliveryFile> {
  return { ...await fileInfo(filePath), ...(await hashFile(filePath)) };
}

async function validateCompletedDelivery(result: IpDeliveryResult): Promise<void> {
  for (const file of [result.record.docx, result.record.pdf, result.record.json, result.record.archive]) {
    const actual = await hashFile(file.path);
    if (actual.sha256 !== file.sha256 || actual.size !== file.size) throw new Error(`交付文件哈希变化：${file.path}`);
  }
  verifyIpDeliveryArchive(await fs.readFile(result.record.archive.path));
}

async function ensureRendered(
  checkpoint: IpDeliveryCheckpoint,
  relativePath: string,
  render: () => Promise<Uint8Array>,
  save: () => Promise<void>,
): Promise<void> {
  const destination = path.join(checkpoint.stagingDirectory, relativePath);
  const exists = await fs.stat(destination).then((stat) => stat.isFile() && stat.size > 0).catch((error) => {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  });
  if (!exists) await writeExclusiveOrSame(destination, await render());
  if (!checkpoint.renderedArtifacts.includes(relativePath)) checkpoint.renderedArtifacts.push(relativePath);
  await save();
}

export async function executeIpDeliveryTask(task: RuntimeTask): Promise<void> {
  if (controllers.has(task.id)) return;
  const ledger = await getRuntimeLedger();
  const checkpoint = task.checkpoint as unknown as IpDeliveryCheckpoint;
  if (!checkpoint || checkpoint.version !== 1) throw new Error('知识产权交付检查点不完整');
  const controller = new AbortController();
  controllers.set(task.id, controller);
  const save = async (): Promise<void> => {
    await ledger.checkpoint(task.id, checkpoint as unknown as Record<string, unknown>);
    notifyRuntimeChanged();
  };
  try {
    await assertEntitlementEnabled('ip-cn');
    if (checkpoint.completedResult) {
      await validateCompletedDelivery(checkpoint.completedResult);
      await ledger.finish(task.id, checkpoint.completedResult);
      notifyRuntimeChanged();
      return;
    }
    const sourceTask = ledger.task(checkpoint.reviewTaskId);
    if (sourceTask.kind !== 'ip-review' || sourceTask.status !== 'completed') throw new Error('来源知识产权核查未完成');
    const review = sourceTask.result as IpReviewResult | undefined;
    if (!review || fingerprintIpReviewResult(review) !== checkpoint.sourceFingerprint) {
      throw new Error('来源核查版本或哈希已变化，请基于最新 revision 重新交付');
    }
    throwIfCancelled(controller.signal);
    await fs.mkdir(checkpoint.stagingDirectory, { recursive: true, mode: 0o700 });
    const copied: IpMaterialRecord[] = [];
    for (const source of review.sources) {
      throwIfCancelled(controller.signal);
      const actual = await hashFile(source.path);
      if (actual.sha256 !== source.sha256 || actual.size !== source.size) throw new Error(`来源冻结材料哈希变化：${source.path}`);
      const destination = path.join(checkpoint.stagingDirectory, source.relativePath);
      await writeExclusiveOrSame(destination, await fs.readFile(source.path));
      copied.push({ ...source, path: destination });
      if (!checkpoint.copiedMaterials.includes(source.sourceId)) checkpoint.copiedMaterials.push(source.sourceId);
      await save();
    }

    const outputNames = names(review.kind);
    await ensureRendered(checkpoint, outputNames.docx, () => renderIpReviewDocx(review), save);
    throwIfCancelled(controller.signal);
    await ensureRendered(checkpoint, outputNames.pdf, () => renderIpReviewPdf(review, controller.signal), save);
    throwIfCancelled(controller.signal);
    const sourceCheckpoint = sourceTask.checkpoint as unknown as IpReviewCheckpoint;
    const deliveryJson = {
      schemaVersion: 1,
      generatorVersion: IP_CN_GENERATOR_VERSION,
      title: sourceCheckpoint.request.title,
      kind: review.kind,
      generationId: checkpoint.generationId,
      reviewTaskId: sourceTask.id,
      lineageId: review.lineageId,
      revision: review.revision,
      createdAt: checkpoint.createdAt,
      sourceFingerprint: checkpoint.sourceFingerprint,
      input: review.input,
      result: review.result,
      qa: review.qa,
      sources: copied.map((source) => ({ ...source, path: path.join(checkpoint.outputDirectory, source.relativePath) })),
      disclaimer: '未定位不等于未具备；分类版本和日期精度原样保留；不生成侵权、无效、近似、混淆或权属结论。',
    };
    await ensureRendered(checkpoint, outputNames.json, async () => Buffer.from(`${JSON.stringify(deliveryJson, null, 2)}\n`, 'utf8'), save);
    throwIfCancelled(controller.signal);
    await publishDirectory(checkpoint.stagingDirectory, checkpoint.outputDirectory);

    const artifacts: IpDeliveryArtifact[] = [];
    for (const relativePath of await listRelativeFiles(checkpoint.outputDirectory)) {
      if (relativePath === 'manifest.json' || relativePath === path.basename(checkpoint.archivePath)) continue;
      const absolute = path.join(checkpoint.outputDirectory, relativePath);
      const hash = await hashFile(absolute);
      const source = copied.find((item) => item.relativePath === relativePath);
      const kind = source ? 'source-material' : relativePath.endsWith('.docx') ? 'docx' : relativePath.endsWith('.pdf') ? 'pdf' : 'json';
      artifacts.push({
        id: `${checkpoint.generationId}:${relativePath}`,
        kind,
        relativePath,
        mimeType: (await fileInfo(absolute)).type,
        ...hash,
        ...(source ? { sourceId: source.sourceId } : {}),
      });
    }
    const publishedSources = copied.map((source) => ({ ...source, path: path.join(checkpoint.outputDirectory, source.relativePath) }));
    const manifest: IpDeliveryManifest = {
      schemaVersion: 1,
      generatorVersion: IP_CN_GENERATOR_VERSION,
      kind: review.kind,
      generationId: checkpoint.generationId,
      reviewTaskId: sourceTask.id,
      lineageId: review.lineageId,
      revision: review.revision,
      createdAt: checkpoint.createdAt,
      sourceFingerprint: checkpoint.sourceFingerprint,
      artifacts,
      sources: publishedSources,
      warnings: review.qa.warnings,
      issues: review.qa.issues,
      disclaimer: '仅交付确定性来源核查成果，不构成侵权、无效、近似、混淆或权属结论。',
    };
    const manifestPath = path.join(checkpoint.outputDirectory, 'manifest.json');
    await writeExclusiveOrSame(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    throwIfCancelled(controller.signal);
    const archiveFiles = (await listRelativeFiles(checkpoint.outputDirectory))
      .filter((relativePath) => relativePath !== path.basename(checkpoint.archivePath))
      .map((relativePath) => ({
        relativePath,
        sourcePath: path.join(checkpoint.outputDirectory, relativePath),
        ...(relativePath === 'manifest.json' ? {} : { sha256: artifacts.find((item) => item.relativePath === relativePath)?.sha256 }),
      }));
    await createIpDeliveryArchive(checkpoint.archivePath, archiveFiles);
    const record: IpDeliveryRecord = {
      generationId: checkpoint.generationId,
      reviewTaskId: sourceTask.id,
      lineageId: review.lineageId,
      revision: review.revision,
      createdAt: checkpoint.createdAt,
      directory: checkpoint.outputDirectory,
      manifestPath,
      docx: await deliveryFile(path.join(checkpoint.outputDirectory, outputNames.docx)),
      pdf: await deliveryFile(path.join(checkpoint.outputDirectory, outputNames.pdf)),
      json: await deliveryFile(path.join(checkpoint.outputDirectory, outputNames.json)),
      archive: await deliveryFile(checkpoint.archivePath),
      artifactCount: artifacts.length,
    };
    const result: IpDeliveryResult = { manifest, record };
    checkpoint.completedResult = result;
    await save();
    await ledger.finish(task.id, result);
    notifyRuntimeChanged();
  } catch (error) {
    if (controller.signal.aborted || ledger.task(task.id).status === 'cancelled') {
      if (ledger.task(task.id).status !== 'cancelled') await ledger.cancel(task.id);
    } else if ((error as Error & { code?: string }).code === 'ENTITLEMENT_REQUIRED') {
      task.error = error instanceof Error ? error.message : String(error);
      await ledger.awaitAction(task.id);
    } else await ledger.finish(task.id, undefined, error instanceof Error ? error.message : String(error));
    notifyRuntimeChanged();
  } finally {
    controllers.delete(task.id);
    if (ledger.task(task.id).status === 'completed') await fs.rm(checkpoint.stagingDirectory, { recursive: true, force: true }).catch(() => undefined);
  }
}

registerRuntimeTaskExecutor(IP_DELIVERY_TASK_KIND, executeIpDeliveryTask);
registerRuntimeTaskCanceller(IP_DELIVERY_TASK_KIND, (task) => {
  controllers.get(task.id)?.abort(new Error('知识产权交付已取消'));
});

export async function ipDeliveryRun(input: IpDeliveryRunInput): Promise<{ ok: true; taskId: string }> {
  if (!input || typeof input.taskId !== 'string' || !input.taskId) throw new Error('缺少来源核查任务');
  if (input.outputDirectory !== undefined && (!input.outputDirectory.trim() || !path.isAbsolute(input.outputDirectory))) throw new Error('交付目录必须是绝对路径');
  await assertEntitlementEnabled('ip-cn');
  const ledger = await getRuntimeLedger();
  const sourceTask = ledger.task(input.taskId);
  if (sourceTask.kind !== 'ip-review' || sourceTask.status !== 'completed') throw new Error('只能交付已完成的知识产权核查版本');
  const review = sourceTask.result as IpReviewResult | undefined;
  if (!review) throw new Error('来源核查结果不完整');
  const sourceFingerprint = fingerprintIpReviewResult(review);
  const generationId = randomUUID();
  const root = input.outputDirectory ? path.resolve(input.outputDirectory) : path.join(review.directory, 'deliveries');
  const outputDirectory = path.join(root, generationId);
  const checkpoint: IpDeliveryCheckpoint = {
    version: 1,
    reviewTaskId: sourceTask.id,
    sourceFingerprint,
    lineageId: review.lineageId,
    revision: review.revision,
    kind: review.kind,
    generationId,
    createdAt: Date.now(),
    stagingDirectory: path.join(root, `.staging-${generationId}`),
    outputDirectory,
    archivePath: archivePathFor(outputDirectory),
    copiedMaterials: [],
    renderedArtifacts: [],
  };
  const task = await ledger.create({
    title: `知识产权交付 · v${review.revision}`,
    kind: IP_DELIVERY_TASK_KIND,
    ...(sourceTask.workspaceId ? { workspaceId: sourceTask.workspaceId } : {}),
    parentTaskId: sourceTask.id,
    idempotencyKey: `ip-delivery:${sourceTask.id}:${sourceFingerprint}:${IP_CN_GENERATOR_VERSION}:${sha256(root)}`,
    checkpoint: checkpoint as unknown as Record<string, unknown>,
  });
  if (task.status === 'queued') {
    const running = await ledger.start(task.id);
    notifyRuntimeChanged();
    void executeIpDeliveryTask(running);
  }
  return { ok: true, taskId: task.id };
}

ipcMain.handle(IP_DELIVERY_RUN_CHANNEL, async (_event, input: IpDeliveryRunInput): Promise<IpTaskStartResult> => {
  try { return await ipDeliveryRun(input); }
  catch (error) { return { ok: false, error: error instanceof Error ? error.message : String(error) }; }
});
