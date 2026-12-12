import { describe, expect, it } from 'vitest';
import { run } from '../src/engine';
import {
  calculateLegalPostDecision,
  legalPostDecisionMarkdown,
  legalPostDecisionPublicArtifact,
} from '../src/legalPostDecision';
import { POST_DECISION_SECRETS, postDecisionInput } from './post-decision-fixtures';

function start() {
  return run({
    action: 'post-decision.reconcile', postDecision: postDecisionInput(), lineageId: 'post-decision-test', revision: 1,
  }) as any;
}

function reviewAll(first: any) {
  return run({
    action: 'post-decision.review', expectedSourceFingerprint: first.output.result.sourceFingerprint,
    decisions: first.output.result.issues.filter((issue: any) => issue.status === 'pending').map((issue: any) => ({
      issueId: issue.id, fingerprint: issue.fingerprint, issueRevision: issue.revision,
      decision: 'reviewed', reviewer: 'LAWYER-REVIEWER-SECRET', reason: 'LAWYER-REASON-SECRET', decidedAt: 10,
    })),
  }, first.checkpoint) as any;
}

function receiptArtifacts(plan: any) {
  const names = [...plan.archive.entries.map((entry: any) => entry.name), plan.archive.manifest.name, plan.archive.name];
  return names.map((name, index) => ({
    name, path: `/published/${plan.generationId}/${name}`, type: 'application/octet-stream', size: 100 + index, sha256: String(index + 1).padStart(64, '0'),
  }));
}

