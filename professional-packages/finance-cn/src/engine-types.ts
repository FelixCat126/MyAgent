import type {
  AccountTableMapping,
  BankTableMapping,
  FixedAssetCardTableMapping,
  FixedAssetEventTableMapping,
  InvoiceTableMapping,
  LedgerTableMapping,
  OpeningBalanceTableMapping,
  PriorPeriodCashFlowTableMapping,
  PriorPeriodIncomeTableMapping,
  VoucherTableMapping,
} from './normalize';
import type {
  AccountingCloseResult,
  FinanceAccount,
  FinanceCloseAdjustment,
  FinanceCloseAdjustmentInput,
  FinanceClosePolicy,
  FinanceOpeningBalance,
  FinancePriorPeriodActivity,
  FinancePriorPeriodCashFlow,
  FinancePriorPeriodItem,
  FinanceVoucherLine,
} from './accounting-types';
import type { FinanceFixedAssetCard, FinanceFixedAssetEvent } from './fixed-assets';
import type { TablePreview } from './table';
import type {
  BankTransaction,
  FinanceException,
  FinanceOpeningEvidence,
  FinanceOpeningItem,
  FinancePeriod,
  FinancePendingAction,
  FinancePendingActionInput,
  InvoiceRecord,
  LedgerEntry,
  ReconciliationResult,
} from './types';
import type { ReconciliationExceptionRow } from './report';
import type { FinanceReviewIssue, FinanceReviewSummary } from './review';

export type FinanceEngineOperation = 'run' | 'revise' | 'review' | 'deliver';
export type FinanceSourceKind = 'invoice' | 'bank' | 'ledger' | 'accounts' | 'opening-balances' | 'vouchers'
  | 'fixed-assets' | 'fixed-asset-events' | 'prior-period-income' | 'prior-period-cash-flow';
export type FinanceSourceMapping = InvoiceTableMapping | BankTableMapping | LedgerTableMapping
  | AccountTableMapping | OpeningBalanceTableMapping | VoucherTableMapping
  | FixedAssetCardTableMapping | FixedAssetEventTableMapping
  | PriorPeriodIncomeTableMapping | PriorPeriodCashFlowTableMapping;
export type FinanceNormalizedRecord = InvoiceRecord | BankTransaction | LedgerEntry
  | FinanceAccount | FinanceOpeningBalance | FinanceVoucherLine | FinanceFixedAssetCard | FinanceFixedAssetEvent
  | FinancePriorPeriodItem | FinancePriorPeriodCashFlow;

/** Optional host-owned provenance. The engine copies it but never invents hashes or snapshots. */
export interface FinanceSourceProvenance {
  originalPath?: string;
  snapshotPath?: string;
  size?: number;
  sha256?: string;
}

export interface FinanceEngineSourceInput {
  id: string;
  kind: FinanceSourceKind;
  name?: string;
  /** Used by generic source.read/table.preview capabilities before engine invocation. */
  path?: string;
  sheet: string;
  range: string;
  hasHeader: boolean;
  mapping: FinanceSourceMapping;
  /** Required by the time the pure engine is invoked. */
  table?: TablePreview;
  provenance?: FinanceSourceProvenance;
}

export interface FinanceSourceCheckpoint extends Omit<FinanceEngineSourceInput, 'table' | 'name'> {
  name: string;
  table: TablePreview;
  normalized?: {
    records: FinanceNormalizedRecord[];
    warnings: string[];
    exceptions: FinanceException[];
  };
}

export interface FinanceSourceAudit {
  id: string;
  kind: FinanceSourceKind;
  name: string;
  path?: string;
  sheet: string;
  range: string;
  hasHeader: boolean;
  mapping: FinanceSourceMapping;
  recordCount: number;
  warnings: string[];
  provenance?: FinanceSourceProvenance;
}

export interface FinanceAmountOverrideInput {
  kind: FinanceSourceKind;
  recordId: string;
  amount: string;
  reason: string;
}

export interface FinanceMappingOverrideInput {
  sourceId: string;
  mapping: FinanceSourceMapping;
  reason: string;
}

