import { app, ipcMain } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { FileInfo } from '../../src/types/message';
import type { RuntimeTask, TaskKind } from '../../src/features/runtime/api';
import type { LegalIntakeCheckpoint, LegalIntakeResult } from '../../src/features/legalIntake/types';
import type { HearingPlan, HearingSpeech, HearingValidationIssue } from '../../src/features/legalHearing/types';
import { buildHearingPlan, buildHearingSpeech } from '../../src/features/legalHearing/plan';
import { hearingStrategyToMarkdown, hearingSpeechToMarkdown } from '../../src/features/legalHearing/markdown';
import { validateHearingPackage } from '../../src/features/legalHearing/validate';
import { buildCaseAnalysis } from '../../src/features/legalPro/analysis';
import { fingerprintLegalIntakeResult } from '../../src/features/legalDelivery/fingerprint';
import { plainMarkdownToDocxBuffer } from '../utils/markdownExport';
import { documentBuffer } from '../utils/documentBuffer';
import { hashFileSha256 } from '../legal-delivery/archive';
import { assertEntitlementEnabled } from './entitlement';
import { getRuntimeLedger, notifyRuntimeChanged, registerRuntimeTaskCanceller, registerRuntimeTaskExecutor } from '../workbench-runtime';

export const LEGAL_HEARING_TASK_KIND = 'legal-hearing' as TaskKind;
const GENERATOR_VERSION = 'legal-hearing-1.8.0';
const controllers = new Map<string, AbortController>();

interface HearingCheckpoint {
  version: 1;
  sourceTaskId: string;
  sourceFingerprint: string;
  lineageId: string;
  revision: number;
  outputDirectory: string;
  plan?: HearingPlan;
  speeches?: HearingSpeech[];
  files?: FileInfo[];
}

interface HearingTaskResult {
  sourceTaskId: string;
  sourceFingerprint: string;
  lineageId: string;
  revision: number;
  files: FileInfo[];
  summary: string;
  qa: HearingValidationIssue[];
  plan: HearingPlan;
  speeches: HearingSpeech[];
}

function throwIfCancelled(signal: AbortSignal): void {
  if (signal.aborted) throw signal.reason instanceof Error ? signal.reason : new Error('开庭准备已取消');
}

async function writeExclusive(destination: string, data: Uint8Array | string): Promise<void> {
  await fs.mkdir(path.dirname(destination), { recursive: true });
  await fs.writeFile(destination, data, { flag: 'wx', mode: 0o600 });
}

