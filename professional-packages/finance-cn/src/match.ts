import { canonicalCny, compareCny, subtractCny, sumCny } from './money';
import { normalizeCounterparty, normalizeInvoiceNumber, parseFinanceDate } from './normalize';
import { summarizeReconciliation } from './report';
import type {
  BankTransaction,
  CnyAmount,
  Direction,
  FinanceClosingItem,
  FinanceDeferredItem,
  FinanceException,
  FinanceExceptionCode,
  FinanceOpeningEvidence,
  FinanceOpeningItem,
  FinancePeriod,
  FinancePeriodConservation,
  FinancePeriodRecordKind,
  FinancePeriodSideConservation,
  FinanceRecordBalance,
  FinanceSourceRef,
  InvoiceRecord,
  LedgerAttachment,
  LedgerEntry,
  MatchAllocation,
  MatchCandidate,
  MatchGroup,
  ReconcileFinanceInput,
  ReconciliationResult,
} from './types';

const MAX_SUBSET_STATES = 20_000;

export interface SubsetItem {
  id: string;
  amount: CnyAmount;
}

export type SubsetSearchResult<T extends SubsetItem> =
  | { status: 'unique'; items: T[]; ids: string[]; total: CnyAmount }
  | { status: 'ambiguous'; alternatives: T[][] }
  | { status: 'not-found' }
  | { status: 'limit-exceeded' };

export interface UniqueMatchSelection {
  matches: MatchGroup[];
  ambiguousCandidateIds: string[];
}

export interface LedgerAttachmentResult {
  groups: MatchGroup[];
  attachments: LedgerAttachment[];
  exceptions: FinanceException[];
}

interface CandidateAnalysis {
  candidates: MatchCandidate[];
  ambiguousInvoiceIds: Set<string>;
  ambiguousBankIds: Set<string>;
  limitedInvoiceIds: Set<string>;
  limitedBankIds: Set<string>;
}

interface SubsetPath<T extends SubsetItem> {
  key: string;
  items: T[];
}

