import {
  cloneFinanceJson,
  compareFinanceText,
  createFinanceCheckpoint,
  assertFinanceSourceRevisionReplay,
  financeExceptionId,
  financeSourceAudits,
  materializeFinanceCheckpoint,
  reviseFinanceCheckpoint,
  validFinanceReason,
} from './checkpoint';
import { buildFinanceReport, prepareFinanceDelivery } from './delivery';
import { recordFinancePublication } from './publication';
import { applyFinancePendingActions } from './pending';
import { preflightFinance } from './preflight';
import { identifyFinanceWorkbooks } from './sourceDiscovery';
import { calculateFinanceWorkbench, type FinanceWorkbenchRequest } from './workbench';
import { prepareFinanceWorkbenchDelivery } from './workbenchDelivery';
import { assertFinanceRuleResourceBinding } from './rule-resource';
import { financeResultFingerprint } from './stable';
import { auditJournalEntries } from './journalAudit/audit';
import { runConsolidationElimination, type ConsolidationInput } from './consolidation';
import { buildTaxFilingMap, getTaxPolicyInfo, type TaxFilingMapInput, type TaxPolicyOverlayInput } from './tax/taxFilingMap';
import { runVarianceBridgeAndCashForecast, type VarianceBridgeInput } from './varianceBridge';
import { calculateDeferredTaxAndEtr, runBenfordDigitAudit, type DeferredTaxAndEtrInput } from './taxAndAuditPro';
import { runCashflowTrialAndMus, type CashflowAndMusInput } from './cashflowAndMusAudit';
import { runCfoAdvisoryAnalysis, type CfoAdvisoryInput } from './cfoAdvisory';
import { calculateCitAnnualAdjustment, type CitAdjustmentInput } from './tax/citAdjustment';
import { calculateGeneralVatAndSurtaxes, type VatCalculationInput } from './tax/vatCalculation';
import { optimizeAnnualIitAndBonus, type IitOptimizationInput } from './tax/iitOptimization';
import { evaluateGoldenTaxRiskRadar, type GoldenTaxRiskInput } from './tax/goldenTaxRisk';
import { runTaxEngine } from './tax/engine';
import type { TaxEngineCheckpoint, TaxEngineInput } from './tax/types';
import { JOURNAL_AUDIT_BOUNDARY } from './journalAudit/rules';
import { validJournalPeriod, validateJournalAuditRequest } from './journalAudit/normalize';
import { prepareJournalAuditDelivery, recordJournalAuditPublication } from './journalAudit/delivery';
import type { FinanceJournalAuditCheckpoint } from './journalAudit/types';
import { currentFinanceReviewIssues, summarizeFinanceReview } from './review';
import type {
  FinanceEngineCheckpoint,
  FinanceEngineInput,
  FinanceEngineOutput,
  FinanceRunResult,
} from './engine-types';