async function fileInfo(filePath: string): Promise<FileInfo> {
  const stat = await fs.stat(filePath);
  const extension = path.extname(filePath).toLowerCase();
  const type = extension === '.pdf' ? 'application/pdf' : extension === '.json' ? 'application/json' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  return { name: path.basename(filePath), path: filePath, type, size: stat.size };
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

function sourceFingerprint(ledger: Awaited<ReturnType<typeof getRuntimeLedger>>, checkpoint: HearingCheckpoint): string {
  const sourceTask = ledger.task(checkpoint.sourceTaskId);
  const result = sourceTask.result as LegalIntakeResult;
  if (!result?.matter) throw new Error('来源案件成果不完整');
  const fingerprint = fingerprintLegalIntakeResult(result);
  if (fingerprint !== checkpoint.sourceFingerprint) throw new Error('来源案件已变化，请基于最新修订重新生成开庭准备');
  return fingerprint;
}

async function executeLegalHearingTask(task: RuntimeTask): Promise<void> {
  const ledger = await getRuntimeLedger();
  const checkpoint = task.checkpoint as unknown as HearingCheckpoint;
  const controller = new AbortController();
  controllers.set(task.id, controller);
  let staging = '';
  try {
    await assertEntitlementEnabled('legal.intake');
    sourceFingerprint(ledger, checkpoint);
    const sourceTask = ledger.task(checkpoint.sourceTaskId);
    const result = sourceTask.result as LegalIntakeResult;
    if (!checkpoint.plan || !checkpoint.speeches?.length) {
      const analysis = buildCaseAnalysis(result.matter.issues, result.matter.evidence);
      checkpoint.plan = buildHearingPlan(result.matter, analysis, result.caseLaw);
      checkpoint.speeches = [buildHearingSpeech(checkpoint.plan, 'claimant'), buildHearingSpeech(checkpoint.plan, 'respondent')];
      await ledger.checkpoint(task.id, checkpoint as unknown as Record<string, unknown>);
      notifyRuntimeChanged();
    }
    throwIfCancelled(controller.signal);
    sourceFingerprint(ledger, checkpoint);
    const plan = checkpoint.plan;
    const speeches = checkpoint.speeches;
    const qa = validateHearingPackage(plan, speeches);
    const strategyMarkdown = hearingStrategyToMarkdown(plan);
    const speechMarkdown = speeches.map((speech) => hearingSpeechToMarkdown(speech));
    staging = `${checkpoint.outputDirectory}.staging-${randomUUID()}`;
    await fs.mkdir(path.dirname(staging), { recursive: true });
    await fs.mkdir(staging, { recursive: false, mode: 0o700 });
    const strategyDocx = await plainMarkdownToDocxBuffer(strategyMarkdown);
    const speechDocx = await Promise.all(speechMarkdown.map((markdown) => plainMarkdownToDocxBuffer(markdown)));
    const readingMarkdown = `# 开庭准备阅读版\n\n本阅读版仅用于内部复核，不替代可编辑 DOCX 或律师签发出庭定稿。\n\n${strategyMarkdown}\n\n${speechMarkdown.join('\n\n---\n\n')}`;
    const readingPdf = await documentBuffer({ format: 'pdf', content: readingMarkdown, defaultBaseName: '开庭准备（阅读版）' }, controller.signal);
    throwIfCancelled(controller.signal);
    sourceFingerprint(ledger, checkpoint);
    await writeExclusive(path.join(staging, '开庭策略.docx'), strategyDocx);
    await writeExclusive(path.join(staging, '原告代理词（工作稿）.docx'), speechDocx[0]);
    await writeExclusive(path.join(staging, '被告代理词（工作稿）.docx'), speechDocx[1]);
    await writeExclusive(path.join(staging, '开庭准备（阅读版）.pdf'), readingPdf);
    await writeExclusive(path.join(staging, '开庭准备来源与QA.json'), JSON.stringify({
      schemaVersion: 1,
      generatorVersion: GENERATOR_VERSION,
      sourceTaskId: checkpoint.sourceTaskId,
      sourceFingerprint: checkpoint.sourceFingerprint,
      lineageId: checkpoint.lineageId,
      revision: checkpoint.revision,
      documentStatus: 'internal-working-draft',
      plan,
      speeches,
      qa,
    }, null, 2));
    await publishDirectory(staging, checkpoint.outputDirectory);
    const files: FileInfo[] = [];
    for (const relative of await listRelativeFiles(checkpoint.outputDirectory)) {
      const absolute = path.join(checkpoint.outputDirectory, relative);
      await hashFileSha256(absolute);
      files.push(await fileInfo(absolute));
    }
    checkpoint.files = files;
    await ledger.checkpoint(task.id, checkpoint as unknown as Record<string, unknown>);
    sourceFingerprint(ledger, checkpoint);
    const output: HearingTaskResult = {
      sourceTaskId: checkpoint.sourceTaskId,
      sourceFingerprint: checkpoint.sourceFingerprint,
      lineageId: checkpoint.lineageId,
      revision: checkpoint.revision,
      files,
      summary: `已基于案件 v${checkpoint.revision} 生成开庭策略、原告代理词和被告代理词；${qa.filter((issue) => issue.severity === 'error').length} 项错误级提示、${qa.filter((issue) => issue.severity === 'review').length} 项复核事项，均为内部工作稿。`,
      qa,
      plan,
      speeches,
    };
    await ledger.finish(task.id, output);
    notifyRuntimeChanged();
  } catch (error) {
    if (checkpoint.outputDirectory) await fs.rm(checkpoint.outputDirectory, { recursive: true, force: true }).catch(() => undefined);
    if ((error as Error & { code?: string }).code === 'ENTITLEMENT_REQUIRED') {
      task.error = error instanceof Error ? error.message : String(error);
      await ledger.awaitAction(task.id);
    } else await ledger.finish(task.id, undefined, error instanceof Error ? error.message : String(error));
    notifyRuntimeChanged();
  } finally {
    if (staging) await fs.rm(staging, { recursive: true, force: true }).catch(() => undefined);
    controllers.delete(task.id);
  }
}

registerRuntimeTaskExecutor(LEGAL_HEARING_TASK_KIND, executeLegalHearingTask);
registerRuntimeTaskCanceller(LEGAL_HEARING_TASK_KIND, (task) => { controllers.get(task.id)?.abort(new Error('开庭准备已取消')); });

export async function startLegalHearing(input: { taskId: string }): Promise<{ ok: true; taskId: string }> {
  await assertEntitlementEnabled('legal.intake');
  const ledger = await getRuntimeLedger();
  const sourceTask = ledger.task(input.taskId);
  if (!['legal-intake', 'legal-intake-revision'].includes(sourceTask.kind) || sourceTask.status !== 'completed') throw new Error('只能基于已完成材料受理版本进行开庭准备');
  const result = sourceTask.result as LegalIntakeResult;
  const sourceFingerprint = fingerprintLegalIntakeResult(result);
  const task = await ledger.create({
    title: `${result.matter.title} · 开庭准备 v${result.revision ?? 1}`,
    kind: LEGAL_HEARING_TASK_KIND,
    ...(sourceTask.workspaceId ? { workspaceId: sourceTask.workspaceId } : {}),
    parentTaskId: sourceTask.id,
    idempotencyKey: `legal-hearing:${sourceTask.id}:${sourceFingerprint}:${GENERATOR_VERSION}`,
    checkpoint: { placeholder: true },
  });
  if (task.status !== 'queued') {
    if (['failed', 'cancelled', 'interrupted', 'awaiting_action'].includes(task.status)) throw new Error('相同开庭任务已存在，请从任务中心继续原任务');
    return { ok: true, taskId: task.id };
  }
  const sourceCheckpoint = sourceTask.checkpoint as unknown as LegalIntakeCheckpoint;
  const outputDirectory = process.env.MYAGENT_TEST_MODE === '1' && sourceCheckpoint?.request.outputDirectory
    ? path.join(sourceCheckpoint.outputDirectory, 'hearings', task.id)
    : path.join(app.getPath('documents'), 'MyAgent', 'LegalHearing', sourceTask.workspaceId ?? sourceTask.id, task.id);
  const checkpoint: HearingCheckpoint = {
    version: 1,
    sourceTaskId: sourceTask.id,
    sourceFingerprint,
    lineageId: result.lineageId ?? sourceTask.id,
    revision: result.revision ?? 1,
    outputDirectory,
  };
  const running = await ledger.start(task.id);
  await ledger.checkpoint(task.id, checkpoint as unknown as Record<string, unknown>);
  notifyRuntimeChanged();
  void executeLegalHearingTask(running);
  return { ok: true, taskId: task.id };
}

ipcMain.handle('legal-hearing:run', async (_event, input: { taskId: string }) => {
  try { return await startLegalHearing(input); }
  catch (error) { return { ok: false as const, error: error instanceof Error ? error.message : String(error) }; }
});
