import { analyzeMedicalDataset } from './dataParser';
import { prepareMedicalDelivery } from './delivery';
import { evaluateDiagnosticTest } from './diagnostic';
import { synthesizeMultiPaperEvidence } from './evidenceSynthesis';
import { runMetaAdvancedDiagnostics } from './metaAdvanced';
import { runMetaAnalysis } from './metaAnalysis';
import { analyzeMedicalPaper } from './paperAnalysis';
import { renderKmCurveSvg, renderMetaForestPlotSvg, renderRocCurveSvg } from './plots';
import { auditReportingGuideline, type ReportingChecklistOverlayInput } from './reportingChecklist';
import { runCoxRegression, runPropensityScoreMatching } from './causalAndSurvivalPro';
import { auditReferencesAgainstMetadata } from './referenceVerifier';
import { applyMultipleTestingCorrection, calculateClusterSampleSize, calculateEValue, renderFunnelPlotSvg } from './epidemiologyCeiling';
import { evaluateGradeOutcome, renderRob2TrafficLightSvg } from './rob2AndGrade';
import { runMultivariableLogisticRegression, runSubgroupInteractionAnalysis } from './regressionAndSubgroup';
import { analyzeRocAndDca } from './rocAnalysis';
import { estimateSampleSize } from './sampleSize';
import { appraiseEvidence, summarizeBinaryOutcome, summarizeCohortVariable } from './stats';
import { analyzeSurvival } from './survivalAnalysis';
import type {
  MedicalCheckpoint,
  MedicalEngineInput,
  MedicalIssue,
  MedicalResearchRequest,
  MedicalResearchResult,
} from './types';

export const MEDICAL_RESEARCH_DISCLAIMER = '本结果仅供医学科研统计与循证文献整理参考，不构成临床诊疗建议、处方或医疗诊断。';

function fnv1aHex(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code ^ (i & 0xff);
    h2 = Math.imul(h2, 0x01000193);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

function validateResearch(raw: unknown): MedicalResearchRequest {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('缺少有效的 research 研究参数对象');
  }
  const req = raw as MedicalResearchRequest;
  const studyTitle = String(req.studyTitle ?? '').trim();
  if (!studyTitle) throw new Error('studyTitle 研究课题名称不能为空');
  const hasAny =
    (req.cohortVariables?.length ?? 0) > 0
    || (req.binaryOutcomes?.length ?? 0) > 0
    || (req.evidenceAppraisals?.length ?? 0) > 0
    || (req.metaAnalyses?.length ?? 0) > 0
    || (req.diagnosticTests?.length ?? 0) > 0
    || (req.sampleSizePlans?.length ?? 0) > 0
    || (req.papers?.length ?? 0) > 0
    || (req.datasets?.length ?? 0) > 0
    || (req.survivalAnalyses?.length ?? 0) > 0
    || (req.rocAnalyses?.length ?? 0) > 0
    || (req.logisticModels?.length ?? 0) > 0
    || (req.subgroupInteractions?.length ?? 0) > 0
    || (req.reportingChecklists?.length ?? 0) > 0
    || (req.coxModels?.length ?? 0) > 0
    || (req.psmAnalyses?.length ?? 0) > 0
    || (req.referenceAudits?.length ?? 0) > 0
    || (req.eValueAnalyses?.length ?? 0) > 0
    || (req.clusterSampleSizes?.length ?? 0) > 0
    || (req.multipleTesting?.length ?? 0) > 0
    || (req.rob2Assessments?.length ?? 0) > 0
    || (req.gradeOutcomes?.length ?? 0) > 0;
  if (!hasAny) {
    throw new Error('请至少提供医学论文、医学数据集、生存分析、ROC/AUC、多因素Logistic回归、亚组交互、队列基线变量、二分类结局、Meta分析、诊断试验、样本量估算或文献证据分级中的一项数据');
  }
  return {
    studyTitle,
    researchQuestion: String(req.researchQuestion ?? '').trim(),
    cohortVariables: req.cohortVariables ?? [],
    binaryOutcomes: req.binaryOutcomes ?? [],
    evidenceAppraisals: req.evidenceAppraisals ?? [],
    metaAnalyses: req.metaAnalyses ?? [],
    diagnosticTests: req.diagnosticTests ?? [],
    sampleSizePlans: req.sampleSizePlans ?? [],
    papers: req.papers ?? [],
    datasets: req.datasets ?? [],
    survivalAnalyses: req.survivalAnalyses ?? [],
    rocAnalyses: req.rocAnalyses ?? [],
    logisticModels: req.logisticModels ?? [],
    subgroupInteractions: req.subgroupInteractions ?? [],
    reportingChecklists: req.reportingChecklists ?? [],
    coxModels: req.coxModels ?? [],
    psmAnalyses: req.psmAnalyses ?? [],
    referenceAudits: req.referenceAudits ?? [],
    eValueAnalyses: req.eValueAnalyses ?? [],
    clusterSampleSizes: req.clusterSampleSizes ?? [],
    multipleTesting: req.multipleTesting ?? [],
    rob2Assessments: req.rob2Assessments ?? [],
    gradeOutcomes: req.gradeOutcomes ?? [],
    ...(req.prismaFlow ? { prismaFlow: req.prismaFlow } : {}),
  };
}

