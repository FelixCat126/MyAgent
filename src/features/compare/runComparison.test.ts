import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TokenUsage } from '../../types/usage';
import { estimateTextCost, normalizeTokenUsage } from '../routing/usageMetrics';
import { runComparison } from './runComparison';
import type {
  ComparisonCandidate,
  ComparisonExecutionOutput,
  ComparisonExecutorContext,
} from './types';

vi.mock('../routing/usageMetrics', () => ({
  normalizeTokenUsage: vi.fn(),
  estimateTextCost: vi.fn(),
}));

const normalizeMock = vi.mocked(normalizeTokenUsage);
const estimateMock = vi.mocked(estimateTextCost);

function candidate(id: string): ComparisonCandidate {
  return {
    id,
    name: `Model ${id.toUpperCase()}`,
    pricing: { currency: 'USD', inputPerMillion: 1, outputPerMillion: 2 },
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  normalizeMock.mockImplementation((raw: unknown) => raw as TokenUsage | undefined);
  estimateMock.mockReturnValue({ cost: 0.02, currency: 'USD' });
});

describe('runComparison', () => {
  it('starts all candidates in parallel and passes the same messages/payload references', async () => {
    const messages = [{ role: 'user', content: 'same input' }];
    const payload = { temperature: 0.4, options: { locale: 'zh' } };
    const resolvers = new Map<string, (output: ComparisonExecutionOutput) => void>();
    const executor = vi.fn(
      ({ candidate: current }: ComparisonExecutorContext<typeof messages, typeof payload>) =>
        new Promise<ComparisonExecutionOutput>(resolve => {
          resolvers.set(current.id, resolve);
        })
    );

    const running = runComparison({
      candidates: [candidate('a'), candidate('b'), candidate('c')],
      messages,
      payload,
      executor,
      now: () => 100,
    });

    expect(executor).toHaveBeenCalledTimes(3);
    executor.mock.calls.forEach(([context], index) => {
      expect(context.messages).toBe(messages);
      expect(context.payload).toBe(payload);
      expect(context.index).toBe(index);
    });

    resolvers.get('c')?.({ content: 'C' });
    resolvers.get('a')?.({ content: 'A' });
    resolvers.get('b')?.({ content: 'B' });
    const result = await running;

    expect(result.candidates.map(item => item.content)).toEqual(['A', 'B', 'C']);
    expect(result.messages).toBe(messages);
    expect(result.payload).toBe(payload);
    expect(result.elapsedMs).toBe(0);
  });

  it('isolates one rejected executor and preserves output, reasoning, usage and cost for others', async () => {
    const result = await runComparison({
      candidates: [candidate('a'), candidate('b'), candidate('c')],
      messages: ['shared message'],
      payload: { stream: false },
      now: () => 500,
      executor: async ({ candidate: current, index }) => {
        if (current.id === 'b') throw new Error('model B failed');
        return {
          content: `answer ${current.id}`,
          reasoning: index === 0 ? 'reasoning A' : undefined,
          usage: { inputTokens: 10 + index, outputTokens: 4, totalTokens: 14 + index },
        };
      },
    });

    expect(result.candidates).toHaveLength(3);
    expect(result.candidates[0]).toMatchObject({
      candidate: { id: 'a' },
      status: 'success',
      content: 'answer a',
      reasoning: 'reasoning A',
      elapsedMs: 0,
      usage: { inputTokens: 10, outputTokens: 4, totalTokens: 14 },
      estimatedCost: 0.02,
      currency: 'USD',
    });
    expect(result.candidates[1]).toMatchObject({
      candidate: { id: 'b' },
      status: 'error',
      content: '',
      error: 'model B failed',
      elapsedMs: 0,
    });
    expect(result.candidates[2]).toMatchObject({
      candidate: { id: 'c' },
      status: 'success',
      content: 'answer c',
      estimatedCost: 0.02,
    });
    expect(result.candidates[1].usage).toBeUndefined();
  });

  it('rejects invalid candidate counts and duplicate ids before invoking the executor', async () => {
    const executor = vi.fn(async () => ({ content: 'unused' }));
    const base = { messages: [], payload: {}, executor, now: () => 0 };

    await expect(runComparison({ ...base, candidates: [candidate('a')] })).rejects.toThrow('2-4');
    await expect(
      runComparison({
        ...base,
        candidates: [candidate('a'), candidate('b'), candidate('c'), candidate('d'), candidate('e')],
      })
    ).rejects.toThrow('2-4');
    await expect(
      runComparison({ ...base, candidates: [candidate('a'), candidate('a')] })
    ).rejects.toThrow('Duplicate comparison candidate id');
    expect(executor).not.toHaveBeenCalled();
  });
});
