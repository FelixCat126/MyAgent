import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ModelPricing } from '../../types/usage';
import { estimateTextCost, normalizeTokenUsage } from '../routing/usageMetrics';
import { calculateElapsedMs, createCandidateMetrics } from './metrics';

vi.mock('../routing/usageMetrics', () => ({
  normalizeTokenUsage: vi.fn(),
  estimateTextCost: vi.fn(),
}));

const normalizeMock = vi.mocked(normalizeTokenUsage);
const estimateMock = vi.mocked(estimateTextCost);

beforeEach(() => {
  vi.resetAllMocks();
});

describe('compare metrics', () => {
  it('delegates raw usage normalization and cost estimation to routing utilities', () => {
    const rawUsage = { prompt_tokens: 12, completion_tokens: 8 };
    const usage = { inputTokens: 12, outputTokens: 8, totalTokens: 20 };
    const pricing: ModelPricing = {
      currency: 'USD',
      inputPerMillion: 3,
      outputPerMillion: 15,
    };
    normalizeMock.mockReturnValue(usage);
    estimateMock.mockReturnValue({ cost: 0.156, currency: 'USD' });

    expect(
      createCandidateMetrics({ startedAt: 100, endedAt: 275, rawUsage, pricing })
    ).toEqual({
      elapsedMs: 175,
      usage,
      estimatedCost: 0.156,
      currency: 'USD',
    });
    expect(normalizeMock).toHaveBeenCalledExactlyOnceWith(rawUsage);
    expect(estimateMock).toHaveBeenCalledExactlyOnceWith(usage, pricing);
  });

  it('does not estimate a cost when normalized usage is unavailable', () => {
    normalizeMock.mockReturnValue(undefined);
    expect(createCandidateMetrics({ startedAt: 20, endedAt: 30, rawUsage: null })).toEqual({
      elapsedMs: 10,
      usage: undefined,
      estimatedCost: undefined,
      currency: undefined,
    });
    expect(estimateMock).not.toHaveBeenCalled();
  });

  it('keeps elapsed time non-negative', () => {
    expect(calculateElapsedMs(100, 40)).toBe(0);
  });
});
