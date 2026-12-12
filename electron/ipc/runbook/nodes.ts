import { app } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Message, ModelConfig } from '../../../src/types';
import type { RuntimeTask } from '../../../src/features/runtime/api';
import type { TaskLedger } from '../../workbench-runtime/taskStore';
import type {
  RunbookCheckpoint,
  RunbookArtifact,
  RunbookStep,
  RunbookStepOutput,
} from '../../../src/features/runbooks/types';
import {
  latestRunbookText,
  renderRunbookTemplate,
  renderRunbookValue,
} from '../../../src/features/runbooks/types';
import type {
  ResearchCandidate,
  WebResearchReport,
  WebResearchRequest,
  WebResearchStep,
} from '../../../src/features/research/types';
import {
  buildResearchQueries,
  normalizeResearchUrl,
  researchReportToMarkdown,
} from '../../../src/features/research/report';
import { executeResearchTask } from '../research';
import { compareSemanticDocumentsInWorker } from '../documentAnalysisWorker';
import { semanticDiffToMarkdown } from '../../../src/features/semanticDiff/report';
import type { SemanticDocument } from '../../../src/features/semanticDiff/types';
import { readSemanticDocument } from '../semanticDocument';
import { analysisToMarkdown, runAnalysis } from '../../../src/features/analysis/dataProfiler';
import { readTable } from '../../document-workbench/table';
import { isSensitiveReadPath } from '../../utils/documentText';
import {
  extractMeetingActionItems,
  meetingToMarkdown,
  turnsFromTranscript,
  turnsToLegalFacts,
} from '../../../src/features/meeting/transcript';
import { buildLegalReviewIssues } from '../../../src/features/legal/evidence';
import { transcribeAudioOpenAI } from '../speech-transcribe';
import { TEAM_ROLES, type TeamModelMap, type TeamResult, type TeamRole, type TeamRoleResult } from '../../../src/features/teams/types';
import { executeModelRequest } from '../modelExecution';
import { callModelRequest } from '../model';
import { estimateTextCost } from '../../../src/features/routing/usageMetrics';
import { documentBuffer, safeBaseName } from '../documents';
import { executeRunbookPlugin, RunbookPluginServiceError } from '../runbookPlugins';

export interface RunbookNodeResult {
  text: string;
  data: unknown;
  artifacts?: RunbookArtifact[];
  childTaskIds?: string[];
  costByCurrency?: Record<string, number>;
}

export interface RunbookNodeContext {
  task: RuntimeTask;
  step: RunbookStep;
  checkpoint: RunbookCheckpoint;
  ledger: TaskLedger;
  signal: AbortSignal;
  changed: () => void;
}

interface ResearchNodeCheckpoint {
  version: 1;
  request: WebResearchRequest;
  queries: string[];
  searched: boolean;
  queue: ResearchCandidate[];
  seenUrls: string[];
  cursor: number;
  sources: WebResearchReport['sources'];
  steps: WebResearchStep[];
  warnings: string[];
}

interface TeamNodeCheckpoint {
  version: 1;
  goal: string;
  models: TeamModelMap;
  currentRoleIndex: number;
  roles: TeamRoleResult[];
  costs: Record<string, number>;
  submissionState: 'not-submitted' | 'submitting' | 'unknown' | 'completed';
}

function abortReason(signal: AbortSignal): Error {
  return signal.reason instanceof Error ? signal.reason : new Error('Runbook 已取消');
}

export function throwIfRunbookAborted(signal: AbortSignal): void {
  if (signal.aborted) throw abortReason(signal);
}

/** The provider APIs used by existing model/ASR adapters do not all expose AbortSignal. */
async function abortable<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  throwIfRunbookAborted(signal);
  let onAbort: (() => void) | undefined;
  const cancellation = new Promise<never>((_resolve, reject) => {
    onAbort = () => reject(abortReason(signal));
    signal.addEventListener('abort', onAbort, { once: true });
  });
  try {
    return await Promise.race([promise, cancellation]);
  } finally {
    if (onAbort) signal.removeEventListener('abort', onAbort);
  }
}

