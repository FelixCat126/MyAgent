import { describe, expect, it } from 'vitest';
import { currentFinanceReviewIssues, financeIssueResolution, summarizeFinanceReview } from '../src/review';
import type { FinanceException } from '../src/types';

function exception(code: FinanceException['code'] = 'partial-match'): FinanceException {
  return {
    code, severity: 'warning', message: '保留剩余余额', recordIds: ['I1', 'B1'], candidateIds: ['group-1'],
    sourceRefs: [{ sourceId: 'invoice-file', sheet: '台账', cell: 'C2', address: '台账!C2', field: 'amount' }],
  };
}

describe('finance current-revision review projection', () => {
  it('keeps historical decisions without treating them as current review', () => {
    const current = currentFinanceReviewIssues([exception()], [{
      exceptionId: currentFinanceReviewIssues([exception()], [], 1)[0].id,
      decision: 'reviewed', reason: '上期已阅', decidedAt: 1, revision: 1,
    }], 2);
    expect(current[0]).toMatchObject({ revision: 2, status: 'pending', resolution: 'review' });
    expect(summarizeFinanceReview(current).readyForFinalDelivery).toBe(false);
  });

  it('uses current reviewed/rejected decisions for final readiness', () => {
    const pending = currentFinanceReviewIssues([exception()], [], 1);
    const reviewed = currentFinanceReviewIssues([exception()], [{
      exceptionId: pending[0].id, decision: 'reviewed', reason: '当前来源已核对', decidedAt: 2, revision: 1,
    }], 1);
    const rejected = currentFinanceReviewIssues([exception()], [{
      exceptionId: pending[0].id, decision: 'rejected', reason: '退回当前候选', decidedAt: 3, revision: 1,
    }], 1);
    expect(summarizeFinanceReview(reviewed)).toMatchObject({ reviewedCount: 1, pendingCount: 0, readyForFinalDelivery: true });
    expect(summarizeFinanceReview(rejected)).toMatchObject({ rejectedCount: 1, readyForFinalDelivery: false });
  });

  it('never lets a reviewed decision eliminate a revise-required issue', () => {
    const invalid = exception('invalid-row');
    expect(financeIssueResolution(invalid)).toBe('revise');
    const issues = currentFinanceReviewIssues([invalid], [], 3);
    expect(summarizeFinanceReview(issues)).toMatchObject({ reviseRequiredCount: 1, readyForFinalDelivery: false });
  });

  it('keeps unverified material out of final even after it is reviewed', () => {
    const unverified = exception('UNVERIFIED_MATERIAL');
    expect(financeIssueResolution(unverified)).toBe('review');
    const pending = currentFinanceReviewIssues([unverified], [], 1);
    const reviewed = currentFinanceReviewIssues([unverified], [{
      exceptionId: pending[0].id, decision: 'reviewed', reason: '已知悉，但不代替证据', decidedAt: 2, revision: 1,
    }], 1);
    expect(reviewed[0]).toMatchObject({ status: 'reviewed', resolution: 'review' });
    expect(summarizeFinanceReview(reviewed)).toMatchObject({ pendingCount: 0, readyForFinalDelivery: false });
  });
});
