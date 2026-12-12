import { app, ipcMain } from 'electron';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { RuntimeTask, TaskKind } from '../../src/features/runtime/api';
import {
  IP_CN_GENERATOR_VERSION,
  IP_REVIEW_REVISE_CHANNEL,
  IP_REVIEW_RUN_CHANNEL,
  type IpReviewResult,
  type IpReviewReviseInput,
  type IpReviewRunInput,
  type IpMaterialRecord,
  type IpTaskStartResult,
} from '../../src/features/ipCn/api';
import {
  buildEvidenceTimeline,
  buildPatentClaimChart,
  compareTrademarkSigns,
  runIpQa,
} from '../../src/features/ipCn';
import type { IpQaInput } from '../../src/features/ipCn/types';
import { assertEntitlementEnabled } from './entitlement';
import { getRuntimeLedger, notifyRuntimeChanged, registerRuntimeTaskCanceller, registerRuntimeTaskExecutor } from '../workbench-runtime';
import { fileInfo, hashFile, publishDirectory, sha256, writeExclusiveOrSame } from '../ip-delivery/files';
import { enrichEngineInput, materializeIpSources, validateMaterialInputs } from '../ip-delivery/materials';

export const IP_REVIEW_TASK_KIND = 'ip-review' as TaskKind;
const controllers = new Map<string, AbortController>();

export interface IpReviewCheckpoint {
  version: 1;
  request: IpReviewRunInput;
  lineageId: string;
  revision: number;
  generationId: string;
  createdAt: number;
  inputFingerprint: string;
  stagingDirectory: string;
  outputDirectory: string;
  materials: IpMaterialRecord[];
  published?: boolean;
  completedResult?: IpReviewResult;
}

function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
    return Object.fromEntries(Object.entries(item as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([left], [right]) => left.localeCompare(right)));
  });
}

export function fingerprintIpReviewInput(input: IpReviewRunInput): string {
  return sha256(canonical(input));
}

export function fingerprintIpReviewResult(result: IpReviewResult): string {
  return sha256(canonical({
    kind: result.kind,
    lineageId: result.lineageId,
    revision: result.revision,
    input: result.input,
    result: result.result,
    qa: result.qa,
    sources: result.sources.map((source) => ({
      sourceId: source.sourceId,
      relativePath: source.relativePath,
      size: source.size,
      sha256: source.sha256,
      ocr: source.ocr,
      truncated: source.truncated,
      warnings: source.warnings,
    })),
  }));
}

function validateReviewRequest(input: IpReviewRunInput): void {
  if (!input || typeof input !== 'object') throw new Error('知识产权核查输入无效');
  if (typeof input.title !== 'string' || !input.title.trim() || input.title.length > 200) throw new Error('核查标题为空或超过 200 字');
  if (!['patent', 'trademark', 'work'].includes(input.kind)) throw new Error('仅支持 patent、trademark、work 三类结构化核查');
  if (!input.input || typeof input.input !== 'object') throw new Error('缺少明确结构化核查输入');
  if (input.kind === 'patent' && !Array.isArray((input.input as { claims?: unknown }).claims)) throw new Error('专利核查必须包含 claims 数组');
  if (input.kind === 'trademark' && (!(input.input as { left?: unknown }).left || !(input.input as { right?: unknown }).right)) throw new Error('商标核查必须明确提供 left 与 right');
  if (input.kind === 'work' && !Array.isArray((input.input as { events?: unknown }).events)) throw new Error('作品核查必须包含 events 数组');
  if (input.outputDirectory !== undefined && (!input.outputDirectory.trim() || !path.isAbsolute(input.outputDirectory))) throw new Error('输出目录必须是绝对路径');
  validateMaterialInputs(input.sources);
}

function throwIfCancelled(signal: AbortSignal): void {
  if (signal.aborted) throw signal.reason instanceof Error ? signal.reason : new Error('知识产权核查已取消');
}

async function validateCompletedReview(result: IpReviewResult): Promise<void> {
  for (const source of result.sources) {
    const actual = await hashFile(source.path);
    if (actual.sha256 !== source.sha256 || actual.size !== source.size) throw new Error(`冻结材料哈希变化：${source.path}`);
  }
  const reviewFile = await hashFile(result.reviewJson.path);
  if (reviewFile.sha256 !== result.reviewJson.sha256 || reviewFile.size !== result.reviewJson.size) throw new Error('核查 JSON 文件缺失或哈希变化');
}

