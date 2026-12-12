import { describe, expect, it } from 'vitest';
import { calculateAccountingClose } from '../src/accounting-close';
import type { FinanceAccount, FinanceClosePolicy, FinanceOpeningBalance, FinanceVoucherLine } from '../src/accounting-types';
import type { FinanceSourceRef } from '../src/types';

const ref = (cell: string): FinanceSourceRef => ({ sourceId: 'S', sheet: 'S1', cell, address: `S1!${cell}` });

const accounts: FinanceAccount[] = [
  { code: '1001', name: '货币资金', category: 'asset', normalDirection: 'debit', auxiliary: 'cash', source: ref('A1') },
  { code: '4001', name: '实收资本', category: 'equity', normalDirection: 'credit', auxiliary: 'none', source: ref('A2') },
  { code: '6001', name: '营业收入', category: 'income', normalDirection: 'credit', auxiliary: 'none', source: ref('A3') },
  { code: '6401', name: '营业成本', category: 'expense', normalDirection: 'debit', auxiliary: 'none', source: ref('A4') },
];

const openingBalances: FinanceOpeningBalance[] = [
  { accountCode: '1001', debit: '1000.00', credit: '0.00', source: ref('B1') },
  { accountCode: '4001', debit: '0.00', credit: '1000.00', source: ref('B2') },
  { accountCode: '6001', debit: '0.00', credit: '0.00', source: ref('B3') },
  { accountCode: '6401', debit: '0.00', credit: '0.00', source: ref('B4') },
];

function voucher(voucherId: string, lines: Array<[accountCode: string, debit: string, credit: string, cashFlowItem?: string]>): FinanceVoucherLine[] {
  return lines.map(([accountCode, debit, credit, cashFlowItem], index) => ({
    voucherId, lineId: `${voucherId}-L${index + 1}`, date: '2026-01-15', accountCode, debit, credit,
    postedEvidence: ref(`E${index + 1}`), source: ref(`F${index + 1}`),
    ...(cashFlowItem ? { cashFlowItem } : {}),
  }));
}

const voucherLines: FinanceVoucherLine[] = [
  ...voucher('V1', [['6401', '500.00', '0.00'], ['1001', '0.00', '500.00', 'pay-suppliers']]),
  ...voucher('V2', [['1001', '800.00', '0.00', 'receive-sales'], ['6001', '0.00', '800.00']]),
];

const closePolicy: FinanceClosePolicy = {
  id: 'test-policy', taxonomy: 'prc-general-v1',
  agingBuckets: [{ minDays: 0, maxDays: null }], cashAccountCodes: ['1001'], currentEarningsItem: 'retained-earnings',
  cashFlowItems: [
    { code: 'receive-sales', label: '销售商品收到现金', direction: 'inflow', category: 'operating' },
    { code: 'pay-suppliers', label: '购买商品支付现金', direction: 'outflow', category: 'operating' },
  ],
  statementMappings: [
    { accountCode: '1001', statement: 'balance-sheet', item: 'monetary-funds', group: 'asset' },
    { accountCode: '4001', statement: 'balance-sheet', item: 'paid-in-capital', group: 'equity' },
    { accountCode: '6001', statement: 'income-statement', item: 'operating-revenue', group: 'income' },
    { accountCode: '6401', statement: 'income-statement', item: 'operating-cost', group: 'expense' },
  ],
};

