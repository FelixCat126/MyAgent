import rolePackJson from '../role-pack.json';
import { analysisToMarkdown, buildCaseAnalysis } from './legalPro/analysis';
import { calculateLoss, computeDeadline, lossToMarkdown, selectLossScenario } from './legalPro/calculation';
import {
  analyzeMultiContractConflicts,
  evaluateDualStancePlaybook,
  lookupLegalStandards,
  type ContractDocSnapshot,
  type DualStancePlaybookInput,
  type LegalStandardsOverlayInput,
} from './contractPlaybookAndConflicts';
import { buildFactTimelineSvg, type FactTimelineEvent } from './factTimelineSvg';
import {
  auditRepealedStatutesAndCitations,
  buildProofElementMatrix,
  calculateEnforcementWaterfall,
  type EnforcementWaterfallInput,
  type ProofElementItemInput,
} from './disputePro';
import { createLegalWorkPackage } from './legalPro/drafting';
import { assessContractPlaybook, verifyAuthorityText } from './legalPro/research';
import type { AuthoritySourceSnapshot } from './legalPro/research';
import type { CaseAnalysis, DeadlineInput, DraftInput, LegalAuthority, LegalLossClaimInput, LossInput } from './legalPro/types';
import { classifyLegalDocument } from './legalIntake/classify';
import { synthesizeMatter } from './legalIntake/matterSynthesis';
import { createLegalFieldOverrides } from './legalIntake/revisions';
import type {
  ElementPleading,
  LegalFieldOverride,
  LegalFieldOverrideInput,
  LegalIntakeResult,
  LegalReviewDecision,
  LegalReviewDecisionInput,
  LegalSourceDocument,
} from './legalIntake/types';
import { fillElementPleading } from './legalPleading/fillPleading';
import { pleadingTemplateData } from './legalPleading/data';
import { buildCaseResearchProfile } from './legalCaseLaw/caseProfile';
import { searchCaseLaw } from './legalCaseLaw/ranker';
import { validateCaseLawIndex } from './legalCaseLaw/indexStore';
import { buildOfficialCaseRefresh, mergeRefreshedIndex } from './legalCaseLaw/officialSources';
import { caseLawReportMarkdown } from './legalCaseLaw/report';
import type { CaseLawIndex, CaseLawSearchResult, CaseResearchProfile } from './legalCaseLaw/types';
import { buildHearingPlan, buildHearingSpeech } from './legalHearing/plan';
import { hearingSpeechToMarkdown, hearingStrategyToMarkdown } from './legalHearing/markdown';
import { validateHearingPackage } from './legalHearing/validate';
import { fingerprintLegalIntakeResult } from './legalDelivery/fingerprint';
import type { LegalDeliveryArtifact, LegalDeliveryManifest } from './legalDelivery/types';
import { assertLegalFinalDelivery, legalDeliveryReadiness } from './legalDelivery/readiness';
import { legalCurrentReviewIssues, legalHomeReviewEntries, legalReviewSummary, lawyerMatterWorkspaceData } from './matters/legal';
import {
  applyContractDispositionReview,
  deliverContractDisposition,
  recordContractDispositionPublication,
  reviseContractDisposition,
  runContractDisposition,
} from './contractDispositionEngine';
import {
  HOST_REQUIRED,
  applyPostDecisionReview,
  postDecisionDelivery,
  postDecisionRun,
  postDecisionSensitiveDetail,
  recordPostDecisionPublication,
  required,
  revisePostDecision,
  type EngineRecord,
  type ExportRequest,
} from './postDecisionEngine';
import { fillPleading, recordPleadingPublication } from './elementPleadingEngine';
import { calculationMarkdown, matterMarkdown, missingItemsMarkdown } from './reports';
import { runRolePackCheck, runRolePackTests } from './rolePack/evaluator';
import type { RolePackManifest } from './rolePack/types';
import { sha256Hex } from './shared/sha256';
import { stableStringify } from './shared/stable';
import { calculateStatuteAndDeadlines, type LegalDeadlineCalcInput } from './statuteAndDeadlines';
import { calculateDamagesAndInterest, type DamagesAndInterestInput } from './damagesAndInterest';
import { calculateLaborCompensation, type LaborCompensationInput } from './laborCompensation';
import { reviewContractRedlines, type ContractRiskReviewInput } from './contractRiskReview';
import { evaluateLitigationBudgetAndEvidence, type LitigationBudgetAndEvidenceInput } from './litigationBudgetAndEvidence';
import type { PackEngineOutput } from './types';

const ROLE_PACK = rolePackJson as RolePackManifest;

function documentsOf(input: EngineRecord): LegalSourceDocument[] {
  const documents = required(input.documents, 'documents');
  if (!Array.isArray(documents) || !documents.length) throw new Error('材料合成至少需要一份已由宿主解析和固化的 documents 项');
  return documents as LegalSourceDocument[];
}

function unavailableCaseLaw(profile: CaseResearchProfile, searchedAt: number, warning: string): CaseLawSearchResult {
  return {
    profile,
    libraryVersion: 'unavailable',
    searchedAt,
    guidingCases: [],
    extendedCases: [],
    excluded: [],
    argumentMatrix: [],
    warnings: [warning],
  };
}

