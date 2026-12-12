/**
 * Statement taxonomy for the three statements + notes workpapers. These are
 * STRUCTURAL reference definitions for assembling workpapers, NOT an official
 * current accounting-standard chart or a production reporting rule set. Every
 * consumer must keep the synthetic/testOnly marking; nothing here is a legal or
 * audit conclusion. Line items, ordering and subtotal formulas follow common
 * PRC general-enterprise statement conventions for review/learning purposes.
 */

export type StatementSide = 'asset' | 'liability' | 'equity' | 'income' | 'expense';
export type LiquidityClass = 'current' | 'non-current' | 'na';

/** A single line item in the balance sheet taxonomy. */
export interface BalanceSheetLineDef {
  /** Stable item key used by statementMappings[].item. */
  item: string;
  label: string;
  side: StatementSide;
  liquidity: LiquidityClass;
  /** Row number in the standard statement layout. */
  line: number;
  /** Subtotal/aggregate items are computed, not mapped from accounts. */
  kind: 'detail' | 'subtotal' | 'total';
}

/** Balance-sheet line taxonomy (assets = debit-natured, liabilities/equity = credit-natured). */
export const BALANCE_SHEET_LINES: readonly BalanceSheetLineDef[] = [
  // 流动资产
  { item: 'monetary-funds', label: '货币资金', side: 'asset', liquidity: 'current', line: 1, kind: 'detail' },
  { item: 'trading-financial-assets', label: '交易性金融资产', side: 'asset', liquidity: 'current', line: 2, kind: 'detail' },
  { item: 'notes-receivable', label: '应收票据', side: 'asset', liquidity: 'current', line: 3, kind: 'detail' },
  { item: 'accounts-receivable', label: '应收账款', side: 'asset', liquidity: 'current', line: 4, kind: 'detail' },
  { item: 'prepayments', label: '预付款项', side: 'asset', liquidity: 'current', line: 5, kind: 'detail' },
  { item: 'other-receivables', label: '其他应收款', side: 'asset', liquidity: 'current', line: 6, kind: 'detail' },
  { item: 'inventory', label: '存货', side: 'asset', liquidity: 'current', line: 7, kind: 'detail' },
  { item: 'other-current-assets', label: '其他流动资产', side: 'asset', liquidity: 'current', line: 8, kind: 'detail' },
  { item: 'total-current-assets', label: '流动资产合计', side: 'asset', liquidity: 'current', line: 9, kind: 'subtotal' },
  // 非流动资产
  { item: 'fixed-assets', label: '固定资产', side: 'asset', liquidity: 'non-current', line: 10, kind: 'detail' },
  { item: 'construction-in-progress', label: '在建工程', side: 'asset', liquidity: 'non-current', line: 11, kind: 'detail' },
  { item: 'intangible-assets', label: '无形资产', side: 'asset', liquidity: 'non-current', line: 12, kind: 'detail' },
  { item: 'long-term-deferred-expenses', label: '长期待摊费用', side: 'asset', liquidity: 'non-current', line: 13, kind: 'detail' },
  { item: 'deferred-tax-assets', label: '递延所得税资产', side: 'asset', liquidity: 'non-current', line: 14, kind: 'detail' },
  { item: 'other-non-current-assets', label: '其他非流动资产', side: 'asset', liquidity: 'non-current', line: 15, kind: 'detail' },
  { item: 'total-non-current-assets', label: '非流动资产合计', side: 'asset', liquidity: 'non-current', line: 16, kind: 'subtotal' },
  { item: 'total-assets', label: '资产总计', side: 'asset', liquidity: 'na', line: 17, kind: 'total' },
  // 流动负债
  { item: 'short-term-borrowings', label: '短期借款', side: 'liability', liquidity: 'current', line: 18, kind: 'detail' },
  { item: 'notes-payable', label: '应付票据', side: 'liability', liquidity: 'current', line: 19, kind: 'detail' },
  { item: 'accounts-payable', label: '应付账款', side: 'liability', liquidity: 'current', line: 20, kind: 'detail' },
  { item: 'advances-from-customers', label: '预收款项/合同负债', side: 'liability', liquidity: 'current', line: 21, kind: 'detail' },
  { item: 'employee-compensation-payable', label: '应付职工薪酬', side: 'liability', liquidity: 'current', line: 22, kind: 'detail' },
  { item: 'taxes-payable', label: '应交税费', side: 'liability', liquidity: 'current', line: 23, kind: 'detail' },
  { item: 'other-payables', label: '其他应付款', side: 'liability', liquidity: 'current', line: 24, kind: 'detail' },
  { item: 'other-current-liabilities', label: '其他流动负债', side: 'liability', liquidity: 'current', line: 25, kind: 'detail' },
  { item: 'total-current-liabilities', label: '流动负债合计', side: 'liability', liquidity: 'current', line: 26, kind: 'subtotal' },
  // 非流动负债
  { item: 'long-term-borrowings', label: '长期借款', side: 'liability', liquidity: 'non-current', line: 27, kind: 'detail' },
  { item: 'bonds-payable', label: '应付债券', side: 'liability', liquidity: 'non-current', line: 28, kind: 'detail' },
  { item: 'deferred-tax-liabilities', label: '递延所得税负债', side: 'liability', liquidity: 'non-current', line: 29, kind: 'detail' },
  { item: 'other-non-current-liabilities', label: '其他非流动负债', side: 'liability', liquidity: 'non-current', line: 30, kind: 'detail' },
  { item: 'total-non-current-liabilities', label: '非流动负债合计', side: 'liability', liquidity: 'non-current', line: 31, kind: 'subtotal' },
  { item: 'total-liabilities', label: '负债合计', side: 'liability', liquidity: 'na', line: 32, kind: 'total' },
  // 所有者权益
  { item: 'paid-in-capital', label: '实收资本(股本)', side: 'equity', liquidity: 'na', line: 33, kind: 'detail' },
  { item: 'capital-reserve', label: '资本公积', side: 'equity', liquidity: 'na', line: 34, kind: 'detail' },
  { item: 'surplus-reserve', label: '盈余公积', side: 'equity', liquidity: 'na', line: 35, kind: 'detail' },
  { item: 'retained-earnings', label: '未分配利润', side: 'equity', liquidity: 'na', line: 36, kind: 'detail' },
  { item: 'total-equity', label: '所有者权益合计', side: 'equity', liquidity: 'na', line: 37, kind: 'subtotal' },
  { item: 'total-liabilities-and-equity', label: '负债和所有者权益总计', side: 'equity', liquidity: 'na', line: 38, kind: 'total' },
];

