import { calculateTaxCase, normalizeCaseData } from './calculate';
import { compare, quantize, subtract } from './decimal';
import {
  buildFilingState,
  createFilingRecord,
  selectEffectiveDispositions,
} from './filing';
import { cloneTaxJson, compareText, normalizeIdentifier, normalizeSafeId, normalizeSourceRefs } from './normalize';
import { rulesProductionEligible } from './rules';
import type {
  TaxCalculation,
  TaxCaseData,
  TaxCaseDataSnapshot,
  TaxContinuationRecord,
  TaxCorrectionInput,
  TaxEngineCheckpoint,
  TaxFilingRecord,
  TaxIssue,
  TaxPeriod,
  TaxPeriodCascadeCreditBridge,
  TaxPeriodCascadeNodeRecord,
  TaxPeriodCascadePeriodResult,
  TaxPeriodCascadeRecord,
  TaxPeriodCascadeReceipt,
  TaxPeriodCascadeResult,
  TaxPeriodCascadeVatDelta,
  TaxReviewDecision,
  TaxReviewSummary,
  TaxRevisionChanges,
  TaxStaleArtifact,
} from './types';

const filingKey = (requestId: string, revision: number): string => `${requestId}|${revision}`;

export interface TaxPeriodSelection {
  requestId: string;
  revision: number;
}

export interface TaxPeriodIssueReviewState {
  pendingIssueIds: string[];
  acknowledgedIssueIds: string[];
  rejectedIssueIds: string[];
  revisionRequiredIssueIds: string[];
  blocked: boolean;
}

function decisionBelongs(decision: TaxReviewDecision, requestId: string): boolean {
  return decision.requestId === undefined || decision.requestId === requestId;
}

/** Current-global-revision decisions are scoped by generated period request when present. */
export function periodIssueReviewState(
  calculation: TaxCalculation,
  decisions: readonly TaxReviewDecision[],
  revision: number,
  requestId: string,
): TaxPeriodIssueReviewState {
  const current = decisions.filter((decision) => decision.revision === revision && decisionBelongs(decision, requestId));
  const byIssue = new Map(current.map((decision) => [decision.issueId, decision]));
  const pendingIssueIds: string[] = [];
  const acknowledgedIssueIds: string[] = [];
  const rejectedIssueIds: string[] = [];
  const revisionRequiredIssueIds: string[] = [];
  for (const issue of calculation.issues) {
    if (issue.resolution === 'revise') {
      revisionRequiredIssueIds.push(issue.id);
      continue;
    }
    const decision = byIssue.get(issue.id);
    if (!decision || decision.fingerprint !== issue.fingerprint) pendingIssueIds.push(issue.id);
    else if (decision.decision === 'acknowledged') acknowledgedIssueIds.push(issue.id);
    else rejectedIssueIds.push(issue.id);
  }
  const sort = (values: string[]) => values.sort(compareText);
  const state = {
    pendingIssueIds: sort(pendingIssueIds),
    acknowledgedIssueIds: sort(acknowledgedIssueIds),
    rejectedIssueIds: sort(rejectedIssueIds),
    revisionRequiredIssueIds: sort(revisionRequiredIssueIds),
  };
  return {
    ...state,
    blocked: !calculation.conserved || state.revisionRequiredIssueIds.length > 0
      || state.rejectedIssueIds.length > 0 || state.pendingIssueIds.length > 0,
  };
}

function reviewSummary(
  caseData: TaxCaseData,
  calculation: TaxCalculation,
  issues: TaxPeriodIssueReviewState,
  filing: ReturnType<typeof buildFilingState>,
): TaxReviewSummary {
  const productionEligible = rulesProductionEligible(caseData.rules, caseData.jurisdiction)
    && !calculation.issues.some((issue: TaxIssue) => /RULE_CONFLICT|RULE_CROSS_PERIOD/.test(issue.code));
  return {
    pendingIssueIds: issues.pendingIssueIds,
    acknowledgedIssueIds: issues.acknowledgedIssueIds,
    rejectedIssueIds: issues.rejectedIssueIds,
    revisionRequiredIssueIds: issues.revisionRequiredIssueIds,
    filingReviewReady: filing.schedule.status === 'ready',
    productionEligible,
    readyForDelivery: !issues.blocked && filing.schedule.status === 'ready' && filing.dispositionSummary.conserved,
  };
}