function materializeResult(checkpoint: MedicalCheckpoint, reportingOverlay?: ReportingChecklistOverlayInput): MedicalResearchResult {
  const cohortSummaries = (checkpoint.research.cohortVariables ?? []).map(summarizeCohortVariable);
  const binaryOutcomes = (checkpoint.research.binaryOutcomes ?? []).map(summarizeBinaryOutcome);
  const evidenceAppraisals = (checkpoint.research.evidenceAppraisals ?? []).map(appraiseEvidence);
  const metaAnalyses = (checkpoint.research.metaAnalyses ?? []).map(runMetaAnalysis);
  const diagnosticTests = (checkpoint.research.diagnosticTests ?? []).map(evaluateDiagnosticTest);
  const sampleSizePlans = (checkpoint.research.sampleSizePlans ?? []).map(estimateSampleSize);
  const paperAnalyses = (checkpoint.research.papers ?? []).map(analyzeMedicalPaper);
  const datasetAnalyses = (checkpoint.research.datasets ?? []).map(analyzeMedicalDataset);
  const survivalAnalyses = (checkpoint.research.survivalAnalyses ?? []).map(analyzeSurvival);
  const rocAnalyses = (checkpoint.research.rocAnalyses ?? []).map(analyzeRocAndDca);
  const logisticModels = (checkpoint.research.logisticModels ?? []).map(runMultivariableLogisticRegression);
  const subgroupInteractions = (checkpoint.research.subgroupInteractions ?? []).map(runSubgroupInteractionAnalysis);
  const metaDiagnostics = (checkpoint.research.metaAnalyses ?? [])
    .filter((m) => m.studies.length >= 3)
    .map(runMetaAdvancedDiagnostics);
  const reportingAudits = (checkpoint.research.reportingChecklists ?? []).map((item) => auditReportingGuideline(item, reportingOverlay));
  const coxModels = (checkpoint.research.coxModels ?? []).map(runCoxRegression);
  const psmAnalyses = (checkpoint.research.psmAnalyses ?? []).map(runPropensityScoreMatching);
  const referenceAudits = (checkpoint.research.referenceAudits ?? []).map(auditReferencesAgainstMetadata);
  const eValueAnalyses = (checkpoint.research.eValueAnalyses ?? []).map(calculateEValue);
  const clusterSampleSizes = (checkpoint.research.clusterSampleSizes ?? []).map(calculateClusterSampleSize);
  const multipleTesting = (checkpoint.research.multipleTesting ?? []).map(applyMultipleTestingCorrection);
  const rob2Rendered = (checkpoint.research.rob2Assessments ?? []).map(renderRob2TrafficLightSvg);
  const rob2Assessments = rob2Rendered.map(({ assessmentName, studies }) => ({ assessmentName, studies }));
  const gradeTables = (checkpoint.research.gradeOutcomes ?? []).map(evaluateGradeOutcome);
  const plots = {
    forestPlotSvgs: metaAnalyses.map((m) => ({ analysisName: m.analysisName, svg: renderMetaForestPlotSvg(m) })),
    funnelPlotSvgs: metaAnalyses.map((m) => ({ analysisName: m.analysisName, svg: renderFunnelPlotSvg(m) })),
    kmCurveSvgs: survivalAnalyses.map((s) => ({ analysisName: s.analysisName, svg: renderKmCurveSvg(s) })),
    rocCurveSvgs: rocAnalyses.map((r) => ({ modelName: r.modelName, svg: renderRocCurveSvg(r) })),
    rob2PlotSvgs: rob2Rendered.map(({ assessmentName, svg }) => ({ assessmentName, svg })),
  };
  const multiPaperSynthesis = synthesizeMultiPaperEvidence(paperAnalyses);
  const prisma = checkpoint.research.prismaFlow;
  const prismaConsistent = prisma
    ? prisma.identified - prisma.duplicatesRemoved === prisma.screened
      && prisma.screened - prisma.excludedAtScreening === prisma.fullTextAssessed
      && prisma.fullTextAssessed - prisma.excludedAtFullText === prisma.included
    : undefined;
  const readyForFinalDelivery = checkpoint.issues.every((issue) => issue.status === 'accepted');
  const fingerprint = fnv1aHex(JSON.stringify({
    requestId: checkpoint.requestId,
    revision: checkpoint.revision,
    cohortSummaries,
    binaryOutcomes,
    evidenceAppraisals,
    metaAnalyses,
    diagnosticTests,
    sampleSizePlans,
    paperAnalyses,
    datasetAnalyses,
    survivalAnalyses,
    rocAnalyses,
    logisticModels,
    subgroupInteractions,
    metaDiagnostics,
    reportingAudits,
    coxModels,
    psmAnalyses,
    referenceAudits,
    eValueAnalyses,
    clusterSampleSizes,
    multipleTesting,
    rob2Assessments,
    gradeTables,
    multiPaperSynthesis,
    prismaFlow: prisma ? { ...prisma, consistent: prismaConsistent } : undefined,
    issues: checkpoint.issues,
  }));
  return {
    requestId: checkpoint.requestId,
    revision: checkpoint.revision,
    studyTitle: checkpoint.research.studyTitle,
    researchQuestion: checkpoint.research.researchQuestion ?? '',
    cohortSummaries,
    binaryOutcomes,
    evidenceAppraisals,
    metaAnalyses,
    diagnosticTests,
    sampleSizePlans,
    paperAnalyses,
    datasetAnalyses,
    survivalAnalyses,
    rocAnalyses,
    logisticModels,
    subgroupInteractions,
    metaDiagnostics,
    reportingAudits,
    coxModels,
    psmAnalyses,
    referenceAudits,
    eValueAnalyses,
    clusterSampleSizes,
    multipleTesting,
    rob2Assessments,
    gradeTables,
    plots,
    ...(multiPaperSynthesis ? { multiPaperSynthesis } : {}),
    ...(prisma ? { prismaFlow: { ...prisma, consistent: Boolean(prismaConsistent) } } : {}),
    issues: checkpoint.issues,
    readyForFinalDelivery,
    clinicalAdvice: false,
    disclaimer: MEDICAL_RESEARCH_DISCLAIMER,
    resultFingerprint: fingerprint,
    publications: checkpoint.publications,
  };
}