const OPERATIONS = new Set(['run', 'revise', 'review', 'deliver']);
const AUDIT_DELIVERY_ACTIONS = new Set(['prepare-audit-delivery', 'record-audit-publication']);
const TAX_ACTION_MAP: Record<string, string | undefined> = {
  'tax-preflight': 'preflight',
  'tax-run': undefined,
  'tax-revise': undefined,
  'tax-review': undefined,
  'tax-deliver': undefined,
  'tax-record-publication': 'record-publication',
};
const GENERATION_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function validateInput(input: unknown): FinanceEngineInput {
  if (!isRecord(input)) throw new Error('财务引擎输入必须是对象');
  const candidate = input as Partial<FinanceEngineInput>;
  if (typeof candidate.operation !== 'string' || !OPERATIONS.has(candidate.operation)) {
    throw new Error('operation 必须为 run、revise、review 或 deliver');
  }
  if (typeof candidate.requestId !== 'string' || !candidate.requestId.trim() || candidate.requestId.length > 200) {
    throw new Error('财务引擎缺少有效 requestId');
  }
  if (!Number.isSafeInteger(candidate.revision) || (candidate.revision as number) < 1) {
    throw new Error('财务引擎必须显式提供正整数 revision');
  }
  if (candidate.title !== undefined && (typeof candidate.title !== 'string' || candidate.title.length > 200)) {
    throw new Error('title 必须是不超过 200 字的字符串');
  }
  if (candidate.sourceRevisions !== undefined && !Array.isArray(candidate.sourceRevisions)) {
    throw new Error('sourceRevisions 必须是数组');
  }
  const hasSourceRevisions = Array.isArray(candidate.sourceRevisions) && candidate.sourceRevisions.length > 0;
  if (candidate.operation !== 'revise' && hasSourceRevisions) {
    throw new Error('sourceRevisions 只能用于 revise 的独立来源修订');
  }
  if (candidate.action === 'revise-checkpoint' && hasSourceRevisions) {
    throw new Error('finance-revise 不接受 sourceRevisions；请使用 finance-revise-sources execution');
  }
  if (candidate.action === 'revise-sources' && !hasSourceRevisions) {
    throw new Error('finance-revise-sources 必须提供 sourceRevisions');
  }
  return candidate as FinanceEngineInput;
}

function requireCheckpoint(checkpoint: FinanceEngineCheckpoint | undefined): FinanceEngineCheckpoint {
  if (!checkpoint) throw new Error('该操作需要财务检查点');
  return checkpoint;
}

function resultFromCheckpoint(checkpoint: FinanceEngineCheckpoint): FinanceRunResult {
  if (!checkpoint.reconciliation) throw new Error('对账结果检查点不完整');
  checkpoint.reconciliation = applyFinancePendingActions(checkpoint, checkpoint.reconciliation);
  const sources = financeSourceAudits(checkpoint);
  const warnings = [...new Set(checkpoint.sources.flatMap((source) => source.normalized?.warnings ?? []))].sort(compareFinanceText);
  checkpoint.report = buildFinanceReport(checkpoint, sources);
  const issues = currentFinanceReviewIssues(checkpoint.reconciliation.exceptions, checkpoint.reviewDecisions, checkpoint.revision);
  const reviewSummary = { ...summarizeFinanceReview(issues), revision: checkpoint.revision };
  const result: FinanceRunResult = {
    requestId: checkpoint.requestId,
    title: checkpoint.title,
    lineageId: checkpoint.lineageId,
    revision: checkpoint.revision,
    resultFingerprint: '',
    ...(checkpoint.parentRequestId ? { parentRequestId: checkpoint.parentRequestId } : {}),
    sources,
    reconciliation: cloneFinanceJson(checkpoint.reconciliation),
    ...(checkpoint.accountingClose ? { accountingClose: cloneFinanceJson(checkpoint.accountingClose) } : {}),
    ...(checkpoint.financialManagement ? { financialManagement: cloneFinanceJson(checkpoint.financialManagement) } : {}),
    closeAdjustments: cloneFinanceJson(checkpoint.closeAdjustments),
    warnings,
    amountOverrides: cloneFinanceJson(checkpoint.amountOverrides),
    mappingOverrides: cloneFinanceJson(checkpoint.mappingOverrides),
    manualAllocations: cloneFinanceJson(checkpoint.manualAllocations),
    sourceRevisions: cloneFinanceJson(checkpoint.sourceRevisions),
    pendingActions: cloneFinanceJson(checkpoint.pendingActions),
    reviewDecisions: cloneFinanceJson(checkpoint.reviewDecisions),
    issues,
    reviewSummary,
    report: cloneFinanceJson(checkpoint.report),
    deliveryPreparations: cloneFinanceJson(checkpoint.deliveryPreparations),
    publications: cloneFinanceJson(checkpoint.publications),
  };
  result.resultFingerprint = financeResultFingerprint(result);
  return result;
}

