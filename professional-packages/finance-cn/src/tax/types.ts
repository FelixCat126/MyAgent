import type { RoundingMode } from './decimal';
import type { TablePreview } from './table';

export type TaxEngineOperation = 'run' | 'revise' | 'review' | 'deliver';
export type TaxDirection = 'output' | 'input';
export type InputTreatment = 'deductible' | 'pending-review' | 'non-deductible';
export type TaxAmountKind = 'gross' | 'net';
export type TaxIssueSeverity = 'warning' | 'error';
export type TaxIssueResolution = 'review' | 'revise';
export type TaxDeliveryMode = 'draft' | 'final';

/** Every authoritative reference carries both its source ID and Sheet!Cell address. */
export interface SourceCell {
  sourceId: string;
  sheet: string;
  cell: string;
  address: string;
  field: string;
}

export interface SourceProvenance {
  originalPath?: string;
  snapshotPath?: string;
  size?: number;
  sha256?: string;
}

export interface TaxLineInput {
  id: string;
  documentKind: 'invoice' | 'transaction';
  documentNumber?: string;
  businessKey?: string;
  direction: TaxDirection;
  date: string;
  amountKind: TaxAmountKind;
  amount: string;
  taxCode: string;
  inputTreatment?: InputTreatment;
  description?: string;
  sourceCells: SourceCell[];
}

export interface ExpenseInput {
  id: string;
  date: string;
  category: string;
  bookAmount: string;
  description?: string;
  sourceCells: SourceCell[];
}

export interface EffectiveRule {
  id: string;
  /** Inclusive ISO date. */
  effectiveFrom: string;
  /** Inclusive ISO date; omitted means no declared expiry. */
  effectiveTo?: string;
}

export interface VatRateRule extends EffectiveRule {
  taxCode: string;
  /** Decimal ratio, for example a synthetic test value such as "0.10". */
  rate: string;
}

export interface CorporateIncomeTaxRule extends EffectiveRule {
  rate: string;
}

export interface ExpenseDeductionRule extends EffectiveRule {
  category: string;
  mode: 'full' | 'none' | 'capped' | 'super';
  costRate?: string;
  revenueRate?: string;
  fixedLimit?: string;
  additionalRate?: string;
}

export interface RuleProvenance {
  issuer: string;
  citation: string;
  sourceUrl?: string;
  publishedAt?: string;
  retrievedAt: string;
}

export interface RuleReview {
  status: 'pending' | 'reviewed';
  reviewer?: string;
  reviewedAt?: string;
}

export interface RuleVerification {
  status: 'unverified' | 'verified';
  verifier?: string;
  verifiedAt?: string;
}

export interface TaxRuleSet {
  id: string;
  version: string;
  jurisdiction: string;
  /** Required booleans; missing values are rejected rather than treated as false. */
  synthetic: boolean;
  testOnly: boolean;
  provenance: RuleProvenance | null;
  review: RuleReview;
  verification: RuleVerification;
  vatRates: VatRateRule[];
  corporateIncomeTaxRates: CorporateIncomeTaxRule[];
  expenseDeductions: ExpenseDeductionRule[];
}

export interface TaxPeriod {
  id: string;
  start: string;
  end: string;
}

export interface TaxRoundingPolicy {
  calculationScale: number;
  lineScale: number;
  summaryScale: number;
  lineMode: RoundingMode;
  summaryMode: RoundingMode;
}

export interface AmountWithSource {
  amount: string;
  sourceCell: SourceCell;
}

export interface EnterpriseTaxInput {
  accountingProfit: AmountWithSource;
  revenueAmount: AmountWithSource;
}

/** Dates are a local review schedule, not an assertion of a statutory deadline. */
export interface TaxFilingScheduleInput {
  id: string;
  reviewDueDate: string;
  filingDueDate: string;
  sourceRefs: SourceCell[];
}

