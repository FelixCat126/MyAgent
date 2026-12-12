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
import './teams';
import type { ModelConfig } from '../../src/types';

const model = (id: string): ModelConfig => ({ id, name: id, provider: 'openai', apiUrl: 'https://example.test', modelName: id, isLocal: false, maxTokens: 100 });
let fixture = '';
beforeEach(async () => {
  fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-team-'));
  state.userData = fixture;
  execute.mockReset().mockImplementation(async (_messages, _model, options) => ({ content: options.requestId, usage: { prompt_tokens: 1, completion_tokens: 1 } }));
});
afterEach(async () => { await fs.rm(fixture, { recursive: true, force: true }); });

describe('agent team', () => {
  it('runs five roles with independent contexts and persists the final deliverable', async () => {
    const prompts: string[] = [];
    execute.mockImplementation(async (_single, messages, _model, options) => {
      prompts.push(messages.at(-1)?.content as string);
      return { content: options.requestId, usage: { prompt_tokens: 1, completion_tokens: 1 } };
    });
    const { taskId } = await state.handlers.get('team:run')!({}, { goal: 'SECRET_GOAL', models: { fallback: model('a') } });
    let task: RuntimeTask;
    for (let i = 0; i < 60; i++) {
      task = state.runtime.ledger.task(taskId);
      if (task.status === 'completed') break;
      if (task.status === 'failed') throw new Error(task.error);
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    task = state.runtime.ledger.task(taskId);
    expect(task.status).toBe('completed');
    expect(execute).toHaveBeenCalledTimes(5);
    expect(prompts[0]).toContain('SECRET_GOAL');
    expect(prompts[1]).not.toContain('SECRET_GOAL');
    expect((task.result as any).roles.map((role: any) => role.role)).toEqual(['investigator', 'analyst', 'critic', 'reviewer', 'editor']);
    expect((task.result as any).finalContent).toBe(`${taskId}:editor`);
  });
});