function modelById(checkpoint: RunbookCheckpoint, id: string | undefined): ModelConfig {
  const model = checkpoint.models.find((item) => item.id === id);
  if (!model) throw new Error('Runbook 绑定的模型已不存在，请编辑后新建任务');
  return model;
}

function addEstimate(target: Record<string, number>, estimate?: { cost: number; currency: string }): void {
  if (estimate) target[estimate.currency] = (target[estimate.currency] ?? 0) + estimate.cost;
}

async function executeModelNode(context: RunbookNodeContext): Promise<RunbookNodeResult> {
  const { task, step, checkpoint, signal } = context;
  const model = modelById(checkpoint, step.modelId);
  const prompt = renderRunbookTemplate(step.prompt ?? '', checkpoint.variables, checkpoint.outputs);
  if (!prompt.trim()) throw new Error(`步骤 ${step.title} 的内容为空`);
  const messages: Message[] = [
    ...(step.outputFormat === 'json' || step.outputFormat === 'text' ? [{
      id: `${task.id}-${step.id}-format`,
      role: 'system' as const,
      content: step.outputFormat === 'json' ? '只输出合法 JSON，不要代码围栏或解释。' : '只输出纯文本，不使用 Markdown。',
      timestamp: Date.now(),
      model: 'runbook',
    }] : []),
    { id: `${task.id}-${step.id}-user`, role: 'user' as const, content: prompt, timestamp: Date.now(), model: '' },
  ];
  const fallbackModels = (model.fallbackModelIds ?? []).flatMap((id) => {
    const fallback = checkpoint.models.find((item) => item.id === id);
    return fallback ? [fallback] : [];
  });
  const result = await abortable(executeModelRequest(callModelRequest, messages, model, {
    requestId: `${task.id}:${step.id}`,
    taskId: task.id,
    parentTaskId: task.parentTaskId,
    kind: 'agent',
    fallbackModels,
    ...(step.temperature !== undefined ? { temperature: step.temperature } : {}),
  }), signal);
  throwIfRunbookAborted(signal);
  const estimate = estimateTextCost(result.usage, model.pricing);
  return {
    text: result.content,
    data: {
      content: result.content,
      reasoning: result.reasoning,
      truncated: result.truncated,
      usage: result.usage,
      modelId: result.modelId,
      modelName: result.modelName,
      executionId: result.executionId,
      fallbackFromModelId: result.fallbackFromModelId,
    },
    ...(estimate ? { costByCurrency: { [estimate.currency]: estimate.cost } } : {}),
  };
}

function rememberChild(context: RunbookNodeContext, childTaskId: string): void {
  const ids = context.checkpoint.childTaskIds[context.step.id] ?? [];
  if (!ids.includes(childTaskId)) context.checkpoint.childTaskIds[context.step.id] = [...ids, childTaskId];
}

function cancelChildWhenParentAborts(context: RunbookNodeContext, childTaskId: string): () => void {
  const onAbort = () => {
    const child = context.ledger.task(childTaskId);
    if (child.status !== 'completed') void context.ledger.cancel(childTaskId).catch(() => undefined);
  };
  context.signal.addEventListener('abort', onAbort, { once: true });
  return () => context.signal.removeEventListener('abort', onAbort);
}

async function startOrResumeChild(context: RunbookNodeContext, child: RuntimeTask): Promise<boolean> {
  if (child.status === 'completed') return false;
  if (child.status === 'running') return false;
  if (child.status === 'queued') await context.ledger.start(child.id);
  else await context.ledger.start(child.id, true);
  return true;
}

async function waitForChild(context: RunbookNodeContext, childTaskId: string): Promise<RuntimeTask> {
  for (;;) {
    throwIfRunbookAborted(context.signal);
    const child = context.ledger.task(childTaskId);
    if (child.status === 'completed') return child;
    if (['failed', 'cancelled', 'interrupted'].includes(child.status)) throw new Error(child.error || `子任务 ${childTaskId} 未完成`);
    await abortable(new Promise((resolve) => setTimeout(resolve, 25)), context.signal);
  }
}

