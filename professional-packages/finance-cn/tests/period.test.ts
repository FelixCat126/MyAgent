import { describe, expect, it } from 'vitest';
import { materializeFinanceCheckpoint } from '../src/checkpoint';
import { runFinanceEngine } from '../src/engine';
import { reconcileFinance, validateMatchConservation } from '../src/match';
import type {
  BankTransaction,
  FinanceOpeningEvidence,
  FinanceOpeningItem,
  FinancePeriod,
  InvoiceRecord,
  MatchGroup,
  ReconciliationResult,
} from '../src/types';
import { financeRunInput } from './fixtures';

const previousPeriod: FinancePeriod = { id: '2025-12', start: '2025-12-01', end: '2025-12-31' };
const currentPeriod: FinancePeriod = { id: '2026-01', start: '2026-01-01', end: '2026-01-31' };

function source(id: string, sourceId = 'period-source') {
  return { sourceId, sheet: '期间', cell: 'A1', address: `期间!${id}` };
}

function invoice(id: string, amount: string, options: Partial<InvoiceRecord> = {}): InvoiceRecord {
  return {
    id,
    invoiceNumber: options.invoiceNumber ?? `NO-${id}`,
    amount,
    direction: 'credit',
    date: '2026-01-10',
    source: source(id),
    ...options,
  };
}

function bank(id: string, amount: string, options: Partial<BankTransaction> = {}): BankTransaction {
  return {
    id,
    amount,
    direction: 'credit',
    date: '2026-01-11',
    source: source(id),
    ...options,
  };
}

function previousResult(): ReconciliationResult {
  return reconcileFinance({
    period: previousPeriod,
    invoices: [invoice('OPEN-I', '40.00', { date: '2025-12-20' })],
    bankTransactions: [],
  });
}

function openingFixture(): {
  previous: ReconciliationResult;
  evidence: FinanceOpeningEvidence;
  item: FinanceOpeningItem;
} {
  const previous = previousResult();
  const closing = previous.closingItems!.find((item) => item.recordId === 'OPEN-I')!;
  const evidence: FinanceOpeningEvidence = {
    period: previousPeriod,
    lineageId: 'previous-lineage',
    revision: 7,
    closingItems: previous.closingItems!,
  };
  return {
    previous,
    evidence,
    item: {
      kind: 'invoice',
      record: previous.invoices[0],
      amount: '40.00',
      carriedFrom: {
        periodId: previousPeriod.id,
        lineageId: evidence.lineageId,
        revision: evidence.revision,
        closingItemId: closing.id,
      },
    },
  };
}

function openingInput(item: FinanceOpeningItem, evidence: FinanceOpeningEvidence) {
  return {
    period: currentPeriod,
    invoices: [],
    bankTransactions: [],
    openingEvidence: evidence,
    openingItems: [item],
  };
}

