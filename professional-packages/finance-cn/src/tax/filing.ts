import { add, compare, quantize, subtract, sum } from './decimal';
import { taxFingerprint } from './fingerprint';
import { cloneTaxJson, compareText, normalizeIdentifier, normalizeSafeId, normalizeSourceRefs } from './normalize';
import type {
  SourceCell,
  TaxCalculation,
  TaxCaseData,
  TaxContinuationRecord,
  TaxCorrectionInput,
  TaxDispositionRecord,
  TaxDispositionSummary,
  TaxFilingLine,
  TaxFilingLineDelta,
  TaxFilingRecord,
  TaxFilingReviewRecord,
  TaxFilingState,
  TaxLineAmounts,
  UserSuppliedReceipt,
} from './types';

const ZERO_AMOUNTS: TaxLineAmounts = { netAmount: '0', taxAmount: '0', grossAmount: '0' };

function uniqueRefs(refs: readonly SourceCell[]): SourceCell[] {
  const byKey = new Map<string, SourceCell>();
  for (const ref of refs) byKey.set(`${ref.sourceId}|${ref.address}|${ref.field}`, cloneTaxJson(ref));
  return [...byKey.values()].sort((left, right) => compareText(`${left.sourceId}|${left.address}|${left.field}`, `${right.sourceId}|${right.address}|${right.field}`));
}

export function normalizeReceipt(receipt: UserSuppliedReceipt, label: string): UserSuppliedReceipt {
  if (!receipt || typeof receipt !== 'object') throw new Error(`${label} 必须是用户提供的 receipt 对象`);
  return {
    reference: normalizeIdentifier(receipt.reference, `${label}.reference（仅用户记录）`),
    sourceRefs: normalizeSourceRefs(receipt.sourceRefs, `${label}.sourceRefs`),
  };
}

function filingLines(calculation: TaxCalculation): TaxFilingLine[] {
  return calculation.lines.filter((line) => line.status === 'calculated' && line.summaryContribution).map((line) => ({
    lineId: line.id,
    direction: line.direction,
    inputTreatment: line.inputTreatment,
    amounts: cloneTaxJson(line.summaryContribution!),
    sourceRefs: uniqueRefs(line.sourceCells),
  })).sort((left, right) => compareText(left.lineId, right.lineId));
}

function lineDeltas(previous: TaxFilingLine[], current: TaxFilingLine[], caseData: TaxCaseData): TaxFilingLineDelta[] {
  const before = new Map(previous.map((line) => [line.lineId, line]));
  const after = new Map(current.map((line) => [line.lineId, line]));
  const ids = [...new Set([...before.keys(), ...after.keys()])].sort(compareText);
  return ids.map((lineId) => {
    const prior = before.get(lineId);
    const next = after.get(lineId);
    const previousAmounts = prior?.amounts ?? ZERO_AMOUNTS;
    const currentAmounts = next?.amounts ?? ZERO_AMOUNTS;
    return {
      lineId,
      previous: prior ? cloneTaxJson(prior.amounts) : null,
      current: next ? cloneTaxJson(next.amounts) : null,
      delta: {
        netAmount: quantize(subtract(currentAmounts.netAmount, previousAmounts.netAmount), caseData.rounding.summaryScale, caseData.rounding.summaryMode),
        taxAmount: quantize(subtract(currentAmounts.taxAmount, previousAmounts.taxAmount), caseData.rounding.summaryScale, caseData.rounding.summaryMode),
        grossAmount: quantize(subtract(currentAmounts.grossAmount, previousAmounts.grossAmount), caseData.rounding.summaryScale, caseData.rounding.summaryMode),
      },
      sourceRefs: uniqueRefs([...(prior?.sourceRefs ?? []), ...(next?.sourceRefs ?? [])]),
    };
  });
}

function fingerprintRecord(record: TaxFilingRecord): string {
  const { fingerprint: _fingerprint, ...content } = record;
  return taxFingerprint('filing', content);
}