export function ensureCaseDataSnapshot(checkpoint: TaxEngineCheckpoint): void {
  const snapshots = checkpoint.caseDataHistory ?? [];
  const key = filingKey(checkpoint.requestId, checkpoint.revision);
  const matches = snapshots.filter((snapshot) => filingKey(snapshot.requestId, snapshot.revision) === key);
  const snapshot: TaxCaseDataSnapshot = {
    requestId: checkpoint.requestId,
    revision: checkpoint.revision,
    periodId: checkpoint.caseData.period.id,
    caseData: cloneTaxJson(checkpoint.caseData),
  };
  if (!matches.length) snapshots.push(snapshot);
  else if (matches.length > 1) throw new Error(`caseDataHistory 存在重复当前快照：${key}`);
  else if (JSON.stringify(matches[0]) !== JSON.stringify(snapshot)) throw new Error(`caseDataHistory 当前快照被篡改：${key}`);
  checkpoint.caseDataHistory = snapshots;
}

export function resolveTaxPeriodSnapshot(
  checkpoint: TaxEngineCheckpoint,
  selection?: TaxPeriodSelection,
): TaxCaseDataSnapshot {
  const requestId = selection?.requestId ?? checkpoint.requestId;
  const revision = selection?.revision ?? checkpoint.revision;
  if (revision !== checkpoint.revision) throw new Error(`只能选择当前 revision=${checkpoint.revision} 的期间；拒绝陈旧 revision=${revision}`);
  const snapshots = (checkpoint.caseDataHistory ?? [])
    .filter((snapshot) => snapshot.requestId === requestId && snapshot.revision === revision);
  if (snapshots.length > 1) throw new Error(`期间 ${requestId} 存在重复 caseData 快照`);
  const snapshot = snapshots[0];
  if (!snapshot && selection) throw new Error(`当前 revision 不存在可选择期间：${requestId}`);
  const resolved = snapshot ?? {
    requestId: checkpoint.requestId,
    revision: checkpoint.revision,
    periodId: checkpoint.caseData.period.id,
    caseData: checkpoint.caseData,
  };
  if (!selection && (resolved.requestId !== checkpoint.requestId || resolved.revision !== checkpoint.revision)) {
    throw new Error('当前 caseData 快照身份不匹配');
  }
  return cloneTaxJson(resolved);
}

function latestFilings(history: readonly TaxFilingRecord[]): Map<string, TaxFilingRecord> {
  const latest = new Map<string, TaxFilingRecord>();
  for (const filing of history) {
    const existing = latest.get(filing.period.id);
    if (!existing || filing.revision > existing.revision) latest.set(filing.period.id, filing);
    else if (filing.revision === existing.revision && filingKey(filing.requestId, filing.revision) !== filingKey(existing.requestId, existing.revision)) {
      throw new Error(`期间 ${filing.period.id} 在同一 revision 存在多个当前 filing，无法确定权威期末`);
    }
  }
  return latest;
}

function assertRawContinuationAcyclic(continuations: readonly TaxContinuationRecord[]): void {
  const adjacency = new Map<string, string[]>();
  const identities = new Set<string>();
  for (const edge of continuations) {
    if (identities.has(edge.id)) throw new Error(`continuation ID 重复：${edge.id}`);
    identities.add(edge.id);
    const from = filingKey(edge.fromRequestId, edge.fromRevision);
    const to = filingKey(edge.toRequestId, edge.toRevision);
    if (from === to) throw new Error(`continuation 存在循环：${edge.id}`);
    const next = adjacency.get(from) ?? [];
    next.push(to);
    adjacency.set(from, next);
  }
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (node: string): void => {
    if (visiting.has(node)) throw new Error(`continuation DAG 存在循环：${node}`);
    if (visited.has(node)) return;
    visiting.add(node);
    for (const next of adjacency.get(node) ?? []) visit(next);
    visiting.delete(node);
    visited.add(node);
  };
  for (const node of adjacency.keys()) visit(node);
}

function nextDate(date: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) throw new Error(`期间日期未规范化：${date}`);
  const days = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + 1);
  return new Date(days).toISOString().slice(0, 10);
}

