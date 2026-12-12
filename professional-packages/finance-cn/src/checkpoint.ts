import {
  attachLedgerEntries,
  canonicalFinancePeriod,
  recalculatePeriodProjection,
  reconcileFinance,
  validateMatchConservation,
} from './match';
import { canonicalCny, compareCny, subtractCny, sumCny } from './money';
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
import { canonicalPriorPeriodActivity, hasPriorPeriodSources } from './prior-period';
import { calculateAccountingClose, daysBetween } from './accounting-close';
import { calculateFinancialManagement } from './financialManagement';
import { canonical } from './stable';
import type { FinanceFixedAssetCard, FinanceFixedAssetEvent } from './fixed-assets';
import type {
  FinanceAccount,
  FinanceCloseAdjustmentInput,
  FinanceOpeningBalance,
  FinanceVoucherLine,
} from './accounting-types';
import { summarizeReconciliation } from './report';
import type { TablePreview } from './table';
import type {
  FinanceAmountOverride,
  FinanceAmountOverrideInput,
  FinanceEngineCheckpoint,
  FinanceEngineInput,
  FinanceEngineSourceInput,
  FinanceManualAllocation,
  FinanceManualAllocationInput,
  FinanceMappingOverrideInput,
  FinanceNormalizedRecord,
  FinanceSourceAudit,
  FinanceSourceCheckpoint,
  FinanceSourceKind,
  FinanceSourceMapping,
  FinanceSourceRevision,
} from './engine-types';
import type {
  BankTransaction,
  FinanceException,
  InvoiceRecord,
  LedgerEntry,
  MatchAllocation,
  MatchGroup,
  ReconciliationResult,
} from './types';

const MAX_SOURCES = 30;
const MAX_REVISION_ITEMS = 2_000;
const SOURCE_ID = /^[A-Za-z0-9._-]{1,80}$/;
const COLUMN = /^[A-Z]{1,3}$/i;
const SHA256 = /^[a-f0-9]{64}$/;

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