export function createFilingRecord(
  caseData: TaxCaseData,
  calculation: TaxCalculation,
  metadata: { requestId: string; revision: number; parentRevision: number | null },
  correction?: TaxCorrectionInput,
  previous?: TaxFilingRecord,
): TaxFilingRecord {
  if (correction && !previous) throw new Error('更正申报底稿必须有上一 revision 的原始计算');
  const lines = filingLines(calculation);
  const sourceRefs = uniqueRefs([
    ...caseData.filingSchedule.sourceRefs,
    caseData.openingCredit.sourceCell,
    caseData.enterprise.accountingProfit.sourceCell,
    caseData.enterprise.revenueAmount.sourceCell,
    ...lines.flatMap((line) => line.sourceRefs),
    ...(correction?.sourceRefs ?? []),
  ]);
  const record: TaxFilingRecord = {
    id: `${metadata.requestId}:filing`,
    requestId: metadata.requestId,
    revision: metadata.revision,
    parentRevision: metadata.parentRevision,
    kind: correction ? 'corrected' : 'original',
    period: cloneTaxJson(caseData.period),
    reason: correction ? normalizeIdentifier(correction.reason, '更正理由') : '原始期间计算底稿；未申报',
    reviewer: correction ? normalizeIdentifier(correction.reviewer, '更正复核人') : null,
    sourceRefs,
    lines,
    vat: cloneTaxJson(calculation.vat),
    enterprise: cloneTaxJson(calculation.enterprise),
    deltaByTaxLine: correction && previous ? lineDeltas(previous.lines, lines, caseData) : [],
    calculationFingerprint: taxFingerprint('calculation', calculation),
    fingerprint: '',
    ...(correction && previous ? {
      correctionOf: { requestId: previous.requestId, revision: previous.revision, fingerprint: previous.fingerprint },
      correctedAt: correction.correctedAt,
    } : {}),
    externalSubmission: false,
    filingDeclared: false,
  };
  record.fingerprint = fingerprintRecord(record);
  return record;
}

/** Recompute current amounts from caseData calculation; historical snapshots are never mutated. */
export function refreshCurrentFiling(
  caseData: TaxCaseData,
  calculation: TaxCalculation,
  history: readonly TaxFilingRecord[],
  requestId: string,
  revision: number,
): TaxFilingRecord {
  const matches = history.filter((record) => record.requestId === requestId && record.revision === revision);
  if (matches.length !== 1) throw new Error(`当前 revision=${revision} 必须恰有一个不可变 filing 记录`);
  const stored = matches[0]!;
  const fresh: TaxFilingRecord = {
    ...cloneTaxJson(stored),
    period: cloneTaxJson(caseData.period),
    lines: filingLines(calculation),
    vat: cloneTaxJson(calculation.vat),
    enterprise: cloneTaxJson(calculation.enterprise),
    calculationFingerprint: taxFingerprint('calculation', calculation),
    fingerprint: '',
  };
  fresh.fingerprint = fingerprintRecord(fresh);
  if (stored.fingerprint !== fresh.fingerprint || stored.calculationFingerprint !== fresh.calculationFingerprint) {
    throw new Error('当前 filing 与权威原始数据重算指纹不一致；拒绝使用可变 checkpoint summary');
  }
  return fresh;
}

