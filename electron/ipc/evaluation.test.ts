// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { RuntimeTask, TaskKind } from '../../src/features/runtime/api';

const state = vi.hoisted(() => ({ handlers: new Map<string, (...args: any[]) => any>(), runtime: null as any, executors: new Map<TaskKind, (task: RuntimeTask) => Promise<void>>(), userData: '' }));
const execute = vi.hoisted(() => vi.fn());
vi.mock('electron', () => ({ app: { getPath: () => state.userData }, ipcMain: { handle: (channel: string, handler: (...args: any[]) => any) => state.handlers.set(channel, handler) } }));
vi.mock('./modelExecution', () => ({ executeModelRequest: execute }));
vi.mock('./model', () => ({ callModelRequest: vi.fn() }));
vi.mock('../workbench-runtime', async () => {
  const { createRuntimeLedgerMock } = await import('../../src/test/runtimeLedgerMock');
  const mock = createRuntimeLedgerMock();
  state.runtime = mock;
  return { ...mock.runtimeModule, registerRuntimeTaskExecutor: (kind: TaskKind, executor: (task: RuntimeTask) => Promise<void>) => state.executors.set(kind, executor) };
});
import './evaluation';
import type { ModelConfig } from '../../src/types';

const model = (id: string): ModelConfig => ({ id, name: id, provider: 'openai', apiUrl: 'https://example.test', modelName: id, isLocal: false, maxTokens: 100 });
let fixture = '';
beforeEach(async () => {
  fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-evaluation-'));
  state.userData = fixture;
  execute.mockReset().mockImplementation(async (_single, _messages, config) => ({ content: config.id === 'a' ? 'ok' : 'wrong', usage: { prompt_tokens: 1, completion_tokens: 1 } }));
});
afterEach(async () => { await fs.rm(fixture, { recursive: true, force: true }); });

describe('evaluation task', () => {
  it('runs cases for each candidate and aggregates independent metrics', async () => {
    const { taskId } = await state.handlers.get('evaluation:run')!({}, {
      cases: [{ id: 'exact', kind: 'chat', prompt: 'test', expected: { exact: 'ok' } }],
      models: [model('a'), model('b')],
    });
    let task: RuntimeTask;
    for (let i = 0; i < 60; i++) {
      task = state.runtime.ledger.task(taskId);
      if (task.status === 'completed') break;
      if (task.status === 'failed') throw new Error(task.error);
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    task = state.runtime.ledger.task(taskId);
    expect(task.status).toBe('completed');
    expect((task.result as any).candidates).toHaveLength(2);
    expect((task.result as any).candidates[0].passRate).toBe(1);
    expect((task.result as any).candidates[1].passRate).toBe(0);
    expect((task.result as any).candidates[0].cases[0].status).toBe('pass');
    expect((task.result as any).candidates[1].cases[0].status).toBe('fail');
  });
});
