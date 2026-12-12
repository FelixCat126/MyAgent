import { calculateTaxCase, normalizeCaseData } from './calculate';
import { canonicalDecimal, compare, quantize, sum } from './decimal';
import { prepareTaxDelivery } from './delivery';
import { buildFilingState, createFilingRecord, normalizeReceipt, selectEffectiveDispositions } from './filing';
import { cloneTaxJson, compareText, normalizeIdentifier, normalizeSafeId, normalizeSourceRefs, normalizeTaxDate } from './normalize';
import {
  applyTaxPeriodCascade,
  assertContinuationPeriods,
  deriveTaxStaleArtifacts,
  ensureCaseDataSnapshot,
  hasCurrentSuccessors,
  materializeTaxPeriodCascade,
  periodIssueReviewState,
  resolveTaxPeriodSnapshot,
  validateTaxContinuations,
} from './periodCascade';
import type { TaxPeriodSelection } from './periodCascade';
import { buildTaxReport } from './report';
import { recordTaxPublication } from './publication';
import { rulesProductionEligible } from './rules';
import { TAX_DISCLAIMERS } from './types';
import type {
  TaxCaseData,
  TaxDeliveryMode,
  TaxDeliveryPlan,
  TaxDispositionRecord,
  TaxEngineCheckpoint,
  TaxEngineInput,
  TaxEngineOutput,
  TaxFilingRecord,
  TaxFilingReviewRecord,
  TaxIssue,
  TaxIssueDecisionInput,
  TaxReviewDecision,
  TaxReviewSummary,
  TaxRunResult,
} from './types';

const OPERATIONS = new Set(['run', 'revise', 'review', 'deliver']);
const GENERATION_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function required<T>(value: T | undefined, label: string): T {
  if (value === undefined || value === null) throw new Error(`缺少 ${label}`);
  return value;
}

function timestamp(value: unknown, label: string): number {
  if (!Number.isSafeInteger(value) || (value as number) < 0) throw new Error(`${label} 必须是非负整数显式时间戳`);
  return value as number;
}

function validateInput(raw: unknown): TaxEngineInput {
  if (!isRecord(raw)) throw new Error('税务引擎输入必须是对象');
  const input = raw as unknown as TaxEngineInput;
  if (!OPERATIONS.has(input.operation)) throw new Error('operation 必须为 run、revise、review 或 deliver');
  normalizeSafeId(input.requestId, 'requestId');
  if (!Number.isSafeInteger(input.revision) || input.revision < 1) throw new Error('revision 必须是正整数');
  if (input.operation !== 'revise' && (input.correction || input.continuation)) throw new Error('correction/continuation 只能用于 revise');
  if (input.operation !== 'review' && (input.review || input.decisions)) throw new Error('review/decisions 只能用于 review');
  if (input.operation !== 'deliver' && input.delivery) throw new Error('delivery 只能用于 deliver');
  return input;
}

function caseDataFromInput(input: TaxEngineInput): TaxCaseData {
  if (input.caseData !== undefined && !isRecord(input.caseData)) throw new Error('caseData 必须是对象');
  const draft = input.caseData ?? ({} as TaxCaseData);
  const field = <K extends keyof TaxCaseData>(key: K): TaxCaseData[K] => {
    const explicit = input[key];
    const fallback = draft[key];
    return required((typeof explicit === 'string' && explicit === '' ? fallback : explicit ?? fallback) as TaxCaseData[K] | undefined, `caseData.${key}`);
  };
  return normalizeCaseData({
    title: field('title'),
    currency: field('currency'),
    jurisdiction: field('jurisdiction'),
    period: field('period'),
    rules: field('rules'),
    rounding: field('rounding'),
    openingCredit: field('openingCredit'),
    enterprise: field('enterprise'),
    filingSchedule: field('filingSchedule'),
    lines: field('lines'),
    expenses: field('expenses'),
    sources: field('sources'),
    allowSyntheticRules: field('allowSyntheticRules'),
  });
}

function requireCheckpoint(value: TaxEngineCheckpoint | undefined): TaxEngineCheckpoint {
  if (!value) throw new Error('该操作需要税务检查点');
  if (value.schemaVersion !== 2 || value.engineVersion !== 'tax-cn-1.4.0') throw new Error('检查点 schemaVersion 或 engineVersion 不兼容');
  normalizeSafeId(value.requestId, '检查点 requestId');
  normalizeSafeId(value.lineageId, '检查点 lineageId');
  if (!Number.isSafeInteger(value.revision) || value.revision < 1) throw new Error('检查点 revision 无效');
  if (!Array.isArray(value.reviewDecisions) || !Array.isArray(value.revisionHistory)
    || !Array.isArray(value.filingHistory) || !Array.isArray(value.filingReviews)
    || !Array.isArray(value.dispositions) || !Array.isArray(value.continuations)
    || !Array.isArray(value.deliveryPreparations) || !Array.isArray(value.publications)
    || (value.caseDataHistory !== undefined && !Array.isArray(value.caseDataHistory))
    || (value.periodCascades !== undefined && !Array.isArray(value.periodCascades))) {
    throw new Error('检查点历史结构无效');
  }
  return cloneTaxJson(value);
}

