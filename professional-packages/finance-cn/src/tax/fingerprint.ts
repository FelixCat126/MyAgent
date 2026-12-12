import { compareText } from './normalize';

/** Stable JSON is used only for review identity, never for amount arithmetic. */
export function stableTaxJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableTaxJson).join(',')}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record).filter((key) => record[key] !== undefined).sort(compareText)
    .map((key) => `${JSON.stringify(key)}:${stableTaxJson(record[key])}`).join(',')}}`;
}

/** Deterministic non-cryptographic fingerprint for stale-review detection. */
export function taxFingerprint(scope: string, value: unknown): string {
  const text = stableTaxJson(value);
  let hash = 14695981039346656037n;
  const mask = (1n << 64n) - 1n;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= BigInt(text.charCodeAt(index));
    hash = (hash * 1099511628211n) & mask;
  }
  return `${scope}-${hash.toString(16).padStart(16, '0')}`;
}
