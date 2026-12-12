import {
  normalizeAccounts,
  normalizeBankTransactions,
  normalizeFixedAssetCards,
  normalizeFixedAssetEvents,
  normalizeInvoices,
  normalizeLedgerEntries,
  normalizeOpeningBalances,
  normalizePriorPeriodCashFlow,
  normalizePriorPeriodIncome,
  normalizeVoucherLines,
  type AccountTableMapping,
  type BankTableMapping,
  type FixedAssetCardTableMapping,
  type FixedAssetEventTableMapping,
  type InvoiceTableMapping,
  type LedgerTableMapping,
  type OpeningBalanceTableMapping,
  type PriorPeriodCashFlowTableMapping,
  type PriorPeriodIncomeTableMapping,
  type VoucherTableMapping,
} from './normalize';
import type { TablePreview } from './table';
import type {
  FinanceEngineSourceInput,
  FinanceNormalizedRecord,
  FinanceSourceCheckpoint,
  FinanceSourceKind,
  FinanceSourceMapping,
} from './engine-types';
import type { FinanceException } from './types';

export const MAX_SOURCES = 30;
export const MAX_REVISION_ITEMS = 2_000;
export const SOURCE_ID = /^[A-Za-z0-9._-]{1,80}$/;
export const COLUMN = /^[A-Z]{1,3}$/i;
export const SHA256 = /^[a-f0-9]{64}$/;

const MAPPING_FIELDS: Record<FinanceSourceKind, ReadonlySet<string>> = {
  invoice: new Set(['id', 'invoiceNumber', 'amount', 'direction', 'date', 'counterparty', 'businessKey']),
  bank: new Set(['id', 'amount', 'direction', 'date', 'counterparty', 'invoiceNumber', 'businessKey']),
  ledger: new Set(['id', 'amount', 'direction', 'date', 'matchGroupId', 'invoiceId', 'bankTransactionId', 'businessKey']),
  accounts: new Set(['accountCode', 'accountName', 'accountCategory', 'normalDirection', 'auxiliary']),
  'opening-balances': new Set(['accountCode', 'debit', 'credit', 'counterparty', 'documentId', 'dueOn']),
  vouchers: new Set(['voucherId', 'lineId', 'date', 'accountCode', 'debit', 'credit', 'counterparty', 'documentId', 'dueOn', 'cashFlowItem', 'postedEvidence', 'verified']),
  'fixed-assets': new Set(['assetId', 'originalCost', 'residualValue', 'inServiceMonth', 'usefulLifeYears', 'openingAccumulatedDepreciation', 'openingNetBookValue', 'depreciationMethod', 'depreciationRounding', 'additionConvention', 'disposalConvention', 'finalPeriodConvention', 'fixedAssetAccountCode', 'accumulatedDepreciationAccountCode']),
  'fixed-asset-events': new Set(['eventId', 'assetId', 'eventKind', 'date', 'additionAmount', 'disposalCost', 'disposalAccumulatedDepreciation', 'disposalProceeds']),
  'prior-period-income': new Set(['item', 'amount']),
  'prior-period-cash-flow': new Set(['code', 'amount']),
};

export const LEGACY_SOURCE_KINDS = new Set<FinanceSourceKind>(['invoice', 'bank', 'ledger']);
export const CLOSE_SOURCE_KINDS = new Set<FinanceSourceKind>(['accounts', 'opening-balances', 'vouchers']);
export const FIXED_ASSET_SOURCE_KINDS = new Set<FinanceSourceKind>(['fixed-assets', 'fixed-asset-events']);
export const PRIOR_SOURCE_KINDS = new Set<FinanceSourceKind>(['prior-period-income', 'prior-period-cash-flow']);

export function cloneFinanceJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function compareFinanceText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

export function validFinanceReason(reason: unknown): reason is string {
  return typeof reason === 'string' && Boolean(reason.trim()) && reason.length <= 500;
}