export interface FinanceManualAllocationInput {
  groupId: string;
  invoiceId: string;
  bankTransactionId: string;
  amount: string;
  reason: string;
}

export interface FinanceAmountOverride extends FinanceAmountOverrideInput {
  revision: number;
}

export interface FinanceMappingOverride extends FinanceMappingOverrideInput {
  revision: number;
}

export interface FinanceManualAllocation extends FinanceManualAllocationInput {
  revision: number;
}

export type FinanceSourceRevisionOperation = 'add' | 'replace';

/**
 * Exclusive source-revision metadata. `FinanceEngineInput.sources` contains exactly
 * the changed descriptors referenced here; unchanged sources are never re-read.
 */
export interface FinanceSourceRevisionInput {
  operation: FinanceSourceRevisionOperation;
  sourceId: string;
  /** Required for replace and forbidden for add. */
  expectedPreviousSha256?: string;
  /** Must exactly equal the changed descriptor's host provenance SHA-256. */
  newSha256: string;
  reason: string;
  reviewer: string;
  reviewedAt: string;
}

/** Complete public audit record; the checkpoint retains the full changed preview in sources. */
export interface FinanceSourceRevision extends FinanceSourceRevisionInput {
  revision: number;
  source: FinanceSourceAudit;
}

export interface FinanceReviewInput {
  exceptionIds: string[];
  decision: 'reviewed' | 'rejected';
  reason: string;
  /** Explicit host timestamp keeps the pure engine deterministic. */
  decidedAt: number;
}

export interface FinanceReviewDecision {
  exceptionId: string;
  decision: FinanceReviewInput['decision'];
  reason: string;
  decidedAt: number;
  revision: number;
  /** Present for current schema decisions; legacy historical entries remain readable. */
  fingerprint?: string;
  reviewer?: string;
}

export interface FinanceCurrentReviewDecisionInput {
  issueId: string;
  fingerprint: string;
  issueRevision: number;
  decision: FinanceReviewInput['decision'];
  reviewer: string;
  reason: string;
  decidedAt: number;
}

export type FinanceWorkbookCell = string | number | boolean | null;

export interface FinanceWorkbookSheet {
  name: string;
  columns: string[];
  rows: FinanceWorkbookCell[][];
  /** Zero-based columns that a host must write as text, never numeric Excel cells. */
  stringAmountColumns: number[];
}

export interface FinanceWorkbookSpec {
  name: string;
  sheets: FinanceWorkbookSheet[];
}

export interface FinanceReportData {
  markdown: string;
  exceptionRows: ReconciliationExceptionRow[];
  workbook: FinanceWorkbookSpec;
}

export interface FinancePublishedArtifact {
  kind: 'workbook' | 'explanation' | 'run' | 'manifest' | 'archive';
  name: string;
  path: string;
  size: number;
  type: string;
  sha256?: string;
}

export interface FinancePublication {
  published: true;
  generationId: string;
  lineageId: string;
  revision: number;
  mode: FinanceDeliveryMode;
  testDraft: boolean;
  scope: FinanceDeliveryScope;
  resultFingerprint: string;
  artifacts: FinancePublishedArtifact[];
}

export type FinanceDeliveryMode = 'draft' | 'final';
export type FinanceDeliveryScope = 'redacted-summary' | 'sensitive-detail';

export interface FinanceRuleResourceDescriptor {
  ruleSetId: string;
  relativePath: string;
  sha256: string;
}

export interface FinanceSignedRuleResourceBasis {
  kind: 'signed-rule-resources';
  asOf: string;
  resources: FinanceRuleResourceDescriptor[];
}

export interface FinanceRuleFreeBasis {
  kind: 'rule-free-deterministic';
  reason: string;
}

export type FinanceRuleResourceBasis = FinanceSignedRuleResourceBasis | FinanceRuleFreeBasis;

export interface FinanceHostRuleResource {
  ruleSetId: string;
  relativePath: string;
  sha256: string;
  size: number;
  content: Record<string, unknown>;
}

