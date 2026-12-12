import { describe, expect, it } from 'vitest';
import { canonicalPriorPeriodActivity } from '../src/prior-period';
import { normalizePriorPeriodCashFlow, normalizePriorPeriodIncome } from '../src/normalize';
import { INCOME_STATEMENT_LINES } from '../src/statementModel';
import type { FinanceClosePolicy, FinancePriorPeriodActivity } from '../src/accounting-types';
import type { TablePreview } from '../src/table';

const currentPeriod = { id: '2026-01', start: '2026-01-01', end: '2026-01-31' };
const priorPeriod = { id: '2025-01', start: '2025-01-01', end: '2025-01-31' };
const policy: FinanceClosePolicy = {
  id: 'policy', taxonomy: 'prc-general-v1', agingBuckets: [], cashAccountCodes: [], statementMappings: [],
  currentEarningsItem: 'retained-earnings',
  cashFlowItems: [{ code: 'CF-IN', label: '销售收款', direction: 'inflow', category: 'operating' }],
};
const source = (sourceId: string, address: string) => ({ sourceId, sheet: '比较期', cell: address.split('!').at(-1)!, address });
const sources = [
  { id: 'PRIOR-I', kind: 'prior-period-income' }, { id: 'PRIOR-CF', kind: 'prior-period-cash-flow' },
] as any;

function activity(): FinancePriorPeriodActivity {
  return {
    period: priorPeriod,
    source: source('PRIOR-I', '比较期!B1'),
    incomeItems: INCOME_STATEMENT_LINES.filter((line) => line.kind === 'detail').map((line, index) => ({
      item: line.item, amount: index === 0 ? '-80.00' : '0.00', source: source('PRIOR-I', `比较期!B${index + 2}`),
    })),
    cashFlowItems: [{ code: 'CF-IN', amount: '0.00', source: source('PRIOR-CF', '比较期现金流!B2') }],
  };
}

describe('比较期权威来源与规范化', () => {
  it('规范化了上期发生额、来源与期间，显式零不被当成缺失', () => {
    const result = canonicalPriorPeriodActivity(activity(), currentPeriod, policy, sources);
    expect(result?.period).toEqual(priorPeriod);
    expect(result?.incomeItems[0]).toMatchObject({ item: 'operating-revenue', amount: '-80.00' });
    expect(result?.cashFlowItems[0]).toMatchObject({ code: 'CF-IN', amount: '0.00' });
    expect(result?.source.sourceId).toBe('PRIOR-I');
  });

  it('拒绝来源不成对、期间重叠、未知/重复/缺失/小计项目及错误来源', () => {
    const cases: Array<(value: FinancePriorPeriodActivity) => void> = [
      (value) => { value.period = { ...priorPeriod, end: '2026-01-15' }; },
      (value) => { value.incomeItems[0]!.item = 'unknown-item'; },
      (value) => { value.incomeItems = [...value.incomeItems, clone(value.incomeItems[0])]; },
      (value) => { value.incomeItems = value.incomeItems.slice(0, -1); },
      (value) => { value.incomeItems[0]!.item = 'operating-profit'; },
      (value) => { value.incomeItems[0]!.source = source('OTHER', '比较期!B2'); },
      (value) => { value.source = source('PRIOR-CF', '比较期现金流!B1'); },
    ];
    for (const change of cases) {
      const value = clone(activity());
      change(value);
      expect(() => canonicalPriorPeriodActivity(value, currentPeriod, policy, sources)).toThrow();
    }
    expect(() => canonicalPriorPeriodActivity(activity(), currentPeriod, policy, [sources[0]])).toThrow(/成对/);
    expect(() => canonicalPriorPeriodActivity(activity(), currentPeriod, undefined, sources)).toThrow(/closePolicy/);
  });

  it('从真实表格单元格保留负发生额与字段来源，数值化金额失败关闭', () => {
    const table: TablePreview = {
      sheet: '比较期', range: 'A1:B2', columns: ['A', 'B'],
      rows: [[{ address: 'A2', value: 'operating-revenue' }, { address: 'B2', value: '-80.00' }]],
      totalRows: 2, truncated: false, warnings: [],
    };
    const income = normalizePriorPeriodIncome(table, { columns: { item: 'A', amount: 'B' } }, 'PRIOR-I');
    expect(income.records[0]).toMatchObject({ item: 'operating-revenue', amount: '-80.00' });
    expect(income.records[0].fieldSources?.amount?.address).toBe('比较期!B2');
    const cash = normalizePriorPeriodCashFlow(table, { columns: { code: 'A', amount: 'B' } }, 'PRIOR-CF');
    expect(cash.records[0]).toMatchObject({ code: 'operating-revenue', amount: '-80.00' });
    expect(cash.records[0].source.address).toBe('比较期!B2');

    const numeric = structuredClone(table);
    numeric.rows[0]![1]!.value = -80;
    const rejected = normalizePriorPeriodIncome(numeric, { columns: { item: 'A', amount: 'B' } }, 'PRIOR-I');
    expect(rejected.records).toEqual([]);
    expect(rejected.exceptions.map((entry) => entry.message).join('\n')).toMatch(/text|文本/);
  });
});

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
