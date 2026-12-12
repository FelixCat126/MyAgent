// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { RuntimeTask, TaskKind } from '../../src/features/runtime/api';

const state = vi.hoisted(() => ({
  handlers: new Map<string, (...args: any[]) => any>(),
  runtime: null as any,
  executors: new Map<TaskKind, (task: RuntimeTask) => Promise<void>>(),
  userData: '',
}));
const modelMock = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock('electron', () => ({
  app: { getPath: () => state.userData },
  ipcMain: { on: vi.fn(), handle: (channel: string, handler: (...args: any[]) => any) => state.handlers.set(channel, handler) },
}));
vi.mock('./model', () => ({ callModelRequest: modelMock.call }));
vi.mock('../workbench-runtime', async () => {
  const { createRuntimeLedgerMock } = await import('../../src/test/runtimeLedgerMock');
  const mock = createRuntimeLedgerMock();
  state.runtime = mock;
  return {
    ...mock.runtimeModule,
    registerRuntimeTaskExecutor: (kind: TaskKind, executor: (task: RuntimeTask) => Promise<void>) => state.executors.set(kind, executor),
  };
});
import './workflows';
import type { ModelConfig } from '../../src/types';

const model = (id: string): ModelConfig => ({ id, name: id, provider: 'openai', apiUrl: 'https://example.test', modelName: id, isLocal: false, maxTokens: 100, pricing: { currency: 'USD', inputPerMillion: 1, outputPerMillion: 1 } });
let fixture = '';

beforeEach(async () => {
  fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-workflow-'));
  state.userData = fixture;
  modelMock.call.mockReset().mockImplementation(async (messages) => ({ content: `完成：${messages.at(-1)?.content}`, usage: { prompt_tokens: 1, completion_tokens: 2 } }));
});
afterEach(async () => { await fs.rm(fixture, { recursive: true, force: true }); });

describe('workflow execution', () => {
  it('pauses for human review, resumes from checkpoint and exports a real file', async () => {
    const start = state.handlers.get('workflow:start')!;
    const { taskId } = await start({}, {
      templateId: 'legal', title: '事实整理', variables: { 案件: '测试案' },
      models: [model('a')],
      steps: [
        { id: 'analyze', title: '分析', kind: 'model', modelId: 'a', prompt: '分析{案件}' },
        { id: 'review', title: '人工审核', kind: 'review' },
        { id: 'export', title: '导出', kind: 'export', sourceStepId: 'analyze', formats: ['md'] },
      ],
    });
    let task: RuntimeTask;
    for (let i = 0; i < 50; i++) {
      task = state.runtime.ledger.task(taskId);
      if (task.status === 'awaiting_action') break;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    task = state.runtime.ledger.task(taskId);
    expect(task.status).toBe('awaiting_action');
    expect(modelMock.call).toHaveBeenCalledTimes(1);
    expect((task.checkpoint as any).outputs.analyze.text).toContain('测试案');
    expect((task.checkpoint as any).currentStepIndex).toBe(1);

    await state.runtime.ledger.start(taskId, true);
    await state.executors.get('workflow')!(task);
    task = state.runtime.ledger.task(taskId);
    expect(task.status).toBe('completed');
    expect((task.checkpoint as any).currentStepIndex).toBe(3);
    expect((task.result as any).files).toHaveLength(1);
    const content = await fs.readFile((task.result as any).files[0].path, 'utf8');
    expect(content).toContain('完成：分析测试案');
    expect(modelMock.call).toHaveBeenCalledTimes(1);
  });

  it('runs independent DAG steps concurrently and skips failed conditions', async () => {
    const pending = new Map<string, () => void>();
    modelMock.call.mockReset().mockImplementation(async (messages) => {
      const text = messages.at(-1)?.content as string;
      if (text === 'A' || text === 'B') return new Promise((resolve) => pending.set(text, () => resolve({ content: text })));
      return { content: text };
    });
    const { taskId } = await state.handlers.get('workflow:start')!({}, {
      templateId: 'dag', title: 'DAG', variables: {}, models: [model('a')],
      steps: [
        { id: 'a', title: 'A', kind: 'model', modelId: 'a', prompt: 'A' },
        { id: 'b', title: 'B', kind: 'model', modelId: 'a', prompt: 'B' },
        { id: 'c', title: 'C', kind: 'model', modelId: 'a', prompt: 'C', dependsOn: ['a'], condition: { sourceStepId: 'a', equals: 'MATCH' } },
        { id: 'd', title: 'D', kind: 'model', modelId: 'a', prompt: 'D', dependsOn: ['b'] },
      ],
    });
    for (let i = 0; i < 50 && pending.size < 2; i++) await new Promise((resolve) => setTimeout(resolve, 10));
    expect([...pending.keys()].sort()).toEqual(['A', 'B']);
    pending.get('A')!(); pending.get('B')!();
    let task: RuntimeTask;
    for (let i = 0; i < 60; i++) {
      task = state.runtime.ledger.task(taskId);
      if (task.status === 'completed') break;
      if (task.status === 'failed') throw new Error(task.error);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    task = state.runtime.ledger.task(taskId);
    expect(task.status).toBe('completed');
    expect((task.checkpoint as any).completedStepIds.sort()).toEqual(['a', 'b', 'd']);
    expect((task.checkpoint as any).skippedStepIds).toEqual(['c']);
    expect((task.checkpoint as any).currentStepIndex).toBe(4);
  });
});