function researchArtifacts(report: WebResearchReport, stepId: string, childTaskId: string): RunbookArtifact[] {
  return report.sources.flatMap((source) => [
    { path: source.screenshotPath, name: `${source.ref}-${path.basename(source.screenshotPath)}`, format: 'png', kind: 'screenshot' as const },
    { path: source.domPath, name: `${source.ref}-${path.basename(source.domPath)}`, format: 'html', kind: 'dom' as const },
    { path: source.textPath, name: `${source.ref}-${path.basename(source.textPath)}`, format: 'txt', kind: 'text' as const },
  ]).map((artifact) => ({ ...artifact, sourceStepId: stepId, childTaskId }));
}

async function executeResearchNode(context: RunbookNodeContext): Promise<RunbookNodeResult> {
  const { task, step, checkpoint, ledger } = context;
  const config = renderRunbookValue(step.research ?? {
    goal: step.prompt ?? '', seedUrls: [], maxPages: 6, search: { provider: 'duckduckgo' as const },
  }, checkpoint.variables, checkpoint.outputs);
  const goal = String(config.goal || '').trim();
  if (!goal || goal.length > 4000) throw new Error('研究目标需要 1–4000 字');
  const maxPages = Number(config.maxPages ?? 6);
  if (!Number.isInteger(maxPages) || maxPages < 1 || maxPages > 12) throw new Error('研究抓取页数必须为 1–12');
  if (!['duckduckgo', 'tavily', 'brave'].includes(config.search?.provider)) throw new Error('研究搜索服务配置无效');
  const seedUrls = [...new Set((config.seedUrls ?? []).map((url) => normalizeResearchUrl(String(url))))].slice(0, 6);
  const model = step.modelId ? modelById(checkpoint, step.modelId) : undefined;
  const existingId = checkpoint.childTaskIds[step.id]?.[0];
  let child = existingId ? ledger.task(existingId) : await ledger.create({
    title: `Runbook 网页研究 · ${goal.slice(0, 60)}`,
    kind: 'research',
    parentTaskId: task.id,
    idempotencyKey: `runbook:${task.id}:${step.id}:research`,
    checkpoint: (() => {
      const request: WebResearchRequest = { goal, seedUrls, maxPages, search: config.search, ...(model ? { model } : {}) };
      const researchCheckpoint: ResearchNodeCheckpoint = {
        version: 1,
        request,
        queries: buildResearchQueries(goal),
        searched: false,
        queue: seedUrls.map((url) => ({ url, title: url, snippet: '', depth: 0, origin: 'seed' })),
        seenUrls: [...seedUrls],
        cursor: 0,
        sources: [],
        steps: [],
        warnings: [],
      };
      return { ...researchCheckpoint };
    })(),
  });
  rememberChild(context, child.id);
  await ledger.checkpoint(task.id, { ...checkpoint });
  const removeAbortListener = cancelChildWhenParentAborts(context, child.id);
  try {
    const shouldExecute = await startOrResumeChild(context, child);
    if (shouldExecute) await executeResearchTask(child);
    else child = await waitForChild(context, child.id);
    child = ledger.task(child.id);
  } finally {
    removeAbortListener();
  }
  if (child.status !== 'completed' || !child.result) throw new Error(child.error || '网页研究子任务未生成报告');
  const report = child.result as WebResearchReport;
  if (!Array.isArray(report.sources) || !Array.isArray(report.findings)) throw new Error('网页研究子任务结果格式无效');
  return {
    text: researchReportToMarkdown(report),
    data: report,
    artifacts: researchArtifacts(report, step.id, child.id),
    childTaskIds: [child.id],
  };
}