interface MaterializedCheckpoint {
  result: TaxRunResult;
  warnings: string[];
}

function materialize(
  checkpoint: TaxEngineCheckpoint,
  reportMode: 'working' | TaxDeliveryMode = 'working',
  selection?: TaxPeriodSelection,
): MaterializedCheckpoint {
  validateTaxContinuations(checkpoint);
  const snapshot = resolveTaxPeriodSnapshot(checkpoint, selection);
  const caseData = normalizeCaseData(snapshot.caseData);
  const requestId = snapshot.requestId;
  const revision = snapshot.revision;
  if (!selection) {
    checkpoint.caseData = caseData;
    ensureCaseDataSnapshot(checkpoint);
  }
  const calculated = calculateTaxCase(caseData);
  if (!checkpoint.filingHistory.length && checkpoint.revision === 1 && !checkpoint.parentRequestId) {
    const original = createFilingRecord(caseData, calculated.calculation, {
      requestId, revision: 1, parentRevision: null,
    });
    checkpoint.filingHistory = [original];
  }
  const issues = periodIssueReviewState(calculated.calculation, checkpoint.reviewDecisions, revision, requestId);
  const filing = buildFilingState(
    caseData, calculated.calculation, checkpoint.filingHistory, checkpoint.filingReviews,
    checkpoint.dispositions, checkpoint.continuations, requestId, revision, issues.blocked,
    checkpoint.lineageId,
  );
  const productionEligible = rulesProductionEligible(caseData.rules, caseData.jurisdiction)
    && !calculated.calculation.issues.some((issue) => /RULE_CONFLICT|RULE_CROSS_PERIOD/.test(issue.code));
  const review: TaxReviewSummary = {
    pendingIssueIds: issues.pendingIssueIds,
    acknowledgedIssueIds: issues.acknowledgedIssueIds,
    rejectedIssueIds: issues.rejectedIssueIds,
    revisionRequiredIssueIds: issues.revisionRequiredIssueIds,
    filingReviewReady: filing.schedule.status === 'ready',
    productionEligible,
    readyForDelivery: !issues.blocked && filing.schedule.status === 'ready' && filing.dispositionSummary.conserved,
  };
  const metadata = { requestId, lineageId: checkpoint.lineageId, revision };
  const periodCascade = materializeTaxPeriodCascade(checkpoint);
  syncCascadeDeliveryHistory(checkpoint);
  const staleArtifacts = deriveTaxStaleArtifacts(checkpoint);
  const report = buildTaxReport(caseData, calculated.calculation, review, calculated.audits, metadata, filing, reportMode, periodCascade, staleArtifacts);
  // Cached calculation/report are diagnostics only. Every operation recreates them from authoritative case data above.
  if (!selection) {
    delete checkpoint.calculation;
    delete checkpoint.report;
  }
  const result: TaxRunResult = {
    requestId,
    title: caseData.title,
    lineageId: checkpoint.lineageId,
    revision,
    ...(checkpoint.parentRequestId ? { parentRequestId: checkpoint.parentRequestId } : {}),
    jurisdiction: caseData.jurisdiction,
    period: caseData.period,
    ruleSet: caseData.rules,
    calculation: calculated.calculation,
    issues: cloneTaxJson(calculated.calculation.issues),
    filing,
    review,
    reviewDecisions: cloneTaxJson(checkpoint.reviewDecisions),
    revisionHistory: cloneTaxJson(checkpoint.revisionHistory),
    sources: calculated.audits,
    report,
    deliveryPreparations: cloneTaxJson(checkpoint.deliveryPreparations),
    publications: cloneTaxJson(checkpoint.publications),
    staleArtifacts,
    ...(periodCascade ? { periodCascade } : {}),
    disclaimers: [...TAX_DISCLAIMERS],
  };
  const warnings = [...new Set([
    ...calculated.warnings,
    ...calculated.calculation.issues.map((issue: TaxIssue) => `${issue.code}: ${issue.message}`),
    ...(periodCascade?.periods.filter((period) => !period.confirmed)
      .map((period) => `PERIOD_CASCADE_CONFIRMATION_REQUIRED: ${period.period.id} 必须逐期人工复核并确认处置。`) ?? []),
    reportMode === 'draft' ? 'DRAFT: 草稿不是 final 交付、申报成功或缴税凭证。' : '',
  ].filter(Boolean))].sort(compareText);
  return { result, warnings };
}