export function assertContinuationPeriods(from: TaxPeriod, to: TaxPeriod): void {
  if (to.start <= from.end) throw new Error('continuation 下一期间必须晚于上一期间且不得重叠');
  if (to.start !== nextDate(from.end)) {
    throw new Error(`continuation 期间缺口：${from.id} 结束于 ${from.end}，${to.id} 开始于 ${to.start}`);
  }
}

interface ActiveTopology {
  latest: Map<string, TaxFilingRecord>;
  outgoing: Map<string, TaxContinuationRecord[]>;
  incoming: Map<string, TaxContinuationRecord[]>;
  order: string[];
}

function activeContinuationTopology(checkpoint: TaxEngineCheckpoint): ActiveTopology {
  assertRawContinuationAcyclic(checkpoint.continuations);
  const latest = latestFilings(checkpoint.filingHistory);
  const byKey = new Map(checkpoint.filingHistory.map((filing) => [filingKey(filing.requestId, filing.revision), filing]));
  const outgoing = new Map<string, TaxContinuationRecord[]>();
  const incoming = new Map<string, TaxContinuationRecord[]>();
  const activePairs = new Set<string>();
  for (const edge of checkpoint.continuations) {
    const from = byKey.get(filingKey(edge.fromRequestId, edge.fromRevision));
    const to = byKey.get(filingKey(edge.toRequestId, edge.toRevision));
    if (!from || !to) throw new Error(`continuation ${edge.id} 的 filing 端点不存在`);
    if (from.period.id !== edge.fromPeriodId || to.period.id !== edge.toPeriodId) throw new Error(`continuation ${edge.id} 的期间身份不匹配`);
    if (latest.get(from.period.id) !== from || latest.get(to.period.id) !== to) continue;
    if (from.period.id === to.period.id) throw new Error(`continuation 不得连接同一期间：${edge.id}`);
    assertContinuationPeriods(from.period, to.period);
    const pair = `${from.period.id}|${to.period.id}`;
    if (activePairs.has(pair)) throw new Error(`continuation 当前期间边重复：${pair}`);
    activePairs.add(pair);
    outgoing.set(from.period.id, [...(outgoing.get(from.period.id) ?? []), edge]);
    incoming.set(to.period.id, [...(incoming.get(to.period.id) ?? []), edge]);
  }
  for (const [periodId, edges] of incoming) {
    if (edges.length > 1) throw new Error(`期间 ${periodId} 有多个前一期，opening 来源不唯一`);
  }
  const adjacency = new Map<string, string[]>();
  const indegree = new Map<string, number>([...latest.keys()].map((periodId) => [periodId, 0]));
  for (const [from, edges] of outgoing) {
    adjacency.set(from, edges.map((edge) => edge.toPeriodId));
    for (const edge of edges) indegree.set(edge.toPeriodId, (indegree.get(edge.toPeriodId) ?? 0) + 1);
  }
  const ready = [...latest.keys()].filter((periodId) => indegree.get(periodId) === 0).sort(compareText);
  const order: string[] = [];
  while (ready.length) {
    const periodId = ready.shift()!;
    order.push(periodId);
    for (const next of (adjacency.get(periodId) ?? []).slice().sort(compareText)) {
      const degree = indegree.get(next)! - 1;
      indegree.set(next, degree);
      if (degree === 0) {
        ready.push(next);
        ready.sort(compareText);
      }
    }
  }
  if (order.length !== latest.size) throw new Error('当前 continuation DAG 存在循环');
  return { latest, outgoing, incoming, order };
}

/** Validates all current period edges even when no correction cascade has yet been created. */
export function validateTaxContinuations(checkpoint: TaxEngineCheckpoint): void {
  activeContinuationTopology(checkpoint);
}

export function hasCurrentSuccessors(checkpoint: TaxEngineCheckpoint, requestId: string): boolean {
  const topology = activeContinuationTopology(checkpoint);
  const filing = checkpoint.filingHistory.find((item) => item.requestId === requestId && item.revision === checkpoint.revision);
  return Boolean(filing && (topology.outgoing.get(filing.period.id)?.length ?? 0));
}

