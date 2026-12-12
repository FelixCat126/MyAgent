import type { TableCell, TablePreview } from '../documents/types';
import { compareCny, parseCny } from './money';
import type {
  BankTransaction,
  Direction,
  FinanceException,
  FinanceField,
  FinanceFieldSources,
  FinanceSourceRef,
  InvoiceRecord,
  LedgerEntry,
  NormalizationResult,
} from './types';

export interface InvoiceTableMapping {
  columns: {
    id?: string;
    invoiceNumber: string;
    amount: string;
    direction?: string;
    date?: string;
    counterparty?: string;
    businessKey?: string;
  };
  /** Fixed direction, required when no direction column is mapped. */
  direction?: Direction;
}

export interface BankTableMapping {
  columns: {
    id?: string;
    amount: string;
    direction?: string;
    date?: string;
    counterparty?: string;
    invoiceNumber?: string;
    businessKey?: string;
  };
  direction?: Direction;
}

export interface LedgerTableMapping {
  columns: {
    id?: string;
    amount: string;
    direction?: string;
    date?: string;
    matchGroupId?: string;
    invoiceId?: string;
    bankTransactionId?: string;
    businessKey?: string;
  };
  direction?: Direction;
}

type ColumnMapping = Partial<Record<FinanceField, string>>;

interface RowContext {
  fieldSources: FinanceFieldSources;
  precisionBlocked: boolean;
  value: (field: FinanceField, identifier?: boolean) => string;
  source: (preferredField?: FinanceField) => FinanceSourceRef;
}

const IDENTIFIER_FIELDS = new Set<FinanceField>([
  'id', 'businessKey', 'invoiceNumber', 'matchGroupId', 'invoiceId', 'bankTransactionId',
]);

function sourceFromCell(table: TablePreview, cell: TableCell, field?: FinanceField): FinanceSourceRef {
  const cellName = cell.address.includes('!') ? cell.address.slice(cell.address.lastIndexOf('!') + 1) : cell.address;
  return { sheet: table.sheet, cell: cellName, address: `${table.sheet}!${cellName}`, ...(field ? { field } : {}) };
}

function fallbackSource(table: TablePreview, row: readonly TableCell[], field?: FinanceField): FinanceSourceRef {
  if (row[0]) return sourceFromCell(table, row[0], field);
  return { sheet: table.sheet, cell: table.range, address: `${table.sheet}!${table.range}`, ...(field ? { field } : {}) };
}

function resolveColumns(table: TablePreview, mapping: ColumnMapping): Partial<Record<FinanceField, number>> {
  const result: Partial<Record<FinanceField, number>> = {};
  for (const [field, requested] of Object.entries(mapping) as [FinanceField, string | undefined][]) {
    if (requested === undefined) continue;
    const needle = requested.trim().toUpperCase();
    const matches = table.columns.flatMap((column, index) => column.trim().toUpperCase() === needle ? [index] : []);
    if (matches.length !== 1) throw new Error(`Column mapping ${field}=${requested} must identify exactly one TablePreview column`);
    result[field] = matches[0];
  }
  return result;
}

function validateDirectionMapping(mapping: ColumnMapping, fixed?: Direction): void {
  if (Boolean(mapping.direction) === Boolean(fixed)) {
    throw new Error('Specify exactly one of columns.direction or a fixed direction');
  }
}

function compareExceptions(left: FinanceException, right: FinanceException): number {
  const leftKey = `${left.code}|${left.recordIds.join(',')}|${left.sourceRefs.map((source) => source.address).join(',')}|${left.message}`;
  const rightKey = `${right.code}|${right.recordIds.join(',')}|${right.sourceRefs.map((source) => source.address).join(',')}|${right.message}`;
  return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0;
}