function searchFromIndex(matter: ReturnType<typeof synthesizeMatter>, caseIndex: CaseLawIndex | undefined, searchedAt: number): CaseLawSearchResult {
  const profile = buildCaseResearchProfile(matter);
  if (!caseIndex) return unavailableCaseLaw(profile, searchedAt, '未提供已验证案例索引，未执行类案检索；宿主须加载当前索引或包内只读 seed-v1.json。');
  const errors = validateCaseLawIndex(caseIndex);
  if (errors.length) return unavailableCaseLaw(profile, searchedAt, `案例索引无效，未执行类案检索：${errors.join('；')}`);
  const result = searchCaseLaw(profile, caseIndex.cases, caseIndex.libraryVersion, searchedAt, matter);
  result.warnings.unshift('案例库为版本化索引，不代表已穷尽所有案例或所有法院裁判。');
  return result;
}

function intakeSummary(result: LegalIntakeResult): string {
  const { matter, pleading, caseLaw } = result;
  return `已受理 ${matter.sources.length} 份材料：识别 ${matter.facts.length} 项事实、${matter.contradictions.length} 项矛盾或口径差异、${matter.missingItems.length} 项待补充事项${result.rejectedSources?.length ? `；${result.rejectedSources.length} 份材料未能解析并已进入复核` : ''}。要素式起诉状已自动填写 ${pleading.fields.filter((field) => field.status === 'filled' || field.status === 'needs-review').length}/${pleading.fields.length} 个栏目；仍有 ${pleading.issues.filter((issue) => issue.severity === 'error').length} 项错误级 QA 和 ${pleading.issues.filter((issue) => issue.severity === 'review').length} 项复核事项。指导案例 ${caseLaw?.guidingCases.length ?? 0} 个，扩展案例 ${caseLaw?.extendedCases.length ?? 0} 个。`;
}

function finalizeIntakeResult(base: LegalIntakeResult): LegalIntakeResult {
  const summarized = { ...base, summary: intakeSummary(base) };
  const issues = legalCurrentReviewIssues(summarized);
  const withReview = { ...summarized, issues, reviewSummary: legalReviewSummary(summarized, issues) };
  return { ...withReview, sourceFingerprint: fingerprintLegalIntakeResult(withReview) };
}

function elementPleadingArtifactRequest(pleading: ElementPleading): ExportRequest {
  return {
    id: 'element-pleading-docx',
    name: '买卖合同纠纷要素式起诉状.docx',
    format: 'docx',
    renderer: 'official-docx-template',
    status: HOST_REQUIRED,
    templateResourcePath: 'resources/legal-forms/sale-contract/complaint-template.docx',
    templateData: pleadingTemplateData(pleading),
    payload: { pleading },
  };
}

function intakeArtifactRequests(result: LegalIntakeResult): ExportRequest[] {
  const { matter, pleading, caseLaw } = result;
  const claimant = matter.parties.find((party) => party.id === 'buyer')?.name.value ?? '【原告待补充】';
  const respondent = matter.parties.find((party) => party.id === 'seller')?.name.value ?? '【被告待补充】';
  const draftInput: DraftInput = {
    matterName: matter.title,
    claimant,
    respondent,
    court: '',
    kind: 'evidence-list',
    issues: matter.issues,
    evidence: matter.evidence,
    authorities: matter.authorities,
    ...(matter.loss ? { loss: matter.loss } : {}),
    ...(matter.lossClaim ? { lossScenarioId: matter.lossClaim.scenarioId } : {}),
  };
  const evidenceWork = createLegalWorkPackage(draftInput);
  return [
    elementPleadingArtifactRequest(pleading),
    { id: 'calculation-xlsx', name: '诉讼请求计算明细.xlsx', format: 'xlsx', renderer: 'markdown-table-xlsx', status: HOST_REQUIRED, content: calculationMarkdown(result) },
    { id: 'evidence-list-docx', name: '证据清单.docx', format: 'docx', renderer: 'markdown-docx', status: HOST_REQUIRED, content: evidenceWork.markdown, draftInput },
    { id: 'missing-items-docx', name: '缺失与待确认事项.docx', format: 'docx', renderer: 'markdown-docx', status: HOST_REQUIRED, content: missingItemsMarkdown(result) },
    { id: 'field-source-json', name: '字段来源对照表.json', format: 'json', renderer: 'json-file', status: HOST_REQUIRED, content: JSON.stringify({ matter, pleading }, null, 2) },
    { id: 'matter-docx', name: '案件材料整理底稿.docx', format: 'docx', renderer: 'markdown-docx', status: HOST_REQUIRED, content: matterMarkdown(result) },
    ...(caseLaw ? [{ id: 'case-law-docx', name: '类案检索与裁判规则核查报告.docx', format: 'docx' as const, renderer: 'markdown-docx' as const, status: HOST_REQUIRED, content: caseLawReportMarkdown(caseLaw) }] : []),
  ];
}

function classifyDocuments(input: EngineRecord): PackEngineOutput {
  const documents = required(input.documents, 'documents') as LegalSourceDocument[];
  if (!Array.isArray(documents)) throw new Error('材料分类需要 documents 数组');
  const classified = documents.map((document) => ({
    ...document,
    kind: document.kind === 'web-evidence' || document.kind === 'web-legal-authority'
      ? document.kind
      : classifyLegalDocument(document.name, document.text, document.extractionKind),
  }));
  return { output: { ...input, documents: classified }, checkpoint: { documents: classified } };
}