interface SubsetState<T extends SubsetItem> {
  paths: SubsetPath<T>[];
  ambiguous: boolean;
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function sortedIds(values: Iterable<string>): string[] {
  return [...new Set(values)].sort(compareText);
}

function recordCompare(left: { id: string; source: FinanceSourceRef }, right: { id: string; source: FinanceSourceRef }): number {
  return compareText(`${left.id}|${left.source.address}|${left.source.sourceId}`, `${right.id}|${right.source.address}|${right.source.sourceId}`);
}

function sourceCompare(left: FinanceSourceRef, right: FinanceSourceRef): number {
  return compareText(`${left.address}|${left.field || ''}|${left.sourceId}`, `${right.address}|${right.field || ''}|${right.sourceId}`);
}

function uniqueSources(sources: readonly FinanceSourceRef[]): FinanceSourceRef[] {
  const byKey = new Map<string, FinanceSourceRef>();
  for (const source of sources) byKey.set(`${source.sourceId}|${source.address}|${source.field || ''}`, source);
  return [...byKey.values()].sort(sourceCompare);
}

function sourcesFor(recordIds: readonly string[], ...records: ReadonlyArray<readonly { id: string; source: FinanceSourceRef }[]>): FinanceSourceRef[] {
  const wanted = new Set(recordIds);
  const sources: FinanceSourceRef[] = [];
  for (const list of records) for (const record of list) if (wanted.has(record.id)) sources.push(record.source);
  return uniqueSources(sources);
}

function makeException(
  code: FinanceExceptionCode,
  severity: FinanceException['severity'],
  message: string,
  recordIds: Iterable<string> = [],
  candidateIds: Iterable<string> = [],
  sourceRefs: readonly FinanceSourceRef[] = [],
): FinanceException {
  return { code, severity, message, recordIds: sortedIds(recordIds), candidateIds: sortedIds(candidateIds), sourceRefs: uniqueSources(sourceRefs) };
}

function exceptionCompare(left: FinanceException, right: FinanceException): number {
  return compareText(
    `${left.code}|${left.recordIds.join(',')}|${left.candidateIds.join(',')}|${left.sourceRefs.map((source) => `${source.sourceId}:${source.address}`).join(',')}|${left.message}`,
    `${right.code}|${right.recordIds.join(',')}|${right.candidateIds.join(',')}|${right.sourceRefs.map((source) => `${source.sourceId}:${source.address}`).join(',')}|${right.message}`,
  );
}

function compatibleCounterparty(left?: string, right?: string): boolean {
  return !left || !right || normalizeCounterparty(left) === normalizeCounterparty(right);
}

export function canonicalFinancePeriod(value: FinancePeriod | undefined): FinancePeriod {
  if (!value || typeof value.id !== 'string' || !value.id.trim()) throw new Error('财务期间必须提供非空 id');
  const start = typeof value.start === 'string' ? parseFinanceDate(value.start) : undefined;
  const end = typeof value.end === 'string' ? parseFinanceDate(value.end) : undefined;
  if (!start || !end) throw new Error(`财务期间 ${value.id} 必须提供有效 start/end 日期`);
  if (start > end) throw new Error(`财务期间 ${value.id} 的 start 不得晚于 end`);
  return { id: value.id.trim(), start, end };
}

function dateWithinPeriod(date: string, period: FinancePeriod): boolean {
  return date >= period.start && date <= period.end;
}

function matchGroupId(kind: MatchCandidate['kind'], invoiceIds: readonly string[], bankIds: readonly string[]): string {
  const encode = (ids: readonly string[]) => ids.map((id) => encodeURIComponent(id)).join(',');
  return `${kind}:${encode(invoiceIds)}:${encode(bankIds)}`;
}

function createCandidate(kind: MatchCandidate['kind'], inputInvoices: readonly InvoiceRecord[], inputBanks: readonly BankTransaction[]): MatchCandidate {
  const invoices = [...inputInvoices].sort(recordCompare);
  const banks = [...inputBanks].sort(recordCompare);
  if (!invoices.length || !banks.length) throw new Error('A match candidate requires both invoices and bank transactions');
  const direction = invoices[0].direction;
  if (![...invoices, ...banks].every((record) => record.direction === direction)) throw new Error('Match directions differ');
  const invoiceIds = sortedIds(invoices.map((record) => record.id));
  const bankTransactionIds = sortedIds(banks.map((record) => record.id));
  const invoiceTotal = sumCny(invoices.map((record) => record.amount));
  const bankTotal = sumCny(banks.map((record) => record.amount));
  const groupOnly = kind === 'many-to-many-total';
  if (groupOnly && (invoices.length < 2 || banks.length < 2 || compareCny(invoiceTotal, bankTotal) !== 0)) {
    throw new Error('N:M group-only candidates require at least two records on each side and equal totals');
  }
  if (kind !== 'strong-reference' && !groupOnly && compareCny(invoiceTotal, bankTotal) !== 0) {
    throw new Error('Exact candidates require equal totals');
  }
  if (kind === 'strong-reference' && (invoices.length !== 1 || banks.length !== 1)) {
    throw new Error('Strong-reference candidates are restricted to unique 1:1 matches');
  }
  if (!groupOnly && invoices.length > 1 && banks.length > 1) {
    throw new Error('N:M candidates cannot contain invented allocations');
  }
  let allocations: MatchAllocation[] = [];
  if (!groupOnly) {
    if (invoices.length === 1 && banks.length === 1) {
      const amount = compareCny(invoiceTotal, bankTotal) <= 0 ? invoiceTotal : bankTotal;
      allocations = [{ invoiceId: invoices[0].id, bankTransactionId: banks[0].id, amount }];
    } else if (invoices.length === 1) {
      allocations = banks.map((bank) => ({ invoiceId: invoices[0].id, bankTransactionId: bank.id, amount: canonicalCny(bank.amount) }));
    } else {
      allocations = invoices.map((invoice) => ({ invoiceId: invoice.id, bankTransactionId: banks[0].id, amount: canonicalCny(invoice.amount) }));
    }
  }
  const matchedAmount = groupOnly ? '0.00' : sumCny(allocations.map((allocation) => allocation.amount));
  const invoiceRemainder = subtractCny(invoiceTotal, matchedAmount);
  const bankRemainder = subtractCny(bankTotal, matchedAmount);
  const status = groupOnly ? 'group-only'
    : compareCny(invoiceRemainder, '0.00') > 0 ? 'partial'
      : compareCny(bankRemainder, '0.00') > 0 ? 'overpaid' : 'matched';
  allocations.sort((left, right) => compareText(`${left.invoiceId}|${left.bankTransactionId}`, `${right.invoiceId}|${right.bankTransactionId}`));
  return {
    id: matchGroupId(kind, invoiceIds, bankTransactionIds), kind, status, direction,
    invoiceIds, bankTransactionIds, invoiceTotal, bankTotal, matchedAmount,
    invoiceRemainder, bankRemainder, allocations, groupOnly,
  };
}

function toGroup(candidate: MatchCandidate): MatchGroup {
  return {
    ...candidate,
    invoiceIds: [...candidate.invoiceIds], bankTransactionIds: [...candidate.bankTransactionIds],
    allocations: candidate.allocations.map((allocation) => ({ ...allocation })), ledgerEntryIds: [],
  };
}

function candidateCompare(left: MatchCandidate, right: MatchCandidate): number {
  const order: Record<MatchCandidate['kind'], number> = {
    'strong-reference': 0, 'exact-one-to-one': 1, 'exact-subset': 2, 'many-to-many-total': 3,
  };
  return order[left.kind] - order[right.kind] || compareText(left.id, right.id);
}

function mergeSubsetPaths<T extends SubsetItem>(existing: SubsetState<T> | undefined, added: SubsetPath<T>[]): SubsetState<T> {
  const byKey = new Map<string, SubsetPath<T>>();
  for (const path of [...(existing?.paths || []), ...added]) byKey.set(path.key, path);
  const uniquePaths = [...byKey.values()].sort((left, right) => compareText(left.key, right.key));
  return {
    paths: uniquePaths.slice(0, 2),
    ambiguous: Boolean(existing?.ambiguous) || uniquePaths.length > 1,
  };
}

/**
 * Exact 0/1 subset sum. At most two witness paths are retained per amount: one
 * proves a solution, two prove that automatic allocation would be ambiguous.
 */
export function findUniqueExactSubset<T extends SubsetItem>(targetAmount: CnyAmount, inputItems: readonly T[]): SubsetSearchResult<T> {
  const target = canonicalCny(targetAmount);
  if (compareCny(target, '0.00') <= 0) throw new Error('Subset target must be greater than zero');
  const items = inputItems.map((item) => ({ ...item, amount: canonicalCny(item.amount) } as T));
  items.sort((left, right) => compareText(`${left.id}|${left.amount}`, `${right.id}|${right.amount}`));
  if (new Set(items.map((item) => item.id)).size !== items.length) throw new Error('Subset item ids must be unique');
  for (const item of items) if (compareCny(item.amount, '0.00') <= 0) throw new Error('Subset item amounts must be greater than zero');
  let states = new Map<CnyAmount, SubsetState<T>>([['0.00', { paths: [{ key: '', items: [] }], ambiguous: false }]]);
  for (const item of items) {
    const next = new Map(states);
    for (const [amount, state] of states) {
      const sum = sumCny([amount, item.amount]);
      if (compareCny(sum, target) > 0) continue;
      const added = state.paths.map((path) => {
        const pathItems = [...path.items, item];
        return { items: pathItems, key: pathItems.map((entry) => entry.id).sort(compareText).join('\u001f') };
      });
      next.set(sum, mergeSubsetPaths(next.get(sum), added));
    }
    if (next.size > MAX_SUBSET_STATES) return { status: 'limit-exceeded' };
    states = next;
  }
  const result = states.get(target);
  if (!result) return { status: 'not-found' };
  if (result.ambiguous || result.paths.length !== 1) {
    return { status: 'ambiguous', alternatives: result.paths.map((path) => [...path.items]) };
  }
  const selected = [...result.paths[0].items].sort((left, right) => compareText(left.id, right.id));
  return { status: 'unique', items: selected, ids: selected.map((item) => item.id), total: target };
}

function buildStrongCandidates(invoices: readonly InvoiceRecord[], banks: readonly BankTransaction[]): MatchCandidate[] {
  const candidates = new Map<string, MatchCandidate>();
  const sortedInvoices = [...invoices].sort(recordCompare);
  const sortedBanks = [...banks].sort(recordCompare);
  for (const invoice of sortedInvoices) {
    for (const bank of sortedBanks) {
      if (!bank.invoiceNumber || normalizeInvoiceNumber(invoice.invoiceNumber) !== normalizeInvoiceNumber(bank.invoiceNumber)) continue;
      if (invoice.direction !== bank.direction || !compatibleCounterparty(invoice.counterparty, bank.counterparty)) continue;
      const candidate = createCandidate('strong-reference', [invoice], [bank]);
      candidates.set(candidate.id, candidate);
    }
  }
  return [...candidates.values()].sort(candidateCompare);
}

function buildAmountCandidateAnalysis(invoices: readonly InvoiceRecord[], banks: readonly BankTransaction[]): CandidateAnalysis {
  const candidates = new Map<string, MatchCandidate>();
  const ambiguousInvoiceIds = new Set<string>();
  const ambiguousBankIds = new Set<string>();
  const limitedInvoiceIds = new Set<string>();
  const limitedBankIds = new Set<string>();
  const addCandidate = (selectedInvoices: InvoiceRecord[], selectedBanks: BankTransaction[]) => {
    const kind = selectedInvoices.length === 1 && selectedBanks.length === 1 ? 'exact-one-to-one' : 'exact-subset';
    const candidate = createCandidate(kind, selectedInvoices, selectedBanks);
    candidates.set(candidate.id, candidate);
  };
  for (const invoice of [...invoices].sort(recordCompare)) {
    const eligible = banks.filter((bank) => bank.direction === invoice.direction && compatibleCounterparty(invoice.counterparty, bank.counterparty));
    const result = findUniqueExactSubset(invoice.amount, eligible);
    if (result.status === 'unique') addCandidate([invoice], result.items);
    else if (result.status === 'ambiguous') ambiguousInvoiceIds.add(invoice.id);
    else if (result.status === 'limit-exceeded') limitedInvoiceIds.add(invoice.id);
  }
  for (const bank of [...banks].sort(recordCompare)) {
    const eligible = invoices.filter((invoice) => invoice.direction === bank.direction && compatibleCounterparty(invoice.counterparty, bank.counterparty));
    const result = findUniqueExactSubset(bank.amount, eligible);
    if (result.status === 'unique') addCandidate(result.items, [bank]);
    else if (result.status === 'ambiguous') ambiguousBankIds.add(bank.id);
    else if (result.status === 'limit-exceeded') limitedBankIds.add(bank.id);
  }
  return { candidates: [...candidates.values()].sort(candidateCompare), ambiguousInvoiceIds, ambiguousBankIds, limitedInvoiceIds, limitedBankIds };
}

/** Build deterministic strong-reference and exact amount candidates; ambiguous subsets are deliberately omitted. */
export function buildMatchCandidates(invoices: readonly InvoiceRecord[], bankTransactions: readonly BankTransaction[]): MatchCandidate[] {
  const amount = buildAmountCandidateAnalysis(invoices, bankTransactions);
  return [...buildStrongCandidates(invoices, bankTransactions), ...amount.candidates].sort(candidateCompare);
}

function selectExclusiveCandidates(
  candidates: readonly MatchCandidate[],
  blockedInvoiceIds: ReadonlySet<string> = new Set<string>(),
  blockedBankIds: ReadonlySet<string> = new Set<string>(),
): UniqueMatchSelection {
  const invoiceDegree = new Map<string, number>();
  const bankDegree = new Map<string, number>();
  for (const candidate of candidates) {
    for (const id of candidate.invoiceIds) invoiceDegree.set(id, (invoiceDegree.get(id) || 0) + 1);
    for (const id of candidate.bankTransactionIds) bankDegree.set(id, (bankDegree.get(id) || 0) + 1);
  }
  const matches: MatchGroup[] = [];
  const ambiguousCandidateIds: string[] = [];
  for (const candidate of [...candidates].sort(candidateCompare)) {
    const exclusive = candidate.invoiceIds.every((id) => !blockedInvoiceIds.has(id) && invoiceDegree.get(id) === 1)
      && candidate.bankTransactionIds.every((id) => !blockedBankIds.has(id) && bankDegree.get(id) === 1);
    if (exclusive) matches.push(toGroup(candidate));
    else ambiguousCandidateIds.push(candidate.id);
  }
  matches.sort((left, right) => compareText(left.id, right.id));
  return { matches, ambiguousCandidateIds: sortedIds(ambiguousCandidateIds) };
}

/** Select only globally unique 1:1 candidates; every shared-occupancy alternative is rejected. */
export function matchUniqueOneToOne(candidates: readonly MatchCandidate[]): UniqueMatchSelection {
  const oneToOne = candidates.filter((candidate) => candidate.invoiceIds.length === 1 && candidate.bankTransactionIds.length === 1 && candidate.kind !== 'many-to-many-total');
  return selectExclusiveCandidates(oneToOne);
}

function attachOneEntry(groups: readonly MatchGroup[], entry: LedgerEntry): MatchGroup[] {
  let candidates = [...groups];
  let hasReference = false;
  if (entry.matchGroupId) {
    hasReference = true;
    candidates = candidates.filter((group) => group.id === entry.matchGroupId);
  }
  if (entry.invoiceId) {
    hasReference = true;
    candidates = candidates.filter((group) => group.invoiceIds.includes(entry.invoiceId as string));
  }
  if (entry.bankTransactionId) {
    hasReference = true;
    candidates = candidates.filter((group) => group.bankTransactionIds.includes(entry.bankTransactionId as string));
  }
  return hasReference ? candidates : [];
}

/** Attach ledger entries only through explicit ids; no amount-based or model-based inference is performed. */
export function attachLedgerEntries(inputGroups: readonly MatchGroup[], ledgerEntries: readonly LedgerEntry[]): LedgerAttachmentResult {
  const groups = inputGroups.map((group) => ({ ...group, invoiceIds: [...group.invoiceIds], bankTransactionIds: [...group.bankTransactionIds], allocations: group.allocations.map((allocation) => ({ ...allocation })), ledgerEntryIds: [...group.ledgerEntryIds] }));
  const attachments: LedgerAttachment[] = [];
  const exceptions: FinanceException[] = [];
  const duplicateIds = duplicateValues(ledgerEntries.map((entry) => entry.id));
  const duplicateBusinessKeys = duplicateValues(ledgerEntries.filter((entry) => entry.businessKey).map((entry) => entry.businessKey as string));
  for (const id of duplicateIds) {
    const entries = ledgerEntries.filter((entry) => entry.id === id);
    exceptions.push(makeException('duplicate-record-id', 'error', `重复账簿记录 ID ${id}，拒绝重复占用`, [id], [], entries.map((entry) => entry.source)));
  }
  for (const key of duplicateBusinessKeys) {
    const entries = ledgerEntries.filter((entry) => entry.businessKey === key);
    exceptions.push(makeException('duplicate-business-key', 'error', `重复账簿业务键 ${key}，相关分录未自动关联`, entries.map((entry) => entry.id), [], entries.map((entry) => entry.source)));
  }
  for (const entry of [...ledgerEntries].sort(recordCompare)) {
    if (duplicateIds.has(entry.id) || (entry.businessKey && duplicateBusinessKeys.has(entry.businessKey))) continue;
    const candidates = attachOneEntry(groups, entry);
    if (candidates.length !== 1) {
      const code = candidates.length > 1 ? 'ledger-attachment-ambiguous' : 'ledger-unattached';
      const message = candidates.length > 1 ? `账簿分录 ${entry.id} 对应多个匹配组，拒绝猜测` : `账簿分录 ${entry.id} 缺少有效且唯一的显式匹配组/发票/流水引用`;
      exceptions.push(makeException(code, 'warning', message, [entry.id], candidates.map((group) => group.id), [entry.source]));
      continue;
    }
    const group = groups.find((candidate) => candidate.id === candidates[0].id) as MatchGroup;
    if (group.direction !== entry.direction) {
      exceptions.push(makeException('ledger-direction-conflict', 'error', `账簿分录 ${entry.id} 与匹配组方向不一致`, [entry.id], [group.id], [entry.source]));
      continue;
    }
    group.ledgerEntryIds = sortedIds([...group.ledgerEntryIds, entry.id]);
    attachments.push({ ledgerEntryId: entry.id, matchGroupId: group.id, amount: canonicalCny(entry.amount) });
  }
  groups.sort((left, right) => compareText(left.id, right.id));
  attachments.sort((left, right) => compareText(`${left.ledgerEntryId}|${left.matchGroupId}`, `${right.ledgerEntryId}|${right.matchGroupId}`));
  exceptions.sort(exceptionCompare);
  return { groups, attachments, exceptions };
}

function duplicateValues(values: readonly string[]): Set<string> {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) || 0) + 1);
  return new Set([...counts].filter(([, count]) => count > 1).map(([value]) => value));
}