function inlineSemanticDocument(text: string, filePath: string): SemanticDocument {
  return {
    path: filePath,
    segments: text.replace(/\r\n?/g, '\n').split('\n').flatMap((line, index) => line.trim() ? [{ text: line.trim(), line: index + 1 }] : []),
    attachments: [],
    warnings: [],
  };
}

async function executeSemanticDiffNode(context: RunbookNodeContext): Promise<RunbookNodeResult> {
  const { step, checkpoint, signal } = context;
  const config = renderRunbookValue(step.semanticDiff!, checkpoint.variables, checkpoint.outputs);
  const left = config.leftPath && config.rightPath
    ? await abortable(readSemanticDocument(config.leftPath, 'left', signal), signal)
    : inlineSemanticDocument(config.leftText ?? '', config.leftLabel || 'inline:left');
  throwIfRunbookAborted(signal);
  const right = config.leftPath && config.rightPath
    ? await abortable(readSemanticDocument(config.rightPath, 'right', signal), signal)
    : inlineSemanticDocument(config.rightText ?? '', config.rightLabel || 'inline:right');
  throwIfRunbookAborted(signal);
  const result = await compareSemanticDocumentsInWorker(left, right, signal);
  return { text: semanticDiffToMarkdown(result), data: result };
}

async function rowsFromDataFile(filePath: string, config: { sheet?: string; range?: string }, signal: AbortSignal): Promise<Array<Record<string, unknown>>> {
  const resolved = await fs.realpath(path.resolve(filePath));
  if (isSensitiveReadPath(resolved)) throw new Error('该路径属于系统或凭据目录，已拒绝读取');
  const stat = await fs.stat(resolved);
  if (!stat.isFile() || stat.size > 50 * 1024 * 1024) throw new Error('数据文件过大或不存在（上限 50 MB）');
  const { table } = await abortable(readTable(resolved, { ...config, maxRows: 10_001, strict: true, signal }), signal);
  const rawHeaders = table.rows[0] ?? [];
  const seen = new Map<string, number>();
  const headers = rawHeaders.map((cell, index) => {
    const base = String(cell.value ?? '').trim() || `列${index + 1}`;
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    return count === 1 ? base : `${base}_${count}`;
  });
  return table.rows.slice(1).filter((row) => row.some((cell) => cell.value !== null && cell.value !== undefined && String(cell.value).trim())).map((row) =>
    Object.fromEntries(headers.map((header, index) => [header, row[index]?.value ?? ''])),
  );
}

async function executeDataAnalysisNode(context: RunbookNodeContext): Promise<RunbookNodeResult> {
  const { step, checkpoint, signal } = context;
  const config = renderRunbookValue(step.dataAnalysis!, checkpoint.variables, checkpoint.outputs);
  const rows = config.path
    ? await rowsFromDataFile(config.path, config, signal)
    : config.rows ?? [];
  throwIfRunbookAborted(signal);
  const result = runAnalysis(rows, { groupBy: config.groupBy || undefined, metric: config.metric || undefined, operation: config.operation });
  return { text: analysisToMarkdown(result, config.metric, config.operation), data: result };
}

function audioMime(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.m4a' || ext === '.mp4') return 'audio/mp4';
  if (ext === '.mp3' || ext === '.mpeg') return 'audio/mpeg';
  if (ext === '.wav') return 'audio/wav';
  if (ext === '.ogg' || ext === '.oga') return 'audio/ogg';
  if (ext === '.flac') return 'audio/flac';
  return 'audio/webm';
}

