import { describe, expect, it } from 'vitest';
import { calculateAccountingClose } from '../src/accounting-close';
import { checkCnyConservation, sumCny } from '../src/money';
import type {
  AccountingCloseInput,
  FinanceCloseAdjustmentInput,
  FinanceOpeningBalance,
  FinanceVoucherLine,
} from '../src/accounting-types';
import type { FinanceExceptionCode, FinancePeriod, FinanceSourceRef } from '../src/types';

const period: FinancePeriod = { id: '2026-01', start: '2026-01-01', end: '2026-01-31' };

function source(id: string, sheet = '凭证'): FinanceSourceRef {
  let hash = 0;
  for (const character of id) hash = (hash * 31 + (character.codePointAt(0) ?? 0)) % 1_000;
  const cell = `A${hash + 1}`;
  return { sourceId: 'close-source', sheet, cell, address: `${sheet}!${cell}` };
}

function line(
  voucherId: string,
  lineId: string,
  date: string,
  accountCode: string,
  debit: string,
  credit: string,
  options: Partial<FinanceVoucherLine> = {},
): FinanceVoucherLine {
  return {
    voucherId,
    lineId,
    date,
    accountCode,
    debit,
    credit,
    source: source(`${voucherId}-${lineId}-source`),
    postedEvidence: source(`${voucherId}-${lineId}-posted`, '过账证据'),
    ...options,
  };
}

function opening(
  accountCode: string,
  debit: string,
  credit: string,
  options: Partial<FinanceOpeningBalance> = {},
): FinanceOpeningBalance {
  return { accountCode, debit, credit, source: source(accountCode, '期初'), ...options };
}

function baseInput(): AccountingCloseInput {
  return {
    period,
    accounts: [
      { code: '1001', name: '库存现金', category: 'asset', normalDirection: 'debit', auxiliary: 'cash', source: source('1001', '科目') },
      { code: '1122', name: '应收账款', category: 'asset', normalDirection: 'debit', auxiliary: 'receivable', source: source('1122', '科目') },
      { code: '2202', name: '应付账款', category: 'liability', normalDirection: 'credit', auxiliary: 'payable', source: source('2202', '科目') },
      { code: '4001', name: '实收资本', category: 'equity', normalDirection: 'credit', auxiliary: 'none', source: source('4001', '科目') },
      { code: '6001', name: '主营业务收入', category: 'income', normalDirection: 'credit', auxiliary: 'none', source: source('6001', '科目') },
      { code: '6601', name: '期间费用', category: 'expense', normalDirection: 'debit', auxiliary: 'none', source: source('6601', '科目') },
    ],
    openingBalances: [
      opening('1001', '1000.00', '0'),
      opening('1122', '200', '0.00', { counterparty: '客户甲', documentId: 'INV-OPEN', dueOn: '2026-01-20' }),
      opening('2202', '0.00', '300.00', { counterparty: '供应商乙', documentId: 'AP-OPEN', dueOn: '2026-01-15' }),
      opening('4001', '0', '900'),
      opening('6001', '0.00', '0'),
      opening('6601', '0', '0.00'),
    ],
    voucherLines: [
      line('V1', '1', '2026-01-05', '1122', '300', '0', { counterparty: '客户甲', documentId: 'INV-002', dueOn: '2026-02-15' }),
      line('V1', '2', '2026-01-05', '6001', '0.00', '300.00'),
      line('V2', '1', '2026-01-10', '1001', '120', '0', { cashFlowItem: 'CF-RECEIPT' }),
      line('V2', '2', '2026-01-10', '1122', '0', '120.00', { counterparty: '客户甲', documentId: 'INV-002', dueOn: '2026-02-15' }),
      line('V3', '1', '2026-01-12', '6601', '80.00', '0'),
      line('V3', '2', '2026-01-12', '1001', '0', '80', { cashFlowItem: 'CF-EXPENSE' }),
      line('V4', '1', '2026-01-18', '6601', '50', '0.00'),
      line('V4', '2', '2026-01-18', '2202', '0.00', '50', { counterparty: '供应商乙', documentId: 'AP-002', dueOn: '2026-02-20' }),
      line('V5', '1', '2026-01-25', '2202', '30.00', '0', { counterparty: '供应商乙', documentId: 'AP-002', dueOn: '2026-02-20' }),
      line('V5', '2', '2026-01-25', '1001', '0.00', '30', { cashFlowItem: 'CF-SUPPLIER' }),
    ],
    closePolicy: {
      id: 'standard-close',
      agingBuckets: [
        { minDays: -365, maxDays: 0 },
        { minDays: 1, maxDays: 30 },
        { minDays: 31, maxDays: 60 },
        { minDays: 61, maxDays: null },
      ],
      cashAccountCodes: ['1001'],
      statementMappings: [
        { accountCode: '1001', statement: 'balance-sheet', item: '货币资金', group: 'asset' },
        { accountCode: '1122', statement: 'balance-sheet', item: '应收账款', group: 'asset' },
        { accountCode: '2202', statement: 'balance-sheet', item: '应付账款', group: 'liability' },
        { accountCode: '4001', statement: 'balance-sheet', item: '实收资本', group: 'equity' },
        { accountCode: '6001', statement: 'income-statement', item: '营业收入', group: 'income' },
        { accountCode: '6601', statement: 'income-statement', item: '营业费用', group: 'expense' },
      ],
      cashFlowItems: [
        { code: 'CF-RECEIPT', label: '销售收款', direction: 'inflow' },
        { code: 'CF-EXPENSE', label: '费用付款', direction: 'outflow' },
        { code: 'CF-SUPPLIER', label: '供应商付款', direction: 'outflow' },
        { code: 'CF-REFUND', label: '付款退回', direction: 'inflow' },
      ],
      currentEarningsItem: '未分配利润',
    },
  };
}

