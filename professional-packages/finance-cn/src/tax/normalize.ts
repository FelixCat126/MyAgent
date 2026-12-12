import { canonicalDecimal, compare } from './decimal';
import type { TableCell, TablePreview } from './table';
import type {
  ExpenseInput,
  InputTreatment,
  SourceCell,
  TaxAmountKind,
  TaxCaseData,
  TaxDirection,
  TaxIssue,
  TaxLineInput,
  TaxSourceAudit,
  TaxTableMapping,
  TaxTableSource,
} from './types';

export function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

export function cloneTaxJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function normalizeIdentifier(value: string, label = '标识'): string {
  if (typeof value !== 'string') throw new TypeError(`${label}必须是字符串`);
  const text = value.trim().normalize('NFKC');
  if (!text || text.length > 200) throw new Error(`${label}不能为空或超过 200 字`);
  return text;
}

export function normalizeSafeId(value: string, label = 'ID'): string {
  const text = normalizeIdentifier(value, label);
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(text)) throw new Error(`${label}只能包含字母、数字、点、下划线和连字符`);
  return text;
}

export function normalizeTaxCode(value: string): string {
  return normalizeIdentifier(value, '税收分类/规则代码').toUpperCase().replace(/\s+/g, '-');
}

export function normalizeDocumentNumber(value: string): string {
  return normalizeIdentifier(value, '发票或交易编号').toUpperCase();
}

/** Parse explicit date forms only; Excel serial dates and locale dates are rejected. */
export function normalizeTaxDate(value: string): string {
  if (typeof value !== 'string') throw new TypeError('日期必须是字符串');
  const text = value.trim().normalize('NFKC');
  let parts = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (!parts) parts = text.match(/^(\d{4})年(\d{1,2})月(\d{1,2})日?$/);
  if (!parts) parts = text.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (!parts) throw new Error(`无法识别日期：${value}`);
  const year = parseInt(parts[1]!, 10);
  const month = parseInt(parts[2]!, 10);
  const day = parseInt(parts[3]!, 10);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > days[month - 1]!) {
    throw new Error(`无效日期：${value}`);
  }
  return `${parts[1]}-${parts[2]!.padStart(2, '0')}-${parts[3]!.padStart(2, '0')}`;
}

export function normalizeDirection(value: string): TaxDirection {
  const text = normalizeIdentifier(value, '方向').toLowerCase().replace(/\s+/g, '');
  if (['output', 'sales', 'sale', '销项', '销售', '销项税额'].includes(text)) return 'output';
  if (['input', 'purchase', '进项', '采购', '进项税额'].includes(text)) return 'input';
  throw new Error(`不支持的发票/交易方向：${value}`);
}

export function normalizeAmountKind(value: string): TaxAmountKind {
  const text = normalizeIdentifier(value, '金额口径').toLowerCase().replace(/\s+/g, '');
  if (['gross', 'tax-inclusive', '含税', '价税合计', '价税'].includes(text)) return 'gross';
  if (['net', 'tax-exclusive', '不含税', '净额'].includes(text)) return 'net';
  throw new Error(`不支持的金额口径：${value}`);
}

export function normalizeInputTreatment(value: string): InputTreatment {
  const text = normalizeIdentifier(value, '进项处理').toLowerCase().replace(/\s+/g, '');
  if (['deductible', '抵扣', '可抵扣'].includes(text)) return 'deductible';
  if (['pending-review', 'pending', '待审', '抵扣待审'].includes(text)) return 'pending-review';
  if (['non-deductible', 'nondeductible', '不可抵扣', '不抵扣'].includes(text)) return 'non-deductible';
  throw new Error(`不支持的进项处理：${value}`);
}

function normalizeDocumentKind(value: string): 'invoice' | 'transaction' {
  const text = normalizeIdentifier(value, '单据类型').toLowerCase().replace(/\s+/g, '');
  if (['invoice', '发票'].includes(text)) return 'invoice';
  if (['transaction', '交易', '交易行'].includes(text)) return 'transaction';
  throw new Error(`不支持的单据类型：${value}`);
}

