import type {
  FinanceEngineCheckpoint,
  FinanceEngineInput,
  FinanceEngineSourceInput,
  FinanceSourceRevisionOperation,
} from '../src/engine-types';
import type { FinanceClosePolicy } from '../src/accounting-types';
import structuralCloseRule from '../rules/structural-close-policy.json';
import type { TableCell, TablePreview } from '../src/table';
import type { FinancePendingEvidence, FinanceSourceRef } from '../src/types';

function cell(sheet: string, address: string, value: TableCell['value']): TableCell {
  return { address: `${sheet}!${address}`, value };
}

function preview(
  sheet: string,
  range: string,
  columns: string[],
  rows: Array<Array<TableCell['value']>>,
): TablePreview {
  const tableRows = rows.map((values, rowIndex) => values.map((value, columnIndex) => {
    const column = columns[columnIndex];
    return cell(sheet, `${column}${rowIndex + 1}`, value);
  }));
  return {
    sheet,
    range,
    columns,
    rows: tableRows,
    totalRows: tableRows.length,
    truncated: false,
    warnings: [],
  };
}

function columnLetters(count: number): string[] {
  return Array.from({ length: count }, (_, index) => {
    let value = index + 1;
    let result = '';
    while (value > 0) {
      result = String.fromCharCode(65 + ((value - 1) % 26)) + result;
      value = Math.floor((value - 1) / 26);
    }
    return result;
  });
}

const INVOICE_COLUMNS = columnLetters(23);
const BANK_COLUMNS = columnLetters(12);

function evidenceRef(sourceId: string, sheet: string, column: string, field: FinanceSourceRef['field']): FinanceSourceRef {
  return { sourceId, sheet, cell: `${column}3`, address: `${sheet}!${column}3`, field };
}

/** Real cells in invoice row 3 (three slots) or bank row 3 (one slot). */
export function financeEvidence(
  sourceId: 'invoice-source' | 'bank-source',
  id: string,
  reference: string,
  amount: string,
  direction: 'debit' | 'credit',
  date = '2026-01-31',
  slot = 0,
): FinancePendingEvidence {
  const invoice = sourceId === 'invoice-source';
  const sheet = invoice ? '发票' : '银行';
  const columns = invoice ? INVOICE_COLUMNS : BANK_COLUMNS;
  const start = (invoice ? 5 : 6) + slot * 6;
  const selected = columns.slice(start, start + 6);
  if (selected.length !== 6) throw new Error('fixture evidence slot is outside the authorized table');
  const refs = {
    evidenceId: evidenceRef(sourceId, sheet, selected[0]!, 'evidenceId'),
    reference: evidenceRef(sourceId, sheet, selected[1]!, 'reference'),
    amount: evidenceRef(sourceId, sheet, selected[2]!, 'amount'),
    direction: evidenceRef(sourceId, sheet, selected[3]!, 'direction'),
    date: evidenceRef(sourceId, sheet, selected[4]!, 'date'),
    verified: evidenceRef(sourceId, sheet, selected[5]!, 'verified'),
  };
  return {
    evidenceId: id, reference, amount, direction, date, verified: true,
    source: refs.evidenceId, fieldSources: refs,
  };
}

function invoiceEvidenceCells(): TableCell['value'][] {
  return [
    'EVID-I2-PRIMARY', 'REF-I2-PRIMARY', '9.99', '贷', '2026-01-31', true,
    'EVID-I2-SECONDARY', 'REF-I2-SECONDARY', '1.00', '贷', '2026-01-31', true,
    'EVID-I2-EXCESS', 'REF-I2-EXCESS', '10.00', '贷', '2026-01-31', true,
  ];
}

function bankEvidenceCells(): TableCell['value'][] {
  return ['EVID-B2-PRIMARY', 'REF-B2-PRIMARY', '1000.00', '贷', '2026-01-31', true];
}

export interface FinanceFixtureOptions {
  strongReference?: boolean;
  bankAmount?: string;
}

