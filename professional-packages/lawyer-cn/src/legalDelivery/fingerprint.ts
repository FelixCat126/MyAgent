import { sha256Hex } from '../shared/sha256';
import { stableNormalize, stableStringify } from '../shared/stable';
import type { LegalIntakeResult } from '../legalIntake/types';

export { stableNormalize, stableStringify, sha256Hex };

/** Generated files and prior deliveries do not define the source being delivered. */
export function legalIntakeFingerprintInput(result: LegalIntakeResult, additionalInput?: unknown): unknown {
  const { artifacts: _artifacts, deliveries: _deliveries, sourceFingerprint: _sourceFingerprint, ...source } = result;
  return { schema: 'legal-delivery-source-v1', source, ...(additionalInput === undefined ? {} : { additionalInput }) };
}

export function fingerprintLegalIntakeResult(result: LegalIntakeResult, additionalInput?: unknown): string {
  return sha256Hex(stableStringify(legalIntakeFingerprintInput(result, additionalInput)));
}