export function financeExceptionId(exception: FinanceException): string {
  return [
    exception.code,
    exception.recordIds.join(','),
    exception.candidateIds.join(','),
    exception.sourceRefs.map((source) => `${source.sourceId}:${source.address}:${source.field ?? ''}`).join(','),
  ].join('|');
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function validateMappingShape(mapping: FinanceSourceMapping): void {
  if (!isRecord(mapping) || !isRecord(mapping.columns)) throw new Error('来源列映射无效');
  const fixedDirection = (mapping as { direction?: string }).direction;
  if (fixedDirection !== undefined && !['debit', 'credit'].includes(fixedDirection)) {
    throw new Error('固定方向必须为 debit 或 credit');
  }
  for (const [field, column] of Object.entries(mapping.columns)) {
    if (column !== undefined && (typeof column !== 'string' || !COLUMN.test(column.trim()))) {
      throw new Error(`列映射 ${field} 必须使用 Excel 列字母`);
    }
  }
}

export function validateMappingForKind(kind: FinanceSourceKind, input: FinanceSourceMapping): FinanceSourceMapping {
  const mapping = (() => {
    if (!isRecord(input) || !isRecord(input.columns)) return input;
    const columns = Object.fromEntries(Object.entries(input.columns)
      .filter(([, column]) => typeof column !== 'string' || Boolean(column.trim()))
      .map(([field, column]) => [field, typeof column === 'string' ? column.trim() : column]));
    const rawDirection = (input as { direction?: string }).direction?.trim();
    const direction = rawDirection === 'unset' ? '' : rawDirection;
    const { direction: _direction, ...rest } = input as Record<string, unknown>;
    return {
      ...rest, columns,
      ...(direction ? { direction } : {}),
    } as FinanceSourceMapping;
  })();
  validateMappingShape(mapping);
  for (const field of Object.keys(mapping.columns)) {
    if (!MAPPING_FIELDS[kind].has(field)) {
      throw new Error(kind === 'vouchers' && ['summary', 'amount', 'direction'].includes(field)
        ? `vouchers 来源不支持列映射 ${field}；摘要/单金额方向列仅用于分录差错检查`
        : `${kind} 来源不支持列映射 ${field}`);
    }
  }
  const mappedColumns = Object.values(mapping.columns).filter((column): column is string => typeof column === 'string')
    .map((column) => column.trim().toUpperCase());
  if (new Set(mappedColumns).size !== mappedColumns.length) throw new Error(`${kind} 来源不得把多个权威字段映射到同一列`);
  const columns = mapping.columns as Record<string, string | undefined>;
  if (LEGACY_SOURCE_KINDS.has(kind)) {
    if (Boolean(columns.direction) === Boolean((mapping as { direction?: string }).direction)) {
      throw new Error(`${kind} 每个对账来源必须且只能使用方向列或固定方向之一（columns.direction=${Boolean(columns.direction)}，mapping.direction=${Boolean((mapping as { direction?: string }).direction)}）`);
    }
    if (!columns.amount) throw new Error(`${kind} 来源必须映射 amount 列`);
  }
  if (kind === 'invoice' && !(mapping as InvoiceTableMapping).columns.invoiceNumber) {
    throw new Error('invoice 来源必须映射 invoiceNumber 列');
  }
  const required = kind === 'accounts' ? ['accountCode', 'accountName', 'accountCategory', 'normalDirection', 'auxiliary']
    : kind === 'opening-balances' ? ['accountCode', 'debit', 'credit']
      : kind === 'vouchers' ? ['voucherId', 'lineId', 'date', 'accountCode', 'debit', 'credit']
        : kind === 'fixed-assets' ? ['assetId', 'originalCost', 'residualValue', 'inServiceMonth', 'usefulLifeYears', 'openingAccumulatedDepreciation', 'openingNetBookValue', 'depreciationMethod', 'depreciationRounding', 'additionConvention', 'disposalConvention', 'finalPeriodConvention', 'fixedAssetAccountCode', 'accumulatedDepreciationAccountCode']
          : kind === 'fixed-asset-events' ? ['eventId', 'assetId', 'eventKind', 'date', 'additionAmount', 'disposalCost', 'disposalAccumulatedDepreciation', 'disposalProceeds']
            : kind === 'prior-period-income' ? ['item', 'amount']
              : kind === 'prior-period-cash-flow' ? ['code', 'amount'] : [];
  for (const field of required) if (!columns[field]) throw new Error(`${kind} 来源必须映射 ${field} 列`);
  return mapping;
}

/** Structural TablePreview gate shared by the close and the journal audit (the audit may accept formula cells). */
export function validateTable(source: FinanceEngineSourceInput, options: { allowFormula?: boolean } = {}): TablePreview {
  const table = source.table;
  if (!isRecord(table)) throw new Error(`来源 ${source.id} 缺少宿主已读取的 TablePreview`);
  if (table.sheet !== source.sheet || table.range !== source.range) {
    throw new Error(`来源 ${source.id} 的 TablePreview 必须与显式 sheet/range 完全一致`);
  }
  if (table.truncated) throw new Error(`来源 ${source.id} 的读取结果被截断，请缩小 sheet/range`);
  if (!Number.isSafeInteger(table.totalRows) || table.totalRows !== table.rows.length) {
    throw new Error(`来源 ${source.id} 的 TablePreview.totalRows 必须等于实际完整行数`);
  }
  if (!Array.isArray(table.columns) || !table.columns.length || !Array.isArray(table.rows) || !Array.isArray(table.warnings)) {
    throw new Error(`来源 ${source.id} 的 TablePreview 结构无效`);
  }
  if (table.columns.some((column) => typeof column !== 'string' || !COLUMN.test(column.trim()))) {
    throw new Error(`来源 ${source.id} 的 TablePreview.columns 必须使用 Excel 列字母`);
  }
  if (new Set(table.columns.map((column) => column.trim().toUpperCase())).size !== table.columns.length) {
    throw new Error(`来源 ${source.id} 的 TablePreview.columns 不得重复`);
  }
  for (const row of table.rows) {
    if (!Array.isArray(row) || row.length !== table.columns.length) {
      throw new Error(`来源 ${source.id} 的每一行必须与 TablePreview.columns 等宽`);
    }
    for (const cell of row) {
      if (!isRecord(cell) || typeof cell.address !== 'string' || !cell.address
        || !(cell.value === null || ['string', 'number', 'boolean'].includes(typeof cell.value))) {
        throw new Error(`来源 ${source.id} 含无效 TableCell`);
      }
      if (cell.formula !== undefined && !(options.allowFormula && typeof cell.formula === 'string')) {
        throw new Error(`来源 ${source.id} 含公式单元格，权威计算不接受缓存结果`);
      }
      const address = cell.address.includes('!') ? cell.address.split('!') : [table.sheet, cell.address];
      if (address.length !== 2 || address[0] !== table.sheet || !/^[A-Z]{1,3}[1-9]\d*$/i.test(address[1]!)) {
        throw new Error(`来源 ${source.id} 的 TableCell 地址必须与 Sheet 和真实单元格一致`);
      }
    }
  }
  return cloneFinanceJson(table);
}

export function validateProvenance(source: FinanceEngineSourceInput): void {
  const provenance = source.provenance;
  if (!source.path || !provenance || provenance.originalPath !== source.path
    || typeof provenance.snapshotPath !== 'string' || !provenance.snapshotPath) {
    throw new Error(`来源 ${source.id} 缺少与授权路径一致的宿主 provenance`);
  }
  if (!Number.isSafeInteger(provenance.size) || (provenance.size as number) <= 0) {
    throw new Error(`来源 ${source.id} 的 size 元数据无效`);
  }
  if (typeof provenance.sha256 !== 'string' || !SHA256.test(provenance.sha256)) {
    throw new Error(`来源 ${source.id} 的 SHA-256 元数据无效`);
  }
}

export function checkpointSource(input: FinanceEngineSourceInput): FinanceSourceCheckpoint {
  if (!isRecord(input)) throw new Error('来源配置无效');
  if (!SOURCE_ID.test(input.id)) throw new Error('来源 id 须为 1–80 位字母、数字、点、下划线或连字符');
  if (![...LEGACY_SOURCE_KINDS, ...CLOSE_SOURCE_KINDS, ...FIXED_ASSET_SOURCE_KINDS, ...PRIOR_SOURCE_KINDS].includes(input.kind)) {
    throw new Error('来源类型必须为 invoice、bank、ledger、accounts、opening-balances、vouchers、fixed-assets 或 fixed-asset-events');
  }
  if (typeof input.sheet !== 'string' || !input.sheet.trim() || typeof input.range !== 'string' || !input.range.trim()) {
    throw new Error(`来源 ${input.id} 必须明确 sheet 与 range`);
  }
  if (typeof input.hasHeader !== 'boolean') throw new Error(`来源 ${input.id} 必须明确 hasHeader`);
  const mapping = validateMappingForKind(input.kind, input.mapping);
  validateProvenance(input);
  const table = validateTable(input);
  return {
    id: input.id,
    kind: input.kind,
    name: input.name?.trim() || input.id,
    ...(input.path ? { path: input.path } : {}),
    sheet: input.sheet,
    range: input.range,
    hasHeader: input.hasHeader,
    mapping: cloneFinanceJson(mapping),
    table,
    ...(input.provenance ? { provenance: cloneFinanceJson(input.provenance) } : {}),
  };
}

export function validateFinanceSourceInputs(inputs: readonly FinanceEngineSourceInput[]): FinanceSourceCheckpoint[] {
  if (!Array.isArray(inputs) || inputs.length < 2 || inputs.length > MAX_SOURCES) {
    throw new Error(`每批至少两个、至多 ${MAX_SOURCES} 个结构化来源`);
  }
  const sources = inputs.map(checkpointSource);
  if (new Set(sources.map((source) => source.id)).size !== sources.length) throw new Error('来源 id 不得重复');
  // 完整期末结账来源（accounts+opening-balances+vouchers）齐全时，允许纯结账场景不强制 invoice+bank。
  const hasFullCloseSources = ([...CLOSE_SOURCE_KINDS] as FinanceSourceKind[]).every((kind) => sources.some((source) => source.kind === kind));
  if (!hasFullCloseSources && (!sources.some((source) => source.kind === 'invoice') || !sources.some((source) => source.kind === 'bank'))) {
    throw new Error('对账场景必须至少提供一个 invoice 来源和一个 bank 来源；纯期末结账可只提供 accounts、opening-balances、vouchers');
  }
  const closeSourceCount = sources.filter((source) => CLOSE_SOURCE_KINDS.has(source.kind)).length;
  if (closeSourceCount > 0 && !([...CLOSE_SOURCE_KINDS] as FinanceSourceKind[]).every((kind) => sources.some((source) => source.kind === kind))) {
    throw new Error('期末结账必须同时提供 accounts、opening-balances 和 vouchers 来源');
  }
  const fixedAssetSourceCount = sources.filter((source) => FIXED_ASSET_SOURCE_KINDS.has(source.kind)).length;
  if (fixedAssetSourceCount > 0 && closeSourceCount === 0) throw new Error('固定资产勾稽必须同时提供完整期末结账来源');
  if (fixedAssetSourceCount > 0 && !sources.some((source) => source.kind === 'fixed-assets')) {
    throw new Error('固定资产追加/处置来源必须同时提供 fixed-assets 卡片来源');
  }
  return sources;
}

function withoutHeader(table: TablePreview, hasHeader: boolean): TablePreview {
  if (!hasHeader) return table;
  return { ...table, rows: table.rows.slice(1), totalRows: Math.max(0, table.totalRows - 1) };
}

export function normalizeFinanceCheckpointSource(source: FinanceSourceCheckpoint): FinanceSourceCheckpoint {
  const next = checkpointSource(source);
  const table = withoutHeader(next.table, next.hasHeader);
  let normalized;
  switch (next.kind) {
    case 'invoice': normalized = normalizeInvoices(table, next.mapping as InvoiceTableMapping, next.id); break;
    case 'bank': normalized = normalizeBankTransactions(table, next.mapping as BankTableMapping, next.id); break;
    case 'ledger': normalized = normalizeLedgerEntries(table, next.mapping as LedgerTableMapping, next.id); break;
    case 'accounts': normalized = normalizeAccounts(table, next.mapping as AccountTableMapping, next.id); break;
    case 'opening-balances': normalized = normalizeOpeningBalances(table, next.mapping as OpeningBalanceTableMapping, next.id); break;
    case 'vouchers': normalized = normalizeVoucherLines(table, next.mapping as VoucherTableMapping, next.id); break;
    case 'fixed-assets': normalized = normalizeFixedAssetCards(table, next.mapping as FixedAssetCardTableMapping, next.id); break;
    case 'fixed-asset-events': normalized = normalizeFixedAssetEvents(table, next.mapping as FixedAssetEventTableMapping, next.id); break;
    case 'prior-period-income': normalized = normalizePriorPeriodIncome(table, next.mapping as PriorPeriodIncomeTableMapping, next.id); break;
    case 'prior-period-cash-flow': normalized = normalizePriorPeriodCashFlow(table, next.mapping as PriorPeriodCashFlowTableMapping, next.id); break;
  }
  next.normalized = {
    records: normalized.records as FinanceNormalizedRecord[],
    warnings: normalized.warnings,
    exceptions: normalized.exceptions,
  };
  return next;
}