export function financeSources(options: FinanceFixtureOptions = {}): FinanceEngineSourceInput[] {
  const strongReference = options.strongReference ?? true;
  const bankAmount = options.bankAmount ?? '60.00';
  return [
    {
      id: 'invoice-source',
      kind: 'invoice',
      name: '发票台账.xlsx',
      path: '/host-only/发票台账.xlsx',
      sheet: '发票',
      range: 'A1:W3',
      hasHeader: true,
      mapping: {
        columns: { id: 'A', invoiceNumber: 'B', amount: 'C', counterparty: 'D', date: 'E' },
        direction: 'credit',
      },
      provenance: {
        originalPath: '/host-only/发票台账.xlsx',
        snapshotPath: '/host-only/snapshots/invoice.xlsx',
        size: 1234,
        sha256: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      },
      table: preview('发票', 'A1:W3', INVOICE_COLUMNS, [
        ['记录ID', '发票号', '金额', '对手方', '日期', ...Array(18).fill('')],
        ['I1', 'NO-1', '100.00', '甲', '2026-01-10', ...Array(18).fill('')],
        ['I2', 'NO-2', '9.99', '乙', '2026-01-11', ...invoiceEvidenceCells()],
      ]),
    },
    {
      id: 'bank-source',
      kind: 'bank',
      name: '银行流水.xlsx',
      path: '/host-only/银行流水.xlsx',
      provenance: {
        originalPath: '/host-only/银行流水.xlsx',
        snapshotPath: '/host-only/snapshots/bank.xlsx',
        size: 1235,
        sha256: '1123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      },
      sheet: '银行',
      range: 'A1:L3',
      hasHeader: true,
      mapping: {
        columns: { id: 'A', amount: 'B', invoiceNumber: 'C', counterparty: 'D', direction: 'E', date: 'F' },
      },
      table: preview('银行', 'A1:L3', BANK_COLUMNS, [
        ['流水ID', '金额', '发票号', '对手方', '方向', '日期', ...Array(6).fill('')],
        ['B1', bankAmount, strongReference ? 'NO1' : '', '甲', '贷', '2026-01-12', ...Array(6).fill('')],
        ['B2', '4000.00', '', '乙', '贷', '2026-01-13', ...bankEvidenceCells()],
      ]),
    },
    {
      id: 'ledger-source',
      kind: 'ledger',
      name: '明细账.xlsx',
      path: '/host-only/明细账.xlsx',
      provenance: {
        originalPath: '/host-only/明细账.xlsx',
        snapshotPath: '/host-only/snapshots/ledger.xlsx',
        size: 1236,
        sha256: '2123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      },
      sheet: '账簿',
      range: 'A1:C3',
      hasHeader: true,
      mapping: {
        columns: { id: 'A', amount: 'B', invoiceId: 'C' },
        direction: 'credit',
      },
      table: preview('账簿', 'A1:C3', ['A', 'B', 'C'], [
        ['分录ID', '金额', '发票ID'],
        ['L1', bankAmount, 'I1'],
        ['L2', '20.00', ''],
      ]),
    },
  ];
}

export const financeClosePolicy = structuralCloseRule.closePolicy as FinanceClosePolicy;

function closeSource(
  id: string, kind: 'accounts' | 'opening-balances' | 'vouchers' | 'fixed-assets' | 'fixed-asset-events' | 'prior-period-income' | 'prior-period-cash-flow', name: string, sheet: string,
  range: string, mapping: FinanceEngineSourceInput['mapping'], table: TablePreview,
): FinanceEngineSourceInput {
  const path = `/host-only/${name}.xlsx`;
  return {
    id, kind, name, path, sheet, range, hasHeader: true, mapping, table,
    provenance: {
      originalPath: path, snapshotPath: `/host-only/snapshots/${id}.xlsx`, size: 2048,
      sha256: '3123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    },
  };
}

export function financeCloseSources(): FinanceEngineSourceInput[] {
  return [
    ...financeSources(),
    closeSource('accounts-source', 'accounts', '科目', '科目', 'A1:E7', {
      columns: { accountCode: 'A', accountName: 'B', accountCategory: 'C', normalDirection: 'D', auxiliary: 'E' },
    }, preview('科目', 'A1:E7', ['A', 'B', 'C', 'D', 'E'], [
      ['科目代码', '科目名称', '类别', '正常方向', '辅助核算'],
      ['1001', '库存现金', 'asset', 'debit', 'cash'],
      ['1122', '应收账款', 'asset', 'debit', 'receivable'],
      ['2202', '应付账款', 'liability', 'credit', 'payable'],
      ['4001', '实收资本', 'equity', 'credit', 'none'],
      ['6001', '主营业务收入', 'income', 'credit', 'none'],
      ['6601', '期间费用', 'expense', 'debit', 'none'],
    ])),
    closeSource('opening-balances-source', 'opening-balances', '期初', '期初', 'A1:F7', {
      columns: { accountCode: 'A', debit: 'B', credit: 'C', counterparty: 'D', documentId: 'E', dueOn: 'F' },
    }, preview('期初', 'A1:F7', ['A', 'B', 'C', 'D', 'E', 'F'], [
      ['科目代码', '借方', '贷方', '对手方', '单据', '到期日'],
      ['1001', '1000.00', '0.00', '', '', ''],
      ['1122', '200.00', '0.00', '客户甲', 'INV-OPEN', '2026-01-20'],
      ['2202', '0.00', '300.00', '供应商乙', 'AP-OPEN', '2026-01-15'],
      ['4001', '0.00', '900.00', '', '', ''],
      ['6001', '0.00', '0.00', '', '', ''],
      ['6601', '0.00', '0.00', '', '', ''],
    ])),
    closeSource('vouchers-source', 'vouchers', '凭证', '凭证', 'A1:K11', {
      columns: {
        voucherId: 'A', lineId: 'B', date: 'C', accountCode: 'D', debit: 'E', credit: 'F',
        counterparty: 'G', documentId: 'H', dueOn: 'I', cashFlowItem: 'J', postedEvidence: 'K',
      },
    }, preview('凭证', 'A1:K11', ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K'], [
      ['凭证ID', '行ID', '日期', '科目代码', '借方', '贷方', '对手方', '单据', '到期日', '现金流', '过账证据'],
      ['V1', '1', '2026-01-05', '1122', '300.00', '0.00', '客户甲', 'INV-002', '2026-02-15', '', 'POSTED-V1-1'],
      ['V1', '2', '2026-01-05', '6001', '0.00', '300.00', '', '', '', '', 'POSTED-V1-2'],
      ['V2', '1', '2026-01-10', '1001', '120.00', '0.00', '', '', '', 'CF-RECEIPT', 'POSTED-V2-1'],
      ['V2', '2', '2026-01-10', '1122', '0.00', '120.00', '客户甲', 'INV-002', '2026-02-15', '', 'POSTED-V2-2'],
      ['V3', '1', '2026-01-12', '6601', '80.00', '0.00', '', '', '', '', 'POSTED-V3-1'],
      ['V3', '2', '2026-01-12', '1001', '0.00', '80.00', '', '', '', 'CF-EXPENSE', 'POSTED-V3-2'],
      ['V4', '1', '2026-01-18', '6601', '50.00', '0.00', '', '', '', '', 'POSTED-V4-1'],
      ['V4', '2', '2026-01-18', '2202', '0.00', '50.00', '供应商乙', 'AP-002', '2026-02-20', '', 'POSTED-V4-2'],
      ['V5', '1', '2026-01-25', '2202', '30.00', '0.00', '供应商乙', 'AP-002', '2026-02-20', '', 'POSTED-V5-1'],
      ['V5', '2', '2026-01-25', '1001', '0.00', '30.00', '', '', '', 'CF-SUPPLIER', 'POSTED-V5-2'],
    ])),
  ];
}

export function financeCloseRunInput(): FinanceEngineInput & { sources: FinanceEngineSourceInput[] } {
  return {
    operation: 'run', requestId: 'finance-close-request-v1', title: 'TEST-ONLY 财务期末结账',
    revision: 1, period: { id: '2026-01', start: '2026-01-01', end: '2026-01-31' },
    closePolicy: structuredClone(financeClosePolicy), sources: financeCloseSources(),
  };
}

export function financePriorPeriodCloseRunInput(): FinanceEngineInput & { sources: FinanceEngineSourceInput[] } {
  const input = financeCloseRunInput();
  const itemValues: Record<string, string> = {
    'operating-revenue': '1000.00', 'operating-cost': '600.00', 'taxes-and-surcharges': '0.00',
    'selling-expenses': '0.00', 'admin-expenses': '100.00', 'rd-expenses': '0.00', 'financial-expenses': '0.00',
    'other-income': '0.00', 'investment-income': '0.00', 'non-operating-income': '0.00',
    'non-operating-expense': '0.00', 'income-tax-expense': '0.00',
  };
  const priorRef = (sourceId: string, sheet: string, index: number) => ({
    sourceId, sheet, cell: `B${index + 2}`, address: `${sheet}!B${index + 2}`,
  });
  const incomeItems = Object.entries(itemValues).map(([item, amount], index) => ({ item, amount, source: priorRef('PRIOR-INCOME', '比较期损益', index) }));
  const priorCashAmounts: Record<string, string> = { 'CF-RECEIPT': '100.00', 'CF-EXPENSE': '30.00', 'CF-SUPPLIER': '20.00', 'CF-REFUND': '0.00' };
  const cashItems = input.closePolicy!.cashFlowItems.map((item, index) => ({
    code: item.code, amount: priorCashAmounts[item.code] ?? '0.00', source: priorRef('PRIOR-CASH', '比较期现金流', index),
  }));
  input.priorPeriodActivity = {
    period: { id: '2025-01', start: '2025-01-01', end: '2025-01-31' },
    source: incomeItems[0]!.source,
    incomeItems, cashFlowItems: cashItems,
  };
  input.closePolicy = {
    ...structuredClone(input.closePolicy)!, taxonomy: 'prc-general-v1', currentEarningsItem: 'retained-earnings',
    statementMappings: input.closePolicy!.statementMappings.map((mapping) => ({
      ...mapping,
      item: ({ '1001': 'monetary-funds', '1122': 'accounts-receivable', '2202': 'accounts-payable', '4001': 'paid-in-capital', '6001': 'operating-revenue', '6601': 'admin-expenses' } as Record<string, string>)[mapping.accountCode] ?? mapping.item,
    })),
    cashFlowItems: input.closePolicy!.cashFlowItems.map((item) => ({ ...item, category: 'operating' as const })),
  };
  input.sources.push(
    closeSource('PRIOR-INCOME', 'prior-period-income', '比较期损益', '比较期损益', `A1:B${incomeItems.length + 1}`, {
      columns: { item: 'A', amount: 'B' },
    }, preview('比较期损益', `A1:B${incomeItems.length + 1}`, ['A', 'B'], [
      ['item', 'amount'], ...incomeItems.map((item) => [item.item, item.amount]),
    ])),
    closeSource('PRIOR-CASH', 'prior-period-cash-flow', '比较期现金流', '比较期现金流', `A1:B${cashItems.length + 1}`, {
      columns: { code: 'A', amount: 'B' },
    }, preview('比较期现金流', `A1:B${cashItems.length + 1}`, ['A', 'B'], [
      ['code', 'amount'], ...cashItems.map((item) => [item.code, item.amount]),
    ])),
  );
  return input;
}

export function financeFixedCloseRunInput(): FinanceEngineInput & { sources: FinanceEngineSourceInput[] } {
  const input = financeCloseRunInput();
  input.requestId = 'finance-fixed-close-request-v1';
  input.title = 'TEST-ONLY 固定资产折旧处置与总账勾稽';
  const accounts = input.sources.find((source) => source.kind === 'accounts')!;
  accounts.range = 'A1:E9';
  accounts.table = preview('科目', accounts.range, ['A', 'B', 'C', 'D', 'E'], [
    ['科目代码', '科目名称', '类别', '正常方向', '辅助核算'],
    ['1001', '库存现金', 'asset', 'debit', 'cash'],
    ['1122', '应收账款', 'asset', 'debit', 'receivable'],
    ['1601', '固定资产', 'asset', 'debit', 'none'],
    ['1602', '累计折旧', 'asset', 'debit', 'none'],
    ['2202', '应付账款', 'liability', 'credit', 'payable'],
    ['4001', '实收资本', 'equity', 'credit', 'none'],
    ['6001', '主营业务收入', 'income', 'credit', 'none'],
    ['6601', '期间费用', 'expense', 'debit', 'none'],
  ]);
  const openings = input.sources.find((source) => source.kind === 'opening-balances')!;
  openings.range = 'A1:F9';
  openings.table = preview('期初', openings.range, ['A', 'B', 'C', 'D', 'E', 'F'], [
    ['科目代码', '借方', '贷方', '对手方', '单据', '到期日'],
    ['1001', '1000.00', '0.00', '', '', ''],
    ['1122', '200.00', '0.00', '客户甲', 'INV-OPEN', '2026-01-20'],
    ['1601', '1200.00', '0.00', '', '', ''],
    ['1602', '0.00', '200.00', '', '', ''],
    ['2202', '0.00', '300.00', '供应商乙', 'AP-OPEN', '2026-01-15'],
    ['4001', '0.00', '1900.00', '', '', ''],
    ['6001', '0.00', '0.00', '', '', ''],
    ['6601', '0.00', '0.00', '', '', ''],
  ]);
  const vouchers = input.sources.find((source) => source.kind === 'vouchers')!;
  vouchers.range = 'A1:K19';
  const originalRows = vouchers.table!.rows.map((row) => row.map((tableCell) => tableCell.value));
  const voucherRows = [
    ...originalRows,
    ['FA-ADD', '1', '2026-01-15', '1601', '300.00', '0.00', '', '', '', '', 'POSTED-FA-ADD-1'],
    ['FA-ADD', '2', '2026-01-15', '1001', '0.00', '300.00', '', '', '', 'CF-SUPPLIER', 'POSTED-FA-ADD-2'],
    ['FA-DEP', '1', '2026-01-31', '6601', '10.00', '0.00', '', '', '', '', 'POSTED-FA-DEP-1'],
    ['FA-DEP', '2', '2026-01-31', '1602', '0.00', '10.00', '', '', '', '', 'POSTED-FA-DEP-2'],
    ['FA-DISP', '1', '2026-01-20', '1602', '40.00', '0.00', '', '', '', '', 'POSTED-FA-DISP-1'],
    ['FA-DISP', '2', '2026-01-20', '1001', '180.00', '0.00', '', '', '', 'CF-RECEIPT', 'POSTED-FA-DISP-2'],
    ['FA-DISP', '3', '2026-01-20', '6601', '20.00', '0.00', '', '', '', '', 'POSTED-FA-DISP-3'],
    ['FA-DISP', '4', '2026-01-20', '1601', '0.00', '240.00', '', '', '', '', 'POSTED-FA-DISP-4'],
  ];
  vouchers.table = preview('凭证', vouchers.range, ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K'], voucherRows);
  input.sources.push(
    closeSource('fixed-assets-source', 'fixed-assets', '固定资产卡片', '固定资产卡片', 'A1:N2', {
      columns: {
        assetId: 'A', originalCost: 'B', residualValue: 'C', inServiceMonth: 'D', usefulLifeYears: 'E',
        openingAccumulatedDepreciation: 'F', openingNetBookValue: 'G', depreciationMethod: 'H',
        depreciationRounding: 'I', additionConvention: 'J', disposalConvention: 'K', finalPeriodConvention: 'L',
        fixedAssetAccountCode: 'M', accumulatedDepreciationAccountCode: 'N',
      },
    }, preview('固定资产卡片', 'A1:N2', columnLetters(14), [
      ['资产ID', '期初原值', '残值', '启用月', '年限', '期初累计折旧', '期初净值', '方法', '舍入', '新增约定', '处置约定', '最终期', '固定资产科目', '累计折旧科目'],
      ['FA-1', '1200.00', '0.00', '2020-01', '10', '200.00', '1000.00', 'straight-line-monthly', 'half-up-fen', 'next-month', 'after-current-depreciation', 'remaining-balance', '1601', '1602'],
    ])),
    closeSource('fixed-asset-events-source', 'fixed-asset-events', '固定资产追加处置', '追加处置', 'A1:H3', {
      columns: {
        eventId: 'A', assetId: 'B', eventKind: 'C', date: 'D', additionAmount: 'E', disposalCost: 'F',
        disposalAccumulatedDepreciation: 'G', disposalProceeds: 'H',
      },
    }, preview('追加处置', 'A1:H3', columnLetters(8), [
      ['记录ID', '资产ID', '类型', '日期', '本期新增', '处置原值', '累计折旧转出', '处置收入'],
      ['FA-ADD-EVENT', 'FA-1', 'addition', '2026-01-15', '300.00', '0.00', '0.00', '0.00'],
      ['FA-DISP-EVENT', 'FA-1', 'disposal', '2026-01-20', '0.00', '240.00', '40.00', '180.00'],
    ])),
  );
  return input;
}

export function financeRunInput(options: FinanceFixtureOptions = {}): FinanceEngineInput {
  return {
    operation: 'run',
    requestId: 'finance-request-v1',
    title: '独立包测试对账',
    revision: 1,
    period: { id: '2026-01', start: '2026-01-01', end: '2026-01-31' },
    sources: financeSources(options),
  };
}

export function financeChangedSource(
  previous: FinanceEngineCheckpoint,
  sourceId: string,
  newSha256 = 'a'.repeat(64),
): FinanceEngineSourceInput {
  const source = structuredClone(previous.sources.find((item) => item.id === sourceId)) as FinanceEngineSourceInput & { normalized?: unknown };
  if (!source) throw new Error(`Missing fixture source ${sourceId}`);
  delete source.normalized;
  source.provenance = {
    ...source.provenance,
    sha256: newSha256,
    snapshotPath: `/host-only/snapshots/${sourceId}-source-revision.xlsx`,
    size: (source.provenance?.size ?? 0) + 1,
  };
  return source;
}

export function financeAddedLedgerSource(id = 'ledger-extra', sha256 = 'b'.repeat(64)): FinanceEngineSourceInput {
  const source = structuredClone(financeSources()[2]!);
  source.id = id;
  source.name = `${id}.xlsx`;
  source.path = `/host-only/${id}.xlsx`;
  source.range = 'A1:C1';
  source.table = {
    ...source.table!,
    range: source.range,
    rows: source.table!.rows.slice(0, 1),
    totalRows: 1,
  };
  source.provenance = {
    originalPath: source.path,
    snapshotPath: `/host-only/snapshots/${id}.xlsx`,
    size: 2000,
    sha256,
  };
  return source;
}

export function financeSourceRevisionInput(
  previous: FinanceEngineCheckpoint,
  changes: Array<{ operation: FinanceSourceRevisionOperation; source: FinanceEngineSourceInput }>,
): FinanceEngineInput {
  return {
    operation: 'revise',
    action: 'revise-sources',
    requestId: `${previous.lineageId}-sources-v${previous.revision + 1}`,
    revision: previous.revision + 1,
    sources: changes.map(({ source }) => structuredClone(source)),
    sourceRevisions: changes.map(({ operation, source }) => ({
      operation,
      sourceId: source.id,
      ...(operation === 'replace' ? {
        expectedPreviousSha256: previous.sources.find((item) => item.id === source.id)?.provenance?.sha256,
      } : {}),
      newSha256: source.provenance!.sha256!,
      reason: 'TEST-ONLY 对照新授权原件完整替换或新增来源',
      reviewer: 'SOURCE-REVIEWER',
      reviewedAt: '2026-02-01T00:00:00Z',
    })),
  };
}