function canonicalSource(source: FinanceSourceRef): FinanceSourceRef {
  if (!source || typeof source.sourceId !== 'string' || typeof source.sheet !== 'string' || typeof source.cell !== 'string') {
    throw new Error('Missing source identity or cell');
  }
  const sourceId = source.sourceId.trim();
  const sheet = source.sheet.trim();
  const cell = source.cell.trim();
  if (!sourceId || !sheet || !cell) throw new Error('Missing source identity or cell');
  return { sourceId, sheet, cell, address: `${sheet}!${cell}`, ...(source.field ? { field: source.field } : {}) };
}

function safeSources(record: { source?: FinanceSourceRef }): FinanceSourceRef[] {
  try {
    return record.source ? [canonicalSource(record.source)] : [];
  } catch {
    return [];
  }
}

function canonicalBase<T extends { id: string; amount: string; direction: Direction; date?: string; businessKey?: string; source: FinanceSourceRef }>(record: T): T {
  const id = record.id.trim();
  if (!id) throw new Error('Missing record id');
  if (record.direction !== 'debit' && record.direction !== 'credit') throw new Error('Unsupported direction');
  const amount = canonicalCny(record.amount);
  if (compareCny(amount, '0.00') <= 0) throw new Error('Record amount must be greater than zero');
  const date = record.date ? parseFinanceDate(record.date) : undefined;
  if (record.date && !date) throw new Error('Invalid finance date');
  return {
    ...record, id, amount,
    ...(date ? { date } : { date: undefined }),
    ...(record.businessKey?.trim() ? { businessKey: normalizeInvoiceNumber(record.businessKey) } : { businessKey: undefined }),
    source: canonicalSource(record.source),
  };
}

function canonicalInvoices(records: readonly InvoiceRecord[], exceptions: FinanceException[]): InvoiceRecord[] {
  const result: InvoiceRecord[] = [];
  for (const record of records) {
    try {
      const base = canonicalBase(record);
      const invoiceNumber = normalizeInvoiceNumber(record.invoiceNumber);
      if (!invoiceNumber) throw new Error('Missing invoice number');
      const counterparty = record.counterparty ? normalizeCounterparty(record.counterparty) : undefined;
      result.push({ ...base, invoiceNumber, ...(counterparty ? { counterparty } : { counterparty: undefined }) });
    } catch (error) {
      exceptions.push(makeException('invalid-record', 'error', `发票 ${record.id || '(无 ID)'} 无效：${error instanceof Error ? error.message : String(error)}`, record.id ? [record.id] : [], [], safeSources(record)));
    }
  }
  return result.sort(recordCompare);
}

function canonicalBanks(records: readonly BankTransaction[], exceptions: FinanceException[]): BankTransaction[] {
  const result: BankTransaction[] = [];
  for (const record of records) {
    try {
      const base = canonicalBase(record);
      const invoiceNumber = record.invoiceNumber ? normalizeInvoiceNumber(record.invoiceNumber) : undefined;
      const counterparty = record.counterparty ? normalizeCounterparty(record.counterparty) : undefined;
      result.push({ ...base, ...(invoiceNumber ? { invoiceNumber } : { invoiceNumber: undefined }), ...(counterparty ? { counterparty } : { counterparty: undefined }) });
    } catch (error) {
      exceptions.push(makeException('invalid-record', 'error', `银行流水 ${record.id || '(无 ID)'} 无效：${error instanceof Error ? error.message : String(error)}`, record.id ? [record.id] : [], [], safeSources(record)));
    }
  }
  return result.sort(recordCompare);
}

function canonicalLedger(records: readonly LedgerEntry[], exceptions: FinanceException[]): LedgerEntry[] {
  const result: LedgerEntry[] = [];
  for (const record of records) {
    try {
      const base = canonicalBase(record);
      result.push({
        ...base,
        matchGroupId: record.matchGroupId?.trim() || undefined,
        invoiceId: record.invoiceId?.trim() || undefined,
        bankTransactionId: record.bankTransactionId?.trim() || undefined,
      });
    } catch (error) {
      exceptions.push(makeException('invalid-record', 'error', `账簿分录 ${record.id || '(无 ID)'} 无效：${error instanceof Error ? error.message : String(error)}`, record.id ? [record.id] : [], [], safeSources(record)));
    }
  }
  return result.sort(recordCompare);
}