function descendantOrder(topology: ActiveTopology, targetPeriodId: string): string[] {
  const seen = new Set<string>([targetPeriodId]);
  const order: string[] = [];
  const visit = (periodId: string): void => {
    if (order.includes(periodId)) return;
    order.push(periodId);
    const next = (topology.outgoing.get(periodId) ?? []).map((edge) => edge.toPeriodId).sort(compareText);
    for (const child of next) {
      if (seen.has(child)) throw new Error(`continuation 后代存在循环：${child}`);
      seen.add(child);
      visit(child);
    }
  };
  visit(targetPeriodId);
  // DFS above follows sorted branches; topological levels make the intended order explicit and stable.
  const rank = new Map<string, number>([[targetPeriodId, 0]]);
  for (const periodId of order) {
    for (const edge of topology.outgoing.get(periodId) ?? []) {
      const nextRank = (rank.get(periodId) ?? 0) + 1;
      rank.set(edge.toPeriodId, Math.max(rank.get(edge.toPeriodId) ?? 0, nextRank));
    }
  }
  return order.sort((left, right) => (rank.get(left)! - rank.get(right)!)
    || topology.latest.get(left)!.period.start.localeCompare(topology.latest.get(right)!.period.start)
    || compareText(left, right));
}

function applyChanges(base: TaxCaseData, changes: TaxRevisionChanges, openingCredit?: TaxCaseData['openingCredit']): TaxCaseData {
  const enterprise = changes.enterprise ? {
    accountingProfit: changes.enterprise.accountingProfit ? {
      ...base.enterprise.accountingProfit,
      ...changes.enterprise.accountingProfit,
      sourceCell: changes.enterprise.accountingProfit.sourceCell ?? base.enterprise.accountingProfit.sourceCell,
    } : base.enterprise.accountingProfit,
    revenueAmount: changes.enterprise.revenueAmount ? {
      ...base.enterprise.revenueAmount,
      ...changes.enterprise.revenueAmount,
      sourceCell: changes.enterprise.revenueAmount.sourceCell ?? base.enterprise.revenueAmount.sourceCell,
    } : base.enterprise.revenueAmount,
  } : base.enterprise;
  return normalizeCaseData({
    ...base,
    ...changes,
    openingCredit: openingCredit ?? changes.openingCredit ?? base.openingCredit,
    enterprise,
    ...(changes.lines ? { sources: [] } : {}),
  });
}

export interface TaxPeriodCascadeApplication {
  caseData: TaxCaseData;
  caseDataHistory: TaxCaseDataSnapshot[];
  filingHistory: TaxFilingRecord[];
  continuations: TaxContinuationRecord[];
  record: TaxPeriodCascadeRecord;
}

export interface TaxPeriodCascadeParams {
  requestId: string;
  revision: number;
  changedAt: number;
  changes: TaxRevisionChanges;
  correction: TaxCorrectionInput;
}

function snapshotForPrevious(checkpoint: TaxEngineCheckpoint, filing: TaxFilingRecord): TaxCaseDataSnapshot {
  if (filing.requestId === checkpoint.requestId && filing.revision === checkpoint.revision) {
    return {
      requestId: filing.requestId,
      revision: filing.revision,
      periodId: filing.period.id,
      caseData: cloneTaxJson(checkpoint.caseData),
    };
  }
  const matches = (checkpoint.caseDataHistory ?? []).filter((snapshot) => snapshot.requestId === filing.requestId && snapshot.revision === filing.revision);
  if (matches.length !== 1) throw new Error(`期间 ${filing.period.id} 缺少唯一权威 caseDataHistory，不能级联重算`);
  if (matches[0]!.periodId !== filing.period.id) throw new Error(`期间 ${filing.period.id} 的 caseDataHistory 身份不匹配`);
  return cloneTaxJson(matches[0]!);
}

function cascadeRequestId(rootRequestId: string, index: number): string {
  const requestId = index === 0 ? rootRequestId : `${rootRequestId}-c${index}`;
  normalizeSafeId(requestId, '级联期间 requestId');
  return requestId;
}

function correctedDelta(previous: TaxFilingRecord, current: TaxFilingRecord, caseData: TaxCaseData): TaxPeriodCascadeVatDelta {
  const delta = (key: keyof TaxPeriodCascadeVatDelta): string => quantize(
    subtract(current.vat[key], previous.vat[key]), caseData.rounding.summaryScale, caseData.rounding.summaryMode,
  );
  return {
    openingCredit: delta('openingCredit'),
    currentPayable: delta('currentPayable'),
    currentCredit: delta('currentCredit'),
    endingCredit: delta('endingCredit'),
    nextPeriodCarryforward: delta('nextPeriodCarryforward'),
  };
}

