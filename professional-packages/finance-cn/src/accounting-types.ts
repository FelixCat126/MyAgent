import type {
  FinanceFixedAssetCard,
  FinanceFixedAssetEvent,
  FinanceFixedAssetResult,
} from './fixed-assets';
import type {
  CnyAmount,
  Direction,
  FinanceFieldSources,
  FinancePeriod,
  FinanceSourceRef,
} from './types';

export type FinanceAccountCategory = 'asset' | 'liability' | 'equity' | 'income' | 'expense';
export type FinanceAuxiliaryKind = 'none' | 'receivable' | 'payable' | 'cash';
export type FinanceStatement = 'balance-sheet' | 'income-statement';
export type FinanceStatementGroup = FinanceAccountCategory;
export type FinanceCashFlowDirection = 'inflow' | 'outflow';
export type FinanceCloseAdjustmentKind = 'adjustment' | 'reversal';

export interface FinanceAccount {
  code: string;
  name: string;
  category: FinanceAccountCategory;
  normalDirection: Direction;
  auxiliary: FinanceAuxiliaryKind;
  source: FinanceSourceRef;
  fieldSources?: FinanceFieldSources;
}

export interface FinanceOpeningBalance {
  accountCode: string;
  debit: CnyAmount;
  credit: CnyAmount;
  counterparty?: string;
  documentId?: string;
  dueOn?: string;
  source: FinanceSourceRef;
  fieldSources?: FinanceFieldSources;
}

export interface FinanceVoucherLine {
  voucherId: string;
  lineId: string;
  date: string;
  accountCode: string;
  debit: CnyAmount;
  credit: CnyAmount;
  counterparty?: string;
  documentId?: string;
  dueOn?: string;
  cashFlowItem?: string;
  /** Evidence that this exact line was reviewed and posted in the source system. */
  postedEvidence?: FinanceSourceRef;
  /** Explicit verification state; absent preserves the legacy postedEvidence-only contract. */
  postedEvidenceVerified?: boolean;
  source: FinanceSourceRef;
  fieldSources?: FinanceFieldSources;
}

export interface FinanceAgingBucket {
  minDays: number;
  maxDays: number | null;
}

export interface FinanceStatementMapping {
  accountCode: string;
  statement: FinanceStatement;
  item: string;
  group: FinanceStatementGroup;
  /** Optional chart-of-accounts extension; absence is allowed, an existing account is still fully validated. */
  optional?: boolean;
}

export interface FinanceCashFlowItem {
  code: string;
  label: string;
  direction: FinanceCashFlowDirection;
  /** 经营/投资/筹资分类；缺省为 operating（向后兼容旧现金流项目）。 */
  category?: import('./statementModel').CashFlowCategory;
}

export interface FinanceClosePolicy {
  id: string;
  /** Ordered, contiguous inclusive day ranges; only the final range may be open-ended. */
  agingBuckets: readonly FinanceAgingBucket[];
  cashAccountCodes: readonly string[];
  statementMappings: readonly FinanceStatementMapping[];
  cashFlowItems: readonly FinanceCashFlowItem[];
  currentEarningsItem: string;
  /**
   * Optional structural taxonomy for assembling formal three-statement workpapers.
   * 'prc-general-v1' is a synthetic/testOnly reference layout, not an official standard.
   * Absent keeps the legacy single-period workpapers only.
   */
  taxonomy?: 'prc-general-v1';
  /** 间接法调整项（折旧、往来变动等），须用户显式提供并带来源；缺省不生成间接法补充资料。 */
  indirectAdjustments?: readonly import('./statementBuilder').CashFlowIndirectAdjustment[];
}

/** voucherId may be omitted; the calculation always treats the adjustment id as its voucher id. */
export type FinanceCloseAdjustmentLine = Omit<FinanceVoucherLine, 'voucherId'> & {
  voucherId?: string;
};