describe('finance-cn period and opening kernel', () => {
  it('carries an evidenced 40.00 closing balance once and preserves its source chain', () => {
    const { evidence, item } = openingFixture();
    const result = reconcileFinance(openingInput(item, evidence));
    expect(result.invoices[0]).toMatchObject({
      id: 'OPEN-I', amount: '40.00', opening: true,
      carriedFrom: { periodId: '2025-12', lineageId: 'previous-lineage', revision: 7 },
      source: { sourceId: 'period-source' },
    });
    expect(result.deferredItems).toEqual([]);
    expect(result.balances).toContainEqual(expect.objectContaining({
      kind: 'invoice', recordId: 'OPEN-I', origin: 'opening',
      availableAmount: '40.00', allocatedAmount: '0.00', remainingAmount: '40.00',
    }));
    expect(result.closingItems).toContainEqual(expect.objectContaining({
      recordId: 'OPEN-I', origin: 'opening', status: 'unmatched', amount: '40.00',
    }));
    expect(result.periodConservation?.invoice).toMatchObject({
      openingAmount: '40.00', currentAmount: '0.00', allocatedAmount: '0.00', closingAmount: '40.00', conserved: true,
    });
    expect(() => reconcileFinance({
      ...openingInput(item, evidence),
      openingItems: [item, structuredClone(item)],
    })).toThrow(/只能结转一次/);
  });

  it('rejects wrong opening lineage, revision, amount, and closing identity', () => {
    const { evidence, item } = openingFixture();
    expect(() => reconcileFinance(openingInput({
      ...item,
      carriedFrom: { ...item.carriedFrom, lineageId: 'wrong-lineage' },
    }, evidence))).toThrow(/lineage/);
    expect(() => reconcileFinance(openingInput({
      ...item,
      carriedFrom: { ...item.carriedFrom, revision: 8 },
    }, evidence))).toThrow(/revision/);
    expect(() => reconcileFinance(openingInput({ ...item, amount: '39.00' }, evidence))).toThrow(/ID\/kind\/金额/);
    const wrongClosing = structuredClone(evidence);
    wrongClosing.closingItems[0].recordId = 'OTHER-I';
    expect(() => reconcileFinance(openingInput(item, wrongClosing))).toThrow(/ID\/kind\/金额/);
  });

  it('keeps duplicate opening/current records visible instead of silently deduplicating them', () => {
    const { evidence, item } = openingFixture();
    const current = invoice('OPEN-I', '40.00', { invoiceNumber: item.record.invoiceNumber });
    const result = reconcileFinance({
      ...openingInput(item, evidence),
      invoices: [current],
    });
    expect(result.invoices).toHaveLength(2);
    expect(result.exceptions).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'duplicate-record-id' }),
      expect.objectContaining({ code: 'duplicate-business-key' }),
    ]));
  });

  it('defers current records outside the period and keeps missing dates pending without matching', () => {
    const result = reconcileFinance({
      period: currentPeriod,
      invoices: [
        invoice('CURRENT', '100.00'),
        invoice('OLD', '20.00', { date: '2025-12-31' }),
        invoice('NO-DATE', '30.00', { date: undefined }),
      ],
      bankTransactions: [bank('CURRENT-B', '100.00')],
    });
    expect(result.allocations).toEqual([{ invoiceId: 'CURRENT', bankTransactionId: 'CURRENT-B', amount: '100.00' }]);
    expect(result.deferredItems).toEqual([expect.objectContaining({
      kind: 'invoice', recordId: 'OLD', amount: '20.00', reason: 'outside-period',
    })]);
    expect(result.exceptions).toContainEqual(expect.objectContaining({ code: 'outside-period', recordIds: ['OLD'] }));
    expect(result.invoices.map((record) => record.id)).not.toContain('OLD');
    expect(result.closingItems).toContainEqual(expect.objectContaining({
      recordId: 'NO-DATE', status: 'unmatched', amount: '30.00',
    }));
    expect(result.periodConservation?.invoice).toMatchObject({
      currentAmount: '130.00', allocatedAmount: '100.00', closingAmount: '30.00', deferredAmount: '20.00', conserved: true,
    });
  });

  it('does not allow deferred or missing-date records in manual allocations', () => {
    const deferredInput = financeRunInput({ strongReference: false });
    deferredInput.sources![0].table!.rows[2][4].value = '2025-12-31';
    const deferredRun = runFinanceEngine(deferredInput);
    expect(deferredRun.output.result.reconciliation.deferredItems?.some((item) => item.recordId === 'I2')).toBe(true);
    expect(() => runFinanceEngine({
      operation: 'revise',
      requestId: 'deferred-manual',
      revision: 2,
      manualAllocations: [{ groupId: 'deferred', invoiceId: 'I2', bankTransactionId: 'B2', amount: '9.99', reason: '不得分配期间外记录' }],
    }, deferredRun.checkpoint)).toThrow(/deferred/);

    const missingInput = financeRunInput({ strongReference: false });
    missingInput.sources![0].table!.rows[2][4].value = '';
    const missingRun = runFinanceEngine(missingInput);
    expect(missingRun.output.result.reconciliation.closingItems?.some((item) => item.recordId === 'I2')).toBe(true);
    expect(() => runFinanceEngine({
      operation: 'revise',
      requestId: 'missing-date-manual',
      revision: 2,
      manualAllocations: [{ groupId: 'missing-date', invoiceId: 'I2', bankTransactionId: 'B2', amount: '9.99', reason: '缺日期保留复核' }],
    }, missingRun.checkpoint)).toThrow(/缺日期/);
  });

  it('keeps all N:M balances group-only and conserves both sides', () => {
    const result = reconcileFinance({
      period: currentPeriod,
      invoices: [
        invoice('G-I1', '40.00', { counterparty: '甲' }),
        invoice('G-I2', '60.00', { counterparty: '甲' }),
      ],
      bankTransactions: [
        bank('G-B1', '30.00', { counterparty: '甲' }),
        bank('G-B2', '70.00', { counterparty: '甲' }),
      ],
    });
    expect(result.groups[0]).toMatchObject({ groupOnly: true, matchedAmount: '0.00' });
    expect(result.allocations).toEqual([]);
    expect(result.closingItems).toHaveLength(4);
    expect(result.closingItems!.every((item) => item.status === 'group-only')).toBe(true);
    expect(result.periodConservation).toMatchObject({
      invoice: { currentAmount: '100.00', allocatedAmount: '0.00', closingAmount: '100.00', conserved: true },
      bank: { currentAmount: '100.00', allocatedAmount: '0.00', closingAmount: '100.00', conserved: true },
    });
  });

  it('is deterministic when period, deferred, and opening input collections are reversed', () => {
    const previous = reconcileFinance({
      period: previousPeriod,
      invoices: [invoice('OPEN-I', '40.00', { date: '2025-12-01' })],
      bankTransactions: [bank('OPEN-B', '60.00', { date: '2025-12-02' })],
    });
    const evidence: FinanceOpeningEvidence = {
      period: previousPeriod,
      lineageId: 'ordered-lineage',
      revision: 2,
      closingItems: previous.closingItems!,
    };
    const openingItems: FinanceOpeningItem[] = previous.closingItems!.map((closing) => ({
      kind: closing.kind,
      record: closing.kind === 'invoice'
        ? previous.invoices.find((record) => record.id === closing.recordId)!
        : previous.bankTransactions.find((record) => record.id === closing.recordId)!,
      amount: closing.amount,
      carriedFrom: {
        periodId: previousPeriod.id,
        lineageId: evidence.lineageId,
        revision: evidence.revision,
        closingItemId: closing.id,
      },
    }));
    const invoices = [
      invoice('CURRENT-I', '100.00', { invoiceNumber: 'CURRENT-NO' }),
      invoice('DEFERRED-I', '8.00', { date: '2026-02-01' }),
      invoice('MISSING-I', '5.00', { date: undefined }),
    ];
    const banks = [bank('CURRENT-B', '100.00', { invoiceNumber: 'CURRENT-NO' })];
    const forward = reconcileFinance({
      period: currentPeriod,
      invoices,
      bankTransactions: banks,
      openingEvidence: evidence,
      openingItems,
    });
    const reversed = reconcileFinance({
      period: currentPeriod,
      invoices: [...invoices].reverse(),
      bankTransactions: [...banks].reverse(),
      openingEvidence: { ...evidence, closingItems: [...evidence.closingItems].reverse() },
      openingItems: [...openingItems].reverse(),
    });
    expect(reversed).toEqual(forward);
  });
});

