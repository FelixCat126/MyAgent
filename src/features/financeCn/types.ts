/** Canonical CNY amount. Engine outputs always have two decimal places. */
export type CnyAmount = string;
/** Integer fen represented as a string so precision never depends on a JS number. */
export type FenAmount = string;
/** ISO calendar date: YYYY-MM-DD. */
export type FinanceDate = string;

export type Direction = 'debit' | 'credit';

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
  | 'bankTransactionId';

export interface FinanceSourceRef {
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
  source: FinanceSourceRef;
  fieldSources?: FinanceFieldSources;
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
  | 'duplicate-occupancy'
  | 'invalid-allocation'
  | 'conservation-violation';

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
}

export interface ReconcileFinanceInput {
  invoices: readonly InvoiceRecord[];
  bankTransactions: readonly BankTransaction[];
  ledgerEntries?: readonly LedgerEntry[];
}

export interface NormalizationResult<T> {
  records: T[];
  warnings: string[];
  exceptions: FinanceException[];
}