/** Append-only input. Checkpoint revisions belong to FinanceCloseAdjustment, not this input shape. */
export interface FinanceCloseAdjustmentInput {
  id: string;
  originalVoucherId: string;
  kind: FinanceCloseAdjustmentKind;
  reason: string;
  reviewer: string;
  reviewedAt: string;
  lines: readonly FinanceCloseAdjustmentLine[];
}

export interface FinanceCloseAdjustment extends FinanceCloseAdjustmentInput {
  revision: number;
}

export interface FinancePriorPeriodItem {
  /** Stable item key in the income-statement taxonomy. */
  item: string;
  amount: CnyAmount;
  source: FinanceSourceRef;
  fieldSources?: FinanceFieldSources;
}

export interface FinancePriorPeriodCashFlow {
  /** Stable cashFlowItems code in the current close policy. */
  code: string;
  amount: CnyAmount;
  source: FinanceSourceRef;
  fieldSources?: FinanceFieldSources;
}

export interface FinancePriorPeriodActivity {
  period: FinancePeriod;
  /** Source for the comparative-period declaration, normally the first prior income row. */
  source: FinanceSourceRef;
  incomeItems: readonly FinancePriorPeriodItem[];
  cashFlowItems: readonly FinancePriorPeriodCashFlow[];
}

export interface AccountingCloseInput {
  period: FinancePeriod;
  accounts: readonly FinanceAccount[];
  openingBalances: readonly FinanceOpeningBalance[];
  voucherLines: readonly FinanceVoucherLine[];
  closePolicy: FinanceClosePolicy;
  /** Optional, fully sourced prior-period activity; never inferred from opening balances. */
  priorPeriodActivity?: FinancePriorPeriodActivity;
  closeAdjustments?: readonly FinanceCloseAdjustmentInput[];
  fixedAssetCards?: readonly FinanceFixedAssetCard[];
  fixedAssetEvents?: readonly FinanceFixedAssetEvent[];
}

export interface FinanceVoucherBalance {
  voucherId: string;
  origin: 'voucher' | 'close-adjustment';
  adjustmentKind?: FinanceCloseAdjustmentKind;
  originalVoucherId?: string;
  debit: CnyAmount;
  credit: CnyAmount;
  /** debit - credit, with its sign retained. */
  difference: CnyAmount;
  balanced: boolean;
  lineCount: number;
  lineIds: string[];
  sourceRefs: FinanceSourceRef[];
}

export interface FinanceTrialBalanceRow {
  accountCode: string;
  openingDebit: CnyAmount;
  openingCredit: CnyAmount;
  periodDebit: CnyAmount;
  periodCredit: CnyAmount;
  closingDebit: CnyAmount;
  closingCredit: CnyAmount;
  conserved: boolean;
  sourceRefs: FinanceSourceRef[];
}

export interface FinanceTrialBalanceConservation {
  openingDebit: CnyAmount;
  openingCredit: CnyAmount;
  periodDebit: CnyAmount;
  periodCredit: CnyAmount;
  closingDebit: CnyAmount;
  closingCredit: CnyAmount;
  conserved: boolean;
}

export interface FinanceAuxiliaryBalance {
  accountCode: string;
  auxiliary: 'receivable' | 'payable';
  counterparty: string;
  documentId: string;
  dueOn: string;
  openingDebit: CnyAmount;
  openingCredit: CnyAmount;
  periodDebit: CnyAmount;
  periodCredit: CnyAmount;
  closingDebit: CnyAmount;
  closingCredit: CnyAmount;
  /** period.end - dueOn in civil days; negative means not yet due. */
  ageDays: number | null;
  agingBucketIndex: number | null;
  sourceRefs: FinanceSourceRef[];
}

export interface FinanceAgingBucketBalance {
  auxiliary: 'receivable' | 'payable';
  bucketIndex: number;
  minDays: number;
  maxDays: number | null;
  debit: CnyAmount;
  credit: CnyAmount;
  /** Absolute closing net; direction disambiguates contra balances without negative amounts. */
  amount: CnyAmount;
  direction: Direction;
  itemCount: number;
}

