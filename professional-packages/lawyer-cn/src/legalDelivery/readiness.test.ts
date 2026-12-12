import { describe, expect, it } from 'vitest';
import type { LegalIntakeResult } from '../legalIntake/types';
import { assertLegalFinalDelivery, legalDeliveryReadiness } from './readiness';

function result(authority: Record<string, unknown>): LegalIntakeResult {
  return {
    revision: 3,
    matter: {
      contradictions: [], missingItems: [], sources: [], authorities: [authority],
    },
    pleading: { issues: [] },
    reviewDecisions: [],
  } as unknown as LegalIntakeResult;
}

const verified = {
  id: 'authority-1', law: '测试法', article: '第一条', status: 'official-verified',
  contentHash: 'a'.repeat(64), checkedAt: 123,
};

describe('legal delivery readiness', () => {
  it('requires current business review and exact authority snapshot metadata for final', () => {
    expect(legalDeliveryReadiness(result(verified)).readyForFinalDelivery).toBe(true);
    expect(() => assertLegalFinalDelivery(result(verified))).not.toThrow();
    for (const authority of [
      { ...verified, status: 'official-pending' },
      { ...verified, status: 'official-verified', contentHash: undefined },
      { ...verified, contentHash: 'not-a-hash' },
      { ...verified, checkedAt: undefined },
      { ...verified, repealed: true },
    ]) {
      expect(legalDeliveryReadiness(result(authority)).readyForFinalDelivery).toBe(false);
      expect(() => assertLegalFinalDelivery(result(authority))).toThrow('工作草稿');
    }
  });

  it('keeps incomplete legacy results draft-only instead of crashing or trusting a stored summary', () => {
    const legacy = {
      revision: 1,
      matter: { sources: [], authorities: [] },
      pleading: { issues: [] },
      reviewSummary: { readyForFinalDelivery: true },
    } as unknown as LegalIntakeResult;
    expect(legalDeliveryReadiness(legacy)).toMatchObject({
      readyForFinalDelivery: false,
      reviewSummary: { reviseRequiredCount: 1, readyForFinalDelivery: false },
    });
    expect(() => assertLegalFinalDelivery(legacy)).toThrow('工作草稿');
  });
});