export interface TaxTableMapping {
  columns: {
    id: string;
    direction: string;
    date: string;
    amountKind: string;
    amount: string;
    taxCode: string;
    documentKind?: string;
    documentNumber?: string;
    businessKey?: string;
    inputTreatment?: string;
    description?: string;
  };
  defaults?: {
    documentKind?: 'invoice' | 'transaction';
    direction?: TaxDirection;
    amountKind?: TaxAmountKind;
    inputTreatment?: InputTreatment;
  };
}

export interface TaxTableSource {
  id: string;
  name?: string;
  path?: string;
  sheet: string;
  range: string;
  hasHeader: boolean;
  mapping: TaxTableMapping;
  table?: TablePreview;
  provenance?: SourceProvenance;
}

export interface TaxCaseData {
  title: string;
  currency: 'CNY';
  jurisdiction: string;
  period: TaxPeriod;
  rules: TaxRuleSet;
  rounding: TaxRoundingPolicy;
  openingCredit: AmountWithSource;
  enterprise: EnterpriseTaxInput;
  filingSchedule: TaxFilingScheduleInput;
  /** Direct rows plus normalized rows from sources are both supported on run. */
  lines: TaxLineInput[];
  expenses: ExpenseInput[];
  sources: TaxTableSource[];
  allowSyntheticRules: boolean;
}

export interface TaxRevisionChanges {
  title?: string;
  jurisdiction?: string;
  period?: TaxPeriod;
  rules?: TaxRuleSet;
  rounding?: TaxRoundingPolicy;
  openingCredit?: AmountWithSource;
  enterprise?: EnterpriseTaxInput;
  filingSchedule?: TaxFilingScheduleInput;
  /** Replaces the complete materialized line set and detaches old table sources. */
  lines?: TaxLineInput[];
  expenses?: ExpenseInput[];
  allowSyntheticRules?: boolean;
}

export interface TaxCorrectionInput {
  reason: string;
  reviewer: string;
  sourceRefs: SourceCell[];
  correctedAt: number;
  /** Must identify the latest filing of the period being corrected. */
  baseFingerprint: string;
  /** Optional historical period identity; either field opts into continuation-DAG cascade recomputation. */
  targetRequestId?: string;
  targetPeriodId?: string;
  /** Also allows the current period to cascade when it already has successors. */
  cascade?: boolean;
}

export interface TaxContinuationInput {
  reason: string;
  reviewer: string;
  sourceRefs: SourceCell[];
  continuedAt: number;
  previousFilingFingerprint: string;
}

export interface UserSuppliedReceipt {
  /** Copied from the user; never generated or interpreted as a bank/filing result. */
  reference: string;
  sourceRefs: SourceCell[];
}

export interface TaxIssueDecisionInput {
  issueId: string;
  fingerprint: string;
  issueRevision: number;
  decision: 'acknowledged' | 'rejected';
  reason: string;
  reviewer: string;
  decidedAt: number;
}

export interface TaxFilingReviewInput {
  decision: 'ready' | 'changes-required';
  /** Current filing fingerprint, not a historical checkpoint summary fingerprint. */
  fingerprint: string;
  reviewedOn: string;
  sourceRefs: SourceCell[];
  /** Optional user-supplied external receipt reference; never proof of filing success. */
  receipt?: UserSuppliedReceipt;
}

interface TaxDispositionInputBase {
  amount: string;
  sourceRefs: SourceCell[];
}

export interface TaxPaymentDispositionInput extends TaxDispositionInputBase {
  kind: 'payment';
  /** Required by the engine; optional here so fail-closed validation can report missing evidence. */
  receipt?: UserSuppliedReceipt;
}

export interface TaxRetainedCreditDispositionInput extends TaxDispositionInputBase {
  kind: 'retained-credit';
  /** Forbidden for retained-credit. */
  receipt?: UserSuppliedReceipt;
}