export async function executeIpReviewTask(task: RuntimeTask): Promise<void> {
  if (controllers.has(task.id)) return;
  const ledger = await getRuntimeLedger();
  const checkpoint = task.checkpoint as unknown as IpReviewCheckpoint;
  if (!checkpoint || checkpoint.version !== 1 || !checkpoint.request) throw new Error('知识产权核查检查点不完整');
  const controller = new AbortController();
  controllers.set(task.id, controller);
  try {
    await assertEntitlementEnabled('ip-cn');
    if (checkpoint.completedResult) {
      await validateCompletedReview(checkpoint.completedResult);
      await ledger.finish(task.id, checkpoint.completedResult);
      notifyRuntimeChanged();
      return;
    }
    throwIfCancelled(controller.signal);
    await fs.mkdir(checkpoint.stagingDirectory, { recursive: true, mode: 0o700 });
    const materials = await materializeIpSources({
      sources: checkpoint.request.sources,
      stagingDirectory: checkpoint.stagingDirectory,
      finalDirectory: checkpoint.outputDirectory,
      existing: checkpoint.materials,
      signal: controller.signal,
      onMaterial: async (records) => {
        checkpoint.materials = records;
        await ledger.checkpoint(task.id, checkpoint as unknown as Record<string, unknown>);
        notifyRuntimeChanged();
      },
    });
    checkpoint.materials = materials;
    throwIfCancelled(controller.signal);
    const enrichedInput = await enrichEngineInput(checkpoint.request.kind, checkpoint.request.input, materials);
    let qaInput: IpQaInput;
    if (checkpoint.request.kind === 'patent') {
      qaInput = { kind: 'patent', result: buildPatentClaimChart(enrichedInput as never) };
    } else if (checkpoint.request.kind === 'trademark') {
      const input = enrichedInput as Extract<typeof checkpoint.request.input, { left: unknown }>;
      qaInput = { kind: 'trademark', result: compareTrademarkSigns(input.left, input.right) };
    } else {
      const input = enrichedInput as Extract<typeof checkpoint.request.input, { events: unknown }>;
      qaInput = { kind: 'work', result: buildEvidenceTimeline(input.events, input.options) };
    }
    const qa = runIpQa(qaInput);
    const reviewJson = {
      schemaVersion: 1 as const,
      generatorVersion: IP_CN_GENERATOR_VERSION,
      title: checkpoint.request.title,
      kind: checkpoint.request.kind,
      lineageId: checkpoint.lineageId,
      revision: checkpoint.revision,
      generationId: checkpoint.generationId,
      createdAt: checkpoint.createdAt,
      inputFingerprint: checkpoint.inputFingerprint,
      request: checkpoint.request,
      input: enrichedInput,
      result: qaInput.result,
      qa,
      sources: materials.map((material) => ({ ...material, path: path.join(checkpoint.outputDirectory, material.relativePath) })),
      disclaimer: '未定位不等于未具备；不自动生成侵权、无效、近似、混淆或权属结论。',
    };
    throwIfCancelled(controller.signal);
    await writeExclusiveOrSame(path.join(checkpoint.stagingDirectory, 'review.json'), `${JSON.stringify(reviewJson, null, 2)}\n`);
    await publishDirectory(checkpoint.stagingDirectory, checkpoint.outputDirectory);
    checkpoint.published = true;
    const publishedMaterials = materials.map((material) => ({ ...material, path: path.join(checkpoint.outputDirectory, material.relativePath) }));
    const result: IpReviewResult = {
      schemaVersion: 1,
      generatorVersion: IP_CN_GENERATOR_VERSION,
      kind: checkpoint.request.kind,
      lineageId: checkpoint.lineageId,
      revision: checkpoint.revision,
      generationId: checkpoint.generationId,
      createdAt: checkpoint.createdAt,
      inputFingerprint: checkpoint.inputFingerprint,
      directory: checkpoint.outputDirectory,
      input: enrichedInput,
      result: qaInput.result,
      qa,
      sources: publishedMaterials,
      reviewJson: { ...await fileInfo(path.join(checkpoint.outputDirectory, 'review.json')), ...await hashFile(path.join(checkpoint.outputDirectory, 'review.json')) },
    };
    checkpoint.materials = publishedMaterials;
    checkpoint.completedResult = result;
    await ledger.checkpoint(task.id, checkpoint as unknown as Record<string, unknown>);
    await ledger.finish(task.id, result);
    notifyRuntimeChanged();
  } catch (error) {
    if (controller.signal.aborted || ledger.task(task.id).status === 'cancelled') {
      if (ledger.task(task.id).status !== 'cancelled') await ledger.cancel(task.id);
    } else if ((error as Error & { code?: string }).code === 'ENTITLEMENT_REQUIRED') {
      task.error = error instanceof Error ? error.message : String(error);
      await ledger.awaitAction(task.id);
    } else {
      await ledger.finish(task.id, undefined, error instanceof Error ? error.message : String(error));
    }
    notifyRuntimeChanged();
  } finally {
    controllers.delete(task.id);
    const current = ledger.task(task.id);
    if (current.status === 'completed') await fs.rm(checkpoint.stagingDirectory, { recursive: true, force: true }).catch(() => undefined);
  }
}

