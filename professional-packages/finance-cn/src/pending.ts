import { cloneFinanceJson, compareFinanceText, financeExceptionId, validFinanceReason } from './checkpoint';
import { canonicalCny, compareCny, subtractCny, sumCny } from './money';
import type { TableCell } from './table';
import type { FinanceEngineCheckpoint } from './engine-types';
import type {
  Direction,
  FinanceClosingItem,
  FinanceException,
  FinancePendingAction,
  FinancePendingActionInput,
  FinancePendingActionKind,
  FinancePendingActionState,
  FinancePendingEvidence,
  FinancePendingItemState,
  FinancePendingReason,
  FinancePendingResolution,
  FinancePeriodRecordKind,
  FinanceSourceRef,
  ReconciliationResult,
} from './types';

const ACTION_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
const CELL = /^[A-Z]+[1-9]\d*$/;
const REASONS = new Set<FinancePendingReason>([
  'missing-invoice', 'missing-payment', 'missing-evidence', 'partial-match', 'excess-payment',
  'group-only', 'amount-difference', 'counterparty-review', 'other',
]);
const ACTIONS = new Set<FinancePendingActionKind>([
  'follow-up', 'supplement-evidence', 'receipt', 'payment', 'refund', 'write-off', 'clearing-reversal',
]);
const CLEARING = new Set<FinancePendingActionKind>(['receipt', 'payment', 'refund', 'write-off']);

function civilDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = Date.parse(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === value;
}

function isoTimestamp(value: unknown): value is string {
  return typeof value === 'string'
    && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)
    && Number.isFinite(Date.parse(value));
}

function daysBetween(start: string, end: string): number {
  return Math.trunc((Date.parse(`${end}T00:00:00.000Z`) - Date.parse(`${start}T00:00:00.000Z`)) / 86_400_000);
}

function defaultReason(item: FinanceClosingItem): FinancePendingReason {
  if (item.status === 'partial') return 'partial-match';
  if (item.status === 'excess') return 'excess-payment';
  if (item.status === 'group-only') return 'group-only';
  return item.kind === 'invoice' ? 'missing-payment' : 'missing-invoice';
}

function validateSourceRef(checkpoint: FinanceEngineCheckpoint, reference: FinanceSourceRef, actionId: string): TableCell {
  if (!reference || typeof reference.sourceId !== 'string' || typeof reference.sheet !== 'string'
    || typeof reference.cell !== 'string' || !CELL.test(reference.cell)
    || reference.address !== `${reference.sheet}!${reference.cell}`) {
    throw new Error(`未决处置 ${actionId} 必须提供 sourceId + Sheet!Cell 来源定位`);
  }
  const source = checkpoint.sources.find((item) => item.id === reference.sourceId);
  if (!source || source.sheet !== reference.sheet) throw new Error(`未决处置 ${actionId} 的来源不在当前授权来源中`);
  const found = source.table.rows.flatMap((row) => row).find((cell) => cell.address === reference.address || cell.address === reference.cell);
  if (!found) throw new Error(`未决处置 ${actionId} 的来源单元格不在已读取表格中：${reference.address}`);
  return found;
}

function evidenceCellText(cell: TableCell): string {
  return cell.value === null ? '' : String(cell.value).trim();
}

function evidenceDirection(value: string): Direction | undefined {
  const normalized = value.trim().normalize('NFKC').replace(/\s+/g, '').toLowerCase();
  if (['debit', 'out', 'outgoing', '借', '借方', '支出', '付款', '付'].includes(normalized)) return 'debit';
  if (['credit', 'in', 'incoming', '贷', '贷方', '收入', '收款', '收'].includes(normalized)) return 'credit';
  return undefined;
}

function sameSource(left: FinanceSourceRef, right: FinanceSourceRef): boolean {
  return left.sourceId === right.sourceId && left.sheet === right.sheet && left.cell === right.cell && left.address === right.address;
}

