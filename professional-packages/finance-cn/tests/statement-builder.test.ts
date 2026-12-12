import { describe, expect, it } from 'vitest';
import { buildBalanceSheetStatement, buildCashFlowStatement, buildIncomeStatementStatement } from '../src/statementBuilder';
import { buildStatementComparison, comparisonRateText } from '../src/comparison';
import type { FinancePriorPeriodActivity } from '../src/accounting-types';
import { subtractCny } from '../src/money';
import type { FinanceAccount, FinanceClosePolicy, FinanceTrialBalanceRow } from '../src/accounting-types';

const accounts: FinanceAccount[] = [
  { code: '1001', name: '货币资金', category: 'asset', normalDirection: 'debit', auxiliary: 'cash', source: { sourceId: 'S', sheet: 'S1', cell: 'A1', address: 'S1!A1' } },
  { code: '1122', name: '应收账款', category: 'asset', normalDirection: 'debit', auxiliary: 'receivable', source: { sourceId: 'S', sheet: 'S1', cell: 'A2', address: 'S1!A2' } },
  { code: '1405', name: '存货', category: 'asset', normalDirection: 'debit', auxiliary: 'none', source: { sourceId: 'S', sheet: 'S1', cell: 'A3', address: 'S1!A3' } },
  { code: '1601', name: '固定资产', category: 'asset', normalDirection: 'debit', auxiliary: 'none', source: { sourceId: 'S', sheet: 'S1', cell: 'A4', address: 'S1!A4' } },
  { code: '2202', name: '应付账款', category: 'liability', normalDirection: 'credit', auxiliary: 'payable', source: { sourceId: 'S', sheet: 'S1', cell: 'A5', address: 'S1!A5' } },
  { code: '2001', name: '短期借款', category: 'liability', normalDirection: 'credit', auxiliary: 'none', source: { sourceId: 'S', sheet: 'S1', cell: 'A6', address: 'S1!A6' } },
  { code: '4001', name: '实收资本', category: 'equity', normalDirection: 'credit', auxiliary: 'none', source: { sourceId: 'S', sheet: 'S1', cell: 'A7', address: 'S1!A7' } },
  { code: '6001', name: '营业收入', category: 'income', normalDirection: 'credit', auxiliary: 'none', source: { sourceId: 'S', sheet: 'S1', cell: 'A8', address: 'S1!A8' } },
  { code: '6401', name: '营业成本', category: 'expense', normalDirection: 'debit', auxiliary: 'none', source: { sourceId: 'S', sheet: 'S1', cell: 'A9', address: 'S1!A9' } },
  { code: '6801', name: '所得税费用', category: 'expense', normalDirection: 'debit', auxiliary: 'none', source: { sourceId: 'S', sheet: 'S1', cell: 'A10', address: 'S1!A10' } },
];

function trial(accountCode: string, opening: string, period: string, closing: string, nature: 'debit' | 'credit'): FinanceTrialBalanceRow {
  const amount = (value: string, side: 'debit' | 'credit'): { debit: string; credit: string } => ({
    debit: side === 'debit' ? value : '0.00', credit: side === 'credit' ? value : '0.00',
  });
  return {
    accountCode,
    openingDebit: amount(opening, nature).debit, openingCredit: amount(opening, nature).credit,
    periodDebit: amount(period, nature).debit, periodCredit: amount(period, nature).credit,
    closingDebit: amount(closing, nature).debit, closingCredit: amount(closing, nature).credit,
    conserved: true, sourceRefs: [{ sourceId: 'S', sheet: 'S1', cell: 'A1', address: `${accountCode}!A1` }],
  };
}

