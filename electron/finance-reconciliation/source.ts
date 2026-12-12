import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { RuntimeTask } from '../../src/features/runtime/api';
import type { TablePreview } from '../../src/features/documents/types';
import {
  normalizeBankTransactions,
  normalizeInvoices,
  normalizeLedgerEntries,
  type BankTableMapping,
  type InvoiceTableMapping,
  type LedgerTableMapping,
} from '../../src/features/financeCn/normalize';
import {
  attachLedgerEntries,
  canonicalCny,
  compareCny,
  reconcileFinance,
  subtractCny,
  summarizeReconciliation,
  sumCny,
  validateMatchConservation,
} from '../../src/features/financeCn';
import type {
  BankTransaction,
  FinanceException,
  InvoiceRecord,
  LedgerEntry,
  MatchAllocation,
  MatchGroup,
  ReconciliationResult,
} from '../../src/features/financeCn/types';
import type {
  FinanceAmountOverride,
  FinanceDeliveryRecord,
  FinanceManualAllocation,
  FinanceMappingOverride,
  FinanceNormalizedRecord,
  FinanceReconciliationResult,
  FinanceReconciliationRunInput,
  FinanceReviewDecision,
  FinanceSourceAudit,
  FinanceSourceInput,
  FinanceSourceKind,
  FinanceSourceMapping,
} from '../../src/features/financeCn/api';
import { readTable } from '../document-workbench/table';

const MAX_SOURCE_BYTES = 20 * 1024 * 1024;
const MAX_SOURCES = 30;

export interface FinanceSourceCheckpoint {
  id: string;
  kind: FinanceSourceKind;
  name: string;
  originalPath: string;
  snapshotPath?: string;
  size?: number;
  sha256?: string;
  sheet: string;
  range: string;
  hasHeader: boolean;
  mapping: FinanceSourceMapping;
  normalized?: {
    records: FinanceNormalizedRecord[];
    warnings: string[];
    exceptions: FinanceException[];
  };
}

export interface FinanceReconciliationCheckpoint {
  version: 1;
  request: FinanceReconciliationRunInput;
  rootDirectory: string;
  sources: FinanceSourceCheckpoint[];
  lineageId: string;
  revision: number;
  parentTaskId?: string;
  amountOverrides: FinanceAmountOverride[];
  mappingOverrides: FinanceMappingOverride[];
  manualAllocations: FinanceManualAllocation[];
  reviewDecisions: FinanceReviewDecision[];
  reconciliation?: ReconciliationResult;
  warnings?: string[];
  fingerprint?: string;
  deliveries?: FinanceDeliveryRecord[];
}

export function throwIfFinanceCancelled(signal: AbortSignal): void {
  if (signal.aborted) throw signal.reason instanceof Error ? signal.reason : new Error('财务对账已取消');
}

function canonicalJson(value: unknown): string {
  if (value === undefined) return 'null';
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)
      .map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function financeSha256(value: unknown): string {
  return createHash('sha256').update(typeof value === 'string' ? value : canonicalJson(value)).digest('hex');
}

export function financeResultFingerprint(result: FinanceReconciliationResult): string {
  const { fingerprint: _fingerprint, deliveries: _deliveries, ...content } = result;
  return financeSha256(content);
}

function validReason(reason: string): boolean {
  return typeof reason === 'string' && Boolean(reason.trim()) && reason.length <= 500;
}

function validateMappingShape(mapping: FinanceSourceMapping): void {
  if (!mapping || typeof mapping !== 'object' || !mapping.columns || typeof mapping.columns !== 'object') {
    throw new Error('来源列映射无效');
  }
  if (mapping.direction !== undefined && !['debit', 'credit'].includes(mapping.direction)) {
    throw new Error('固定方向必须为 debit 或 credit');
  }
  if (Boolean(mapping.columns.direction) === Boolean(mapping.direction)) {
    throw new Error('每个来源必须且只能使用方向列或固定方向之一');
  }
  for (const [field, column] of Object.entries(mapping.columns)) {
    if (column !== undefined && (typeof column !== 'string' || !/^[A-Z]{1,3}$/i.test(column.trim()))) {
      throw new Error(`列映射 ${field} 必须使用 Excel 列字母`);
    }
  }
}