function validateEvidence(checkpoint: FinanceEngineCheckpoint, action: FinancePendingActionInput): FinancePendingEvidence {
  const evidence = action.evidence;
  if (!evidence || typeof evidence !== 'object') throw new Error(`${action.kind} ${action.id} 必须提供结构化 evidence，任意来源单元格不再足以清零`);
  if (!ACTION_ID.test(evidence.evidenceId) || typeof evidence.reference !== 'string' || !evidence.reference.trim()
    || evidence.reference.length > 200 || !['debit', 'credit'].includes(evidence.direction)
    || !civilDate(evidence.date) || typeof evidence.verified !== 'boolean' || !evidence.fieldSources || typeof evidence.fieldSources !== 'object') {
    throw new Error(`未决处置 ${action.id} 的 evidenceId/reference、方向、日期或 verified 状态无效`);
  }
  const amount = canonicalCny(evidence.amount);
  if (compareCny(amount, canonicalCny(action.amount)) !== 0) throw new Error(`未决处置 ${action.id} 的证据金额 ${amount} 与动作金额 ${canonicalCny(action.amount)} 不匹配`);
  if (evidence.date !== action.actionOn) throw new Error(`未决处置 ${action.id} 的证据日期 ${evidence.date} 与 actionOn ${action.actionOn} 不匹配`);

  const fields = ['evidenceId', 'reference', 'amount', 'direction', 'date', 'verified'] as const;
  const cells = new Map<typeof fields[number], TableCell>();
  for (const field of fields) {
    const reference = evidence.fieldSources[field];
    if (!reference || reference.field !== field) throw new Error(`未决处置 ${action.id} 的证据字段 ${field} 缺少带 field 标识的真实 source cell`);
    cells.set(field, validateSourceRef(checkpoint, reference, action.id));
  }
  if (!sameSource(evidence.source, evidence.fieldSources.evidenceId!)) throw new Error(`未决处置 ${action.id} 的 evidence.source 必须精确指向 evidenceId 单元格`);
  validateSourceRef(checkpoint, evidence.source, action.id);
  if (evidenceCellText(cells.get('evidenceId')!) !== evidence.evidenceId) throw new Error(`未决处置 ${action.id} 的 evidenceId 与来源单元格内容不一致`);
  if (evidenceCellText(cells.get('reference')!) !== evidence.reference.trim()) throw new Error(`未决处置 ${action.id} 的 reference 与来源单元格内容不一致`);
  const amountCell = cells.get('amount')!;
  if (typeof amountCell.value !== 'string') throw new Error(`未决处置 ${action.id} 的证据金额单元格必须是文本`);
  if (canonicalCny(amountCell.value) !== amount) throw new Error(`未决处置 ${action.id} 的证据金额与真实金额单元格不一致`);
  if (evidenceDirection(evidenceCellText(cells.get('direction')!)) !== evidence.direction) throw new Error(`未决处置 ${action.id} 的证据方向与真实方向单元格不一致`);
  if (!civilDate(evidenceCellText(cells.get('date')!)) || evidenceCellText(cells.get('date')!) !== evidence.date) throw new Error(`未决处置 ${action.id} 的证据日期与真实日期单元格不一致`);
  const verifiedCell = cells.get('verified')!.value;
  const normalizedVerified = typeof verifiedCell === 'string' ? verifiedCell.trim().toLowerCase() : verifiedCell;
  const cellVerified = normalizedVerified === true || normalizedVerified === 'true' || normalizedVerified === '已核验' ? true
    : normalizedVerified === false || normalizedVerified === 'false' || normalizedVerified === '未核验' ? false : undefined;
  if (cellVerified === undefined) throw new Error(`未决处置 ${action.id} 的 verified 来源单元格必须明确为已核验或未核验`);
  if (cellVerified !== evidence.verified) throw new Error(`未决处置 ${action.id} 的 verified 输入与真实来源单元格不一致`);
  return evidence;
}