function canonicalClosingItem(item: FinanceClosingItem): FinanceClosingItem {
  if (!item || typeof item.id !== 'string' || !item.id.trim()
    || typeof item.recordId !== 'string' || !item.recordId.trim()
    || !['invoice', 'bank'].includes(item.kind)
    || !['opening', 'current'].includes(item.origin)
    || !['unmatched', 'partial', 'excess', 'group-only'].includes(item.status)) {
    throw new Error('上期期末证据含无效 closingItem');
  }
  const amount = canonicalCny(item.amount);
  const availableAmount = canonicalCny(item.availableAmount);
  const allocatedAmount = canonicalCny(item.allocatedAmount);
  const resolvedAmount = canonicalCny(item.resolvedAmount ?? '0.00');
  if (compareCny(amount, '0.00') <= 0 || compareCny(availableAmount, '0.00') <= 0
    || compareCny(allocatedAmount, '0.00') < 0 || compareCny(resolvedAmount, '0.00') < 0 || compareCny(amount, availableAmount) > 0
    || compareCny(subtractCny(availableAmount, sumCny([allocatedAmount, resolvedAmount])), amount) !== 0) {
    throw new Error(`上期期末项 ${item.id} 的金额无效或不守恒`);
  }
  return {
    ...item,
    id: item.id.trim(),
    recordId: item.recordId.trim(),
    amount,
    availableAmount,
    allocatedAmount,
    ...(item.resolvedAmount !== undefined ? { resolvedAmount } : {}),
    source: canonicalSource(item.source),
    ...(item.carriedFrom ? { carriedFrom: { ...item.carriedFrom } } : {}),
  };
}

function canonicalOpeningEvidence(
  value: FinanceOpeningEvidence, currentPeriod: FinancePeriod, requireFingerprint: boolean,
): FinanceOpeningEvidence {
  if (!value || typeof value.lineageId !== 'string' || !value.lineageId.trim()
    || !Number.isSafeInteger(value.revision) || value.revision < 1 || !Array.isArray(value.closingItems)) {
    throw new Error('openingEvidence 必须包含上期 lineageId、正整数 revision 和 closingItems');
  }
  if (requireFingerprint && (typeof value.resultFingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(value.resultFingerprint))) {
    throw new Error('openingEvidence 必须绑定上一权威结果的 resultFingerprint');
  }
  const period = canonicalFinancePeriod(value.period);
  if (period.end >= currentPeriod.start) throw new Error('openingEvidence 的上期期间必须早于本期期间');
  const closingItems = value.closingItems.map(canonicalClosingItem).sort((left, right) => compareText(left.id, right.id));
  if (new Set(closingItems.map((item) => item.id)).size !== closingItems.length) {
    throw new Error('openingEvidence 的 closingItemId 不得重复');
  }
  const closingIds = new Set(closingItems.map((item) => item.id));
  const excludedClosingItems = (value.excludedClosingItems ?? []).map((item) => {
    if (!item || typeof item.closingItemId !== 'string' || !closingIds.has(item.closingItemId)
      || typeof item.reason !== 'string' || !item.reason.trim() || item.reason.length > 500
      || typeof item.reviewer !== 'string' || !item.reviewer.trim() || item.reviewer.length > 200
      || typeof item.reviewedAt !== 'string' || !item.reviewedAt.trim() || item.reviewedAt.length > 80) {
      throw new Error('未结转期末项必须有存在的 closingItemId、理由、复核人、时间和来源');
    }
    return {
      closingItemId: item.closingItemId,
      reason: item.reason.trim(), reviewer: item.reviewer.trim(), reviewedAt: item.reviewedAt,
      source: canonicalSource(item.source),
    };
  }).sort((left, right) => compareText(left.closingItemId, right.closingItemId));
  if (new Set(excludedClosingItems.map((item) => item.closingItemId)).size !== excludedClosingItems.length) {
    throw new Error('同一上期期末项不得重复设置未结转说明');
  }
  return {
    period, lineageId: value.lineageId.trim(), revision: value.revision,
    ...(value.resultFingerprint ? { resultFingerprint: value.resultFingerprint } : {}),
    closingItems, ...(excludedClosingItems.length ? { excludedClosingItems } : {}),
  };
}

interface PreparedOpening {
  invoices: InvoiceRecord[];
  bankTransactions: BankTransaction[];
  items: FinanceOpeningItem[];
  evidence?: FinanceOpeningEvidence;
}

function prepareOpening(
  input: ReconcileFinanceInput,
  period: FinancePeriod,
): PreparedOpening {
  const rawItems = input.openingItems ?? [];
  if (!Array.isArray(rawItems)) throw new Error('openingItems 必须是数组');
  if (rawItems.length && !input.openingEvidence) throw new Error('期初结转必须提供 openingEvidence');
  const evidence = input.openingEvidence
    ? canonicalOpeningEvidence(input.openingEvidence, period, input.requireOpeningFingerprint === true)
    : undefined;
  const closingById = new Map((evidence?.closingItems ?? []).map((item) => [item.id, item]));
  const usedClosingIds = new Set<string>();
  const usedRecords = new Set<string>();
  const items: FinanceOpeningItem[] = [];
  const invoices: InvoiceRecord[] = [];
  const bankTransactions: BankTransaction[] = [];

  for (const raw of rawItems) {
    if (!raw || !['invoice', 'bank'].includes(raw.kind) || !raw.record || !raw.carriedFrom) {
      throw new Error('openingItem 必须包含 kind、完整 record 和 carriedFrom');
    }
    const reference = raw.carriedFrom;
    if (typeof reference.periodId !== 'string' || typeof reference.lineageId !== 'string'
      || typeof reference.closingItemId !== 'string' || !Number.isSafeInteger(reference.revision)) {
      throw new Error('openingItem 的 carriedFrom 引用无效');
    }
    if (!evidence || reference.periodId !== evidence.period.id || reference.lineageId !== evidence.lineageId
      || reference.revision !== evidence.revision) {
      throw new Error(`期初记录 ${raw.record.id || '(无 ID)'} 的上期 period/lineage/revision 与证据不一致`);
    }
    const closing = closingById.get(reference.closingItemId);
    if (!closing) throw new Error(`期初记录 ${raw.record.id} 引用了不存在的期末项 ${reference.closingItemId}`);
    if (usedClosingIds.has(closing.id)) throw new Error(`上期期末项 ${closing.id} 只能结转一次`);
    const amount = canonicalCny(raw.amount);
    if (compareCny(amount, '0.00') <= 0) throw new Error(`期初记录 ${raw.record.id} 的金额必须大于 0.00`);
    const recordExceptions: FinanceException[] = [];
    const canonicalRecord = raw.kind === 'invoice'
      ? canonicalInvoices([raw.record as InvoiceRecord], recordExceptions)[0]
      : canonicalBanks([raw.record as BankTransaction], recordExceptions)[0];
    if (!canonicalRecord || recordExceptions.length) {
      throw new Error(`期初记录 ${raw.record.id || '(无 ID)'} 不是完整有效的业务记录`);
    }
    if (canonicalRecord.id !== closing.recordId || raw.kind !== closing.kind || compareCny(amount, closing.amount) !== 0) {
      throw new Error(`期初记录 ${canonicalRecord.id} 的 ID/kind/金额与所引上期期末项不一致`);
    }
    if (compareCny(amount, canonicalRecord.amount) > 0) {
      throw new Error(`期初记录 ${canonicalRecord.id} 的期初余额不得大于原业务记录金额`);
    }
    const recordKey = `${raw.kind}:${canonicalRecord.id}`;
    if (usedRecords.has(recordKey)) throw new Error(`期初记录 ${recordKey} 不得重复结转`);
    usedClosingIds.add(closing.id);
    usedRecords.add(recordKey);
    const carriedFrom = {
      periodId: reference.periodId,
      lineageId: reference.lineageId,
      revision: reference.revision,
      closingItemId: reference.closingItemId,
    };
    const item = { kind: raw.kind, record: canonicalRecord, amount, carriedFrom } as FinanceOpeningItem;
    items.push(item);
    const poolRecord = { ...canonicalRecord, amount, opening: true, carriedFrom };
    if (raw.kind === 'invoice') invoices.push(poolRecord as InvoiceRecord);
    else bankTransactions.push(poolRecord as BankTransaction);
  }
  const excludedIds = new Set((evidence?.excludedClosingItems ?? []).map((item) => item.closingItemId));
  for (const closingId of usedClosingIds) if (excludedIds.has(closingId)) {
    throw new Error(`上期期末项 ${closingId} 不得同时结转和标记为未结转`);
  }
  const omitted = (evidence?.closingItems ?? []).filter((item) => !usedClosingIds.has(item.id) && !excludedIds.has(item.id));
  if (omitted.length) throw new Error(`上期期末项未完整接续：${omitted.map((item) => item.id).join(', ')}`);
  if (evidence) {
    for (const kind of ['invoice', 'bank'] as const) {
      const closingTotal = sumCny(evidence.closingItems.filter((item) => item.kind === kind).map((item) => item.amount));
      const openingTotal = sumCny(items.filter((item) => item.kind === kind).map((item) => item.amount));
      const excludedTotal = sumCny(evidence.closingItems.filter((item) => item.kind === kind && excludedIds.has(item.id)).map((item) => item.amount));
      if (compareCny(closingTotal, sumCny([openingTotal, excludedTotal])) !== 0) {
        throw new Error(`${kind} 跨期不完整：上期期末必须等于本期期初加显式未结转`);
      }
    }
  }
  items.sort((left, right) => compareText(
    `${left.kind}|${left.record.id}|${left.carriedFrom.closingItemId}`,
    `${right.kind}|${right.record.id}|${right.carriedFrom.closingItemId}`,
  ));
  return { invoices, bankTransactions, items, ...(evidence ? { evidence } : {}) };
}