function deliveryResultProjection(result: TaxRunResult): TaxRunResult {
  const projected = cloneTaxJson(result);
  for (const line of projected.calculation.lines) line.trace = [];
  for (const line of projected.calculation.expenses) line.trace = [];
  projected.filing.history = [cloneTaxJson(projected.filing.current)];
  projected.deliveryPreparations = [];
  return projected;
}

function compactCascadePlanForCheckpoint(plan: TaxDeliveryPlan): TaxDeliveryPlan {
  const compact = cloneTaxJson(plan);
  compact.document.content.text = '';
  compact.pdf.content.text = '';
  compact.workbook.sheets = [];
  compact.archive.entries = compact.archive.entries.map((entry) => entry.kind === 'inline-json'
    ? { ...entry, content: null }
    : entry);
  return compact;
}

function syncCascadeDeliveryHistory(checkpoint: TaxEngineCheckpoint): void {
  if (!checkpoint.periodCascades?.length) return;
  const identities = new Map<string, { generationId: string; requestId: string; revision: number; periodId?: string }>();
  for (const item of checkpoint.deliveryPreparationHistory ?? []) identities.set(item.generationId, cloneTaxJson(item));
  for (const plan of checkpoint.deliveryPreparations) {
    identities.set(plan.generationId, {
      generationId: plan.generationId, requestId: plan.requestId, revision: plan.revision,
      ...(plan.periodId ? { periodId: plan.periodId } : {}),
    });
  }
  checkpoint.deliveryPreparationHistory = [...identities.values()]
    .sort((left, right) => left.revision - right.revision || compareText(left.generationId, right.generationId));
}

function assertCurrent(input: TaxEngineInput, checkpoint: TaxEngineCheckpoint): void {
  if (input.revision !== checkpoint.revision) throw new Error(`${input.operation} 必须使用当前 revision=${checkpoint.revision}；拒绝陈旧 revision=${input.revision}`);
  if (input.requestId !== checkpoint.requestId) throw new Error(`${input.operation} 的 requestId 必须等于当前 ${checkpoint.requestId}`);
}

function periodSelection(
  checkpoint: TaxEngineCheckpoint,
  value: { periodRequestId?: string; periodRevision?: number } | undefined,
): TaxPeriodSelection | undefined {
  if (!value || (value.periodRequestId === undefined && value.periodRevision === undefined)) return undefined;
  if (!value.periodRequestId || value.periodRevision === undefined) throw new Error('期间复核/交付必须同时提供 periodRequestId 和 periodRevision');
  const requestId = normalizeSafeId(value.periodRequestId, 'periodRequestId');
  const revision = value.periodRevision;
  if (!Number.isSafeInteger(revision) || revision !== checkpoint.revision) {
    throw new Error(`periodRevision 必须等于当前 revision=${checkpoint.revision}`);
  }
  resolveTaxPeriodSnapshot(checkpoint, { requestId, revision });
  return { requestId, revision };
}

function normalizeDecision(input: TaxIssueDecisionInput): TaxIssueDecisionInput {
  return {
    issueId: normalizeIdentifier(input.issueId, '异常 ID'),
    fingerprint: normalizeIdentifier(input.fingerprint, '异常 fingerprint'),
    issueRevision: input.issueRevision,
    decision: input.decision,
    reason: normalizeIdentifier(input.reason, '复核理由'),
    reviewer: normalizeIdentifier(input.reviewer, '复核人'),
    decidedAt: timestamp(input.decidedAt, 'decidedAt'),
  };
}

function reviewDecisions(input: TaxEngineInput, checkpoint: TaxEngineCheckpoint): TaxIssueDecisionInput[] {
  const decisions = (input.decisions ?? []).map(normalizeDecision);
  const review = input.review;
  if (!review) return decisions;
  if (review.expectedRevision !== checkpoint.revision) throw new Error(`review.expectedRevision 必须等于当前 revision=${checkpoint.revision}`);
  const reason = normalizeIdentifier(review.reason, '复核理由');
  const reviewer = normalizeIdentifier(review.reviewer, '复核人');
  if (reason.length < 3) throw new Error('复核理由至少 3 个字符');
  const decidedAt = timestamp(review.decidedAt, 'review.decidedAt');
  const issueIds = review.issueIds ?? [];
  const fingerprintInputs = review.fingerprints ?? [];
  if (!Array.isArray(issueIds) || !Array.isArray(fingerprintInputs)) throw new Error('review.issueIds 和 fingerprints 必须是数组');
  if (new Set(issueIds).size !== issueIds.length) throw new Error('review.issueIds 不得重复');
  const fingerprints = new Map(fingerprintInputs.map((item) => [item.issueId, item.fingerprint]));
  if (fingerprints.size !== fingerprintInputs.length || fingerprintInputs.some((item) => !issueIds.includes(item.issueId))) {
    throw new Error('review.fingerprints 必须与 issueIds 一一对应');
  }
  if (issueIds.length && !['acknowledged', 'rejected'].includes(review.decision ?? '')) throw new Error('异常复核必须显式 decision');
  for (const issueId of issueIds) {
    const fingerprint = fingerprints.get(issueId);
    if (!fingerprint) throw new Error(`异常 ${issueId} 缺少当前 fingerprint`);
    decisions.push(normalizeDecision({
      issueId, fingerprint, issueRevision: checkpoint.revision, decision: review.decision!, reason, reviewer, decidedAt,
    }));
  }
  return decisions;
}