function applyCurrentReviewDecisions(checkpoint: FinanceEngineCheckpoint, input: FinanceEngineInput): void {
  const decisions = input.decisions;
  if (!Array.isArray(decisions) || !decisions.length) throw new Error('复核必须提供至少一项当前决定');
  const currentReconciliation = checkpoint.reconciliation ? applyFinancePendingActions(checkpoint, checkpoint.reconciliation) : undefined;
  const issues = currentFinanceReviewIssues(currentReconciliation?.exceptions ?? [], [], checkpoint.revision);
  const byId = new Map(issues.map((issue) => [issue.id, issue]));
  const inputIds = new Set<string>();
  const existing = new Set(checkpoint.reviewDecisions.filter((item) => item.revision === checkpoint.revision).map((item) => item.exceptionId));
  for (const decision of decisions) {
    if (!isRecord(decision) || typeof decision.issueId !== 'string' || typeof decision.fingerprint !== 'string'
      || !Number.isSafeInteger(decision.issueRevision) || !Number.isSafeInteger(decision.decidedAt) || decision.decidedAt < 0) {
      throw new Error('复核决定缺少当前 issueId、fingerprint 或显式时间');
    }
    const issue = byId.get(decision.issueId);
    if (!issue || issue.revision !== decision.issueRevision || issue.fingerprint !== decision.fingerprint) {
      throw new Error(`复核决定与当前 revision 或 fingerprint 不匹配：${decision.issueId}`);
    }
    if (issue.resolution !== 'review') throw new Error(`该问题必须修订，不能通过已阅消除：${decision.issueId}`);
    if (!['reviewed', 'rejected'].includes(decision.decision)
      || !validFinanceReason(decision.reviewer) || !validFinanceReason(decision.reason)) {
      throw new Error('复核决定、复核人或理由无效');
    }
    if (inputIds.has(issue.id) || existing.has(issue.id)) throw new Error(`复核异常已有当前不可变决定：${issue.id}`);
    inputIds.add(issue.id);
  }
  const stored = decisions.map((decision) => ({
    exceptionId: decision.issueId,
    fingerprint: decision.fingerprint,
    decision: decision.decision,
    reviewer: decision.reviewer.trim(),
    reason: decision.reason.trim(),
    decidedAt: decision.decidedAt,
    revision: checkpoint.revision,
  }));
  checkpoint.reviewDecisions = [...checkpoint.reviewDecisions, ...stored]
    .sort((left, right) => compareFinanceText(`${left.revision}|${left.exceptionId}|${left.decidedAt}`, `${right.revision}|${right.exceptionId}|${right.decidedAt}`));
}

function applyReview(checkpoint: FinanceEngineCheckpoint, input: FinanceEngineInput): void {
  if (input.revision !== checkpoint.revision) throw new Error(`review 必须使用当前 revision=${checkpoint.revision}`);
  if (input.review && input.decisions) throw new Error('复核不能同时混用旧 review 与当前 decisions');
  if (input.decisions !== undefined) {
    applyCurrentReviewDecisions(checkpoint, input);
    return;
  }
  const review = input.review;
  if (!review || !Array.isArray(review.exceptionIds) || !review.exceptionIds.length
    || review.exceptionIds.some((id) => typeof id !== 'string' || !id)
    || new Set(review.exceptionIds).size !== review.exceptionIds.length) {
    throw new Error('复核必须提供非空且不重复的 exceptionIds');
  }
  if (!['reviewed', 'rejected'].includes(review.decision) || !validFinanceReason(review.reason)) {
    throw new Error('复核决定或理由无效');
  }
  if (!Number.isSafeInteger(review.decidedAt) || review.decidedAt < 0) {
    throw new Error('复核必须显式提供非负整数 decidedAt');
  }
  const currentReconciliation = checkpoint.reconciliation ? applyFinancePendingActions(checkpoint, checkpoint.reconciliation) : undefined;
  const exceptionIds = new Set(currentReconciliation?.exceptions.map(financeExceptionId) ?? []);
  const alreadyDecided = new Set(checkpoint.reviewDecisions
    .filter((decision) => decision.revision === checkpoint.revision)
    .map((decision) => decision.exceptionId));
  for (const exceptionId of review.exceptionIds) {
    if (!exceptionIds.has(exceptionId)) throw new Error(`复核异常在当前 revision 中不存在：${exceptionId}`);
    if (alreadyDecided.has(exceptionId)) throw new Error(`复核异常已有不可变决定：${exceptionId}`);
  }
  const decisions = review.exceptionIds.map((exceptionId) => ({
    exceptionId,
    decision: review.decision,
    reason: review.reason.trim(),
    decidedAt: review.decidedAt,
    revision: checkpoint.revision,
  }));
  checkpoint.reviewDecisions = [...checkpoint.reviewDecisions, ...decisions]
    .sort((left, right) => compareFinanceText(`${left.revision}|${left.exceptionId}|${left.decidedAt}`, `${right.revision}|${right.exceptionId}|${right.decidedAt}`));
}