export function summarizeDispositions(
  caseData: TaxCaseData,
  calculation: TaxCalculation,
  records: readonly TaxDispositionRecord[],
): TaxDispositionSummary {
  const scale = caseData.rounding.summaryScale;
  const mode = caseData.rounding.summaryMode;
  const payments = sum(records.filter((record) => record.kind === 'payment').map((record) => record.amount));
  const retained = sum(records.filter((record) => record.kind === 'retained-credit').map((record) => record.amount));
  const refunds = sum(records.filter((record) => record.kind === 'refund').map((record) => record.amount));
  const otherDispositions = sum(records.filter((record) => record.kind === 'other-disposition').map((record) => record.amount));
  const currentPayable = quantize(calculation.vat.currentPayable, scale, mode);
  const currentCredit = quantize(calculation.vat.currentCredit, scale, mode);
  const recordedPaymentAmount = quantize(payments, scale, mode);
  const recordedRetainedCredit = quantize(retained, scale, mode);
  const recordedRefundAmount = quantize(refunds, scale, mode);
  const recordedOtherDispositionAmount = quantize(otherDispositions, scale, mode);
  // Keep the legacy signed field unchanged: a negative value is the pre-disposition payment excess.
  const remainingPayable = quantize(subtract(currentPayable, recordedPaymentAmount), scale, mode);
  const overpaymentAmount = compare(remainingPayable, '0') < 0
    ? quantize(subtract('0', remainingPayable), scale, mode)
    : quantize('0', scale, mode);
  const recordedExcessDisposition = quantize(add(recordedRefundAmount, recordedOtherDispositionAmount), scale, mode);
  const unresolvedBeforeFloor = quantize(subtract(overpaymentAmount, recordedExcessDisposition), scale, mode);
  const unresolvedOverpaymentAmount = compare(unresolvedBeforeFloor, '0') < 0
    ? quantize('0', scale, mode)
    : unresolvedBeforeFloor;
  // Refund/other-disposition evidence never changes VAT credit or carryforward.
  const endingCredit = quantize(currentCredit, scale, mode);
  const nextPeriodCarryforward = endingCredit;
  const paymentArithmeticConserved = compare(currentPayable, quantize(add(recordedPaymentAmount, remainingPayable), scale, mode)) === 0;
  const overpaymentConserved = compare(recordedExcessDisposition, overpaymentAmount) === 0
    && compare(unresolvedOverpaymentAmount, '0') === 0;
  const creditConserved = compare(recordedRetainedCredit, '0') === 0 || compare(recordedRetainedCredit, currentCredit) === 0;
  const paymentComplete = compare(remainingPayable, '0') <= 0 && overpaymentConserved;
  const creditComplete = compare(currentCredit, '0') === 0 || compare(recordedRetainedCredit, currentCredit) === 0;
  const conserved = paymentArithmeticConserved && overpaymentConserved && creditConserved
    && compare(endingCredit, calculation.vat.endingCredit) === 0
    && compare(nextPeriodCarryforward, calculation.vat.nextPeriodCarryforward) === 0;
  return {
    currentPayable,
    recordedPaymentAmount,
    remainingPayable,
    overpaymentAmount,
    recordedRefundAmount,
    recordedOtherDispositionAmount,
    unresolvedOverpaymentAmount,
    currentCredit,
    recordedRetainedCredit,
    endingCredit,
    nextPeriodCarryforward,
    trustedNextPeriodOpening: conserved && paymentComplete && creditComplete ? nextPeriodCarryforward : null,
    conserved,
  };
}

export interface EffectiveDispositions {
  records: TaxDispositionRecord[];
  valid: boolean;
}

function filingKey(requestId: string, revision: number): string {
  return `${requestId}|${revision}`;
}

/** Resolve only the current filing ancestry; unrelated request IDs in a checkpoint are not lineage evidence. */
function currentFilingLineage(
  history: readonly TaxFilingRecord[],
  current: TaxFilingRecord,
): ReadonlyMap<string, TaxFilingRecord> {
  const byKey = new Map<string, TaxFilingRecord>();
  for (const record of history) {
    const key = filingKey(record.requestId, record.revision);
    if (byKey.has(key)) throw new Error(`filingHistory 存在重复 requestId/revision：${key}`);
    byKey.set(key, record);
  }
  const lineage = new Map<string, TaxFilingRecord>();
  let cursor = current;
  while (true) {
    const key = filingKey(cursor.requestId, cursor.revision);
    if (lineage.has(key)) throw new Error('filingHistory lineage 存在循环');
    lineage.set(key, cursor);
    if (cursor.parentRevision === null) break;
    if (!Number.isSafeInteger(cursor.parentRevision) || cursor.parentRevision >= cursor.revision) {
      throw new Error('filingHistory parentRevision 必须早于当前 revision');
    }
    let parent: TaxFilingRecord | undefined;
    if (cursor.correctionOf) {
      parent = byKey.get(filingKey(cursor.correctionOf.requestId, cursor.correctionOf.revision));
      if (!parent || parent.revision !== cursor.parentRevision) throw new Error('更正 filing 的 correctionOf 与 lineage 不匹配');
    } else {
      const parents = history.filter((record) => record.revision === cursor.parentRevision);
      if (parents.length !== 1) throw new Error('旧 filingHistory 无法唯一推导父 revision；拒绝继承处置证据');
      parent = parents[0]!;
    }
    cursor = parent;
  }
  return lineage;
}