function buildInitialIssues(result: Omit<MedicalResearchResult, 'issues' | 'readyForFinalDelivery' | 'resultFingerprint' | 'publications'>): MedicalIssue[] {
  const issues: MedicalIssue[] = [];
  for (const cohort of result.cohortSummaries) {
    if (cohort.standardizedMeanDifference !== null && Math.abs(cohort.standardizedMeanDifference) >= 0.2) {
      issues.push({
        id: `smd-${cohort.name}`,
        code: 'BASELINE_IMBALANCE',
        severity: 'warning',
        message: `基线变量「${cohort.name}」组间标准化均数差 |SMD|=${Math.abs(cohort.standardizedMeanDifference)} ≥ 0.2，请确认基线可比性。`,
        status: 'pending',
      });
    }
  }
  for (const study of result.evidenceAppraisals) {
    if (study.riskOfBias === 'high') {
      issues.push({
        id: `bias-${study.studyId}`,
        code: 'HIGH_RISK_OF_BIAS',
        severity: 'warning',
        message: `纳入研究「${study.studyId}」存在高偏倚风险，需人工复核敏感性分析必要性。`,
        status: 'pending',
      });
    }
  }
  for (const meta of result.metaAnalyses) {
    if (meta.heterogeneity.i2Percent >= 50) {
      issues.push({
        id: `meta-i2-${meta.analysisName}`,
        code: 'HIGH_HETEROGENEITY',
        severity: 'warning',
        message: `Meta 分析「${meta.analysisName}」异质性 I²=${meta.heterogeneity.i2Percent}% ≥ 50%，建议优先解释随机效应模型并开展亚组/敏感性分析。`,
        status: 'pending',
      });
    }
  }
  for (const outcome of result.binaryOutcomes) {
    if (outcome.fragilityIndex !== null && outcome.fragilityIndex <= 3) {
      issues.push({
        id: `fragile-${outcome.outcomeName}`,
        code: 'FRAGILE_SIGNIFICANCE',
        severity: 'warning',
        message: `二分类结局「${outcome.outcomeName}」Fisher 精确检验 p=${outcome.fisherPValue}，但 Walsh 脆性指数仅 FI=${outcome.fragilityIndex}（FQ=${outcome.fragilityQuotient}），翻转 ≤3 例事件即丧失统计学意义，请提示读者谨慎解释。`,
        status: 'pending',
      });
    }
  }
  for (const model of result.logisticModels) {
    if (model.epvOverfittingRisk) {
      issues.push({
        id: `epv-${model.modelName}`,
        code: 'LOGISTIC_LOW_EPV',
        severity: 'warning',
        message: `Logistic 回归「${model.modelName}」EPV=${model.eventsPerVariable} < 10，存在过拟合及稀疏数据偏倚风险，建议精简协变量或采用 Firth/Ridge 惩罚回归。`,
        status: 'pending',
      });
    }
  }
  for (const model of result.coxModels) {
    if (model.epvOverfittingRisk) {
      issues.push({
        id: `cox-epv-${model.modelName}`,
        code: 'COX_LOW_EPV',
        severity: 'warning',
        message: `Cox 回归「${model.modelName}」EPV=${model.eventsPerVariable} < 10，存在过拟合风险。`,
        status: 'pending',
      });
    }
  }
  for (const audit of result.referenceAudits) {
    if (audit.issueCount > 0) {
      issues.push({
        id: `ref-audit-mismatch`,
        code: 'REFERENCE_METADATA_MISMATCH',
        severity: 'warning',
        message: `参考文献核真发现 ${audit.issueCount}/${audit.totalClaims} 条存在缺失 PMID、年份或主题不符风险，请人工复核。`,
        status: 'pending',
      });
    }
  }
  if (result.prismaFlow && !result.prismaFlow.consistent) {
    issues.push({
      id: 'prisma-flow-inconsistent',
      code: 'PRISMA_FLOW_INCONSISTENT',
      severity: 'warning',
      message: 'PRISMA 2020 文献筛选流程各阶段数量不守恒（识别-去重=初筛，初筛-排除=全文评估，全文评估-排除=纳入），请核对筛选计数。',
      status: 'pending',
    });
  }
  return issues;
}