export function sourceCell(sourceId: string, sheet: string, cell: string, field: string, address?: string): SourceCell {
  const normalizedSourceId = normalizeSafeId(sourceId, 'sourceId');
  const normalizedSheet = normalizeIdentifier(sheet, 'Sheet');
  const normalizedCell = normalizeIdentifier(cell, '单元格');
  const normalizedAddress = normalizeIdentifier(address ?? `${normalizedSheet}!${normalizedCell}`, '来源地址');
  if (!normalizedAddress.endsWith(normalizedCell)) throw new Error(`来源地址与单元格不一致：${normalizedAddress}`);
  const expectedPrefix = `${normalizedSheet}!`;
  if (!normalizedAddress.startsWith(expectedPrefix)) throw new Error(`来源地址必须保持 Sheet!Cell：${normalizedAddress}`);
  return {
    sourceId: normalizedSourceId,
    sheet: normalizedSheet,
    cell: normalizedCell,
    address: normalizedAddress,
    field: normalizeIdentifier(field, '来源字段'),
  };
}

export function normalizeSourceRefs(refs: readonly SourceCell[], label = 'sourceRefs'): SourceCell[] {
  if (!Array.isArray(refs) || !refs.length) throw new Error(`${label} 必须至少包含一个 sourceId+Sheet!Cell 引用`);
  const normalized = refs.map((cell) => sourceCell(cell.sourceId, cell.sheet, cell.cell, cell.field, cell.address));
  const keys = new Set<string>();
  for (const ref of normalized) {
    const key = `${ref.sourceId}|${ref.address}|${ref.field}`;
    if (keys.has(key)) throw new Error(`${label} 含重复来源引用：${key}`);
    keys.add(key);
  }
  return normalized.sort((left, right) => compareText(`${left.sourceId}|${left.address}|${left.field}`, `${right.sourceId}|${right.address}|${right.field}`));
}

function normalizeSourceCells(cells: SourceCell[], requiredFields: string[]): SourceCell[] {
  const normalized = normalizeSourceRefs(cells, 'sourceCells');
  const addresses = new Set<string>();
  const fields = new Set<string>();
  for (const cell of normalized) {
    const key = `${cell.address}|${cell.field}`;
    if (addresses.has(key)) throw new Error(`来源单元格字段重复：${key}`);
    if (fields.has(cell.field)) throw new Error(`同一行来源字段重复：${cell.field}`);
    addresses.add(key);
    fields.add(cell.field);
  }
  for (const field of requiredFields) if (!fields.has(field)) throw new Error(`缺少 ${field} 的来源单元格`);
  return normalized.sort((left, right) => compareText(`${left.field}|${left.address}`, `${right.field}|${right.address}`));
}

export function normalizeTaxLine(input: TaxLineInput): TaxLineInput {
  const id = normalizeSafeId(input.id, '发票/交易行 ID');
  const direction = normalizeDirection(input.direction);
  const treatment = input.inputTreatment === undefined ? undefined : normalizeInputTreatment(input.inputTreatment);
  if (direction === 'input' && !treatment) throw new Error(`${id}: 进项必须显式选择 deductible、pending-review 或 non-deductible`);
  if (direction === 'output' && treatment) throw new Error(`${id}: 销项不得声明进项抵扣状态`);
  const requiredFields = ['id', 'direction', 'date', 'amountKind', 'amount', 'taxCode', 'documentKind'];
  if (direction === 'input') requiredFields.push('inputTreatment');
  return {
    id,
    documentKind: normalizeDocumentKind(input.documentKind),
    ...(input.documentNumber ? { documentNumber: normalizeDocumentNumber(input.documentNumber) } : {}),
    ...(input.businessKey ? { businessKey: normalizeIdentifier(input.businessKey, '业务键') } : {}),
    direction,
    date: normalizeTaxDate(input.date),
    amountKind: normalizeAmountKind(input.amountKind),
    amount: canonicalDecimal(input.amount),
    taxCode: normalizeTaxCode(input.taxCode),
    ...(treatment ? { inputTreatment: treatment } : {}),
    ...(input.description ? { description: normalizeIdentifier(input.description, '摘要') } : {}),
    sourceCells: normalizeSourceCells(input.sourceCells, requiredFields),
  };
}

