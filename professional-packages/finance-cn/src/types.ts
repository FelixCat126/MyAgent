/** Canonical CNY amount. Engine outputs always have two decimal places. */
export type CnyAmount = string;
/** Integer fen represented as a string so precision never depends on a JS number. */
export type FenAmount = string;
/** ISO calendar date: YYYY-MM-DD. */
export type FinanceDate = string;

export type Direction = 'debit' | 'credit';

export interface FinancePeriod {
  id: string;
  start: FinanceDate;
  end: FinanceDate;
}

export type FinancePeriodRecordKind = 'invoice' | 'bank';
export type FinanceRecordOrigin = 'opening' | 'current';

export interface FinanceCarriedFrom {
  periodId: string;
  lineageId: string;
  revision: number;
  closingItemId: string;
}

export type FinanceField =
  | 'id'
  | 'businessKey'
  | 'invoiceNumber'
  | 'amount'
  | 'direction'
  | 'date'
  | 'counterparty'
  | 'matchGroupId'
  | 'invoiceId'
  | 'bankTransactionId'
  | 'accountCode'
  | 'accountName'
  | 'accountCategory'
  | 'normalDirection'
  | 'auxiliary'
  | 'debit'
  | 'credit'
  | 'voucherId'
  | 'lineId'
  | 'documentId'
  | 'dueOn'
  | 'cashFlowItem'
  | 'summary'
  | 'postedEvidence'
  | 'assetId'
  | 'eventId'
  | 'eventKind'
  | 'originalCost'
  | 'residualValue'
  | 'inServiceMonth'
  | 'usefulLifeYears'
  | 'openingAccumulatedDepreciation'
  | 'openingNetBookValue'
  | 'additionAmount'
  | 'disposalCost'
  | 'disposalAccumulatedDepreciation'
  | 'disposalProceeds'
  | 'depreciationMethod'
  | 'depreciationRounding'
  | 'additionConvention'
  | 'disposalConvention'
  | 'finalPeriodConvention'
  | 'fixedAssetAccountCode'
  | 'accumulatedDepreciationAccountCode'
  | 'evidenceId'
  | 'reference'
  | 'verified'
  | 'item'
  | 'code';

export interface FinanceSourceRef {
  /** Exact signed source identity; Sheet!Cell alone is ambiguous across files. */
  sourceId: string;
  sheet: string;
  cell: string;
  /** Stable display address in the form Sheet!Cell. */
  address: string;
  field?: FinanceField;
}

export type FinanceFieldSources = Partial<Record<FinanceField, FinanceSourceRef>>;

export interface InvoiceRecord {
  id: string;
  invoiceNumber: string;
  amount: CnyAmount;
  direction: Direction;
  date?: FinanceDate;
  counterparty?: string;
  /** Defaults to normalized invoiceNumber for duplicate detection. */
  businessKey?: string;
  /** Opening records retain their original source and explicit carry-forward chain. */
  opening?: boolean;
  carriedFrom?: FinanceCarriedFrom;
  source: FinanceSourceRef;
  fieldSources?: FinanceFieldSources;
}

export interface BankTransaction {
  id: string;
  amount: CnyAmount;
  direction: Direction;
  date?: FinanceDate;
  counterparty?: string;
  /** Normalized invoice number explicitly referenced by the bank transaction. */
  invoiceNumber?: string;
  businessKey?: string;
  /** Opening records retain their original source and explicit carry-forward chain. */
  opening?: boolean;
  carriedFrom?: FinanceCarriedFrom;
  source: FinanceSourceRef;
  fieldSources?: FinanceFieldSources;
}

export interface FinanceOpeningItem {
  kind: FinancePeriodRecordKind;
  /** Complete original business record; its amount may exceed the remaining opening amount. */
  record: InvoiceRecord | BankTransaction;
  amount: CnyAmount;
  carriedFrom: FinanceCarriedFrom;
}

export interface FinanceOpeningExclusion {
  closingItemId: string;
  reason: string;
  reviewer: string;
  reviewedAt: string;
  source: FinanceSourceRef;
}

export interface FinanceOpeningEvidence {
  period: FinancePeriod;
  lineageId: string;
  revision: number;
  /** Previous public result fingerprint; required by the signed 1.4.0 engine. */
  resultFingerprint?: string;
  closingItems: FinanceClosingItem[];
  /** Every omitted closing item requires an explicit evidenced human exclusion. */
  excludedClosingItems?: FinanceOpeningExclusion[];
}

export interface FinanceRecordBalance {
  kind: FinancePeriodRecordKind;
  recordId: string;
  origin: FinanceRecordOrigin;
  availableAmount: CnyAmount;
  allocatedAmount: CnyAmount;
  remainingAmount: CnyAmount;
  source: FinanceSourceRef;
  carriedFrom?: FinanceCarriedFrom;
}

export type FinanceClosingStatus = 'unmatched' | 'partial' | 'excess' | 'group-only';