export function runMedicalResearchEngine(rawInput: unknown, rawCheckpoint?: unknown) {
  if (!rawInput || typeof rawInput !== 'object' || Array.isArray(rawInput)) {
    throw new Error('医学研究引擎输入必须是对象');
  }
  const input = rawInput as MedicalEngineInput & { __rulepackOverlay?: Record<string, unknown> };
  const ovEnv = input.__rulepackOverlay && typeof input.__rulepackOverlay === 'object' ? input.__rulepackOverlay : undefined;
  const ovPayload = ovEnv && ovEnv.payload && typeof ovEnv.payload === 'object' ? (ovEnv.payload as ReportingChecklistOverlayInput) : undefined;
  const reportingOverlay: ReportingChecklistOverlayInput | undefined = ovEnv
    ? { ...(ovPayload ?? {}), policyVersion: typeof ovEnv.policyVersion === 'string' ? ovEnv.policyVersion : ovPayload?.policyVersion }
    : undefined;
  if (!['run', 'revise', 'review', 'deliver'].includes(input.operation)) {
    throw new Error('operation 必须为 run、revise、review 或 deliver');
  }
  const requestId = String(input.requestId ?? '').trim();
  if (!requestId) throw new Error('requestId 不能为空');
  if (!Number.isSafeInteger(input.revision) || input.revision < 1) {
    throw new Error('revision 必须是正整数');
  }

  let checkpoint: MedicalCheckpoint;
  if (input.operation === 'run') {
    if (rawCheckpoint !== undefined) throw new Error('run 不接受已有检查点');
    const research = validateResearch(input.research);
    const base: MedicalCheckpoint = {
      schemaVersion: 1,
      packId: 'medical-research-cn',
      requestId,
      revision: 1,
      research,
      issues: [],
      deliveryPreparations: [],
      publications: [],
    };
    const preview = materializeResult(base, reportingOverlay);
    base.issues = buildInitialIssues(preview);
    checkpoint = base;
  } else {
    if (!rawCheckpoint || typeof rawCheckpoint !== 'object') {
      throw new Error(`${input.operation} 需要有效的医学研究检查点`);
    }
    checkpoint = JSON.parse(JSON.stringify(rawCheckpoint)) as MedicalCheckpoint;
    if (input.operation === 'revise') {
      if (!String(input.revisionReason ?? '').trim()) throw new Error('revise 必须提供修订理由');
      const research = validateResearch(input.research ?? checkpoint.research);
      checkpoint.revision += 1;
      checkpoint.research = research;
      const preview = materializeResult(checkpoint, reportingOverlay);
      checkpoint.issues = buildInitialIssues(preview);
    } else if (input.operation === 'review') {
      if (input.revision !== checkpoint.revision) {
        throw new Error(`review 必须使用当前 revision=${checkpoint.revision}`);
      }
      if (!input.review || !String(input.review.reviewer ?? '').trim()) {
        throw new Error('review 必须提供复核人');
      }
      for (const decision of input.review.decisions ?? []) {
        const target = checkpoint.issues.find((item) => item.id === decision.issueId);
        if (!target) throw new Error(`未知复核条目：${decision.issueId}`);
        target.status = decision.decision === 'accept' ? 'accepted' : 'rejected';
        target.decisionReason = decision.reason;
        target.reviewer = input.review.reviewer;
        target.decidedAt = input.review.reviewedAt;
      }
    }
  }

  const result = materializeResult(checkpoint, reportingOverlay);
  if (input.operation === 'deliver') {
    const mode = input.delivery?.mode ?? 'draft';
    const generationId = String(input.delivery?.generationId ?? '').trim();
    if (!generationId) throw new Error('deliver 必须提供 generationId');
    if (mode === 'final' && !result.readyForFinalDelivery) {
      throw new Error('存在未复核通过的基线失衡或高偏倚风险提示，当前仅允许生成草稿');
    }
    if (mode === 'final' && input.expectedFingerprint !== result.resultFingerprint) {
      throw new Error('final 交付必须提供匹配最新结果的 expectedFingerprint');
    }
    if (input.action === 'record-publication') {
      checkpoint.publications.push({ generationId, mode, artifacts: [] });
      checkpoint.deliveryPreparations = [];
      return { output: { result }, checkpoint, warnings: [MEDICAL_RESEARCH_DISCLAIMER] };
    }
    const delivery = prepareMedicalDelivery(result, generationId, mode);
    checkpoint.deliveryPreparations = [{ generationId, mode }];
    return { output: { result, delivery }, checkpoint, warnings: [MEDICAL_RESEARCH_DISCLAIMER] };
  }

  return { output: { result }, checkpoint, warnings: [MEDICAL_RESEARCH_DISCLAIMER] };
}

(globalThis as Record<string, unknown>).run = runMedicalResearchEngine;