function expectedEvidenceDirection(action: FinancePendingActionInput, item: FinanceClosingItem, original: ReconciliationResult): Direction {
  const record = item.kind === 'invoice'
    ? original.invoices.find((entry) => entry.id === item.recordId)
    : original.bankTransactions.find((entry) => entry.id === item.recordId);
  if (!record) throw new Error(`未决处置 ${action.id} 缺少原始业务记录，无法验证证据方向`);
  if (action.kind === 'receipt') {
    if (record.direction !== 'credit') throw new Error(`收款 ${action.id} 只能结算 credit 方向未决项`);
    return 'credit';
  }
  if (action.kind === 'payment') {
    if (record.direction !== 'debit') throw new Error(`付款 ${action.id} 只能结算 debit 方向未决项`);
    return 'debit';
  }
  if (action.kind === 'refund') return record.direction === 'credit' ? 'debit' : 'credit';
  return record.direction;
}

function registerEvidenceOwnership(owners: Map<string, string>, key: string, actionId: string): void {
  const owner = owners.get(key);
  if (owner) throw new Error(`同一 evidence 不得跨动作或历史重复使用：${owner} 与 ${actionId}`);
  owners.set(key, actionId);
}

function validateAction(checkpoint: FinanceEngineCheckpoint, action: FinancePendingActionInput): void {
  if (!action || typeof action !== 'object' || !ACTION_ID.test(action.id) || !ACTIONS.has(action.kind)
    || !REASONS.has(action.pendingReason) || typeof action.closingItemId !== 'string' || !action.closingItemId
    || !validFinanceReason(action.ownerId) || !validFinanceReason(action.note) || !validFinanceReason(action.reviewer)
    || !civilDate(action.dueOn) || !civilDate(action.actionOn) || !isoTimestamp(action.reviewedAt)) {
    throw new Error(`未决处置 ${action?.id ?? '未知'} 缺少有效类型、责任人、期限、日期、复核人或理由`);
  }
  canonicalCny(action.amount);
  if (CLEARING.has(action.kind)) validateEvidence(checkpoint, action);
  else if (action.evidence !== undefined) throw new Error(`${action.kind} 不得附带收付款/退款/核销清零 evidence`);
  if (action.reversesActionId !== undefined && !ACTION_ID.test(action.reversesActionId)) throw new Error('反向处置 reversesActionId 无效');
  validateSourceRef(checkpoint, action.source, action.id);
}

function unverifiedEvidenceException(action: FinancePendingActionInput): FinanceException | undefined {
  if (!CLEARING.has(action.kind) || action.evidence?.verified !== false) return undefined;
  return {
    code: 'UNVERIFIED_MATERIAL', severity: 'warning',
    message: `未决处置 ${action.id} 的材料明确标记为未验真；先保留草稿且不清零，必须经当前 revision 人工复核后才能生效，但不能作为生产 final 依据`,
    recordIds: [action.id, action.closingItemId],
    candidateIds: [action.evidence.evidenceId],
    sourceRefs: [
      cloneFinanceJson(action.evidence.source),
      ...(action.evidence.fieldSources.verified ? [cloneFinanceJson(action.evidence.fieldSources.verified)] : []),
    ],
  };
}

function hasReviewApproval(checkpoint: FinanceEngineCheckpoint, exception: FinanceException): boolean {
  const id = financeExceptionId(exception);
  const latest = [...checkpoint.reviewDecisions]
    .filter((decision) => decision.exceptionId === id && decision.revision <= checkpoint.revision)
    .sort((left, right) => left.revision - right.revision || left.decidedAt - right.decidedAt)
    .at(-1);
  return latest?.decision === 'reviewed';
}

