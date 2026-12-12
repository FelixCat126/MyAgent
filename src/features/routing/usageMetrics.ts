import type { ModelPricing, TokenUsage } from '../../types/usage';

type UnknownRecord = Record<string, unknown>;

const INPUT_TOKEN_KEYS = ['inputTokens', 'prompt_tokens', 'input_tokens', 'promptTokenCount'] as const;
const OUTPUT_TOKEN_KEYS = ['outputTokens', 'completion_tokens', 'output_tokens', 'candidatesTokenCount'] as const;
const TOTAL_TOKEN_KEYS = ['totalTokens', 'total_tokens', 'totalTokenCount'] as const;
const ALL_TOKEN_KEYS = [...INPUT_TOKEN_KEYS, ...OUTPUT_TOKEN_KEYS, ...TOTAL_TOKEN_KEYS];
const PRICE_KEYS = ['inputPerMillion', 'outputPerMillion', 'perImage', 'perVideo', 'perRequest'] as const;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValidNonNegativeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function findUsageRecord(raw: unknown): UnknownRecord | undefined {
  if (!isRecord(raw)) return undefined;

  const queue: Array<{ value: UnknownRecord; depth: number }> = [{ value: raw, depth: 0 }];
  const seen = new Set<UnknownRecord>();

  while (queue.length > 0) {
    const current = queue.shift();
    if (!current || seen.has(current.value)) continue;
    seen.add(current.value);

    if (ALL_TOKEN_KEYS.some((key) => key in current.value)) return current.value;
    if (current.depth >= 3) continue;

    for (const key of ['usage', 'usageMetadata', 'data', 'response']) {
      const nested = current.value[key];
      if (isRecord(nested)) queue.push({ value: nested, depth: current.depth + 1 });
    }
  }

  return undefined;
}

interface TokenCount {
  present: boolean;
  valid: boolean;
  value?: number;
}

function readTokenCount(record: UnknownRecord, keys: readonly string[]): TokenCount {
  let present = false;
  let value: number | undefined;

  for (const key of keys) {
    if (!(key in record)) continue;
    const candidate = record[key];
    // Providers occasionally use null for a count they did not report.
    if (candidate === undefined || candidate === null) continue;
    present = true;
    if (!isValidNonNegativeNumber(candidate)) return { present: true, valid: false };
    if (value === undefined) value = candidate;
  }

  return { present, valid: true, value };
}

/**
 * Normalize provider-reported token counts without estimating from text.
 * Returns undefined when no count was reported or any reported count is invalid.
 */
export function normalizeTokenUsage(raw: unknown): TokenUsage | undefined {
  const record = findUsageRecord(raw);
  if (!record) return undefined;

  const input = readTokenCount(record, INPUT_TOKEN_KEYS);
  const output = readTokenCount(record, OUTPUT_TOKEN_KEYS);
  const total = readTokenCount(record, TOTAL_TOKEN_KEYS);
  if (!input.valid || !output.valid || !total.valid) return undefined;
  if (!input.present && !output.present && !total.present) return undefined;

  let totalTokens = total.value;
  if (totalTokens === undefined && input.value !== undefined && output.value !== undefined) {
    totalTokens = input.value + output.value;
    if (!Number.isFinite(totalTokens)) return undefined;
  }

  return {
    ...(input.value !== undefined ? { inputTokens: input.value } : {}),
    ...(output.value !== undefined ? { outputTokens: output.value } : {}),
    ...(totalTokens !== undefined ? { totalTokens } : {}),
  };
}

/**
 * Estimate only costs supported by both reported usage and configured prices.
 * Positive input/output counts require their respective price; otherwise the
 * estimate would be incomplete and is rejected. A configured per-request price
 * is included once. Media prices are validated but never charged here.
 */
export function estimateTextCost(
  usage: TokenUsage | null | undefined,
  pricing: ModelPricing | null | undefined
): { cost: number; currency: string } | undefined {
  const normalized = normalizeTokenUsage(usage);
  if (!normalized || !pricing) return undefined;
  if (typeof pricing.currency !== 'string' || !pricing.currency.trim()) return undefined;

  for (const key of PRICE_KEYS) {
    const value = pricing[key];
    if (value !== undefined && !isValidNonNegativeNumber(value)) return undefined;
  }

  const inputTokens = normalized.inputTokens;
  const outputTokens = normalized.outputTokens;
  const inputPrice = pricing.inputPerMillion;
  const outputPrice = pricing.outputPerMillion;

  if (inputTokens !== undefined && inputTokens > 0 && inputPrice === undefined) return undefined;
  if (outputTokens !== undefined && outputTokens > 0 && outputPrice === undefined) return undefined;

  let cost = 0;
  let hasCostComponent = false;
  if (inputTokens !== undefined && inputPrice !== undefined) {
    cost += (inputTokens * inputPrice) / 1_000_000;
    hasCostComponent = true;
  }
  if (outputTokens !== undefined && outputPrice !== undefined) {
    cost += (outputTokens * outputPrice) / 1_000_000;
    hasCostComponent = true;
  }
  if (pricing.perRequest !== undefined) {
    cost += pricing.perRequest;
    hasCostComponent = true;
  }

  if (!hasCostComponent || !Number.isFinite(cost) || cost < 0) return undefined;
  return { cost, currency: pricing.currency.trim() };
}