function reversal(id = 'R1'): FinanceCloseAdjustmentInput {
  const input = baseInput();
  const originals = input.voucherLines.filter((item) => item.voucherId === 'V5');
  return {
    id,
    originalVoucherId: 'V5',
    kind: 'reversal',
    reason: '供应商付款退回',
    reviewer: '复核人甲',
    reviewedAt: '2026-01-31T10:00:00Z',
    lines: originals.map((original) => ({
      ...structuredClone(original),
      voucherId: id,
      date: '2026-01-31',
      debit: original.credit,
      credit: original.debit,
      ...(original.accountCode === '1001' ? { cashFlowItem: 'CF-REFUND' } : {}),
      source: source(`${id}-${original.lineId}-source`),
      postedEvidence: source(`${id}-${original.lineId}-posted`, '过账证据'),
    })),
  };
}

function codes(input: AccountingCloseInput): FinanceExceptionCode[] {
  return calculateAccountingClose(input).exceptions.map((exception) => exception.code);
}

describe('finance-cn independent accounting close', () => {
  it('independently reconciles trial balance, auxiliary aging, cash and workpapers', () => {
    const result = calculateAccountingClose(baseInput());
    expect(result.exceptions).toEqual([]);
    expect(result.conserved).toBe(true);
    expect(result.externalPosting).toBe(false);
    expect(result.ledgerWriteback).toBe(false);
    expect(result.voucherBalances).toHaveLength(5);
    expect(result.voucherBalances.every((voucher) => voucher.balanced)).toBe(true);

    const cash = result.trialBalance.find((row) => row.accountCode === '1001')!;
    const receivable = result.trialBalance.find((row) => row.accountCode === '1122')!;
    const payable = result.trialBalance.find((row) => row.accountCode === '2202')!;
    const revenue = result.trialBalance.find((row) => row.accountCode === '6001')!;
    const expense = result.trialBalance.find((row) => row.accountCode === '6601')!;
    expect(cash).toMatchObject({ openingDebit: '1000.00', periodDebit: '120.00', periodCredit: '110.00', closingDebit: '1010.00', closingCredit: '0.00' });
    expect(receivable).toMatchObject({ openingDebit: '200.00', periodDebit: '300.00', periodCredit: '120.00', closingDebit: '380.00' });
    expect(payable).toMatchObject({ openingCredit: '300.00', periodDebit: '30.00', periodCredit: '50.00', closingCredit: '320.00' });
    expect(revenue).toMatchObject({ periodCredit: '300.00', closingCredit: '300.00' });
    expect(expense).toMatchObject({ periodDebit: '130.00', closingDebit: '130.00' });
    expect(result.trialBalanceConservation).toEqual({
      openingDebit: '1200.00', openingCredit: '1200.00',
      periodDebit: '580.00', periodCredit: '580.00',
      closingDebit: '1520.00', closingCredit: '1520.00', conserved: true,
    });
    for (const row of result.trialBalance) {
      expect(checkCnyConservation(
        [row.openingDebit, row.periodDebit, row.closingCredit],
        [row.openingCredit, row.periodCredit, row.closingDebit],
      ).conserved).toBe(true);
    }

    expect(result.receivables.map((item) => ({ documentId: item.documentId, closingDebit: item.closingDebit, ageDays: item.ageDays }))).toEqual([
      { documentId: 'INV-002', closingDebit: '180.00', ageDays: -15 },
      { documentId: 'INV-OPEN', closingDebit: '200.00', ageDays: 11 },
    ]);
    expect(result.payables.map((item) => ({ documentId: item.documentId, closingCredit: item.closingCredit, ageDays: item.ageDays }))).toEqual([
      { documentId: 'AP-002', closingCredit: '20.00', ageDays: -20 },
      { documentId: 'AP-OPEN', closingCredit: '300.00', ageDays: 16 },
    ]);
    for (const auxiliary of ['receivable', 'payable'] as const) {
      const balances = auxiliary === 'receivable' ? result.receivables : result.payables;
      const buckets = result.agingBuckets.filter((bucket) => bucket.auxiliary === auxiliary);
      expect(sumCny(buckets.map((bucket) => bucket.debit))).toBe(sumCny(balances.map((item) => item.closingDebit)));
      expect(sumCny(buckets.map((bucket) => bucket.credit))).toBe(sumCny(balances.map((item) => item.closingCredit)));
    }

    expect(result.cashFlows).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'CF-RECEIPT', inflow: '120.00', outflow: '0.00', net: '120.00' }),
      expect.objectContaining({ code: 'CF-EXPENSE', inflow: '0.00', outflow: '80.00', net: '-80.00' }),
      expect.objectContaining({ code: 'CF-SUPPLIER', inflow: '0.00', outflow: '30.00', net: '-30.00' }),
    ]));
    expect(result.cashConservation).toEqual({
      openingNet: '1000.00', closingNet: '1010.00', ledgerNetChange: '10.00', cashFlowNet: '10.00', difference: '0.00', conserved: true,
    });
    expect(result.incomeStatementWorkpaper).toMatchObject({ kind: 'workpaper', income: '300.00', expense: '130.00', profit: '170.00' });
    expect(result.balanceSheetWorkpaper).toMatchObject({
      kind: 'workpaper', assets: '1390.00', liabilities: '320.00', mappedEquity: '900.00',
      currentEarnings: '170.00', equity: '1070.00', liabilitiesAndEquity: '1390.00', difference: '0.00', conserved: true,
    });
    const earnings = result.balanceSheetWorkpaper.items.filter((item) => item.item === '未分配利润');
    expect(earnings).toHaveLength(1);
    expect(earnings[0]).toMatchObject({ mappedAmount: '0.00', currentEarnings: '170.00', amount: '170.00' });
    expect(cash.sourceRefs[0]).toMatchObject({ sourceId: 'close-source' });
    expect(cash.sourceRefs[0].address).toBe(`${cash.sourceRefs[0].sheet}!${cash.sourceRefs[0].cell}`);
  });

  it('keeps missing or explicitly unverified evidence in a conserved draft without hiding other errors', () => {
    const input = baseInput();
    delete input.voucherLines[0].postedEvidence;
    input.voucherLines[1].postedEvidenceVerified = false;
    const result = calculateAccountingClose(input);
    expect(result.conserved).toBe(true);
    expect(result.voucherBalances).toHaveLength(5);
    expect(result.exceptions.filter((exception) => exception.code === 'UNVERIFIED_MATERIAL')).toHaveLength(2);
    expect(codes(input)).not.toContain('accounting-input-invalid');

    input.voucherLines[0].postedEvidence = source('restored-evidence', '过账证据');
    input.voucherLines[0].postedEvidenceVerified = true;
    input.voucherLines[1].postedEvidenceVerified = true;
    expect(codes(input)).not.toContain('UNVERIFIED_MATERIAL');

    delete input.voucherLines[0].postedEvidence;
    input.voucherLines[1].credit = '299.99';
    expect(codes(input)).toEqual(expect.arrayContaining(['UNVERIFIED_MATERIAL', 'voucher-unbalanced', 'trial-balance-violation']));
  });

  it('rejects an unbalanced voucher and exposes the trial-balance violation', () => {
    const input = baseInput();
    input.voucherLines.find((item) => item.voucherId === 'V1' && item.accountCode === '6001')!.credit = '299.99';
    expect(codes(input)).toEqual(expect.arrayContaining(['voucher-unbalanced', 'trial-balance-violation']));
    expect(calculateAccountingClose(input).conserved).toBe(false);
  });

  it('rejects unknown accounts and incomplete opening balances', () => {
    const unknown = baseInput();
    unknown.accounts = unknown.accounts.filter((account) => account.code !== '6001');
    expect(codes(unknown)).toContain('unknown-account');

    const missingOpening = baseInput();
    missingOpening.openingBalances = missingOpening.openingBalances.filter((item) => item.accountCode !== '1001');
    expect(codes(missingOpening)).toEqual(expect.arrayContaining(['opening-incomplete', 'opening-unbalanced']));
  });

  it('allows multi-line voucher heads but rejects duplicate voucherId + lineId', () => {
    const input = baseInput();
    input.voucherLines = [...input.voucherLines, structuredClone(input.voucherLines[0])];
    expect(codes(input)).toContain('duplicate-voucher');
  });

  it('rejects incomplete auxiliary evidence and surfaces the auxiliary/ledger mismatch', () => {
    const input = baseInput();
    delete input.voucherLines.find((item) => item.voucherId === 'V2' && item.accountCode === '1122')!.counterparty;
    const result = calculateAccountingClose(input);
    expect(result.exceptions.map((exception) => exception.code)).toEqual(expect.arrayContaining(['auxiliary-incomplete', 'auxiliary-conservation-violation']));
    expect(result.receivables.find((item) => item.documentId === 'INV-002')!.closingDebit).toBe('300.00');
    expect(result.trialBalance.find((item) => item.accountCode === '1122')!.closingDebit).toBe('380.00');
  });

  it('rejects unclassified cash and fails the cash bridge without hiding the ledger change', () => {
    const input = baseInput();
    delete input.voucherLines.find((item) => item.voucherId === 'V2' && item.accountCode === '1001')!.cashFlowItem;
    const result = calculateAccountingClose(input);
    expect(result.exceptions.map((exception) => exception.code)).toEqual(expect.arrayContaining(['cash-flow-unclassified', 'cash-flow-conservation-violation']));
    expect(result.cashConservation).toMatchObject({ ledgerNetChange: '10.00', cashFlowNet: '-110.00', difference: '120.00', conserved: false });
  });

  it('rejects a statement mapping that breaks the accounting equation', () => {
    const input = baseInput();
    const expenseMapping = input.closePolicy.statementMappings.find((mapping) => mapping.accountCode === '6601')!;
    expenseMapping.statement = 'balance-sheet';
    expenseMapping.group = 'asset';
    expenseMapping.item = '费用资产';
    const result = calculateAccountingClose(input);
    expect(result.exceptions.map((exception) => exception.code)).toEqual(expect.arrayContaining(['statement-mapping-invalid', 'statement-conservation-violation']));
    expect(result.balanceSheetWorkpaper.conserved).toBe(false);
  });

  it('rejects duplicate statement mappings even when the numeric equation remains balanced', () => {
    const input = baseInput();
    input.closePolicy.statementMappings = [...input.closePolicy.statementMappings, { accountCode: '1001', statement: 'balance-sheet', item: '其他现金', group: 'asset' }];
    const result = calculateAccountingClose(input);
    expect(result.exceptions.map((exception) => exception.code)).toContain('statement-mapping-invalid');
    expect(result.balanceSheetWorkpaper.conserved).toBe(true);
  });

  it('allows only explicitly optional mappings to be absent from the current chart of accounts', () => {
    const input = baseInput();
    input.closePolicy.statementMappings = [
      ...input.closePolicy.statementMappings,
      { accountCode: '1601', statement: 'balance-sheet', item: '固定资产原值', group: 'asset', optional: true },
    ];
    const optional = calculateAccountingClose(input);
    expect(optional.exceptions).toEqual([]);
    expect(optional.conserved).toBe(true);

    input.closePolicy.statementMappings = [
      ...input.closePolicy.statementMappings,
      { accountCode: '9999', statement: 'balance-sheet', item: '必填但不存在', group: 'asset' },
    ];
    const required = calculateAccountingClose(input);
    expect(required.exceptions.map((exception) => exception.code)).toContain('statement-mapping-invalid');
    expect(required.conserved).toBe(false);
  });

  it('appends an exact evidenced reversal without mutating or deleting original voucher lines', () => {
    const input = baseInput();
    const originalLines = structuredClone(input.voucherLines);
    input.closeAdjustments = [reversal()];
    const result = calculateAccountingClose(input);
    expect(result.exceptions).toEqual([]);
    expect(input.voucherLines).toEqual(originalLines);
    expect(result.voucherBalances.find((voucher) => voucher.voucherId === 'V5')).toMatchObject({ debit: '30.00', credit: '30.00', balanced: true });
    expect(result.voucherBalances.find((voucher) => voucher.voucherId === 'R1')).toMatchObject({ origin: 'close-adjustment', originalVoucherId: 'V5', adjustmentKind: 'reversal', debit: '30.00', credit: '30.00', balanced: true });
    expect(result.trialBalance.find((row) => row.accountCode === '1001')).toMatchObject({ closingDebit: '1040.00' });
    expect(result.trialBalance.find((row) => row.accountCode === '2202')).toMatchObject({ closingCredit: '350.00' });
    expect(result.cashConservation).toMatchObject({ ledgerNetChange: '40.00', cashFlowNet: '40.00', conserved: true });
    expect(result.balanceSheetWorkpaper).toMatchObject({ assets: '1420.00', liabilitiesAndEquity: '1420.00', conserved: true });
  });

  it('rejects a balanced but unrelated reversal and leaves its amounts out', () => {
    const base = calculateAccountingClose(baseInput());
    const input = baseInput();
    const invalid = reversal('R-UNRELATED');
    invalid.lines[0].accountCode = '4001';
    input.closeAdjustments = [invalid];
    const result = calculateAccountingClose(input);
    expect(result.exceptions.map((exception) => exception.code)).toContain('invalid-close-adjustment');
    expect(result.trialBalance).toEqual(base.trialBalance);
    expect(result.cashFlows).toEqual(base.cashFlows);
    expect(result.voucherBalances.some((voucher) => voucher.voucherId === 'R-UNRELATED')).toBe(false);
  });

  it('rejects missing references, unbalanced adjustments and incomplete evidence', () => {
    const missingReference = { ...reversal('R-NONE'), originalVoucherId: 'NO-SUCH-VOUCHER' };
    const unbalanced = reversal('R-UNBALANCED');
    unbalanced.lines[0].credit = '29.00';
    const missingEvidence = reversal('R-NO-EVIDENCE');
    missingEvidence.lines[0].postedEvidence = { ...source('bad-evidence'), address: '凭证!X1' };
    for (const adjustment of [missingReference, unbalanced, missingEvidence]) {
      const input = baseInput();
      input.closeAdjustments = [adjustment];
      expect(codes(input)).toContain('invalid-close-adjustment');
      expect(calculateAccountingClose(input).voucherBalances.some((voucher) => voucher.voucherId === adjustment.id)).toBe(false);
    }
  });

  it('accepts a balanced adjustment with new lines that references an existing voucher', () => {
    const input = baseInput();
    input.closeAdjustments = [{
      id: 'A1', originalVoucherId: 'V3', kind: 'adjustment', reason: '补充费用', reviewer: '复核人乙', reviewedAt: '2026-01-31T11:00:00+08:00',
      lines: [
        line('A1', '1', '2026-01-31', '6601', '10', '0'),
        line('A1', '2', '2026-01-31', '1001', '0', '10', { cashFlowItem: 'CF-EXPENSE' }),
      ],
    }];
    const result = calculateAccountingClose(input);
    expect(result.exceptions).toEqual([]);
    expect(result.trialBalance.find((row) => row.accountCode === '6601')).toMatchObject({ periodDebit: '140.00', closingDebit: '140.00' });
    expect(result.incomeStatementWorkpaper.profit).toBe('160.00');
    expect(result.balanceSheetWorkpaper).toMatchObject({ assets: '1380.00', liabilitiesAndEquity: '1380.00', conserved: true });
  });

  it('is deterministic when set-like inputs and append-only adjustments are reordered', () => {
    const input = baseInput();
    input.closeAdjustments = [reversal(), {
      id: 'A1', originalVoucherId: 'V3', kind: 'adjustment', reason: '补充费用', reviewer: '复核人乙', reviewedAt: '2026-01-31T11:00:00Z',
      lines: [
        line('A1', '1', '2026-01-31', '6601', '10', '0'),
        line('A1', '2', '2026-01-31', '1001', '0', '10', { cashFlowItem: 'CF-EXPENSE' }),
      ],
    }];
    const reordered: AccountingCloseInput = {
      ...input,
      accounts: [...input.accounts].reverse(),
      openingBalances: [...input.openingBalances].reverse(),
      voucherLines: [...input.voucherLines].reverse(),
      closeAdjustments: [...(input.closeAdjustments ?? [])].reverse(),
      closePolicy: {
        ...input.closePolicy,
        cashAccountCodes: [...input.closePolicy.cashAccountCodes].reverse(),
        statementMappings: [...input.closePolicy.statementMappings].reverse(),
        cashFlowItems: [...input.closePolicy.cashFlowItems].reverse(),
      },
    };
    expect(calculateAccountingClose(reordered)).toEqual(calculateAccountingClose(input));
  });
});
