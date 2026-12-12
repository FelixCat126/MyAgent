import { describe, expect, it } from 'vitest';
import type { ModelPricing, TokenUsage } from '../../types/usage';
import { estimateTextCost, normalizeTokenUsage } from './usageMetrics';

describe('normalizeTokenUsage', () => {
  it('normalizes OpenAI usage and preserves the reported total', () => {
    expect(normalizeTokenUsage({ prompt_tokens: 12, completion_tokens: 8, total_tokens: 20 })).toEqual({
      inputTokens: 12,
      outputTokens: 8,
      totalTokens: 20,
    });
  });

  it('normalizes Anthropic usage and derives a missing total', () => {
    expect(normalizeTokenUsage({ input_tokens: 100, output_tokens: 25 })).toEqual({
      inputTokens: 100,
      outputTokens: 25,
      totalTokens: 125,
    });
  });

  it('normalizes Gemini usage and canonical camel-case usage', () => {
    expect(normalizeTokenUsage({ promptTokenCount: 7, candidatesTokenCount: 3, totalTokenCount: 10 })).toEqual({
      inputTokens: 7,
      outputTokens: 3,
      totalTokens: 10,
    });
    expect(normalizeTokenUsage({ inputTokens: 4, outputTokens: 2 })).toEqual({
      inputTokens: 4,
      outputTokens: 2,
      totalTokens: 6,
    });
  });

  it('finds usage in common provider response wrappers', () => {
    expect(normalizeTokenUsage({ choices: [], usage: { prompt_tokens: 2, completion_tokens: 1 } })).toEqual({
      inputTokens: 2,
      outputTokens: 1,
      totalTokens: 3,
    });
    expect(normalizeTokenUsage({ usageMetadata: { promptTokenCount: 9, candidatesTokenCount: 4 } })).toEqual({
      inputTokens: 9,
      outputTokens: 4,
      totalTokens: 13,
    });
    expect(normalizeTokenUsage({ data: { usage: { input_tokens: 5, output_tokens: 6 } } })).toEqual({
      inputTokens: 5,
      outputTokens: 6,
      totalTokens: 11,
    });
  });

  it('keeps zero and partial counts without inventing missing values', () => {
    expect(normalizeTokenUsage({ inputTokens: 0, outputTokens: 0 })).toEqual({
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
    });
    expect(normalizeTokenUsage({ prompt_tokens: 3 })).toEqual({ inputTokens: 3 });
    expect(normalizeTokenUsage({ totalTokenCount: 3 })).toEqual({ totalTokens: 3 });
  });

  it('returns undefined for absent, non-numeric, non-finite, or negative counts', () => {
    expect(normalizeTokenUsage(undefined)).toBeUndefined();
    expect(normalizeTokenUsage(null)).toBeUndefined();
    expect(normalizeTokenUsage({})).toBeUndefined();
    expect(normalizeTokenUsage({ usage: null })).toBeUndefined();
    expect(normalizeTokenUsage({ prompt_tokens: '10', completion_tokens: 2 })).toBeUndefined();
    expect(normalizeTokenUsage({ inputTokens: Number.NaN })).toBeUndefined();
    expect(normalizeTokenUsage({ outputTokens: Number.POSITIVE_INFINITY })).toBeUndefined();
    expect(normalizeTokenUsage({ inputTokens: 3, outputTokens: -1 })).toBeUndefined();
    expect(normalizeTokenUsage({ inputTokens: 3, totalTokens: -3 })).toBeUndefined();
  });
});

describe('estimateTextCost', () => {
  const pricing: ModelPricing = {
    currency: 'USD',
    inputPerMillion: 2,
    outputPerMillion: 6,
  };

  it('uses actual per-million token prices and includes a configured request price', () => {
    expect(estimateTextCost(
      { inputTokens: 1_000_000, outputTokens: 500_000, totalTokens: 1_500_000 },
      { ...pricing, perRequest: 0.01 }
    )).toEqual({ cost: 5.01, currency: 'USD' });
  });

  it('supports zero usage and zero prices as real measurements', () => {
    expect(estimateTextCost(
      { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
      { currency: 'USD', inputPerMillion: 0, outputPerMillion: 0 }
    )).toEqual({ cost: 0, currency: 'USD' });
  });

  it('does not guess text costs without matching usage and prices', () => {
    expect(estimateTextCost(undefined, pricing)).toBeUndefined();
    expect(estimateTextCost({ inputTokens: 1 }, undefined)).toBeUndefined();
    expect(estimateTextCost({ totalTokens: 100 }, pricing)).toBeUndefined();
    expect(estimateTextCost({ inputTokens: 100 }, { currency: 'USD' })).toBeUndefined();
    expect(estimateTextCost({ inputTokens: 100, outputTokens: 20 }, { currency: 'USD', inputPerMillion: 2 })).toBeUndefined();
    expect(estimateTextCost({ inputTokens: 100 }, { ...pricing, perRequest: 0.1, inputPerMillion: undefined })).toBeUndefined();
    expect(estimateTextCost({ inputTokens: 100 }, { ...pricing, currency: ' ' })).toBeUndefined();
  });

  it('can report a configured request fee when there is no token breakdown to price', () => {
    expect(estimateTextCost({ totalTokens: 50 }, { currency: ' EUR ', perRequest: 0.25 })).toEqual({
      cost: 0.25,
      currency: 'EUR',
    });
  });

  it('rejects negative or non-finite usage and prices instead of producing a cost', () => {
    const usage: TokenUsage = { inputTokens: 10, outputTokens: 5 };
    expect(estimateTextCost({ ...usage, inputTokens: -10 }, pricing)).toBeUndefined();
    expect(estimateTextCost({ ...usage, totalTokens: -1 }, pricing)).toBeUndefined();
    expect(estimateTextCost(usage, { ...pricing, inputPerMillion: -1 })).toBeUndefined();
    expect(estimateTextCost(usage, { ...pricing, outputPerMillion: Number.NaN })).toBeUndefined();
    expect(estimateTextCost(usage, { ...pricing, perRequest: -0.1 })).toBeUndefined();
    expect(estimateTextCost(usage, { ...pricing, perImage: -1 })).toBeUndefined();
    expect(estimateTextCost(usage, { ...pricing, inputPerMillion: Number.MAX_VALUE })).toBeUndefined();
  });
});
