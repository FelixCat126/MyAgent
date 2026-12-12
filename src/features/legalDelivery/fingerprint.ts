import { createHash } from 'node:crypto';
import type { LegalIntakeResult } from '../legalIntake/types';

export function stableNormalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableNormalize);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)
      .map(([key, item]) => [key, stableNormalize(item)]));
  }
  return value;
}

export function stableStringify(value: unknown): string {
  return JSON.stringify(stableNormalize(value)) ?? 'null';
}

export function sha256Hex(data: string | Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

/** Generated files and prior deliveries do not define the source being delivered. */
export function legalIntakeFingerprintInput(result: LegalIntakeResult, additionalInput?: unknown): unknown {
  const { artifacts: _artifacts, deliveries: _deliveries, sourceFingerprint: _sourceFingerprint, ...source } = result;
  return { schema: 'legal-delivery-source-v1', source, ...(additionalInput === undefined ? {} : { additionalInput }) };
}

export function fingerprintLegalIntakeResult(result: LegalIntakeResult, additionalInput?: unknown): string {
  return sha256Hex(stableStringify(legalIntakeFingerprintInput(result, additionalInput)));
}