/**
 * Select effective evidence for the current period without mutating or dropping immutable history.
 * Payments are incremental evidence and are deduplicated by user receipt identity. Retained credit is
 * a complete period disposition, so only its latest revision applies rather than summing snapshots.
 */
function effectiveDispositions(
  history: readonly TaxFilingRecord[],
  dispositions: readonly TaxDispositionRecord[],
  current: TaxFilingRecord,
  lineageId?: string,
): EffectiveDispositions {
  const lineage = currentFilingLineage(history, current);
  const candidates: TaxDispositionRecord[] = [];
  let valid = true;
  for (const record of dispositions) {
    const filing = lineage.get(filingKey(record.requestId, record.revision));
    if (!filing || (lineageId !== undefined && record.lineageId !== undefined && record.lineageId !== lineageId)) continue;
    if (record.periodId !== undefined && record.periodId !== filing.period.id) {
      valid = false;
      continue;
    }
    // Legacy records have no periodId: their immutable filing record is the only safe fallback.
    if (filing.period.id !== current.period.id) continue;
    if (record.userSupplied !== true || !Array.isArray(record.sourceRefs) || !record.sourceRefs.length) {
      valid = false;
      continue;
    }
    if (record.kind === 'payment') {
      if (!record.receipt || !record.receipt.reference.trim() || !Array.isArray(record.receipt.sourceRefs) || !record.receipt.sourceRefs.length
        || compare(record.amount, '0') <= 0) {
        valid = false;
        continue;
      }
    } else if (record.kind === 'retained-credit') {
      if (record.receipt || compare(record.amount, '0') < 0 || compare(current.vat.currentPayable, '0') > 0) {
        valid = false;
        continue;
      }
    } else if (record.kind === 'refund' || record.kind === 'other-disposition') {
      if (!record.receipt || !record.receipt.reference.trim() || !Array.isArray(record.receipt.sourceRefs) || !record.receipt.sourceRefs.length
        || typeof record.paymentReceiptReference !== 'string' || !record.paymentReceiptReference.trim()
        || compare(record.amount, '0') <= 0) {
        valid = false;
        continue;
      }
    } else {
      valid = false;
      continue;
    }
    candidates.push(record);
  }
  candidates.sort((left, right) => left.revision - right.revision
    || left.recordedAt - right.recordedAt
    || compareText(filingKey(left.requestId, left.revision), filingKey(right.requestId, right.revision))
    || compareText(left.id, right.id));

  const payments = new Map<string, TaxDispositionRecord>();
  for (const record of candidates.filter((item) => item.kind === 'payment')) {
    const identity = normalizeIdentifier(record.receipt!.reference, 'disposition.receipt.reference');
    const existing = payments.get(identity);
    if (!existing) payments.set(identity, record);
    else if (compare(existing.amount, record.amount) !== 0) valid = false;
  }

  const excessDispositions = new Map<string, TaxDispositionRecord>();
  for (const record of candidates) {
    if (record.kind !== 'refund' && record.kind !== 'other-disposition') continue;
    const identity = normalizeIdentifier(record.receipt.reference, 'disposition.receipt.reference');
    const linkedPaymentReference = normalizeIdentifier(record.paymentReceiptReference, 'disposition.paymentReceiptReference');
    // A disposition receipt is independent evidence, not another name for any payment receipt.
    if (payments.has(identity) || excessDispositions.has(identity)) valid = false;
    else excessDispositions.set(identity, record);
    if (!payments.has(linkedPaymentReference)) valid = false;

    // New evidence may not be replayed in another revision or period of this lineage.
    // Legacy payment de-duplication above remains unchanged for checkpoint compatibility.
    const reuse = dispositions.some((candidate) => candidate !== record
      && (lineageId === undefined || candidate.lineageId === undefined || candidate.lineageId === lineageId)
      && candidate.receipt?.reference !== undefined
      && normalizeIdentifier(candidate.receipt.reference, 'disposition.receipt.reference') === identity);
    if (reuse) valid = false;
  }

  const retained = candidates.filter((item) => item.kind === 'retained-credit');
  const latestRetainedRevision = retained.at(-1)?.revision;
  const latestRetained = retained.filter((item) => item.revision === latestRetainedRevision);
  if (latestRetained.length > 1) valid = false;
  return {
    records: [...payments.values(), ...excessDispositions.values(), ...(latestRetained.length ? [latestRetained.at(-1)!] : [])],
    valid,
  };
}

