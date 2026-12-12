import type { TableCell, TablePreview } from './table';
import type {
  FinanceFixedAssetCard,
  FinanceFixedAssetEvent,
} from './fixed-assets';
import type {
  FinanceAccount,
  FinanceOpeningBalance,
  FinancePriorPeriodCashFlow,
  FinancePriorPeriodItem,
  FinanceVoucherLine,
} from './accounting-types';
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

export interface AccountTableMapping {
  columns: {
    accountCode: string;
    accountName: string;
    accountCategory: string;
    normalDirection: string;
    auxiliary: string;
  };
}

export interface OpeningBalanceTableMapping {
  columns: {
    accountCode: string;
    debit: string;
    credit: string;
    counterparty?: string;
    documentId?: string;
    dueOn?: string;
  };
}

export interface VoucherTableMapping {
  columns: {
    voucherId: string;
    lineId: string;
    date: string;
    accountCode: string;
    debit: string;
    credit: string;
    counterparty?: string;
    documentId?: string;
    dueOn?: string;
    cashFlowItem?: string;
    postedEvidence?: string;
    verified?: string;
    /** 以下四列仅由 1.12.0 分录差错检查读取；月结权威读取仍只接受 debit/credit。 */
    accountName?: string;
    summary?: string;
    amount?: string;
    direction?: string;
  };
}

export interface PriorPeriodIncomeTableMapping {
  columns: {
    /** Stable detail item key in INCOME_STATEMENT_LINES. */
    item: string;
    amount: string;
  };
}

export interface PriorPeriodCashFlowTableMapping {
  columns: {
    /** Stable cashFlowItems code in the current close policy. */
    code: string;
    amount: string;
  };
}

export interface FixedAssetCardTableMapping {
  columns: {
    assetId: string;
    originalCost: string;
    residualValue: string;
    inServiceMonth: string;
    usefulLifeYears: string;
    openingAccumulatedDepreciation: string;
    openingNetBookValue: string;
    depreciationMethod: string;
    depreciationRounding: string;
    additionConvention: string;
    disposalConvention: string;
    finalPeriodConvention: string;
    fixedAssetAccountCode: string;
    accumulatedDepreciationAccountCode: string;
  };
}

export interface FixedAssetEventTableMapping {
  columns: {
    eventId: string;
    assetId: string;
    eventKind: string;
    date: string;
    additionAmount: string;
    disposalCost: string;
    disposalAccumulatedDepreciation: string;
    disposalProceeds: string;
  };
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
  'accountCode', 'voucherId', 'lineId', 'documentId', 'assetId', 'eventId',
  'fixedAssetAccountCode', 'accumulatedDepreciationAccountCode', 'evidenceId', 'reference',
]);
const TEXT_AMOUNT_FIELDS = new Set<FinanceField>([
  'amount', 'debit', 'credit', 'originalCost', 'residualValue', 'openingAccumulatedDepreciation',
  'openingNetBookValue', 'additionAmount', 'disposalCost', 'disposalAccumulatedDepreciation', 'disposalProceeds',
]);

function sourceFromCell(table: TablePreview, cell: TableCell, sourceId: string, field?: FinanceField): FinanceSourceRef {
  const cellName = cell.address.includes('!') ? cell.address.slice(cell.address.lastIndexOf('!') + 1) : cell.address;
  return { sourceId, sheet: table.sheet, cell: cellName, address: `${table.sheet}!${cellName}`, ...(field ? { field } : {}) };
}