export interface FinanceDeliveryClassification {
  mode: FinanceDeliveryMode;
  testDraft: boolean;
  scope: FinanceDeliveryScope;
  resultFingerprint: string;
  readyForFinalDelivery: boolean;
  ruleBasis: FinanceRuleResourceBasis;
}

export interface FinanceDeliveryPlan {
  generationId: string;
  sourceRequestId: string;
  lineageId: string;
  revision: number;
  mode: FinanceDeliveryMode;
  testDraft: boolean;
  scope: FinanceDeliveryScope;
  resultFingerprint: string;
  review: FinanceReviewSummary;
  document: {
    name: string;
    format: 'docx';
    content: { format: 'markdown'; text: string };
  };
  pdf: {
    name: string;
    format: 'pdf';
    content: { format: 'markdown'; text: string };
  };
  workbook: FinanceWorkbookSpec;
  archive: {
    name: string;
    entries: Array<
      | { kind: 'artifact-step'; stepId: 'render-document' | 'render-pdf' | 'render-workbook'; path: 'artifact'; name: string }
      | { kind: 'inline-json'; name: 'run.json'; content: unknown }
    >;
    manifest: {
      name: 'manifest.json';
      content: {
        schemaVersion: 1;
        generationId: string;
        sourceRequestId: string;
        lineageId: string;
        revision: number;
        mode: FinanceDeliveryMode;
        testDraft: boolean;
        scope: FinanceDeliveryScope;
        resultFingerprint: string;
        readyForFinalDelivery: boolean;
        ruleBasis: FinanceDeliveryClassification['ruleBasis'];
        classification: FinanceDeliveryClassification;
        review: FinanceReviewSummary;
        generatorVersion: 'finance-cn-1.12.0';
        sources: Array<FinanceSourceAudit | Pick<FinanceSourceAudit, 'id' | 'kind' | 'recordCount'>>;
        warnings: string[];
      };
    };
  };
}

export interface FinanceRunResult {
  requestId: string;
  title: string;
  lineageId: string;
  revision: number;
  resultFingerprint: string;
  parentRequestId?: string;
  /** Present only on intake-preflight tasks; never a delivery-readiness claim. */
  preflightOnly?: true;
  sources: FinanceSourceAudit[];
  reconciliation: ReconciliationResult;
  accountingClose?: AccountingCloseResult;
  /** CPA 财管计算结果（比率/本量利/杠杆/资本成本/投资/估值），非审计或估值结论。 */
  financialManagement?: import('./financialManagement').FinanceManagementResult;
  closeAdjustments: FinanceCloseAdjustment[];
  warnings: string[];
  amountOverrides: FinanceAmountOverride[];
  mappingOverrides: FinanceMappingOverride[];
  manualAllocations: FinanceManualAllocation[];
  sourceRevisions: FinanceSourceRevision[];
  pendingActions: FinancePendingAction[];
  reviewDecisions: FinanceReviewDecision[];
  issues: FinanceReviewIssue[];
  reviewSummary: FinanceReviewSummary;
  report: FinanceReportData;
  /** Prepared plans are not published artifacts. */
  deliveryPreparations: FinanceDeliveryPlan[];
  /** Only host-confirmed publish results belong here. */
  publications: FinancePublication[];
}

export interface FinanceEngineCheckpoint {
  schemaVersion: 1;
  engineVersion: 'finance-cn-1.12.0';
  requestId: string;
  title: string;
  lineageId: string;
  revision: number;
  parentRequestId?: string;
  period: FinancePeriod;
  /** Optional prior-period activity, normalized from its own authorized tables. */
  priorPeriodActivity?: FinancePriorPeriodActivity;
  openingEvidence?: FinanceOpeningEvidence;
  openingItems: FinanceOpeningItem[];
  closePolicy?: FinanceClosePolicy;
  closeAdjustments: FinanceCloseAdjustment[];
  /** 财管输入参数（用户提供的比率政策与独立计算参数）。 */
  financialManagementInput?: import('./financialManagement').FinanceManagementInput;
  financialManagement?: import('./financialManagement').FinanceManagementResult;
  sources: FinanceSourceCheckpoint[];
  amountOverrides: FinanceAmountOverride[];
  mappingOverrides: FinanceMappingOverride[];
  manualAllocations: FinanceManualAllocation[];
  sourceRevisions: FinanceSourceRevision[];
  pendingActions: FinancePendingAction[];
  reviewDecisions: FinanceReviewDecision[];
  reconciliation?: ReconciliationResult;
  accountingClose?: AccountingCloseResult;
  report?: FinanceReportData;
  deliveryPreparations: FinanceDeliveryPlan[];
  publications: FinancePublication[];
}