registerRuntimeTaskExecutor(IP_REVIEW_TASK_KIND, executeIpReviewTask);
registerRuntimeTaskCanceller(IP_REVIEW_TASK_KIND, (task) => {
  controllers.get(task.id)?.abort(new Error('知识产权核查已取消'));
});

function reviewDirectories(input: IpReviewRunInput, generationId: string): { staging: string; final: string } {
  const root = input.outputDirectory
    ? path.resolve(input.outputDirectory)
    : path.join(app.getPath('documents'), 'MyAgent', 'IpCn');
  return { staging: path.join(root, `.staging-${generationId}`), final: path.join(root, 'reviews', generationId) };
}

async function createReviewTask(
  input: IpReviewRunInput,
  lineage: { lineageId: string; revision: number; parentTaskId?: string; keyPrefix: string },
): Promise<{ ok: true; taskId: string }> {
  validateReviewRequest(input);
  await assertEntitlementEnabled('ip-cn');
  const ledger = await getRuntimeLedger();
  const generationId = randomUUID();
  const directories = reviewDirectories(input, generationId);
  const inputFingerprint = fingerprintIpReviewInput(input);
  const checkpoint: IpReviewCheckpoint = {
    version: 1,
    request: input,
    lineageId: lineage.lineageId,
    revision: lineage.revision,
    generationId,
    createdAt: Date.now(),
    inputFingerprint,
    stagingDirectory: directories.staging,
    outputDirectory: directories.final,
    materials: [],
  };
  const task = await ledger.create({
    title: `${input.title.trim()} · v${lineage.revision}`,
    kind: IP_REVIEW_TASK_KIND,
    ...(input.workspaceId ? { workspaceId: input.workspaceId } : {}),
    ...(lineage.parentTaskId ? { parentTaskId: lineage.parentTaskId } : {}),
    idempotencyKey: `${lineage.keyPrefix}:${inputFingerprint}`,
    checkpoint: checkpoint as unknown as Record<string, unknown>,
  });
  if (task.status === 'queued') {
    const running = await ledger.start(task.id);
    notifyRuntimeChanged();
    void executeIpReviewTask(running);
  }
  return { ok: true, taskId: task.id };
}

export async function ipReviewRun(input: IpReviewRunInput): Promise<{ ok: true; taskId: string }> {
  const lineageId = randomUUID();
  return createReviewTask(input, { lineageId, revision: 1, keyPrefix: 'ip-review' });
}

export async function ipReviewRevise(request: IpReviewReviseInput): Promise<{ ok: true; taskId: string }> {
  if (!request || typeof request.taskId !== 'string' || !request.taskId) throw new Error('缺少待修订核查任务');
  validateReviewRequest(request.input);
  await assertEntitlementEnabled('ip-cn');
  const ledger = await getRuntimeLedger();
  const source = ledger.task(request.taskId);
  if (source.kind !== IP_REVIEW_TASK_KIND || source.status !== 'completed') throw new Error('只能修订已完成的知识产权核查版本');
  const previous = source.result as IpReviewResult | undefined;
  if (!previous) throw new Error('上一版核查结果不完整');
  if (request.expectedRevision !== undefined && request.expectedRevision !== previous.revision) {
    throw new Error(`核查版本已变化：当前为 v${previous.revision}，请基于最新版本修订`);
  }
  return createReviewTask(request.input, {
    lineageId: previous.lineageId,
    revision: previous.revision + 1,
    parentTaskId: source.id,
    keyPrefix: `ip-review-revision:${source.id}`,
  });
}

ipcMain.handle(IP_REVIEW_RUN_CHANNEL, async (_event, input: IpReviewRunInput): Promise<IpTaskStartResult> => {
  try { return await ipReviewRun(input); }
  catch (error) { return { ok: false, error: error instanceof Error ? error.message : String(error) }; }
});

ipcMain.handle(IP_REVIEW_REVISE_CHANNEL, async (_event, input: IpReviewReviseInput): Promise<IpTaskStartResult> => {
  try { return await ipReviewRevise(input); }
  catch (error) { return { ok: false, error: error instanceof Error ? error.message : String(error) }; }
});