function validateMappingForKind(kind: FinanceSourceKind, mapping: FinanceSourceMapping): void {
  validateMappingShape(mapping);
  if (!mapping.columns.amount) throw new Error(`${kind} 来源必须映射 amount 列`);
  if (kind === 'invoice' && !(mapping as InvoiceTableMapping).columns.invoiceNumber) {
    throw new Error('invoice 来源必须映射 invoiceNumber 列');
  }
}

function normalizeSource(input: FinanceSourceInput): FinanceSourceCheckpoint {
  if (!input || typeof input !== 'object') throw new Error('来源配置无效');
  if (!/^[A-Za-z0-9._-]{1,80}$/.test(input.id)) throw new Error('来源 id 须为 1–80 位字母、数字、点、下划线或连字符');
  if (!['invoice', 'bank', 'ledger'].includes(input.kind)) throw new Error('来源类型必须为 invoice、bank 或 ledger');
  if (typeof input.path !== 'string' || !input.path.trim()) throw new Error(`来源 ${input.id} 缺少文件路径`);
  if (!['.xlsx', '.csv'].includes(path.extname(input.path).toLowerCase())) throw new Error(`来源 ${input.id} 仅支持 XLSX 或 CSV`);
  if (typeof input.sheet !== 'string' || !input.sheet.trim() || typeof input.range !== 'string' || !input.range.trim()) {
    throw new Error(`来源 ${input.id} 必须明确 sheet 与 range`);
  }
  if (typeof input.hasHeader !== 'boolean') throw new Error(`来源 ${input.id} 必须明确 hasHeader`);
  validateMappingForKind(input.kind, input.mapping);
  return {
    id: input.id,
    kind: input.kind,
    name: input.name?.trim() || path.basename(input.path),
    originalPath: path.resolve(input.path),
    sheet: input.sheet,
    range: input.range,
    hasHeader: input.hasHeader,
    mapping: structuredClone(input.mapping),
  };
}

export function validateFinanceRunInput(input: FinanceReconciliationRunInput): FinanceReconciliationRunInput {
  if (!input || typeof input !== 'object' || typeof input.requestId !== 'string'
    || !input.requestId.trim() || input.requestId.length > 200) throw new Error('财务对账缺少有效 requestId');
  if (!Array.isArray(input.sources) || input.sources.length < 2 || input.sources.length > MAX_SOURCES) {
    throw new Error(`每批至少两个、至多 ${MAX_SOURCES} 个结构化来源`);
  }
  const sources = input.sources.map(normalizeSource);
  if (new Set(sources.map((source) => source.id)).size !== sources.length) throw new Error('来源 id 不得重复');
  if (!sources.some((source) => source.kind === 'invoice') || !sources.some((source) => source.kind === 'bank')) {
    throw new Error('必须至少提供一个 invoice 来源和一个 bank 来源');
  }
  return { ...input, requestId: input.requestId.trim(), sources: input.sources.map((source) => structuredClone(source)) };
}

export function initialFinanceCheckpoint(
  taskId: string,
  input: FinanceReconciliationRunInput,
  rootDirectory: string,
): FinanceReconciliationCheckpoint {
  return {
    version: 1,
    request: input,
    rootDirectory,
    sources: input.sources.map(normalizeSource),
    lineageId: taskId,
    revision: 1,
    amountOverrides: [],
    mappingOverrides: [],
    manualAllocations: [],
    reviewDecisions: [],
  };
}

async function writeChunk(handle: fs.FileHandle, chunk: Buffer): Promise<void> {
  let offset = 0;
  while (offset < chunk.length) {
    const result = await handle.write(chunk, offset, chunk.length - offset);
    if (!result.bytesWritten) throw new Error('来源快照写入未完成');
    offset += result.bytesWritten;
  }
}