export function applyTaxPeriodCascade(previous: TaxEngineCheckpoint, params: TaxPeriodCascadeParams): TaxPeriodCascadeApplication {
  const { correction, changes, requestId, revision } = params;
  const reviewer = normalizeIdentifier(correction.reviewer, '级联更正复核人');
  const reason = normalizeIdentifier(correction.reason, '级联更正理由');
  const sourceRefs = normalizeSourceRefs(correction.sourceRefs, 'correction.sourceRefs');
  const topology = activeContinuationTopology(previous);
  const targetByRequest = correction.targetRequestId
    ? previous.filingHistory.find((filing) => filing.requestId === correction.targetRequestId)
    : undefined;
  if (correction.targetRequestId && !targetByRequest) throw new Error(`历史更正目标不存在：${correction.targetRequestId}`);
  const targetPeriodId = correction.targetPeriodId ?? targetByRequest?.period.id ?? previous.caseData.period.id;
  const target = topology.latest.get(targetPeriodId);
  if (!target) throw new Error(`历史更正期间不存在：${targetPeriodId}`);
  if (correction.targetPeriodId && targetByRequest && correction.targetPeriodId !== targetByRequest.period.id) {
    throw new Error('correction.targetRequestId 与 targetPeriodId 不匹配');
  }
  if (correction.baseFingerprint !== target.fingerprint) throw new Error('correction.baseFingerprint 必须等于目标期间最新 filing；拒绝陈旧级联更正');
  if (changes.period) throw new Error('级联更正禁止改变目标 period；请保留 continuation 期间身份');
  if (previous.filingHistory.some((filing) => filing.requestId === requestId)) throw new Error('级联更正 requestId 已存在；历史请求不可覆盖');
  const order = descendantOrder(topology, targetPeriodId);
  const rootIncoming = topology.incoming.get(targetPeriodId) ?? [];
  if (rootIncoming.length > 1) throw new Error(`期间 ${targetPeriodId} 有多个前一期，无法级联`);
  if (rootIncoming.length && changes.openingCredit) throw new Error('有前一期时禁止覆盖 openingCredit；只能来自前一期最新期末');

  const caseDataHistory = cloneTaxJson(previous.caseDataHistory ?? []);
  const filingHistory = cloneTaxJson(previous.filingHistory);
  const continuations = cloneTaxJson(previous.continuations);
  const nodes: TaxPeriodCascadeNodeRecord[] = [];
  const generated = new Map<string, { filing: TaxFilingRecord; caseData: TaxCaseData }>();
  const replacementEdges = new Map<string, TaxContinuationRecord>();
  const cascadeId = normalizeSafeId(`${requestId}-cascade`, '级联 ID');

  for (let index = 0; index < order.length; index += 1) {
    const periodId = order[index]!;
    const previousFiling = topology.latest.get(periodId)!;
    const base = snapshotForPrevious(previous, previousFiling).caseData;
    const previousRequest = cascadeRequestId(requestId, index);
    if (filingHistory.some((filing) => filing.requestId === previousRequest)) throw new Error(`级联生成 requestId 已存在：${previousRequest}`);
    const oldIncoming = topology.incoming.get(periodId) ?? [];
    if (oldIncoming.length > 1) throw new Error(`期间 ${periodId} 有多个前一期，无法确定 opening`);
    const oldEdge = oldIncoming[0];
    let parent: { filing: TaxFilingRecord; caseData: TaxCaseData } | undefined;
    if (oldEdge) {
      parent = generated.get(oldEdge.fromPeriodId) ?? (() => {
        const parentFiling = topology.latest.get(oldEdge.fromPeriodId)!;
        return { filing: parentFiling, caseData: snapshotForPrevious(previous, parentFiling).caseData };
      })();
      if (index > 0 && !generated.has(oldEdge.fromPeriodId)) throw new Error('级联拓扑顺序错误：前一期尚未重算');
    }
    const openingCredit = parent ? {
      amount: parent.filing.vat.endingCredit,
      sourceCell: cloneTaxJson(oldEdge!.sourceRefs[0]!),
    } : undefined;
    const caseData = applyChanges(base, index === 0 ? changes : {}, openingCredit);
    const calculated = calculateTaxCase(caseData);
    if (parent && compare(caseData.openingCredit.amount, parent.filing.vat.endingCredit) !== 0) {
      throw new Error(`后继期 ${periodId} opening 必须来自前一期最新 corrected ending`);
    }
    const periodCorrection: TaxCorrectionInput = index === 0 ? correction : {
      reason: `历史更正级联重算：${reason}`,
      reviewer,
      correctedAt: correction.correctedAt,
      sourceRefs: oldEdge?.sourceRefs ?? sourceRefs,
      baseFingerprint: previousFiling.fingerprint,
    };
    const filing = createFilingRecord(caseData, calculated.calculation, {
      requestId: previousRequest,
      revision,
      parentRevision: previousFiling.revision,
    }, periodCorrection, previousFiling);
    filingHistory.push(filing);
    const snapshots = caseDataHistory.filter((snapshot) => snapshot.requestId === previousRequest && snapshot.revision === revision);
    if (snapshots.length) throw new Error(`级联 caseDataHistory 身份重复：${previousRequest}`);
    caseDataHistory.push({ requestId: previousRequest, revision, periodId, caseData: cloneTaxJson(caseData) });
    nodes.push({
      periodId,
      requestId: previousRequest,
      revision,
      previousRequestId: previousFiling.requestId,
      previousRevision: previousFiling.revision,
      ...(parent ? { parentRequestId: parent.filing.requestId, parentRevision: parent.filing.revision } : {}),
      ...(oldEdge ? { continuationId: `${cascadeId}-to-${index}` } : {}),
    });
    generated.set(periodId, { filing, caseData });
    if (oldEdge && parent) {
      const nextEdge: TaxContinuationRecord = {
        ...cloneTaxJson(oldEdge),
        id: `${cascadeId}-to-${index}`,
        fromRequestId: parent.filing.requestId,
        fromRevision: parent.filing.revision,
        toRequestId: filing.requestId,
        toRevision: filing.revision,
        amount: parent.filing.vat.endingCredit,
        reason: `历史更正级联重算：${reason}`,
        reviewer,
        continuedAt: params.changedAt,
        previousFilingFingerprint: parent.filing.fingerprint,
        cascadeOfContinuationId: oldEdge.id,
      };
      continuations.push(nextEdge);
      replacementEdges.set(oldEdge.id, nextEdge);
    }
  }
  const rootCaseData = generated.get(targetPeriodId)!.caseData;
  const record: TaxPeriodCascadeRecord = {
    id: cascadeId,
    targetPeriodId,
    rootRequestId: requestId,
    revision,
    reason,
    reviewer,
    correctedAt: correction.correctedAt,
    sourceRefs,
    nodes,
  };
  const nextIdentity: TaxEngineCheckpoint = {
    ...cloneTaxJson(previous),
    requestId,
    revision,
    caseData: rootCaseData,
    caseDataHistory,
    filingHistory,
    continuations,
    periodCascades: [...(previous.periodCascades ?? []), record],
  };
  activeContinuationTopology(nextIdentity);
  return { caseData: rootCaseData, caseDataHistory, filingHistory, continuations, record };
}