function duplicateRecordExceptions(
  invoices: readonly InvoiceRecord[], banks: readonly BankTransaction[],
): { exceptions: FinanceException[]; invoiceIds: Set<string>; bankIds: Set<string>; invoiceBusinessKeys: Set<string>; bankBusinessKeys: Set<string> } {
  const exceptions: FinanceException[] = [];
  const invoiceIds = duplicateValues(invoices.map((record) => record.id));
  const bankIds = duplicateValues(banks.map((record) => record.id));
  const invoiceBusinessKeys = duplicateValues(invoices.map((record) => record.businessKey || record.invoiceNumber));
  const bankBusinessKeys = duplicateValues(banks.filter((record) => record.businessKey).map((record) => record.businessKey as string));
  const add = (kind: string, records: readonly (InvoiceRecord | BankTransaction)[], ids: Set<string>, keys: Set<string>, business: boolean) => {
    const values = business ? keys : ids;
    for (const value of [...values].sort(compareText)) {
      const selected = records.filter((record) => business ? (record.businessKey || ('invoiceNumber' in record ? record.invoiceNumber : undefined)) === value : record.id === value);
      const recordIds = selected.map((record) => record.id);
      exceptions.push(makeException(
        business ? 'duplicate-business-key' : 'duplicate-record-id', 'error',
        `${kind}${business ? `业务键 ${value}` : `记录 ID ${value}`} 重复，相关记录不参与自动匹配`,
        recordIds, [], selected.flatMap((record) => [record.source, ...Object.values(record.fieldSources || {})]),
      ));
    }
  };
  add('发票', invoices, invoiceIds, invoiceBusinessKeys, false);
  add('发票', invoices, invoiceIds, invoiceBusinessKeys, true);
  add('银行流水', banks, bankIds, bankBusinessKeys, false);
  add('银行流水', banks, bankIds, bankBusinessKeys, true);
  return { exceptions, invoiceIds, bankIds, invoiceBusinessKeys, bankBusinessKeys };
}

function statusExceptions(groups: readonly MatchGroup[], invoices: readonly InvoiceRecord[], banks: readonly BankTransaction[]): FinanceException[] {
  const exceptions: FinanceException[] = [];
  for (const group of groups) {
    const recordIds = [...group.invoiceIds, ...group.bankTransactionIds];
    const sourceRefs = sourcesFor(recordIds, invoices, banks);
    if (group.status === 'partial') exceptions.push(makeException('partial-match', 'warning', `匹配组 ${group.id} 尚有发票余额 ${group.invoiceRemainder}`, recordIds, [group.id], sourceRefs));
    else if (group.status === 'overpaid') exceptions.push(makeException('over-match', 'warning', `匹配组 ${group.id} 尚有银行流水余额 ${group.bankRemainder}`, recordIds, [group.id], sourceRefs));
    else if (group.groupOnly) exceptions.push(makeException('group-only', 'warning', `N:M 匹配组 ${group.id} 仅确认总额相等，未生成任何 allocation`, recordIds, [group.id], sourceRefs));
  }
  return exceptions;
}

