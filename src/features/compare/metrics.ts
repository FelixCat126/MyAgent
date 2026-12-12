import type { ModelPricing, TokenUsage } from '../../types/usage';
import { estimateTextCost, normalizeTokenUsage } from '../routing/usageMetrics';

export interface CandidateMetricsInput {
  startedAt: number;
  endedAt: number;
  rawUsage?: unknown;
  pricing?: ModelPricing;
}

export interface CandidateMetrics {
  elapsedMs: number;
  usage?: TokenUsage;
  estimatedCost?: number;
  currency?: string;
}

export function calculateElapsedMs(startedAt: number, endedAt: number): number {
  return Math.max(0, endedAt - startedAt);
}

/** 用量解析和文本费用估算只委托给 routing 的统一实现。 */
export function createCandidateMetrics(input: CandidateMetricsInput): CandidateMetrics {
  const usage = normalizeTokenUsage(input.rawUsage);
  const estimate = usage ? estimateTextCost(usage, input.pricing) : undefined;
  return {
    elapsedMs: calculateElapsedMs(input.startedAt, input.endedAt),
    usage,
    estimatedCost: estimate?.cost,
    currency: estimate?.currency,
  };
}
