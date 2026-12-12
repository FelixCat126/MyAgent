// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Message, ModelConfig } from '../../src/types';

const state = vi.hoisted(() => ({ userData: '' }));
vi.mock('electron', () => ({ app: { getPath: () => state.userData } }));

import { executeModelRequest } from './modelExecution';
import { clearModelExecutions, listModelExecutions } from '../utils/modelExecutionLedger';

const model = (id: string): ModelConfig => ({
  id,
  name: id.toUpperCase(),
  provider: 'openai',
  apiUrl: 'https://example.test/v1',
  modelName: id,
  isLocal: false,
  maxTokens: 128,
  pricing: { currency: 'USD', inputPerMillion: 1, outputPerMillion: 2 },
});
const messages: Message[] = [{ id: 'u', role: 'user', content: 'hello', model: '', timestamp: 1 }];
let fixture = '';

beforeEach(async () => {
  fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-model-execution-'));
  state.userData = fixture;
  await clearModelExecutions();
});
afterEach(async () => { await fs.rm(fixture, { recursive: true, force: true }); });

describe('executeModelRequest', () => {
  it('records normalized usage and estimated cost for the real attempt', async () => {
    const single = vi.fn(async () => ({ content: 'ok', usage: { prompt_tokens: 100, completion_tokens: 50 } }));
    const result = await executeModelRequest(single, messages, model('a'), { requestId: 'r1' });
    expect(result).toMatchObject({ modelId: 'a', usage: { inputTokens: 100, outputTokens: 50, totalTokens: 150 } });
    const records = await listModelExecutions();
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ requestId: 'r1', status: 'success', estimatedCost: 0.0002, currency: 'USD' });
    expect(records[0].firstContentAt).toEqual(expect.any(Number));
    expect(records[0].endedAt).toEqual(expect.any(Number));
  });

  it('uses an explicitly configured fallback after a pre-output 429 and keeps both attempts', async () => {
    const single = vi.fn()
      .mockRejectedValueOnce(Object.assign(new Error('limited'), { response: { status: 429 } }))
      .mockResolvedValueOnce({ content: 'fallback ok', usage: { input_tokens: 2, output_tokens: 3 } });
    const result = await executeModelRequest(single, messages, model('a'), { fallbackModels: [model('b')] });
    expect(result).toMatchObject({ content: 'fallback ok', modelId: 'b', fallbackFromModelId: 'a' });
    expect(single).toHaveBeenCalledTimes(2);
    const records = await listModelExecutions();
    expect(records.map(record => record.status).sort()).toEqual(['failed', 'success']);
    expect(records.map(record => record.modelId).sort()).toEqual(['a', 'b']);
  });

  it.each([401, 400, 403, 404])('does not retry terminal HTTP %s', async (status) => {
    const single = vi.fn().mockRejectedValue(Object.assign(new Error('terminal'), { response: { status } }));
    await expect(executeModelRequest(single, messages, model('a'), { fallbackModels: [model('b')] })).rejects.toThrow();
    expect(single).toHaveBeenCalledTimes(1);
  });

  it('blocks an unpriced remote call under a hard budget before submission', async () => {
    const single = vi.fn();
    const config = { ...model('a'), pricing: undefined, budget: { monthly: 1, hard: true, currency: 'USD' } };
    await expect(executeModelRequest(single, messages, config)).rejects.toThrow('硬预算');
    expect(single).not.toHaveBeenCalled();
  });

  it('retries one empty ordinary-chat response and keeps both real attempts in the ledger', async () => {
    const single = vi.fn()
      .mockResolvedValueOnce({ content: '' })
      .mockResolvedValueOnce({ content: 'warm response' });
    const result = await executeModelRequest(single, messages, model('a'), { requestId: 'cold-empty' });
    expect(result).toMatchObject({ content: 'warm response', modelId: 'a' });
    expect(single).toHaveBeenCalledTimes(2);
    const records = await listModelExecutions();
    expect(records).toHaveLength(2);
    expect(records.map(record => record.status).sort()).toEqual(['failed', 'success']);
    expect(records.every(record => record.modelId === 'a' && record.requestId === 'cold-empty')).toBe(true);
  });

  it('retries one pre-output timeout and then succeeds without switching models', async () => {
    const single = vi.fn()
      .mockRejectedValueOnce(Object.assign(new Error('cold timeout'), { code: 'ETIMEDOUT' }))
      .mockResolvedValueOnce({ content: 'after timeout' });
    const result = await executeModelRequest(single, messages, model('a'));
    expect(result.content).toBe('after timeout');
    expect(single).toHaveBeenCalledTimes(2);
  });

  it('never starts a third same-model attempt after a second timeout', async () => {
    const single = vi.fn().mockRejectedValue(Object.assign(new Error('still cold'), { code: 'ETIMEDOUT' }));
    await expect(executeModelRequest(single, messages, model('a'))).rejects.toThrow();
    expect(single).toHaveBeenCalledTimes(2);
    const records = await listModelExecutions();
    expect(records).toHaveLength(2);
    expect(records.every(record => record.status === 'unknown' && record.errorKind === 'ETIMEDOUT')).toBe(true);
  });

  it('does not retry an empty response after reasoning was emitted', async () => {
    const single = vi.fn().mockResolvedValue({ content: '', reasoning: 'private reasoning' });
    const result = await executeModelRequest(single, messages, model('a'));
    expect(result.reasoning).toBe('private reasoning');
    expect(single).toHaveBeenCalledTimes(1);
  });

  it('does not retry cancellation, terminal responses, or non-chat executions', async () => {
    const cancelled = vi.fn().mockRejectedValue(Object.assign(new Error('cancelled'), { code: 'ERR_CANCELED' }));
    await expect(executeModelRequest(cancelled, messages, model('a'))).rejects.toThrow();
    expect(cancelled).toHaveBeenCalledTimes(1);

    const terminal = vi.fn().mockRejectedValue(Object.assign(new Error('terminal'), { response: { status: 400 } }));
    await expect(executeModelRequest(terminal, messages, model('a'))).rejects.toThrow();
    expect(terminal).toHaveBeenCalledTimes(1);

    const judge = vi.fn().mockRejectedValue(Object.assign(new Error('judge timeout'), { code: 'ETIMEDOUT' }));
    await expect(executeModelRequest(judge, messages, model('a'), { kind: 'judge' })).rejects.toThrow();
    expect(judge).toHaveBeenCalledTimes(1);
  });
});
