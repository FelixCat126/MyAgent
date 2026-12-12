import { describe, expect, it } from 'vitest';
import type { TableCell, TablePreview } from '../documents/types';
import {
  normalizeBankTransactions,
  normalizeCounterparty,
  normalizeInvoiceNumber,
  normalizeInvoices,
  parseFinanceDate,
} from './normalize';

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
    });
    expect(result.records).toHaveLength(1);
    expect(result.records[0]).toMatchObject({
      invoiceNumber: 'NOAB001', amount: '1234.50', direction: 'credit',
      counterparty: '甲方公司', date: '2026-01-02',
      source: { sheet: '发票', cell: 'A2', address: '发票!A2' },
      fieldSources: {
        invoiceNumber: { address: '发票!A2' },
        amount: { address: '发票!B2' },
        counterparty: { address: '发票!C2' },
        date: { address: '发票!D2' },
      },
    });
    expect(result.exceptions).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'leading-zero-amount', recordIds: [result.records[0].id] }),
    ]));
  });

  it('warns on long text identifiers without truncating their leading zeroes', () => {
    const preview = table('发票', ['A', 'B'], [[cell('A2', '00012345678901234567890'), cell('B2', '10')]]);
    const result = normalizeInvoices(preview, { columns: { invoiceNumber: 'A', amount: 'B' }, direction: 'debit' });
    expect(result.records[0].invoiceNumber).toBe('00012345678901234567890');
    expect(result.warnings.join('\n')).toContain('长标识');
    expect(result.exceptions).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'identifier-precision-risk' })]));
  });

  it('excludes unsafe numeric identifiers instead of matching possibly rounded values', () => {
    const preview = table('发票', ['A', 'B'], [[cell('A2', 9007199254740992), cell('B2', '10.00')]]);
    const result = normalizeInvoices(preview, { columns: { invoiceNumber: 'A', amount: 'B' }, direction: 'debit' });
    expect(result.records).toHaveLength(0);
    expect(result.exceptions.map((exception) => exception.code)).toEqual(expect.arrayContaining(['identifier-precision-risk', 'invalid-row']));
    expect(result.warnings.join('\n')).toContain('可能已丢失精度');
  });

  it('parses explicit direction columns and rejects ambiguous direction configuration', () => {
    const preview = table('银行', ['A', 'B', 'C', 'D'], [
      [cell('A2', 'B1'), cell('B2', '100.00'), cell('C2', '贷'), cell('D2', 'NO-1')],
      [cell('A3', 'B2'), cell('B3', '50.00'), cell('C3', '借'), cell('D3', '')],
    ]);
    const result = normalizeBankTransactions(preview, { columns: { id: 'A', amount: 'B', direction: 'C', invoiceNumber: 'D' } });
    expect(result.records.map((record) => [record.id, record.direction])).toEqual([['B1', 'credit'], ['B2', 'debit']]);
    expect(result.records[0]).toMatchObject({ invoiceNumber: 'NO1', source: { address: '银行!A2' } });
    expect(() => normalizeBankTransactions(preview, { columns: { amount: 'B' } })).toThrow(/exactly one/);
    expect(() => normalizeBankTransactions(preview, { columns: { amount: 'B', direction: 'C' }, direction: 'credit' })).toThrow(/exactly one/);
  });

  it('fails invalid dates and extra decimal places at the source row', () => {
    const preview = table('发票', ['A', 'B', 'C'], [[cell('A2', 'N1'), cell('B2', '1.001'), cell('C2', '2026-02-29')]]);
    const result = normalizeInvoices(preview, { columns: { invoiceNumber: 'A', amount: 'B', date: 'C' }, direction: 'credit' });
    expect(result.records).toHaveLength(0);
    expect(result.exceptions[0]).toMatchObject({ code: 'invalid-row', severity: 'error' });
    expect(result.exceptions[0].sourceRefs[0].address).toBe('发票!A2');
  });
});