interface TaxOverpaymentDispositionInputBase extends TaxDispositionInputBase {
  /** Independent user evidence for this disposition; never the linked payment receipt itself. */
  receipt: UserSuppliedReceipt;
  /** Reference of an effective payment receipt in this same period and lineage. */
  paymentReceiptReference: string;
}

export interface TaxRefundDispositionInput extends TaxOverpaymentDispositionInputBase {
  kind: 'refund';
}

export interface TaxOtherDispositionInput extends TaxOverpaymentDispositionInputBase {
  kind: 'other-disposition';
}

/** reviewer/reason/decidedAt are supplied by the enclosing immutable TaxReviewInput. */
export type TaxDispositionInput =
  | TaxPaymentDispositionInput
  | TaxRetainedCreditDispositionInput
  | TaxRefundDispositionInput
  | TaxOtherDispositionInput;

export interface TaxReviewInput {
  /** May be empty when this call records only filing review or disposition. */
  issueIds: string[];
  decision?: 'acknowledged' | 'rejected';
  reason: string;
  reviewer: string;
  decidedAt: number;
  expectedRevision: number;
  /** Select one generated cascade period while retaining the checkpoint's current global revision. */
  periodRequestId?: string;
  periodRevision?: number;
  /** One current fingerprint for every issueIds entry. */
  fingerprints: Array<{ issueId: string; fingerprint: string }>;
  filingReview?: TaxFilingReviewInput;
  disposition?: TaxDispositionInput;
}

export interface TaxReviewDecision {
  issueId: string;
  decision: 'acknowledged' | 'rejected';
  reason: string;
  reviewer: string;
  fingerprint: string;
  decidedAt: number;
  revision: number;
  /** Present on new decisions so equal issue IDs in sibling cascade periods cannot share evidence. */
  requestId?: string;
  periodId?: string;
}

export interface TaxRevisionRecord {
  revision: number;
  requestId: string;
  parentRequestId?: string;
  reason: string;
  reviewer?: string;
  changedAt: number;
}

export interface TaxIssue {
  id: string;
  code: string;
  severity: TaxIssueSeverity;
  resolution: TaxIssueResolution;
  message: string;
  lineIds: string[];
  sourceCells: SourceCell[];
  /** Assigned deterministically during materialization from the current issue data. */
  fingerprint: string;
}

export interface TraceStep {
  sequence: number;
  operation: 'parse' | 'multiply' | 'divide' | 'quantize' | 'add' | 'subtract' | 'min' | 'max' | 'allocate-residual' | 'derive';
  inputs: string[];
  output: string;
  scale?: number;
  roundingMode?: RoundingMode;
  note: string;
}

export interface RuleContext {
  ruleSetId: string;
  ruleVersion: string;
  ruleId: string;
  jurisdiction: string;
  period: TaxPeriod;
  effectiveFrom: string;
  effectiveTo: string | null;
}

export interface TaxLineAmounts {
  netAmount: string;
  taxAmount: string;
  grossAmount: string;
}

export interface TaxLineCalculation {
  id: string;
  documentKind: 'invoice' | 'transaction';
  documentNumber?: string;
  businessKey?: string;
  direction: TaxDirection;
  date: string;
  taxCode: string;
  inputTreatment: InputTreatment | null;
  status: 'calculated' | 'review-required';
  sourceCells: SourceCell[];
  issueIds: string[];
  ruleContext?: RuleContext;
  rate?: string;
  inputAmount?: string;
  amountKind?: TaxAmountKind;
  rawAmounts?: TaxLineAmounts;
  lineAmounts?: TaxLineAmounts;
  summaryContribution?: TaxLineAmounts;
  scaleAdjustment?: TaxLineAmounts;
  residualAdjustment?: TaxLineAmounts;
  trace: TraceStep[];
}

export interface ExpenseAmounts {
  bookAmount: string;
  baseDeduction: string;
  additionalDeduction: string;
  totalDeduction: string;
  adjustmentIncrease: string;
  adjustmentDecrease: string;
}