function buildIntake(input: EngineRecord): PackEngineOutput {
  const documents = documentsOf(input);
  const overrides = (input.overrides ?? []) as LegalFieldOverride[];
  const lossClaim = (input.lossClaim ?? undefined) as LegalLossClaimInput | undefined;
  const matter = synthesizeMatter(documents, input.matterName, overrides, lossClaim);
  if (Array.isArray(input.verifiedAuthorities)) {
    const verified = new Map((input.verifiedAuthorities as LegalAuthority[]).map((authority) => [authority.id, authority]));
    matter.authorities = matter.authorities.map((authority) => verified.get(authority.id) ?? authority);
  }
  const analysis = buildCaseAnalysis(matter.issues, matter.evidence);
  const pleading = fillElementPleading(matter);
  const searchedAt = typeof input.searchedAt === 'number' && Number.isFinite(input.searchedAt) ? input.searchedAt : 0;
  const caseLaw = searchFromIndex(matter, input.caseIndex as CaseLawIndex | undefined, searchedAt);
  const revision = Number.isSafeInteger(input.revision) && input.revision > 0 ? input.revision : 1;
  const lineageId = typeof input.lineageId === 'string' && input.lineageId ? input.lineageId : 'matter-local-v1';
  const base: LegalIntakeResult = {
    matter,
    pleading,
    caseLaw,
    artifacts: [],
    ...(Array.isArray(input.rejectedSources) ? { rejectedSources: input.rejectedSources } : {}),
    ...(Array.isArray(input.reviewDecisions) ? { reviewDecisions: input.reviewDecisions } : {}),
    ...(Array.isArray(input.deliveries) ? { deliveries: input.deliveries } : {}),
    ...(overrides.length ? { overrides } : {}),
    lineageId,
    revision,
    summary: '',
  };
  const result = finalizeIntakeResult(base);
  const artifactRequests = intakeArtifactRequests(result);
  return {
    output: {
      result,
      analysis,
      reviewEntries: legalHomeReviewEntries(result),
      reports: {
        matter: matterMarkdown(result),
        analysis: analysisToMarkdown(analysis),
        calculation: calculationMarkdown(result),
        caseLaw: caseLawReportMarkdown(caseLaw),
      },
      artifactRequests,
      artifactStatus: HOST_REQUIRED,
      notice: 'artifactRequests 仅为宿主导出指令；引擎未创建 DOCX/XLSX/PDF/ZIP，也未登记证据库或发布任务成果。',
    },
    checkpoint: {
      schemaVersion: 1,
      documents,
      overrides,
      result,
      lineageId,
      revision,
      searchedAt,
      ...(matter.lossClaim ? { lossClaim: matter.lossClaim } : {}),
      ...(matter.loss ? { loss: matter.loss } : {}),
      ...(input.caseIndex ? { caseIndex: input.caseIndex } : {}),
      ...(Array.isArray(input.verifiedAuthorities) ? { verifiedAuthorities: input.verifiedAuthorities } : {}),
      ...(Array.isArray(input.rejectedSources) ? { rejectedSources: input.rejectedSources } : {}),
      ...(Array.isArray(result.reviewDecisions) ? { reviewDecisions: result.reviewDecisions } : {}),
      ...(Array.isArray(result.deliveries) ? { deliveries: result.deliveries } : {}),
      ...(typeof input.revisionOfTaskId === 'string' ? { revisionOfTaskId: input.revisionOfTaskId } : {}),
    },
    warnings: [...caseLaw.warnings, '真实文件导出、任务账本、授权和证据库登记仍需通用宿主执行。'],
  };
}

function preflightIntake(input: EngineRecord): PackEngineOutput {
  const built = buildIntake(input);
  return {
    ...built,
    output: {
      ...built.output as Record<string, unknown>,
      preflightOnly: true,
      preflightNotice: '受理预检仅固化并分析已授权材料；尚未完成官方法条与类案核验，不生成文书、证据登记或发布成果。',
    },
    warnings: [...(built.warnings ?? []), '当前仅为受理预检，不是法律意见、复核完成或交付许可。'],
  };
}

