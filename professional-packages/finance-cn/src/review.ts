import { compareFinanceText, financeExceptionId } from './checkpoint';
import type { FinanceReviewDecision } from './engine-types';
import type { FinanceException, FinanceSourceRef } from './types';

export type FinanceIssueResolution = 'review' | 'revise';
export type FinanceIssueStatus = 'pending' | 'reviewed' | 'rejected';

/** Public review projection. The fingerprint is the canonical current exception identity. */
export interface FinanceReviewIssue {
  id: string;
  fingerprint: string;
  revision: number;
  code: FinanceException['code'];
  severity: FinanceException['severity'];
  message: string;
  recordIds: string[];
  candidateIds: string[];
  sourceRefs: FinanceSourceRef[];
  resolution: FinanceIssueResolution;
  status: FinanceIssueStatus;
}

export interface FinanceReviewSummary {
  revision: number;
  total: number;
  pendingCount: number;
  reviewedCount: number;
  rejectedCount: number;
  reviseRequiredCount: number;
  readyForFinalDelivery: boolean;
}

const REVISE_CODES = new Set<string>([
  'invalid-row', 'invalid-record', 'identifier-precision-risk', 'duplicate-record-id', 'duplicate-business-key',
  'direction-conflict', 'counterparty-conflict', 'unresolved-strong-reference', 'ambiguous-match', 'subset-search-limit',
  'ledger-attachment-ambiguous', 'ledger-direction-conflict', 'duplicate-occupancy', 'invalid-allocation',
  'conservation-violation', 'invalid-period', 'invalid-opening-item', 'duplicate-opening-item',
  'opening-evidence-mismatch', 'closing-conservation-violation',
  'accounting-input-invalid', 'voucher-unbalanced', 'duplicate-voucher', 'unknown-account', 'opening-incomplete',
  'opening-unbalanced', 'trial-balance-violation', 'auxiliary-incomplete', 'auxiliary-conservation-violation',
  'cash-flow-unclassified', 'cash-flow-conservation-violation', 'statement-mapping-invalid',
  'statement-conservation-violation', 'invalid-close-adjustment',
  'fixed-asset-input-invalid', 'duplicate-fixed-asset', 'fixed-asset-conservation-violation',
  'fixed-asset-rounding-required', 'fixed-asset-ledger-difference',
]);

export function financeIssueResolution(exception: FinanceException): FinanceIssueResolution {
  return REVISE_CODES.has(exception.code) ? 'revise' : 'review';
}

export function currentFinanceReviewIssues(
  exceptions: readonly FinanceException[],
  decisions: readonly FinanceReviewDecision[],
  revision: number,
): FinanceReviewIssue[] {
  const current = new Map<string, FinanceReviewDecision>(decisions.filter((decision) => decision.revision === revision)
    .map((decision) => [decision.exceptionId, decision] as const));
  return exceptions.map((exception): FinanceReviewIssue => {
    const id = financeExceptionId(exception);
    const decision = current.get(id);
    return {
      id,
      fingerprint: id,
      revision,
      code: exception.code,
      severity: exception.severity,
      message: exception.message,
      recordIds: [...exception.recordIds],
      candidateIds: [...exception.candidateIds],
      sourceRefs: exception.sourceRefs.map((source) => ({ ...source })),
      resolution: financeIssueResolution(exception),
      status: decision?.decision === 'rejected' ? 'rejected' : decision?.decision === 'reviewed' ? 'reviewed' : 'pending',
    };
  }).sort((left, right) => compareFinanceText(left.id, right.id));
}

export function summarizeFinanceReview(issues: readonly FinanceReviewIssue[]): FinanceReviewSummary {
  const pendingCount = issues.filter((issue) => issue.resolution === 'review' && issue.status === 'pending').length;
  const rejectedCount = issues.filter((issue) => issue.status === 'rejected').length;
  const reviseRequiredCount = issues.filter((issue) => issue.resolution === 'revise').length;
  return {
    revision: issues[0]?.revision ?? 0,
    total: issues.length,
    pendingCount,
    reviewedCount: issues.filter((issue) => issue.status === 'reviewed').length,
    rejectedCount,
    reviseRequiredCount,
    // Review acknowledges an unverified-material warning; it never proves the material.
    readyForFinalDelivery: pendingCount === 0 && rejectedCount === 0 && reviseRequiredCount === 0
      && !issues.some((issue) => issue.code === 'UNVERIFIED_MATERIAL'),
  };
}
