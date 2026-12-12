import { canonicalCny, compareCny, subtractCny, sumCny } from './money';
import { parseFinanceDate } from './normalize';
import { summarizeReconciliation } from './report';
import type {
  BankTransaction,
  CnyAmount,
  FinanceClosingItem,
  FinanceException,
  FinanceExceptionCode,
  FinancePeriod,
  FinancePeriodConservation,
  FinancePeriodRecordKind,
  FinancePeriodSideConservation,
  FinanceRecordBalance,
  FinanceSourceRef,
  InvoiceRecord,
  MatchGroup,
  ReconciliationResult,
} from './types';

export function compareMatchText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

export function sortedMatchIds(values: Iterable<string>): string[] {
  return [...new Set(values)].sort(compareMatchText);
}

function sourceCompare(left: FinanceSourceRef, right: FinanceSourceRef): number {
  return compareMatchText(`${left.address}|${left.field || ''}|${left.sourceId}`, `${right.address}|${right.field || ''}|${right.sourceId}`);
}

export function uniqueMatchSources(sources: readonly FinanceSourceRef[]): FinanceSourceRef[] {
  const byKey = new Map<string, FinanceSourceRef>();
  for (const source of sources) byKey.set(`${source.sourceId}|${source.address}|${source.field || ''}`, source);
  return [...byKey.values()].sort(sourceCompare);
}

export function matchSourcesFor(recordIds: readonly string[], ...records: ReadonlyArray<readonly { id: string; source: FinanceSourceRef }[]>): FinanceSourceRef[] {
  const wanted = new Set(recordIds);
  const sources: FinanceSourceRef[] = [];
  for (const list of records) for (const record of list) if (wanted.has(record.id)) sources.push(record.source);
  return uniqueMatchSources(sources);
}

export function makeMatchException(
  code: FinanceExceptionCode,
  severity: FinanceException['severity'],
  message: string,
  recordIds: Iterable<string> = [],
  candidateIds: Iterable<string> = [],
  sourceRefs: readonly FinanceSourceRef[] = [],
): FinanceException {
  return { code, severity, message, recordIds: sortedMatchIds(recordIds), candidateIds: sortedMatchIds(candidateIds), sourceRefs: uniqueMatchSources(sourceRefs) };
}

export function matchExceptionCompare(left: FinanceException, right: FinanceException): number {
  return compareMatchText(
    `${left.code}|${left.recordIds.join(',')}|${left.candidateIds.join(',')}|${left.sourceRefs.map((source) => `${source.sourceId}:${source.address}`).join(',')}|${left.message}`,
    `${right.code}|${right.recordIds.join(',')}|${right.candidateIds.join(',')}|${right.sourceRefs.map((source) => `${source.sourceId}:${source.address}`).join(',')}|${right.message}`,
  );
}

export function duplicateMatchValues(values: readonly string[]): Set<string> {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) || 0) + 1);
  return new Set([...counts].filter(([, count]) => count > 1).map(([value]) => value));
}

export function canonicalFinancePeriod(value: FinancePeriod | undefined): FinancePeriod {
  if (!value || typeof value.id !== 'string' || !value.id.trim()) throw new Error('财务期间必须提供非空 id');
  const start = typeof value.start === 'string' ? parseFinanceDate(value.start) : undefined;
  const end = typeof value.end === 'string' ? parseFinanceDate(value.end) : undefined;
  if (!start || !end) throw new Error(`财务期间 ${value.id} 必须提供有效 start/end 日期`);
  if (start > end) throw new Error(`财务期间 ${value.id} 的 start 不得晚于 end`);
  return { id: value.id.trim(), start, end };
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
  balances.sort((left, right) => compareMatchText(
    `${left.kind}|${left.recordId}|${left.source.sourceId}|${left.source.address}`,
    `${right.kind}|${right.recordId}|${right.source.sourceId}|${right.source.address}`,
  ));
  closingItems.sort((left, right) => compareMatchText(left.id, right.id));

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
    allocations: allocations.sort((left, right) => compareMatchText(`${left.invoiceId}|${left.bankTransactionId}|${left.amount}`, `${right.invoiceId}|${right.bankTransactionId}|${right.amount}`)),
  };
  next.summary = summarizeReconciliation(next);
  if (!periodConservation.invoice.conserved || !periodConservation.bank.conserved) {
    const ids = closingItems.map((item) => item.recordId);
    next.exceptions.push(makeMatchException('conservation-violation', 'error', '期间滚动不守恒：期初 + 本期新增 − 有效分配必须等于期末未决', ids, [], closingItems.map((item) => item.source)));
    next.exceptions.sort(matchExceptionCompare);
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
    exceptions.push(makeMatchException(code, 'error', message, ids.length ? ids : [...group.invoiceIds, ...group.bankTransactionIds], [group.id], matchSourcesFor(ids.length ? ids : [...group.invoiceIds, ...group.bankTransactionIds], invoices, bankTransactions)));
  };
  for (const id of duplicateMatchValues(groups.map((group) => group.id))) {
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
  return exceptions.sort(matchExceptionCompare);
}