function applyReview(checkpoint: TaxEngineCheckpoint, input: TaxEngineInput, current: TaxRunResult): void {
  const decisions = reviewDecisions(input, checkpoint);
  const review = input.review;
  if (!decisions.length && !review?.filingReview && !review?.disposition) throw new Error('review 必须包含异常决定、filingReview 或 disposition');
  const issues = new Map(current.calculation.issues.map((issue) => [issue.id, issue]));
  const decided = new Set(checkpoint.reviewDecisions.filter((item) => item.revision === current.revision
    && (item.requestId === undefined || item.requestId === current.requestId)).map((item) => item.issueId));
  const batch = new Set<string>();
  for (const decision of decisions) {
    if (decision.reason.length < 3) throw new Error('复核理由至少 3 个字符');
    if (decision.issueRevision !== checkpoint.revision) throw new Error(`异常 ${decision.issueId} 的 issueRevision 已陈旧`);
    const issue = issues.get(decision.issueId);
    if (!issue) throw new Error(`当前 revision 不存在异常：${decision.issueId}`);
    if (issue.resolution !== 'review') throw new Error(`异常 ${decision.issueId} 必须修订数据或规则，不能仅复核消除`);
    if (issue.fingerprint !== decision.fingerprint) throw new Error(`异常 ${decision.issueId} fingerprint 已陈旧或不匹配`);
    if (decided.has(decision.issueId) || batch.has(decision.issueId)) throw new Error(`异常已有当前 revision 的不可变决定：${decision.issueId}`);
    if (!['acknowledged', 'rejected'].includes(decision.decision)) throw new Error('decision 必须为 acknowledged 或 rejected');
    batch.add(decision.issueId);
  }
  const additions: TaxReviewDecision[] = decisions.map((decision) => ({
    issueId: decision.issueId,
    decision: decision.decision,
    reason: decision.reason,
    reviewer: decision.reviewer,
    fingerprint: decision.fingerprint,
    decidedAt: decision.decidedAt,
    revision: current.revision,
    requestId: current.requestId,
    periodId: current.period.id,
  }));
  checkpoint.reviewDecisions = [...checkpoint.reviewDecisions, ...additions]
    .sort((left, right) => left.revision - right.revision || compareText(left.issueId, right.issueId) || left.decidedAt - right.decidedAt);

  if (review?.filingReview) {
    if (checkpoint.filingReviews.some((item) => item.requestId === current.requestId && item.revision === current.revision)) throw new Error('当前 filing revision 已有不可变复核记录');
    const filingReview = review.filingReview;
    if (filingReview.fingerprint !== current.filing.current.fingerprint) throw new Error('filingReview.fingerprint 已陈旧或不匹配当前权威重算');
    if (!['ready', 'changes-required'].includes(filingReview.decision)) throw new Error('filingReview.decision 必须为 ready 或 changes-required');
    const record: TaxFilingReviewRecord = {
      requestId: current.requestId,
      revision: current.revision,
      filingFingerprint: filingReview.fingerprint,
      decision: filingReview.decision,
      reason: normalizeIdentifier(review.reason, 'filing 复核理由'),
      reviewer: normalizeIdentifier(review.reviewer, 'filing 复核人'),
      reviewedOn: normalizeTaxDate(filingReview.reviewedOn),
      decidedAt: timestamp(review.decidedAt, 'review.decidedAt'),
      sourceRefs: normalizeSourceRefs(filingReview.sourceRefs, 'filingReview.sourceRefs'),
      ...(filingReview.receipt ? { receipt: normalizeReceipt(filingReview.receipt, 'filingReview.receipt') } : {}),
    };
    checkpoint.filingReviews = [...checkpoint.filingReviews, record]
      .sort((left, right) => left.revision - right.revision || compareText(left.requestId, right.requestId));
  }

  if (review?.disposition) {
    const disposition = review.disposition;
    if (!['payment', 'retained-credit', 'refund', 'other-disposition'].includes(disposition.kind)) {
      throw new Error('disposition.kind 必须为 payment、retained-credit、refund 或 other-disposition');
    }
    const selectedCaseData = resolveTaxPeriodSnapshot(checkpoint, { requestId: current.requestId, revision: current.revision }).caseData;
    const scale = selectedCaseData.rounding.summaryScale;
    const mode = selectedCaseData.rounding.summaryMode;
    const amount = quantize(canonicalDecimal(disposition.amount), scale, mode);
    if (compare(amount, '0') < 0) throw new Error('disposition.amount 不得为负数');
    const currentRecords = checkpoint.dispositions.filter((item) => item.requestId === current.requestId && item.revision === current.revision);
    let normalizedReceipt: ReturnType<typeof normalizeReceipt> | undefined;
    let paymentReceiptReference: string | undefined;
    if (disposition.kind === 'payment') {
      if (compare(amount, '0') <= 0 || compare(current.calculation.vat.currentPayable, '0') <= 0) throw new Error('付款记录必须为正数且当前存在应纳计算值');
      if (!disposition.receipt) throw new Error('付款记录必须附真实用户提供的 receipt.reference 和 sourceRefs；宿主不得代生成');
      normalizedReceipt = normalizeReceipt(disposition.receipt, 'disposition.receipt');
      const existing = current.filing.dispositionSummary.recordedPaymentAmount;
      if (compare(addForCheck(existing, amount), current.calculation.vat.currentPayable) > 0) throw new Error('用户付款记录合计不得超过 currentPayable；修正后仅可记录未结差额');
    } else if (disposition.kind === 'retained-credit') {
      if (currentRecords.some((item) => item.kind === 'retained-credit')) throw new Error('当前 revision 已有不可变留抵处置');
      if (compare(current.calculation.vat.currentPayable, '0') > 0) throw new Error('存在 currentPayable 时不能记录 retained-credit 处置');
      if (compare(amount, current.calculation.vat.currentCredit) !== 0) throw new Error('retained-credit 金额必须等于 currentCredit，明确全部期末结转');
      if (disposition.receipt) throw new Error('retained-credit 不使用付款 receipt；请保留来源引用');
    } else {
      if (compare(amount, '0') <= 0 || compare(current.filing.dispositionSummary.overpaymentAmount, '0') <= 0) {
        throw new Error('refund/other-disposition 必须为正数且当前存在实际超额付款');
      }
      if (!disposition.receipt) throw new Error('refund/other-disposition 必须附独立 disposition receipt.reference 和 sourceRefs');
      if (!disposition.paymentReceiptReference || typeof disposition.paymentReceiptReference !== 'string') {
        throw new Error('refund/other-disposition 必须显式提供 paymentReceiptReference');
      }
      normalizedReceipt = normalizeReceipt(disposition.receipt, 'disposition.receipt');
      paymentReceiptReference = normalizeIdentifier(disposition.paymentReceiptReference, 'disposition.paymentReceiptReference');
      const effective = selectEffectiveDispositions(
        checkpoint.filingHistory, checkpoint.dispositions, current.filing.current, current.lineageId,
      );
      if (!effective.valid) throw new Error('现有处置回执存在重复、冲突或无效关联；拒绝追加超额处置');
      const linkedPayment = effective.records.some((record) => record.kind === 'payment' && record.receipt
        && normalizeIdentifier(record.receipt.reference, 'payment.receipt.reference') === paymentReceiptReference);
      if (!linkedPayment) throw new Error('paymentReceiptReference 必须链接同期间、同 lineage 的有效付款回执');
      if (checkpoint.dispositions.some((record) => record.receipt
        && normalizeIdentifier(record.receipt.reference, 'disposition.receipt.reference') === normalizedReceipt!.reference)) {
        throw new Error('disposition receipt 必须独立且不得重复或与其他付款/处置回执冲突');
      }
      if (compare(amount, current.filing.dispositionSummary.unresolvedOverpaymentAmount) > 0) {
        throw new Error('refund/other-disposition 金额不得超过当前 unresolvedOverpaymentAmount');
      }
    }
    const recordIdentity = {
      id: `${current.requestId}:disposition:${disposition.kind}:${currentRecords.length + 1}`,
      requestId: current.requestId,
      revision: current.revision,
      lineageId: current.lineageId,
      periodId: current.period.id,
      amount,
      reason: normalizeIdentifier(review.reason, '处置理由'),
      reviewer: normalizeIdentifier(review.reviewer, '处置记录人'),
      recordedAt: timestamp(review.decidedAt, 'review.decidedAt'),
      sourceRefs: normalizeSourceRefs(disposition.sourceRefs, 'disposition.sourceRefs'),
      userSupplied: true as const,
    };
    let record: TaxDispositionRecord;
    if (disposition.kind === 'refund') {
      record = { ...recordIdentity, kind: 'refund', receipt: normalizedReceipt!, paymentReceiptReference: paymentReceiptReference! };
    } else if (disposition.kind === 'other-disposition') {
      record = { ...recordIdentity, kind: 'other-disposition', receipt: normalizedReceipt!, paymentReceiptReference: paymentReceiptReference! };
    } else if (disposition.kind === 'payment') {
      record = { ...recordIdentity, kind: 'payment', receipt: normalizedReceipt! };
    } else {
      record = { ...recordIdentity, kind: 'retained-credit' };
    }
    checkpoint.dispositions = [...checkpoint.dispositions, record]
      .sort((left, right) => left.revision - right.revision || compareText(left.id, right.id));
  }
}

