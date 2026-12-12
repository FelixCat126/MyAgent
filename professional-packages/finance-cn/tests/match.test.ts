import { describe, expect, it } from 'vitest';
import { buildMatchCandidates, findUniqueExactSubset, matchUniqueOneToOne, reconcileFinance, validateMatchConservation } from '../src/match';
import type { BankTransaction, InvoiceRecord, LedgerEntry } from '../src/types';

function source(id: string) {
  return { sourceId: 'test-source', sheet: '测试', cell: 'A1', address: `测试!${id}` };
}

function invoice(id: string, amount: string, invoiceNumber = id, options: Partial<InvoiceRecord> = {}): InvoiceRecord {
  return { id, invoiceNumber, amount, direction: 'credit', source: source(id), ...options };
}

function bank(id: string, amount: string, options: Partial<BankTransaction> = {}): BankTransaction {
  return { id, amount, direction: 'credit', source: source(id), ...options };
}

function ledger(id: string, amount: string, options: Partial<LedgerEntry> = {}): LedgerEntry {
  return { id, amount, direction: 'credit', source: source(id), ...options };
}

describe('financeCn deterministic matching', () => {
  it('matches a unique exact 1:1 with one conserved allocation', () => {
    const result = reconcileFinance([invoice('I1', '100.00')], [bank('B1', '100.00')]);
    expect(result.groups).toHaveLength(1);
    expect(result.groups[0]).toMatchObject({ kind: 'exact-one-to-one', status: 'matched', matchedAmount: '100.00' });
    expect(result.allocations).toEqual([{ invoiceId: 'I1', bankTransactionId: 'B1', amount: '100.00' }]);
    expect(validateMatchConservation(result.groups, result.invoices, result.bankTransactions)).toEqual([]);
  });

  it('does not tolerance-match 3999.99 against 4000', () => {
    const result = reconcileFinance([invoice('I1', '3999.99')], [bank('B1', '4000')]);
    expect(result.groups).toHaveLength(0);
    expect(result.allocations).toHaveLength(0);
    expect(result.summary.unmatchedInvoiceAmount).toBe('3999.99');
    expect(result.summary.unmatchedBankTransactionAmount).toBe('4000.00');
  });

  it('matches a unique exact 1:N subset and allocates every bank leg', () => {
    const result = reconcileFinance([invoice('I1', '100')], [bank('B1', '40'), bank('B2', '60')]);
    expect(result.groups).toHaveLength(1);
    expect(result.groups[0].kind).toBe('exact-subset');
    expect(result.allocations).toEqual(expect.arrayContaining([
      { invoiceId: 'I1', bankTransactionId: 'B1', amount: '40.00' },
      { invoiceId: 'I1', bankTransactionId: 'B2', amount: '60.00' },
    ]));
    expect(result.summary.matchedAmount).toBe('100.00');
  });

  it('matches a unique exact N:1 subset and allocates every invoice leg', () => {
    const result = reconcileFinance([invoice('I1', '40'), invoice('I2', '60')], [bank('B1', '100')]);
    expect(result.groups).toHaveLength(1);
    expect(result.groups[0].kind).toBe('exact-subset');
    expect(result.allocations).toEqual(expect.arrayContaining([
      { invoiceId: 'I1', bankTransactionId: 'B1', amount: '40.00' },
      { invoiceId: 'I2', bankTransactionId: 'B1', amount: '60.00' },
    ]));
  });

  it('rejects alternative subset solutions instead of choosing the first', () => {
    const result = reconcileFinance([invoice('I1', '100')], [
      bank('B1', '30'), bank('B2', '70'), bank('B3', '40'), bank('B4', '60'),
    ]);
    expect(result.groups).toHaveLength(0);
    expect(result.exceptions).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'ambiguous-match', recordIds: ['I1'] })]));
  });

  it('treats singleton and multi-leg alternatives as ambiguous too', () => {
    const result = reconcileFinance([invoice('I1', '100')], [bank('B1', '100'), bank('B2', '40'), bank('B3', '60')]);
    expect(result.groups).toHaveLength(0);
    expect(result.allocations).toHaveLength(0);
    expect(result.exceptions.some((exception) => exception.code === 'ambiguous-match')).toBe(true);
  });

  it('finds a unique subset independently of input order', () => {
    const items = [{ id: 'C', amount: '20' }, { id: 'A', amount: '30' }, { id: 'B', amount: '70' }];
    const first = findUniqueExactSubset('100', items);
    const second = findUniqueExactSubset('100', [...items].reverse());
    expect(first).toEqual(second);
    expect(first).toMatchObject({ status: 'unique', ids: ['A', 'B'], total: '100.00' });
  });

  it('supports strong-reference partial matches without hiding the remainder', () => {
    const result = reconcileFinance([invoice('I1', '100', 'NO-1')], [bank('B1', '60', { invoiceNumber: 'NO1' })]);
    expect(result.groups[0]).toMatchObject({
      kind: 'strong-reference', status: 'partial', matchedAmount: '60.00', invoiceRemainder: '40.00', bankRemainder: '0.00',
    });
    expect(result.allocations).toEqual([{ invoiceId: 'I1', bankTransactionId: 'B1', amount: '60.00' }]);
    expect(result.summary.partialInvoiceAmount).toBe('40.00');
    expect(result.exceptions.some((exception) => exception.code === 'partial-match')).toBe(true);
  });

  it('supports strong-reference overpayment without allocating the excess', () => {
    const result = reconcileFinance([invoice('I1', '100', 'NO-1')], [bank('B1', '120', { invoiceNumber: 'NO-1' })]);
    expect(result.groups[0]).toMatchObject({ status: 'overpaid', matchedAmount: '100.00', invoiceRemainder: '0.00', bankRemainder: '20.00' });
    expect(result.allocations[0].amount).toBe('100.00');
    expect(result.summary.excessBankTransactionAmount).toBe('20.00');
    expect(result.exceptions.some((exception) => exception.code === 'over-match')).toBe(true);
  });

  it('uses equal-total N:M as group-only with no fabricated allocation', () => {
    const counterparty = '共同对手方';
    const result = reconcileFinance([
      invoice('I1', '40', 'N1', { counterparty }), invoice('I2', '60', 'N2', { counterparty }),
    ], [bank('B1', '30', { counterparty }), bank('B2', '70', { counterparty })]);
    expect(result.groups).toHaveLength(1);
    expect(result.groups[0]).toMatchObject({ kind: 'many-to-many-total', status: 'group-only', groupOnly: true, matchedAmount: '0.00' });
    expect(result.groups[0].allocations).toEqual([]);
    expect(result.summary.groupOnlyAmount).toBe('100.00');
    expect(result.exceptions).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'group-only' })]));
    expect(validateMatchConservation(result.groups, result.invoices, result.bankTransactions)).toEqual([]);
  });

  it('does not group N:M when totals differ', () => {
    const counterparty = '共同对手方';
    const result = reconcileFinance([
      invoice('I1', '40', 'N1', { counterparty }), invoice('I2', '60', 'N2', { counterparty }),
    ], [bank('B1', '30', { counterparty }), bank('B2', '70.01', { counterparty })]);
    expect(result.groups).toHaveLength(0);
    expect(result.summary.groupOnlyAmount).toBe('0.00');
  });

  it('rejects duplicate invoice business keys and duplicate candidate occupancy', () => {
    const duplicate = reconcileFinance([
      invoice('I1', '100', 'DUP'), invoice('I2', '100', 'DUP'),
    ], [bank('B1', '100', { invoiceNumber: 'DUP' })]);
    expect(duplicate.groups).toHaveLength(0);
    expect(duplicate.exceptions.some((exception) => exception.code === 'duplicate-business-key')).toBe(true);

    const candidates = buildMatchCandidates(
      [invoice('I4', '80', 'SHARED')],
      [bank('B2', '80', { invoiceNumber: 'SHARED' }), bank('B3', '80', { invoiceNumber: 'SHARED' })],
    );
    const selected = matchUniqueOneToOne(candidates);
    expect(selected.matches).toHaveLength(0);
    expect(selected.ambiguousCandidateIds).toHaveLength(4);
  });

  it('detects duplicate occupancy in externally constructed groups', () => {
    const result = reconcileFinance([invoice('I1', '100', 'NO-1')], [bank('B1', '100', { invoiceNumber: 'NO-1' })]);
    const original = result.groups[0];
    const duplicate = { ...original, id: `${original.id}:duplicate`, allocations: original.allocations.map((allocation) => ({ ...allocation })) };
    const issues = validateMatchConservation([original, duplicate], result.invoices, result.bankTransactions);
    expect(issues.some((exception) => exception.code === 'duplicate-occupancy')).toBe(true);
  });

  it('attaches ledger entries only through unique explicit references', () => {
    const result = reconcileFinance({
      invoices: [invoice('I1', '100', 'NO-1')],
      bankTransactions: [bank('B1', '100', { invoiceNumber: 'NO-1' })],
      ledgerEntries: [ledger('L1', '100', { invoiceId: 'I1' }), ledger('L2', '20')],
    });
    expect(result.ledgerAttachments).toEqual([{ ledgerEntryId: 'L1', matchGroupId: result.groups[0].id, amount: '100.00' }]);
    expect(result.groups[0].ledgerEntryIds).toEqual(['L1']);
    expect(result.exceptions).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'ledger-unattached', recordIds: ['L2'] })]));
  });

  it('is deeply stable when every input collection is reversed', () => {
    const invoices = [
      invoice('S-I', '100', 'S-NO', { counterparty: 'S' }),
      invoice('M-I', '100', 'M-NO', { counterparty: 'M' }),
      invoice('G-I1', '40', 'G-N1', { counterparty: 'G' }),
      invoice('G-I2', '60', 'G-N2', { counterparty: 'G' }),
      invoice('P-I', '100', 'P-NO', { counterparty: 'P' }),
      invoice('U-I', '3999.99', 'U-NO', { counterparty: 'U' }),
    ];
    const bankTransactions = [
      bank('S-B', '100', { invoiceNumber: 'S-NO', counterparty: 'S' }),
      bank('M-B1', '40', { counterparty: 'M' }), bank('M-B2', '60', { counterparty: 'M' }),
      bank('G-B1', '30', { counterparty: 'G' }), bank('G-B2', '70', { counterparty: 'G' }),
      bank('P-B', '60', { invoiceNumber: 'P-NO', counterparty: 'P' }),
      bank('U-B', '4000', { counterparty: 'U' }),
    ];
    const ledgerEntries = [ledger('L-S', '100', { invoiceId: 'S-I' }), ledger('L-M', '100', { invoiceId: 'M-I' })];
    const forward = reconcileFinance({ invoices, bankTransactions, ledgerEntries });
    const reversed = reconcileFinance({ invoices: [...invoices].reverse(), bankTransactions: [...bankTransactions].reverse(), ledgerEntries: [...ledgerEntries].reverse() });
    expect(reversed).toEqual(forward);
    expect(forward.groups.map((group) => group.kind)).toEqual(expect.arrayContaining(['strong-reference', 'exact-subset', 'many-to-many-total']));
    expect(forward.summary.matchedAmount).toBe('260.00');
  });
});