export interface ExpenseCalculation {
  id: string;
  date: string;
  category: string;
  status: 'calculated' | 'review-required';
  sourceCells: SourceCell[];
  issueIds: string[];
  ruleContext?: RuleContext;
  rawAmounts?: ExpenseAmounts;
  lineAmounts?: ExpenseAmounts;
  summaryContribution?: ExpenseAmounts;
  scaleAdjustment?: ExpenseAmounts;
  residualAdjustment?: ExpenseAmounts;
  trace: TraceStep[];
}

export interface RoundingComponent {
  component: string;
  unroundedTotal: string;
  lineTotal: string;
  scaledLineTotal: string;
  summaryTotal: string;
  scaleAdjustment: string;
  residualAdjustment: string;
  independentlyRoundedRawTotal: string;
  derivedDifference: string;
  conserved: boolean;
}

export interface VatSummary {
  outputTax: string;
  inputTax: string;
  deductibleInputTax: string;
  pendingReviewInputTax: string;
  nonDeductibleInputTax: string;
  openingCredit: string;
  payableBeforeCredit: string;
  /** Current payable after opening credit; retained alias vatPayable is not a payment result. */
  currentPayable: string;
  vatPayable: string;
  currentCredit: string;
  closingCredit: string;
  endingCredit: string;
  /** Explicit calculated amount eligible for a later trusted continuation. */
  nextPeriodCarryforward: string;
  conserved: boolean;
}

export interface EnterpriseSummary {
  bookExpenses: string;
  baseDeduction: string;
  additionalDeduction: string;
  totalDeduction: string;
  adjustmentIncrease: string;
  adjustmentDecrease: string;
  accountingProfit: string;
  adjustedIncome: string;
  taxableIncome: string;
  incomeTaxAmount: string | null;
  ruleContext: RuleContext | null;
  conserved: boolean;
}

export interface TaxCalculation {
  lines: TaxLineCalculation[];
  expenses: ExpenseCalculation[];
  vat: VatSummary;
  enterprise: EnterpriseSummary;
  rounding: RoundingComponent[];
  issues: TaxIssue[];
  conserved: boolean;
}

export interface TaxSourceAudit {
  id: string;
  name: string;
  sheet: string;
  range: string;
  recordCount: number;
  provenance?: SourceProvenance;
  warnings: string[];
}

export interface TaxFilingLine {
  lineId: string;
  direction: TaxDirection;
  inputTreatment: InputTreatment | null;
  amounts: TaxLineAmounts;
  sourceRefs: SourceCell[];
}

export interface TaxFilingLineDelta {
  lineId: string;
  previous: TaxLineAmounts | null;
  current: TaxLineAmounts | null;
  delta: TaxLineAmounts;
  sourceRefs: SourceCell[];
}

export interface TaxFilingRecord {
  id: string;
  requestId: string;
  revision: number;
  parentRevision: number | null;
  kind: 'original' | 'corrected';
  period: TaxPeriod;
  reason: string;
  reviewer: string | null;
  sourceRefs: SourceCell[];
  lines: TaxFilingLine[];
  vat: VatSummary;
  enterprise: EnterpriseSummary;
  deltaByTaxLine: TaxFilingLineDelta[];
  calculationFingerprint: string;
  fingerprint: string;
  correctionOf?: { requestId: string; revision: number; fingerprint: string };
  correctedAt?: number;
  /** This package records drafts/reviews only; it never declares filing success. */
  externalSubmission: false;
  filingDeclared: false;
}

export interface TaxFilingReviewRecord {
  requestId: string;
  revision: number;
  filingFingerprint: string;
  decision: 'ready' | 'changes-required';
  reason: string;
  reviewer: string;
  reviewedOn: string;
  decidedAt: number;
  sourceRefs: SourceCell[];
  receipt?: UserSuppliedReceipt;
}