describe('三表一附注（taxonomy 启用的完整结账）', () => {
  it('产出资产负债表、多步式利润表、三分类现金流量表与附注', () => {
    const close = calculateAccountingClose({
      period: { id: 'P1', start: '2026-01-01', end: '2026-01-31' },
      accounts, openingBalances, voucherLines, closePolicy,
    });
    expect(close.conserved).toBe(true);

    // 资产负债表：货币资金期末 1300，资产=负债+权益（实收资本1000+利润300）。
    const bs = close.balanceSheetStatement!;
    expect(bs.totalAssets.closing).toBe('1300.00');
    expect(bs.totalCurrentAssets.closing).toBe('1300.00');
    expect(bs.totalAssets.opening).toBe('1000.00');
    expect(bs.totalLiabilitiesAndEquity.closing).toBe('1300.00');
    expect(bs.conserved).toBe(true);

    // 利润表：营业利润=净利润=300（无所得税）。
    const is = close.incomeStatementStatement!;
    expect(is.operatingProfit).toBe('300.00');
    expect(is.netProfit).toBe('300.00');

    // 现金流量表：经营流入 800、流出 500、净额 300 = 现金净增加额。
    const cf = close.cashFlowStatement!;
    const operating = cf.categoryTotals.find((total) => total.category === 'operating')!;
    expect(operating.inflow).toBe('800.00');
    expect(operating.outflow).toBe('500.00');
    expect(operating.net).toBe('300.00');
    expect(cf.netIncrease).toBe('300.00');

    // 附注：会计政策始终存在；无固定资产卡片时固定资产附注显式 notProvided。
    const notes = close.notes!;
    expect(notes.disclosures.find((note) => note.noteId === 'note-1')?.narrative).toContain('synthetic');
    expect(notes.disclosures.find((note) => note.noteId === 'note-4')?.notProvided).toBe(true);
    // 所得税费用未映射时该附注 notProvided，不编造。
    expect(notes.disclosures.find((note) => note.noteId === 'note-5')?.notProvided).toBe(true);
  });

  it('间接法补充资料须显式调整项，且与直接法对账', () => {
    const withIndirect: FinanceClosePolicy = {
      ...closePolicy,
      indirectAdjustments: [],  // 无调整项：净利润 300 = 经营现金流 300，一致。
    };
    const close = calculateAccountingClose({
      period: { id: 'P1', start: '2026-01-01', end: '2026-01-31' },
      accounts, openingBalances, voucherLines, closePolicy: withIndirect,
    });
    const indirect = close.cashFlowStatement!.indirect!;
    expect(indirect.operatingCashFlow).toBe('300.00');
    expect(indirect.conserved).toBe(true);
    expect(indirect.difference).toBe('0.00');
  });

  it('非零间接法调整必须勾稽且来源属于授权材料', () => {
    const adjustments = [
      { label: '折旧加回', amount: '50.00', sourceRefs: [ref('G1')] },
      { label: '经营性应收增加', amount: '-50.00', sourceRefs: [ref('G2')] },
    ];
    const close = calculateAccountingClose({
      period: { id: 'P1', start: '2026-01-01', end: '2026-01-31' },
      accounts, openingBalances, voucherLines,
      closePolicy: { ...closePolicy, indirectAdjustments: adjustments },
    });
    expect(close.cashFlowStatement?.indirect).toMatchObject({
      netProfit: '300.00', operatingCashFlow: '300.00', difference: '0.00', conserved: true,
    });
    expect(close.cashFlowStatement?.indirect?.adjustments.map((item) => item.amount)).toEqual(['50.00', '-50.00']);
    expect(close.exceptions).toEqual([]);

    const missingSource = calculateAccountingClose({
      period: { id: 'P1', start: '2026-01-01', end: '2026-01-31' },
      accounts, openingBalances, voucherLines,
      closePolicy: { ...closePolicy, indirectAdjustments: [{ label: '无来源调整', amount: '10.00', sourceRefs: [] }] },
    });
    expect(missingSource.exceptions.some((exception) => exception.code === 'cash-flow-conservation-violation'
      && exception.message.includes('缺少来源单元格'))).toBe(true);

    const forgedSource = calculateAccountingClose({
      period: { id: 'P1', start: '2026-01-01', end: '2026-01-31' },
      accounts, openingBalances, voucherLines,
      closePolicy: {
        ...closePolicy,
        indirectAdjustments: [{ label: '伪造来源调整', amount: '10.00', sourceRefs: [{ ...ref('G3'), sourceId: 'UNKNOWN' }] }],
      },
    });
    expect(forgedSource.exceptions.some((exception) => exception.code === 'cash-flow-conservation-violation'
      && exception.message.includes('不属于已授权材料'))).toBe(true);
  });
});
