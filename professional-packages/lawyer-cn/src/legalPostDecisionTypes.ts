import type {
  LegalReviewDecision,
  LegalReviewIssue,
  LegalReviewSummary,
} from './legalIntake/types';
import type { DeadlineResult } from './legalPro/types';

export interface LegalPostDecisionSource {
  sourceId: string;
  locator: string;
  excerpt: string;
  sha256?: string;
}

export interface LegalPostDecisionParty {
  partyId: string;
  name: string;
  serviceDate: string | null;
  serviceSource: LegalPostDecisionSource | null;
  effectiveDate: string | null;
  effectivenessSource: LegalPostDecisionSource | null;
}

export interface LegalPostDecisionRecord {
  decisionId: string;
  kind: 'judgment' | 'mediation';
  caseNumber: string;
  issuedDate: string;
  operativeText: string;
  source: LegalPostDecisionSource;
}

export interface LegalPostDecisionDueRule {
  trigger: 'service' | 'effective' | 'fixed';
  partyId?: string;
  fixedDate?: string;
  offsetDays: number;
  mode: 'calendar' | 'workday';
  holidays?: string[];
  extensionDays?: number;
}

export interface LegalPostDecisionObligation {
  obligationId: string;
  kind: 'money' | 'non-money';
  obligorPartyId: string;
  creditorPartyId: string;
  operativeText: string;
  source: LegalPostDecisionSource;
  amount: string | null;
  currency: string | null;
  due: LegalPostDecisionDueRule;
  nonMoneyAction: string | null;
}

export interface LegalPostDecisionRemedy {
  remedyId: string;
  partyId: string;
  kind: 'appeal' | 'retrial' | 'enforcement' | 'other';
  trigger: 'service' | 'effective';
  offsetDays: number;
  mode: 'calendar' | 'workday';
  holidays?: string[];
  extensionDays?: number;
  basisSource: LegalPostDecisionSource;
  rightsDecisionId: string;
}

export interface LegalPostDecisionReceipt {
  receiptId: string;
  uniqueReference: string;
  amount: string;
  currency: string;
  payerPartyId: string;
  payeePartyId: string;
  receivedAt: string;
  source: LegalPostDecisionSource;
}

export interface LegalPostDecisionAllocation {
  allocationId: string;
  receiptId: string;
  obligationId: string;
  amount: string;
  source: LegalPostDecisionSource;
}

export type LegalPostDecisionDispositionKind =
  | 'waiver'
  | 'setoff'
  | 'third-party-performance'
  | 'settlement-substitution'
  | 'other';

export interface LegalPostDecisionOtherDisposition {
  dispositionId: string;
  obligationId: string;
  kind: LegalPostDecisionDispositionKind;
  amount: string | null;
  evidence: LegalPostDecisionSource[];
  partyDecisionId: string | null;
  effectiveDate: string | null;
  note: string;
}

export interface LegalPostDecisionNonMoneyPerformance {
  performanceId: string;
  obligationId: string;
  performedAt: string | null;
  status: 'complete' | 'partial' | 'failed';
  evidence: LegalPostDecisionSource[];
  note: string;
}

export interface LegalPostDecisionRightsDecision {
  rightsDecisionId: string;
  partyId: string;
  subjectType: 'remedy' | 'other-disposition';
  subjectId: string;
  choice: 'undecided' | 'defer' | 'elect' | 'waive' | 'approve' | 'reject';
  decidedAt: string | null;
  note: string;
}

export interface LegalPostDecisionInput {
  schemaVersion: 1;
  asOf: string;
  decision: LegalPostDecisionRecord;
  parties: LegalPostDecisionParty[];
  obligations: LegalPostDecisionObligation[];
  remedies: LegalPostDecisionRemedy[];
  receipts: LegalPostDecisionReceipt[];
  allocations: LegalPostDecisionAllocation[];
  otherDispositions: LegalPostDecisionOtherDisposition[];
  nonMoneyPerformances: LegalPostDecisionNonMoneyPerformance[];
  rightsDecisions: LegalPostDecisionRightsDecision[];
}

export interface IssueSeed {
  key: string;
  code: string;
  title: string;
  detail: string;
  resolution: 'review' | 'revise';
}

export interface LegalPostDecisionMoneyRow {
  obligationId: string;
  currency: string | null;
  confirmedPayable: string | null;
  allocatedPerformance: string | null;
  unperformed: string | null;
  evidencedOtherDisposition: string | null;
  overAllocatedAmount: string | null;
  dueDate: string | null;
  conserved: boolean;
}