function normalizeRecords<T extends { id: string; source: FinanceSourceRef }>(
  records: T[], warnings: string[], exceptions: FinanceException[], table: TablePreview,
): NormalizationResult<T> {
  records.sort((left, right) => {
    const leftKey = `${left.id}|${left.source.address}`;
    const rightKey = `${right.id}|${right.source.address}`;
    return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0;
  });
  return {
    records,
    warnings: [...new Set([...table.warnings, ...warnings])].sort(),
    exceptions: exceptions.sort(compareExceptions),
  };
}

function makeRowContext(
  table: TablePreview,
  row: readonly TableCell[],
  columns: Partial<Record<FinanceField, number>>,
  warnings: string[],
  exceptions: FinanceException[],
): RowContext {
  const fieldSources: FinanceFieldSources = {};
  for (const [field, index] of Object.entries(columns) as [FinanceField, number | undefined][]) {
    if (index === undefined || !row[index]) continue;
    fieldSources[field] = sourceFromCell(table, row[index], field);
  }
  const context: RowContext = {
    fieldSources,
    precisionBlocked: false,
    source(preferredField) {
      return (preferredField && fieldSources[preferredField])
        || fieldSources.invoiceNumber
        || fieldSources.amount
        || fallbackSource(table, row, preferredField);
    },
    value(field, identifier = IDENTIFIER_FIELDS.has(field)) {
      const index = columns[field];
      const cell = index === undefined ? undefined : row[index];
      if (!cell || cell.value === null) return '';
      const raw = String(cell.value).trim();
      const source = fieldSources[field] || sourceFromCell(table, cell, field);
      if (identifier && raw) {
        const digitCount = (raw.match(/\d/g) || []).length;
        const numericValue = typeof cell.value === 'number' ? cell.value : undefined;
        const unsafeNumeric = numericValue !== undefined && (!Number.isSafeInteger(numericValue) || numericValue < 0 || /e/i.test(raw));
        if (unsafeNumeric) context.precisionBlocked = true;
        if (digitCount > 15 || unsafeNumeric) {
          const message = unsafeNumeric
            ? `${source.address} 的标识以不安全的 number 提供，可能已丢失精度；请改为文本，当前行不参与自动对账`
            : `${source.address} 是超过 15 位的长标识；已按文本保留，请确认来源未经过数值转换`;
          warnings.push(message);
          exceptions.push({ code: 'identifier-precision-risk', severity: 'warning', message, recordIds: [], candidateIds: [], sourceRefs: [source] });
        }
      }
      return raw;
    },
  };
  return context;
}

function normalizeInvoiceNumberValue(value: string): string {
  return value.normalize('NFKC').toUpperCase().replace(/[\s\-_]/g, '').trim();
}

/** Normalize identifiers without removing leading zeroes or converting them to numbers. */
export function normalizeInvoiceNumber(value: string): string {
  if (typeof value !== 'string') throw new TypeError('Invoice number must be a string');
  return normalizeInvoiceNumberValue(value);
}

export function normalizeCounterparty(value: string): string {
  if (typeof value !== 'string') throw new TypeError('Counterparty must be a string');
  return value.normalize('NFKC').toUpperCase().replace(/\s+/g, '').trim();
}

/** Parse common Chinese finance date forms without local-timezone or Excel-serial guesses. */
export function parseFinanceDate(value: string): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value.trim().normalize('NFKC');
  let parts: RegExpMatchArray | null = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (!parts) parts = text.match(/^(\d{4})年(\d{1,2})月(\d{1,2})日?$/);
  if (!parts) parts = text.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (!parts) return undefined;
  const year = Number(parts[1]);
  const month = Number(parts[2]);
  const day = Number(parts[3]);
  if (year < 1 || month < 1 || month > 12 || day < 1) return undefined;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (day > days[month - 1]) return undefined;
  return `${parts[1]}-${parts[2].padStart(2, '0')}-${parts[3].padStart(2, '0')}`;
}

function parseDirection(value: string): Direction | undefined {
  const text = value.trim().normalize('NFKC').replace(/\s+/g, '').toLowerCase();
  if (['debit', 'out', 'outgoing', '借', '借方', '支出', '付款', '付'].includes(text)) return 'debit';
  if (['credit', 'in', 'incoming', '贷', '贷方', '收入', '收款', '收'].includes(text)) return 'credit';
  return undefined;
}

