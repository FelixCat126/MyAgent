import { describe, expect, it } from 'vitest';
import { run } from '../engine';
import { legalIntakeDemoDocuments } from '../legalIntake/fixtures';
import type { LegalIntakeResult } from '../legalIntake/types';
import type { LegalLossClaimInput } from '../legalPro/types';
import { fingerprintLegalIntakeResult } from './fingerprint';
import { assertLegalFinalDelivery, legalDeliveryReadiness } from './readiness';
import { legalCurrentReviewIssues, lawyerMatterWorkspaceData } from '../matters/legal';

function claim(): LegalLossClaimInput {
  return {
    scenarioId: 'conservative', reason: '当前清单律师复核测试',
    input: { currency: 'CNY', items: [{ id: 'principal', label: '材料支持的损失', kind: 'principal', amount: '1000', evidenceIds: ['source-contract-1-contract01'], explanation: '用户主张暂计', conservativeFactor: '0.5' }] },
  };
}

function reviewedResult(): LegalIntakeResult {
  const built = run({ action: 'intake.synthesize', documents: legalIntakeDemoDocuments(), lossClaim: claim(), revision: 4, lineageId: 'final-loss' });
  const result = structuredClone((built.output as any).result) as LegalIntakeResult;
  result.matter.contradictions = [];
  result.matter.missingItems = [];
  result.matter.authorities = [];
  result.matter.sources = result.matter.sources.map((source) => ({ ...source, duplicateOf: undefined, ocrPages: [] }));
  result.pleading.issues = [];
  result.rejectedSources = [];
  const pending = legalCurrentReviewIssues(result).filter((issue) => issue.resolution === 'review' && issue.status === 'pending');
  expect(pending.map((issue) => issue.code)).toEqual(['loss-claim-current-review']);
  result.reviewDecisions = pending.map((issue) => ({ itemId: issue.id, fingerprint: issue.fingerprint, revision: issue.revision, decision: 'reviewed', reviewer: '承办律师', reason: '已对照当前清单和证据复核', decidedAt: 100 }));
  return result;
}

describe('loss claim final delivery gate', () => {
  it('allows final only after review of the exact current loss list fingerprint', () => {
    const result = reviewedResult();
    expect(legalDeliveryReadiness(result)).toMatchObject({ readyForFinalDelivery: true, lossErrors: [], selectedLossScenario: { id: 'conservative', total: '500.00' } });
    expect(() => assertLegalFinalDelivery(result)).not.toThrow();

    const changed = structuredClone(result);
    changed.matter.lossClaim!.scenarioId = 'best';
    expect(legalCurrentReviewIssues(changed).find((issue) => issue.code === 'loss-claim-current-review')?.status).toBe('pending');
    expect(legalDeliveryReadiness(changed).readyForFinalDelivery).toBe(false);
    const previousFingerprint = fingerprintLegalIntakeResult(result);
    changed.deliveries = [{ generationId: 'old-delivery', sourceFingerprint: previousFingerprint, revision: 4 } as any];
    const workspace = lawyerMatterWorkspaceData({ matterId: 'workspace-loss', tasks: [{ id: 'task-loss', kind: 'legal-intake', status: 'completed', updatedAt: 1, workspaceId: 'workspace-loss', result: changed }] });
    expect(workspace.deliveryFreshness).toBe('stale');
    expect(fingerprintLegalIntakeResult(changed)).not.toBe(previousFingerprint);
  });

  it('blocks unknown evidence, non-CNY, duplicate items, invalid factors and invalid interest', () => {
    const base = reviewedResult();
    const variants: Array<{ name: string; expected: string; mutate: (result: LegalIntakeResult) => void }> = [
      { name: 'unknown evidence', expected: '未知 evidenceIds', mutate: (result) => { result.matter.lossClaim!.input.items[0].evidenceIds = ['evidence-not-in-matter']; } },
      { name: 'non CNY', expected: '仅支持 CNY', mutate: (result) => { result.matter.lossClaim!.input.currency = 'USD'; result.matter.loss!.currency = 'USD'; } },
      { name: 'duplicate items', expected: '不能重复', mutate: (result) => { result.matter.lossClaim!.input.items.push(structuredClone(result.matter.lossClaim!.input.items[0])); } },
      { name: 'invalid factor', expected: '情景系数', mutate: (result) => { result.matter.lossClaim!.input.items[0].conservativeFactor = '1.01'; } },
      { name: 'invalid interest', expected: '非负 Decimal', mutate: (result) => { result.matter.lossClaim!.input.interest = { principal: '-1', annualRate: '0.1', start: '2026-01-01', end: '2026-01-02' }; } },
    ];
    for (const variant of variants) {
      const result = structuredClone(base);
      variant.mutate(result);
      expect(legalDeliveryReadiness(result).readyForFinalDelivery, variant.name).toBe(false);
      expect(legalDeliveryReadiness(result).lossErrors.join('\n'), variant.name).toContain(variant.expected);
      expect(() => assertLegalFinalDelivery(result), variant.name).toThrow(variant.expected);
    }
  });
});