export async function hashFinanceFile(filePath: string): Promise<{ size: number; sha256: string }> {
  const handle = await fs.open(filePath, 'r');
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) throw new Error(`不是普通文件：${filePath}`);
    const hash = createHash('sha256');
    let size = 0;
    for await (const chunk of handle.createReadStream({ autoClose: false })) {
      hash.update(chunk);
      size += chunk.length;
    }
    return { size, sha256: hash.digest('hex') };
  } finally {
    await handle.close();
  }
}

/** Copy-then-hash in one pass. No parser ever opens the caller's original path. */
export async function freezeFinanceSource(
  source: FinanceSourceCheckpoint,
  destination: string,
  signal: AbortSignal,
): Promise<void> {
  throwIfFinanceCancelled(signal);
  let input: fs.FileHandle | undefined;
  let output: fs.FileHandle | undefined;
  let created = false;
  try {
    input = await fs.open(source.originalPath, 'r');
    const before = await input.stat();
    if (!before.isFile()) throw new Error(`来源不是普通文件：${source.name}`);
    if (before.size > MAX_SOURCE_BYTES) throw new Error(`来源 ${source.name} 超过 20 MB`);
    await fs.mkdir(path.dirname(destination), { recursive: true, mode: 0o700 });
    output = await fs.open(destination, 'wx', 0o600);
    created = true;
    const hash = createHash('sha256');
    let size = 0;
    for await (const chunk of input.createReadStream({ autoClose: false })) {
      throwIfFinanceCancelled(signal);
      hash.update(chunk);
      size += chunk.length;
      if (size > MAX_SOURCE_BYTES) throw new Error(`来源 ${source.name} 超过 20 MB`);
      await writeChunk(output, chunk);
    }
    const after = await input.stat();
    if (size !== before.size || after.size !== before.size || after.mtimeMs !== before.mtimeMs) {
      throw new Error(`来源 ${source.name} 在固化期间发生变化，请重新运行`);
    }
    await output.close();
    output = undefined;
    source.snapshotPath = destination;
    source.size = size;
    source.sha256 = hash.digest('hex');
  } catch (error) {
    if (created) await fs.rm(destination, { force: true }).catch(() => undefined);
    throw error;
  } finally {
    if (output) await output.close().catch(() => undefined);
    if (input) await input.close().catch(() => undefined);
  }
}

function withoutHeader(table: TablePreview, hasHeader: boolean): TablePreview {
  if (!hasHeader) return table;
  return { ...table, rows: table.rows.slice(1), totalRows: Math.max(0, table.totalRows - 1) };
}

export async function normalizeFinanceSource(
  source: FinanceSourceCheckpoint,
  signal: AbortSignal,
): Promise<void> {
  if (!source.snapshotPath || !source.sha256) throw new Error(`来源 ${source.id} 尚未固化`);
  const actual = await hashFinanceFile(source.snapshotPath);
  if (actual.sha256 !== source.sha256 || actual.size !== source.size) throw new Error(`来源 ${source.id} 的固化副本校验失败`);
  throwIfFinanceCancelled(signal);
  const { table: rawTable } = await readTable(source.snapshotPath, {
    sheet: source.sheet,
    range: source.range,
    maxRows: 10_001,
    strict: true,
    signal,
  });
  if (rawTable.truncated) throw new Error(`来源 ${source.id} 的读取结果被截断，请缩小 sheet/range`);
  const table = withoutHeader(rawTable, source.hasHeader);
  const normalized = source.kind === 'invoice'
    ? normalizeInvoices(table, source.mapping as InvoiceTableMapping)
    : source.kind === 'bank'
      ? normalizeBankTransactions(table, source.mapping as BankTableMapping)
      : normalizeLedgerEntries(table, source.mapping as LedgerTableMapping);
  source.normalized = {
    records: normalized.records as FinanceNormalizedRecord[],
    warnings: normalized.warnings,
    exceptions: normalized.exceptions,
  };
}

function recordsOfKind<T extends FinanceNormalizedRecord>(sources: readonly FinanceSourceCheckpoint[], kind: FinanceSourceKind): T[] {
  return sources.filter((source) => source.kind === kind)
    .flatMap((source) => (source.normalized?.records ?? []).map((record) => structuredClone(record))) as T[];
}

