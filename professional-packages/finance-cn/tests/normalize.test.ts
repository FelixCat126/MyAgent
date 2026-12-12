import { describe, expect, it } from 'vitest';
import { reconcileFinance } from '../src/match';
import type { TableCell, TablePreview } from '../src/table';
import {
  normalizeBankTransactions,
  normalizeCounterparty,
  normalizeInvoiceNumber,
  normalizeInvoices,
  normalizeLedgerEntries,
  normalizeVoucherLines,
  parseFinanceDate,
} from '../src/normalize';

function cell(address: string, value: TableCell['value']): TableCell {
  return { address, value };
}

function table(sheet: string, columns: string[], rows: TableCell[][]): TablePreview {
  return { sheet, range: 'A1:Z99', columns, rows, totalRows: rows.length, truncated: false, warnings: [] };
}

describe('financeCn normalization', () => {
  it('normalizes identifiers, counterparties and real calendar dates', () => {
    expect(normalizeInvoiceNumber(' ｎｏ－ａｂ－００１ ')).toBe('NOAB001');
    expect(normalizeInvoiceNumber('00001234')).toBe('00001234');
    expect(normalizeCounterparty(' 甲 方　公司 ')).toBe('甲方公司');
    expect(parseFinanceDate('2026年1月2日')).toBe('2026-01-02');
    expect(parseFinanceDate('2024/2/29')).toBe('2024-02-29');
    expect(parseFinanceDate('2026-02-29')).toBeUndefined();
    expect(parseFinanceDate('44721')).toBeUndefined();
  });

  it('uses explicit mappings and preserves field-level Sheet!Cell sources', () => {
    const preview = table('发票', ['A', 'B', 'C', 'D'], [[
      cell('A2', ' ｎｏ－ａｂ－００１ '),
      cell('B2', '0001234.5'),
      cell('C2', ' 甲 方　公司 '),
      cell('D2', '2026年1月2日'),
    ]]);
    const result = normalizeInvoices(preview, {
      columns: { invoiceNumber: 'A', amount: 'B', counterparty: 'C', date: 'D' },
      direction: 'credit',
    }, 'invoice-source');
    expect(result.records).toHaveLength(1);
    expect(result.records[0]).toMatchObject({
      invoiceNumber: 'NOAB001', amount: '1234.50', direction: 'credit',
      counterparty: '甲方公司', date: '2026-01-02',
      source: { sourceId: 'invoice-source', sheet: '发票', cell: 'A2', address: '发票!A2' },
      fieldSources: {
        invoiceNumber: { sourceId: 'invoice-source', address: '发票!A2' },
        amount: { sourceId: 'invoice-source', address: '发票!B2' },
        counterparty: { sourceId: 'invoice-source', address: '发票!C2' },
        date: { sourceId: 'invoice-source', address: '发票!D2' },
      },
    });
    expect(result.exceptions).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'leading-zero-amount', recordIds: [result.records[0].id] }),
    ]));
  });

  it('warns on long text identifiers without truncating their leading zeroes', () => {
    const preview = table('发票', ['A', 'B'], [[cell('A2', '00012345678901234567890'), cell('B2', '10')]]);
    const result = normalizeInvoices(preview, { columns: { invoiceNumber: 'A', amount: 'B' }, direction: 'debit' }, 'invoice-source');
    expect(result.records[0].invoiceNumber).toBe('00012345678901234567890');
    expect(result.warnings.join('\n')).toContain('长标识');
    expect(result.exceptions).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'identifier-precision-risk' })]));
  });

  it('excludes unsafe numeric identifiers instead of matching possibly rounded values', () => {
    const preview = table('发票', ['A', 'B'], [[cell('A2', 9007199254740992), cell('B2', '10.00')]]);
    const result = normalizeInvoices(preview, { columns: { invoiceNumber: 'A', amount: 'B' }, direction: 'debit' }, 'invoice-source');
    expect(result.records).toHaveLength(0);
    expect(result.exceptions.map((exception) => exception.code)).toEqual(expect.arrayContaining(['identifier-precision-risk', 'invalid-row']));
    expect(result.warnings.join('\n')).toContain('可能已丢失精度');
  });

  it('parses explicit direction columns and rejects ambiguous direction configuration', () => {
    const preview = table('银行', ['A', 'B', 'C', 'D'], [
      [cell('A2', 'B1'), cell('B2', '100.00'), cell('C2', '贷'), cell('D2', 'NO-1')],
      [cell('A3', 'B2'), cell('B3', '50.00'), cell('C3', '借'), cell('D3', '')],
    ]);
    const result = normalizeBankTransactions(preview, { columns: { id: 'A', amount: 'B', direction: 'C', invoiceNumber: 'D' } }, 'bank-source');
    expect(result.records.map((record) => [record.id, record.direction])).toEqual([['B1', 'credit'], ['B2', 'debit']]);
    expect(result.records[0]).toMatchObject({ invoiceNumber: 'NO1', source: { sourceId: 'bank-source', address: '银行!A2' } });
    expect(() => normalizeBankTransactions(preview, { columns: { amount: 'B' } }, 'bank-source')).toThrow(/exactly one/);
    expect(() => normalizeBankTransactions(preview, { columns: { amount: 'B', direction: 'C' }, direction: 'credit' }, 'bank-source')).toThrow(/exactly one/);
  });

  it('fails invalid dates and extra decimal places at the source row', () => {
    const preview = table('发票', ['A', 'B', 'C'], [[cell('A2', 'N1'), cell('B2', '1.001'), cell('C2', '2026-02-29')]]);
    const result = normalizeInvoices(preview, { columns: { invoiceNumber: 'A', amount: 'B', date: 'C' }, direction: 'credit' }, 'invoice-source');
    expect(result.records).toHaveLength(0);
    expect(result.exceptions[0]).toMatchObject({ code: 'invalid-row', severity: 'error' });
    expect(result.exceptions[0].sourceRefs[0]).toMatchObject({ sourceId: 'invoice-source', address: '发票!A2' });
  });

  it('scopes generated IDs and every source reference to the explicit source identity', () => {
    const preview = table('共享', ['A', 'B'], [[cell('A2', 'NO-1'), cell('B2', '10.00')]]);
    const mapping = { columns: { invoiceNumber: 'A', amount: 'B' }, direction: 'credit' } as const;
    const first = normalizeInvoices(preview, mapping, 'invoice-a').records[0];
    const second = normalizeInvoices(preview, mapping, 'invoice-b').records[0];
    expect(first.id).toBe('invoice:invoice-a:共享:A2');
    expect(second.id).toBe('invoice:invoice-b:共享:A2');
    expect(first.id).not.toBe(second.id);

    const bank = normalizeBankTransactions(preview, { columns: { amount: 'B' }, direction: 'debit' }, 'bank-a').records[0];
    const ledger = normalizeLedgerEntries(preview, { columns: { amount: 'B' }, direction: 'credit' }, 'ledger-a').records[0];
    expect(bank.id).toBe('bank:bank-a:共享:B2');
    expect(ledger.id).toBe('ledger:ledger-a:共享:B2');

    for (const [record, sourceId] of [
      [first, 'invoice-a'], [second, 'invoice-b'], [bank, 'bank-a'], [ledger, 'ledger-a'],
    ] as const) {
      expect(record.source.sourceId).toBe(sourceId);
      for (const source of Object.values(record.fieldSources ?? {})) expect(source.sourceId).toBe(sourceId);
    }
  });

  it('keeps explicit record IDs and their duplicate detection unchanged across sources', () => {
    const preview = table('共享', ['A', 'B', 'C'], [[cell('A2', 'SHARED'), cell('B2', 'NO-1'), cell('C2', '10.00')]]);
    const mapping = { columns: { id: 'A', invoiceNumber: 'B', amount: 'C' }, direction: 'credit' } as const;
    const first = normalizeInvoices(preview, mapping, 'invoice-a').records[0];
    const second = normalizeInvoices(preview, mapping, 'invoice-b').records[0];
    expect(first.id).toBe('SHARED');
    expect(second.id).toBe('SHARED');
    const result = reconcileFinance({ invoices: [first, second], bankTransactions: [] });
    expect(result.exceptions.some((exception) => exception.code === 'duplicate-record-id' && exception.recordIds.includes('SHARED'))).toBe(true);
  });

  it('retains unverified voucher rows while preserving the legacy postedEvidence shape', () => {
    const preview = table('凭证', ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'], [[
      cell('A2', 'V1'), cell('B2', '1'), cell('C2', '2026-01-15'), cell('D2', '1001'),
      cell('E2', '10.00'), cell('F2', '0.00'), cell('G2', 'POSTED-V1'), cell('H2', false),
    ]]);
    const columns = { voucherId: 'A', lineId: 'B', date: 'C', accountCode: 'D', debit: 'E', credit: 'F', postedEvidence: 'G' } as const;
    const legacy = normalizeVoucherLines(preview, { columns }, 'voucher-source');
    expect(legacy.records[0].postedEvidence).toBeDefined();
    expect(legacy.records[0]).not.toHaveProperty('postedEvidenceVerified');

    const unverified = normalizeVoucherLines(preview, { columns: { ...columns, verified: 'H' } }, 'voucher-source');
    expect(unverified.records[0]).toMatchObject({ postedEvidenceVerified: false });
    expect(unverified.exceptions).toEqual([]);

    preview.rows[0][6].value = '';
    const missing = normalizeVoucherLines(preview, { columns }, 'voucher-source');
    expect(missing.records[0]).toMatchObject({ postedEvidenceVerified: false });
    expect(missing.records[0]).not.toHaveProperty('postedEvidence');
    expect(missing.exceptions).toEqual([]);
  });
});