export interface FinanceEngineInput {
  operation: FinanceEngineOperation;
  requestId: string;
  title?: string;
  revision: number;
  /** Required for run; revise/review/deliver inherit it from the checkpoint. */
  period?: FinancePeriod;
  /** Required only when prior-period tables are present; revise/review/deliver inherit it. */
  priorPeriodActivity?: FinancePriorPeriodActivity;
  openingEvidence?: FinanceOpeningEvidence;
  openingItems?: FinanceOpeningItem[];
  closePolicy?: FinanceClosePolicy;
  closeAdjustments?: FinanceCloseAdjustmentInput[];
  /** 财管输入参数；run/revise 提供，review/deliver 从 checkpoint 继承。 */
  financialManagement?: import('./financialManagement').FinanceManagementInput;
  /** 1.12.0 分录差错检查的独立来源、期间与选项；不与月结 sources 混用。 */
  audit?: Record<string, unknown>;
  /** 分录差错检查选项，由 prepare-audit-sources 透传。 */
  options?: import('./journalAudit/types').JournalAuditOptions;
  sources?: FinanceEngineSourceInput[];
  sourceRevisions?: FinanceSourceRevisionInput[];
  amountOverrides?: FinanceAmountOverrideInput[];
  mappingOverrides?: FinanceMappingOverrideInput[];
  manualAllocations?: FinanceManualAllocationInput[];
  pendingActions?: FinancePendingActionInput[];
  review?: FinanceReviewInput;
  decisions?: FinanceCurrentReviewDecisionInput[];
  expectedFingerprint?: string;
  ruleResourceBasis?: FinanceSignedRuleResourceBasis;
  resource?: FinanceHostRuleResource;
  resourceDisposition?: 'production' | 'test-only' | 'unverified';
  delivery?: {
    generationId: string;
    mode?: FinanceDeliveryMode;
    scope?: FinanceDeliveryScope;
    sensitiveAuthorization?: { detailGranted: boolean; scopeGranted: boolean };
  };
  /** Added by the signed execution adapter; never used as executable code. */
  action?: string;
}

export interface FinanceEngineOutputData {
  result: FinanceRunResult;
  /** Independent workbench branch has no FinanceRunResult/checkpoint; these are its public outputs. */
  workbench?: import('./workbench').FinanceWorkbenchResult;
  /** 独立分录差错检查结果；不含月结 FinanceRunResult。 */
  audit?: import('./journalAudit/types').FinanceJournalAuditResult;
  document?: FinanceDeliveryPlan['document'];
  pdf?: FinanceDeliveryPlan['pdf'];
  workbook?: FinanceWorkbookSpec;
  delivery?: FinanceDeliveryPlan;
  schemaVersion?: 1;
  revision?: number;
  currentStep?: 'preflight';
  preflightOnly?: true;
  boundary?: string;
  sources?: Array<{ id: string; kind: FinanceSourceKind; recordCount: number }>;
  counts?: Record<string, number>;
  issueCounts?: Array<{ code: string; count: number }>;
  conservation?: { checks: number; conserved: number; failed: number; allConserved: boolean };
  contentReviewRequired?: true;
  issues?: FinanceReviewIssue[];
  reviewSummary?: FinanceReviewSummary;
}

export interface FinanceEngineOutput {
  output: FinanceEngineOutputData;
  checkpoint: FinanceEngineCheckpoint;
  warnings: string[];
}