async function executeMeetingNode(context: RunbookNodeContext): Promise<RunbookNodeResult> {
  const { step, checkpoint, signal } = context;
  const config = renderRunbookValue(step.meeting!, checkpoint.variables, checkpoint.outputs);
  if (config.language && !['zh', 'en'].includes(config.language)) throw new Error('转写语言仅支持 zh 或 en');
  const model = modelById(checkpoint, step.modelId);
  const filePath = await fs.realpath(path.resolve(config.path));
  if (isSensitiveReadPath(filePath)) throw new Error('该路径属于系统或凭据目录，已拒绝读取');
  const stat = await fs.stat(filePath);
  if (!stat.isFile() || stat.size > 200 * 1024 * 1024) throw new Error('音频文件过大或不存在（上限 200 MB）');
  const buffer = await abortable(fs.readFile(filePath), signal);
  const result = await abortable(transcribeAudioOpenAI({
    audio: [...buffer],
    mimeType: audioMime(filePath),
    apiUrl: model.apiUrl,
    apiKey: model.apiKey ?? '',
    provider: model.provider,
    whisperModel: config.whisperModel,
    language: config.language,
  }), signal);
  if (!result.ok) throw new Error(result.error || '会议转写失败');
  const turns = turnsFromTranscript({ text: result.text, segments: result.segments });
  const facts = turnsToLegalFacts(turns, filePath);
  const issues = buildLegalReviewIssues(facts);
  const actions = extractMeetingActionItems(turns);
  return {
    text: meetingToMarkdown(turns, facts, issues, filePath),
    data: { path: filePath, text: result.text, segments: result.segments ?? [], turns, actions, facts, issues, modelId: model.id },
  };
}

function rolePrompt(role: TeamRole, goal: string, results: TeamRoleResult[]): string {
  const previous = results.filter((item) => item.status === 'completed').at(-1)?.content ?? '';
  const analyst = results.find((item) => item.role === 'analyst' && item.status === 'completed')?.content ?? '';
  const critic = results.find((item) => item.role === 'critic' && item.status === 'completed')?.content ?? '';
  const reviewer = results.find((item) => item.role === 'reviewer' && item.status === 'completed')?.content ?? '';
  if (role === 'investigator') return `你是调查员。目标：${goal}\n只输出调查材料、原文依据和未覆盖项，不作最终结论。`;
  if (role === 'analyst') return `你是分析员。只整理以下调查材料，按事实、来源和待核查项分组，不添加外部信息：\n${previous}`;
  if (role === 'critic') return `你是质疑者。只检查以下分析中的矛盾、反证、缺口和可能误解，不迎合原结论：\n${previous}`;
  if (role === 'reviewer') return `你是复核员。复核以下分析与质疑，检查来源、计算和遗漏，输出可执行复核清单：\n${analyst}\n${critic}`;
  return `你是整理者。根据以下分析和复核清单生成最终交付文本，保留来源与未解决项，不新增事实：\n${analyst}\n${critic}\n${reviewer}`;
}

function teamModel(checkpoint: TeamNodeCheckpoint, role: TeamRole): ModelConfig {
  const model = checkpoint.models[role] ?? checkpoint.models.fallback;
  if (!model) throw new Error(`角色 ${role} 未配置模型`);
  return model;
}