const trialBalance: FinanceTrialBalanceRow[] = [
  trial('1001', '800.00', '0.00', '1000.00', 'debit'),
  trial('1122', '400.00', '0.00', '500.00', 'debit'),
  trial('1405', '200.00', '0.00', '300.00', 'debit'),
  trial('1601', '200.00', '0.00', '200.00', 'debit'),
  trial('2202', '300.00', '0.00', '400.00', 'credit'),
  trial('2001', '300.00', '0.00', '600.00', 'credit'),
  trial('4001', '1000.00', '0.00', '1000.00', 'credit'),
  trial('6001', '0.00', '2000.00', '0.00', 'credit'),
  trial('6401', '0.00', '1200.00', '0.00', 'debit'),
  trial('6801', '0.00', '200.00', '0.00', 'debit'),
];

const closePolicy: FinanceClosePolicy = {
  id: 'test-policy', taxonomy: 'prc-general-v1',
  agingBuckets: [], cashAccountCodes: ['1001'], currentEarningsItem: 'retained-earnings',
  cashFlowItems: [],
  statementMappings: [
    { accountCode: '1001', statement: 'balance-sheet', item: 'monetary-funds', group: 'asset' },
    { accountCode: '1122', statement: 'balance-sheet', item: 'accounts-receivable', group: 'asset' },
    { accountCode: '1405', statement: 'balance-sheet', item: 'inventory', group: 'asset' },
    { accountCode: '1601', statement: 'balance-sheet', item: 'fixed-assets', group: 'asset' },
    { accountCode: '2202', statement: 'balance-sheet', item: 'accounts-payable', group: 'liability' },
    { accountCode: '2001', statement: 'balance-sheet', item: 'short-term-borrowings', group: 'liability' },
    { accountCode: '4001', statement: 'balance-sheet', item: 'paid-in-capital', group: 'equity' },
    { accountCode: '6001', statement: 'income-statement', item: 'operating-revenue', group: 'income' },
    { accountCode: '6401', statement: 'income-statement', item: 'operating-cost', group: 'expense' },
    { accountCode: '6801', statement: 'income-statement', item: 'income-tax-expense', group: 'expense' },
  ],
};

const CURRENT_PERIOD = { id: '2026-01', start: '2026-01-01', end: '2026-01-31' };
const PRIOR_PERIOD = { id: '2025-01', start: '2025-01-01', end: '2025-01-31' };
const priorIncomeAmounts: Record<string, string> = {
  'operating-revenue': '1000.00', 'operating-cost': '500.00', 'taxes-and-surcharges': '0.00',
  'selling-expenses': '0.00', 'admin-expenses': '0.00', 'rd-expenses': '0.00', 'financial-expenses': '0.00',
  'other-income': '0.00', 'investment-income': '0.00', 'non-operating-income': '0.00',
  'non-operating-expense': '0.00', 'income-tax-expense': '100.00',
};
const priorActivity: FinancePriorPeriodActivity = {
  period: PRIOR_PERIOD,
  source: { sourceId: 'PRIOR', sheet: '比较期损益', cell: 'B2', address: '比较期损益!B2' },
  incomeItems: Object.entries(priorIncomeAmounts).map(([item, amount], index) => ({
    item, amount, source: { sourceId: 'PRIOR', sheet: '比较期损益', cell: `B${index + 2}`, address: `比较期损益!B${index + 2}`, field: 'item' },
  })),
  cashFlowItems: [],
};