export function reconcileFinance(input: ReconcileFinanceInput): ReconciliationResult;
export function reconcileFinance(invoices: readonly InvoiceRecord[], bankTransactions: readonly BankTransaction[], ledgerEntries?: readonly LedgerEntry[]): ReconciliationResult;
export function reconcileFinance(
  inputOrInvoices: ReconcileFinanceInput | readonly InvoiceRecord[],
  positionalBanks: readonly BankTransaction[] = [],
  positionalLedger: readonly LedgerEntry[] = [],
): ReconciliationResult {
  const input: ReconcileFinanceInput = Array.isArray(inputOrInvoices)
    ? { invoices: inputOrInvoices, bankTransactions: positionalBanks, ledgerEntries: positionalLedger }
    : inputOrInvoices as ReconcileFinanceInput;
  const exceptions: FinanceException[] = [];
  const period = input.period ? canonicalFinancePeriod(input.period) : undefined;
  if (!period && (input.openingEvidence || input.openingItems?.length)) {
    throw new Error('期初结转必须明确本期 period');
  }
  const currentInvoices = canonicalInvoices(input.invoices, exceptions).map((record) => {
    const current = { ...record };
    delete current.opening;
    delete current.carriedFrom;
    return current;
  });
  const currentBanks = canonicalBanks(input.bankTransactions, exceptions).map((record) => {
    const current = { ...record };
    delete current.opening;
    delete current.carriedFrom;
    return current;
  });
  const ledgerEntries = canonicalLedger(input.ledgerEntries || [], exceptions);
  const deferredItems: FinanceDeferredItem[] = [];
  const deferOutOfPeriod = <T extends InvoiceRecord | BankTransaction>(records: readonly T[], kind: FinancePeriodRecordKind): T[] => {
    if (!period) return [...records];
    const active: T[] = [];
    for (const record of records) {
      if (record.date && !dateWithinPeriod(record.date, period)) {
        deferredItems.push({
          kind,
          recordId: record.id,
          record,
          amount: record.amount,
          date: record.date,
          reason: 'outside-period',
          source: record.source,
        });
        exceptions.push(makeException('outside-period', 'warning', `记录 ${record.id} 的日期 ${record.date} 不在本期，已单列 deferred，未参与本期分摊`, [record.id], [], [record.source]));
      } else active.push(record);
    }
    return active;
  };
  const opening = period
    ? prepareOpening(input, period)
    : { invoices: [], bankTransactions: [], items: [] } as PreparedOpening;
  const invoices = [...deferOutOfPeriod(currentInvoices, 'invoice'), ...opening.invoices].sort(recordCompare);
  const bankTransactions = [...deferOutOfPeriod(currentBanks, 'bank'), ...opening.bankTransactions].sort(recordCompare);
  const duplicates = duplicateRecordExceptions(
    [...currentInvoices, ...opening.invoices].sort(recordCompare),
    [...currentBanks, ...opening.bankTransactions].sort(recordCompare),
  );
  exceptions.push(...duplicates.exceptions);
  const duplicateInvoices = new Set(invoices.filter((record) => duplicates.invoiceIds.has(record.id) || duplicates.invoiceBusinessKeys.has(record.businessKey || record.invoiceNumber)).map((record) => record.id));
  const duplicateBanks = new Set(bankTransactions.filter((record) => duplicates.bankIds.has(record.id) || (record.businessKey && duplicates.bankBusinessKeys.has(record.businessKey))).map((record) => record.id));
  let activeInvoices = invoices.filter((record) => !duplicateInvoices.has(record.id) && (!period || Boolean(record.date)));
  let activeBanks = bankTransactions.filter((record) => !duplicateBanks.has(record.id) && (!period || Boolean(record.date)));

  const conflictedInvoices = new Set<string>();
  const conflictedBanks = new Set<string>();
  for (const invoice of activeInvoices) {
    for (const bank of activeBanks) {
      if (!bank.invoiceNumber || invoice.invoiceNumber !== bank.invoiceNumber) continue;
      if (invoice.direction !== bank.direction) {
        conflictedInvoices.add(invoice.id); conflictedBanks.add(bank.id);
        exceptions.push(makeException('direction-conflict', 'error', `强引用 ${invoice.invoiceNumber} 的发票与银行流水方向不一致`, [invoice.id, bank.id], [], [invoice.source, bank.source]));
      } else if (!compatibleCounterparty(invoice.counterparty, bank.counterparty)) {
        conflictedInvoices.add(invoice.id); conflictedBanks.add(bank.id);
        exceptions.push(makeException('counterparty-conflict', 'error', `强引用 ${invoice.invoiceNumber} 的对手方不一致`, [invoice.id, bank.id], [], [invoice.source, bank.source]));
      }
    }
  }
  const strongCandidates = buildStrongCandidates(activeInvoices, activeBanks);
  const strongSelection = selectExclusiveCandidates(strongCandidates, conflictedInvoices, conflictedBanks);
  const strongGroups = strongSelection.matches;
  const strongMatchedInvoices = new Set(strongGroups.flatMap((group) => group.invoiceIds));
  const strongMatchedBanks = new Set(strongGroups.flatMap((group) => group.bankTransactionIds));
  const strongAmbiguousCandidates = strongCandidates.filter((candidate) => strongSelection.ambiguousCandidateIds.includes(candidate.id));
  const strongBlockedInvoices = new Set([...conflictedInvoices, ...strongAmbiguousCandidates.flatMap((candidate) => candidate.invoiceIds)]);
  const strongBlockedBanks = new Set([...conflictedBanks, ...strongAmbiguousCandidates.flatMap((candidate) => candidate.bankTransactionIds)]);
  if (strongAmbiguousCandidates.length) {
    const ids = strongAmbiguousCandidates.flatMap((candidate) => [...candidate.invoiceIds, ...candidate.bankTransactionIds]);
    exceptions.push(makeException('ambiguous-match', 'warning', '强引用存在多个 1:1 占用方案，未选择任何替代解', ids, strongSelection.ambiguousCandidateIds, sourcesFor(ids, invoices, bankTransactions)));
  }
  for (const bank of activeBanks) {
    if (bank.invoiceNumber && !strongMatchedBanks.has(bank.id)) {
      if (!strongBlockedBanks.has(bank.id)) strongBlockedBanks.add(bank.id);
      exceptions.push(makeException('unresolved-strong-reference', 'warning', `银行流水 ${bank.id} 的强引用 ${bank.invoiceNumber} 未形成唯一匹配`, [bank.id], [], [bank.source]));
    }
  }

  activeInvoices = activeInvoices.filter((record) => !strongMatchedInvoices.has(record.id) && !strongBlockedInvoices.has(record.id));
  activeBanks = activeBanks.filter((record) => !strongMatchedBanks.has(record.id) && !strongBlockedBanks.has(record.id));
  const amountAnalysis = buildAmountCandidateAnalysis(activeInvoices, activeBanks);
  const amountSelection = selectExclusiveCandidates(amountAnalysis.candidates, new Set([...amountAnalysis.ambiguousInvoiceIds, ...amountAnalysis.limitedInvoiceIds]), new Set([...amountAnalysis.ambiguousBankIds, ...amountAnalysis.limitedBankIds]));
  const amountGroups = amountSelection.matches;
  const amountMatchedInvoices = new Set(amountGroups.flatMap((group) => group.invoiceIds));
  const amountMatchedBanks = new Set(amountGroups.flatMap((group) => group.bankTransactionIds));
  const amountAmbiguousCandidates = amountAnalysis.candidates.filter((candidate) => amountSelection.ambiguousCandidateIds.includes(candidate.id));
  const ambiguousIds = new Set([
    ...amountAnalysis.ambiguousInvoiceIds, ...amountAnalysis.ambiguousBankIds,
    ...amountAmbiguousCandidates.flatMap((candidate) => [...candidate.invoiceIds, ...candidate.bankTransactionIds]),
  ]);
  if (ambiguousIds.size) {
    exceptions.push(makeException('ambiguous-match', 'warning', '精确金额存在替代子集或重复占用，未任意选择', ambiguousIds, amountSelection.ambiguousCandidateIds, sourcesFor([...ambiguousIds], invoices, bankTransactions)));
  }
  const limitedIds = new Set([...amountAnalysis.limitedInvoiceIds, ...amountAnalysis.limitedBankIds]);
  if (limitedIds.size) {
    exceptions.push(makeException('subset-search-limit', 'warning', `子集搜索超过 ${MAX_SUBSET_STATES} 个金额状态，相关记录保留人工复核`, limitedIds, [], sourcesFor([...limitedIds], invoices, bankTransactions)));
  }

  const amountBlockedInvoices = new Set([...amountAnalysis.ambiguousInvoiceIds, ...amountAnalysis.limitedInvoiceIds, ...amountAmbiguousCandidates.flatMap((candidate) => candidate.invoiceIds)]);
  const amountBlockedBanks = new Set([...amountAnalysis.ambiguousBankIds, ...amountAnalysis.limitedBankIds, ...amountAmbiguousCandidates.flatMap((candidate) => candidate.bankTransactionIds)]);
  const remainingInvoices = activeInvoices.filter((record) => !amountMatchedInvoices.has(record.id) && !amountBlockedInvoices.has(record.id));
  const remainingBanks = activeBanks.filter((record) => !amountMatchedBanks.has(record.id) && !amountBlockedBanks.has(record.id));
  const groupOnlyGroups: MatchGroup[] = [];
  const invoiceGroups = new Map<string, InvoiceRecord[]>();
  const bankGroups = new Map<string, BankTransaction[]>();
  for (const invoice of remainingInvoices) if (invoice.counterparty) {
    const key = `${invoice.direction}|${invoice.counterparty}`;
    invoiceGroups.set(key, [...(invoiceGroups.get(key) || []), invoice]);
  }
  for (const bank of remainingBanks) if (bank.counterparty) {
    const key = `${bank.direction}|${bank.counterparty}`;
    bankGroups.set(key, [...(bankGroups.get(key) || []), bank]);
  }
  for (const key of [...invoiceGroups.keys()].sort(compareText)) {
    const groupedInvoices = invoiceGroups.get(key) || [];
    const groupedBanks = bankGroups.get(key) || [];
    if (groupedInvoices.length < 2 || groupedBanks.length < 2) continue;
    if (compareCny(sumCny(groupedInvoices.map((record) => record.amount)), sumCny(groupedBanks.map((record) => record.amount))) !== 0) continue;
    groupOnlyGroups.push(toGroup(createCandidate('many-to-many-total', groupedInvoices, groupedBanks)));
  }

  let groups = [...strongGroups, ...amountGroups, ...groupOnlyGroups].sort((left, right) => compareText(left.id, right.id));
  exceptions.push(...statusExceptions(groups, invoices, bankTransactions));
  const attached = attachLedgerEntries(groups, ledgerEntries);
  groups = attached.groups;
  exceptions.push(...attached.exceptions);

  const groupedInvoiceIds = new Set(groups.flatMap((group) => group.invoiceIds));
  const groupedBankIds = new Set(groups.flatMap((group) => group.bankTransactionIds));
  for (const invoice of invoices) if (!groupedInvoiceIds.has(invoice.id)) {
    exceptions.push(makeException('unmatched-invoice', 'warning', `发票 ${invoice.id} 未完全自动匹配，余额需人工复核`, [invoice.id], [], [invoice.source]));
  }
  for (const bank of bankTransactions) if (!groupedBankIds.has(bank.id)) {
    exceptions.push(makeException('unmatched-bank-transaction', 'warning', `银行流水 ${bank.id} 未完全自动匹配，余额需人工复核`, [bank.id], [], [bank.source]));
  }
  exceptions.push(...validateMatchConservation(groups, invoices, bankTransactions));
  exceptions.sort(exceptionCompare);
  const allocations = groups.flatMap((group) => group.allocations).sort((left, right) => compareText(`${left.invoiceId}|${left.bankTransactionId}|${left.amount}`, `${right.invoiceId}|${right.bankTransactionId}|${right.amount}`));
  const base = { invoices, bankTransactions, ledgerEntries, groups, allocations, ledgerAttachments: attached.attachments, exceptions };
  const summarized = { ...base, summary: summarizeReconciliation(base) };
  if (!period) return summarized;
  return recalculatePeriodProjection({
    ...summarized,
    period,
    ...(opening.evidence ? { openingEvidence: opening.evidence } : {}),
    openingItems: opening.items,
    deferredItems: deferredItems.sort((left, right) => compareText(`${left.kind}|${left.recordId}|${left.source.sourceId}|${left.source.address}`, `${right.kind}|${right.recordId}|${right.source.sourceId}|${right.source.address}`)),
  });
}

