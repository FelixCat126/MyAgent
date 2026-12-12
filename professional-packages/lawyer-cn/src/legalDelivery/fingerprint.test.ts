import { describe, expect, it } from 'vitest';
import { fingerprintLegalIntakeResult, legalIntakeFingerprintInput, sha256Hex, stableNormalize, stableStringify } from './fingerprint';
import type { LegalIntakeResult } from '../legalIntake/types';

function intakeResult(): LegalIntakeResult {
  return {
    matter: { id: 'matter-1', title: '买卖合同争议', sources: [] },
    pleading: { templateId: 'sale', fields: [] },
    artifacts: [{ name: '起诉状.docx', path: '/tmp/a.docx', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', size: 10 }],
    summary: '测试摘要',
  } as unknown as LegalIntakeResult;
}

describe('legal delivery fingerprint', () => {
  it('canonicalizes object keys without changing array order or mutating input', () => {
    const input = { z: 1, a: { d: 4, c: 3 }, list: [2, 1], omitted: undefined };
    const before = JSON.stringify(input);
    expect(stableNormalize(input)).toEqual({ a: { c: 3, d: 4 }, list: [2, 1], z: 1 });
    expect(stableStringify(input)).toBe('{"a":{"c":3,"d":4},"list":[2,1],"z":1}');
    expect(JSON.stringify(input)).toBe(before);
  });

  it('hashes bytes and canonical text with SHA-256', () => {
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(sha256Hex(new TextEncoder().encode('abc'))).toBe(sha256Hex('abc'));
  });

  it('ignores generated artifacts, previous deliveries and an existing fingerprint', () => {
    const result = intakeResult();
    const baseline = fingerprintLegalIntakeResult(result);
    const changed = {
      ...result,
      artifacts: [],
      deliveries: [{ generationId: 'delivery-1' }],
      sourceFingerprint: 'stale-value',
    } as unknown as LegalIntakeResult;
    expect(fingerprintLegalIntakeResult(changed)).toBe(baseline);
    expect(legalIntakeFingerprintInput(changed)).not.toHaveProperty('source.deliveries');
    expect(legalIntakeFingerprintInput(changed)).not.toHaveProperty('source.artifacts');
  });

  it('changes for source edits and explicit optional input', () => {
    const result = intakeResult();
    const baseline = fingerprintLegalIntakeResult(result);
    expect(fingerprintLegalIntakeResult({ ...result, summary: '修订摘要' })).not.toBe(baseline);
    expect(fingerprintLegalIntakeResult(result, { taskId: 'task-1' })).not.toBe(baseline);
    expect(fingerprintLegalIntakeResult(result, { b: 2, a: 1 })).toBe(fingerprintLegalIntakeResult(result, { a: 1, b: 2 }));
  });
});