describe('finance-cn reusable record balances', () => {
  it('allocates an invoice 100.00 as automatic 60.00 then manual 40.00', () => {
    const input = financeRunInput();
    input.sources![1].table!.rows[2][1].value = '40.00';
    input.sources![1].table!.rows[2][3].value = '甲';
    const first = runFinanceEngine(input);
    expect(first.output.result.reconciliation.summary.partialInvoiceAmount).toBe('40.00');
    expect(first.output.result.reconciliation.closingItems).toContainEqual(expect.objectContaining({
      recordId: 'I1', origin: 'current', status: 'partial', amount: '40.00',
    }));
    const second = runFinanceEngine({
      operation: 'revise',
      requestId: 'balance-invoice-v2',
      revision: 2,
      manualAllocations: [{
        groupId: 'use-invoice-remainder', invoiceId: 'I1', bankTransactionId: 'B2', amount: '40.00', reason: '确认第二笔付款',
      }],
    }, first.checkpoint);
    const reconciliation = second.output.result.reconciliation;
    expect(reconciliation.allocations).toEqual(expect.arrayContaining([
      { invoiceId: 'I1', bankTransactionId: 'B1', amount: '60.00' },
      { invoiceId: 'I1', bankTransactionId: 'B2', amount: '40.00' },
    ]));
    expect(reconciliation.balances).toContainEqual(expect.objectContaining({
      kind: 'invoice', recordId: 'I1', availableAmount: '100.00', allocatedAmount: '100.00', remainingAmount: '0.00',
    }));
    expect(reconciliation.closingItems!.some((item) => item.recordId === 'I1')).toBe(false);
    expect(reconciliation.summary).toMatchObject({ matchedAmount: '100.00', partialInvoiceAmount: '0.00' });
    expect(reconciliation.periodConservation?.invoice).toMatchObject({
      openingAmount: '0.00', currentAmount: '109.99', allocatedAmount: '100.00', closingAmount: '9.99', conserved: true,
    });
    expect(second.checkpoint.period).toEqual(first.checkpoint.period);
    expect(second.checkpoint.reconciliation?.balances).toEqual(reconciliation.balances);

    const tampered = structuredClone(second.checkpoint);
    tampered.reconciliation!.balances![0].remainingAmount = '999.00';
    tampered.reconciliation!.closingItems = [];
    const rebuilt = materializeFinanceCheckpoint(tampered);
    expect(rebuilt.reconciliation?.balances).toEqual(reconciliation.balances);
    expect(rebuilt.reconciliation?.closingItems).toEqual(reconciliation.closingItems);
  });

  it('reuses an overpaid bank remainder without exceeding either record balance', () => {
    const input = financeRunInput({ bankAmount: '120.00' });
    input.sources![0].table!.rows[2][2].value = '20.00';
    const first = runFinanceEngine(input);
    expect(first.output.result.reconciliation.summary.excessBankTransactionAmount).toBe('20.00');
    expect(first.output.result.reconciliation.closingItems).toContainEqual(expect.objectContaining({
      recordId: 'B1', origin: 'current', status: 'excess', amount: '20.00',
    }));
    const second = runFinanceEngine({
      operation: 'revise',
      requestId: 'balance-bank-v2',
      revision: 2,
      manualAllocations: [{
        groupId: 'use-bank-remainder', invoiceId: 'I2', bankTransactionId: 'B1', amount: '20.00', reason: '确认超额流水对应另一发票',
      }],
    }, first.checkpoint);
    const reconciliation = second.output.result.reconciliation;
    expect(reconciliation.balances).toContainEqual(expect.objectContaining({
      kind: 'bank', recordId: 'B1', availableAmount: '120.00', allocatedAmount: '120.00', remainingAmount: '0.00',
    }));
    expect(reconciliation.summary).toMatchObject({ matchedAmount: '120.00', excessBankTransactionAmount: '0.00' });
    expect(reconciliation.periodConservation?.bank.conserved).toBe(true);
    expect(() => runFinanceEngine({
      operation: 'revise',
      requestId: 'balance-bank-over',
      revision: 2,
      manualAllocations: [{
        groupId: 'over-use', invoiceId: 'I2', bankTransactionId: 'B1', amount: '20.01', reason: '尝试超额分配',
      }],
    }, first.checkpoint)).toThrow(/超过当前可用余额/);
  });

  it('requires manual 1:N to consume equal current remainders completely', () => {
    const input = financeRunInput();
    const bankSource = input.sources![1];
    bankSource.range = 'A1:F4';
    bankSource.table!.range = 'A1:F4';
    bankSource.table!.rows[2][1].value = '25.00';
    bankSource.table!.rows[2][3].value = '甲';
    const thirdRow = structuredClone(bankSource.table!.rows[2]);
    thirdRow.forEach((cell) => { cell.address = cell.address.replace(/3$/, '4'); });
    thirdRow[0].value = 'B3';
    thirdRow[1].value = '15.00';
    bankSource.table!.rows.push(thirdRow);
    bankSource.table!.totalRows = 4;
    const first = runFinanceEngine(input);
    const revise = (amounts: [string, string], requestId: string) => runFinanceEngine({
      operation: 'revise',
      requestId,
      revision: 2,
      manualAllocations: [
        { groupId: 'remaining-1-n', invoiceId: 'I1', bankTransactionId: 'B2', amount: amounts[0], reason: '确认余额拆分' },
        { groupId: 'remaining-1-n', invoiceId: 'I1', bankTransactionId: 'B3', amount: amounts[1], reason: '确认余额拆分' },
      ],
    }, first.checkpoint);
    expect(() => revise(['24.00', '15.00'], 'incomplete-1-n')).toThrow(/完整分配/);
    const second = revise(['25.00', '15.00'], 'complete-1-n');
    expect(second.output.result.reconciliation.groups.some((group) => group.id.startsWith('manual:')
      && group.kind === 'exact-subset' && group.invoiceTotal === '40.00' && group.bankTotal === '40.00')).toBe(true);
    expect(second.output.result.reconciliation.balances).toContainEqual(expect.objectContaining({
      recordId: 'I1', allocatedAmount: '100.00', remainingAmount: '0.00',
    }));
  });

  it('rejects duplicate pairs, N:M manual allocations, and runs without an explicit valid period', () => {
    const first = runFinanceEngine(financeRunInput());
    expect(() => runFinanceEngine({
      operation: 'revise',
      requestId: 'duplicate-automatic-pair',
      revision: 2,
      manualAllocations: [{ groupId: 'duplicate', invoiceId: 'I1', bankTransactionId: 'B1', amount: '40.00', reason: '重复记录对' }],
    }, first.checkpoint)).toThrow(/重复/);

    const manualFirst = runFinanceEngine(financeRunInput({ strongReference: false }));
    const manualSecond = runFinanceEngine({
      operation: 'revise',
      requestId: 'manual-pair-v2',
      revision: 2,
      manualAllocations: [{ groupId: 'partial', invoiceId: 'I1', bankTransactionId: 'B1', amount: '60.00', reason: '首次部分付款' }],
    }, manualFirst.checkpoint);
    expect(() => runFinanceEngine({
      operation: 'revise',
      requestId: 'manual-pair-v3',
      revision: 3,
      manualAllocations: [{ groupId: 'duplicate-later', invoiceId: 'I1', bankTransactionId: 'B1', amount: '40.00', reason: '重复记录对' }],
    }, manualSecond.checkpoint)).toThrow(/重复/);
    expect(() => runFinanceEngine({
      operation: 'revise',
      requestId: 'manual-n-m',
      revision: 2,
      manualAllocations: [
        { groupId: 'n-m', invoiceId: 'I1', bankTransactionId: 'B1', amount: '60.00', reason: '不得虚构' },
        { groupId: 'n-m', invoiceId: 'I2', bankTransactionId: 'B2', amount: '9.99', reason: '不得虚构' },
      ],
    }, manualFirst.checkpoint)).toThrow(/N:M/);

    const withoutPeriod = financeRunInput() as Partial<ReturnType<typeof financeRunInput>>;
    delete withoutPeriod.period;
    expect(() => runFinanceEngine(withoutPeriod as ReturnType<typeof financeRunInput>)).toThrow(/period/);
    expect(() => runFinanceEngine({
      ...financeRunInput(),
      period: { id: 'bad', start: '2026-01-31', end: '2026-01-01' },
    })).toThrow(/start/);
  });

  it('allows legal multi-group balances but rejects duplicate pairs, excess, and group-only occupancy', () => {
    const partial = reconcileFinance({
      period: currentPeriod,
      invoices: [invoice('I1', '100.00', { invoiceNumber: 'SHARED-NO' })],
      bankTransactions: [bank('B1', '60.00', { invoiceNumber: 'SHARED-NO' }), bank('B2', '40.00')],
    });
    const automatic = partial.groups[0];
    const remainder: MatchGroup = {
      ...automatic,
      id: 'manual:remainder',
      invoiceTotal: '40.00',
      bankTotal: '40.00',
      matchedAmount: '40.00',
      invoiceRemainder: '0.00',
      bankRemainder: '0.00',
      status: 'matched',
      bankTransactionIds: ['B2'],
      allocations: [{ invoiceId: 'I1', bankTransactionId: 'B2', amount: '40.00' }],
      ledgerEntryIds: [],
    };
    expect(validateMatchConservation([automatic, remainder], partial.invoices, partial.bankTransactions)).toEqual([]);
    const duplicatePair: MatchGroup = {
      ...remainder,
      id: 'manual:duplicate-pair',
      bankTransactionIds: ['B1'],
      bankTotal: '60.00',
      bankRemainder: '20.00',
      status: 'overpaid',
      allocations: [{ invoiceId: 'I1', bankTransactionId: 'B1', amount: '40.00' }],
    };
    expect(validateMatchConservation([automatic, duplicatePair], partial.invoices, partial.bankTransactions)
      .some((issue) => issue.code === 'duplicate-occupancy')).toBe(true);
    const excess: MatchGroup = {
      ...remainder,
      id: 'manual:excess',
      invoiceTotal: '40.00',
      bankTotal: '40.00',
      matchedAmount: '41.00',
      invoiceRemainder: '-1.00',
      bankRemainder: '-1.00',
      allocations: [{ invoiceId: 'I1', bankTransactionId: 'B2', amount: '41.00' }],
    };
    expect(validateMatchConservation([automatic, excess], partial.invoices, partial.bankTransactions)
      .some((issue) => issue.code === 'conservation-violation')).toBe(true);

    const grouped = reconcileFinance({
      period: currentPeriod,
      invoices: [invoice('GI1', '40.00', { counterparty: '甲' }), invoice('GI2', '60.00', { counterparty: '甲' })],
      bankTransactions: [bank('GB1', '30.00', { counterparty: '甲' }), bank('GB2', '70.00', { counterparty: '甲' })],
    });
    const groupOnly = grouped.groups[0];
    const occupied: MatchGroup = {
      id: 'manual:group-only-occupancy',
      kind: 'strong-reference',
      status: 'partial',
      direction: 'credit',
      invoiceIds: ['GI1'],
      bankTransactionIds: ['GB1'],
      invoiceTotal: '40.00',
      bankTotal: '30.00',
      matchedAmount: '30.00',
      invoiceRemainder: '10.00',
      bankRemainder: '0.00',
      allocations: [{ invoiceId: 'GI1', bankTransactionId: 'GB1', amount: '30.00' }],
      ledgerEntryIds: [],
      groupOnly: false,
    };
    expect(validateMatchConservation([groupOnly, occupied], grouped.invoices, grouped.bankTransactions)
      .some((issue) => issue.code === 'duplicate-occupancy')).toBe(true);
  });
});