function applyAmountOverrides(
  invoices: InvoiceRecord[],
  banks: BankTransaction[],
  ledger: LedgerEntry[],
  overrides: readonly FinanceAmountOverride[],
): void {
  for (const override of overrides) {
    if (!validReason(override.reason)) throw new Error('金额修订必须填写不超过 500 字的理由');
    const amount = canonicalCny(override.amount);
    if (compareCny(amount, '0.00') <= 0) throw new Error('修订金额必须大于 0.00');
    const records: Array<InvoiceRecord | BankTransaction | LedgerEntry> = override.kind === 'invoice' ? invoices
      : override.kind === 'bank' ? banks : ledger;
    const matches = records.filter((record) => record.id === override.recordId);
    if (matches.length !== 1) throw new Error(`金额修订必须唯一命中 ${override.kind} 记录 ${override.recordId}`);
    matches[0].amount = amount;
  }
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function applyManualAllocations(result: ReconciliationResult, inputs: readonly FinanceManualAllocation[]): ReconciliationResult {
  if (!inputs.length) return result;
  const byGroup = new Map<string, FinanceManualAllocation[]>();
  const pairs = new Set<string>();
  for (const input of inputs) {
    if (!input.groupId.trim() || !validReason(input.reason)) throw new Error('人工分摊缺少匹配组或理由');
    canonicalCny(input.amount);
    const pair = `${input.invoiceId}|${input.bankTransactionId}`;
    if (pairs.has(pair)) throw new Error(`人工分摊重复：${pair}`);
    pairs.add(pair);
    byGroup.set(input.groupId, [...(byGroup.get(input.groupId) ?? []), input]);
  }
  const occupiedInvoices = new Set(result.groups.flatMap((group) => group.invoiceIds));
  const occupiedBanks = new Set(result.groups.flatMap((group) => group.bankTransactionIds));
  const manualGroups: MatchGroup[] = [];
  for (const [groupId, allocations] of [...byGroup.entries()].sort(([left], [right]) => compareText(left, right))) {
    const invoiceIds = [...new Set(allocations.map((item) => item.invoiceId))].sort(compareText);
    const bankIds = [...new Set(allocations.map((item) => item.bankTransactionId))].sort(compareText);
    if (invoiceIds.length > 1 && bankIds.length > 1) throw new Error('人工分摊不得为 N:M 虚构逐笔 allocation，请保留 group-only 复核');
    if (invoiceIds.some((id) => occupiedInvoices.has(id)) || bankIds.some((id) => occupiedBanks.has(id))) {
      throw new Error('人工分摊记录已被自动匹配组占用，请先修订金额或映射');
    }
    const invoices = invoiceIds.map((id) => result.invoices.filter((record) => record.id === id));
    const banks = bankIds.map((id) => result.bankTransactions.filter((record) => record.id === id));
    if (invoices.some((records) => records.length !== 1) || banks.some((records) => records.length !== 1)) {
      throw new Error(`人工分摊组 ${groupId} 的记录引用缺失或不唯一`);
    }
    const invoiceRecords = invoices.map((records) => records[0]);
    const bankRecords = banks.map((records) => records[0]);
    const direction = invoiceRecords[0].direction;
    if ([...invoiceRecords, ...bankRecords].some((record) => record.direction !== direction)) {
      throw new Error(`人工分摊组 ${groupId} 的方向不一致`);
    }
    const normalizedAllocations: MatchAllocation[] = allocations.map((item) => ({
      invoiceId: item.invoiceId,
      bankTransactionId: item.bankTransactionId,
      amount: canonicalCny(item.amount),
    })).sort((left, right) => compareText(`${left.invoiceId}|${left.bankTransactionId}`, `${right.invoiceId}|${right.bankTransactionId}`));
    const invoiceTotal = sumCny(invoiceRecords.map((record) => record.amount));
    const bankTotal = sumCny(bankRecords.map((record) => record.amount));
    const matchedAmount = sumCny(normalizedAllocations.map((allocation) => allocation.amount));
    const oneToOne = invoiceIds.length === 1 && bankIds.length === 1;
    if (!oneToOne && (compareCny(invoiceTotal, bankTotal) !== 0 || compareCny(matchedAmount, invoiceTotal) !== 0)) {
      throw new Error('人工 1:N/N:1 仅接受双侧总额相等且完整分配；部分分摊请按 1:1 分组');
    }
    const invoiceRemainder = subtractCny(invoiceTotal, matchedAmount);
    const bankRemainder = subtractCny(bankTotal, matchedAmount);
    const id = `manual:${encodeURIComponent(groupId)}:${invoiceIds.map(encodeURIComponent).join(',')}:${bankIds.map(encodeURIComponent).join(',')}`;
    if (result.groups.some((group) => group.id === id)) throw new Error(`人工匹配组 ID 重复：${id}`);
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
    invoiceIds.forEach((idValue) => occupiedInvoices.add(idValue));
    bankIds.forEach((idValue) => occupiedBanks.add(idValue));
  }

  const attachedLedgerIds = new Set(result.ledgerAttachments.map((item) => item.ledgerEntryId));
  const attached = attachLedgerEntries(manualGroups, result.ledgerEntries.filter((entry) => !attachedLedgerIds.has(entry.id)));
  const groups = [...result.groups, ...attached.groups].sort((left, right) => compareText(left.id, right.id));
  const conservation = validateMatchConservation(groups, result.invoices, result.bankTransactions);
  if (conservation.length) throw new Error(`人工分摊未通过守恒校验：${conservation.map((item) => item.message).join('；')}`);
  const manuallyGrouped = new Set([...occupiedInvoices, ...occupiedBanks]);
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
      .sort((left, right) => compareText(`${left.invoiceId}|${left.bankTransactionId}|${left.amount}`, `${right.invoiceId}|${right.bankTransactionId}|${right.amount}`)),
    ledgerAttachments: [...result.ledgerAttachments, ...attached.attachments]
      .sort((left, right) => compareText(`${left.ledgerEntryId}|${left.matchGroupId}`, `${right.ledgerEntryId}|${right.matchGroupId}`)),
    exceptions,
    summary: result.summary,
  };
  next.summary = summarizeReconciliation(next);
  return next;
}