interface TaxDispositionRecordBase {
  id: string;
  requestId: string;
  revision: number;
  /** Optional for legacy checkpoints; filingHistory supplies both identities when absent. */
  lineageId?: string;
  periodId?: string;
  amount: string;
  reason: string;
  reviewer: string;
  recordedAt: number;
  sourceRefs: SourceCell[];
  /** A user record only; no host payment, bank result, refund, or ledger writeback is asserted. */
  userSupplied: true;
}

export interface TaxPaymentDispositionRecord extends TaxDispositionRecordBase {
  kind: 'payment';
  /** Required on effective payment evidence. */
  receipt?: UserSuppliedReceipt;
}

export interface TaxRetainedCreditDispositionRecord extends TaxDispositionRecordBase {
  kind: 'retained-credit';
  /** Forbidden on effective retained-credit evidence. */
  receipt?: UserSuppliedReceipt;
}

interface TaxOverpaymentDispositionRecordBase extends TaxDispositionRecordBase {
  /** Independent receipt identity for this refund/other-disposition record. */
  receipt: UserSuppliedReceipt;
  /** Explicit effective payment receipt link, scoped by the record's period and lineage. */
  paymentReceiptReference: string;
}

export interface TaxRefundDispositionRecord extends TaxOverpaymentDispositionRecordBase {
  kind: 'refund';
}

export interface TaxOtherDispositionRecord extends TaxOverpaymentDispositionRecordBase {
  kind: 'other-disposition';
}

export type TaxDispositionRecord =
  | TaxPaymentDispositionRecord
  | TaxRetainedCreditDispositionRecord
  | TaxRefundDispositionRecord
  | TaxOtherDispositionRecord;

export interface TaxDispositionSummary {
  currentPayable: string;
  recordedPaymentAmount: string;
  /** Legacy signed arithmetic: currentPayable-recordedPaymentAmount; negative means actual excess. */
  remainingPayable: string;
  /** Actual payment excess, independent of VAT currentCredit/endingCredit. */
  overpaymentAmount: string;
  recordedRefundAmount: string;
  recordedOtherDispositionAmount: string;
  /** Unexplained actual excess; zero only when all excess has effective linked evidence. */
  unresolvedOverpaymentAmount: string;
  currentCredit: string;
  recordedRetainedCredit: string;
  endingCredit: string;
  nextPeriodCarryforward: string;
  /** Null until the required human disposition makes the opening trustworthy. */
  trustedNextPeriodOpening: string | null;
  conserved: boolean;
}

export interface TaxFilingSchedule extends TaxFilingScheduleInput {
  status: 'pending' | 'ready' | 'changes-required' | 'blocked';
  currentRevision: number;
  filingFingerprint: string;
  reviewer: string | null;
  reviewedOn: string | null;
}

export interface TaxContinuationRecord {
  id: string;
  fromRequestId: string;
  fromRevision: number;
  toRequestId: string;
  toRevision: number;
  fromPeriodId: string;
  toPeriodId: string;
  amount: string;
  reason: string;
  reviewer: string;
  continuedAt: number;
  previousFilingFingerprint: string;
  sourceRefs: SourceCell[];
  /** Identifies the immutable continuation replaced by a cascade edge. */
  cascadeOfContinuationId?: string;
}

export interface TaxCaseDataSnapshot {
  requestId: string;
  revision: number;
  periodId: string;
  caseData: TaxCaseData;
}

/** Compact authoritative identities; amounts and reviews are always recomputed from caseDataHistory. */
export interface TaxPeriodCascadeNodeRecord {
  periodId: string;
  requestId: string;
  revision: number;
  previousRequestId: string;
  previousRevision: number;
  parentRequestId?: string;
  parentRevision?: number;
  continuationId?: string;
}

