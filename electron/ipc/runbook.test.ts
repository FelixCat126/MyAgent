// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { RuntimeTask, TaskKind } from '../../src/features/runtime/api';
import type { ModelConfig } from '../../src/types';
import type { AnalysisResult } from '../../src/features/analysis/dataProfiler';
import type { SemanticDiffResult, SemanticDocument } from '../../src/features/semanticDiff/types';
import type { WebResearchReport } from '../../src/features/research/types';
import type { TeamResult } from '../../src/features/teams/types';
import type { RunbookStep, RunbookTaskResult } from '../../src/features/runbooks/types';

const state = vi.hoisted(() => ({
  handlers: new Map<string, (...args: any[]) => any>(),
  runtime: null as any,
  executors: new Map<TaskKind, (task: RuntimeTask) => Promise<void>>(),
  cancellers: new Map<TaskKind, (task: RuntimeTask) => void>(),
  userData: '',
}));
const modelMock = vi.hoisted(() => ({ call: vi.fn() }));
const researchMock = vi.hoisted(() => ({ capture: vi.fn(), search: vi.fn() }));
const transcribeMock = vi.hoisted(() => vi.fn());

vi.mock('electron', () => ({
  app: { getPath: () => state.userData },
  ipcMain: { on: vi.fn(), handle: (channel: string, handler: (...args: any[]) => any) => state.handlers.set(channel, handler) },
}));
vi.mock('./model', () => ({ callModelRequest: modelMock.call }));
vi.mock('./researchBrowser', () => ({ ResearchBrowserSession: class { capture = researchMock.capture; close = vi.fn(async () => undefined); } }));
vi.mock('./researchSearch', () => ({ searchResearchWeb: researchMock.search }));
vi.mock('./evidenceRepository', () => ({ registerEvidenceArtifactNow: vi.fn(async (input) => ({ ...input, id: 'repo', sha256: 'x', size: 1, mimetype: 'text/plain', mimeType: 'text/plain', createdAt: 1 })) }));
vi.mock('./speech-transcribe', () => ({ transcribeAudioOpenAI: transcribeMock }));
vi.mock('./documentAnalysisWorker', async () => {
  const { compareSemanticDocuments } = await import('../../src/features/semanticDiff/engine');
  return { compareSemanticDocumentsInWorker: async (left: SemanticDocument, right: SemanticDocument) => compareSemanticDocuments(left, right) };
});
vi.mock('../workbench-runtime', async () => {
  const { createRuntimeLedgerMock } = await import('../../src/test/runtimeLedgerMock');
  const mock = createRuntimeLedgerMock();
  state.runtime = mock;
  return {
    ...mock.runtimeModule,
    registerRuntimeTaskExecutor: (kind: TaskKind, executor: (task: RuntimeTask) => Promise<void>) => state.executors.set(kind, executor),
    registerRuntimeTaskCanceller: (kind: TaskKind, cancel: (task: RuntimeTask) => void) => state.cancellers.set(kind, cancel),
  };
});

import { RUNBOOK_TASK_KIND } from './runbook';
import { registerRunbookPlugin } from './runbookPlugins';

const model = (id = 'a'): ModelConfig => ({ id, name: id, provider: 'openai', apiUrl: 'https://example.test', modelName: id, isLocal: false, maxTokens: 100, pricing: { currency: 'USD', inputPerMillion: 1, outputPerMillion: 1 } });
let fixture = '';

async function waitForTask(taskId: string, statuses: string[], attempts = 120): Promise<RuntimeTask> {
  for (let index = 0; index < attempts; index += 1) {
    const task = state.runtime.ledger.task(taskId) as RuntimeTask;
    if (statuses.includes(task.status)) return task;
    if (task.status === 'failed' && !statuses.includes('failed')) throw new Error(task.error);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`任务未进入 ${statuses.join('/')}：${state.runtime.ledger.task(taskId).status}`);
}

async function start(steps: RunbookStep[], models: ModelConfig[] = [model()], variables: Record<string, string> = {}) {
  const response = await state.handlers.get('runbook:run')!({}, { templateId: 'test', title: '测试 Runbook', steps, variables, models, maxParallel: 2 });
  expect(response.ok).toBe(true);
  return response.taskId as string;
}

beforeEach(async () => {
  fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-runbook-'));
  state.userData = fixture;
  state.runtime.tasks.clear();
  modelMock.call.mockReset().mockImplementation(async (messages) => ({
    content: messages.at(-1)?.content ?? '模型结果',
    usage: { prompt_tokens: 2, completion_tokens: 3 },
  }));
  researchMock.search.mockReset().mockResolvedValue([{ url: 'https://example.test/evidence', title: 'Alpha 证据', snippet: '', depth: 0, origin: 'search' }]);
  researchMock.capture.mockReset().mockImplementation(async (candidate, ref) => ({
    ref,
    requestedUrl: candidate.url,
    url: candidate.url,
    title: candidate.title,
    text: 'Alpha 技术规范规定了可复核的适用范围，这条完整原文用于形成证据摘录。',
    excerpt: 'Alpha 技术规范原文',
    contentHash: 'hash-alpha',
    capturedAt: 1,
    screenshotPath: path.join(fixture, `${ref}.png`),
    domPath: path.join(fixture, `${ref}.html`),
    textPath: path.join(fixture, `${ref}.txt`),
    links: [],
    depth: candidate.depth,
    origin: candidate.origin,
    warnings: [],
  }));
  transcribeMock.mockReset().mockResolvedValue({ ok: true, text: '张三：明天提交报告。\n李四：已经确认预算。', segments: [{ start: 1, end: 3, text: '张三：明天提交报告。' }, { start: 4, end: 6, text: '李四：已经确认预算。' }] });
});