function receiptViews(
  checkpoint: TaxEngineCheckpoint,
  current: TaxFilingRecord,
): TaxPeriodCascadeReceipt[] {
  const effective = selectEffectiveDispositions(checkpoint.filingHistory, checkpoint.dispositions, current, checkpoint.lineageId);
  return effective.records.filter((record) => record.kind !== 'retained-credit' && record.receipt).map((record) => ({
    key: `${current.period.id}|${record.kind}|${record.receipt!.reference}`,
    kind: record.kind as 'payment' | 'refund' | 'other-disposition',
    periodId: current.period.id,
    reference: record.receipt!.reference,
    amount: record.amount,
    requestId: record.requestId,
    revision: record.revision,
    ...(record.kind === 'refund' || record.kind === 'other-disposition'
      ? { paymentReceiptReference: record.paymentReceiptReference }
      : {}),
    sourceRefs: cloneTaxJson(record.receipt!.sourceRefs),
  })).sort((left, right) => compareText(left.key, right.key));
}

function creditBridge(
  _checkpoint: TaxEngineCheckpoint,
  node: TaxPeriodCascadeNodeRecord,
  previous: TaxFilingRecord,
  current: TaxFilingRecord,
  parent: TaxFilingRecord | undefined,
  dispositionSummary: ReturnType<typeof buildFilingState>['dispositionSummary'],
): TaxPeriodCascadeCreditBridge {
  const openingFromPreviousEnding = parent?.vat.endingCredit ?? null;
  const conserved = (openingFromPreviousEnding === null || compare(current.vat.openingCredit, openingFromPreviousEnding) === 0)
    && dispositionSummary.conserved;
  return {
    continuationId: node.continuationId ?? null,
    fromPeriodId: parent?.period.id ?? null,
    fromRequestId: parent?.requestId ?? null,
    fromCorrectedFilingFingerprint: parent?.fingerprint ?? null,
    openingBefore: previous.vat.openingCredit,
    openingFromPreviousEnding,
    openingAfter: current.vat.openingCredit,
    endingBefore: previous.vat.endingCredit,
    endingAfter: current.vat.endingCredit,
    recordedRetainedCredit: dispositionSummary.recordedRetainedCredit,
    trustedNextPeriodOpening: dispositionSummary.trustedNextPeriodOpening,
    conserved,
  };
}