export interface TaxPeriodCascadeRecord {
  id: string;
  targetPeriodId: string;
  rootRequestId: string;
  revision: number;
  reason: string;
  reviewer: string;
  correctedAt: number;
  sourceRefs: SourceCell[];
  nodes: TaxPeriodCascadeNodeRecord[];
}

export interface TaxPeriodCascadeVatDelta {
  openingCredit: string;
  currentPayable: string;
  currentCredit: string;
  endingCredit: string;
  nextPeriodCarryforward: string;
}

export interface TaxPeriodCascadeCreditBridge {
  continuationId: string | null;
  fromPeriodId: string | null;
  fromRequestId: string | null;
  fromCorrectedFilingFingerprint: string | null;
  openingBefore: string;
  openingFromPreviousEnding: string | null;
  openingAfter: string;
  endingBefore: string;
  endingAfter: string;
  recordedRetainedCredit: string;
  trustedNextPeriodOpening: string | null;
  conserved: boolean;
}

export interface TaxPeriodCascadeReceipt {
  key: string;
  kind: 'payment' | 'refund' | 'other-disposition';
  periodId: string;
  reference: string;
  amount: string;
  requestId: string;
  revision: number;
  /** Present only for refund/other-disposition; identifies their effective payment evidence. */
  paymentReceiptReference?: string;
  sourceRefs: SourceCell[];
}

export interface TaxPeriodCascadePeriodResult {
  period: TaxPeriod;
  requestId: string;
  revision: number;
  previousRequestId: string;
  previousRevision: number;
  calculation: TaxCalculation;
  current: TaxFilingRecord;
  schedule: TaxFilingSchedule;
  dispositionSummary: TaxDispositionSummary;
  review: TaxReviewSummary;
  delta: TaxPeriodCascadeVatDelta;
  creditBridge: TaxPeriodCascadeCreditBridge;
  /** One effective payment receipt per period/reference; immutable duplicate records remain in history. */
  receipts: TaxPeriodCascadeReceipt[];
  staleReviews: Array<{ requestId: string; revision: number; filingFingerprint: string }>;
  confirmationRequired: true;
  confirmed: boolean;
}

export interface TaxPeriodCascadeResult {
  id: string;
  targetPeriodId: string;
  rootRequestId: string;
  revision: number;
  reason: string;
  reviewer: string;
  correctedAt: number;
  sourceRefs: SourceCell[];
  /** Topological order from the earliest explicitly corrected period. */
  periods: TaxPeriodCascadePeriodResult[];
  allPeriodsConfirmed: boolean;
  externalSubmission: false;
  filingDeclared: false;
  taxPayment: false;
  taxRefund: false;
}

export interface TaxStaleArtifact {
  kind: 'delivery-preparation' | 'publication';
  generationId: string;
  requestId: string | null;
  revision: number;
  periodId: string | null;
  stale: true;
  reason: 'PERIOD_REVISION_SUPERSEDED';
  supersededByRequestId: string | null;
  supersededByRevision: number | null;
}

export interface TaxFilingState {
  schedule: TaxFilingSchedule;
  current: TaxFilingRecord;
  history: TaxFilingRecord[];
  reviews: TaxFilingReviewRecord[];
  dispositions: TaxDispositionRecord[];
  dispositionSummary: TaxDispositionSummary;
  continuations: TaxContinuationRecord[];
}

export interface TaxReviewSummary {
  pendingIssueIds: string[];
  acknowledgedIssueIds: string[];
  rejectedIssueIds: string[];
  revisionRequiredIssueIds: string[];
  filingReviewReady: boolean;
  productionEligible: boolean;
  readyForDelivery: boolean;
}

export interface TaxWorkbookSheet {
  name: string;
  columns: string[];
  rows: string[][];
  stringAmountColumns: number[];
}

export interface TaxWorkbookPlan {
  name: '税务计算底稿.xlsx';
  sheets: TaxWorkbookSheet[];
}

export interface TaxReport {
  markdown: string;
  workbook: TaxWorkbookPlan;
  mode: 'working' | TaxDeliveryMode;
  visibleMark: string;
}