export function reconcileFinanceCheckpoint(checkpoint: FinanceReconciliationCheckpoint): ReconciliationResult {
  if (checkpoint.sources.some((source) => !source.normalized)) throw new Error('尚有来源未完成规范化');
  const invoices = recordsOfKind<InvoiceRecord>(checkpoint.sources, 'invoice');
  const bankTransactions = recordsOfKind<BankTransaction>(checkpoint.sources, 'bank');
  const ledgerEntries = recordsOfKind<LedgerEntry>(checkpoint.sources, 'ledger');
  applyAmountOverrides(invoices, bankTransactions, ledgerEntries, checkpoint.amountOverrides);
  const sourceExceptions = checkpoint.sources.flatMap((source) => source.normalized?.exceptions ?? []);
  const automatic = reconcileFinance({ invoices, bankTransactions, ledgerEntries });
  const combined: ReconciliationResult = {
    ...automatic,
    exceptions: [...automatic.exceptions, ...sourceExceptions],
  };
  combined.summary = summarizeReconciliation(combined);
  return applyManualAllocations(combined, checkpoint.manualAllocations);
}

export function financeSourceAudits(checkpoint: FinanceReconciliationCheckpoint): FinanceSourceAudit[] {
  return checkpoint.sources.map((source) => {
    if (!source.snapshotPath || source.size === undefined || !source.sha256 || !source.normalized) {
      throw new Error(`来源 ${source.id} 的审计快照不完整`);
    }
    return {
      id: source.id,
      kind: source.kind,
      name: source.name,
      originalPath: source.originalPath,
      snapshotPath: source.snapshotPath,
      size: source.size,
      sha256: source.sha256,
      sheet: source.sheet,
      range: source.range,
      hasHeader: source.hasHeader,
      mapping: structuredClone(source.mapping),
      recordCount: source.normalized.records.length,
      warnings: [...source.normalized.warnings],
    };
  });
}