export function materializeTaxPeriodCascade(checkpoint: TaxEngineCheckpoint): TaxPeriodCascadeResult | undefined {
  const record = checkpoint.periodCascades?.at(-1);
  if (!record || record.revision !== checkpoint.revision) return undefined;
  const historyByKey = new Map(checkpoint.filingHistory.map((filing) => [filingKey(filing.requestId, filing.revision), filing]));
  const parentByPeriod = new Map<string, TaxFilingRecord>();
  const periods: TaxPeriodCascadePeriodResult[] = [];
  for (const node of record.nodes) {
    const current = historyByKey.get(filingKey(node.requestId, node.revision));
    const previous = historyByKey.get(filingKey(node.previousRequestId, node.previousRevision));
    if (!current || !previous || current.period.id !== node.periodId || previous.period.id !== node.periodId) {
      throw new Error(`级联期间 ${node.periodId} 的 filing 身份不完整`);
    }
    const snapshot = resolveTaxPeriodSnapshot(checkpoint, { requestId: node.requestId, revision: node.revision });
    const caseData = normalizeCaseData(snapshot.caseData);
    const calculated = calculateTaxCase(caseData);
    const publicPeriodCalculation = cloneTaxJson(calculated.calculation);
    // The selected period already carries the full Decimal trace in result.calculation.
    // Repeating it for every cascade period exceeds QuickJS output limits without adding evidence.
    for (const line of publicPeriodCalculation.lines) line.trace = [];
    for (const line of publicPeriodCalculation.expenses) line.trace = [];
    const issues = periodIssueReviewState(calculated.calculation, checkpoint.reviewDecisions, node.revision, node.requestId);
    const filing = buildFilingState(
      caseData, calculated.calculation, checkpoint.filingHistory, checkpoint.filingReviews,
      checkpoint.dispositions, checkpoint.continuations, node.requestId, node.revision,
      issues.blocked, checkpoint.lineageId,
    );
    let parent: TaxFilingRecord | undefined;
    if (node.parentRequestId !== undefined) {
      const matches = checkpoint.filingHistory.filter((item) => item.requestId === node.parentRequestId && item.revision === node.parentRevision);
      if (matches.length !== 1) throw new Error(`级联期间 ${node.periodId} 的前一期 filing 不唯一`);
      parent = matches[0]!;
      if (parentByPeriod.has(node.periodId)) throw new Error(`级联期间 ${node.periodId} 的前一期重复`);
      parentByPeriod.set(node.periodId, parent);
      const parentSnapshot = snapshotForPrevious(checkpoint, parent);
      const parentCalculated = calculateTaxCase(parentSnapshot.caseData).calculation;
      if (compare(parentCalculated.vat.endingCredit, parent.vat.endingCredit) !== 0
        || compare(caseData.openingCredit.amount, parentCalculated.vat.endingCredit) !== 0) {
        throw new Error(`后继期 ${node.periodId} opening 只能来自前一期最新 corrected ending`);
      }
    }
    const review = reviewSummary(caseData, calculated.calculation, issues, filing);
    const staleReviews = checkpoint.filingReviews.filter((item) => {
      const reviewedFiling = historyByKey.get(filingKey(item.requestId, item.revision));
      return reviewedFiling?.period.id === node.periodId && item.filingFingerprint !== current.fingerprint;
    }).map((item) => ({ requestId: item.requestId, revision: item.revision, filingFingerprint: item.filingFingerprint }))
      .sort((left, right) => left.revision - right.revision || compareText(left.requestId, right.requestId));
    periods.push({
      period: cloneTaxJson(caseData.period),
      requestId: node.requestId,
      revision: node.revision,
      previousRequestId: node.previousRequestId,
      previousRevision: node.previousRevision,
      calculation: publicPeriodCalculation,
      current: cloneTaxJson(filing.current),
      schedule: cloneTaxJson(filing.schedule),
      dispositionSummary: cloneTaxJson(filing.dispositionSummary),
      review,
      delta: correctedDelta(previous, current, caseData),
      creditBridge: creditBridge(checkpoint, node, previous, current, parent, filing.dispositionSummary),
      receipts: receiptViews(checkpoint, current),
      staleReviews,
      confirmationRequired: true,
      confirmed: review.readyForDelivery,
    });
  }
  return {
    id: record.id,
    targetPeriodId: record.targetPeriodId,
    rootRequestId: record.rootRequestId,
    revision: record.revision,
    reason: record.reason,
    reviewer: record.reviewer,
    correctedAt: record.correctedAt,
    sourceRefs: cloneTaxJson(record.sourceRefs),
    periods,
    allPeriodsConfirmed: periods.every((period) => period.confirmed),
    externalSubmission: false,
    filingDeclared: false,
    taxPayment: false,
    taxRefund: false,
  };
}