function reviseIntake(input: EngineRecord, rawCheckpoint?: EngineRecord): PackEngineOutput {
  const parentResult = rawCheckpoint?.result as LegalIntakeResult | undefined;
  if (parentResult && input.expectedSourceFingerprint !== undefined
    && fingerprintLegalIntakeResult(parentResult) !== input.expectedSourceFingerprint) throw new Error('来源案件已变化，请基于最新修订重新创建修订');
  const documents = documentsOf({ documents: input.documents ?? rawCheckpoint?.documents ?? parentResult?.matter.sources });
  const current = (rawCheckpoint?.overrides ?? parentResult?.overrides ?? input.currentOverrides ?? rawCheckpoint?.currentOverrides ?? []) as LegalFieldOverride[];
  const hasLossClaimRevision = Object.prototype.hasOwnProperty.call(input, 'lossClaim') && input.lossClaim !== undefined;
  const requested = (input.overrides === undefined ? [] : input.overrides) as LegalFieldOverrideInput[];
  if (!Array.isArray(requested)) throw new Error('overrides 必须是数组；loss-only 修订可以省略该字段');
  if (!requested.length && !hasLossClaimRevision) throw new Error('完全空修订不被允许：请提供字段 overrides 或 lossClaim（null 表示撤销）');
  const inheritedLossClaim = (rawCheckpoint?.lossClaim ?? parentResult?.matter.lossClaim) as LegalLossClaimInput | undefined;
  const revisedLossClaim = (hasLossClaimRevision ? input.lossClaim : inheritedLossClaim) as LegalLossClaimInput | null | undefined;
  if (hasLossClaimRevision && !requested.length
    && ((revisedLossClaim === null && inheritedLossClaim === undefined)
      || (revisedLossClaim !== null && revisedLossClaim !== undefined && stableStringify(revisedLossClaim) === stableStringify(inheritedLossClaim)))) {
    throw new Error('lossClaim 未发生变化');
  }
  const defaultCreatedAt = typeof input.createdAt === 'number' && Number.isFinite(input.createdAt) ? input.createdAt : 0;
  const parentRevision = Number.isSafeInteger(rawCheckpoint?.revision) && Number(rawCheckpoint?.revision) > 0
    ? Number(rawCheckpoint?.revision)
    : Number.isSafeInteger(parentResult?.revision) && Number(parentResult?.revision) > 0 ? Number(parentResult?.revision) : 0;
  // The workspace Host owns the single increment and supplies the target revision.
  // A parent checkpoint, when present, proves that no second increment occurred.
  const expectedRevision = parentRevision > 0 ? parentRevision + 1 : 2;
  const revision = Number.isSafeInteger(input.revision) && Number(input.revision) > 0 ? Number(input.revision) : expectedRevision;
  if (revision !== expectedRevision) throw new Error(`修订 revision 必须严格递增为 ${expectedRevision}`);
  let activeIndex = 0;
  const added = createLegalFieldOverrides(documents, current, requested, () => {
    const digest = sha256Hex(stableStringify({ current, requested, index: activeIndex }));
    return `override-${digest.slice(0, 24)}`;
  }, () => {
    const candidate = (requested[activeIndex] as LegalFieldOverrideInput & { createdAt?: unknown })?.createdAt;
    activeIndex += 1;
    return typeof candidate === 'number' && Number.isFinite(candidate) ? candidate : defaultCreatedAt;
  });
  const next = buildIntake({
    ...rawCheckpoint,
    ...input,
    documents,
    overrides: [...current, ...added],
    lossClaim: revisedLossClaim,
    revision,
    revisionOfTaskId: input.revisionOfTaskId,
    reviewDecisions: input.reviewDecisions ?? rawCheckpoint?.reviewDecisions ?? parentResult?.reviewDecisions ?? [],
    deliveries: input.deliveries ?? rawCheckpoint?.deliveries ?? parentResult?.deliveries ?? [],
    verifiedAuthorities: input.verifiedAuthorities ?? rawCheckpoint?.verifiedAuthorities ?? parentResult?.matter.authorities,
    caseIndex: input.caseIndex ?? rawCheckpoint?.caseIndex,
    searchedAt: input.searchedAt ?? rawCheckpoint?.searchedAt,
    rejectedSources: input.rejectedSources ?? rawCheckpoint?.rejectedSources ?? parentResult?.rejectedSources ?? [],
  });
  const checkpoint = next.checkpoint as EngineRecord;
  checkpoint.previousOverrides = current;
  checkpoint.currentOverrides = [...current, ...added];
  checkpoint.addedOverrides = added;
  return { ...next, warnings: [...(next.warnings ?? []), `已从 v${parentRevision || revision - 1} 创建 v${revision}；历史复核决定不批准当前 revision。`, '已保留 previousValue、reason、createdAt 和全部历史 overrides；原始材料文本未修改。'] };
}