const LEGACY_SOURCE_KINDS = new Set<FinanceSourceKind>(['invoice', 'bank', 'ledger']);
const CLOSE_SOURCE_KINDS = new Set<FinanceSourceKind>(['accounts', 'opening-balances', 'vouchers']);
const FIXED_ASSET_SOURCE_KINDS = new Set<FinanceSourceKind>(['fixed-assets', 'fixed-asset-events']);
const PRIOR_SOURCE_KINDS = new Set<FinanceSourceKind>(['prior-period-income', 'prior-period-cash-flow']);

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

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function validateMappingShape(mapping: FinanceSourceMapping): void {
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

function validateMappingForKind(kind: FinanceSourceKind, input: FinanceSourceMapping): FinanceSourceMapping {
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

function checkpointSource(input: FinanceEngineSourceInput): FinanceSourceCheckpoint {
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

function recordsOfKind<T extends FinanceNormalizedRecord>(sources: readonly FinanceSourceCheckpoint[], kind: FinanceSourceKind): T[] {
  return sources.filter((source) => source.kind === kind)
    .flatMap((source) => (source.normalized?.records ?? []).map((record) => cloneFinanceJson(record))) as T[];
}

function applyAmountOverrides(
  invoices: InvoiceRecord[],
  banks: BankTransaction[],
  ledger: LedgerEntry[],
  overrides: readonly FinanceAmountOverride[],
): void {
  for (const override of overrides) {
    if (!validFinanceReason(override.reason)) throw new Error('金额修订必须填写不超过 500 字的理由');
    const amount = canonicalCny(override.amount);
    if (compareCny(amount, '0.00') <= 0) throw new Error('修订金额必须大于 0.00');
    const records: Array<InvoiceRecord | BankTransaction | LedgerEntry> = override.kind === 'invoice' ? invoices
      : override.kind === 'bank' ? banks : ledger;
    const matches = records.filter((record) => record.id === override.recordId);
    if (matches.length !== 1) throw new Error(`金额修订必须唯一命中 ${override.kind} 记录 ${override.recordId}`);
    matches[0].amount = amount;
  }
}

function applyManualAllocations(result: ReconciliationResult, inputs: readonly FinanceManualAllocation[]): ReconciliationResult {
  if (!inputs.length) return result;
  const byGroup = new Map<string, FinanceManualAllocation[]>();
  const pairs = new Set(result.groups.flatMap((group) => group.allocations.map((allocation) => `${allocation.invoiceId}|${allocation.bankTransactionId}`)));
  for (const input of inputs) {
    if (!input.groupId.trim() || !validFinanceReason(input.reason)) throw new Error('人工分摊缺少匹配组或理由');
    const amount = canonicalCny(input.amount);
    if (compareCny(amount, '0.00') <= 0) throw new Error('人工分摊金额必须大于 0.00');
    const pair = `${input.invoiceId}|${input.bankTransactionId}`;
    if (pairs.has(pair)) throw new Error(`人工分摊重复：${pair}`);
    pairs.add(pair);
    const groupId = input.groupId.trim();
    byGroup.set(groupId, [...(byGroup.get(groupId) ?? []), input]);
  }
  const groupOnlyInvoices = new Set(result.groups.filter((group) => group.groupOnly).flatMap((group) => group.invoiceIds));
  const groupOnlyBanks = new Set(result.groups.filter((group) => group.groupOnly).flatMap((group) => group.bankTransactionIds));
  const allocatedInvoices = new Map<string, string[]>();
  const allocatedBanks = new Map<string, string[]>();
  for (const group of result.groups) for (const allocation of group.allocations) {
    allocatedInvoices.set(allocation.invoiceId, [...(allocatedInvoices.get(allocation.invoiceId) ?? []), allocation.amount]);
    allocatedBanks.set(allocation.bankTransactionId, [...(allocatedBanks.get(allocation.bankTransactionId) ?? []), allocation.amount]);
  }
  const remainingInvoices = new Map(result.invoices.map((record) => [record.id, subtractCny(record.amount, sumCny(allocatedInvoices.get(record.id) ?? []))]));
  const remainingBanks = new Map(result.bankTransactions.map((record) => [record.id, subtractCny(record.amount, sumCny(allocatedBanks.get(record.id) ?? []))]));
  const eligible = (record: InvoiceRecord | BankTransaction): boolean => {
    if (!result.period || record.opening) return true;
    return Boolean(record.date && record.date >= result.period.start && record.date <= result.period.end);
  };
  const manualGroups: MatchGroup[] = [];
  for (const [groupId, allocations] of [...byGroup.entries()].sort(([left], [right]) => compareFinanceText(left, right))) {
    const invoiceIds = [...new Set(allocations.map((item) => item.invoiceId))].sort(compareFinanceText);
    const bankIds = [...new Set(allocations.map((item) => item.bankTransactionId))].sort(compareFinanceText);
    if (invoiceIds.length > 1 && bankIds.length > 1) throw new Error('人工分摊不得为 N:M 虚构逐笔 allocation，请保留 group-only 复核');
    if (invoiceIds.some((id) => groupOnlyInvoices.has(id)) || bankIds.some((id) => groupOnlyBanks.has(id))) {
      throw new Error('group-only 记录不得转为逐笔人工分摊');
    }
    const invoices = invoiceIds.map((id) => result.invoices.filter((record) => record.id === id));
    const banks = bankIds.map((id) => result.bankTransactions.filter((record) => record.id === id));
    if (invoices.some((records) => records.length !== 1) || banks.some((records) => records.length !== 1)) {
      throw new Error(`人工分摊组 ${groupId} 的记录引用缺失、不唯一或已 deferred`);
    }
    const invoiceRecords = invoices.map((records) => records[0]);
    const bankRecords = banks.map((records) => records[0]);
    if ([...invoiceRecords, ...bankRecords].some((record) => !eligible(record))) {
      throw new Error(`人工分摊组 ${groupId} 含缺日期或期间外记录`);
    }
    const direction = invoiceRecords[0].direction;
    if ([...invoiceRecords, ...bankRecords].some((record) => record.direction !== direction)) {
      throw new Error(`人工分摊组 ${groupId} 的方向不一致`);
    }
    const normalizedAllocations: MatchAllocation[] = allocations.map((item) => ({
      invoiceId: item.invoiceId,
      bankTransactionId: item.bankTransactionId,
      amount: canonicalCny(item.amount),
    })).sort((left, right) => compareFinanceText(`${left.invoiceId}|${left.bankTransactionId}`, `${right.invoiceId}|${right.bankTransactionId}`));
    const invoiceTotal = sumCny(invoiceIds.map((id) => remainingInvoices.get(id) ?? '0.00'));
    const bankTotal = sumCny(bankIds.map((id) => remainingBanks.get(id) ?? '0.00'));
    if (invoiceIds.some((id) => compareCny(remainingInvoices.get(id) ?? '0.00', '0.00') <= 0)
      || bankIds.some((id) => compareCny(remainingBanks.get(id) ?? '0.00', '0.00') <= 0)) {
      throw new Error(`人工分摊组 ${groupId} 含已无可用余额的记录`);
    }
    const matchedAmount = sumCny(normalizedAllocations.map((allocation) => allocation.amount));
    const oneToOne = invoiceIds.length === 1 && bankIds.length === 1;
    if (!oneToOne && (compareCny(invoiceTotal, bankTotal) !== 0 || compareCny(matchedAmount, invoiceTotal) !== 0)) {
      throw new Error('人工 1:N/N:1 仅接受当前可用余额双侧相等且完整分配；部分分摊请按 1:1 分组');
    }
    for (const allocation of normalizedAllocations) {
      const invoiceRemaining = remainingInvoices.get(allocation.invoiceId) ?? '0.00';
      const bankRemaining = remainingBanks.get(allocation.bankTransactionId) ?? '0.00';
      if (compareCny(allocation.amount, invoiceRemaining) > 0 || compareCny(allocation.amount, bankRemaining) > 0) {
        throw new Error(`人工分摊 ${allocation.invoiceId}|${allocation.bankTransactionId} 超过当前可用余额`);
      }
      remainingInvoices.set(allocation.invoiceId, subtractCny(invoiceRemaining, allocation.amount));
      remainingBanks.set(allocation.bankTransactionId, subtractCny(bankRemaining, allocation.amount));
    }
    const invoiceRemainder = subtractCny(invoiceTotal, matchedAmount);
    const bankRemainder = subtractCny(bankTotal, matchedAmount);
    const id = `manual:${encodeURIComponent(groupId)}:${invoiceIds.map(encodeURIComponent).join(',')}:${bankIds.map(encodeURIComponent).join(',')}`;
    if (result.groups.some((group) => group.id === id) || manualGroups.some((group) => group.id === id)) throw new Error(`人工匹配组 ID 重复：${id}`);
    manualGroups.push({
      id,
      kind: oneToOne ? 'strong-reference' : 'exact-subset',
      status: compareCny(invoiceRemainder, '0.00') > 0 ? 'partial'
        : compareCny(bankRemainder, '0.00') > 0 ? 'overpaid' : 'matched',
      direction,
      invoiceIds,
      bankTransactionIds: bankIds,
      invoiceTotal,
      bankTotal,
      matchedAmount,
      invoiceRemainder,
      bankRemainder,
      allocations: normalizedAllocations,
      ledgerEntryIds: [],
      groupOnly: false,
    });
  }

  const attachedLedgerIds = new Set(result.ledgerAttachments.map((item) => item.ledgerEntryId));
  const attached = attachLedgerEntries(manualGroups, result.ledgerEntries.filter((entry) => !attachedLedgerIds.has(entry.id)));
  const groups = [...result.groups, ...attached.groups].sort((left, right) => compareFinanceText(left.id, right.id));
  const conservation = validateMatchConservation(groups, result.invoices, result.bankTransactions);
  if (conservation.length) throw new Error(`人工分摊未通过守恒校验：${conservation.map((item) => item.message).join('；')}`);
  const manuallyGrouped = new Set(manualGroups.flatMap((group) => [...group.invoiceIds, ...group.bankTransactionIds]));
  const newlyAttachedLedger = new Set(attached.attachments.map((item) => item.ledgerEntryId));
  const manualStatusExceptions: FinanceException[] = attached.groups.flatMap((group) => {
    if (group.status !== 'partial' && group.status !== 'overpaid') return [];
    const invoiceSources = result.invoices.filter((record) => group.invoiceIds.includes(record.id)).map((record) => record.source);
    const bankSources = result.bankTransactions.filter((record) => group.bankTransactionIds.includes(record.id)).map((record) => record.source);
    return [{
      code: group.status === 'partial' ? 'partial-match' as const : 'over-match' as const,
      severity: 'warning' as const,
      message: group.status === 'partial'
        ? `人工匹配组 ${group.id} 尚有发票余额 ${group.invoiceRemainder}`
        : `人工匹配组 ${group.id} 尚有银行流水余额 ${group.bankRemainder}`,
      recordIds: [...group.invoiceIds, ...group.bankTransactionIds],
      candidateIds: [group.id],
      sourceRefs: [...invoiceSources, ...bankSources],
    }];
  });
  const exceptions = [
    ...result.exceptions.filter((exception) => {
      if (['unmatched-invoice', 'unmatched-bank-transaction'].includes(exception.code)
        && exception.recordIds.some((id) => manuallyGrouped.has(id))) return false;
      if (exception.code === 'ledger-unattached' && exception.recordIds.every((id) => newlyAttachedLedger.has(id))) return false;
      return true;
    }),
    ...attached.exceptions,
    ...manualStatusExceptions,
  ];
  const next: ReconciliationResult = {
    ...result,
    groups,
    allocations: groups.flatMap((group) => group.allocations)
      .sort((left, right) => compareFinanceText(`${left.invoiceId}|${left.bankTransactionId}|${left.amount}`, `${right.invoiceId}|${right.bankTransactionId}|${right.amount}`)),
    ledgerAttachments: [...result.ledgerAttachments, ...attached.attachments]
      .sort((left, right) => compareFinanceText(`${left.ledgerEntryId}|${left.matchGroupId}`, `${right.ledgerEntryId}|${right.matchGroupId}`)),
    exceptions,
    summary: result.summary,
  };
  return recalculatePeriodProjection(next);
}

export function reconcileFinanceCheckpoint(checkpoint: FinanceEngineCheckpoint): ReconciliationResult {
  if (checkpoint.sources.some((source) => !source.normalized)) throw new Error('尚有来源未完成规范化');
  const invoices = recordsOfKind<InvoiceRecord>(checkpoint.sources, 'invoice');
  const bankTransactions = recordsOfKind<BankTransaction>(checkpoint.sources, 'bank');
  const ledgerEntries = recordsOfKind<LedgerEntry>(checkpoint.sources, 'ledger');
  applyAmountOverrides(invoices, bankTransactions, ledgerEntries, checkpoint.amountOverrides);
  const sourceExceptions = checkpoint.sources.flatMap((source) => source.normalized?.exceptions ?? []);
  const automatic = reconcileFinance({
    invoices,
    bankTransactions,
    ledgerEntries,
    period: checkpoint.period,
    openingEvidence: checkpoint.openingEvidence,
    openingItems: checkpoint.openingItems,
    requireOpeningFingerprint: true,
  });
  const combined: ReconciliationResult = {
    ...automatic,
    exceptions: [...automatic.exceptions, ...sourceExceptions],
  };
  combined.summary = summarizeReconciliation(combined);
  return applyManualAllocations(combined, checkpoint.manualAllocations);
}

function financeSourceAudit(source: FinanceSourceCheckpoint): FinanceSourceAudit {
  if (!source.normalized) throw new Error(`来源 ${source.id} 尚未规范化`);
  return {
    id: source.id,
    kind: source.kind,
    name: source.name,
    ...(source.path ? { path: source.path } : {}),
    sheet: source.sheet,
    range: source.range,
    hasHeader: source.hasHeader,
    mapping: cloneFinanceJson(source.mapping),
    recordCount: source.normalized.records.length,
    warnings: [...source.normalized.warnings],
    ...(source.provenance ? { provenance: cloneFinanceJson(source.provenance) } : {}),
  };
}

export function financeSourceAudits(checkpoint: FinanceEngineCheckpoint): FinanceSourceAudit[] {
  return checkpoint.sources.map(financeSourceAudit);
}

export function createFinanceCheckpoint(input: FinanceEngineInput): FinanceEngineCheckpoint {
  if (input.revision !== 1) throw new Error('run 必须使用 revision=1');
  if (input.sourceRevisions?.length) throw new Error('run 不得包含 sourceRevisions；来源修订只能从已有 1.6.0 检查点创建');
  if (!input.period) throw new Error('run 必须显式提供 period，旧历史结果须由旧版本读取');
  if (input.closeAdjustments?.length) throw new Error('初始 run 不得包含结账调整，请先建立原始凭证 revision');
  const sources = validateFinanceSourceInputs(input.sources ?? []);
  const hasCloseSources = sources.some((source) => CLOSE_SOURCE_KINDS.has(source.kind));
  if (hasCloseSources && !input.closePolicy) throw new Error('期末结账必须显式提供 closePolicy');
  if (!hasCloseSources && input.closePolicy) throw new Error('没有完整结账来源时不得单独提供 closePolicy');
  const priorPeriodActivity = canonicalPriorPeriodActivity(input.priorPeriodActivity, canonicalFinancePeriod(input.period), input.closePolicy, sources);
  if (hasPriorPeriodSources(sources) && !priorPeriodActivity) throw new Error('比较期表格来源必须同时提供 priorPeriodActivity，不得只修改来源文件');
  return {
    schemaVersion: 1,
    engineVersion: 'finance-cn-1.12.0',
    requestId: input.requestId.trim(),
    title: input.title?.trim() || '财务对账与期末结账',
    lineageId: input.requestId.trim(),
    revision: 1,
    period: canonicalFinancePeriod(input.period),
    ...(priorPeriodActivity ? { priorPeriodActivity } : {}),
    ...(input.openingEvidence ? { openingEvidence: cloneFinanceJson(input.openingEvidence) } : {}),
    openingItems: cloneFinanceJson(input.openingItems ?? []),
    ...(input.closePolicy ? { closePolicy: cloneFinanceJson(input.closePolicy) } : {}),
    ...(input.financialManagement ? { financialManagementInput: cloneFinanceJson(input.financialManagement) } : {}),
    closeAdjustments: [],
    sources,
    amountOverrides: [],
    mappingOverrides: [],
    manualAllocations: [],
    sourceRevisions: [],
    pendingActions: [],
    reviewDecisions: [],
    deliveryPreparations: [],
    publications: [],
  };
}

function validateRevisionArrays(input: FinanceEngineInput): void {
  if (input.closePolicy !== undefined) throw new Error('revise 不得静默替换 closePolicy；规则变化必须建立新的权威运行');
  const amounts = input.amountOverrides ?? [];
  const mappings = input.mappingOverrides ?? [];
  const manual = input.manualAllocations ?? [];
  const pending = input.pendingActions ?? [];
  const closeAdjustments = input.closeAdjustments ?? [];
  if (!amounts.length && !mappings.length && !manual.length && !pending.length && !closeAdjustments.length) {
    throw new Error('修订至少包含金额、映射、人工分摊、未决处置或结账调整变更');
  }
  if (pending.length && (amounts.length || mappings.length || manual.length || closeAdjustments.length)) {
    throw new Error('未决处置必须独立创建 revision，不得与来源金额、映射、分摊或结账调整同时变更');
  }
  if (pending.some((item) => !isRecord(item)) || closeAdjustments.some((item) => !isRecord(item))) {
    throw new Error('未决处置和结账调整记录必须是对象');
  }
  if (amounts.length + mappings.length + manual.length + pending.length + closeAdjustments.length > MAX_REVISION_ITEMS) {
    throw new Error('单次修订项目过多');
  }
  const amountKeys = new Set<string>();
  for (const item of amounts) {
    if (!['invoice', 'bank', 'ledger'].includes(item.kind) || !item.recordId?.trim() || !validFinanceReason(item.reason)) throw new Error('金额修订参数无效');
    canonicalCny(item.amount);
    const key = `${item.kind}:${item.recordId}`;
    if (amountKeys.has(key)) throw new Error('同一记录在一次修订中只能设置一次金额');
    amountKeys.add(key);
  }
  const mappingIds = new Set<string>();
  for (const item of mappings) {
    if (!item.sourceId?.trim() || !validFinanceReason(item.reason)) throw new Error('映射修订参数无效');
    validateMappingShape(item.mapping);
    if (mappingIds.has(item.sourceId)) throw new Error('同一来源在一次修订中只能设置一次映射');
    mappingIds.add(item.sourceId);
  }
  const pairs = new Set<string>();
  for (const item of manual) {
    if (!item.groupId?.trim() || !item.invoiceId?.trim() || !item.bankTransactionId?.trim() || !validFinanceReason(item.reason)) throw new Error('人工分摊参数无效');
    canonicalCny(item.amount);
    const pair = `${item.invoiceId}|${item.bankTransactionId}`;
    if (pairs.has(pair)) throw new Error('同一记录对在一次修订中只能分摊一次');
    pairs.add(pair);
  }
}

function revisionRecords<T extends FinanceAmountOverrideInput | FinanceMappingOverrideInput | FinanceManualAllocationInput>(
  items: readonly T[],
  revision: number,
): Array<T & { revision: number }> {
  return items.map((item) => ({ ...cloneFinanceJson(item), reason: item.reason.trim(), revision }));
}

function validFinanceIsoTimestamp(value: unknown): value is string {
  return typeof value === 'string'
    && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)
    && Number.isFinite(Date.parse(value));
}

function assertExclusiveSourceRevisionInput(previous: FinanceEngineCheckpoint, input: FinanceEngineInput): void {
  const mixed = [
    input.amountOverrides,
    input.mappingOverrides,
    input.manualAllocations,
    input.pendingActions,
    input.closeAdjustments,
  ].some((items) => items !== undefined && items.length > 0);
  if (mixed) {
    throw new Error('来源修订是独立 payload，不得混用金额、映射、人工分摊、未决处置或结账调整');
  }
  const changed = (value: unknown, previous: unknown): boolean => value !== undefined && canonical(value) !== canonical(previous);
  if (changed(input.closePolicy, previous.closePolicy) || changed(input.period, previous.period)
    || changed(input.openingEvidence, previous.openingEvidence) || changed(input.openingItems, previous.openingItems)) {
    throw new Error('来源修订不得同时变更期间、期初证据或 closePolicy');
  }
}

function assertHistoricalOverlaySources(
  previous: FinanceEngineCheckpoint,
  changedSourceIds: ReadonlySet<string>,
): void {
  if (!previous.reconciliation) throw new Error('来源修订需要已重算的上一检查点');
  const changed = (sourceId: string | undefined): boolean => Boolean(sourceId && changedSourceIds.has(sourceId));
  const reject = (message: string): never => {
    throw new Error(`来源修订使历史追加重放失效：${message}`);
  };

  for (const override of previous.mappingOverrides) {
    if (changed(override.sourceId)) reject(`映射修订 ${override.sourceId} 不得应用到替换后的来源行`);
  }
  for (const override of previous.amountOverrides) {
    const records = override.kind === 'invoice' ? previous.reconciliation.invoices
      : override.kind === 'bank' ? previous.reconciliation.bankTransactions
        : override.kind === 'ledger' ? previous.reconciliation.ledgerEntries : [];
    const targets = records.filter((record) => record.id === override.recordId);
    if (targets.some((record) => changed(record.source.sourceId))) {
      reject(`金额修订 ${override.kind}/${override.recordId} 的原始目标来源已被替换`);
    }
  }
  for (const allocation of previous.manualAllocations) {
    const invoice = previous.reconciliation.invoices.find((record) => record.id === allocation.invoiceId);
    const bank = previous.reconciliation.bankTransactions.find((record) => record.id === allocation.bankTransactionId);
    if (changed(invoice?.source.sourceId) || changed(bank?.source.sourceId)) {
      reject(`人工分摊 ${allocation.invoiceId}/${allocation.bankTransactionId} 的原始目标来源已被替换`);
    }
  }
  for (const action of previous.pendingActions) {
    const refs = [
      action.source,
      action.evidence?.source,
      ...Object.values(action.evidence?.fieldSources ?? {}),
    ];
    if (refs.some((reference) => changed(reference?.sourceId))) {
      reject(`未决处置 ${action.id} 的来源或证据单元格位于被替换来源`);
    }
    const closing = previous.reconciliation.closingItems?.find((item) => item.id === action.closingItemId);
    const record = closing?.kind === 'invoice'
      ? previous.reconciliation.invoices.find((item) => item.id === closing.recordId)
      : closing?.kind === 'bank'
        ? previous.reconciliation.bankTransactions.find((item) => item.id === closing.recordId) : undefined;
    if (changed(record?.source.sourceId)) reject(`未决处置 ${action.id} 的原始期末目标已被替换`);
  }
  const previousVouchers = recordsOfKind<FinanceVoucherLine>(previous.sources, 'vouchers');
  for (const adjustment of previous.closeAdjustments) {
    const originalSources = new Set(previousVouchers
      .filter((line) => line.voucherId === adjustment.originalVoucherId)
      .map((line) => line.source.sourceId));
    const refs = adjustment.lines.flatMap((line) => [line.source, ...Object.values(line.fieldSources ?? {})]);
    if ([...originalSources].some((sourceId) => changed(sourceId))
      || refs.some((reference) => changed(reference?.sourceId))) {
      reject(`结账调整 ${adjustment.id} 的原凭证或证据来源已被替换`);
    }
  }
}

function reviseFinanceCheckpointSources(
  previous: FinanceEngineCheckpoint,
  input: FinanceEngineInput,
): FinanceEngineCheckpoint {
  if (input.revision !== previous.revision + 1) throw new Error(`revise 必须使用 revision=${previous.revision + 1}`);
  assertExclusiveSourceRevisionInput(previous, input);
  const revisions = input.sourceRevisions;
  const descriptors = input.sources;
  if (!Array.isArray(revisions) || !revisions.length || revisions.length > MAX_SOURCES) {
    throw new Error('来源修订必须显式提供 1–30 项 sourceRevisions');
  }
  if (!Array.isArray(descriptors) || descriptors.length !== revisions.length) {
    throw new Error('来源修订 sources 必须精确包含每个变更来源描述符，不得缺失或包含未变更来源');
  }
  const descriptorIds = new Set<string>();
  for (const descriptor of descriptors) {
    if (!isRecord(descriptor) || typeof descriptor.id !== 'string' || descriptorIds.has(descriptor.id)) {
      throw new Error('来源修订描述符缺失或来源 id 重复');
    }
    descriptorIds.add(descriptor.id);
  }
  const runtimeCount = descriptors.filter((source) => source.table !== undefined || source.provenance !== undefined).length;
  if (runtimeCount !== descriptors.length
    || descriptors.some((source) => source.table === undefined || source.provenance === undefined)) {
    throw new Error('来源修订不得混合省略和提供运行时表格；每个变更来源都必须有完整 TablePreview 与宿主 provenance');
  }

  const changedSourceIds = new Set<string>();
  const next = cloneFinanceJson(previous);
  const mergedSources = cloneFinanceJson(previous.sources);
  const additions: FinanceSourceRevision[] = [];
  for (const revision of revisions) {
    if (!isRecord(revision) || !['add', 'replace'].includes(revision.operation)
      || typeof revision.sourceId !== 'string' || !SOURCE_ID.test(revision.sourceId)
      || typeof revision.newSha256 !== 'string' || !SHA256.test(revision.newSha256)
      || !validFinanceReason(revision.reason) || !validFinanceReason(revision.reviewer)
      || !validFinanceIsoTimestamp(revision.reviewedAt)) {
      throw new Error('sourceRevisions 的 add/replace、来源、哈希、理由、复核人或 reviewedAt 无效');
    }
    if (changedSourceIds.has(revision.sourceId)) throw new Error(`同一来源在一次来源修订中只能变更一次：${revision.sourceId}`);
    changedSourceIds.add(revision.sourceId);
    const descriptor = descriptors.find((source) => source.id === revision.sourceId);
    if (!descriptor) throw new Error(`来源修订 ${revision.sourceId} 缺少完整来源描述符`);
    if (descriptorIds.size !== revisions.length || !changedSourceIds.has(descriptor.id)) {
      throw new Error('来源修订存在计划外来源描述符');
    }
    const index = mergedSources.findIndex((source) => source.id === revision.sourceId);
    const existing = index >= 0 ? mergedSources[index] : undefined;
    if (revision.operation === 'add') {
      if (existing) throw new Error(`add 不得命中已存在来源：${revision.sourceId}`);
      if (revision.expectedPreviousSha256 !== undefined) throw new Error('add 不得提供 expectedPreviousSha256');
    } else {
      if (!existing) throw new Error(`replace 的来源不存在：${revision.sourceId}`);
      if (typeof revision.expectedPreviousSha256 !== 'string' || !SHA256.test(revision.expectedPreviousSha256)) {
        throw new Error('replace 必须提供有效 expectedPreviousSha256');
      }
      if (revision.expectedPreviousSha256 !== existing.provenance?.sha256) {
        throw new Error(`replace 的 expectedPreviousSha256 与冻结来源不一致：${revision.sourceId}`);
      }
      if (descriptor.kind !== existing.kind) throw new Error(`来源修订不得改变 kind：${revision.sourceId}`);
    }
    const changedSource = checkpointSource(descriptor);
    if (!changedSource.provenance || changedSource.provenance.sha256 !== revision.newSha256) {
      throw new Error(`newSha256 必须与来源 ${revision.sourceId} 的新宿主 provenance.sha256 完全一致`);
    }
    if (index >= 0) mergedSources[index] = changedSource;
    else mergedSources.push(changedSource);
    const normalized = normalizeFinanceCheckpointSource(changedSource);
    additions.push({
      operation: revision.operation,
      sourceId: revision.sourceId,
      ...(revision.operation === 'replace' ? { expectedPreviousSha256: revision.expectedPreviousSha256! } : {}),
      newSha256: revision.newSha256,
      reason: revision.reason.trim(),
      reviewer: revision.reviewer.trim(),
      reviewedAt: revision.reviewedAt,
      revision: input.revision,
      source: financeSourceAudit(normalized),
    });
  }
  for (const descriptorId of descriptorIds) {
    if (!changedSourceIds.has(descriptorId)) throw new Error(`来源修订包含计划外来源描述符：${descriptorId}`);
  }
  if (mergedSources.length > MAX_SOURCES) throw new Error(`来源修订后来源数不得超过 ${MAX_SOURCES}`);
  next.sources = validateFinanceSourceInputs(mergedSources);
  const priorSourceChanged = [...changedSourceIds].some((sourceId) => {
    const kind = previous.sources.find((source) => source.id === sourceId)?.kind
      ?? mergedSources.find((source) => source.id === sourceId)?.kind;
    return kind === 'prior-period-income' || kind === 'prior-period-cash-flow';
  });
  if (priorSourceChanged) {
    if (input.priorPeriodActivity === undefined) throw new Error('替换比较期来源必须同时提供更新后的 priorPeriodActivity，禁止沿用旧比较金额');
    next.priorPeriodActivity = cloneFinanceJson(input.priorPeriodActivity);
  } else if (input.priorPeriodActivity !== undefined && canonical(input.priorPeriodActivity) !== canonical(previous.priorPeriodActivity)) {
    throw new Error('未替换比较期来源时不得单独变更 priorPeriodActivity');
  }
  assertHistoricalOverlaySources(previous, changedSourceIds);
  next.requestId = input.requestId.trim();
  next.parentRequestId = previous.requestId;
  next.revision = input.revision;
  if (input.title?.trim()) next.title = input.title.trim();
  next.sourceRevisions = [...next.sourceRevisions, ...additions];
  return next;
}

export function assertFinanceSourceRevisionReplay(
  checkpoint: FinanceEngineCheckpoint,
  changedSourceIds: ReadonlySet<string>,
): void {
  if (!checkpoint.reconciliation) throw new Error('来源修订后的对账结果不完整');
  for (const action of checkpoint.pendingActions) {
    if (!checkpoint.reconciliation.closingItems?.some((item) => item.id === action.closingItemId)) {
      throw new Error(`来源修订使未决处置 ${action.id} 的期末目标失效；不得丢弃或静默退休历史记录`);
    }
  }
  const adjustmentIds = new Set(checkpoint.closeAdjustments.map((item) => item.id));
  const invalid = checkpoint.accountingClose?.exceptions.find((exception) => exception.code === 'invalid-close-adjustment'
    && exception.recordIds.some((id) => adjustmentIds.has(id)));
  if (invalid) throw new Error(`来源修订使历史结账调整失效：${invalid.message}`);
  for (const sourceId of changedSourceIds) {
    if (!checkpoint.sources.some((source) => source.id === sourceId)) {
      throw new Error(`来源修订不得删除来源：${sourceId}`);
    }
  }
}

export function reviseFinanceCheckpoint(previous: FinanceEngineCheckpoint, input: FinanceEngineInput): FinanceEngineCheckpoint {
  if (input.sourceRevisions?.length) return reviseFinanceCheckpointSources(previous, input);
  if (input.closeAdjustments?.length && !previous.closePolicy) throw new Error('没有期末结账上下文时不得追加 closeAdjustments');
  if (input.sources !== undefined) {
    const compact = (value: unknown): unknown => {
      if (typeof value === 'string') {
        const text = value.trim();
        return text === 'unset' ? '' : text;
      }
      if (Array.isArray(value)) return value.map(compact);
      if (value && typeof value === 'object') {
        return Object.fromEntries(Object.entries(value as Record<string, unknown>)
          .map(([key, child]) => [key, compact(child)] as const)
          .filter(([, child]) => child !== '' && child !== undefined && child !== null
            && !(child && typeof child === 'object' && !Array.isArray(child) && Object.keys(child).length === 0)));
      }
      return value;
    };
    const configuration = (sources: readonly FinanceEngineSourceInput[]) => compact(sources.map((source) => ({
      id: source.id, kind: source.kind, path: source.path,
      sheet: source.sheet, range: source.range, hasHeader: source.hasHeader, mapping: source.mapping,
    })));
    const differencePath = (left: unknown, right: unknown, at = ''): string => {
      if (Object.is(left, right)) return '';
      if (!left || !right || typeof left !== 'object' || typeof right !== 'object' || Array.isArray(left) !== Array.isArray(right)) {
        return `${at || 'root'}[${Array.isArray(left) ? 'array' : typeof left}/${Array.isArray(right) ? 'array' : typeof right}]`;
      }
      const keys = [...new Set([...Object.keys(left), ...Object.keys(right)])].sort();
      for (const key of keys) {
        const child = differencePath((left as Record<string, unknown>)[key], (right as Record<string, unknown>)[key], `${at}.${key}`);
        if (child) return child;
      }
      return '';
    };
    const runtimeCounts = input.sources.filter((source) => source.table !== undefined || source.provenance !== undefined).length;
    if (runtimeCounts !== 0 && runtimeCounts !== input.sources.length) {
      throw new Error('revise 的来源不得混合省略和提供运行时表格');
    }
    if (runtimeCounts === 0) {
      const received = configuration(input.sources);
      const existing = configuration(previous.sources);
      if (canonical(received) !== canonical(existing)) {
        throw new Error(`revise 不隐式合并新表格 sources；继承来源配置必须完全一致（${differencePath(received, existing) || 'root'}）`);
      }
    } else {
      let inherited = '';
      try {
        inherited = canonical(validateFinanceSourceInputs(input.sources).map(normalizeFinanceCheckpointSource));
      } catch {
        throw new Error('revise 不隐式合并新表格 sources；提供的运行时表格必须与冻结副本完全一致');
      }
      if (inherited !== canonical(previous.sources)) {
        throw new Error('revise 不隐式合并新表格 sources；提供的运行时表格必须与冻结副本完全一致');
      }
    }
  }
  if (input.revision !== previous.revision + 1) throw new Error(`revise 必须使用 revision=${previous.revision + 1}`);
  validateRevisionArrays(input);
  const next = cloneFinanceJson(previous);
  next.requestId = input.requestId.trim();
  next.parentRequestId = previous.requestId;
  next.revision = input.revision;
  if (input.title?.trim()) next.title = input.title.trim();
  next.amountOverrides = [
    ...next.amountOverrides,
    ...revisionRecords(input.amountOverrides ?? [], input.revision),
  ];
  next.mappingOverrides = [
    ...next.mappingOverrides,
    ...revisionRecords(input.mappingOverrides ?? [], input.revision),
  ];
  next.manualAllocations = [
    ...next.manualAllocations,
    ...revisionRecords(input.manualAllocations ?? [], input.revision),
  ];
  next.pendingActions = [
    ...(next.pendingActions ?? []),
    ...(input.pendingActions ?? []).map((item) => ({
      ...cloneFinanceJson(item),
      ownerId: item.ownerId.trim(), note: item.note.trim(), reviewer: item.reviewer.trim(), revision: input.revision,
    })),
  ];
  next.closeAdjustments = [
    ...(next.closeAdjustments ?? []),
    ...(input.closeAdjustments ?? []).map((item: FinanceCloseAdjustmentInput) => ({
      ...cloneFinanceJson(item), reason: item.reason.trim(), reviewer: item.reviewer.trim(), revision: input.revision,
    })),
  ];
  for (const override of revisionRecords(input.mappingOverrides ?? [], input.revision)) {
    const source = next.sources.find((item) => item.id === override.sourceId);
    if (!source) throw new Error(`映射修订来源不存在：${override.sourceId}`);
    source.mapping = cloneFinanceJson(validateMappingForKind(source.kind, override.mapping));
    source.normalized = undefined;
  }
  return next;
}

function validateMaterializedSourceRevisions(checkpoint: FinanceEngineCheckpoint): void {
  if (!Array.isArray(checkpoint.sourceRevisions)) throw new Error('财务检查点 sourceRevisions 无效');
  const currentAudits = new Map(financeSourceAudits(checkpoint).map((source) => [source.id, source] as const));
  const identities = new Set<string>();
  for (const value of checkpoint.sourceRevisions) {
    if (!isRecord(value) || !isRecord(value.source)) throw new Error('来源修订审计记录无效');
    const revision = value as FinanceSourceRevision;
    const source = revision.source;
    if (!['add', 'replace'].includes(revision.operation) || !SOURCE_ID.test(revision.sourceId)
      || !Number.isSafeInteger(revision.revision) || revision.revision < 2 || revision.revision > checkpoint.revision
      || !validFinanceReason(revision.reason) || !validFinanceReason(revision.reviewer)
      || !validFinanceIsoTimestamp(revision.reviewedAt) || !SHA256.test(revision.newSha256)
      || revision.sourceId !== source.id
      || ![...LEGACY_SOURCE_KINDS, ...CLOSE_SOURCE_KINDS, ...FIXED_ASSET_SOURCE_KINDS, ...PRIOR_SOURCE_KINDS].includes(source.kind)
      || typeof source.name !== 'string' || !source.name || typeof source.path !== 'string' || !source.path
      || typeof source.sheet !== 'string' || !source.sheet || typeof source.range !== 'string' || !source.range
      || typeof source.hasHeader !== 'boolean' || !Number.isSafeInteger(source.recordCount) || source.recordCount < 0
      || !Array.isArray(source.warnings) || source.warnings.some((warning) => typeof warning !== 'string')) {
      throw new Error('来源修订审计身份、来源配置或复核元数据无效');
    }
    const identity = `${revision.revision}|${revision.sourceId}`;
    if (identities.has(identity)) throw new Error(`来源修订审计重复：${identity}`);
    identities.add(identity);
    if (revision.operation === 'add') {
      if (revision.expectedPreviousSha256 !== undefined) throw new Error('add 审计不得包含 expectedPreviousSha256');
    } else if (typeof revision.expectedPreviousSha256 !== 'string' || !SHA256.test(revision.expectedPreviousSha256)) {
      throw new Error('replace 审计缺少 expectedPreviousSha256');
    }
    validateMappingForKind(source.kind, source.mapping);
    if (!source.provenance || source.provenance.originalPath !== source.path
      || typeof source.provenance.snapshotPath !== 'string' || !source.provenance.snapshotPath
      || !Number.isSafeInteger(source.provenance.size) || (source.provenance.size as number) <= 0
      || source.provenance.sha256 !== revision.newSha256 || !SHA256.test(source.provenance.sha256)) {
      throw new Error(`来源修订 ${revision.sourceId} 的审计 provenance 或 newSha256 无效`);
    }
    if (revision.revision === checkpoint.revision) {
      const current = currentAudits.get(revision.sourceId);
      if (!current || canonical(current) !== canonical(source)) {
        throw new Error(`当前来源 ${revision.sourceId} 与来源修订审计快照不一致`);
      }
    }
  }
}

/** Civil days in the period, inclusive of both endpoints (turnover-day ratios). */
function financePeriodCivilDays(period: { start: string; end: string }): number {
  const days = daysBetween(period.start, period.end) + 1;
  if (!Number.isSafeInteger(days) || days <= 0) throw new Error(`期间天数无效：${period.start}..${period.end}`);
  return days;
}

/** Recompute from source previews rather than trusting persisted normalized records or summaries. */
export function materializeFinanceCheckpoint(input: FinanceEngineCheckpoint): FinanceEngineCheckpoint {
  if (!isRecord(input) || input.schemaVersion !== 1 || input.engineVersion !== 'finance-cn-1.12.0') {
    throw new Error('财务检查点版本不兼容');
  }
  if (typeof input.requestId !== 'string' || !input.requestId.trim() || input.requestId.length > 200
    || typeof input.lineageId !== 'string' || !input.lineageId.trim()
    || !Number.isSafeInteger(input.revision) || input.revision < 1) {
    throw new Error('财务检查点身份或 revision 无效');
  }
  const next = cloneFinanceJson(input);
  next.period = canonicalFinancePeriod(next.period);
  if (!Array.isArray(next.openingItems)) throw new Error('财务检查点 openingItems 无效；旧历史结果须由旧版本读取');
  if (next.pendingActions === undefined) next.pendingActions = [];
  if (!Array.isArray(next.pendingActions)) throw new Error('财务检查点 pendingActions 无效');
  if (next.closeAdjustments === undefined) next.closeAdjustments = [];
  if (!Array.isArray(next.closeAdjustments)) throw new Error('财务检查点 closeAdjustments 无效');
  next.sources = validateFinanceSourceInputs(next.sources).map(normalizeFinanceCheckpointSource);
  const priorPeriodActivity = canonicalPriorPeriodActivity(next.priorPeriodActivity, next.period, next.closePolicy, next.sources);
  if (priorPeriodActivity) next.priorPeriodActivity = priorPeriodActivity;
  else delete next.priorPeriodActivity;
  if (hasPriorPeriodSources(next.sources) && !priorPeriodActivity) throw new Error('比较期来源与 priorPeriodActivity 必须成对出现');
  validateMaterializedSourceRevisions(next);
  next.reconciliation = reconcileFinanceCheckpoint(next);
  if (next.closePolicy) {
    next.accountingClose = calculateAccountingClose({
      period: next.period,
      accounts: recordsOfKind<FinanceAccount>(next.sources, 'accounts'),
      openingBalances: recordsOfKind<FinanceOpeningBalance>(next.sources, 'opening-balances'),
      voucherLines: recordsOfKind<FinanceVoucherLine>(next.sources, 'vouchers'),
      closePolicy: next.closePolicy,
      ...(priorPeriodActivity ? { priorPeriodActivity } : {}),
      closeAdjustments: next.closeAdjustments,
      ...(next.sources.some((source) => FIXED_ASSET_SOURCE_KINDS.has(source.kind)) ? {
        fixedAssetCards: recordsOfKind<FinanceFixedAssetCard>(next.sources, 'fixed-assets'),
        fixedAssetEvents: recordsOfKind<FinanceFixedAssetEvent>(next.sources, 'fixed-asset-events'),
      } : {}),
    });
    next.reconciliation.exceptions = [...next.reconciliation.exceptions, ...next.accountingClose.exceptions]
      .sort((left, right) => compareFinanceText(financeExceptionId(left), financeExceptionId(right)));
    next.reconciliation.summary = summarizeReconciliation(next.reconciliation);
  } else {
    delete next.accountingClose;
  }
  // 财管计算在结账之后重算：比率从三表底稿取数，其余为独立参数工具。
  if (next.financialManagementInput) {
    next.financialManagement = calculateFinancialManagement(next.financialManagementInput, {
      ...(next.accountingClose ? { accountingClose: next.accountingClose } : {}),
      periodDays: financePeriodCivilDays(next.period),
    });
  } else {
    delete next.financialManagement;
  }
  return next;
}