function addForCheck(left: string, right: string): string {
  // Local import indirection avoided in hot calculation paths; Decimal strings remain authoritative.
  return sum([left, right]);
}

function appendCurrentFiling(
  checkpoint: TaxEngineCheckpoint,
  correction: TaxEngineInput['correction'],
  previous: TaxFilingRecord,
): void {
  const calculated = calculateTaxCase(checkpoint.caseData);
  const record = createFilingRecord(checkpoint.caseData, calculated.calculation, {
    requestId: checkpoint.requestId, revision: checkpoint.revision, parentRevision: previous.revision,
  }, correction, correction ? previous : undefined);
  if (checkpoint.filingHistory.some((item) => item.requestId === record.requestId || item.revision === record.revision)) {
    throw new Error('filing requestId/revision 已存在；更正必须追加不可变新 revision');
  }
  checkpoint.filingHistory = [...checkpoint.filingHistory, record];
}

function revise(previous: TaxEngineCheckpoint, input: TaxEngineInput, previousResult: TaxRunResult): TaxEngineCheckpoint {
  if (input.revision !== previous.revision + 1) throw new Error(`revise 必须使用下一 revision=${previous.revision + 1}；拒绝陈旧 revision=${input.revision}`);
  if (input.requestId === previous.requestId) throw new Error('revise 必须使用新的 requestId，历史请求不可覆盖');
  if (input.correction && input.continuation) throw new Error('correction 与 continuation 不能同时用于同一 revise');
  const correction = input.correction;
  const continuation = input.continuation;
  const cascadeCorrection = Boolean(correction && (correction.cascade === true
    || correction.targetRequestId !== undefined || correction.targetPeriodId !== undefined));
  const reason = normalizeIdentifier(input.revisionReason ?? correction?.reason ?? continuation?.reason ?? '', '修订理由');
  if (reason.length < 3) throw new Error('修订理由至少 3 个字符');
  const changedAt = timestamp(input.changedAt, 'revise.changedAt');
  if (!input.changes || typeof input.changes !== 'object' || Array.isArray(input.changes) || !Object.keys(input.changes).length) {
    throw new Error('revise.changes 必须至少包含一项明确修改');
  }
  const changes = input.changes;
  let reviewer: string | undefined;
  if (correction) {
    reviewer = normalizeIdentifier(correction.reviewer, '更正复核人');
    timestamp(correction.correctedAt, 'correction.correctedAt');
    normalizeSourceRefs(correction.sourceRefs, 'correction.sourceRefs');
    if (!cascadeCorrection && correction.baseFingerprint !== previousResult.filing.current.fingerprint) throw new Error('correction.baseFingerprint 必须等于上一当前 filing；拒绝陈旧更正');
    if (!cascadeCorrection && hasCurrentSuccessors(previous, previous.requestId)) {
      throw new Error('当前期间存在后继 continuation；历史更正必须显式 cascade，禁止留下未重算后继期');
    }
  }
  if (continuation) {
    reviewer = normalizeIdentifier(continuation.reviewer, '结转复核人');
    timestamp(continuation.continuedAt, 'continuation.continuedAt');
    normalizeSourceRefs(continuation.sourceRefs, 'continuation.sourceRefs');
    if (continuation.previousFilingFingerprint !== previousResult.filing.current.fingerprint) throw new Error('continuation.previousFilingFingerprint 已陈旧');
    if (!previousResult.review.readyForDelivery) throw new Error('下一期间结转要求上一 revision 当前 filing review ready');
    if (previousResult.filing.dispositionSummary.trustedNextPeriodOpening === null) throw new Error('下一期间结转前必须完成付款/留抵及全部超额付款退款或其他处置并保持守恒');
    if (!changes.period || !Object.prototype.hasOwnProperty.call(changes, 'lines')) throw new Error('continuation 必须显式提供下一 period 和完整 lines');
    if (changes.openingCredit) throw new Error('continuation 禁止覆盖 openingCredit；期初只能由上一权威期末结转');
  }
  const openingCredit = changes.openingCredit ? {
    ...previous.caseData.openingCredit,
    ...changes.openingCredit,
    sourceCell: changes.openingCredit.sourceCell ?? previous.caseData.openingCredit.sourceCell,
  } : previous.caseData.openingCredit;
  const enterprise = changes.enterprise ? {
    accountingProfit: changes.enterprise.accountingProfit ? {
      ...previous.caseData.enterprise.accountingProfit,
      ...changes.enterprise.accountingProfit,
      sourceCell: changes.enterprise.accountingProfit.sourceCell ?? previous.caseData.enterprise.accountingProfit.sourceCell,
    } : previous.caseData.enterprise.accountingProfit,
    revenueAmount: changes.enterprise.revenueAmount ? {
      ...previous.caseData.enterprise.revenueAmount,
      ...changes.enterprise.revenueAmount,
      sourceCell: changes.enterprise.revenueAmount.sourceCell ?? previous.caseData.enterprise.revenueAmount.sourceCell,
    } : previous.caseData.enterprise.revenueAmount,
  } : previous.caseData.enterprise;
  const trustedOpening = continuation ? {
    amount: previousResult.filing.dispositionSummary.trustedNextPeriodOpening!,
    sourceCell: cloneTaxJson(normalizeSourceRefs(continuation.sourceRefs, 'continuation.sourceRefs')[0]!),
  } : openingCredit;
  const caseData: TaxCaseData = normalizeCaseData({
    ...previous.caseData,
    ...changes,
    openingCredit: trustedOpening,
    enterprise,
    ...(changes.lines ? { sources: [] } : {}),
  });
  if (continuation) assertContinuationPeriods(previous.caseData.period, caseData.period);
  const next: TaxEngineCheckpoint = {
    schemaVersion: 2,
    engineVersion: 'tax-cn-1.4.0',
    requestId: input.requestId,
    lineageId: previous.lineageId,
    revision: input.revision,
    parentRequestId: previous.requestId,
    caseData,
    caseDataHistory: [...cloneTaxJson(previous.caseDataHistory ?? []), {
      requestId: input.requestId,
      revision: input.revision,
      periodId: caseData.period.id,
      caseData: cloneTaxJson(caseData),
    }],
    reviewDecisions: cloneTaxJson(previous.reviewDecisions),
    revisionHistory: [...previous.revisionHistory, {
      revision: input.revision,
      requestId: input.requestId,
      parentRequestId: previous.requestId,
      reason,
      ...(reviewer ? { reviewer } : {}),
      changedAt,
    }],
    filingHistory: cloneTaxJson(previous.filingHistory),
    filingReviews: cloneTaxJson(previous.filingReviews),
    dispositions: cloneTaxJson(previous.dispositions),
    continuations: cloneTaxJson(previous.continuations),
    periodCascades: cloneTaxJson(previous.periodCascades ?? []),
    deliveryPreparations: cloneTaxJson(previous.deliveryPreparations),
    publications: cloneTaxJson(previous.publications),
  };
  if (correction && cascadeCorrection) {
    const cascaded = applyTaxPeriodCascade(previous, {
      requestId: input.requestId,
      revision: input.revision,
      changedAt,
      changes,
      correction,
    });
    next.caseData = cascaded.caseData;
    next.caseDataHistory = cascaded.caseDataHistory;
    next.filingHistory = cascaded.filingHistory;
    next.continuations = cascaded.continuations;
    next.periodCascades = [...(previous.periodCascades ?? []), cascaded.record];
  } else {
    appendCurrentFiling(next, correction, previousResult.filing.current);
  }
  if (continuation) {
    next.continuations = [...next.continuations, {
      id: `${input.requestId}:continuation`,
      fromRequestId: previous.requestId,
      fromRevision: previous.revision,
      toRequestId: input.requestId,
      toRevision: input.revision,
      fromPeriodId: previous.caseData.period.id,
      toPeriodId: caseData.period.id,
      amount: trustedOpening.amount,
      reason,
      reviewer: reviewer!,
      continuedAt: continuation.continuedAt,
      previousFilingFingerprint: continuation.previousFilingFingerprint,
      sourceRefs: normalizeSourceRefs(continuation.sourceRefs, 'continuation.sourceRefs'),
    }];
  }
  return next;
}