describe('三表组装器（taxonomy 启用）', () => {
  it('资产负债表含比较列、流动/非流动小计且资产=负债+权益', () => {
    const bs = buildBalanceSheetStatement({ accounts, trialBalance, closePolicy, netProfit: '0.00' });
    expect(bs.conserved).toBe(true);
    // 流动资产 = 1000+500+300 = 1800；非流动 = 200；总计 2000。
    expect(bs.totalCurrentAssets.closing).toBe('1800.00');
    expect(bs.totalNonCurrentAssets.closing).toBe('200.00');
    expect(bs.totalAssets.closing).toBe('2000.00');
    // 比较列（期初）：流动资产 = 800+400+200 = 1400。
    expect(bs.totalCurrentAssets.opening).toBe('1400.00');
    expect(bs.totalAssets.opening).toBe('1600.00');
    // 负债+权益 = 400+600+1000 = 2000，守恒。
    expect(bs.totalLiabilitiesAndEquity.closing).toBe('2000.00');
    expect(bs.difference).toBe('0.00');
    expect(bs.openingDifference).toBe('0.00');
    // 小计/总计也必须写入实际明细行，不能只存在独立标量中。
    expect(bs.lines.find((line) => line.item === 'total-current-assets')).toMatchObject({ closing: '1800.00', opening: '1400.00' });
    expect(bs.lines.find((line) => line.item === 'total-assets')).toMatchObject({ closing: '2000.00', opening: '1600.00' });
    expect(bs.lines.find((line) => line.item === 'total-liabilities-and-equity')).toMatchObject({ closing: '2000.00', opening: '1600.00' });
    // 货币资金行含比较列与来源。
    const cash = bs.lines.find((line) => line.item === 'monetary-funds')!;
    expect(cash.closing).toBe('1000.00');
    expect(cash.opening).toBe('800.00');
    expect(cash.liquidity).toBe('current');
  });

  it('多步式利润表：营业利润→利润总额→净利润', () => {
    const is = buildIncomeStatementStatement({ accounts, trialBalance, closePolicy });
    // 营业利润 = 2000 − 1200 = 800；无营业外收支，利润总额 800；净利润 = 800 − 200 = 600。
    expect(is.operatingProfit).toBe('800.00');
    expect(is.totalProfit).toBe('800.00');
    expect(is.netProfit).toBe('600.00');
    expect(is.lines.find((line) => line.item === 'operating-profit')).toMatchObject({ closing: '800.00' });
    expect(is.lines.find((line) => line.item === 'total-profit')).toMatchObject({ closing: '800.00' });
    expect(is.lines.find((line) => line.item === 'net-profit')).toMatchObject({ closing: '600.00' });
    expect(is.conserved).toBe(true);
  });

  it('比较期利润表按独立上期发生额重算，而不是把期初余额当同比', () => {
    const is = buildIncomeStatementStatement({ accounts, trialBalance, closePolicy, period: CURRENT_PERIOD, priorPeriodActivity: priorActivity });
    expect(is.operatingProfit).toBe('800.00');
    expect(is.netProfit).toBe('600.00');
    expect(is.comparison).toMatchObject({ kind: 'year-over-year', status: 'available', period: PRIOR_PERIOD });
    expect(is.lines.find((line) => line.item === 'operating-revenue')?.comparison).toMatchObject({ prior: '1000.00', delta: '1000.00', rate: '1.000000' });
    expect(is.lines.find((line) => line.item === 'operating-profit')?.comparison).toMatchObject({ prior: '500.00', delta: '300.00', rate: '0.600000' });
    expect(is.lines.find((line) => line.item === 'net-profit')?.comparison).toMatchObject({ prior: '400.00', delta: '200.00', rate: '0.500000' });
  });

  it('资产负债表继续使用期初余额，比较变动额与变动率不污染原 opening', () => {
    const bs = buildBalanceSheetStatement({ accounts, trialBalance, closePolicy, period: CURRENT_PERIOD, priorPeriodActivity: priorActivity, netProfit: '600.00' });
    const cash = bs.lines.find((line) => line.item === 'monetary-funds')!;
    expect(cash.opening).toBe('800.00');
    expect(cash.comparison).toMatchObject({ prior: '800.00', delta: '200.00', rate: '0.250000' });
    expect(bs.totalAssets.comparison).toMatchObject({ prior: '1600.00', delta: '400.00', rate: '0.250000' });
    expect(bs.comparison.kind).toBe('year-over-year');
  });

  it('现金流分类与净增加额从比较期明细重算，间接法不虚构建比期调整', () => {
    const policy: FinanceClosePolicy = {
      ...closePolicy,
      cashFlowItems: [
        { code: 'CF-IN', label: '销售收款', direction: 'inflow', category: 'operating' },
        { code: 'CF-OUT', label: '费用付款', direction: 'outflow', category: 'operating' },
      ],
    };
    const flow = (code: string, direction: 'inflow' | 'outflow', inflow: string, outflow: string) => ({
      code, label: code, direction, inflow, outflow, net: subtractCny(inflow, outflow),
      sourceRefs: [{ sourceId: 'CURRENT-CF', sheet: '现金流', cell: 'A1', address: `现金流!${code}` }],
    });
    const prior = {
      ...priorActivity,
      cashFlowItems: [
        { code: 'CF-IN', amount: '800.00', source: { sourceId: 'PRIOR-CF', sheet: '比较期现金流', cell: 'B2', address: '比较期现金流!B2' } },
        { code: 'CF-OUT', amount: '200.00', source: { sourceId: 'PRIOR-CF', sheet: '比较期现金流', cell: 'B3', address: '比较期现金流!B3' } },
      ],
    };
    const cf = buildCashFlowStatement({
      cashFlows: [flow('CF-IN', 'inflow', '1000.00', '0.00'), flow('CF-OUT', 'outflow', '0.00', '400.00')],
      closePolicy: policy, netProfit: '600.00', period: CURRENT_PERIOD, priorPeriodActivity: prior,
      indirectAdjustments: [{ label: '折旧', amount: '10.00', sourceRefs: [] }],
    });
    expect(cf.categoryTotals[0]).toMatchObject({
      inflow: '1000.00', outflow: '400.00', net: '600.00',
      prior: { inflow: '800.00', outflow: '200.00', net: '600.00' },
      comparison: { delta: '0.00', rate: '0.000000' },
    });
    expect(cf.netIncreaseComparison).toMatchObject({ prior: '600.00', delta: '0.00', rate: '0.000000' });
    expect(cf.indirect?.operatingCashFlow).toBe('610.00');
    expect(cf.comparison.kind).toBe('year-over-year');
  });

  it('零基期、负基期和跨零只保留变动额与原因，不伪造增长率', () => {
    const cases = [
      { current: '120.00', prior: '100.00', delta: '20.00', rate: '0.200000', display: '20.000000%' },
      { current: '80.00', prior: '100.00', delta: '-20.00', rate: '-0.200000', display: '-20.000000%' },
      { current: '100.00', prior: '0.00', delta: '100.00', reason: 'zero-base' },
      { current: '0.00', prior: '0.00', delta: '0.00', reason: 'zero-base' },
      { current: '-80.00', prior: '-100.00', delta: '20.00', reason: 'negative-base' },
      { current: '-10.00', prior: '100.00', delta: '-110.00', reason: 'sign-change' },
    ];
    for (const testCase of cases) {
      const comparison = buildStatementComparison(testCase.current, testCase.prior, []);
      expect(comparison.delta).toBe(testCase.delta);
      expect(comparison.rate).toBe(testCase.rate ?? null);
      expect(comparison.reason).toBe(testCase.reason);
      expect(comparisonRateText(comparison)).toBe(testCase.rate ? testCase.display : `—(${testCase.reason})`);
    }
  });

  it('期初资产与负债权益不平衡时不得标记守恒', () => {
    const unbalanced = trialBalance.map((row) => row.accountCode === '2001'
      ? { ...row, openingCredit: '500.00' }
      : row);
    const bs = buildBalanceSheetStatement({ accounts, trialBalance: unbalanced, closePolicy, netProfit: '0.00' });
    expect(bs.difference).toBe('0.00');
    expect(bs.openingDifference).toBe('-200.00');
    expect(bs.conserved).toBe(false);
  });

  it('不在 taxonomy 内的映射进入 unmappedItems，不臆造科目', () => {
    const withCustom: FinanceClosePolicy = {
      ...closePolicy,
      statementMappings: [
        ...closePolicy.statementMappings,
        { accountCode: '1001', statement: 'balance-sheet', item: 'custom-nonstandard-item', group: 'asset' },
      ],
    };
    const bs = buildBalanceSheetStatement({ accounts, trialBalance, closePolicy: withCustom, netProfit: '0.00' });
    expect(bs.unmappedItems).toContain('custom-nonstandard-item');
  });
});