export interface FinanceClosingItem {
  id: string;
  kind: FinancePeriodRecordKind;
  recordId: string;
  origin: FinanceRecordOrigin;
  status: FinanceClosingStatus;
  amount: CnyAmount;
  availableAmount: CnyAmount;
  allocatedAmount: CnyAmount;
  /** Net clearing already deducted from amount; absent in legacy pre-disposition results. */
  resolvedAmount?: CnyAmount;
  source: FinanceSourceRef;
  carriedFrom?: FinanceCarriedFrom;
}

export type FinancePendingReason =
  | 'missing-invoice'
  | 'missing-payment'
  | 'missing-evidence'
  | 'partial-match'
  | 'excess-payment'
  | 'group-only'
  | 'amount-difference'
  | 'counterparty-review'
  | 'other';

export type FinancePendingActionKind =
  | 'follow-up'
  | 'supplement-evidence'
  | 'receipt'
  | 'payment'
  | 'refund'
  | 'write-off'
  | 'clearing-reversal';

export interface FinancePendingEvidence {
  /** Stable evidence identity, unique across every action in the lineage. */
  evidenceId: string;
  /** External document/reference number copied from the evidenced source cell. */
  reference: string;
  amount: CnyAmount;
  direction: Direction;
  date: FinanceDate;
  /** Must match the real source cell. False is draft-only until explicit current human review. */
  verified: boolean;
  /** Primary evidenceId cell; it must match fieldSources.evidenceId. */
  source: FinanceSourceRef;
  /** Real cells for evidenceId, reference, amount, direction, date and verified. */
  fieldSources: FinanceFieldSources;
}

/** Append-only human follow-up. No action posts to an external ledger or bank. */
export interface FinancePendingActionInput {
  id: string;
  closingItemId: string;
  kind: FinancePendingActionKind;
  /** Zero for follow-up/evidence; positive for clearing and full clearing reversal. */
  amount: CnyAmount;
  pendingReason: FinancePendingReason;
  ownerId: string;
  dueOn: FinanceDate;
  actionOn: FinanceDate;
  note: string;
  reviewer: string;
  reviewedAt: string;
  /** Must resolve to a real cell in an already authorized source table. */
  source: FinanceSourceRef;
  /** Required for receipt/payment/refund/write-off; consumed even after reversal. */
  evidence?: FinancePendingEvidence;
  /** Required for clearing-reversal and must identify an unreversed clearing on the same item. */
  reversesActionId?: string;
}

export interface FinancePendingAction extends FinancePendingActionInput {
  revision: number;
}

export interface FinancePendingActionState extends FinancePendingAction {
  reversedByActionId?: string;
  /** Unverified drafts never clear balances until an explicit reviewed decision exists. */
  clearingStatus?: 'source-verified' | 'review-approved' | 'unverified-draft';
}

export interface FinancePendingItemState {
  closingItemId: string;
  kind: FinancePeriodRecordKind;
  recordId: string;
  originalAmount: CnyAmount;
  clearedAmount: CnyAmount;
  remainingAmount: CnyAmount;
  status: 'open' | 'partially-cleared' | 'cleared';
  pendingReason: FinancePendingReason;
  ownerId: string;
  dueOn: FinanceDate;
  /** Deterministic age at period.end; null when the original record has no date. */
  ageDays: number | null;
  overdue: boolean;
  source: FinanceSourceRef;
  actionIds: string[];
}

export interface FinancePendingResolution {
  asOf: FinanceDate;
  states: FinancePendingItemState[];
  actions: FinancePendingActionState[];
  clearedAmount: CnyAmount;
  remainingAmount: CnyAmount;
  openCount: number;
  clearedCount: number;
  conserved: boolean;
  externalPosting: false;
  bankExecution: false;
}

export interface FinanceDeferredItem {
  kind: FinancePeriodRecordKind;
  recordId: string;
  record: InvoiceRecord | BankTransaction;
  amount: CnyAmount;
  date: FinanceDate;
  reason: 'outside-period';
  source: FinanceSourceRef;
}

export interface FinancePeriodSideConservation {
  openingAmount: CnyAmount;
  currentAmount: CnyAmount;
  allocatedAmount: CnyAmount;
  closingAmount: CnyAmount;
  /** Disclosed separately and excluded from the conservation equation. */
  deferredAmount: CnyAmount;
  /** Net user-evidenced clearing; opening + current - allocated - resolved - closing = 0. */
  resolvedAmount: CnyAmount;
  /** opening + current - allocated - resolved - closing. */
  difference: CnyAmount;
  conserved: boolean;
}

export interface FinancePeriodConservation {
  invoice: FinancePeriodSideConservation;
  bank: FinancePeriodSideConservation;
}

export interface LedgerEntry {
  id: string;
  amount: CnyAmount;
  direction: Direction;
  date?: FinanceDate;
  matchGroupId?: string;
  invoiceId?: string;
  bankTransactionId?: string;
  businessKey?: string;
  source: FinanceSourceRef;
  fieldSources?: FinanceFieldSources;
}

export type MatchKind = 'strong-reference' | 'exact-one-to-one' | 'exact-subset' | 'many-to-many-total';
export type MatchStatus = 'matched' | 'partial' | 'overpaid' | 'group-only';