export interface FinanceCashFlowBalance {
  code: string;
  label: string;
  direction: FinanceCashFlowDirection;
  inflow: CnyAmount;
  outflow: CnyAmount;
  /** inflow - outflow, with its sign retained. */
  net: CnyAmount;
  sourceRefs: FinanceSourceRef[];
}

export interface FinanceCashConservation {
  openingNet: CnyAmount;
  closingNet: CnyAmount;
  ledgerNetChange: CnyAmount;
  cashFlowNet: CnyAmount;
  /** ledgerNetChange - cashFlowNet, with its sign retained. */
  difference: CnyAmount;
  conserved: boolean;
}

export interface FinanceWorkpaperItem {
  item: string;
  group: FinanceStatementGroup;
  accountCodes: string[];
  debit: CnyAmount;
  credit: CnyAmount;
  mappedAmount: CnyAmount;
  amount: CnyAmount;
  sourceRefs: FinanceSourceRef[];
}

export interface FinanceBalanceSheetWorkpaperItem extends FinanceWorkpaperItem {
  /** Non-zero only on currentEarningsItem; already included once in amount. */
  currentEarnings: CnyAmount;
}

/** Internal reconciliation workpaper, never an official statement or an audit conclusion. */
export interface FinanceBalanceSheetWorkpaper {
  kind: 'workpaper';
  statement: 'balance-sheet';
  items: FinanceBalanceSheetWorkpaperItem[];
  assets: CnyAmount;
  liabilities: CnyAmount;
  mappedEquity: CnyAmount;
  currentEarningsItem: string;
  currentEarnings: CnyAmount;
  /** Includes currentEarnings exactly once. */
  equity: CnyAmount;
  liabilitiesAndEquity: CnyAmount;
  /** assets - liabilitiesAndEquity, with its sign retained. */
  difference: CnyAmount;
  conserved: boolean;
}

/** Internal reconciliation workpaper, never an official statement or an audit conclusion. */
export interface FinanceIncomeStatementWorkpaper {
  kind: 'workpaper';
  statement: 'income-statement';
  items: FinanceWorkpaperItem[];
  income: CnyAmount;
  expense: CnyAmount;
  /** income - expense, with its sign retained. */
  profit: CnyAmount;
  conserved: boolean;
}

export interface AccountingCloseResult {
  period: FinancePeriod;
  /** 比较期元数据；不提供 priorPeriodActivity 时明确为 not-provided。 */
  comparison?: {
    kind: 'year-over-year' | 'period';
    status: 'available' | 'not-provided';
    period?: FinancePeriod;
  };
  policyId: string;
  voucherBalances: FinanceVoucherBalance[];
  trialBalance: FinanceTrialBalanceRow[];
  trialBalanceConservation: FinanceTrialBalanceConservation;
  receivables: FinanceAuxiliaryBalance[];
  payables: FinanceAuxiliaryBalance[];
  agingBuckets: FinanceAgingBucketBalance[];
  cashFlows: FinanceCashFlowBalance[];
  cashConservation: FinanceCashConservation;
  balanceSheetWorkpaper: FinanceBalanceSheetWorkpaper;
  incomeStatementWorkpaper: FinanceIncomeStatementWorkpaper;
  /** 启用 taxonomy 时的正式三表工作底稿（含比较列/小计/多步式），仍非正式法定报表。 */
  balanceSheetStatement?: import('./statementBuilder').BalanceSheetStatement;
  incomeStatementStatement?: import('./statementBuilder').IncomeStatementStatement;
  cashFlowStatement?: import('./statementBuilder').CashFlowStatement;
  /** 附注工作底稿（从已有底稿组装，不虚构披露内容）。 */
  notes?: import('./notes').NotesWorkpaper;
  fixedAssets?: FinanceFixedAssetResult;
  exceptions: import('./types').FinanceException[];
  conserved: boolean;
  externalPosting: false;
  ledgerWriteback: false;
}
