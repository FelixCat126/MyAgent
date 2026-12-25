import type { MedicalDatasetAnalysisResult, MedicalDatasetInput } from './dataParser';
import type { DiagnosticTestInput, DiagnosticTestSummary } from './diagnostic';
import type { MultiPaperSynthesisResult } from './evidenceSynthesis';
import type { MetaAdvancedDiagnosticsResult } from './metaAdvanced';
import type { MetaAnalysisInput, MetaAnalysisResult } from './metaAnalysis';
import type { MedicalPaperAnalysisResult, MedicalPaperInput } from './paperAnalysis';
import type { CoxRegressionInput, CoxRegressionResult, PsmInput, PsmResult } from './causalAndSurvivalPro';
import type { ReferenceAuditInput, ReferenceAuditResult } from './referenceVerifier';
import type { ClusterSampleSizeInput, ClusterSampleSizeResult, EValueInput, EValueResult, MultipleTestingInput, MultipleTestingResult } from './epidemiologyCeiling';
import type { GradeOutcomeInput, GradeOutcomeResult, Rob2AssessmentInput, Rob2StudyResult } from './rob2AndGrade';
import type { ReportingAuditInput, ReportingAuditResult } from './reportingChecklist';
import type {
  LogisticRegressionInput,
  LogisticRegressionResult,
  SubgroupInteractionInput,
  SubgroupInteractionResult,
} from './regressionAndSubgroup';
import type { RocAnalysisInput, RocAnalysisResult } from './rocAnalysis';
import type { SampleSizeInput, SampleSizeResult } from './sampleSize';
import type { SurvivalAnalysisInput, SurvivalAnalysisResult } from './survivalAnalysis';

export type MedicalOperation = 'run' | 'revise' | 'review' | 'deliver';

export interface PrismaFlowInput {
  identified: number;
  duplicatesRemoved: number;
  screened: number;
  excludedAtScreening: number;
  fullTextAssessed: number;
  excludedAtFullText: number;
  included: number;
}

export interface CohortVariableInput {
  name: string;
  unit?: string;
  treatmentValues: number[];
  controlValues: number[];
}

export interface BinaryOutcomeInput {
  outcomeName: string;
  treatmentEvents: number;
  treatmentTotal: number;
  controlEvents: number;
  controlTotal: number;
}

export interface EvidenceAppraisalInput {
  studyId: string;
  design: 'rct' | 'cohort' | 'case-control' | 'meta-analysis' | 'other';
  sampleSize: number;
  riskOfBias: 'low' | 'moderate' | 'high' | 'unclear';
  inconsistency?: 'none' | 'serious' | 'very-serious';
  indirectness?: 'none' | 'serious';
  imprecision?: 'none' | 'serious';
  notes?: string;
}

export interface MedicalResearchRequest {
  studyTitle: string;
  researchQuestion?: string;
  cohortVariables?: CohortVariableInput[];
  binaryOutcomes?: BinaryOutcomeInput[];
  evidenceAppraisals?: EvidenceAppraisalInput[];
  metaAnalyses?: MetaAnalysisInput[];
  diagnosticTests?: DiagnosticTestInput[];
  sampleSizePlans?: SampleSizeInput[];
  prismaFlow?: PrismaFlowInput;
  papers?: MedicalPaperInput[];
  datasets?: MedicalDatasetInput[];
  survivalAnalyses?: SurvivalAnalysisInput[];
  rocAnalyses?: RocAnalysisInput[];
  logisticModels?: LogisticRegressionInput[];
  subgroupInteractions?: SubgroupInteractionInput[];
  reportingChecklists?: ReportingAuditInput[];
  coxModels?: CoxRegressionInput[];
  psmAnalyses?: PsmInput[];
  referenceAudits?: ReferenceAuditInput[];
  eValueAnalyses?: EValueInput[];
  clusterSampleSizes?: ClusterSampleSizeInput[];
  multipleTesting?: MultipleTestingInput[];
  rob2Assessments?: Rob2AssessmentInput[];
  gradeOutcomes?: GradeOutcomeInput[];
}

export interface CohortVariableSummary {
  name: string;
  unit: string;
  treatmentN: number;
  controlN: number;
  treatmentMean: number;
  treatmentSd: number;
  treatmentMedian: number;
  treatmentIqr: number;
  controlMean: number;
  controlSd: number;
  controlMedian: number;
  controlIqr: number;
  standardizedMeanDifference: number | null;
}