export function financeResultFromCheckpoint(
  task: RuntimeTask,
  checkpoint: FinanceReconciliationCheckpoint,
): FinanceReconciliationResult {
  if (!checkpoint.reconciliation) throw new Error('对账结果检查点不完整');
  const result: FinanceReconciliationResult = {
    taskId: task.id,
    lineageId: checkpoint.lineageId,
    revision: checkpoint.revision,
    ...(checkpoint.parentTaskId ? { parentTaskId: checkpoint.parentTaskId } : {}),
    sources: financeSourceAudits(checkpoint),
    reconciliation: checkpoint.reconciliation,
    warnings: [...new Set(checkpoint.sources.flatMap((source) => source.normalized?.warnings ?? []))].sort(compareText),
    amountOverrides: structuredClone(checkpoint.amountOverrides),
    mappingOverrides: structuredClone(checkpoint.mappingOverrides),
    manualAllocations: structuredClone(checkpoint.manualAllocations),
    reviewDecisions: structuredClone(checkpoint.reviewDecisions),
    ...(checkpoint.deliveries?.length ? { deliveries: structuredClone(checkpoint.deliveries) } : {}),
    fingerprint: '',
  };
  result.fingerprint = financeResultFingerprint(result);
  return result;
}

export function validateFinanceRevisionArrays(input: {
  amountOverrides?: Array<{ kind: FinanceSourceKind; recordId: string; amount: string; reason: string }>;
  mappingOverrides?: Array<{ sourceId: string; mapping: FinanceSourceMapping; reason: string }>;
  manualAllocations?: Array<{ groupId: string; invoiceId: string; bankTransactionId: string; amount: string; reason: string }>;
}): void {
  const amounts = input.amountOverrides ?? [];
  const mappings = input.mappingOverrides ?? [];
  const manual = input.manualAllocations ?? [];
  if (!amounts.length && !mappings.length && !manual.length) throw new Error('修订至少包含金额、映射或人工分摊变更');
  if (amounts.length + mappings.length + manual.length > 2_000) throw new Error('单次修订项目过多');
  const amountKeys = new Set<string>();
  for (const item of amounts) {
    if (!['invoice', 'bank', 'ledger'].includes(item.kind) || !item.recordId?.trim() || !validReason(item.reason)) throw new Error('金额修订参数无效');
    canonicalCny(item.amount);
    const key = `${item.kind}:${item.recordId}`;
    if (amountKeys.has(key)) throw new Error('同一记录在一次修订中只能设置一次金额');
    amountKeys.add(key);
  }
  const mappingIds = new Set<string>();
  for (const item of mappings) {
    if (!item.sourceId?.trim() || !validReason(item.reason)) throw new Error('映射修订参数无效');
    validateMappingShape(item.mapping);
    if (mappingIds.has(item.sourceId)) throw new Error('同一来源在一次修订中只能设置一次映射');
    mappingIds.add(item.sourceId);
  }
  const pairs = new Set<string>();
  for (const item of manual) {
    if (!item.groupId?.trim() || !item.invoiceId?.trim() || !item.bankTransactionId?.trim() || !validReason(item.reason)) throw new Error('人工分摊参数无效');
    canonicalCny(item.amount);
    const pair = `${item.invoiceId}|${item.bankTransactionId}`;
    if (pairs.has(pair)) throw new Error('同一记录对在一次修订中只能分摊一次');
    pairs.add(pair);
  }
}

export function applyMappingOverrides(
  checkpoint: FinanceReconciliationCheckpoint,
  overrides: readonly FinanceMappingOverride[],
): void {
  for (const override of overrides) {
    const source = checkpoint.sources.find((item) => item.id === override.sourceId);
    if (!source) throw new Error(`映射修订来源不存在：${override.sourceId}`);
    validateMappingForKind(source.kind, override.mapping);
    // The remaining field addresses are checked by the real normalizer on resume/run.
    source.mapping = structuredClone(override.mapping);
    source.normalized = undefined;
  }
}