function applyReview(input: EngineRecord, rawCheckpoint?: EngineRecord): PackEngineOutput {
  const current = required(input.result ?? rawCheckpoint?.result, 'result') as LegalIntakeResult;
  const currentRevision = Number.isSafeInteger(current.revision) && Number(current.revision) > 0 ? Number(current.revision) : 1;
  const actualSourceFingerprint = fingerprintLegalIntakeResult(current);
  if (input.expectedSourceFingerprint !== undefined && input.expectedSourceFingerprint !== actualSourceFingerprint) throw new Error('来源案件已变化，请基于最新修订重新复核');
  const issues = legalCurrentReviewIssues(current);
  const byId = new Map(issues.map((issue) => [issue.id, issue]));
  let decisions: LegalReviewDecisionInput[];
  if (Array.isArray(input.decisions)) {
    decisions = input.decisions as LegalReviewDecisionInput[];
  } else {
    const itemIds = [...new Set((required(input.itemIds, 'itemIds') as unknown[]).filter((id): id is string => typeof id === 'string' && Boolean(id.trim())).map((id) => id.trim()))];
    decisions = itemIds.map((itemId) => {
      const issue = byId.get(itemId);
      if (!issue) throw new Error(`复核事项在当前 revision 中不存在：${itemId}`);
      return {
        issueId: itemId,
        fingerprint: issue.fingerprint,
        issueRevision: currentRevision,
        decision: input.decision,
        reviewer: input.reviewer,
        reason: input.reason,
        decidedAt: input.decidedAt,
      } as LegalReviewDecisionInput;
    });
  }
  if (!decisions.length || decisions.length > 200) throw new Error('复核事项、决定或理由无效');
  const existing = current.reviewDecisions ?? [];
  const alreadyDecided = new Set(existing.filter((item) => item.revision === currentRevision).map((item) => item.itemId));
  const inputIds = new Set<string>();
  // Validate the complete batch before constructing any output, so stale decisions
  // cannot partially approve a subset or alter the current source fingerprint.
  for (const decision of decisions) {
    const issue = byId.get(decision.issueId);
    const reviewer = typeof decision.reviewer === 'string' ? decision.reviewer.trim() : '';
    const reason = typeof decision.reason === 'string' ? decision.reason.trim() : '';
    if (!issue || decision.issueRevision !== currentRevision || issue.revision !== currentRevision || decision.fingerprint !== issue.fingerprint) {
      throw new Error(`复核决定与当前 revision 或 fingerprint 不匹配：${String(decision.issueId)}`);
    }
    if (issue.resolution !== 'review') throw new Error(`该事项必须修订，不能通过复核决定消除：${issue.id}`);
    if (!['reviewed', 'rejected'].includes(decision.decision) || !reviewer || reviewer.length > 200 || !reason || reason.length > 500
      || !Number.isSafeInteger(decision.decidedAt) || decision.decidedAt < 0) throw new Error('复核事项、决定、复核人、理由或时间无效');
    if (inputIds.has(issue.id) || alreadyDecided.has(issue.id)) throw new Error(`复核事项已有当前 revision 的不可变决定：${issue.id}`);
    inputIds.add(issue.id);
  }
  const added: LegalReviewDecision[] = decisions.map((decision) => ({
    itemId: decision.issueId,
    fingerprint: decision.fingerprint,
    decision: decision.decision,
    reviewer: decision.reviewer.trim(),
    reason: decision.reason.trim(),
    decidedAt: decision.decidedAt,
    revision: currentRevision,
  }));
  const nextBase: LegalIntakeResult = { ...current, reviewDecisions: [...existing, ...added] };
  const nextIssues = legalCurrentReviewIssues(nextBase);
  const withReview = { ...nextBase, issues: nextIssues, reviewSummary: legalReviewSummary(nextBase, nextIssues) };
  const result = { ...withReview, sourceFingerprint: fingerprintLegalIntakeResult(withReview) };
  const itemIds = added.map((item) => item.itemId);
  return {
    output: { result, reviewEntries: legalHomeReviewEntries(result), decidedItemIds: itemIds },
    checkpoint: {
      schemaVersion: 1,
      documents: current.matter.sources,
      overrides: current.overrides ?? [],
      result,
      lineageId: current.lineageId,
      revision: currentRevision,
      reviewDecisions: result.reviewDecisions,
      sourceFingerprint: result.sourceFingerprint,
      ...(current.matter.lossClaim ? { lossClaim: current.matter.lossClaim } : {}),
      ...(current.matter.loss ? { loss: current.matter.loss } : {}),
      ...((input.caseIndex ?? rawCheckpoint?.caseIndex) ? { caseIndex: input.caseIndex ?? rawCheckpoint?.caseIndex } : {}),
      ...((input.verifiedAuthorities ?? rawCheckpoint?.verifiedAuthorities) ? { verifiedAuthorities: input.verifiedAuthorities ?? rawCheckpoint?.verifiedAuthorities } : {}),
      ...((input.searchedAt ?? rawCheckpoint?.searchedAt) !== undefined ? { searchedAt: input.searchedAt ?? rawCheckpoint?.searchedAt } : {}),
      ...(result.rejectedSources ? { rejectedSources: result.rejectedSources } : {}),
      ...(result.deliveries ? { deliveries: result.deliveries } : {}),
    },
  };
}

function hearing(input: EngineRecord): PackEngineOutput {
  const result = input.result as LegalIntakeResult | undefined;
  const matter = required(input.matter ?? result?.matter, 'matter');
  if (result && input.expectedSourceFingerprint && fingerprintLegalIntakeResult(result) !== input.expectedSourceFingerprint) throw new Error('来源案件已变化，请基于最新修订重新生成开庭准备');
  const analysis = (input.analysis ?? buildCaseAnalysis(matter.issues, matter.evidence)) as CaseAnalysis;
  const plan = buildHearingPlan(matter, analysis, input.caseLaw ?? result?.caseLaw);
  const speeches = [buildHearingSpeech(plan, 'claimant'), buildHearingSpeech(plan, 'respondent')];
  const qa = validateHearingPackage(plan, speeches);
  const reports = {
    strategy: hearingStrategyToMarkdown(plan),
    claimantSpeech: hearingSpeechToMarkdown(speeches[0]),
    respondentSpeech: hearingSpeechToMarkdown(speeches[1]),
  };
  const sourceFingerprint = result ? fingerprintLegalIntakeResult(result) : input.expectedSourceFingerprint;
  const payload = { schemaVersion: 1, generatorVersion: 'lawyer-cn-pack-1.13.0', documentStatus: 'internal-working-draft', sourceFingerprint, plan, speeches, qa };
  const artifactRequests: ExportRequest[] = [
    { id: 'hearing-strategy', name: '开庭策略.docx', format: 'docx', renderer: 'markdown-docx', status: HOST_REQUIRED, content: reports.strategy },
    { id: 'hearing-claimant', name: '原告代理词（工作稿）.docx', format: 'docx', renderer: 'markdown-docx', status: HOST_REQUIRED, content: reports.claimantSpeech },
    { id: 'hearing-respondent', name: '被告代理词（工作稿）.docx', format: 'docx', renderer: 'markdown-docx', status: HOST_REQUIRED, content: reports.respondentSpeech },
    { id: 'hearing-reading', name: '开庭准备（阅读版）.pdf', format: 'pdf', renderer: 'markdown-pdf', status: HOST_REQUIRED, content: [reports.strategy, reports.claimantSpeech, reports.respondentSpeech].join('\n\n---\n\n') },
    { id: 'hearing-qa', name: '开庭准备来源与QA.json', format: 'json', renderer: 'json-file', status: HOST_REQUIRED, content: JSON.stringify(payload, null, 2), payload },
  ];
  return {
    output: { plan, speeches, qa, reports, artifactRequests, artifactStatus: HOST_REQUIRED, sourceFingerprint },
    checkpoint: { schemaVersion: 1, plan, speeches, sourceFingerprint },
    warnings: ['开庭成果为内部工作稿；真实文件发布、来源任务绑定和交付关联由宿主完成。'],
  };
}