export interface BinaryOutcomeSummary {
  outcomeName: string;
  treatmentRisk: number;
  controlRisk: number;
  riskRatio: number | null;
  riskRatioCi95: [number, number] | null;
  oddsRatio: number | null;
  oddsRatioCi95: [number, number] | null;
  riskDifference: number;
  nnt: number | null;
  /** 双侧 Fisher 精确检验 p 值（小样本与零单元格稳健） */
  fisherPValue: number;
  /** Walsh 脆性指数：将低事件组结果翻转至 Fisher p ≥ 0.05 所需最少事件数（仅原始 p < 0.05 时计算） */
  fragilityIndex: number | null;
  /** 脆性商 FQ = FI / 总样本量 */
  fragilityQuotient: number | null;
}

export interface EvidenceAppraisalSummary {
  studyId: string;
  design: EvidenceAppraisalInput['design'];
  sampleSize: number;
  riskOfBias: EvidenceAppraisalInput['riskOfBias'];
  gradeCertainty: 'high' | 'moderate' | 'low' | 'very-low';
  notes: string;
}

export interface MedicalIssue {
  id: string;
  code: string;
  severity: 'info' | 'warning' | 'blocking';
  message: string;
  status: 'pending' | 'accepted' | 'rejected';
  decisionReason?: string;
  reviewer?: string;
  decidedAt?: number;
}

export interface MedicalReviewInput {
  reviewer: string;
  reviewedAt: number;
  decisions: Array<{
    issueId: string;
    decision: 'accept' | 'reject';
    reason: string;
  }>;
}

export interface MedicalEngineInput {
  operation: MedicalOperation;
  action?: string;
  requestId: string;
  revision: number;
  revisionReason?: string;
  research?: MedicalResearchRequest;
  review?: MedicalReviewInput;
  delivery?: {
    mode?: 'draft' | 'final';
    generationId: string;
  };
  expectedFingerprint?: string;
  sources?: Array<{ id?: string; path?: string; name?: string }>;
}

export interface MedicalResearchResult {
  requestId: string;
  revision: number;
  studyTitle: string;
  researchQuestion: string;
  cohortSummaries: CohortVariableSummary[];
  binaryOutcomes: BinaryOutcomeSummary[];
  evidenceAppraisals: EvidenceAppraisalSummary[];
  metaAnalyses: MetaAnalysisResult[];
  diagnosticTests: DiagnosticTestSummary[];
  sampleSizePlans: SampleSizeResult[];
  prismaFlow?: PrismaFlowInput & { consistent: boolean };
  paperAnalyses: MedicalPaperAnalysisResult[];
  datasetAnalyses: MedicalDatasetAnalysisResult[];
  survivalAnalyses: SurvivalAnalysisResult[];
  rocAnalyses: RocAnalysisResult[];
  logisticModels: LogisticRegressionResult[];
  subgroupInteractions: SubgroupInteractionResult[];
  metaDiagnostics: MetaAdvancedDiagnosticsResult[];
  reportingAudits: ReportingAuditResult[];
  coxModels: CoxRegressionResult[];
  psmAnalyses: PsmResult[];
  referenceAudits: ReferenceAuditResult[];
  eValueAnalyses: EValueResult[];
  clusterSampleSizes: ClusterSampleSizeResult[];
  multipleTesting: MultipleTestingResult[];
  rob2Assessments: Array<{ assessmentName: string; studies: Rob2StudyResult[] }>;
  gradeTables: GradeOutcomeResult[];
  plots: {
    forestPlotSvgs: Array<{ analysisName: string; svg: string }>;
    funnelPlotSvgs: Array<{ analysisName: string; svg: string }>;
    kmCurveSvgs: Array<{ analysisName: string; svg: string }>;
    rocCurveSvgs: Array<{ modelName: string; svg: string }>;
    rob2PlotSvgs: Array<{ assessmentName: string; svg: string }>;
  };
  multiPaperSynthesis?: MultiPaperSynthesisResult;
  issues: MedicalIssue[];
  readyForFinalDelivery: boolean;
  clinicalAdvice: false;
  disclaimer: string;
  resultFingerprint: string;
  publications: Array<{
    generationId: string;
    mode: 'draft' | 'final';
    artifacts: unknown[];
  }>;
}

export interface MedicalCheckpoint {
  schemaVersion: 1;
  packId: 'medical-research-cn';
  requestId: string;
  revision: number;
  research: MedicalResearchRequest;
  issues: MedicalIssue[];
  deliveryPreparations: Array<{ generationId: string; mode: 'draft' | 'final' }>;
  publications: MedicalResearchResult['publications'];
}