function rowDirection(context: RowContext, fixed?: Direction): Direction | undefined {
  return fixed || parseDirection(context.value('direction', false));
}

function rowAmount(context: RowContext): { amount: string; leadingZeros: boolean } {
  const parsed = parseCny(context.value('amount', false));
  if (compareCny(parsed.amount, '0.00') <= 0) throw new Error('Amount must be greater than 0.00 when direction is explicit');
  return parsed;
}

function rowError(
  context: RowContext,
  exceptions: FinanceException[],
  message: string,
): void {
  const source = context.source();
  exceptions.push({ code: 'invalid-row', severity: 'error', message: `${source.address}: ${message}`, recordIds: [], candidateIds: [], sourceRefs: [source] });
}

function optionalDate(context: RowContext): string | undefined | null {
  const raw = context.value('date', false);
  if (!raw) return undefined;
  return parseFinanceDate(raw) || null;
}

function isEmptyRow(row: readonly TableCell[]): boolean {
  return row.every((cell) => cell.value === null || String(cell.value).trim() === '');
}

export function normalizeInvoices(table: TablePreview, mapping: InvoiceTableMapping): NormalizationResult<InvoiceRecord> {
  validateDirectionMapping(mapping.columns, mapping.direction);
  const columns = resolveColumns(table, mapping.columns);
  const records: InvoiceRecord[] = [];
  const warnings: string[] = [];
  const exceptions: FinanceException[] = [];
  for (const row of table.rows) {
    if (isEmptyRow(row)) continue;
    const context = makeRowContext(table, row, columns, warnings, exceptions);
    try {
      const explicitId = context.value('id');
      const invoiceNumber = normalizeInvoiceNumberValue(context.value('invoiceNumber'));
      if (!invoiceNumber) throw new Error('Missing invoice number');
      const source = context.source(explicitId ? 'id' : 'invoiceNumber');
      const id = explicitId || `invoice:${table.sheet}:${source.cell}`;
      const { amount, leadingZeros } = rowAmount(context);
      const direction = rowDirection(context, mapping.direction);
      if (!direction) throw new Error('Missing or unsupported direction');
      const date = optionalDate(context);
      if (date === null) throw new Error('Invalid finance date');
      if (context.precisionBlocked) throw new Error('Identifier precision is unsafe; row excluded');
      const counterparty = normalizeCounterparty(context.value('counterparty', false));
      const businessKey = context.value('businessKey');
      records.push({
        id, invoiceNumber, amount, direction,
        ...(date ? { date } : {}),
        ...(counterparty ? { counterparty } : {}),
        ...(businessKey ? { businessKey: normalizeInvoiceNumberValue(businessKey) } : {}),
        source, fieldSources: context.fieldSources,
      });
      if (leadingZeros) {
        const amountSource = context.source('amount');
        const message = `${id}: ${amountSource.address} 的金额含前导零，已规范化为 ${amount}`;
        warnings.push(message);
        exceptions.push({ code: 'leading-zero-amount', severity: 'warning', message, recordIds: [id], candidateIds: [], sourceRefs: [amountSource] });
      }
    } catch (error) {
      rowError(context, exceptions, error instanceof Error ? error.message : String(error));
    }
  }
  return normalizeRecords(records, warnings, exceptions, table);
}