function caseLawSearch(input: EngineRecord): PackEngineOutput {
  const matter = input.matter as ReturnType<typeof synthesizeMatter> | undefined;
  const profile = (input.profile ?? (matter ? buildCaseResearchProfile(matter) : undefined)) as CaseResearchProfile | undefined;
  if (!profile) throw new Error('类案排序需要 matter 或 profile');
  const caseIndex = required(input.caseIndex, 'caseIndex') as CaseLawIndex;
  const errors = validateCaseLawIndex(caseIndex);
  if (errors.length) throw new Error(`案例索引无效：${errors.join('；')}`);
  const searchedAt = typeof input.searchedAt === 'number' && Number.isFinite(input.searchedAt) ? input.searchedAt : 0;
  const result = searchCaseLaw(profile, caseIndex.cases, caseIndex.libraryVersion, searchedAt, matter);
  return { output: { result, report: caseLawReportMarkdown(result), artifactStatus: HOST_REQUIRED }, checkpoint: { caseIndex, result } };
}

function deliveryPreflight(input: EngineRecord, rawCheckpoint?: EngineRecord): PackEngineOutput {
  const result = (input.result ?? rawCheckpoint?.result) as LegalIntakeResult | undefined;
  if (!result) throw new Error('交付预检需要当前来源案件结果');
  const actualFingerprint = fingerprintLegalIntakeResult(result);
  if (input.expectedSourceFingerprint && actualFingerprint !== input.expectedSourceFingerprint) throw new Error('来源案件已变化，请基于最新修订重新生成交付计划');
  if (input.mode !== undefined && input.mode !== 'draft' && input.mode !== 'final') throw new Error('交付 mode 必须是 draft 或 final');
  const mode = (input.mode ?? 'draft') as LegalDeliveryManifest['mode'];
  const readiness = mode === 'final' ? assertLegalFinalDelivery(result) : legalDeliveryReadiness(result);
  const preflight = {
    mode,
    readyForFinalDelivery: readiness.readyForFinalDelivery,
    reviewSummary: readiness.reviewSummary,
    unverifiedAuthorityIds: readiness.unverifiedAuthorities.map((authority) => authority.id),
    lossErrors: readiness.lossErrors,
    ...(readiness.selectedLossScenario ? { lossScenario: readiness.selectedLossScenario } : {}),
  };
  return {
    output: { ...input, result, sourceFingerprint: actualFingerprint, preflight },
    checkpoint: { ...rawCheckpoint, result, sourceFingerprint: actualFingerprint, preflight },
  };
}

function deliveryPlan(input: EngineRecord, rawCheckpoint?: EngineRecord): PackEngineOutput {
  const result = (input.result ?? rawCheckpoint?.result) as LegalIntakeResult | undefined;
  const actualFingerprint = result ? fingerprintLegalIntakeResult(result) : input.sourceFingerprint;
  if (input.expectedSourceFingerprint && actualFingerprint !== input.expectedSourceFingerprint) throw new Error('来源案件已变化，请基于最新修订重新生成交付计划');
  if (typeof actualFingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(actualFingerprint)) throw new Error('交付计划需要可复核的 sourceFingerprint 或 result');
  const artifacts = (input.artifacts ?? []) as LegalDeliveryArtifact[];
  const kinds = new Set(['source-material', 'work-product', 'reading-copy', 'assembly', 'manifest']);
  if (artifacts.some((artifact) => !artifact || typeof artifact.id !== 'string' || !artifact.id || !kinds.has(artifact.kind)
    || typeof artifact.relativePath !== 'string' || !artifact.relativePath || typeof artifact.name !== 'string' || !artifact.name
    || typeof artifact.path !== 'string' || !artifact.path || typeof artifact.type !== 'string' || !artifact.type
    || !Number.isSafeInteger(artifact.size) || artifact.size < 0 || !/^[a-f0-9]{64}$/.test(artifact.sha256))) {
    throw new Error('交付 manifest 只接受宿主根据真实文件生成的完整 LegalDeliveryArtifact');
  }
  const revision = Number.isSafeInteger(result?.revision) && Number(result?.revision) > 0
    ? Number(result?.revision)
    : Number.isSafeInteger(input.revision) && Number(input.revision) > 0 ? Number(input.revision) : 1;
  const lineageId = required(input.lineageId ?? result?.lineageId, 'lineageId') as string;
  if (input.mode !== undefined && input.mode !== 'draft' && input.mode !== 'final') throw new Error('交付 mode 必须是 draft 或 final');
  const mode = (input.mode ?? 'draft') as LegalDeliveryManifest['mode'];
  if (mode === 'final' && !result) throw new Error('正式交付需要当前来源案件结果');
  const readiness = result
    ? mode === 'final' ? assertLegalFinalDelivery(result) : legalDeliveryReadiness(result)
    : undefined;
  const selectedLossScenario = result ? selectLossScenario(result.matter.loss, result.matter.lossClaim?.scenarioId) : undefined;
  const manifest: LegalDeliveryManifest = {
    schemaVersion: 1,
    generationId: required(input.generationId, 'generationId'),
    ...(typeof input.matterId === 'string' ? { matterId: input.matterId } : {}),
    sourceTaskId: required(input.sourceTaskId, 'sourceTaskId'),
    lineageId,
    revision,
    createdAt: typeof input.createdAt === 'number' && Number.isFinite(input.createdAt) ? input.createdAt : 0,
    sourceFingerprint: actualFingerprint,
    ...(typeof input.hearingTaskId === 'string' ? { hearingTaskId: input.hearingTaskId } : {}),
    generatorVersion: 'lawyer-cn-pack-1.13.0',
    mode,
    testDraft: false,
    readyForFinalDelivery: readiness?.readyForFinalDelivery ?? false,
    ...(selectedLossScenario ? { lossScenarioId: selectedLossScenario.id, claimedAmount: selectedLossScenario.total, lossCurrency: result?.matter.loss?.currency } : {}),
    artifacts,
    warnings: [
      mode === 'final' ? '正式交付：当前 revision 复核与法律依据精确核验门禁已通过；仍不表示已向法院、客户或第三方提交。' : '工作草稿：可能仍有未决复核或待核验依据，不得冒充正式交付。',
      ...(selectedLossScenario ? [`当前损失口径：${selectedLossScenario.name}，用户主张及材料支持暂计 ${selectedLossScenario.total} ${result?.matter.loss?.currency ?? ''}；不代表法院支持金额或已递交。`] : []),
      '阅读版不替代原始工作成果或证据原件', '发布前必须由宿主复核真实文件哈希、连续页码和 ZIP；未决复核不会因组包自动批准。',
    ],
  };
  return {
    output: {
      ...input,
      result,
      manifest,
      publication: {
        status: HOST_REQUIRED,
        operations: ['recheck-source-fingerprint', 'verify-real-artifact-hashes', 'verify-pdf-page-map', 'write-manifest-exclusive', 'create-and-verify-zip', 'append-delivery-record'],
      },
      notice: 'delivery.plan 不是交付成功记录；只有 delivery.publish 返回的 record 才能进入 deliveries 历史。',
    },
    checkpoint: {
      schemaVersion: 1,
      documents: result?.matter.sources ?? input.documents ?? [],
      overrides: result?.overrides ?? input.currentOverrides ?? [],
      result,
      lineageId,
      revision,
      sourceFingerprint: actualFingerprint,
      generationId: manifest.generationId,
      ...(result?.matter.lossClaim ? { lossClaim: result.matter.lossClaim } : {}),
      ...(result?.matter.loss ? { loss: result.matter.loss } : {}),
      ...(input.caseIndex ? { caseIndex: input.caseIndex } : {}),
      ...(input.verifiedAuthorities ? { verifiedAuthorities: input.verifiedAuthorities } : {}),
      ...(input.searchedAt !== undefined ? { searchedAt: input.searchedAt } : {}),
    },
  };
}