/** Multi-step income-statement line taxonomy (营业利润→利润总额→净利润). */
export interface IncomeStatementLineDef {
  item: string;
  label: string;
  side: StatementSide;
  line: number;
  kind: 'detail' | 'subtotal' | 'total';
}

export const INCOME_STATEMENT_LINES: readonly IncomeStatementLineDef[] = [
  { item: 'operating-revenue', label: '营业收入', side: 'income', line: 1, kind: 'detail' },
  { item: 'operating-cost', label: '营业成本', side: 'expense', line: 2, kind: 'detail' },
  { item: 'taxes-and-surcharges', label: '税金及附加', side: 'expense', line: 3, kind: 'detail' },
  { item: 'selling-expenses', label: '销售费用', side: 'expense', line: 4, kind: 'detail' },
  { item: 'admin-expenses', label: '管理费用', side: 'expense', line: 5, kind: 'detail' },
  { item: 'rd-expenses', label: '研发费用', side: 'expense', line: 6, kind: 'detail' },
  { item: 'financial-expenses', label: '财务费用', side: 'expense', line: 7, kind: 'detail' },
  { item: 'other-income', label: '其他收益', side: 'income', line: 8, kind: 'detail' },
  { item: 'investment-income', label: '投资收益', side: 'income', line: 9, kind: 'detail' },
  { item: 'operating-profit', label: '营业利润', side: 'income', line: 10, kind: 'subtotal' },
  { item: 'non-operating-income', label: '营业外收入', side: 'income', line: 11, kind: 'detail' },
  { item: 'non-operating-expense', label: '营业外支出', side: 'expense', line: 12, kind: 'detail' },
  { item: 'total-profit', label: '利润总额', side: 'income', line: 13, kind: 'subtotal' },
  { item: 'income-tax-expense', label: '所得税费用', side: 'expense', line: 14, kind: 'detail' },
  { item: 'net-profit', label: '净利润', side: 'income', line: 15, kind: 'total' },
];

export type CashFlowCategory = 'operating' | 'investing' | 'financing';

/** Cash-flow statement taxonomy with mandatory three-category classification. */
export interface CashFlowLineDef {
  item: string;
  label: string;
  category: CashFlowCategory;
  direction: 'inflow' | 'outflow';
  line: number;
}

export const CASH_FLOW_CATEGORY_LABEL: Record<CashFlowCategory, string> = {
  operating: '经营活动产生的现金流量',
  investing: '投资活动产生的现金流量',
  financing: '筹资活动产生的现金流量',
};