/** Synchronous host-neutral entry called by globalThis.run in the built IIFE. */
export function runTaxEngine(rawInput: TaxEngineInput, rawCheckpoint?: TaxEngineCheckpoint): TaxEngineOutput {
  if (isRecord(rawInput) && rawInput.action === 'record-publication') {
    const checkpoint = requireCheckpoint(rawCheckpoint);
    materialize(checkpoint);
    const recorded = recordTaxPublication(checkpoint, rawInput);
    const current = materialize(recorded);
    return cloneTaxJson({ output: { result: current.result }, checkpoint: recorded, warnings: current.warnings });
  }
  const input = validateInput(rawInput);
  if (input.action === 'tax-cn-preflight') {
    if (input.operation !== 'run' || rawCheckpoint !== undefined) throw new Error('受理预检只接受全新的 run 输入');
    const { action: _action, ...runInput } = input;
    const full = runTaxEngine(runInput);
    return cloneTaxJson({
      ...full,
      output: {
        ...full.output,
        schemaVersion: 1,
        revision: full.output.result.revision,
        currentStep: 'preflight',
        issues: full.output.result.issues,
        result: { ...full.output.result, preflightOnly: true },
      },
      warnings: [...full.warnings, '受理预检只检查规则、来源、行级异常与守恒，不表示申报、付款、人工复核或交付许可。'],
    });
  }
  let checkpoint: TaxEngineCheckpoint;
  if (input.operation === 'run') {
    if (rawCheckpoint !== undefined) throw new Error('run 不接受已有检查点，请使用 revise/review/deliver');
    if (input.revision !== 1) throw new Error('run 必须从 revision=1 开始');
    const requestId = normalizeSafeId(input.requestId, 'requestId');
    checkpoint = {
      schemaVersion: 2,
      engineVersion: 'tax-cn-1.4.0',
      requestId,
      lineageId: requestId,
      revision: 1,
      caseData: caseDataFromInput(input),
      caseDataHistory: [],
      reviewDecisions: [],
      revisionHistory: [],
      filingHistory: [],
      filingReviews: [],
      dispositions: [],
      continuations: [],
      periodCascades: [],
      deliveryPreparations: [],
      publications: [],
    };
  } else if (input.operation === 'revise') {
    const previous = requireCheckpoint(rawCheckpoint);
    const previousMaterialized = materialize(previous);
    checkpoint = revise(previous, input, previousMaterialized.result);
  } else {
    checkpoint = requireCheckpoint(rawCheckpoint);
    materialize(checkpoint);
    assertCurrent(input, checkpoint);
    if (input.operation === 'review') {
      const selection = periodSelection(checkpoint, input.review);
      const current = materialize(checkpoint, 'working', selection);
      applyReview(checkpoint, input, current.result);
    }
  }

  const selection = input.operation === 'review'
    ? periodSelection(checkpoint, input.review)
    : input.operation === 'deliver' ? periodSelection(checkpoint, input.delivery) : undefined;
  let materialized = materialize(checkpoint, 'working', selection);
  let delivery: TaxEngineOutput['output']['delivery'];
  if (input.operation === 'deliver') {
    const mode = input.delivery?.mode;
    if (mode !== 'draft' && mode !== 'final') throw new Error('deliver 必须显式选择 delivery.mode=draft 或 final');
    if (mode === 'final' && !materialized.result.review.readyForDelivery) {
      throw new Error(`final 交付被阻止：pending=${materialized.result.review.pendingIssueIds.join(',') || '-'}；revisionRequired=${materialized.result.review.revisionRequiredIssueIds.join(',') || '-'}；rejected=${materialized.result.review.rejectedIssueIds.join(',') || '-'}；filingReviewReady=${materialized.result.review.filingReviewReady}`);
    }
    if (mode === 'final' && !materialized.result.review.productionEligible) throw new Error('final 交付被阻止：规则必须非 synthetic、非 testOnly、有来源、已复核且已验证，并无冲突');
    const generationId = input.delivery?.generationId;
    if (!generationId || !GENERATION_ID.test(generationId)) throw new Error('deliver 必须提供文件安全的 generationId');
    if (checkpoint.deliveryPreparations.some((plan) => plan.generationId === generationId)
      || checkpoint.deliveryPreparationHistory?.some((plan) => plan.generationId === generationId)
      || checkpoint.publications.some((publication) => publication.generationId === generationId)) {
      throw new Error(`generationId 已使用：${generationId}`);
    }
    materialized = materialize(checkpoint, mode, selection);
    delivery = prepareTaxDelivery(materialized.result, generationId, mode, input.delivery?.ruleBasis);
    if (materialized.result.periodCascade) checkpoint.deliveryPreparations = [compactCascadePlanForCheckpoint(delivery)];
    else checkpoint.deliveryPreparations = [...checkpoint.deliveryPreparations, cloneTaxJson(delivery)];
    materialized = materialize(checkpoint, mode, selection);
  }
  return cloneTaxJson({
    output: {
      result: input.operation === 'deliver' ? deliveryResultProjection(materialized.result) : materialized.result,
      ...(delivery ? { delivery } : {}),
    },
    checkpoint,
    warnings: materialized.warnings,
  });
}