export function normalizeExpense(input: ExpenseInput): ExpenseInput {
  const id = normalizeSafeId(input.id, '费用行 ID');
  const bookAmount = canonicalDecimal(input.bookAmount);
  if (compare(bookAmount, '0') < 0) throw new Error(`${id}: 费用账面金额不得为负数；红字费用须另经人工修订建模`);
  return {
    id,
    date: normalizeTaxDate(input.date),
    category: normalizeTaxCode(input.category),
    bookAmount,
    ...(input.description ? { description: normalizeIdentifier(input.description, '费用摘要') } : {}),
    sourceCells: normalizeSourceCells(input.sourceCells, ['id', 'date', 'category', 'bookAmount']),
  };
}

function tableSourceCell(sourceId: string, table: TablePreview, cell: TableCell, field: string): SourceCell {
  const name = cell.address.includes('!') ? cell.address.slice(cell.address.lastIndexOf('!') + 1) : cell.address;
  return sourceCell(sourceId, table.sheet, name, field);
}

function emptyRow(row: readonly TableCell[]): boolean {
  return row.every((cell) => cell.value === null || (typeof cell.value === 'string' && !cell.value.trim()));
}

function resolveMapping(table: TablePreview, mapping: TaxTableMapping): Map<string, number> {
  const result = new Map<string, number>();
  for (const [field, requested] of Object.entries(mapping.columns)) {
    if (requested === undefined) continue;
    const needle = requested.trim().toUpperCase();
    const matches = table.columns.flatMap((column, index) => column.trim().toUpperCase() === needle ? [index] : []);
    if (matches.length !== 1) throw new Error(`列映射 ${field}=${requested} 必须唯一命中 TablePreview.columns`);
    result.set(field, matches[0]!);
  }
  return result;
}

interface TableNormalization {
  lines: TaxLineInput[];
  issues: TaxIssue[];
  audits: TaxSourceAudit[];
  warnings: string[];
}

function normalizeTableRow(
  source: TaxTableSource,
  table: TablePreview,
  row: readonly TableCell[],
  columns: ReadonlyMap<string, number>,
): TaxLineInput {
  const cells: SourceCell[] = [];
  const value = (field: keyof TaxTableMapping['columns'], optional = false): string => {
    const index = columns.get(field);
    if (index === undefined) {
      if (optional) return '';
      throw new Error(`缺少列映射：${field}`);
    }
    const cell = row[index];
    if (!cell || cell.value === null || cell.value === '') {
      if (optional) return '';
      throw new Error(`来源单元格为空：${field}`);
    }
    if (typeof cell.value !== 'string') throw new TypeError(`${cell.address} 的 ${field} 必须是文本，禁止数值化权威字段`);
    cells.push(tableSourceCell(source.id, table, cell, field));
    return cell.value;
  };
  const defaults = source.mapping.defaults ?? {};
  const direction = value('direction', Boolean(defaults.direction)) || defaults.direction || '';
  const amountKind = value('amountKind', Boolean(defaults.amountKind)) || defaults.amountKind || '';
  const documentKind = value('documentKind', true) || defaults.documentKind || 'invoice';
  const inputTreatment = value('inputTreatment', true) || defaults.inputTreatment;
  const id = normalizeSafeId(value('id'), '表格行 ID');
  const fallbackCell = row[0] ? tableSourceCell(source.id, table, row[0], 'row') : sourceCell(source.id, table.sheet, table.range, 'row');
  for (const [field, fixed] of [
    ['documentKind', documentKind],
    ['direction', direction],
    ['amountKind', amountKind],
    ['inputTreatment', inputTreatment],
  ] as const) {
    if (fixed && !cells.some((cell) => cell.field === field)) cells.push({ ...fallbackCell, field });
  }
  const documentNumber = value('documentNumber', true);
  const businessKey = value('businessKey', true);
  const description = value('description', true);
  return normalizeTaxLine({
    id,
    documentKind: normalizeDocumentKind(documentKind),
    ...(documentNumber ? { documentNumber } : {}),
    ...(businessKey ? { businessKey } : {}),
    direction: normalizeDirection(direction),
    date: value('date'),
    amountKind: normalizeAmountKind(amountKind),
    amount: value('amount'),
    taxCode: value('taxCode'),
    ...(inputTreatment ? { inputTreatment: normalizeInputTreatment(inputTreatment) } : {}),
    ...(description ? { description } : {}),
    sourceCells: cells,
  });
}