/** Rebuild every record balance and period projection from canonical records and groups. */
export function recalculatePeriodProjection(result: ReconciliationResult): ReconciliationResult {
  const period = result.period ? canonicalFinancePeriod(result.period) : undefined;
  if (!period) return { ...result, summary: summarizeReconciliation(result) };
  const allocations = result.groups.flatMap((group) => group.allocations);
  const allocatedByRecord = new Map<string, CnyAmount[]>();
  for (const allocation of allocations) {
    allocatedByRecord.set(`invoice:${allocation.invoiceId}`, [...(allocatedByRecord.get(`invoice:${allocation.invoiceId}`) || []), allocation.amount]);
    allocatedByRecord.set(`bank:${allocation.bankTransactionId}`, [...(allocatedByRecord.get(`bank:${allocation.bankTransactionId}`) || []), allocation.amount]);
  }
  const groupOnlyInvoices = new Set(result.groups.filter((group) => group.groupOnly).flatMap((group) => group.invoiceIds));
  const groupOnlyBanks = new Set(result.groups.filter((group) => group.groupOnly).flatMap((group) => group.bankTransactionIds));
  const balances: FinanceRecordBalance[] = [];
  const closingItems: FinanceClosingItem[] = [];
  const addRecord = (record: InvoiceRecord | BankTransaction, kind: FinancePeriodRecordKind) => {
    const origin = record.opening ? 'opening' as const : 'current' as const;
    const allocatedAmount = sumCny(allocatedByRecord.get(`${kind}:${record.id}`) || []);
    const remainingAmount = subtractCny(record.amount, allocatedAmount);
    const balance: FinanceRecordBalance = {
      kind,
      recordId: record.id,
      origin,
      availableAmount: canonicalCny(record.amount),
      allocatedAmount,
      remainingAmount,
      source: record.source,
      ...(record.carriedFrom ? { carriedFrom: { ...record.carriedFrom } } : {}),
    };
    balances.push(balance);
    if (compareCny(remainingAmount, '0.00') <= 0) return;
    const groupOnly = (kind === 'invoice' ? groupOnlyInvoices : groupOnlyBanks).has(record.id);
    const status: FinanceClosingItem['status'] = groupOnly ? 'group-only'
      : compareCny(allocatedAmount, '0.00') === 0 ? 'unmatched'
        : kind === 'invoice' ? 'partial' : 'excess';
    const id = [
      'closing', encodeURIComponent(period.id), kind, encodeURIComponent(record.id),
      encodeURIComponent(record.source.sourceId), encodeURIComponent(record.source.address),
    ].join(':');
    closingItems.push({
      id,
      kind,
      recordId: record.id,
      origin,
      status,
      amount: remainingAmount,
      availableAmount: balance.availableAmount,
      allocatedAmount,
      source: record.source,
      ...(record.carriedFrom ? { carriedFrom: { ...record.carriedFrom } } : {}),
    });
  };
  for (const record of result.invoices) addRecord(record, 'invoice');
  for (const record of result.bankTransactions) addRecord(record, 'bank');
  balances.sort((left, right) => compareText(
    `${left.kind}|${left.recordId}|${left.source.sourceId}|${left.source.address}`,
    `${right.kind}|${right.recordId}|${right.source.sourceId}|${right.source.address}`,
  ));
  closingItems.sort((left, right) => compareText(left.id, right.id));

  const side = (kind: FinancePeriodRecordKind): FinancePeriodSideConservation => {
    const ownBalances = balances.filter((balance) => balance.kind === kind);
    const openingAmount = sumCny(ownBalances.filter((balance) => balance.origin === 'opening').map((balance) => balance.availableAmount));
    const currentAmount = sumCny(ownBalances.filter((balance) => balance.origin === 'current').map((balance) => balance.availableAmount));
    const allocatedAmount = sumCny(ownBalances.map((balance) => balance.allocatedAmount));
    const closingAmount = sumCny(closingItems.filter((item) => item.kind === kind).map((item) => item.amount));
    const deferredAmount = sumCny((result.deferredItems ?? []).filter((item) => item.kind === kind).map((item) => item.amount));
    const difference = subtractCny(sumCny([openingAmount, currentAmount]), sumCny([allocatedAmount, closingAmount]));
    return { openingAmount, currentAmount, allocatedAmount, closingAmount, deferredAmount, resolvedAmount: '0.00', difference, conserved: difference === '0.00' };
  };
  const periodConservation: FinancePeriodConservation = { invoice: side('invoice'), bank: side('bank') };
  const next: ReconciliationResult = {
    ...result,
    period,
    openingItems: (result.openingItems ?? []).map((item) => ({ ...item, record: { ...item.record }, carriedFrom: { ...item.carriedFrom } })),
    balances,
    closingItems,
    deferredItems: (result.deferredItems ?? []).map((item) => ({ ...item, record: { ...item.record } })),
    periodConservation,
    allocations: allocations.sort((left, right) => compareText(`${left.invoiceId}|${left.bankTransactionId}|${left.amount}`, `${right.invoiceId}|${right.bankTransactionId}|${right.amount}`)),
  };
  next.summary = summarizeReconciliation(next);
  if (!periodConservation.invoice.conserved || !periodConservation.bank.conserved) {
    const ids = closingItems.map((item) => item.recordId);
    next.exceptions.push(makeException('conservation-violation', 'error', '期间滚动不守恒：期初 + 本期新增 − 有效分配必须等于期末未决', ids, [], closingItems.map((item) => item.source)));
    next.exceptions.sort(exceptionCompare);
  }
  return next;
}