/**
 * Synchronous host-neutral QuickJS contract. The adapter at package root assigns
 * this function to globalThis.run(input, checkpoint).
 */
export function runFinanceEngine(rawInput: FinanceEngineInput, rawCheckpoint?: FinanceEngineCheckpoint): FinanceEngineOutput {
  const rawAction = isRecord(rawInput) ? String(rawInput.action ?? '') : '';
  const isTaxCheckpoint = isRecord(rawCheckpoint) && (rawCheckpoint.taxEngine === true || (rawCheckpoint.caseData !== undefined && rawCheckpoint.periodCascades !== undefined));
  if (rawAction in TAX_ACTION_MAP) {
    if (rawCheckpoint !== undefined && !isTaxCheckpoint) {
      throw new Error('税务计算只接受税务检查点，不能混用财务月结检查点');
    }
    const taxInput = {
      ...(isRecord(rawInput) ? rawInput : {}),
      action: TAX_ACTION_MAP[rawAction],
    } as unknown as TaxEngineInput;
    const taxOutput = runTaxEngine(taxInput, rawCheckpoint as unknown as TaxEngineCheckpoint | undefined);
    if (taxOutput.checkpoint && isRecord(taxOutput.checkpoint)) {
      (taxOutput.checkpoint as unknown as Record<string, unknown>).taxEngine = true;
    }
    return taxOutput as unknown as FinanceEngineOutput;
  }
  if (isTaxCheckpoint) {
    throw new Error('税务检查点只能用于税务相关操作，不能混入财务对账或结账流程');
  }
  // An audit checkpoint is an independent lineage: it never becomes a month-end review/revise/deliver parent.
  if (isRecord(rawCheckpoint) && rawCheckpoint.kind === 'finance-journal-audit'
    && !(isRecord(rawInput) && AUDIT_DELIVERY_ACTIONS.has(String(rawInput.action)))) {
    throw new Error('分录差错检查是独立任务，不能作为对账复核、修订或结账交付的父任务');
  }
  if (isRecord(rawInput) && rawInput.action === 'tax-cit-adjustment') {
    const out = calculateCitAnnualAdjustment((rawInput.cit ?? rawInput.input ?? rawInput) as CitAdjustmentInput);
    return cloneFinanceJson({ output: out, warnings: [] } as unknown as FinanceEngineOutput);
  }
  if (isRecord(rawInput) && rawInput.action === 'tax-vat-calc') {
    const out = calculateGeneralVatAndSurtaxes((rawInput.vat ?? rawInput.input ?? rawInput) as VatCalculationInput);
    return cloneFinanceJson({ output: out, warnings: [] } as unknown as FinanceEngineOutput);
  }
  if (isRecord(rawInput) && rawInput.action === 'tax-iit-optimize') {
    const out = optimizeAnnualIitAndBonus((rawInput.iit ?? rawInput.input ?? rawInput) as IitOptimizationInput);
    return cloneFinanceJson({ output: out, warnings: out.bonusCliffWarning ? [out.bonusCliffWarning] : [] } as unknown as FinanceEngineOutput);
  }
  if (isRecord(rawInput) && rawInput.action === 'tax-golden-radar') {
    const out = evaluateGoldenTaxRiskRadar((rawInput.radar ?? rawInput.input ?? rawInput) as GoldenTaxRiskInput);
    return cloneFinanceJson({ output: out, warnings: out.alerts.map((a) => a.code) } as unknown as FinanceEngineOutput);
  }
  if (isRecord(rawInput) && rawInput.action === 'cfo-advisory') {
    const out = runCfoAdvisoryAnalysis((rawInput.advisory ?? rawInput.input ?? rawInput) as CfoAdvisoryInput);
    return cloneFinanceJson({ output: out, warnings: [] } as unknown as FinanceEngineOutput);
  }
  if (isRecord(rawInput) && rawInput.action === 'finance-consolidation') {
    const out = runConsolidationElimination((rawInput.consolidation ?? rawInput.input ?? rawInput) as ConsolidationInput);
    return cloneFinanceJson({ output: out, warnings: out.warnings } as unknown as FinanceEngineOutput);
  }
  if (isRecord(rawInput) && rawInput.action === 'finance-tax-filing-map') {
    const ovEnv = isRecord(rawInput.__rulepackOverlay) ? rawInput.__rulepackOverlay : undefined;
    const ov = ovEnv && isRecord(ovEnv.payload) ? (ovEnv.payload as TaxPolicyOverlayInput) : undefined;
    const mergedOv = ovEnv ? { ...(ov ?? {}), policyVersion: typeof ovEnv.policyVersion === 'string' ? ovEnv.policyVersion : ov?.policyVersion, effectiveFrom: typeof ovEnv.effectiveFrom === 'string' ? ovEnv.effectiveFrom : undefined, effectiveTo: typeof ovEnv.effectiveTo === 'string' ? ovEnv.effectiveTo : undefined } : undefined;
    const out = buildTaxFilingMap((rawInput.filing ?? rawInput.input ?? rawInput) as TaxFilingMapInput, mergedOv);
    return cloneFinanceJson({ output: out, warnings: [] } as unknown as FinanceEngineOutput);
  }
  if (isRecord(rawInput) && rawInput.action === 'tax-policy-info') {
    const ovEnv = isRecord(rawInput.__rulepackOverlay) ? rawInput.__rulepackOverlay : undefined;
    const ov = ovEnv && isRecord(ovEnv.payload) ? (ovEnv.payload as TaxPolicyOverlayInput) : undefined;
    const mergedOv = ovEnv ? { ...(ov ?? {}), policyVersion: typeof ovEnv.policyVersion === 'string' ? ovEnv.policyVersion : ov?.policyVersion, effectiveFrom: typeof ovEnv.effectiveFrom === 'string' ? ovEnv.effectiveFrom : undefined, effectiveTo: typeof ovEnv.effectiveTo === 'string' ? ovEnv.effectiveTo : undefined } : undefined;
    return cloneFinanceJson({ output: getTaxPolicyInfo(mergedOv), warnings: [] } as unknown as FinanceEngineOutput);
  }
  if (isRecord(rawInput) && rawInput.action === 'finance-cashflow-mus') {
    const out = runCashflowTrialAndMus((rawInput.cashflow ?? rawInput.input ?? rawInput) as CashflowAndMusInput);
    return cloneFinanceJson({
      output: out,
      warnings: [
        ...(out.rollingCashflow?.runwayAlert ? ['CASHFLOW_BELOW_BUFFER'] : []),
        ...(out.trialBalanceCheck && !out.trialBalanceCheck.balanced ? ['TRIAL_BALANCE_UNBALANCED'] : []),
        ...(out.musAudit?.materialityRisk === 'exceeds-tolerable' ? ['MUS_EXCEEDS_TOLERABLE'] : []),
      ],
    } as unknown as FinanceEngineOutput);
  }
  if (isRecord(rawInput) && rawInput.action === 'finance-variance-bridge') {
    const out = runVarianceBridgeAndCashForecast((rawInput.variance ?? rawInput.input ?? rawInput) as VarianceBridgeInput);
    return cloneFinanceJson({
      output: out,
      warnings: out.cashForecast?.negativeCashAlert ? ['NEGATIVE_CASH_TROUGH_ALERT'] : [],
    } as unknown as FinanceEngineOutput);
  }
  if (isRecord(rawInput) && rawInput.action === 'finance-deferred-tax-etr') {
    const out = calculateDeferredTaxAndEtr((rawInput.etr ?? rawInput.input ?? rawInput) as DeferredTaxAndEtrInput);
    return cloneFinanceJson({
      output: out,
      warnings: out.nolExpiryAlerts.filter((n) => n.expiringSoon).map((n) => `NOL_EXPIRING_${n.originYear}`),
    } as unknown as FinanceEngineOutput);
  }
  if (isRecord(rawInput) && rawInput.action === 'finance-benford-audit') {
    const rawAmounts = Array.isArray(rawInput.amounts) ? rawInput.amounts : (isRecord(rawInput.benford) && Array.isArray(rawInput.benford.amounts) ? rawInput.benford.amounts : []);
    const out = runBenfordDigitAudit(rawAmounts as number[]);
    return cloneFinanceJson({
      output: out,
      warnings: out.conformity === 'nonconforming' ? ['BENFORD_NONCONFORMING'] : [],
    } as unknown as FinanceEngineOutput);
  }
  if (isRecord(rawInput) && rawInput.action === 'record-audit-publication') {
    const recorded = recordJournalAuditPublication(rawCheckpoint, rawInput);
    recorded.deliveryPreparations = [];
    return cloneFinanceJson({
      output: { audit: { ...recorded.result, publications: recorded.publications } },
      checkpoint: recorded,
      warnings: [JOURNAL_AUDIT_BOUNDARY],
    } as unknown as FinanceEngineOutput);
  }
  if (isRecord(rawInput) && rawInput.action === 'prepare-audit-delivery') {
    if (rawInput.operation !== 'deliver') throw new Error('分录差错底稿交付必须使用 deliver 操作');
    // Only the delivery controls reach the planner. The workspace inherits draft keys from other
    // views; none of them may act as an authorization or a fingerprint confirmation here.
    const plan = prepareJournalAuditDelivery(rawCheckpoint, { delivery: rawInput.delivery });
    const checkpoint = cloneFinanceJson(rawCheckpoint) as unknown as FinanceJournalAuditCheckpoint;
    checkpoint.deliveryPreparations = [plan];
    return cloneFinanceJson({ output: { delivery: plan }, checkpoint, warnings: [] } as unknown as FinanceEngineOutput);
  }
  if (isRecord(rawInput) && rawInput.action === 'record-publication') {
    const recorded = recordFinancePublication(materializeFinanceCheckpoint(requireCheckpoint(rawCheckpoint)), rawInput);
    // The receipt is authoritative once recorded: no unpublished plan remains,
    // and the full artifact list (names/paths/SHA-256) lives in publications.
    recorded.deliveryPreparations = [];
    const result = resultFromCheckpoint(recorded);
    // The host receipt and publications are the public evidence. Do not duplicate
    // the current full rendering plan in this result projection and its checkpoint.
    result.deliveryPreparations = [];
    return cloneFinanceJson({ output: { result }, checkpoint: recorded, warnings: result.warnings });
  }
  const input = validateInput(rawInput);
  let checkpoint: FinanceEngineCheckpoint;
  let delivery: FinanceEngineOutput['output']['delivery'];

  if (input.action === 'finance-preflight') return preflightFinance(input, rawCheckpoint) as unknown as FinanceEngineOutput;
  if (input.action === 'identify-sources') {
    if (input.operation !== 'run' || input.revision !== 1 || rawCheckpoint !== undefined) {
      throw new Error('工作簿识别只接受无 checkpoint 的 revision=1 预检输入');
    }
    const files = (rawInput as FinanceEngineInput & { files?: unknown }).files;
    return identifyFinanceWorkbooks({ requestId: input.requestId, files }) as unknown as FinanceEngineOutput;
  }
  if (input.action === 'prepare-audit-sources') {
    if (input.operation !== 'run' || input.revision !== 1 || rawCheckpoint !== undefined) {
      throw new Error('分录差错检查只接受无 checkpoint 的 revision=1 独立运行');
    }
    // Project only the journalAudit namespace. A workspace draft may carry month-end keys inherited
    // from another view; they are never read here, so only the explicitly configured audit sources count.
    const audit = validateJournalAuditRequest(input as unknown as Record<string, unknown>);
    return cloneFinanceJson({
      output: {
        operation: 'run', requestId: input.requestId, title: audit.title, revision: 1,
        sources: audit.sources, ...(audit.period ? { period: audit.period } : {}), options: audit.options,
      },
      warnings: [],
    } as unknown as FinanceEngineOutput);
  }
  if (input.action === 'audit-journal-entries') {
    if (input.operation !== 'run' || input.revision !== 1 || rawCheckpoint !== undefined) {
      throw new Error('分录差错检查只接受无 checkpoint 的 revision=1 独立运行');
    }
    if (input.period != null && !validJournalPeriod(input.period)) throw new Error('检查期间无效');
    const { result, checkpoint } = auditJournalEntries({
      requestId: input.requestId,
      title: input.title?.trim() || '会计分录差错检查',
      sources: input.sources ?? [],
      period: input.period ?? null,
      options: { informational: input.options?.informational !== false },
    });
    return cloneFinanceJson({ output: { audit: result }, checkpoint, warnings: [JOURNAL_AUDIT_BOUNDARY] } as unknown as FinanceEngineOutput);
  }
  if (input.action === 'run-financial-workbench') {
    if (input.operation !== 'run' || input.revision !== 1 || rawCheckpoint !== undefined) {
      throw new Error('财管工作台只接受无 checkpoint 的 revision=1 独立运行');
    }
    const candidate = rawInput as FinanceEngineInput & { workbench?: unknown };
    const hasMaterialSources = Array.isArray(candidate.sources) && candidate.sources.some((source) => isRecord(source)
      && Object.values(source).some((value) => value !== undefined && value !== null && value !== false && String(value).trim() !== ''));
    if (hasMaterialSources || candidate.closePolicy !== undefined
      || candidate.financialManagement !== undefined || candidate.pendingActions?.length || candidate.sourceRevisions?.length) {
      throw new Error('独立财管工作台不得混入月结来源、closePolicy 或旧财管/对账 payload');
    }
    const workbench = calculateFinanceWorkbench(candidate.workbench as FinanceWorkbenchRequest);
    workbench.requestId = input.requestId;
    const exported = prepareFinanceWorkbenchDelivery(workbench);
    return cloneFinanceJson({
      output: { workbench, document: exported.document, pdf: exported.pdf, workbook: exported.workbook },
      warnings: workbench.warnings,
    }) as unknown as FinanceEngineOutput;
  }

  if (input.operation === 'run') {
    if (rawCheckpoint !== undefined) throw new Error('run 不接受已有检查点，请使用 revise/review/deliver');
    checkpoint = materializeFinanceCheckpoint(createFinanceCheckpoint(input));
  } else if (input.operation === 'revise') {
    const previous = materializeFinanceCheckpoint(requireCheckpoint(rawCheckpoint));
    checkpoint = materializeFinanceCheckpoint(reviseFinanceCheckpoint(previous, input));
    if (input.sourceRevisions?.length) {
      assertFinanceSourceRevisionReplay(checkpoint, new Set(input.sourceRevisions.map((revision) => revision.sourceId)));
    }
  } else {
    checkpoint = materializeFinanceCheckpoint(requireCheckpoint(rawCheckpoint));
    if (input.revision !== checkpoint.revision) throw new Error(`${input.operation} 必须使用当前 revision=${checkpoint.revision}`);
    if (input.requestId.trim() !== checkpoint.requestId) throw new Error(`${input.operation} 的 requestId 必须与当前 revision 一致`);
    if (input.operation === 'review') applyReview(checkpoint, input);
    if (input.operation === 'deliver') {
      if (!input.delivery || !GENERATION_ID.test(input.delivery.generationId)) {
        throw new Error('deliver 必须显式提供文件安全的 generationId');
      }
      if (input.action === 'deliver-results' && (input.delivery.scope ?? 'redacted-summary') !== 'redacted-summary') {
        throw new Error('普通交付 action 只能生成 redacted-summary');
      }
      if (input.action === 'deliver-sensitive-results' && input.delivery.scope !== 'sensitive-detail') {
        throw new Error('敏感交付 action 必须显式选择 sensitive-detail');
      }
      if (checkpoint.deliveryPreparations.some((plan) => plan.generationId === input.delivery?.generationId)
        || checkpoint.publications.some((publication) => publication.generationId === input.delivery?.generationId)) {
        throw new Error(`generationId 已使用：${input.delivery.generationId}`);
      }
      const mode = input.delivery.mode ?? 'draft';
      if (!['draft', 'final'].includes(mode)) throw new Error('交付 mode 必须为 draft 或 final');
    }
  }

  // Final readiness is checked only after pending actions and close warnings have been
  // materialized into the authoritative result; an early checkpoint-only check can bypass them.
  const result = resultFromCheckpoint(checkpoint);
  if (input.operation === 'deliver' && (input.delivery!.mode ?? 'draft') === 'final'
    && !result.reviewSummary.readyForFinalDelivery) {
    const unverified = result.issues.some((issue) => issue.code === 'UNVERIFIED_MATERIAL');
    throw new Error(unverified
      ? '未验真材料只能生成草稿；请在新 revision 补齐有效证据后再申请 final'
      : '最终交付仍有待复核、驳回或必须修订的问题；只能生成草稿');
  }
  if (input.operation === 'deliver') {
    const mode = input.delivery!.mode ?? 'draft';
    if (mode === 'final' && !input.expectedFingerprint) throw new Error('final 必须提供最新 expectedFingerprint');
    if (input.expectedFingerprint !== undefined && input.expectedFingerprint !== result.resultFingerprint) {
      throw new Error('expectedFingerprint 必须匹配最新权威结果');
    }
    if (mode === 'final' || input.resource !== undefined || input.ruleResourceBasis?.kind === 'signed-rule-resources') {
      assertFinanceRuleResourceBinding(checkpoint.closePolicy, input.ruleResourceBasis, input.resource, checkpoint.period.end);
    }
    delivery = prepareFinanceDelivery(checkpoint, result, input.delivery!, input.ruleResourceBasis, input.resourceDisposition);
    // Only the current unpublished plan is needed by record-publication. Published
    // generations remain immutable in publications and their actual artifact files.
    checkpoint.deliveryPreparations = [cloneFinanceJson(delivery)];
    result.deliveryPreparations = cloneFinanceJson(checkpoint.deliveryPreparations);
  }
  checkpoint.reconciliation = cloneFinanceJson(result.reconciliation);
  if (result.accountingClose) checkpoint.accountingClose = cloneFinanceJson(result.accountingClose);
  checkpoint.report = cloneFinanceJson(result.report);

  // A JSON round trip removes optional undefined fields and guarantees that the
  // restrictive QuickJS PackEngineOutput serializer receives only plain JSON.
  return cloneFinanceJson({
    output: { result, ...(delivery ? { delivery } : {}) },
    checkpoint,
    warnings: result.warnings,
  });
}