function initialState(item: FinanceClosingItem, result: ReconciliationResult): FinancePendingItemState {
  const record = item.kind === 'invoice'
    ? result.invoices.find((entry) => entry.id === item.recordId)
    : result.bankTransactions.find((entry) => entry.id === item.recordId);
  const asOf = result.period!.end;
  return {
    closingItemId: item.id,
    kind: item.kind,
    recordId: item.recordId,
    originalAmount: canonicalCny(item.amount),
    clearedAmount: '0.00',
    remainingAmount: canonicalCny(item.amount),
    status: 'open',
    pendingReason: defaultReason(item),
    ownerId: 'UNASSIGNED',
    dueOn: asOf,
    ageDays: record?.date && civilDate(record.date) ? Math.max(0, daysBetween(record.date, asOf)) : null,
    overdue: false,
    source: cloneFinanceJson(item.source),
    actionIds: [],
  };
}

/**
 * Recompute actual pending resolution from the original reconciliation and all
 * append-only actions. Clearing never deletes its original exception or source.
 */
export function applyFinancePendingActions(
  checkpoint: FinanceEngineCheckpoint,
  original: ReconciliationResult,
): ReconciliationResult {
  if (!original.period || !original.closingItems || !original.periodConservation) throw new Error('未决处置需要完整期间投影');
  const result = cloneFinanceJson(original);
  const closing = result.closingItems!;
  const closingById = new Map(closing.map((item) => [item.id, item]));
  const states = new Map<string, FinancePendingItemState>(closing.map((item) => [item.id, initialState(item, result)]));
  const actions = Array.isArray(checkpoint.pendingActions) ? checkpoint.pendingActions : [];
  const actionIds = new Set<string>();
  const evidenceOwners = new Map<string, string>();
  for (const action of actions) {
    if (action.actionOn > result.period!.end && (CLEARING.has(action.kind) || action.kind === 'clearing-reversal')) {
      throw new Error(`未决处置 ${action.id} 的 actionOn 晚于本期期末，不得改写已结束期间；请在实际发生期间处理`);
    }
    validateAction(checkpoint, action);
    if (!Number.isSafeInteger(action.revision) || action.revision < 1 || action.revision > checkpoint.revision) {
      throw new Error(`未决处置 ${action.id} 的 revision 无效`);
    }
    if (actionIds.has(action.id)) throw new Error(`未决处置 ID 重复：${action.id}`);
    actionIds.add(action.id);
    if (CLEARING.has(action.kind)) {
      const evidence = action.evidence!;
      const item = closingById.get(action.closingItemId);
      if (item) {
        const expected = expectedEvidenceDirection(action, item, result);
        if (evidence.direction !== expected) throw new Error(`未决处置 ${action.id} 的证据方向 ${evidence.direction} 与动作要求 ${expected} 不匹配`);
      }
      registerEvidenceOwnership(evidenceOwners, `id:${evidence.evidenceId}`, action.id);
      registerEvidenceOwnership(evidenceOwners, `reference:${evidence.reference.trim().normalize('NFKC').toUpperCase()}`, action.id);
      registerEvidenceOwnership(evidenceOwners, `source:${evidence.source.sourceId}:${evidence.source.address}`, action.id);
    }
  }

  // A later manual allocation can remove the original closing item. Replay its
  // history only when every clearing is paired with an earlier-targeted, full
  // reversal in the same append-only group. Never drop an unreversed net amount.
  const retiredActionIds = new Set<string>();
  const staleGroups = new Map<string, FinancePendingAction[]>();
  for (const action of actions) {
    if (closingById.has(action.closingItemId)) continue;
    staleGroups.set(action.closingItemId, [...(staleGroups.get(action.closingItemId) ?? []), action]);
  }
  for (const [closingItemId, staleActions] of staleGroups) {
    const clearings = new Map<string, FinancePendingAction>();
    const reversedClearingIds = new Set<string>();
    for (const action of staleActions) {
      if (CLEARING.has(action.kind)) {
        if (compareCny(action.amount, '0.00') <= 0 || action.reversesActionId) {
          throw new Error(`历史清零组 ${action.id} 的清零金额或 reversesActionId 无效`);
        }
        clearings.set(action.id, action);
        continue;
      }
      if (action.kind !== 'clearing-reversal') {
        throw new Error(`未决处置 ${action.id} 的原始期末项 ${closingItemId} 已不存在；只允许净效果为零的完整历史清零组重放`);
      }
      if (!action.reversesActionId) throw new Error('clearing-reversal 必须指定原清零记录');
      const target = clearings.get(action.reversesActionId);
      if (!target || target.closingItemId !== action.closingItemId) {
        throw new Error('历史反向处置必须按顺序引用同一期末项的既有清零记录');
      }
      if (reversedClearingIds.has(target.id)) throw new Error(`清零记录已被反向处置：${target.id}`);
      if (compareCny(action.amount, target.amount) !== 0) throw new Error('反向处置必须全额冲回原清零记录，避免破坏历史守恒');
      reversedClearingIds.add(target.id);
    }
    if (!clearings.size || [...clearings.keys()].some((id) => !reversedClearingIds.has(id))) {
      throw new Error(`原始期末项 ${closingItemId} 已不存在；历史清零组必须全部全额冲回且净效果为零，不得忽略未冲回或部分净额`);
    }
    for (const action of staleActions) retiredActionIds.add(action.id);
  }

  const actionStates = new Map<string, FinancePendingActionState>();
  const unverifiedExceptions: FinanceException[] = [];
  for (const action of actions) {
    const item = closingById.get(action.closingItemId);
    const state = states.get(action.closingItemId);
    if ((!item || !state) && !retiredActionIds.has(action.id)) {
      throw new Error(`未决处置 ${action.id} 必须命中当前原始期末项 ${action.closingItemId}`);
    }
    const amount = canonicalCny(action.amount);
    const unverifiedException = unverifiedEvidenceException(action);
    const reviewApproved = unverifiedException ? hasReviewApproval(checkpoint, unverifiedException) : false;
    if (unverifiedException) unverifiedExceptions.push(unverifiedException);
    const effectiveClearing = CLEARING.has(action.kind) && (!unverifiedException || reviewApproved);
    const clearingStatus: FinancePendingActionState['clearingStatus'] = !CLEARING.has(action.kind) ? undefined
      : !unverifiedException ? 'source-verified' : reviewApproved ? 'review-approved' : 'unverified-draft';
    const stored: FinancePendingActionState = {
      ...cloneFinanceJson(action),
      amount,
      ...(action.evidence ? { evidence: { ...cloneFinanceJson(action.evidence), amount: canonicalCny(action.evidence.amount), reference: action.evidence.reference.trim() } } : {}),
      ...(clearingStatus ? { clearingStatus } : {}),
    };
    if (action.kind === 'follow-up' || action.kind === 'supplement-evidence') {
      if (compareCny(amount, '0.00') !== 0) throw new Error(`${action.kind} 只记录补证/跟进，金额必须为 0.00`);
      if (action.reversesActionId) throw new Error(`${action.kind} 不得指定 reversesActionId`);
    } else if (CLEARING.has(action.kind)) {
      if (compareCny(amount, '0.00') <= 0) throw new Error(`${action.kind} 的清零金额必须大于 0.00`);
      if (action.reversesActionId) throw new Error(`${action.kind} 不得指定 reversesActionId`);
      if (state) {
        if (compareCny(amount, state.remainingAmount) > 0) throw new Error(`${action.kind} 清零金额超过当前未决余额 ${state.remainingAmount}`);
        if (effectiveClearing) {
          state.clearedAmount = sumCny([state.clearedAmount, amount]);
          state.remainingAmount = subtractCny(state.remainingAmount, amount);
        }
      }
    } else {
      if (!action.reversesActionId) throw new Error('clearing-reversal 必须指定原清零记录');
      const target = actionStates.get(action.reversesActionId);
      if (!target || !CLEARING.has(target.kind) || target.closingItemId !== action.closingItemId) {
        throw new Error('反向处置必须命中同一期末项的既有清零记录');
      }
      if (target.reversedByActionId) throw new Error(`清零记录已被反向处置：${target.id}`);
      if (target.clearingStatus === 'unverified-draft') throw new Error('未验真草稿尚未形成有效清零，不能追加冲回；请先完成当前人工复核');
      if (compareCny(amount, target.amount) !== 0) throw new Error('反向处置必须全额冲回原清零记录，避免破坏历史守恒');
      target.reversedByActionId = action.id;
      if (state) {
        state.clearedAmount = subtractCny(state.clearedAmount, amount);
        state.remainingAmount = sumCny([state.remainingAmount, amount]);
      }
    }
    actionStates.set(action.id, stored);
    if (!state) continue;
    state.pendingReason = action.pendingReason;
    state.ownerId = action.ownerId.trim();
    state.dueOn = action.dueOn;
    state.actionIds = [...state.actionIds, action.id];
    state.status = compareCny(state.remainingAmount, '0.00') === 0 ? 'cleared'
      : compareCny(state.clearedAmount, '0.00') > 0 ? 'partially-cleared' : 'open';
    state.overdue = state.status !== 'cleared' && state.dueOn < result.period!.end;
  }

  const orderedStates = [...states.values()].sort((left, right) => compareFinanceText(left.closingItemId, right.closingItemId));
  result.closingItems = closing.flatMap((item) => {
    const state = states.get(item.id)!;
    if (compareCny(state.remainingAmount, '0.00') <= 0) return [];
    if (compareCny(state.clearedAmount, '0.00') > 0) return [{ ...item, amount: state.remainingAmount, resolvedAmount: state.clearedAmount }];
    const withoutResolved = { ...item };
    delete withoutResolved.resolvedAmount;
    return [{ ...withoutResolved, amount: state.remainingAmount }];
  });
  for (const kind of ['invoice', 'bank'] as FinancePeriodRecordKind[]) {
    const side = result.periodConservation![kind];
    const sideStates = orderedStates.filter((state) => state.kind === kind);
    const resolvedAmount = sumCny(sideStates.map((state) => state.clearedAmount));
    const closingAmount = sumCny(sideStates.map((state) => state.remainingAmount));
    const difference = subtractCny(
      subtractCny(subtractCny(subtractCny(sumCny([side.openingAmount, side.currentAmount]), side.allocatedAmount), resolvedAmount), closingAmount),
      '0.00',
    );
    result.periodConservation![kind] = { ...side, resolvedAmount, closingAmount, difference, conserved: difference === '0.00' };
  }
  const pendingResolution: FinancePendingResolution = {
    asOf: result.period!.end,
    states: orderedStates,
    actions: [...actionStates.values()],
    clearedAmount: sumCny(orderedStates.map((state) => state.clearedAmount)),
    remainingAmount: sumCny(orderedStates.map((state) => state.remainingAmount)),
    openCount: orderedStates.filter((state) => state.status !== 'cleared').length,
    clearedCount: orderedStates.filter((state) => state.status === 'cleared').length,
    conserved: (['invoice', 'bank'] as const).every((kind) => result.periodConservation![kind].conserved),
    externalPosting: false,
    bankExecution: false,
  };
  const pendingActionIds = new Set(checkpoint.pendingActions.map((action) => action.id));
  result.exceptions = [
    ...result.exceptions.filter((exception) => {
      if (exception.code !== 'UNVERIFIED_MATERIAL' && exception.code !== 'unverified-evidence') return true;
      // Replace only this pending flow's warnings; close-level unverified vouchers belong to
      // the accounting result and must survive repeated pending replay.
      return !exception.recordIds.some((id) => pendingActionIds.has(id));
    }),
    ...unverifiedExceptions,
  ];
  result.pendingResolution = pendingResolution;
  return result;
}