function fallbackSource(table: TablePreview, row: readonly TableCell[], sourceId: string, field?: FinanceField): FinanceSourceRef {
  if (row[0]) return sourceFromCell(table, row[0], sourceId, field);
  return { sourceId, sheet: table.sheet, cell: table.range, address: `${table.sheet}!${table.range}`, ...(field ? { field } : {}) };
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
  sourceId: string,
): RowContext {
  const fieldSources: FinanceFieldSources = {};
  for (const [field, index] of Object.entries(columns) as [FinanceField, number | undefined][]) {
    if (index === undefined || !row[index]) continue;
    fieldSources[field] = sourceFromCell(table, row[index], sourceId, field);
  }
  const context: RowContext = {
    fieldSources,
    precisionBlocked: false,
    source(preferredField) {
      return (preferredField && fieldSources[preferredField])
        || fieldSources.invoiceNumber
        || fieldSources.amount
        || fallbackSource(table, row, sourceId, preferredField);
    },
    value(field, identifier = IDENTIFIER_FIELDS.has(field)) {
      const index = columns[field];
      const cell = index === undefined ? undefined : row[index];
      if (!cell || cell.value === null) return '';
      if (TEXT_AMOUNT_FIELDS.has(field) && typeof cell.value !== 'string') {
        throw new TypeError('CNY amount cells must contain text, not number/boolean values');
      }
      const raw = String(cell.value).trim();
      const source = fieldSources[field] || sourceFromCell(table, cell, sourceId, field);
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

export function normalizeInvoices(table: TablePreview, mapping: InvoiceTableMapping, sourceId: string): NormalizationResult<InvoiceRecord> {
  validateDirectionMapping(mapping.columns, mapping.direction);
  const columns = resolveColumns(table, mapping.columns);
  const records: InvoiceRecord[] = [];
  const warnings: string[] = [];
  const exceptions: FinanceException[] = [];
  for (const row of table.rows) {
    if (isEmptyRow(row)) continue;
    const context = makeRowContext(table, row, columns, warnings, exceptions, sourceId);
    try {
      const explicitId = context.value('id');
      const invoiceNumber = normalizeInvoiceNumberValue(context.value('invoiceNumber'));
      if (!invoiceNumber) throw new Error('Missing invoice number');
      const source = context.source(explicitId ? 'id' : 'invoiceNumber');
      const id = explicitId || `invoice:${sourceId}:${table.sheet}:${source.cell}`;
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

export function normalizeBankTransactions(table: TablePreview, mapping: BankTableMapping, sourceId: string): NormalizationResult<BankTransaction> {
  validateDirectionMapping(mapping.columns, mapping.direction);
  const columns = resolveColumns(table, mapping.columns);
  const records: BankTransaction[] = [];
  const warnings: string[] = [];
  const exceptions: FinanceException[] = [];
  for (const row of table.rows) {
    if (isEmptyRow(row)) continue;
    const context = makeRowContext(table, row, columns, warnings, exceptions, sourceId);
    try {
      const explicitId = context.value('id');
      const referencedInvoice = normalizeInvoiceNumberValue(context.value('invoiceNumber'));
      const source = context.source(explicitId ? 'id' : referencedInvoice ? 'invoiceNumber' : 'amount');
      const id = explicitId || `bank:${sourceId}:${table.sheet}:${source.cell}`;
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

export function normalizeLedgerEntries(table: TablePreview, mapping: LedgerTableMapping, sourceId: string): NormalizationResult<LedgerEntry> {
  validateDirectionMapping(mapping.columns, mapping.direction);
  const columns = resolveColumns(table, mapping.columns);
  const records: LedgerEntry[] = [];
  const warnings: string[] = [];
  const exceptions: FinanceException[] = [];
  for (const row of table.rows) {
    if (isEmptyRow(row)) continue;
    const context = makeRowContext(table, row, columns, warnings, exceptions, sourceId);
    try {
      const explicitId = context.value('id');
      const source = context.source(explicitId ? 'id' : 'amount');
      const id = explicitId || `ledger:${sourceId}:${table.sheet}:${source.cell}`;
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

function accountingResult<T extends { source: FinanceSourceRef }>(
  records: T[], key: (record: T) => string, warnings: string[], exceptions: FinanceException[], table: TablePreview,
): NormalizationResult<T> {
  records.sort((left, right) => {
    const leftKey = `${key(left)}|${left.source.address}`;
    const rightKey = `${key(right)}|${right.source.address}`;
    return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0;
  });
  return {
    records,
    warnings: [...new Set([...table.warnings, ...warnings])].sort(),
    exceptions: exceptions.sort(compareExceptions),
  };
}

function accountingAmount(context: RowContext, field: 'debit' | 'credit'): string {
  const raw = context.value(field, false) || '0.00';
  const parsed = parseCny(raw).amount;
  if (compareCny(parsed, '0.00') < 0) throw new Error('Accounting debit/credit amounts cannot be negative');
  return parsed;
}

function accountingDate(context: RowContext, field: 'date' | 'dueOn', required: boolean): string | undefined {
  const raw = context.value(field, false);
  if (!raw) {
    if (required) throw new Error(`Missing ${field}`);
    return undefined;
  }
  const parsed = parseFinanceDate(raw);
  if (!parsed) throw new Error(`Invalid ${field}`);
  return parsed;
}

export function normalizeAccounts(table: TablePreview, mapping: AccountTableMapping, sourceId: string): NormalizationResult<FinanceAccount> {
  const columns = resolveColumns(table, mapping.columns);
  const records: FinanceAccount[] = [];
  const warnings: string[] = [];
  const exceptions: FinanceException[] = [];
  const categories: Record<string, FinanceAccount['category']> = {
    asset: 'asset', 资产: 'asset', liability: 'liability', 负债: 'liability', equity: 'equity', 权益: 'equity',
    income: 'income', 收入: 'income', expense: 'expense', 费用: 'expense',
  };
  const auxiliaries: Record<string, FinanceAccount['auxiliary']> = {
    none: 'none', 无: 'none', receivable: 'receivable', 应收: 'receivable', payable: 'payable', 应付: 'payable', cash: 'cash', 现金: 'cash', 银行: 'cash',
  };
  for (const row of table.rows) {
    if (isEmptyRow(row)) continue;
    const context = makeRowContext(table, row, columns, warnings, exceptions, sourceId);
    try {
      const code = context.value('accountCode');
      const name = context.value('accountName', false);
      const category = categories[context.value('accountCategory', false).toLowerCase()];
      const normalDirection = parseDirection(context.value('normalDirection', false));
      const auxiliary = auxiliaries[context.value('auxiliary', false).toLowerCase()];
      if (!code || !name || !category || !normalDirection || !auxiliary) throw new Error('Invalid or incomplete account row');
      records.push({
        code, name, category, normalDirection, auxiliary,
        source: context.source('accountCode'), fieldSources: context.fieldSources,
      });
    } catch (error) {
      rowError(context, exceptions, error instanceof Error ? error.message : String(error));
    }
  }
  return accountingResult(records, (record) => record.code, warnings, exceptions, table);
}

export function normalizePriorPeriodIncome(table: TablePreview, mapping: PriorPeriodIncomeTableMapping, sourceId: string): NormalizationResult<FinancePriorPeriodItem> {
  const columns = resolveColumns(table, mapping.columns);
  const records: FinancePriorPeriodItem[] = [];
  const warnings: string[] = [];
  const exceptions: FinanceException[] = [];
  for (const row of table.rows) {
    if (isEmptyRow(row)) continue;
    const context = makeRowContext(table, row, columns, warnings, exceptions, sourceId);
    try {
      const item = context.value('item');
      if (!item) throw new Error('Missing prior-period income item');
      records.push({
        item,
        amount: parseCny(context.value('amount', false)).amount,
        source: context.source('amount'), fieldSources: context.fieldSources,
      });
    } catch (error) {
      rowError(context, exceptions, error instanceof Error ? error.message : String(error));
    }
  }
  return accountingResult(records, (record) => record.item, warnings, exceptions, table);
}

export function normalizePriorPeriodCashFlow(table: TablePreview, mapping: PriorPeriodCashFlowTableMapping, sourceId: string): NormalizationResult<FinancePriorPeriodCashFlow> {
  const columns = resolveColumns(table, mapping.columns);
  const records: FinancePriorPeriodCashFlow[] = [];
  const warnings: string[] = [];
  const exceptions: FinanceException[] = [];
  for (const row of table.rows) {
    if (isEmptyRow(row)) continue;
    const context = makeRowContext(table, row, columns, warnings, exceptions, sourceId);
    try {
      const code = context.value('code');
      if (!code) throw new Error('Missing prior-period cash-flow code');
      records.push({
        code,
        amount: parseCny(context.value('amount', false)).amount,
        source: context.source('amount'), fieldSources: context.fieldSources,
      });
    } catch (error) {
      rowError(context, exceptions, error instanceof Error ? error.message : String(error));
    }
  }
  return accountingResult(records, (record) => record.code, warnings, exceptions, table);
}

export function normalizeOpeningBalances(table: TablePreview, mapping: OpeningBalanceTableMapping, sourceId: string): NormalizationResult<FinanceOpeningBalance> {
  const columns = resolveColumns(table, mapping.columns);
  const records: FinanceOpeningBalance[] = [];
  const warnings: string[] = [];
  const exceptions: FinanceException[] = [];
  for (const row of table.rows) {
    if (isEmptyRow(row)) continue;
    const context = makeRowContext(table, row, columns, warnings, exceptions, sourceId);
    try {
      const accountCode = context.value('accountCode');
      if (!accountCode) throw new Error('Missing opening accountCode');
      const counterparty = normalizeCounterparty(context.value('counterparty', false));
      const documentId = context.value('documentId');
      const dueOn = accountingDate(context, 'dueOn', false);
      records.push({
        accountCode,
        debit: accountingAmount(context, 'debit'), credit: accountingAmount(context, 'credit'),
        ...(counterparty ? { counterparty } : {}), ...(documentId ? { documentId } : {}), ...(dueOn ? { dueOn } : {}),
        source: context.source('accountCode'), fieldSources: context.fieldSources,
      });
    } catch (error) {
      rowError(context, exceptions, error instanceof Error ? error.message : String(error));
    }
  }
  return accountingResult(records, (record) => `${record.accountCode}|${record.counterparty ?? ''}|${record.documentId ?? ''}`, warnings, exceptions, table);
}

export function normalizeVoucherLines(table: TablePreview, mapping: VoucherTableMapping, sourceId: string): NormalizationResult<FinanceVoucherLine> {
  const columns = resolveColumns(table, mapping.columns);
  const records: FinanceVoucherLine[] = [];
  const warnings: string[] = [];
  const exceptions: FinanceException[] = [];
  for (const row of table.rows) {
    if (isEmptyRow(row)) continue;
    const context = makeRowContext(table, row, columns, warnings, exceptions, sourceId);
    try {
      const voucherId = context.value('voucherId');
      const lineId = context.value('lineId');
      const accountCode = context.value('accountCode');
      if (!voucherId || !lineId || !accountCode) throw new Error('Incomplete voucher identity');
      const date = accountingDate(context, 'date', true)!;
      const counterparty = normalizeCounterparty(context.value('counterparty', false));
      const documentId = context.value('documentId');
      const dueOn = accountingDate(context, 'dueOn', false);
      const cashFlowItem = context.value('cashFlowItem');
      const postedEvidenceText = context.value('postedEvidence', false);
      const postedEvidence = context.fieldSources.postedEvidence;
      const hasEvidence = Boolean(postedEvidenceText && postedEvidence);
      const hasVerifiedMapping = Boolean(mapping.columns.verified);
      const verifiedText = hasVerifiedMapping ? context.value('verified', false).trim().toLowerCase() : '';
      const verified = verifiedText === 'true' || verifiedText === '已核验' ? true
        : verifiedText === 'false' || verifiedText === '未核验' ? false : undefined;
      // Legacy rows with only postedEvidence keep their existing result shape. New missing or
      // explicitly unverified rows stay in the draft calculation but never count as final evidence.
      const postedEvidenceVerified = !hasEvidence ? false : hasVerifiedMapping ? verified === true : undefined;
      records.push({
        voucherId, lineId, date, accountCode,
        debit: accountingAmount(context, 'debit'), credit: accountingAmount(context, 'credit'),
        ...(counterparty ? { counterparty } : {}), ...(documentId ? { documentId } : {}), ...(dueOn ? { dueOn } : {}),
        ...(cashFlowItem ? { cashFlowItem } : {}),
        ...(hasEvidence ? { postedEvidence } : {}),
        ...(postedEvidenceVerified !== undefined ? { postedEvidenceVerified } : {}),
        source: context.source('lineId'), fieldSources: context.fieldSources,
      });
    } catch (error) {
      rowError(context, exceptions, error instanceof Error ? error.message : String(error));
    }
  }
  return accountingResult(records, (record) => `${record.voucherId}|${record.lineId}`, warnings, exceptions, table);
}

function fixedAssetAmount(context: RowContext, field: 'originalCost' | 'residualValue' | 'openingAccumulatedDepreciation' | 'openingNetBookValue' | 'additionAmount' | 'disposalCost' | 'disposalAccumulatedDepreciation' | 'disposalProceeds'): string {
  const raw = context.value(field, false);
  if (!raw) throw new Error(`Missing explicit ${field}; zero must be written as 0.00`);
  return parseCny(raw).amount;
}

export function normalizeFixedAssetCards(
  table: TablePreview,
  mapping: FixedAssetCardTableMapping,
  sourceId: string,
): NormalizationResult<FinanceFixedAssetCard> {
  const columns = resolveColumns(table, mapping.columns);
  const records: FinanceFixedAssetCard[] = [];
  const warnings: string[] = [];
  const exceptions: FinanceException[] = [];
  for (const row of table.rows) {
    if (isEmptyRow(row)) continue;
    const context = makeRowContext(table, row, columns, warnings, exceptions, sourceId);
    try {
      const assetId = context.value('assetId');
      const inServiceMonth = context.value('inServiceMonth', false);
      const usefulLifeYears = context.value('usefulLifeYears', false);
      const depreciationMethod = context.value('depreciationMethod', false);
      const depreciationRounding = context.value('depreciationRounding', false);
      const additionConvention = context.value('additionConvention', false);
      const disposalConvention = context.value('disposalConvention', false);
      const finalPeriodConvention = context.value('finalPeriodConvention', false);
      const fixedAssetAccountCode = context.value('fixedAssetAccountCode');
      const accumulatedDepreciationAccountCode = context.value('accumulatedDepreciationAccountCode');
      if (!assetId || !inServiceMonth || !usefulLifeYears || !depreciationMethod || !depreciationRounding
        || !additionConvention || !disposalConvention || !finalPeriodConvention
        || !fixedAssetAccountCode || !accumulatedDepreciationAccountCode) {
        throw new Error('Incomplete fixed asset card or explicit depreciation policy');
      }
      if (context.precisionBlocked) throw new Error('Identifier precision is unsafe; row excluded');
      records.push({
        assetId,
        originalCost: fixedAssetAmount(context, 'originalCost'),
        residualValue: fixedAssetAmount(context, 'residualValue'),
        inServiceMonth,
        usefulLifeYears,
        openingAccumulatedDepreciation: fixedAssetAmount(context, 'openingAccumulatedDepreciation'),
        openingNetBookValue: fixedAssetAmount(context, 'openingNetBookValue'),
        depreciationMethod: depreciationMethod as FinanceFixedAssetCard['depreciationMethod'],
        depreciationRounding: depreciationRounding as FinanceFixedAssetCard['depreciationRounding'],
        additionConvention: additionConvention as FinanceFixedAssetCard['additionConvention'],
        disposalConvention: disposalConvention as FinanceFixedAssetCard['disposalConvention'],
        finalPeriodConvention: finalPeriodConvention as FinanceFixedAssetCard['finalPeriodConvention'],
        fixedAssetAccountCode,
        accumulatedDepreciationAccountCode,
        source: context.source('assetId'),
        fieldSources: context.fieldSources,
      });
    } catch (error) {
      rowError(context, exceptions, error instanceof Error ? error.message : String(error));
    }
  }
  return accountingResult(records, (record) => record.assetId, warnings, exceptions, table);
}

export function normalizeFixedAssetEvents(
  table: TablePreview,
  mapping: FixedAssetEventTableMapping,
  sourceId: string,
): NormalizationResult<FinanceFixedAssetEvent> {
  const columns = resolveColumns(table, mapping.columns);
  const records: FinanceFixedAssetEvent[] = [];
  const warnings: string[] = [];
  const exceptions: FinanceException[] = [];
  for (const row of table.rows) {
    if (isEmptyRow(row)) continue;
    const context = makeRowContext(table, row, columns, warnings, exceptions, sourceId);
    try {
      const eventId = context.value('eventId');
      const assetId = context.value('assetId');
      const eventKind = context.value('eventKind', false);
      if (!eventId || !assetId || !eventKind) throw new Error('Incomplete fixed asset event identity');
      const date = accountingDate(context, 'date', true)!;
      if (context.precisionBlocked) throw new Error('Identifier precision is unsafe; row excluded');
      records.push({
        eventId,
        assetId,
        eventKind: eventKind as FinanceFixedAssetEvent['eventKind'],
        date,
        additionAmount: fixedAssetAmount(context, 'additionAmount'),
        disposalCost: fixedAssetAmount(context, 'disposalCost'),
        disposalAccumulatedDepreciation: fixedAssetAmount(context, 'disposalAccumulatedDepreciation'),
        disposalProceeds: fixedAssetAmount(context, 'disposalProceeds'),
        source: context.source('eventId'),
        fieldSources: context.fieldSources,
      });
    } catch (error) {
      rowError(context, exceptions, error instanceof Error ? error.message : String(error));
    }
  }
  return accountingResult(records, (record) => `${record.assetId}|${record.eventId}`, warnings, exceptions, table);
}