async function executeTeamChild(context: RunbookNodeContext, child: RuntimeTask): Promise<void> {
  const checkpoint = child.checkpoint as unknown as TeamNodeCheckpoint;
  if (!checkpoint || checkpoint.version !== 1 || !Array.isArray(checkpoint.roles)) throw new Error('团队子任务检查点不完整');
  try {
    while (checkpoint.currentRoleIndex < TEAM_ROLES.length) {
      throwIfRunbookAborted(context.signal);
      if (context.ledger.task(child.id).status === 'cancelled') throw new Error('团队子任务已取消');
      const role = TEAM_ROLES[checkpoint.currentRoleIndex];
      const model = teamModel(checkpoint, role);
      const startedAt = Date.now();
      checkpoint.submissionState = 'submitting';
      await context.ledger.checkpoint(child.id, { ...checkpoint });
      await context.ledger.step({ taskId: child.id, key: role, title: role, status: 'running' });
      context.changed();
      try {
        const messages: Message[] = [{ id: `${child.id}-${role}`, role: 'user', content: rolePrompt(role, checkpoint.goal, checkpoint.roles), timestamp: startedAt, model: '' }];
        const response = await abortable(executeModelRequest(callModelRequest, messages, model, {
          requestId: `${child.id}:${role}`,
          taskId: child.id,
          parentTaskId: child.parentTaskId,
          kind: 'agent',
        }), context.signal);
        const estimate = estimateTextCost(response.usage, model.pricing);
        addEstimate(checkpoint.costs, estimate);
        checkpoint.roles.push({
          role, modelId: model.id, modelName: model.name, status: 'completed', content: response.content,
          startedAt, completedAt: Date.now(), usage: response.usage, estimatedCost: estimate?.cost, currency: estimate?.currency,
        });
        checkpoint.currentRoleIndex += 1;
        checkpoint.submissionState = 'completed';
        await context.ledger.step({ taskId: child.id, key: role, title: role, status: 'completed', result: response.content });
        await context.ledger.checkpoint(child.id, { ...checkpoint });
        context.changed();
      } catch (error) {
        checkpoint.roles.push({ role, modelId: model.id, modelName: model.name, status: 'failed', content: '', error: error instanceof Error ? error.message : String(error), startedAt, completedAt: Date.now() });
        throw error;
      }
    }
    const finalContent = checkpoint.roles.find((item) => item.role === 'editor' && item.status === 'completed')?.content ?? '';
    if (!finalContent) throw new Error('团队整理者未生成最终结果');
    const result: TeamResult = { goal: checkpoint.goal, roles: checkpoint.roles, finalContent, costByCurrency: checkpoint.costs };
    await context.ledger.finish(child.id, result);
    context.changed();
  } catch (error) {
    if (checkpoint.submissionState === 'submitting') checkpoint.submissionState = 'unknown';
    if (!context.signal.aborted && context.ledger.task(child.id).status !== 'cancelled') await context.ledger.finish(child.id, undefined, error instanceof Error ? error.message : String(error));
    else await context.ledger.cancel(child.id).catch(() => undefined);
    context.changed();
    throw error;
  }
}

async function executeTeamNode(context: RunbookNodeContext): Promise<RunbookNodeResult> {
  const { task, step, checkpoint, ledger } = context;
  const config = renderRunbookValue(step.team ?? { goal: step.prompt ?? '' }, checkpoint.variables, checkpoint.outputs);
  const goal = String(config.goal || '').trim();
  if (!goal) throw new Error('团队目标为空');
  const models: TeamModelMap = {};
  if (step.modelId) models.fallback = modelById(checkpoint, step.modelId);
  for (const role of TEAM_ROLES) {
    const id = config.roleModelIds?.[role];
    if (id) models[role] = modelById(checkpoint, id);
  }
  const existingId = checkpoint.childTaskIds[step.id]?.[0];
  let child = existingId ? ledger.task(existingId) : await ledger.create({
    title: `Runbook Agent 团队 · ${goal.slice(0, 60)}`,
    kind: 'team',
    parentTaskId: task.id,
    idempotencyKey: `runbook:${task.id}:${step.id}:team`,
    checkpoint: (() => {
      const teamCheckpoint: TeamNodeCheckpoint = { version: 1, goal, models, currentRoleIndex: 0, roles: [], costs: {}, submissionState: 'not-submitted' };
      return { ...teamCheckpoint };
    })(),
  });
  rememberChild(context, child.id);
  await ledger.checkpoint(task.id, { ...checkpoint });
  const removeAbortListener = cancelChildWhenParentAborts(context, child.id);
  try {
    const shouldExecute = await startOrResumeChild(context, child);
    if (shouldExecute) await executeTeamChild(context, child);
    else child = await waitForChild(context, child.id);
    child = ledger.task(child.id);
  } finally {
    removeAbortListener();
  }
  if (child.status !== 'completed' || !child.result) throw new Error(child.error || '团队子任务未生成角色结果');
  const result = child.result as TeamResult;
  if (!Array.isArray(result.roles) || result.roles.length !== TEAM_ROLES.length) throw new Error('团队子任务角色结果不完整');
  return { text: result.finalContent, data: result, childTaskIds: [child.id], costByCurrency: result.costByCurrency };
}