export function selectEffectiveDispositions(
  history: readonly TaxFilingRecord[],
  dispositions: readonly TaxDispositionRecord[],
  current: TaxFilingRecord,
  lineageId?: string,
): EffectiveDispositions {
  return effectiveDispositions(history, dispositions, current, lineageId);
}

export function buildFilingState(
  caseData: TaxCaseData,
  calculation: TaxCalculation,
  history: readonly TaxFilingRecord[],
  reviews: readonly TaxFilingReviewRecord[],
  dispositions: readonly TaxDispositionRecord[],
  continuations: readonly TaxContinuationRecord[],
  requestId: string,
  revision: number,
  issuesBlock: boolean,
  lineageId?: string,
): TaxFilingState {
  const current = refreshCurrentFiling(caseData, calculation, history, requestId, revision);
  const currentReviews = reviews.filter((review) => review.requestId === requestId && review.revision === revision);
  if (currentReviews.length > 1) throw new Error('当前 filing revision 存在重复复核记录');
  const review = currentReviews[0];
  const effective = effectiveDispositions(history, dispositions, current, lineageId);
  const dispositionSummary = summarizeDispositions(caseData, calculation, effective.records);
  if (!effective.valid) {
    dispositionSummary.conserved = false;
    dispositionSummary.trustedNextPeriodOpening = null;
  }
  const fingerprintMatches = review?.filingFingerprint === current.fingerprint;
  const status = issuesBlock || !calculation.conserved || !dispositionSummary.conserved ? 'blocked'
    : review?.decision === 'changes-required' ? 'changes-required'
      : review?.decision === 'ready' && fingerprintMatches ? 'ready' : 'pending';
  return {
    schedule: {
      ...cloneTaxJson(caseData.filingSchedule),
      status,
      currentRevision: revision,
      filingFingerprint: current.fingerprint,
      reviewer: review && fingerprintMatches ? review.reviewer : null,
      reviewedOn: review && fingerprintMatches ? review.reviewedOn : null,
    },
    current,
    history: cloneTaxJson([...history]),
    reviews: cloneTaxJson([...reviews]),
    dispositions: cloneTaxJson([...dispositions]),
    dispositionSummary,
    continuations: cloneTaxJson([...continuations]),
  };
}

export function normalizeContinuationRecord(input: TaxContinuationRecord): TaxContinuationRecord {
  return {
    ...input,
    id: normalizeSafeId(input.id, 'continuation ID'),
    reason: normalizeIdentifier(input.reason, '结转理由'),
    reviewer: normalizeIdentifier(input.reviewer, '结转复核人'),
    sourceRefs: normalizeSourceRefs(input.sourceRefs, 'continuation.sourceRefs'),
  };
}
