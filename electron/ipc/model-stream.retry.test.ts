// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Readable } from 'node:stream';
import type { Message, ModelConfig } from '../../src/types';

const state = vi.hoisted(() => ({
  handlers: new Map<string, (event: unknown, payload: unknown) => void>(),
  executionSeq: 0,
}));
const axiosPost = vi.hoisted(() => vi.fn());
const ledger = vi.hoisted(() => ({
  beginModelExecution: vi.fn(async (_config?: unknown, _input?: unknown) => `execution-${++state.executionSeq}`),
  finishModelExecution: vi.fn(async (_id: string, _outcome: { status?: string; errorKind?: string }) => undefined),
  markModelExecutionFirstContent: vi.fn((_id: string) => undefined),
}));

vi.mock('electron', () => ({
  ipcMain: {
    on: vi.fn((channel: string, handler: (event: unknown, payload: unknown) => void) => {
      state.handlers.set(channel, handler);
    }),
  },
}));
vi.mock('axios', () => ({ default: { post: axiosPost } }));
vi.mock('../utils/logger', () => ({ rootLogger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('../utils/modelExecutionLedger', () => ({
  ...ledger,
  executionErrorKind: (error: { code?: string; name?: string }) => error?.code ?? error?.name ?? 'Error',
}));

import './model-stream';

const config: ModelConfig = {
  id: 'kimi',
  name: 'k3.1-pro',
  provider: 'custom',
  apiUrl: 'https://api.kimi.com/coding/v1',
  modelName: 'k3.1-pro',
  maxTokens: 128,
  isLocal: false,
};
const messages: Message[] = [{ id: 'u', role: 'user', content: 'hello', model: '', timestamp: 1 }];

function successStream(content: string): Readable {
  return Readable.from([
    `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`,
    'data: [DONE]\n\n',
  ]);
}

function startStream() {
  const sender = { id: 7, send: vi.fn() };
  const handler = state.handlers.get('model-stream-start');
  expect(handler).toBeDefined();
  handler?.({ sender }, { messages, config, streamId: 'stream-cold', requestId: 'request-cold' });
  return sender;
}

beforeEach(() => {
  state.executionSeq = 0;
  axiosPost.mockReset();
  ledger.beginModelExecution.mockClear();
  ledger.finishModelExecution.mockClear();
  ledger.markModelExecutionFirstContent.mockClear();
});

describe('ordinary stream cold-start recovery', () => {
  it('retries a pre-output timeout once and then streams the real answer', async () => {
    axiosPost
      .mockRejectedValueOnce(Object.assign(new Error('cold timeout'), { code: 'ETIMEDOUT' }))
      .mockResolvedValueOnce({ data: successStream('warm stream') });
    const sender = startStream();
    await vi.waitFor(() => expect(sender.send).toHaveBeenCalledWith('model-stream-end', 'stream-cold'), { timeout: 2500 });
    expect(axiosPost).toHaveBeenCalledTimes(2);
    expect(sender.send).toHaveBeenCalledWith('model-stream-delta', 'warm stream', 'stream-cold');
    expect(sender.send).not.toHaveBeenCalledWith('model-stream-error', expect.anything(), 'stream-cold');
    expect(ledger.finishModelExecution).toHaveBeenCalledTimes(2);
    expect(ledger.finishModelExecution.mock.calls[0][1]).toMatchObject({ status: 'unknown', errorKind: 'ETIMEDOUT' });
    expect(ledger.finishModelExecution.mock.calls[1][1]).toMatchObject({ status: 'success' });
  });

  it('retries an empty SSE response once instead of ending the first attempt normally', async () => {
    axiosPost
      .mockResolvedValueOnce({ data: Readable.from([]) })
      .mockResolvedValueOnce({ data: successStream('after empty') });
    const sender = startStream();
    await vi.waitFor(() => expect(sender.send).toHaveBeenCalledWith('model-stream-delta', 'after empty', 'stream-cold'), { timeout: 2500 });
    await vi.waitFor(() => expect(sender.send).toHaveBeenCalledWith('model-stream-end', 'stream-cold'));
    expect(axiosPost).toHaveBeenCalledTimes(2);
    expect(ledger.finishModelExecution.mock.calls[0][1]).toMatchObject({ status: 'failed', errorKind: 'EMPTY_RESPONSE' });
    expect(ledger.finishModelExecution.mock.calls[1][1]).toMatchObject({ status: 'success' });
  });

  it('never starts a third request after the second timeout', async () => {
    axiosPost.mockRejectedValue(Object.assign(new Error('still cold'), { code: 'ETIMEDOUT' }));
    const sender = startStream();
    await vi.waitFor(() => expect(sender.send).toHaveBeenCalledWith('model-stream-error', expect.any(String), 'stream-cold'), { timeout: 2500 });
    await vi.waitFor(() => expect(sender.send).toHaveBeenCalledWith('model-stream-end', 'stream-cold'));
    expect(axiosPost).toHaveBeenCalledTimes(2);
    expect(ledger.finishModelExecution).toHaveBeenCalledTimes(2);
  });

  it('does not retry a cancelled stream', async () => {
    axiosPost.mockRejectedValue(Object.assign(new Error('cancelled'), { name: 'CanceledError', code: 'ERR_CANCELED' }));
    const sender = startStream();
    await vi.waitFor(() => expect(sender.send).toHaveBeenCalledWith('model-stream-end', 'stream-cold'));
    expect(axiosPost).toHaveBeenCalledTimes(1);
    expect(ledger.finishModelExecution).toHaveBeenCalledWith('execution-1', expect.objectContaining({ status: 'cancelled', errorKind: 'ERR_CANCELED' }));
  });

  it('reports max_tokens exhaustion explicitly when reasoning hits finish_reason=length with no content', async () => {
    axiosPost.mockResolvedValueOnce({
      data: Readable.from([
        `data: ${JSON.stringify({ choices: [{ delta: { reasoning_content: '正在深度思考...' } }] })}\n\n`,
        `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'length' }] })}\n\n`,
        'data: [DONE]\n\n',
      ]),
    });
    const sender = startStream();
    await vi.waitFor(() => expect(sender.send).toHaveBeenCalledWith('model-stream-end', 'stream-cold'), { timeout: 2500 });
    expect(axiosPost).toHaveBeenCalledTimes(1);
    expect(sender.send).toHaveBeenCalledWith('model-stream-error', expect.stringContaining('max_tokens'), 'stream-cold');
    expect(ledger.finishModelExecution).toHaveBeenCalledWith('execution-1', expect.objectContaining({ status: 'failed', errorKind: 'TRUNCATED' }));
  });
});