const pleadingDeps = {
  buildIntake,
  finalizeIntakeResult,
  elementPleadingArtifactRequest,
};

/** Unified pure QuickJS entry. All side effects are deliberately outside this dispatcher. */
function dispatch(rawInput: EngineRecord, rawCheckpoint?: EngineRecord): PackEngineOutput {
  const input = rawInput ?? {};
  const action = input.action as string;
  switch (action) {
    case 'intake.classify':
      return { output: { kind: classifyLegalDocument(required(input.name, 'name'), required(input.text, 'text'), required(input.extractionKind, 'extractionKind')) } };
    case 'intake.classify-many':
      return classifyDocuments(input);
    case 'intake-preflight':
      return preflightIntake(input);
    case 'intake.synthesize':
    case 'intake.synthesize-verified':
      return buildIntake(input);
    case 'intake.revise':
      return reviseIntake(input, rawCheckpoint);
    case 'review.apply':
      return applyReview(input, rawCheckpoint);
    case 'post-decision.reconcile':
      return postDecisionRun(input);
    case 'post-decision.review':
      return applyPostDecisionReview(input, rawCheckpoint);
    case 'post-decision.revise':
      return revisePostDecision(input, rawCheckpoint);
    case 'post-decision.delivery':
      return postDecisionDelivery(input, rawCheckpoint);
    case 'post-decision.sensitive-detail':
      return postDecisionSensitiveDetail(input, rawCheckpoint);
    case 'post-decision.record-publication':
    case 'post-decision.record-sensitive-publication':
      return recordPostDecisionPublication(input, rawCheckpoint);
    case 'contract-disposition.run':
      return runContractDisposition(input);
    case 'contract-disposition.review':
      return applyContractDispositionReview(input, rawCheckpoint);
    case 'contract-disposition.revise':
      return reviseContractDisposition(input, rawCheckpoint);
    case 'contract-disposition.deliver':
      return deliverContractDisposition(input, rawCheckpoint);
    case 'contract-disposition.record-publication':
      return recordContractDispositionPublication(input, rawCheckpoint);
    case 'pro.analyze': {
      const analysis = buildCaseAnalysis(required(input.issues, 'issues'), input.evidence ?? []);
      return { output: { analysis, markdown: analysisToMarkdown(analysis) } };
    }
    case 'pro.calculate-loss': {
      const result = calculateLoss(required(input.loss ?? input, 'loss') as LossInput);
      return { output: { result, markdown: lossToMarkdown(result) } };
    }
    case 'pro.deadline':
      return { output: { result: computeDeadline(required(input.deadline ?? input, 'deadline') as DeadlineInput) } };
    case 'pro.playbook':
      return { output: { assessment: assessContractPlaybook(required(input.playbookId, 'playbookId'), required(input.diff, 'diff')) } };
    case 'pro.verify-authority':
      return { output: { authority: verifyAuthorityText(required(input.authority, 'authority') as LegalAuthority, required(input.snapshot, 'snapshot') as AuthoritySourceSnapshot) } };
    case 'pro.draft':
      return { output: { work: createLegalWorkPackage(required(input.draft ?? input, 'draft') as DraftInput), artifactStatus: HOST_REQUIRED } };
    case 'pro.statute-deadlines':
      return { output: calculateStatuteAndDeadlines(required(input.statute ?? input, 'statute') as LegalDeadlineCalcInput) };
    case 'pro.damages-interest':
      return { output: calculateDamagesAndInterest(required(input.damages ?? input, 'damages') as DamagesAndInterestInput) };
    case 'pro.labor-compensation':
      return { output: calculateLaborCompensation(required(input.labor ?? input, 'labor') as LaborCompensationInput) };
    case 'pro.contract-redlines':
      return { output: reviewContractRedlines(required(input.contract ?? input, 'contract') as ContractRiskReviewInput) };
    case 'pro.litigation-budget-evidence':
      return { output: evaluateLitigationBudgetAndEvidence(required(input.litigation ?? input, 'litigation') as LitigationBudgetAndEvidenceInput) };
    case 'pro.contract-playbook-matrix': {
      const ovEnv = input.__rulepackOverlay && typeof input.__rulepackOverlay === 'object' ? (input.__rulepackOverlay as EngineRecord) : undefined;
      const ov = ovEnv && ovEnv.payload && typeof ovEnv.payload === 'object' ? (ovEnv.payload as LegalStandardsOverlayInput) : undefined;
      const mergedOv = ovEnv ? { ...(ov ?? {}), policyVersion: typeof ovEnv.policyVersion === 'string' ? ovEnv.policyVersion : ov?.policyVersion } : undefined;
      return { output: evaluateDualStancePlaybook(required(input.playbook ?? input, 'playbook') as DualStancePlaybookInput, mergedOv) };
    }
    case 'pro.multi-contract-conflicts':
      return { output: analyzeMultiContractConflicts(required(input.contracts ?? input, 'contracts') as ContractDocSnapshot[]) };
    case 'pro.lpr-standards': {
      const ovEnv = input.__rulepackOverlay && typeof input.__rulepackOverlay === 'object' ? (input.__rulepackOverlay as EngineRecord) : undefined;
      const ov = ovEnv && ovEnv.payload && typeof ovEnv.payload === 'object' ? (ovEnv.payload as LegalStandardsOverlayInput) : undefined;
      const mergedOv = ovEnv ? { ...(ov ?? {}), policyVersion: typeof ovEnv.policyVersion === 'string' ? ovEnv.policyVersion : ov?.policyVersion } : undefined;
      return { output: lookupLegalStandards(mergedOv) };
    }
    case 'pro.fact-timeline':
      return { output: buildFactTimelineSvg({ title: typeof input.title === 'string' ? input.title : undefined, events: required(input.events ?? input, 'events') as FactTimelineEvent[] }) };
    case 'pro.citation-audit':
      return { output: auditRepealedStatutesAndCitations(String(input.text ?? '')) };
    case 'pro.enforcement-waterfall':
      return { output: calculateEnforcementWaterfall(required(input.waterfall ?? input, 'waterfall') as EnforcementWaterfallInput) };
    case 'pro.proof-matrix':
      return { output: buildProofElementMatrix(required(input.elements ?? input, 'elements') as ProofElementItemInput[]) };
    case 'pleading.fill':
      return fillPleading(input, rawCheckpoint, pleadingDeps);
    case 'pleading.record-publication':
      return recordPleadingPublication(input, rawCheckpoint, pleadingDeps);
    case 'case-law.search':
      return caseLawSearch(input);
    case 'case-law.refresh-merge': {
      const existing = required(input.caseIndex, 'caseIndex') as CaseLawIndex;
      const captures = required(input.captures, 'captures') as Array<{ id: string; capture: Parameters<typeof buildOfficialCaseRefresh>[1] }>;
      const refreshed = captures.map(({ id, capture }) => {
        const seed = existing.cases.find((item) => item.id === id);
        if (!seed) throw new Error(`案例快照没有对应种子：${id}`);
        return buildOfficialCaseRefresh(seed, capture);
      });
      return { output: mergeRefreshedIndex(existing, refreshed, required(input.libraryVersion, 'libraryVersion'), typeof input.updatedAt === 'number' ? input.updatedAt : 0) };
    }
    case 'hearing.build':
      return hearing(input);
    case 'delivery.fingerprint':
      return { output: { sourceFingerprint: fingerprintLegalIntakeResult(required(input.result, 'result'), input.additionalInput) } };
    case 'delivery-preflight':
      return deliveryPreflight(input, rawCheckpoint);
    case 'delivery.plan':
      return deliveryPlan(input, rawCheckpoint);
    case 'matters.summary':
      return { output: lawyerMatterWorkspaceData({ matterId: required(input.matterId, 'matterId'), tasks: input.tasks ?? [] }) };
    case 'role.check':
      return { output: runRolePackCheck(ROLE_PACK, required(input.checkId, 'checkId'), input.input) };
    case 'role.eval':
      return { output: runRolePackTests(ROLE_PACK, typeof input.testedAt === 'number' ? input.testedAt : 0) };
    default:
      throw new Error(`不支持的 lawyer-cn engine action：${String(action)}。支持材料合成/修订、分析、金额/期限、类案、开庭、复核、报告数据、角色 eval 和交付计划。`);
  }
}

export function run(rawInput: EngineRecord, _rawCheckpoint?: EngineRecord): PackEngineOutput {
  // The host protocol is bounded JSON, not the richer TypeScript object model.
  // This strips optional undefined properties before QuickJS validates output.
  return JSON.parse(JSON.stringify(dispatch(rawInput, _rawCheckpoint))) as PackEngineOutput;
}

(globalThis as { run?: typeof run }).run = run;