export class RunbookApprovalRequiredError extends Error {
  constructor(readonly stepId: string) {
    super(`插件 ${stepId} 需要人工批准后才能执行`);
    this.name = 'RunbookApprovalRequiredError';
  }
}

async function executePluginNode(context: RunbookNodeContext): Promise<RunbookNodeResult> {
  const { step, checkpoint } = context;
  if (!step.plugin) throw new Error('插件节点配置不完整');
  const config = renderRunbookValue(step.plugin, checkpoint.variables, checkpoint.outputs);
  const approved = checkpoint.approvedStepIds?.includes(step.id) === true;
  try {
    const result = await executeRunbookPlugin({ id: config.id, ...(config.version ? { version: config.version } : {}), input: config.input, approved, ...(config.capabilities ? { capabilities: config.capabilities } : {}) });
    return { text: JSON.stringify(result.output, null, 2), data: result, artifacts: [], childTaskIds: [] };
  } catch (error) {
    if (error instanceof RunbookPluginServiceError && error.code === 'APPROVAL_REQUIRED') throw new RunbookApprovalRequiredError(step.id);
    throw error;
  }
}

async function executeExportNode(context: RunbookNodeContext): Promise<RunbookNodeResult> {
  const { task, step, checkpoint, signal } = context;
  const config = renderRunbookValue(step.export!, checkpoint.variables, checkpoint.outputs);
  const content = latestRunbookText(checkpoint.steps, checkpoint.outputs, config.sourceStepId);
  if (!content.trim()) throw new Error(`导出步骤 ${step.title} 没有正文`);
  const directory = path.join(app.getPath('documents'), 'MyAgent', 'GeneratedDocuments');
  await fs.mkdir(directory, { recursive: true });
  const artifacts: RunbookArtifact[] = [];
  for (const format of config.formats) {
    throwIfRunbookAborted(signal);
    const baseName = safeBaseName(config.baseName || checkpoint.title);
    const buffer = await abortable(documentBuffer({ format, content, defaultBaseName: baseName }, signal), signal);
    if (!buffer.length) throw new Error('导出结果为空');
    const target = path.join(directory, `${baseName}-${task.id}-${step.id}-${randomUUID().slice(0, 8)}.${format}`);
    const temporary = `${target}.${randomUUID()}.tmp`;
    try {
      await fs.writeFile(temporary, buffer, { mode: 0o600 });
      await fs.chmod(temporary, 0o644).catch(() => undefined);
      throwIfRunbookAborted(signal);
      await fs.rename(temporary, target);
    } finally {
      await fs.unlink(temporary).catch(() => undefined);
    }
    const stat = await fs.stat(target);
    artifacts.push({ path: target, name: path.basename(target), format, kind: 'document', sourceStepId: step.id, bytes: stat.size });
  }
  return { text: artifacts.map((artifact) => artifact.path).join('\n'), data: { files: artifacts }, artifacts };
}

export async function executeRunbookNode(context: RunbookNodeContext): Promise<RunbookNodeResult> {
  switch (context.step.kind) {
    case 'model': return executeModelNode(context);
    case 'research': return executeResearchNode(context);
    case 'semantic-diff': return executeSemanticDiffNode(context);
    case 'data-analysis': return executeDataAnalysisNode(context);
    case 'meeting': return executeMeetingNode(context);
    case 'team': return executeTeamNode(context);
    case 'plugin': return executePluginNode(context);
    case 'export': return executeExportNode(context);
    case 'review': throw new Error('人工审核节点由 Runbook 调度器处理');
  }
}

export function completedRunbookOutput(step: RunbookStep, result: RunbookNodeResult, startedAt: number): RunbookStepOutput {
  return {
    stepId: step.id,
    kind: step.kind,
    text: result.text,
    data: result.data,
    artifacts: result.artifacts ?? [],
    childTaskIds: result.childTaskIds ?? [],
    startedAt,
    completedAt: Date.now(),
    ...(result.costByCurrency ? { costByCurrency: result.costByCurrency } : {}),
  };
}