export function deriveTaxStaleArtifacts(checkpoint: TaxEngineCheckpoint): TaxStaleArtifact[] {
  const latest = latestFilings(checkpoint.filingHistory);
  const byKey = new Map(checkpoint.filingHistory.map((filing) => [filingKey(filing.requestId, filing.revision), filing]));
  const plans = new Map(checkpoint.deliveryPreparations.map((plan) => [plan.generationId, plan]));
  const previousPlans = new Map((checkpoint.deliveryPreparationHistory ?? []).map((plan) => [plan.generationId, plan]));
  for (const [generationId] of previousPlans) {
    if (!plans.has(generationId)) {
      const currentPlan = checkpoint.deliveryPreparations.find((plan) => plan.generationId === generationId);
      if (currentPlan) previousPlans.set(generationId, currentPlan);
    }
  }
  const stale: TaxStaleArtifact[] = [];
  const append = (kind: TaxStaleArtifact['kind'], generationId: string, requestId: string | undefined, revision: number): void => {
    const filing = requestId === undefined ? undefined : byKey.get(filingKey(requestId, revision));
    const current = filing ? latest.get(filing.period.id) : undefined;
    const isStale = filing ? current !== filing : revision < checkpoint.revision;
    if (!isStale) return;
    stale.push({
      kind,
      generationId,
      requestId: requestId ?? null,
      revision,
      periodId: filing?.period.id ?? null,
      stale: true,
      reason: 'PERIOD_REVISION_SUPERSEDED',
      supersededByRequestId: current?.requestId ?? null,
      supersededByRevision: current?.revision ?? null,
    });
  };
  for (const plan of checkpoint.deliveryPreparations) append('delivery-preparation', plan.generationId, plan.requestId, plan.revision);
  for (const [generationId, identity] of previousPlans) {
    if (!checkpoint.deliveryPreparations.some((plan) => plan.generationId === generationId)) {
      append('delivery-preparation', generationId, identity.requestId, identity.revision);
    }
  }
  for (const publication of checkpoint.publications) {
    const plan = plans.get(publication.generationId) ?? previousPlans.get(publication.generationId);
    append('publication', publication.generationId, publication.requestId ?? plan?.requestId, publication.revision);
  }
  return stale.sort((left, right) => compareText(left.kind, right.kind) || compareText(left.generationId, right.generationId));
}
