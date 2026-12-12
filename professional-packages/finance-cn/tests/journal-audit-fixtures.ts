import type { FinanceEngineSourceInput } from '../src/engine-types';
import type { TableCell, TablePreview } from '../src/table';
import type { JournalAuditSourceKind } from '../src/journalAudit/normalize';

type CellValue = TableCell['value'];

export const JOURNAL_SHEET = '凭证';
export const JOURNAL_COLUMNS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
export const JOURNAL_HEADER: CellValue[] = ['凭证号', '行号', '日期', '科目编码', '科目名称', '摘要', '借方', '贷方'];
export const JOURNAL_MAPPING = {
  voucherId: 'A', lineId: 'B', date: 'C', accountCode: 'D', accountName: 'E', summary: 'F', debit: 'G', credit: 'H',
};

/** One debit/credit voucher line; the unused side is left blank like a real journal export. */
export function line(
  voucherId: string, lineId: string, date: string, accountCode: string, accountName: string,
  debit: CellValue = '', credit: CellValue = '', summary = '',
): CellValue[] {
  return [voucherId, lineId, date, accountCode, accountName, summary, debit, credit];
}

function preview(sheet: string, columns: string[], rows: CellValue[][]): TablePreview {
  return {
    sheet,
    range: `A1:${columns[columns.length - 1]}${rows.length}`,
    columns,
    rows: rows.map((row, rowIndex) => row.map((value, columnIndex) => ({ address: `${columns[columnIndex]}${rowIndex + 1}`, value }))),
    totalRows: rows.length,
    truncated: false,
    warnings: [],
  };
}

export interface AuditSourceSpec {
  id: string;
  kind: JournalAuditSourceKind;
  name?: string;
  sheet?: string;
  columns?: string[];
  mapping: Record<string, string>;
  rows: CellValue[][];
  header?: boolean;
  sha256?: string;
}

export function auditSource(spec: AuditSourceSpec): FinanceEngineSourceInput {
  const sheet = spec.sheet ?? (spec.kind === 'vouchers' ? JOURNAL_SHEET : spec.kind === 'accounts' ? '科目' : '期初');
  const columns = spec.columns ?? JOURNAL_COLUMNS;
  const path = `/host-only/${spec.id}.xlsx`;
  const digit = spec.id.length % 10;
  return {
    id: spec.id,
    kind: spec.kind,
    name: `${spec.id}.xlsx`,
    path,
    sheet,
    range: `A1:${columns[columns.length - 1]}${spec.rows.length}`,
    hasHeader: spec.header ?? true,
    mapping: { columns: spec.mapping } as FinanceEngineSourceInput['mapping'],
    table: preview(sheet, columns, spec.rows),
    provenance: {
      originalPath: path,
      snapshotPath: `/host-only/snapshots/${spec.id}.xlsx`,
      size: 2048,
      sha256: spec.sha256 ?? `${digit}`.repeat(64),
    },
  };
}

/** Voucher lines already carrying header row semantics; pass rows without the header. */
export function vouchers(rows: CellValue[][], options: Partial<AuditSourceSpec> = {}): FinanceEngineSourceInput {
  return auditSource({ id: 'vouchers', kind: 'vouchers', mapping: JOURNAL_MAPPING, rows: [JOURNAL_HEADER, ...rows], ...options });
}

export const CHART_COLUMNS = ['A', 'B', 'C', 'D'];
export const CHART_MAPPING = { accountCode: 'A', accountName: 'B', accountCategory: 'C', normalDirection: 'D' };

export const STANDARD_CHART: CellValue[][] = [
  ['科目编码', '科目名称', '类别', '方向'],
  ['1001', '库存现金', 'asset', 'debit'],
  ['1002', '银行存款', 'asset', 'debit'],
  ['1122', '应收账款', 'asset', 'debit'],
  ['1231', '坏账准备', 'asset', 'credit'],
  ['1403', '原材料', 'asset', 'debit'],
  ['1601', '固定资产', 'asset', 'debit'],
  ['1602', '累计折旧', 'asset', 'credit'],
  ['1606', '固定资产清理', 'asset', 'debit'],
  ['2202', '应付账款', 'liability', 'credit'],
  ['2221', '应交税费', 'liability', 'credit'],
  ['222101', '应交增值税', 'liability', 'credit'],
  ['22210105', '销项税额', 'liability', 'credit'],
  ['4001', '实收资本', 'equity', 'credit'],
  ['4103', '本年利润', 'equity', 'credit'],
  ['4104', '利润分配', 'equity', 'credit'],
  ['6001', '主营业务收入', 'income', 'credit'],
  ['6401', '主营业务成本', 'expense', 'debit'],
  ['6601', '管理费用', 'expense', 'debit'],
  ['6602', '销售费用', 'expense', 'debit'],
  ['6701', '信用减值损失', 'expense', 'debit'],
];

export function chart(rows: CellValue[][] = STANDARD_CHART): FinanceEngineSourceInput {
  return auditSource({ id: 'chart', kind: 'accounts', columns: CHART_COLUMNS, mapping: CHART_MAPPING, rows });
}

export const OPENING_COLUMNS = ['A', 'B', 'C', 'D'];
export const OPENING_MAPPING = { accountCode: 'A', debit: 'B', credit: 'C', counterparty: 'D' };

export function openings(rows: CellValue[][]): FinanceEngineSourceInput {
  return auditSource({
    id: 'opening', kind: 'opening-balances', columns: OPENING_COLUMNS, mapping: OPENING_MAPPING,
    rows: [['科目编码', '借方', '贷方', '往来单位'], ...rows],
  });
}

/** Opening rows that balance against paid-in capital: assets 4000.00 = equity 4000.00; an override may add a counterparty. */
export function balancedOpenings(overrides: Record<string, readonly string[]> = {}): FinanceEngineSourceInput {
  const base: Record<string, readonly string[]> = { '1001': ['500.00', '0.00'], '1002': ['3500.00', '0.00'], '4001': ['0.00', '4000.00'] };
  return openings(Object.entries({ ...base, ...overrides }).map(([code, [debit, credit, counterparty = '']]) => [code, debit!, credit!, counterparty]));
}
