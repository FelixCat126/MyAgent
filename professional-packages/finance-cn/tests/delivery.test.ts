import { describe, expect, it } from 'vitest';
import { financeWorkbookSpec, rowsOrNotProvided } from '../src/delivery';
import { runFinanceEngine } from '../src/engine';
import type { FinanceSourceAudit, FinanceWorkbookCell, FinanceWorkbookSheet } from '../src/engine-types';
import type { InvoiceRecord, ReconciliationResult } from '../src/types';
import { financeFixedCloseRunInput, financeRunInput } from './fixtures';

function invoice(sourceId: string): InvoiceRecord {
  return {
    id: `invoice:${sourceId}:共享:A2`,
    invoiceNumber: 'NO-1',
    amount: '10.00',
    direction: 'credit',
    source: { sourceId, sheet: '共享', cell: 'A2', address: '共享!A2' },
  };
}

function result(invoices: InvoiceRecord[]): ReconciliationResult {
  return {
    invoices,
    bankTransactions: [],
    ledgerEntries: [],
    groups: [],
    allocations: [],
    ledgerAttachments: [],
    exceptions: [],
    summary: {
      invoiceCount: invoices.length,
      bankTransactionCount: 0,
      ledgerEntryCount: 0,
      matchGroupCount: 0,
      allocationGroupCount: 0,
      groupOnlyCount: 0,
      invoiceTotal: '20.00',
      bankTransactionTotal: '0.00',
      matchedAmount: '0.00',
      groupOnlyAmount: '0.00',
      unmatchedInvoiceAmount: '20.00',
      unmatchedBankTransactionAmount: '0.00',
      partialInvoiceAmount: '0.00',
      excessBankTransactionAmount: '0.00',
      exceptionCount: 0,
    },
  };
}

function expectEmptyState(sheets: FinanceWorkbookSheet[], name: string): void {
  const sheet = sheets.find((item) => item.name === name);
  expect(sheet, `缺少工作表 ${name}`).toBeDefined();
  const emptyRow: FinanceWorkbookCell[] = ['无记录/not-provided', ...sheet!.columns.slice(1).map(() => '—')];
  const expectedRows = sheet!.columns.length > 12
    ? [[`工作表：${name}（续表标识）`, ...sheet!.columns.slice(1).map(() => '—')], emptyRow]
    : [emptyRow];
  expect(sheet!.rows, name).toEqual(expectedRows);
  expect(sheet!.rows.every((row) => row.length === sheet!.columns.length), name).toBe(true);
}

function expectPrintableRows(sheets: FinanceWorkbookSheet[]): void {
  for (const sheet of sheets) {
    expect(sheet.rows.length, sheet.name).toBeGreaterThan(0);
    expect(sheet.rows.every((row) => row.length === sheet.columns.length), sheet.name).toBe(true);
    if (sheet.columns.length > 12) {
      expect(sheet.rows[0], sheet.name).toEqual([`工作表：${sheet.name}（续表标识）`, ...sheet.columns.slice(1).map(() => '—')]);
    }
  }
}

function headerOnlyRunInput() {
  const input = financeRunInput();
  input.sources = input.sources!.slice(0, 2);
  for (const source of input.sources) {
    source.table!.rows = source.table!.rows.slice(0, 1);
    source.table!.totalRows = 1;
  }
  return input;
}