export interface LegalPostDecisionNonMoneyRow {
  obligationId: string;
  status: 'performed' | 'partially-performed' | 'unperformed' | 'otherwise-disposed' | 'unknown';
  performanceIds: string[];
  otherDispositionIds: string[];
  dueDate: string | null;
}

export interface LegalPostDecisionReceiptRow {
  receipt: LegalPostDecisionReceipt;
  status: 'counted-once' | 'duplicate-excluded' | 'conflict-excluded' | 'invalid-excluded';
  canonicalReceiptId: string | null;
  allocatedTotal: string | null;
  unallocatedAmount: string | null;
  overAllocatedAmount: string | null;
}

export interface LegalPostDecisionRemedyRow {
  remedy: LegalPostDecisionRemedy;
  deadline: DeadlineResult | null;
  rightsDecision: LegalPostDecisionRightsDecision | null;
}

export interface LegalPostDecisionCurrencyTotal {
  currency: string;
  confirmedPayable: string | null;
  allocatedPerformance: string | null;
  unperformed: string | null;
  evidencedOtherDisposition: string | null;
  overAllocatedAmount: string;
  receiptUnallocatedAmount: string;
  receiptOverAllocatedAmount: string;
  partial: boolean;
}

export interface LegalPostDecisionRevisionChange {
  path: string;
  value: unknown;
  reason: string;
  changedBy: string;
  changedAt: number;
}

export interface LegalPostDecisionAppliedRevisionChange extends LegalPostDecisionRevisionChange {
  previousValue: unknown;
}

export interface LegalPostDecisionRevisionRecord {
  revision: number;
  previousSourceFingerprint: string;
  changes: LegalPostDecisionAppliedRevisionChange[];
}

export interface LegalPostDecisionDetail {
  classification: 'sensitive-post-decision-detail';
  disclosure: 'separate-authorization-required';
  input: LegalPostDecisionInput;
  lineageId: string;
  revision: number;
  moneyObligations: LegalPostDecisionMoneyRow[];
  nonMoneyObligations: LegalPostDecisionNonMoneyRow[];
  receipts: LegalPostDecisionReceiptRow[];
  remedies: LegalPostDecisionRemedyRow[];
  acceptedAllocations: LegalPostDecisionAllocation[];
  acceptedOtherDispositions: LegalPostDecisionOtherDisposition[];
  acceptedNonMoneyPerformances: LegalPostDecisionNonMoneyPerformance[];
  issueSeeds: IssueSeed[];
  revisionHistory: LegalPostDecisionRevisionRecord[];
  externalSubmission: false;
  appealFiled: false;
  enforcementApplicationSubmitted: false;
}

export interface LegalPostDecisionSummary {
  decisionCount: number;
  partyCount: number;
  serviceKnownCount: number;
  serviceUnknownCount: number;
  effectivenessKnownCount: number;
  effectivenessUnknownCount: number;
  moneyObligationCount: number;
  nonMoneyObligationCount: number;
  performedNonMoneyCount: number;
  openNonMoneyCount: number;
  unknownNonMoneyCount: number;
  remedyCount: number;
  remedyDatePassedCount: number;
  receiptCount: number;
  duplicateReceiptCount: number;
  conflictReceiptCount: number;
  currencyTotals: LegalPostDecisionCurrencyTotal[];
  conserved: boolean;
  operativeConfirmed: boolean;
  allocationsConfirmed: boolean;
  partyDecisionPendingCount: number;
  recoveryStatus: 'recovered' | 'open' | 'not-determined';
}

export interface LegalPostDecisionResult {
  schemaVersion: 1;
  kind: 'legal-post-decision';
  lineageId: string;
  revision: number;
  asOf: string;
  status: 'pending-review' | 'reconciled' | 'needs-revision';
  sourceFingerprint: string;
  summary: LegalPostDecisionSummary;
  issues: LegalReviewIssue[];
  reviewSummary: LegalReviewSummary;
  reviewDecisions: LegalReviewDecision[];
  revisionCount: number;
  documentStatus: 'working-draft';
  externalSubmission: false;
  appealFiled: false;
  enforcementApplicationSubmitted: false;
  rightsDispositionDecidedByLawyer: false;
  disclaimer: string;
}

export interface LegalPostDecisionComputation {
  result: LegalPostDecisionResult;
  detail: LegalPostDecisionDetail;
}

export interface LegalPostDecisionBuildOptions {
  revision?: number;
  lineageId?: string;
  reviewDecisions?: LegalReviewDecision[];
  revisionHistory?: LegalPostDecisionRevisionRecord[];
}

export interface LegalPostDecisionSensitiveAuthorization {
  approved: true;
  authorizationId: string;
  authorizedBy: string;
  authorizedAt: number;
  sourceFingerprint: string;
  revision: number;
}