describe('lawyer-cn post-decision obligations, remedies and recovery', () => {
  it('conserves money and non-money performance while minimizing every ordinary artifact', () => {
    const computation = calculateLegalPostDecision(postDecisionInput(), { revision: 1, lineageId: 'post-decision-test' });
    expect(computation.result.summary).toMatchObject({
      moneyObligationCount: 1, nonMoneyObligationCount: 1, performedNonMoneyCount: 1,
      openNonMoneyCount: 0, conserved: true, recoveryStatus: 'recovered',
    });
    expect(computation.result.summary.currencyTotals).toContainEqual(expect.objectContaining({
      currency: 'CNY', confirmedPayable: '100', allocatedPerformance: '100', unperformed: '0',
      evidencedOtherDisposition: '0', overAllocatedAmount: '0', receiptUnallocatedAmount: '0',
    }));
    expect(computation.detail.externalSubmission).toBe(false);
    expect(computation.detail.appealFiled).toBe(false);
    expect(computation.detail.enforcementApplicationSubmitted).toBe(false);
    const ordinary = `${JSON.stringify(legalPostDecisionPublicArtifact(computation.result))}${legalPostDecisionMarkdown(computation.result)}`;
    for (const secret of [...POST_DECISION_SECRETS, 'MONEY-1', 'RECEIPT-1', 'DEBTOR']) expect(ordinary).not.toContain(secret);
  });

  it('requires current fingerprinted lawyer review before final local work-product planning', () => {
    const first = start();
    expect(first.output.result.reviewSummary.readyForFinalDelivery).toBe(false);
    expect(() => run({ action: 'post-decision.delivery', mode: 'final' }, first.checkpoint)).toThrow('正式交付');
    const reviewed = reviewAll(first);
    expect(reviewed.output.result.reviewSummary.readyForFinalDelivery).toBe(true);
    expect(reviewed.output.result.status).toBe('reconciled');
    const delivered = run({
      action: 'post-decision.delivery', mode: 'final', generationId: 'post-decision-final-test', expectedSourceFingerprint: reviewed.output.result.sourceFingerprint,
    }, reviewed.checkpoint) as any;
    expect(delivered.output.delivery).toMatchObject({ mode: 'final', testDraft: false, readyForFinalDelivery: true, published: false, externalSubmission: false });
    expect(delivered.output.artifactRequests.length).toBeGreaterThan(0);
    expect(JSON.stringify(delivered.output)).not.toContain('LAWYER-REVIEWER-SECRET');
    expect(JSON.stringify(delivered.output)).not.toContain('LAWYER-REASON-SECRET');
    expect(delivered.output.delivery.archive.entries).toHaveLength(4);
    const artifacts = receiptArtifacts(delivered.output.delivery);
    const receipt = {
      published: true, generationId: 'post-decision-final-test', externalSubmission: false,
      mode: delivered.output.delivery.mode, testDraft: false, readyForFinalDelivery: true,
      ruleBasis: delivered.output.delivery.ruleBasis, classification: delivered.output.delivery.classification,
      artifacts,
    };
    expect(() => run({ action: 'post-decision.record-publication', ...receipt, artifacts: artifacts.slice(1) }, delivered.checkpoint)).toThrow('缺少计划成果');
    expect(() => run({ action: 'post-decision.record-publication', ...receipt, artifacts: [...artifacts, artifacts[0]] }, delivered.checkpoint)).toThrow('重复成果');
    expect(() => run({
      action: 'post-decision.record-publication', ...receipt,
      artifacts: [...artifacts, { ...artifacts[0], name: '计划外.txt' }],
    }, delivered.checkpoint)).toThrow('计划外成果');
    const recorded = run({ action: 'post-decision.record-publication', ...receipt }, delivered.checkpoint) as any;
    expect(recorded.output.publication).toMatchObject({ generationId: 'post-decision-final-test', revision: 1, mode: 'final', scope: 'ordinary', externalSubmission: false });
    expect(recorded.output.publication.artifacts).toHaveLength(6);
    expect(recorded.checkpoint.publications).toHaveLength(1);
    expect(() => run({ action: 'post-decision.record-publication', ...receipt, readyForFinalDelivery: false }, delivered.checkpoint)).toThrow('分类');
  });

  it('excludes duplicate references and exposes over-allocation instead of silently offsetting it', () => {
    const duplicated = postDecisionInput();
    duplicated.receipts.push({ ...duplicated.receipts[0]!, receiptId: 'RECEIPT-DUPLICATE' });
    const duplicateResult = calculateLegalPostDecision(duplicated).result;
    expect(duplicateResult.issues.map((issue) => issue.code)).toContain('PD_RECEIPT_DUPLICATE');
    expect(duplicateResult.summary.conserved).toBe(false);

    const over = postDecisionInput();
    over.allocations[0]!.amount = '110.00';
    const overResult = calculateLegalPostDecision(over).result;
    expect(overResult.issues.map((issue) => issue.code)).toEqual(expect.arrayContaining([
      'PD_OBLIGATION_OVER_ALLOCATED', 'PD_RECEIPT_OVER_ALLOCATED',
    ]));
    expect(overResult.summary.currencyTotals[0]).toMatchObject({ overAllocatedAmount: '10', receiptOverAllocatedAmount: '10' });
    expect(overResult.summary.conserved).toBe(false);
  });

  it('invalidates old review and authorization after an immutable revision', () => {
    const reviewed = reviewAll(start());
    const revised = run({
      action: 'post-decision.revise', revision: 2, expectedSourceFingerprint: reviewed.output.result.sourceFingerprint,
      changes: [{ path: 'decision.operativeText', value: 'REVISED-OPERATIVE-TEXT-SECRET', reason: '律师对照新主文修订', changedBy: 'LAWYER-REVISER', changedAt: 20 }],
    }, reviewed.checkpoint) as any;
    expect(revised.output.result.revision).toBe(2);
    expect(revised.output.invalidatedReviewCount).toBeGreaterThan(0);
    expect(revised.output.result.reviewSummary.readyForFinalDelivery).toBe(false);
    expect(revised.checkpoint.postDecisionRevisionHistory).toHaveLength(1);
    expect(() => run({
      action: 'post-decision.review', expectedSourceFingerprint: reviewed.output.result.sourceFingerprint,
      decisions: reviewed.checkpoint.reviewDecisions,
    }, revised.checkpoint)).toThrow('来源已变化');
    expect(() => run({
      action: 'post-decision.sensitive-detail', expectedSourceFingerprint: revised.output.result.sourceFingerprint,
      sensitiveDetailAuthorization: {
        approved: true, authorizationId: 'AUTH-OLD', authorizedBy: 'PRIVACY-OFFICER', authorizedAt: 21,
        sourceFingerprint: reviewed.output.result.sourceFingerprint, revision: 1,
      },
    }, revised.checkpoint)).toThrow('授权');
  });

  it('releases sensitive detail only for the current independently authorized fingerprint', () => {
    const reviewed = reviewAll(start());
    const output = run({
      action: 'post-decision.sensitive-detail', generationId: 'post-decision-sensitive-test', expectedSourceFingerprint: reviewed.output.result.sourceFingerprint,
      sensitiveDetailAuthorization: {
        approved: true, authorizationId: 'AUTH-CURRENT', authorizedBy: 'PRIVACY-OFFICER', authorizedAt: 30,
        sourceFingerprint: reviewed.output.result.sourceFingerprint, revision: 1,
      },
    }, reviewed.checkpoint) as any;
    expect(output.output.disclosure).toBe('separately-authorized-current-revision-only');
    expect(output.output.sensitiveDetail.input.decision.caseNumber).toBe('CASE-NUMBER-SECRET');
    expect(output.output.externalSubmission).toBe(false);
    expect(output.output.artifactRequests).toHaveLength(1);
    const artifacts = receiptArtifacts(output.output.delivery);
    const receipt = {
      published: true, generationId: 'post-decision-sensitive-test', externalSubmission: false,
      mode: output.output.delivery.mode, testDraft: false, readyForFinalDelivery: false,
      ruleBasis: output.output.delivery.ruleBasis, classification: output.output.delivery.classification,
      artifacts,
    };
    expect(() => run({ action: 'post-decision.record-sensitive-publication', ...receipt, artifacts: artifacts.slice(1) }, output.checkpoint)).toThrow('缺少计划成果');
    expect(() => run({ action: 'post-decision.record-sensitive-publication', ...receipt, artifacts: [...artifacts, artifacts[0]] }, output.checkpoint)).toThrow('重复成果');
    expect(() => run({
      action: 'post-decision.record-sensitive-publication', ...receipt,
      artifacts: [...artifacts, { ...artifacts[0], name: '计划外敏感成果.txt' }],
    }, output.checkpoint)).toThrow('计划外成果');
    const recorded = run({ action: 'post-decision.record-sensitive-publication', ...receipt }, output.checkpoint) as any;
    expect(recorded.output.publication).toMatchObject({ generationId: 'post-decision-sensitive-test', scope: 'sensitive-detail', externalSubmission: false });
    expect(recorded.output.publication.artifacts).toHaveLength(3);
  });
});