describe('financeCn delivery source identity', () => {
  it('attributes hashes only by the record sourceId when kind and Sheet!Cell are identical', () => {
    const first = invoice('invoice-a');
    const second = invoice('invoice-b');
    const firstHash = 'a'.repeat(64);
    const secondHash = 'b'.repeat(64);
    const sources: FinanceSourceAudit[] = [
      {
        id: 'invoice-a', kind: 'invoice', name: '甲.xlsx', sheet: '共享', range: 'A1:B2', hasHeader: true,
        mapping: { columns: { invoiceNumber: 'A', amount: 'B' }, direction: 'credit' },
        recordCount: 1, warnings: [], provenance: { sha256: firstHash },
      },
      {
        id: 'invoice-b', kind: 'invoice', name: '乙.xlsx', sheet: '共享', range: 'A1:B2', hasHeader: true,
        mapping: { columns: { invoiceNumber: 'A', amount: 'B' }, direction: 'credit' },
        recordCount: 1, warnings: [], provenance: { sha256: secondHash },
      },
    ];

    const workbook = financeWorkbookSpec(result([first, second]), sources);
    const details = workbook.sheets.find((sheet) => sheet.name === '明细');
    const firstRow = details?.rows.find((row) => row[1] === first.id);
    const secondRow = details?.rows.find((row) => row[1] === second.id);
    expect(firstRow?.[10]).toBe(`甲.xlsx:${firstHash}`);
    expect(secondRow?.[10]).toBe(`乙.xlsx:${secondHash}`);
  });

  it('returns non-empty rows unchanged and creates only bounded empty-state rows', () => {
    const rows: FinanceWorkbookCell[][] = [['FA-1', '1200.00'], ['FA-2', '2000.00']];
    expect(rowsOrNotProvided(rows, 2)).toBe(rows);
    expect(rowsOrNotProvided([], 4)).toEqual([['无记录/not-provided', '—', '—', '—']]);
  });

  it('shows empty states on every horizontal segment of deferred and pending-action sheets', () => {
    const first = runFinanceEngine(financeRunInput());
    const sheets = first.output.result.report.workbook.sheets;
    expectEmptyState(sheets, '期间外记录');
    expectEmptyState(sheets, '未决处理链');
    expect(sheets.find((sheet) => sheet.name === '期间外记录')?.columns).toEqual(['类型', '记录ID', '日期', '金额', '原因', '来源']);
    expect(sheets.find((sheet) => sheet.name === '未决处理链')?.columns).toEqual([
      '处理ID', 'revision', '期末项ID', '类型', '金额', '未决原因', '责任人', '期限', '处理日期', '复核人', '复核时间', '来源ID',
      '来源单元格', '证据ID', '证据reference', '证据金额', '证据方向', '证据日期', '已核验', '清零状态', '证据字段来源JSON', '冲回原记录', '被冲回记录', '说明',
    ]);
    expectPrintableRows(sheets);
  });

  it('covers every empty array in ordinary and sensitive delivery workbooks', () => {
    const first = runFinanceEngine(headerOnlyRunInput());
    expect(first.output.result.issues).toEqual([]);
    const sheets = first.output.result.report.workbook.sheets;
    for (const name of ['匹配组', '分摊', '异常', '记录余额', '期末未决', '期间外记录', '未决处置状态', '未决处理链', '明细']) {
      expectEmptyState(sheets, name);
    }
    expectPrintableRows(sheets);

    const sensitive = runFinanceEngine({
      operation: 'deliver', requestId: first.output.result.requestId, revision: 1, action: 'deliver-sensitive-results',
      delivery: { generationId: 'empty-sensitive', mode: 'draft', scope: 'sensitive-detail', sensitiveAuthorization: { detailGranted: true, scopeGranted: true } },
    }, first.checkpoint);
    const sensitiveSheets = sensitive.output.delivery!.workbook.sheets;
    expectEmptyState(sensitiveSheets, '复核状态');
    expectPrintableRows(sensitiveSheets);

    const ordinary = runFinanceEngine({
      operation: 'deliver', requestId: first.output.result.requestId, revision: 1,
      delivery: { generationId: 'empty-redacted', mode: 'draft', scope: 'redacted-summary' },
    }, sensitive.checkpoint);
    const ordinarySheets = ordinary.output.delivery!.workbook.sheets;
    expectEmptyState(ordinarySheets, '匿名问题聚合');
    expectPrintableRows(ordinarySheets);
  });

  it('covers empty fixed-asset workpapers and keeps wide-sheet continuation context', () => {
    const input = financeFixedCloseRunInput();
    for (const source of input.sources.filter((item) => item.kind === 'fixed-assets' || item.kind === 'fixed-asset-events')) {
      source.table!.rows = source.table!.rows.slice(0, 1);
      source.table!.totalRows = 1;
    }
    const first = runFinanceEngine(input);
    expect(first.output.result.accountingClose?.fixedAssets?.assets).toEqual([]);
    expect(first.output.result.accountingClose?.fixedAssets?.accountReconciliations).toEqual([]);
    const sheets = first.output.result.report.workbook.sheets;
    expectEmptyState(sheets, '固定资产折旧处置');
    expectEmptyState(sheets, '固定资产总账勾稽');
    expectPrintableRows(sheets);
  });

  it('marks numeric-to-text boundaries for print without changing any business cell', () => {
    const first = runFinanceEngine(financeFixedCloseRunInput());
    const result = first.output.result;
    const aging = result.report.workbook.sheets.find((sheet) => sheet.name === '账龄汇总')!;
    expect(aging.stringAmountColumns).toEqual(expect.arrayContaining([1, 2, 3, 4, 5, 6]));
    expect(aging.rows).toEqual(result.accountingClose!.agingBuckets.map((row) => [
      row.auxiliary, row.bucketIndex, row.minDays, row.maxDays ?? '以上', row.debit, row.credit, row.amount, row.direction, row.itemCount,
    ]));
    expect(result.report.workbook.sheets.find((sheet) => sheet.name === '来源')?.stringAmountColumns).toContain(6);

    const sensitive = runFinanceEngine({
      operation: 'deliver', requestId: result.requestId, revision: 1, action: 'deliver-sensitive-results',
      delivery: { generationId: 'numeric-text-sensitive', mode: 'draft', scope: 'sensitive-detail', sensitiveAuthorization: { detailGranted: true, scopeGranted: true } },
    }, first.checkpoint);
    const review = sensitive.output.delivery!.workbook.sheets.find((sheet) => sheet.name === '复核状态')!;
    expect(review.stringAmountColumns).toContain(1);
    expect(review.rows).toEqual(sensitive.output.result.issues.map((issue) => [
      issue.id, issue.revision, issue.code, issue.resolution, issue.status, issue.sourceRefs.map((source) => `${source.sourceId}:${source.address}`).join('；'),
    ]));
  });
});