afterEach(async () => {
  await fs.rm(fixture, { recursive: true, force: true });
});

describe('Runbook durable DAG execution', () => {
  it('runs independent model nodes concurrently and skips a failed condition', async () => {
    const pending = new Map<string, () => void>();
    modelMock.call.mockReset().mockImplementation(async (messages) => {
      const text = messages.at(-1)?.content as string;
      if (text === 'A' || text === 'B') return new Promise((resolve) => pending.set(text, () => resolve({ content: text })));
      return { content: text };
    });
    const taskId = await start([
      { id: 'a', title: 'A', kind: 'model', modelId: 'a', prompt: 'A' },
      { id: 'b', title: 'B', kind: 'model', modelId: 'a', prompt: 'B' },
      { id: 'conditional', title: 'Conditional', kind: 'model', modelId: 'a', prompt: 'C', dependsOn: ['a'], condition: { sourceStepId: 'a', operator: 'equals', value: 'MATCH' } },
      { id: 'after-b', title: 'After B', kind: 'model', modelId: 'a', prompt: 'D', dependsOn: ['b'] },
    ]);
    for (let index = 0; index < 80 && pending.size < 2; index += 1) await new Promise((resolve) => setTimeout(resolve, 10));
    expect([...pending.keys()].sort()).toEqual(['A', 'B']);
    pending.get('A')!();
    pending.get('B')!();
    const task = await waitForTask(taskId, ['completed']);
    const checkpoint = task.checkpoint as any;
    expect(checkpoint.completedStepIds.sort()).toEqual(['a', 'after-b', 'b']);
    expect(checkpoint.skippedStepIds).toEqual(['conditional']);
    expect(checkpoint.outputs.conditional).toBeUndefined();
  });

  it('pauses at review, resumes from checkpoint and exports a real documentBuffer file', async () => {
    const taskId = await start([
      { id: 'analyze', title: '分析', kind: 'model', modelId: 'a', prompt: '分析{案件}' },
      { id: 'review', title: '人工审核', kind: 'review', dependsOn: ['analyze'], review: { instructions: '确认事实' } },
      { id: 'export', title: '导出', kind: 'export', dependsOn: ['review'], export: { sourceStepId: 'analyze', formats: ['md'], baseName: '审核报告' } },
    ], [model()], { 案件: '测试案' });
    let task = await waitForTask(taskId, ['awaiting_action']);
    expect((task.checkpoint as any).awaitingReviewStepId).toBe('review');
    expect((task.checkpoint as any).outputs.analyze.text).toContain('测试案');
    expect(modelMock.call).toHaveBeenCalledTimes(1);

    await state.runtime.ledger.start(taskId, true);
    await state.executors.get(RUNBOOK_TASK_KIND)!(state.runtime.ledger.task(taskId));
    task = state.runtime.ledger.task(taskId);
    expect(task.status).toBe('completed');
    const result = task.result as RunbookTaskResult;
    expect(result.outputs.review.data).toMatchObject({ approved: true });
    expect(result.files).toHaveLength(1);
    expect(result.files[0].bytes).toBeGreaterThan(0);
    expect(await fs.readFile(result.files[0].path, 'utf8')).toContain('测试案');
    expect(modelMock.call).toHaveBeenCalledTimes(1);
  });

  it('executes real semantic diff and deterministic data analysis nodes', async () => {
    const taskId = await start([
      { id: 'diff', title: 'Semantic diff', kind: 'semantic-diff', semanticDiff: { leftText: '第一条 甲方应在2026年1月1日支付100元。', rightText: '第一条 甲方应在2026年1月1日支付200元。' } },
      { id: 'analysis', title: 'Analysis', kind: 'data-analysis', dataAnalysis: { operation: 'sum', groupBy: 'region', metric: 'amount', rows: [{ region: 'East', amount: 10 }, { region: 'West', amount: 20 }, { region: 'East', amount: 5 }] } },
    ], []);
    const task = await waitForTask(taskId, ['completed']);
    const result = task.result as RunbookTaskResult;
    const diff = result.outputs.diff.data as SemanticDiffResult;
    const analysis = result.outputs.analysis.data as AnalysisResult;
    expect(diff.summary.semanticChanges).toBeGreaterThan(0);
    expect(diff.disclaimer).toContain('确定性规则');
    expect(analysis.groups.find((group) => group.group === 'East')).toMatchObject({ count: 2, sum: 15 });
    expect(analysis.trace).toContain('SUM(amount)');
  });

  it('runs research as a real child task and attaches captured artifacts', async () => {
    const taskId = await start([{ id: 'research', title: 'Research', kind: 'research', research: { goal: 'Alpha 技术规范', seedUrls: [], maxPages: 1, search: { provider: 'duckduckgo' } } }], []);
    const task = await waitForTask(taskId, ['completed']);
    const result = task.result as RunbookTaskResult;
    const report = result.outputs.research.data as WebResearchReport;
    const child = [...state.runtime.tasks.values()].find((item) => item.parentTaskId === taskId);
    expect(report.sources).toHaveLength(1);
    expect(report.sources[0].contentHash).toBe('hash-alpha');
    expect(report.findings.length).toBeGreaterThan(0);
    expect(child?.kind).toBe('research');
    expect(result.outputs.research.childTaskIds).toEqual([child?.id]);
    expect(result.artifacts.map((artifact) => artifact.kind).sort()).toEqual(['dom', 'screenshot', 'text']);
  });

  it('runs five real team role model calls in a resumable child task', async () => {
    modelMock.call.mockReset().mockImplementation(async (_messages, _config, options) => ({ content: options?.requestId ?? '角色结果', usage: { prompt_tokens: 1, completion_tokens: 1 } }));
    const taskId = await start([{ id: 'team', title: 'Team', kind: 'team', modelId: 'a', team: { goal: 'TEAM_GOAL' } }]);
    const task = await waitForTask(taskId, ['completed']);
    const result = (task.result as RunbookTaskResult).outputs.team.data as TeamResult;
    expect(result.roles.map((role) => role.role)).toEqual(['investigator', 'analyst', 'critic', 'reviewer', 'editor']);
    expect(result.finalContent).toContain(':editor');
    expect(modelMock.call).toHaveBeenCalledTimes(5);
    const child = [...state.runtime.tasks.values()].find((item) => item.parentTaskId === taskId);
    expect(child?.kind).toBe('team');
  });

  it('transcribes meeting audio into turns, actions and source facts', async () => {
    const audioPath = path.join(fixture, 'meeting.wav');
    await fs.writeFile(audioPath, Buffer.alloc(128, 1));
    const taskId = await start([{ id: 'meeting', title: 'Meeting', kind: 'meeting', modelId: 'a', meeting: { path: audioPath, language: 'zh' } }]);
    const task = await waitForTask(taskId, ['completed']);
    const data = (task.result as RunbookTaskResult).outputs.meeting.data as any;
    expect(transcribeMock).toHaveBeenCalledOnce();
    expect(data.text).toContain('明天提交报告');
    expect(data.turns).toHaveLength(2);
    expect(data.actions[0].text).toContain('明天提交报告');
    expect(data.facts.length).toBeGreaterThan(0);
  });

  it('cancels an in-flight node and resumes without losing the checkpoint', async () => {
    let releaseFirst: ((value: { content: string }) => void) | undefined;
    modelMock.call.mockReset().mockImplementationOnce(() => new Promise((resolve) => { releaseFirst = resolve; })).mockResolvedValue({ content: '恢复后的真实结果' });
    const taskId = await start([{ id: 'model', title: 'Model', kind: 'model', modelId: 'a', prompt: 'CANCEL_TEST' }]);
    for (let index = 0; index < 80 && modelMock.call.mock.calls.length < 1; index += 1) await new Promise((resolve) => setTimeout(resolve, 10));
    await state.runtime.ledger.cancel(taskId);
    state.cancellers.get(RUNBOOK_TASK_KIND)!(state.runtime.ledger.task(taskId));
    await waitForTask(taskId, ['cancelled']);
    releaseFirst?.({ content: '取消前的迟到结果' });
    await state.runtime.ledger.start(taskId, true);
    await state.executors.get(RUNBOOK_TASK_KIND)!(state.runtime.ledger.task(taskId));
    const task = state.runtime.ledger.task(taskId);
    expect(task.status).toBe('completed');
    expect((task.result as RunbookTaskResult).outputs.model.text).toBe('恢复后的真实结果');
    expect(modelMock.call).toHaveBeenCalledTimes(2);
  });

  it('rejects new side-effect plugin registration without executing its tests', async () => {
    await expect(registerRunbookPlugin({
      templateVersion: 2,
      manifest: { id: 'write-demo', version: '1.0.0', apiVersion: '1.0.0', kind: 'write', inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] }, outputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] }, permissions: ['writeFile'], writeFile: true },
      code: 'return { text: args.text };',
      tests: [{ name: 'writes text', args: { text: 'done' }, expect: { contains: 'done' } }],
      enabled: true,
    })).rejects.toMatchObject({ code: 'PLUGIN_TEST_FAILED' });
    expect([...state.runtime.tasks.values()].filter((task) => task.kind === 'runbook')).toHaveLength(0);
  });
});