export interface TaxSignedRuleResource {
  ruleSetId: string;
  relativePath: string;
  sha256: string;
}

export type TaxRuleBasis =
  | { kind: 'signed-rule-resources'; asOf: string; resources: TaxSignedRuleResource[] }
  | { kind: 'legacy-unclassified'; reason: string };

export interface TaxDeliveryClassification {
  mode: TaxDeliveryMode;
  testDraft: boolean;
  readyForFinalDelivery: boolean;
  ruleBasis: TaxRuleBasis;
}

export interface TaxDeliveryPlan {
  generationId: string;
  lineageId: string;
  requestId: string;
  revision: number;
  periodId?: string;
  cascadeId?: string;
  staleArtifacts?: TaxStaleArtifact[];
  mode: TaxDeliveryMode;
  draft: boolean;
  testDraft: boolean;
  readyForFinalDelivery: boolean;
  ruleBasis: TaxRuleBasis;
  classification: TaxDeliveryClassification;
  filingFingerprint: string;
  document: {
    name: '税务计算复核说明.docx';
    format: 'docx';
    content: { format: 'markdown'; text: string };
  };
  pdf: {
    name: '税务计算复核说明.pdf';
    format: 'pdf';
    content: { format: 'markdown'; text: string };
  };
  workbook: TaxWorkbookPlan;
  archive: {
    name: string;
    entries: Array<
      | { kind: 'artifact-step'; stepId: 'render-document' | 'render-pdf' | 'render-workbook'; path: 'artifact'; name: string }
      | { kind: 'inline-json'; name: 'tax-calculation.json' | 'calculation-traces.json' | 'period-cascade.json'; content: unknown }
    >;
    manifest: {
      name: 'manifest.json';
      content: {
        schemaVersion: 2;
        generationId: string;
        lineageId: string;
        requestId: string;
        revision: number;
        generatorVersion: 'tax-cn-1.4.0';
        mode: TaxDeliveryMode;
        draft: boolean;
        testDraft: boolean;
        readyForFinalDelivery: boolean;
        ruleBasis: TaxRuleBasis;
        classification: TaxDeliveryClassification;
        filingFingerprint: string;
        dispositionSummary: TaxDispositionSummary;
        periodId: string;
        cascadeId?: string;
        staleArtifacts: TaxStaleArtifact[];
        ruleSetId: string;
        ruleVersion: string;
        synthetic: boolean;
        testOnly: boolean;
        sources: TaxSourceAudit[];
        issueIds: string[];
        externalSubmission: false;
        filingDeclared: false;
        ledgerWriteback: false;
        taxPayment: false;
        taxRefund: false;
      };
    };
  };
}

export interface TaxPublication {
  published: true;
  generationId: string;
  lineageId: string;
  requestId?: string;
  periodId?: string;
  revision: number;
  mode: TaxDeliveryMode;
  testDraft: boolean;
  readyForFinalDelivery: boolean;
  ruleBasis: TaxRuleBasis;
  classification: TaxDeliveryClassification;
  externalSubmission: false;
  artifacts: Array<{
    kind: 'workbook' | 'explanation' | 'document' | 'run' | 'manifest' | 'archive' | 'other';
    name: string;
    path: string;
    type: string;
    size: number;
    sha256: string;
  }>;
}

