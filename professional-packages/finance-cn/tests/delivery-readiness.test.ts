import { describe, expect, it } from 'vitest';
import { runFinanceEngine } from '../src/engine';
import type { FinanceReviewIssue } from '../src/review';
import { financeRunInput, financeSources } from './fixtures';

function simpleSources() {
  const sources = financeSources().slice(0, 2);
  for (const source of sources) {
    source.table!.rows = source.table!.rows.slice(0, 2);
    source.table!.totalRows = 2;
    source.range = source.kind === 'invoice' ? 'A1:E2' : 'A1:F2';
    source.table!.range = source.range;
  }
  return sources;
}

function decisionFor(issue: FinanceReviewIssue, revision: number, decidedAt: number) {
  return {
    issueId: issue.id, fingerprint: issue.fingerprint, issueRevision: revision,
    decision: 'reviewed' as const, reviewer: '财务复核员', reason: '已核对当前来源与剩余余额', decidedAt,
  };
}

function runSimple() {
  return runFinanceEngine({ ...financeRunInput(), sources: simpleSources() });
}

describe('finance current review and final delivery gate', () => {
  it('requires current review for final delivery while keeping draft explicitly non-final', () => {
    const first = runSimple();
    const issue = first.output.result.issues.find((item) => item.code === 'partial-match');
    expect(issue).toBeDefined();
    expect(first.output.result.reviewSummary.readyForFinalDelivery).toBe(false);
    expect(() => runFinanceEngine({
      operation: 'deliver', requestId: 'finance-request-v1', revision: 1,
      delivery: { generationId: 'final-before-review', mode: 'final' },
    }, first.checkpoint)).toThrow(/只能生成草稿/);

    const draft = runFinanceEngine({
      operation: 'deliver', requestId: 'finance-request-v1', revision: 1,
      delivery: { generationId: 'draft-before-review', mode: 'draft' },
    }, first.checkpoint);
    expect(draft.output.delivery).toMatchObject({ mode: 'draft', testDraft: false, review: { readyForFinalDelivery: false } });
    expect(draft.output.delivery?.archive.manifest.content).toMatchObject({
      mode: 'draft', testDraft: false, readyForFinalDelivery: false,
      ruleBasis: { kind: 'rule-free-deterministic', reason: expect.stringMatching(/\S/) },
      classification: {
        mode: 'draft', testDraft: false, readyForFinalDelivery: false,
        ruleBasis: { kind: 'rule-free-deterministic', reason: expect.stringMatching(/\S/) },
      },
    });
    expect(draft.output.delivery?.document.content.text).toContain('草稿');

    const reviewed = runFinanceEngine({
      operation: 'review', requestId: 'finance-request-v1', revision: 1,
      decisions: [decisionFor(issue!, 1, 100)],
    }, first.checkpoint);
    expect(reviewed.output.result.reviewDecisions[0]).toMatchObject({
      exceptionId: issue!.id, fingerprint: issue!.fingerprint, reviewer: '财务复核员', revision: 1,
    });
    expect(reviewed.output.result.reviewSummary.readyForFinalDelivery).toBe(true);

    expect(() => runFinanceEngine({
      operation: 'deliver', requestId: 'finance-request-v1', revision: 1,
      delivery: { generationId: 'final-after-review', mode: 'final' },
      expectedFingerprint: reviewed.output.result.resultFingerprint,
    }, reviewed.checkpoint)).toThrow(/完整结账来源和 closePolicy/);
  });

  it('requires a new current decision after revision while preserving immutable history', () => {
    const first = runSimple();
    const issue = first.output.result.issues.find((item) => item.code === 'partial-match')!;
    const reviewed = runFinanceEngine({
      operation: 'review', requestId: 'finance-request-v1', revision: 1, decisions: [decisionFor(issue, 1, 100)],
    }, first.checkpoint);
    expect(() => runFinanceEngine({
      operation: 'review', requestId: 'finance-request-v1', revision: 1, decisions: [decisionFor(issue, 1, 101)],
    }, reviewed.checkpoint)).toThrow(/当前不可变决定/);

    const revised = runFinanceEngine({
      operation: 'revise', requestId: 'finance-request-v2', revision: 2,
      amountOverrides: [{ kind: 'bank', recordId: 'B1', amount: '60.00', reason: '复核原流水并创建当前修订' }],
    }, reviewed.checkpoint);
    expect(revised.output.result.issues.find((item) => item.id === issue.id)).toMatchObject({ revision: 2, status: 'pending' });
    expect(revised.output.result.reviewSummary.readyForFinalDelivery).toBe(false);

    const reviewedAgain = runFinanceEngine({
      operation: 'review', requestId: 'finance-request-v2', revision: 2, decisions: [decisionFor(issue, 2, 200)],
    }, revised.checkpoint);
    expect(reviewedAgain.output.result.reviewDecisions).toHaveLength(2);
    expect(reviewedAgain.output.result.reviewDecisions.map((item) => item.revision)).toEqual([1, 2]);
    expect(reviewedAgain.output.result.reviewSummary.readyForFinalDelivery).toBe(true);
  });
});
