// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  assertProfessionalPackFinalReview,
  assertRuleSetEffectiveAt,
  isProductionRuleSet,
  isProfessionalPackPublication,
  isProfessionalPackPublishedArtifact,
  isVerifiedOfficialSnapshot,
  hasProfessionalPackArtifactMetadata,
  isProfessionalPackDeliveryClassification,
  isProfessionalPackRuleBasis,
  resolveProfessionalPackDeliveryClassification,
} from './resultProtocol';

const HASH = 'a'.repeat(64);
const artifact = { kind: 'workbook', name: '对账结果.xlsx', path: '/managed/result.xlsx', type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', size: 10, sha256: HASH };

describe('professional result protocol', () => {
  it('requires real file metadata and a published receipt', () => {
    expect(isProfessionalPackPublishedArtifact(artifact)).toBe(true);
    const { kind: _kind, ...withoutKind } = artifact;
    expect(hasProfessionalPackArtifactMetadata(withoutKind)).toBe(true);
    expect(hasProfessionalPackArtifactMetadata({ ...withoutKind, sha256: undefined })).toBe(true);
    expect(hasProfessionalPackArtifactMetadata({ ...withoutKind, kind: 'invalid' })).toBe(false);
    expect(isProfessionalPackPublishedArtifact({ ...artifact, size: undefined })).toBe(false);
    expect(isProfessionalPackPublishedArtifact({ ...artifact, sha256: 'missing' })).toBe(false);
    expect(isProfessionalPackPublication({ published: true, externalSubmission: false, generationId: 'gen-1', lineageId: 'lineage-1', revision: 1, artifacts: [artifact] })).toBe(true);
    expect(isProfessionalPackPublication({ published: false, externalSubmission: false, generationId: 'gen-1', lineageId: 'lineage-1', revision: 1, artifacts: [artifact] })).toBe(false);
    expect(isProfessionalPackPublication({ published: true, externalSubmission: false, generationId: 'gen-1', lineageId: 'lineage-1', revision: 1, artifacts: [] })).toBe(false);
  });

  it('validates explicit rule-free, no-route and signed-resource delivery classifications', () => {
    const ruleFree = { kind: 'rule-free-deterministic', reason: 'Deterministic source reconciliation only.' } as const;
    const noRoute = { kind: 'no-cross-border-rule-required', asOf: '2026-06-15', reason: 'No active cross-border route.' } as const;
    const signed = {
      kind: 'signed-rule-resources', asOf: '2026-06-15',
      resources: [{ ruleSetId: 'tax-v1', relativePath: 'rules/tax.json', sha256: HASH }],
    } as const;
    const ruleFreeFinal = { mode: 'final', testDraft: false, readyForFinalDelivery: true, ruleBasis: ruleFree } as const;
    const noRouteFinal = { ...ruleFreeFinal, ruleBasis: noRoute };
    const signedFinal = { ...ruleFreeFinal, ruleBasis: signed };
    expect(isProfessionalPackRuleBasis(ruleFree)).toBe(true);
    expect(isProfessionalPackRuleBasis(noRoute)).toBe(true);
    expect(isProfessionalPackRuleBasis(signed)).toBe(true);
    expect(isProfessionalPackDeliveryClassification(ruleFreeFinal)).toBe(true);
    expect(isProfessionalPackDeliveryClassification(noRouteFinal)).toBe(true);
    expect(isProfessionalPackDeliveryClassification(signedFinal)).toBe(true);
    expect(isProfessionalPackDeliveryClassification({ ...ruleFreeFinal, mode: 'draft', readyForFinalDelivery: false })).toBe(true);
    expect(resolveProfessionalPackDeliveryClassification({
      generationId: 'generation-one', classification: signedFinal,
      mode: 'final', testDraft: false, readyForFinalDelivery: true, ruleBasis: signed,
    })).toEqual(signedFinal);
    expect(resolveProfessionalPackDeliveryClassification({
      generationId: 'generation-no-route', classification: noRouteFinal,
      mode: 'final', testDraft: false, readyForFinalDelivery: true, ruleBasis: noRoute,
    })).toEqual(noRouteFinal);

    for (const invalid of [
      { ...ruleFreeFinal, mode: 'production' },
      { ...ruleFreeFinal, testDraft: true },
      { ...ruleFreeFinal, readyForFinalDelivery: false },
      { ...ruleFreeFinal, ruleBasis: { kind: 'rule-free-deterministic', reason: ' ' } },
      { ...ruleFreeFinal, ruleBasis: { kind: 'legacy-unclassified', reason: 'Not an explicit final basis.' } },
      { ...noRouteFinal, ruleBasis: { ...noRoute, asOf: '2026-02-31' } },
      { ...noRouteFinal, ruleBasis: { ...noRoute, reason: '' } },
      { ...signedFinal, ruleBasis: { ...signed, asOf: undefined } },
      { ...signedFinal, ruleBasis: { ...signed, asOf: '2026-02-31' } },
      { ...signedFinal, ruleBasis: { ...signed, resources: [] } },
      { ...signedFinal, ruleBasis: { ...signed, resources: [{ ...signed.resources[0], sha256: 'bad' }] } },
      { ...signedFinal, ruleBasis: { ...signed, resources: [{ ...signed.resources[0], relativePath: '../rule.json' }] } },
    ]) {
      expect(isProfessionalPackDeliveryClassification(invalid)).toBe(false);
      expect(() => resolveProfessionalPackDeliveryClassification(invalid)).toThrow(/分类|final/);
    }
  });

  it('fails closed only for absent legacy metadata and rejects malformed or contradictory declarations', () => {
    expect(resolveProfessionalPackDeliveryClassification({ schemaVersion: 1 })).toEqual({
      mode: 'draft', testDraft: true, readyForFinalDelivery: false,
      ruleBasis: { kind: 'legacy-unclassified', reason: expect.stringMatching(/\S/) },
    });
    const fallback = resolveProfessionalPackDeliveryClassification(undefined);
    expect(isProfessionalPackDeliveryClassification(fallback)).toBe(true);
    expect(isProfessionalPackDeliveryClassification({ ...fallback, mode: 'final' })).toBe(false);
    for (const malformed of [
      null,
      { mode: 'final', reviewStatus: 'verified' },
      { mode: 'draft' },
      { classification: undefined },
      { classification: null },
    ]) {
      expect(() => resolveProfessionalPackDeliveryClassification(malformed)).toThrow(/分类|final/);
    }
    const classification = {
      mode: 'draft', testDraft: false, readyForFinalDelivery: false,
      ruleBasis: { kind: 'rule-free-deterministic', reason: 'Source-only deterministic calculation.' },
    } as const;
    expect(() => resolveProfessionalPackDeliveryClassification({ classification, mode: 'final' })).toThrow(/不一致/);
    expect(() => resolveProfessionalPackDeliveryClassification({ classification, testDraft: true })).toThrow(/不一致/);
  });

  it('fails closed for explicit final review blockers without inventing rules for absent metadata', () => {
    const final = {
      mode: 'final', testDraft: false, readyForFinalDelivery: true,
      ruleBasis: { kind: 'rule-free-deterministic', reason: 'Deterministic source reconciliation.' },
    } as const;
    expect(() => assertProfessionalPackFinalReview(final, { schemaVersion: 1 })).not.toThrow();
    expect(() => assertProfessionalPackFinalReview(final, {
      review: { readyForFinalDelivery: true, pendingCount: 0, rejectedCount: 0, reviseRequiredCount: 0 },
      issues: [{ status: 'reviewed', resolution: 'review' }],
    })).not.toThrow();
    for (const metadata of [
      { review: { status: 'pending', readyForFinalDelivery: true } },
      { reviewSummary: { reviewStatus: 'rejected', readyForFinalDelivery: true } },
      { reviewSummary: { readyForFinalDelivery: false } },
      { reviewSummary: { readyForFinalDelivery: true, pendingCount: 1 } },
      { reviewSummary: { readyForFinalDelivery: true, rejectedCount: 1 } },
      { reviewSummary: { readyForFinalDelivery: true, reviseRequiredCount: 1 } },
      { issues: [{ status: 'pending' }] },
      { issues: [{ status: 'rejected' }] },
      { issues: [{ status: 'revise-required' }] },
      { issues: [{ status: 'reviewed', resolution: 'revise' }] },
      { review: null },
      { reviewSummary: { readyForFinalDelivery: 'yes' } },
      { issues: {} },
    ]) {
      expect(() => assertProfessionalPackFinalReview(final, metadata)).toThrow(/复核|修订|矛盾|必须是/);
    }
    const draft = { ...final, mode: 'draft', readyForFinalDelivery: false } as const;
    expect(() => assertProfessionalPackFinalReview(draft, { issues: [{ status: 'pending' }] })).not.toThrow();
  });

  it('rejects synthetic and test-only rules from production', () => {
    const rule = {
      ruleSetId: 'rule-1', version: '1', jurisdiction: 'CN', effectiveFrom: '2026-01-01', effectiveTo: null,
      issuer: 'official-source', source: 'https://example.invalid/official', retrievedAt: '2026-02-01T00:00:00Z',
      reviewStatus: 'verified', synthetic: false, testOnly: false, hash: HASH,
    } as const;
    expect(isProductionRuleSet(rule)).toBe(true);
    expect(isProductionRuleSet({ ...rule, synthetic: true })).toBe(false);
    expect(isProductionRuleSet({ ...rule, testOnly: true })).toBe(false);
    expect(isProductionRuleSet({ ...rule, issuer: 'STRUCTURAL-TEST-NOT-OFFICIAL' })).toBe(false);
    expect(isProductionRuleSet({ ...rule, ruleSetId: 'TEST-ONLY-NOT-A-POLICY-RULE' })).toBe(false);
    expect(isProductionRuleSet({ ...rule, source: 'SYNTHETIC_TEST_SOURCE' })).toBe(false);
    expect(isProductionRuleSet({ ...rule, reviewStatus: 'pending' })).toBe(false);
    expect(isProductionRuleSet({ ...rule, effectiveFrom: 'not-a-date' })).toBe(false);
    expect(isProductionRuleSet({ ...rule, effectiveFrom: '2026-02-31' })).toBe(false);
    expect(isProductionRuleSet({ ...rule, effectiveTo: '2026-02-30' })).toBe(false);
    expect(isProductionRuleSet({ ...rule, effectiveFrom: '2026-02-01', effectiveTo: '2026-01-31' })).toBe(false);
    expect(() => assertRuleSetEffectiveAt(rule, '2026-02-01')).not.toThrow();
    expect(() => assertRuleSetEffectiveAt(rule, '2026-02-31')).toThrow('asOf');
    expect(() => assertRuleSetEffectiveAt(rule, '2025-12-31')).toThrow('尚未生效');
    expect(() => assertRuleSetEffectiveAt({ ...rule, effectiveTo: '2026-01-31' }, '2026-02-01')).toThrow('已失效');
  });

  it('requires a verified official snapshot with a real content hash', () => {
    const snapshot = { source: 'official', finalUrl: 'https://example.invalid/rule', capturedAt: '2026-02-01T00:00:00Z', contentHash: HASH, status: 'verified' };
    expect(isVerifiedOfficialSnapshot(snapshot)).toBe(true);
    expect(isVerifiedOfficialSnapshot({ ...snapshot, status: 'pending' })).toBe(false);
    expect(isVerifiedOfficialSnapshot({ ...snapshot, contentHash: 'unknown' })).toBe(false);
  });
});