export function normalizeBankTransactions(table: TablePreview, mapping: BankTableMapping): NormalizationResult<BankTransaction> {
  validateDirectionMapping(mapping.columns, mapping.direction);
  const columns = resolveColumns(table, mapping.columns);
  const records: BankTransaction[] = [];
  const warnings: string[] = [];
  const exceptions: FinanceException[] = [];
  for (const row of table.rows) {
    if (isEmptyRow(row)) continue;
    const context = makeRowContext(table, row, columns, warnings, exceptions);
    try {
      const explicitId = context.value('id');
      const referencedInvoice = normalizeInvoiceNumberValue(context.value('invoiceNumber'));
      const source = context.source(explicitId ? 'id' : referencedInvoice ? 'invoiceNumber' : 'amount');
      const id = explicitId || `bank:${table.sheet}:${source.cell}`;
      const { amount, leadingZeros } = rowAmount(context);
      const direction = rowDirection(context, mapping.direction);
      if (!direction) throw new Error('Missing or unsupported direction');
      const date = optionalDate(context);
      if (date === null) throw new Error('Invalid finance date');
      if (context.precisionBlocked) throw new Error('Identifier precision is unsafe; row excluded');
      const counterparty = normalizeCounterparty(context.value('counterparty', false));
      const businessKey = context.value('businessKey');
      records.push({
        id, amount, direction,
        ...(date ? { date } : {}),
        ...(counterparty ? { counterparty } : {}),
        ...(referencedInvoice ? { invoiceNumber: referencedInvoice } : {}),
        ...(businessKey ? { businessKey: normalizeInvoiceNumberValue(businessKey) } : {}),
        source, fieldSources: context.fieldSources,
      });
      if (leadingZeros) {
        const amountSource = context.source('amount');
        const message = `${id}: ${amountSource.address} 的金额含前导零，已规范化为 ${amount}`;
        warnings.push(message);
        exceptions.push({ code: 'leading-zero-amount', severity: 'warning', message, recordIds: [id], candidateIds: [], sourceRefs: [amountSource] });
      }
    } catch (error) {
      rowError(context, exceptions, error instanceof Error ? error.message : String(error));
    }
  }
  return normalizeRecords(records, warnings, exceptions, table);
}

export function normalizeLedgerEntries(table: TablePreview, mapping: LedgerTableMapping): NormalizationResult<LedgerEntry> {
  validateDirectionMapping(mapping.columns, mapping.direction);
  const columns = resolveColumns(table, mapping.columns);
  const records: LedgerEntry[] = [];
  const warnings: string[] = [];
  const exceptions: FinanceException[] = [];
  for (const row of table.rows) {
    if (isEmptyRow(row)) continue;
    const context = makeRowContext(table, row, columns, warnings, exceptions);
    try {
      const explicitId = context.value('id');
      const source = context.source(explicitId ? 'id' : 'amount');
      const id = explicitId || `ledger:${table.sheet}:${source.cell}`;
      const { amount, leadingZeros } = rowAmount(context);
      const direction = rowDirection(context, mapping.direction);
      if (!direction) throw new Error('Missing or unsupported direction');
      const date = optionalDate(context);
      if (date === null) throw new Error('Invalid finance date');
      const matchGroupId = context.value('matchGroupId');
      const invoiceId = context.value('invoiceId');
      const bankTransactionId = context.value('bankTransactionId');
      const businessKey = context.value('businessKey');
      if (context.precisionBlocked) throw new Error('Identifier precision is unsafe; row excluded');
      records.push({
        id, amount, direction,
        ...(date ? { date } : {}),
        ...(matchGroupId ? { matchGroupId } : {}),
        ...(invoiceId ? { invoiceId } : {}),
        ...(bankTransactionId ? { bankTransactionId } : {}),
        ...(businessKey ? { businessKey: normalizeInvoiceNumberValue(businessKey) } : {}),
        source, fieldSources: context.fieldSources,
      });
      if (leadingZeros) {
        const amountSource = context.source('amount');
        const message = `${id}: ${amountSource.address} 的金额含前导零，已规范化为 ${amount}`;
        warnings.push(message);
        exceptions.push({ code: 'leading-zero-amount', severity: 'warning', message, recordIds: [id], candidateIds: [], sourceRefs: [amountSource] });
      }
    } catch (error) {
      rowError(context, exceptions, error instanceof Error ? error.message : String(error));
    }
  }
  return normalizeRecords(records, warnings, exceptions, table);
}