export function normalizeTableSources(sources: readonly TaxTableSource[]): TableNormalization {
  const lines: TaxLineInput[] = [];
  const issues: TaxIssue[] = [];
  const audits: TaxSourceAudit[] = [];
  const warnings = new Set<string>();
  const ordered = [...sources].sort((left, right) => compareText(left.id, right.id));
  for (const source of ordered) {
    const sourceId = normalizeSafeId(source.id, '来源 ID');
    const table = source.table;
    if (!table) throw new Error(`来源 ${sourceId} 缺少 table；必须先执行 table.preview`);
    if (table.truncated) throw new Error(`来源 ${sourceId} 的表格被截断，不能作为权威计算来源`);
    if (table.sheet !== source.sheet || table.range !== source.range) throw new Error(`来源 ${sourceId} 的 TablePreview 与声明 sheet/range 不一致`);
    const columns = resolveMapping(table, source.mapping);
    let count = 0;
    const rows = source.hasHeader ? table.rows.slice(1) : table.rows;
    for (const row of rows) {
      if (emptyRow(row)) continue;
      let rowId = `${sourceId}:row-${count + 1}`;
      const idIndex = columns.get('id');
      const idCell = idIndex === undefined ? undefined : row[idIndex];
      if (idCell && typeof idCell.value === 'string' && idCell.value.trim()) rowId = idCell.value.trim();
      try {
        const line = normalizeTableRow(source, table, row, columns);
        lines.push(line);
        count += 1;
      } catch (error) {
        const cell = idCell && typeof idCell.value === 'string'
          ? tableSourceCell(sourceId, table, idCell, 'id')
          : row[0] ? tableSourceCell(sourceId, table, row[0], 'row') : sourceCell(sourceId, table.sheet, table.range, 'row');
        const issue: TaxIssue = {
          id: `NORMALIZATION_ERROR:${sourceId}:${cell.address}`,
          code: 'NORMALIZATION_ERROR',
          severity: 'error',
          resolution: 'review',
          message: error instanceof Error ? error.message : String(error),
          lineIds: [rowId],
          sourceCells: [cell],
          fingerprint: '',
        };
        issues.push(issue);
      }
    }
    for (const warning of table.warnings) warnings.add(`${sourceId}: ${warning}`);
    audits.push({
      id: sourceId,
      name: source.name?.trim() || sourceId,
      sheet: source.sheet,
      range: source.range,
      recordCount: count,
      ...(source.provenance ? { provenance: cloneTaxJson(source.provenance) } : {}),
      warnings: [...table.warnings].sort(compareText),
    });
  }
  return {
    lines: lines.sort((left, right) => compareText(left.id, right.id)),
    issues: issues.sort((left, right) => compareText(left.id, right.id)),
    audits: audits.sort((left, right) => compareText(left.id, right.id)),
    warnings: [...warnings].sort(compareText),
  };
}

export function materializeLines(caseData: TaxCaseData): TableNormalization & { lines: TaxLineInput[] } {
  const direct = caseData.lines.map(normalizeTaxLine);
  const fromTables = normalizeTableSources(caseData.sources);
  const lines = [...direct, ...fromTables.lines].sort((left, right) => compareText(left.id, right.id));
  const ids = new Set<string>();
  for (const line of lines) {
    if (ids.has(line.id)) throw new Error(`发票/交易行 ID 重复：${line.id}`);
    ids.add(line.id);
  }
  return { ...fromTables, lines };
}