export interface MatchAllocation {
  invoiceId: string;
  bankTransactionId: string;
  amount: CnyAmount;
}

export interface MatchGroup {
  id: string;
  kind: MatchKind;
  status: MatchStatus;
  direction: Direction;
  invoiceIds: string[];
  bankTransactionIds: string[];
  invoiceTotal: CnyAmount;
  bankTotal: CnyAmount;
  /** Sum of fabricated-free allocations. Always 0.00 for group-only N:M matches. */
  matchedAmount: CnyAmount;
  invoiceRemainder: CnyAmount;
  bankRemainder: CnyAmount;
  allocations: MatchAllocation[];
  ledgerEntryIds: string[];
  groupOnly: boolean;
}

export type MatchCandidate = Omit<MatchGroup, 'ledgerEntryIds'>;

export interface LedgerAttachment {
  ledgerEntryId: string;
  matchGroupId: string;
  amount: CnyAmount;
}

export type FinanceExceptionCode =
  | 'invalid-row'
  | 'invalid-record'
  | 'identifier-precision-risk'
  | 'leading-zero-amount'
  | 'duplicate-record-id'
  | 'duplicate-business-key'
  | 'direction-conflict'
  | 'counterparty-conflict'
  | 'unresolved-strong-reference'
  | 'ambiguous-match'
  | 'subset-search-limit'
  | 'partial-match'
  | 'over-match'
  | 'group-only'
  | 'unmatched-invoice'
  | 'unmatched-bank-transaction'
  | 'ledger-unattached'
  | 'ledger-attachment-ambiguous'
  | 'ledger-direction-conflict'
  | 'outside-period'
  | 'duplicate-occupancy'
  | 'invalid-allocation'
  | 'conservation-violation'
  | 'accounting-input-invalid'
  | 'voucher-unbalanced'
  | 'duplicate-voucher'
  | 'unknown-account'
  | 'opening-incomplete'
  | 'opening-unbalanced'
  | 'trial-balance-violation'
  | 'auxiliary-incomplete'
  | 'auxiliary-conservation-violation'
  | 'cash-flow-unclassified'
  | 'cash-flow-conservation-violation'
  | 'statement-mapping-invalid'
  | 'statement-conservation-violation'
  | 'invalid-close-adjustment'
  | 'fixed-asset-input-invalid'
  | 'duplicate-fixed-asset'
  | 'fixed-asset-conservation-violation'
  | 'fixed-asset-rounding-required'
  | 'fixed-asset-ledger-difference'
  | 'UNVERIFIED_MATERIAL'
  | 'unverified-evidence';

export interface FinanceException {
  code: FinanceExceptionCode;
  severity: 'warning' | 'error';
  message: string;
  recordIds: string[];
  candidateIds: string[];
  sourceRefs: FinanceSourceRef[];
}

export interface ReconciliationSummary {
  invoiceCount: number;
  bankTransactionCount: number;
  ledgerEntryCount: number;
  matchGroupCount: number;
  allocationGroupCount: number;
  groupOnlyCount: number;
  invoiceTotal: CnyAmount;
  bankTransactionTotal: CnyAmount;
  matchedAmount: CnyAmount;
  groupOnlyAmount: CnyAmount;
  unmatchedInvoiceAmount: CnyAmount;
  unmatchedBankTransactionAmount: CnyAmount;
  partialInvoiceAmount: CnyAmount;
  excessBankTransactionAmount: CnyAmount;
  exceptionCount: number;
}

export interface ReconciliationResult {
  invoices: InvoiceRecord[];
  bankTransactions: BankTransaction[];
  ledgerEntries: LedgerEntry[];
  groups: MatchGroup[];
  allocations: MatchAllocation[];
  ledgerAttachments: LedgerAttachment[];
  exceptions: FinanceException[];
  summary: ReconciliationSummary;
  /** Period projections are present for period-aware runs and absent from legacy pure calls. */
  period?: FinancePeriod;
  openingEvidence?: FinanceOpeningEvidence;
  openingItems?: FinanceOpeningItem[];
  balances?: FinanceRecordBalance[];
  closingItems?: FinanceClosingItem[];
  deferredItems?: FinanceDeferredItem[];
  periodConservation?: FinancePeriodConservation;
  /** Actual follow-up and net clearing derived from append-only current-lineage actions. */
  pendingResolution?: FinancePendingResolution;
}

export interface ReconcileFinanceInput {
  invoices: readonly InvoiceRecord[];
  bankTransactions: readonly BankTransaction[];
  ledgerEntries?: readonly LedgerEntry[];
  period?: FinancePeriod;
  openingEvidence?: FinanceOpeningEvidence;
  openingItems?: readonly FinanceOpeningItem[];
  /** Signed engine runs require the previous public result fingerprint. */
  requireOpeningFingerprint?: boolean;
}

export interface NormalizationResult<T> {
  records: T[];
  warnings: string[];
  exceptions: FinanceException[];
}