export interface TaxRunResult {
  requestId: string;
  title: string;
  lineageId: string;
  revision: number;
  parentRequestId?: string;
  /** Present only on intake-preflight tasks; never a filing or delivery claim. */
  preflightOnly?: true;
  jurisdiction: string;
  period: TaxPeriod;
  ruleSet: TaxRuleSet;
  calculation: TaxCalculation;
  /** Top-level alias consumed by the host's generic fingerprinted decision control. */
  issues: TaxIssue[];
  filing: TaxFilingState;
  review: TaxReviewSummary;
  reviewDecisions: TaxReviewDecision[];
  revisionHistory: TaxRevisionRecord[];
  sources: TaxSourceAudit[];
  report: TaxReport;
  deliveryPreparations: TaxDeliveryPlan[];
  /** Populated only from host-supplied historical checkpoint data, never by the engine. */
  publications: TaxPublication[];
  /** Latest cascade is derived afresh; stale artifact annotations never rewrite published history. */
  periodCascade?: TaxPeriodCascadeResult;
  staleArtifacts: TaxStaleArtifact[];
  disclaimers: string[];
}

export interface TaxEngineCheckpoint {
  schemaVersion: 2;
  engineVersion: 'tax-cn-1.4.0';
  requestId: string;
  lineageId: string;
  revision: number;
  parentRequestId?: string;
  caseData: TaxCaseData;
  /** Optional only for legacy checkpoints; every new operation snapshots authoritative period inputs. */
  caseDataHistory?: TaxCaseDataSnapshot[];
  calculation?: TaxCalculation;
  report?: TaxReport;
  reviewDecisions: TaxReviewDecision[];
  revisionHistory: TaxRevisionRecord[];
  filingHistory: TaxFilingRecord[];
  filingReviews: TaxFilingReviewRecord[];
  dispositions: TaxDispositionRecord[];
  continuations: TaxContinuationRecord[];
  /** Compact immutable identities for older cascade delivery plans; full documents stay in published artifacts. */
  deliveryPreparationHistory?: Array<{ generationId: string; requestId: string; revision: number; periodId?: string }>;
  periodCascades?: TaxPeriodCascadeRecord[];
  deliveryPreparations: TaxDeliveryPlan[];
  publications: TaxPublication[];
}

export interface TaxEngineInput extends Partial<TaxCaseData> {
  /** Declarative workspace JSON draft; explicit top-level fields take precedence. */
  caseData?: TaxCaseData;
  operation: TaxEngineOperation;
  requestId: string;
  revision: number;
  parentRequestId?: string;
  changes?: TaxRevisionChanges;
  revisionReason?: string;
  changedAt?: number;
  correction?: TaxCorrectionInput;
  continuation?: TaxContinuationInput;
  review?: TaxReviewInput;
  decisions?: TaxIssueDecisionInput[];
  delivery?: {
    generationId: string;
    mode: TaxDeliveryMode;
    ruleBasis?: TaxRuleBasis;
    periodRequestId?: string;
    periodRevision?: number;
  };
  /** Added by the host execution adapter; never used as executable code. */
  action?: string;
}

export interface TaxEngineOutput {
  output: {
    /** Delivery uses a compact current projection; full history remains in checkpoint and the delivery plan. */
    result: TaxRunResult;
    delivery?: TaxDeliveryPlan;
    schemaVersion?: 1;
    revision?: number;
    currentStep?: 'preflight';
    issues?: TaxIssue[];
  };
  checkpoint: TaxEngineCheckpoint;
  warnings: string[];
}

export const TAX_DISCLAIMERS = [
  '本结果仅是由输入规则驱动的确定性计算与复核底稿，不构成当前法定税率或税收政策声明。',
  '实际 final 交付必须选择具有明确来源、已复核且已验证的非 synthetic、非 testOnly 规则；测试数据只能形成醒目标记的草稿。',
  '未知、冲突、跨期和期间外行必须人工复核或修订；规则分类缺失、testOnly、synthetic、未验证和规则冲突必须修订，不得点击 acknowledged 绕过。',
  '付款、退款、其他超额处置与申报回执字段仅复制用户提供的引用，不表示已付款、银行结果、已退款、已申报、申报成功或税务机关受理/批准。',
  '本包不自动申报、不缴税、不退款、不申请退税、不写回账簿、不生成真实文件；taxRefund=false，文件与哈希仅由宿主能力真实生成。',
] as const;
