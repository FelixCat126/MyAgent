// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RuntimeTask, TaskKind } from '../../src/features/runtime/api';
import type { ModelConfig } from '../../src/types';

const state = vi.hoisted(() => ({ handlers: new Map<string, (...args: any[]) => any>(), runtime: null as any, executors: new Map<TaskKind, (task: RuntimeTask) => Promise<void>>() }));
const capture = vi.hoisted(() => vi.fn());
const search = vi.hoisted(() => vi.fn());
const execute = vi.hoisted(() => vi.fn());
vi.mock('electron', () => ({ app: { getPath: () => '/tmp/myagent-research-test' }, ipcMain: { handle: (channel: string, handler: (...args: any[]) => any) => state.handlers.set(channel, handler) } }));
vi.mock('./researchBrowser', () => ({ ResearchBrowserSession: class { capture = capture; close = vi.fn(async () => undefined); } }));
vi.mock('./researchSearch', () => ({ searchResearchWeb: search }));
vi.mock('./evidenceRepository', () => ({ registerEvidenceArtifactNow: vi.fn(async (input) => ({ ...input, id: 'repo', sha256: 'x', size: 1, mimetype: 'text/plain', mimeType: 'text/plain', createdAt: 1 })) }));
vi.mock('./modelExecution', () => ({ executeModelRequest: execute }));
vi.mock('./model', () => ({ callModelRequest: vi.fn() }));
vi.mock('../workbench-runtime', async () => {
  const { createRuntimeLedgerMock } = await import('../../src/test/runtimeLedgerMock');
  const mock = createRuntimeLedgerMock();
  state.runtime = mock;
  return { ...mock.runtimeModule, registerRuntimeTaskExecutor: (kind: TaskKind, executor: (task: RuntimeTask) => Promise<void>) => state.executors.set(kind, executor) };
});
import './research';

const model: ModelConfig = { id: 'm', name: '研究员', provider: 'openai', apiUrl: 'https://model.test', modelName: 'm', isLocal: false, maxTokens: 1000 };

beforeEach(() => {
  capture.mockReset(); search.mockReset(); execute.mockReset();
  search.mockResolvedValue([{ url: 'https://example.test/start', title: 'Alpha 首页', snippet: '', depth: 0, origin: 'search' }]);
  capture.mockImplementation(async (candidate, ref) => ({
    ref, requestedUrl: candidate.url, url: candidate.url, title: candidate.title,
    text: `这是 ${candidate.title} 的 Alpha 来源正文，包含可复核的完整事实。`, excerpt: 'Alpha 来源正文',
    contentHash: ref, capturedAt: 1, screenshotPath: `/tmp/${ref}.png`, domPath: `/tmp/${ref}.html`, textPath: `/tmp/${ref}.txt`,
    links: ref === 'W1' ? [{ text: 'Alpha 技术规范', url: 'https://example.test/spec' }] : [],
    depth: candidate.depth, origin: candidate.origin, warnings: [],
  }));
  execute.mockResolvedValue({ content: '{"summary":"综合摘要","findings":[{"text":"有依据的结论","sourceRefs":["W1","W99"]}]}', modelName: '研究员', modelId: 'm' });
});

describe('deep research durable task', () => {
  it('searches, captures pages, follows evidence links and validates model citations', async () => {
    const response = await state.handlers.get('research:run')!({}, { goal: 'Alpha 技术', seedUrls: [], maxPages: 2, search: { provider: 'duckduckgo' }, model });
    expect(response.ok).toBe(true);
    let task: RuntimeTask | undefined;
    for (let index = 0; index < 80; index += 1) {
      const current = state.runtime.ledger.task(response.taskId) as RuntimeTask;
      task = current;
      if (['completed', 'failed'].includes(current.status)) break;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(task?.status).toBe('completed');
    const report = task?.result as any;
    expect(report.sources).toHaveLength(2);
    expect(capture).toHaveBeenCalledTimes(2);
    expect(report.sources[1].origin).toBe('follow');
    expect(report.findings).toEqual([{ text: '有依据的结论', sourceRefs: ['W1'] }]);
    expect(report.sources[0].domPath).toBe('/tmp/W1.html');
    expect(report.sources[0].screenshotPath).toBe('/tmp/W1.png');
    expect(state.executors.get('research')).toBeTypeOf('function');
  });
});