/** Validate conservation and reject duplicate occupancy in host-built as well as engine-built groups. */
export function validateMatchConservation(
  groups: readonly MatchGroup[],
  invoices: readonly InvoiceRecord[] = [],
  bankTransactions: readonly BankTransaction[] = [],
): FinanceException[] {
  const exceptions: FinanceException[] = [];
  const invoiceMap = new Map(invoices.map((record) => [record.id, record]));
  const bankMap = new Map(bankTransactions.map((record) => [record.id, record]));
  const invoiceOwners = new Map<string, string[]>();
  const bankOwners = new Map<string, string[]>();
  const allocationTotals = new Map<string, CnyAmount[]>();
  const seenPairs = new Set<string>();
  const add = (code: FinanceExceptionCode, message: string, group: MatchGroup, ids: readonly string[] = []) => {
    exceptions.push(makeException(code, 'error', message, ids.length ? ids : [...group.invoiceIds, ...group.bankTransactionIds], [group.id], sourcesFor(ids.length ? ids : [...group.invoiceIds, ...group.bankTransactionIds], invoices, bankTransactions)));
  };
  for (const id of duplicateValues(groups.map((group) => group.id))) {
    const group = groups.find((candidate) => candidate.id === id) as MatchGroup;
    add('conservation-violation', `匹配组 ID ${id} 重复`, group);
  }
  for (const group of groups) {
    if (!group.invoiceIds.length || !group.bankTransactionIds.length) add('conservation-violation', `匹配组 ${group.id} 必须同时包含发票和银行流水`, group);
    const missingInvoiceIds = invoices.length ? group.invoiceIds.filter((id) => !invoiceMap.has(id)) : [];
    const missingBankIds = bankTransactions.length ? group.bankTransactionIds.filter((id) => !bankMap.has(id)) : [];
    if (missingInvoiceIds.length || missingBankIds.length) add('invalid-allocation', `匹配组 ${group.id} 引用了输入中不存在的记录`, group, [...missingInvoiceIds, ...missingBankIds]);
    for (const id of group.invoiceIds) {
      const record = invoiceMap.get(id);
      if (record && record.direction !== group.direction) add('conservation-violation', `匹配组 ${group.id} 与发票 ${id} 的方向不一致`, group, [id]);
    }
    for (const id of group.bankTransactionIds) {
      const record = bankMap.get(id);
      if (record && record.direction !== group.direction) add('conservation-violation', `匹配组 ${group.id} 与银行流水 ${id} 的方向不一致`, group, [id]);
    }
    for (const id of group.invoiceIds) invoiceOwners.set(id, [...(invoiceOwners.get(id) || []), group.id]);
    for (const id of group.bankTransactionIds) bankOwners.set(id, [...(bankOwners.get(id) || []), group.id]);
    if (new Set(group.invoiceIds).size !== group.invoiceIds.length || new Set(group.bankTransactionIds).size !== group.bankTransactionIds.length) {
      add('duplicate-occupancy', `匹配组 ${group.id} 内存在重复记录`, group);
    }
    try {
      const originalInvoiceTotal = invoiceMap.size && group.invoiceIds.every((id) => invoiceMap.has(id))
        ? sumCny(group.invoiceIds.map((id) => (invoiceMap.get(id) as InvoiceRecord).amount)) : undefined;
      const originalBankTotal = bankMap.size && group.bankTransactionIds.every((id) => bankMap.has(id))
        ? sumCny(group.bankTransactionIds.map((id) => (bankMap.get(id) as BankTransaction).amount)) : undefined;
      const declaredInvoiceTotal = canonicalCny(group.invoiceTotal);
      const declaredBankTotal = canonicalCny(group.bankTotal);
      if (compareCny(declaredInvoiceTotal, '0.00') <= 0 || compareCny(declaredBankTotal, '0.00') <= 0
        || (originalInvoiceTotal !== undefined && compareCny(declaredInvoiceTotal, originalInvoiceTotal) > 0)
        || (originalBankTotal !== undefined && compareCny(declaredBankTotal, originalBankTotal) > 0)) {
        add('conservation-violation', `匹配组 ${group.id} 的可用总额超出原记录金额`, group);
      }
      if (group.groupOnly && ((originalInvoiceTotal !== undefined && compareCny(declaredInvoiceTotal, originalInvoiceTotal) !== 0)
        || (originalBankTotal !== undefined && compareCny(declaredBankTotal, originalBankTotal) !== 0))) {
        add('conservation-violation', `group-only 匹配组 ${group.id} 必须保留全部记录金额`, group);
      }
      if (group.groupOnly) {
        if (group.kind !== 'many-to-many-total' || group.invoiceIds.length < 2 || group.bankTransactionIds.length < 2 || compareCny(declaredInvoiceTotal, declaredBankTotal) !== 0) add('conservation-violation', `N:M group-only 匹配组 ${group.id} 不满足双侧多条且总额相等`, group);
        if (group.allocations.length || compareCny(group.matchedAmount, '0.00') !== 0) add('invalid-allocation', `group-only 匹配组 ${group.id} 不得虚构 allocation`, group);
      } else {
        const allocationTotal = sumCny(group.allocations.map((allocation) => allocation.amount));
        if (compareCny(allocationTotal, group.matchedAmount) !== 0) add('conservation-violation', `匹配组 ${group.id} 的 allocation 合计与 matchedAmount 不一致`, group);
        if (compareCny(group.matchedAmount, '0.00') <= 0 || compareCny(group.matchedAmount, declaredInvoiceTotal) > 0 || compareCny(group.matchedAmount, declaredBankTotal) > 0) add('conservation-violation', `匹配组 ${group.id} 的 matchedAmount 超出可守恒范围`, group);
        if (group.kind !== 'strong-reference' && (compareCny(declaredInvoiceTotal, declaredBankTotal) !== 0 || compareCny(allocationTotal, declaredInvoiceTotal) !== 0)) add('conservation-violation', `精确匹配组 ${group.id} 未完整分配相等可用余额`, group);
        if (group.kind === 'strong-reference' && (group.invoiceIds.length !== 1 || group.bankTransactionIds.length !== 1)) add('conservation-violation', `强引用匹配组 ${group.id} 必须为唯一 1:1`, group);
        if (group.kind === 'many-to-many-total' || (group.invoiceIds.length > 1 && group.bankTransactionIds.length > 1)) add('invalid-allocation', `匹配组 ${group.id} 不得为 N:M 虚构逐笔 allocation`, group);
      }
      const expectedStatus = group.groupOnly ? 'group-only'
        : compareCny(group.invoiceRemainder, '0.00') > 0 ? 'partial'
          : compareCny(group.bankRemainder, '0.00') > 0 ? 'overpaid' : 'matched';
      if (group.status !== expectedStatus) add('conservation-violation', `匹配组 ${group.id} 的状态与余额不一致`, group);
      const expectedInvoiceRemainder = subtractCny(group.invoiceTotal, group.matchedAmount);
      const expectedBankRemainder = subtractCny(group.bankTotal, group.matchedAmount);
      if (compareCny(expectedInvoiceRemainder, group.invoiceRemainder) !== 0 || compareCny(expectedBankRemainder, group.bankRemainder) !== 0) add('conservation-violation', `匹配组 ${group.id} 的余额不守恒`, group);
    } catch (error) {
      add('invalid-allocation', `匹配组 ${group.id} 含无效金额：${error instanceof Error ? error.message : String(error)}`, group);
    }
    for (const allocation of group.allocations) {
      const pair = `${allocation.invoiceId}|${allocation.bankTransactionId}`;
      if (seenPairs.has(pair)) add('duplicate-occupancy', `记录对 ${pair} 被重复分配`, group, [allocation.invoiceId, allocation.bankTransactionId]);
      seenPairs.add(pair);
      if (!group.invoiceIds.includes(allocation.invoiceId) || !group.bankTransactionIds.includes(allocation.bankTransactionId)) add('invalid-allocation', `匹配组 ${group.id} 的 allocation 引用了组外记录`, group, [allocation.invoiceId, allocation.bankTransactionId]);
      try {
        if (compareCny(allocation.amount, '0.00') <= 0) add('invalid-allocation', `匹配组 ${group.id} 含非正 allocation`, group, [allocation.invoiceId, allocation.bankTransactionId]);
      } catch {
        add('invalid-allocation', `匹配组 ${group.id} 含无法解析的 allocation`, group, [allocation.invoiceId, allocation.bankTransactionId]);
      }
      allocationTotals.set(`invoice:${allocation.invoiceId}`, [...(allocationTotals.get(`invoice:${allocation.invoiceId}`) || []), allocation.amount]);
      allocationTotals.set(`bank:${allocation.bankTransactionId}`, [...(allocationTotals.get(`bank:${allocation.bankTransactionId}`) || []), allocation.amount]);
    }
  }
  for (const [id, owners] of invoiceOwners) {
    const ownedGroups = owners.map((owner) => groups.find((candidate) => candidate.id === owner)).filter((group): group is MatchGroup => Boolean(group));
    if (ownedGroups.some((group) => group.groupOnly) && (owners.length > 1 || allocationTotals.has(`invoice:${id}`))) {
      const group = ownedGroups.find((candidate) => candidate.groupOnly) ?? ownedGroups[0];
      add('duplicate-occupancy', `group-only 发票 ${id} 不得再被其他组或 allocation 占用`, group, [id]);
    }
  }
  for (const [id, owners] of bankOwners) {
    const ownedGroups = owners.map((owner) => groups.find((candidate) => candidate.id === owner)).filter((group): group is MatchGroup => Boolean(group));
    if (ownedGroups.some((group) => group.groupOnly) && (owners.length > 1 || allocationTotals.has(`bank:${id}`))) {
      const group = ownedGroups.find((candidate) => candidate.groupOnly) ?? ownedGroups[0];
      add('duplicate-occupancy', `group-only 银行流水 ${id} 不得再被其他组或 allocation 占用`, group, [id]);
    }
  }
  for (const [key, amounts] of allocationTotals) {
    const separator = key.indexOf(':');
    const kind = key.slice(0, separator);
    const id = key.slice(separator + 1);
    const record = kind === 'invoice' ? invoiceMap.get(id) : bankMap.get(id);
    if (!record) continue;
    try {
      if (compareCny(sumCny(amounts), record.amount) > 0) {
        const group = groups.find((candidate) => kind === 'invoice' ? candidate.invoiceIds.includes(id) : candidate.bankTransactionIds.includes(id)) as MatchGroup;
        add('conservation-violation', `${kind === 'invoice' ? '发票' : '银行流水'} ${id} 的累计 allocation 超过原金额`, group, [id]);
      }
    } catch {
      // The per-allocation parser above already reports the malformed amount.
    }
  }
  return exceptions.sort(exceptionCompare);
}
