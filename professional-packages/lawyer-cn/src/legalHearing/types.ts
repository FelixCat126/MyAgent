import type { LegalMatterContext, LegalSourceRef, MatterContradiction } from '../legalIntake/types';
import type { CaseAnalysis, ElementSupport, EvidenceItem, EvidenceKind, LegalAuthority, LegalFactStatus, LossLine, LossScenario } from '../legalPro/types';
import type { CaseLawMatch, CaseLawSearchResult, ExcludedCase } from '../legalCaseLaw/types';

export type HearingSide = 'claimant' | 'respondent';
export type HearingArtifactKind = 'evidence' | 'authority' | 'case-law' | 'excluded-case-law';
export type HearingArtifactStatus = 'verified' | 'needs-review' | 'unofficial' | 'invalid' | 'excluded';

/** A source retained for the internal hearing package and its appendix. */
export interface HearingArtifactSource {
  id: string;
  kind: HearingArtifactKind;
  label: string;
  status: HearingArtifactStatus;
  sourceRefs: LegalSourceRef[];
  evidenceIds: string[];
  note: string;
  authority?: LegalAuthority;
  caseLaw?: CaseLawMatch;
  excludedCaseLaw?: ExcludedCase;
}

export interface HearingParty {
  side: HearingSide;
  litigationRole: '原告' | '被告';
  contractRole?: '买方' | '卖方';
  name: string;
  status: 'sourced' | 'missing' | 'conflict' | 'needs-review';
  sourceRefs: LegalSourceRef[];
}

export interface HearingFact {
  id: string;
  text: string;
  status: 'reviewed-material' | 'alleged' | 'inferred' | 'unknown';
  sourceRefs: LegalSourceRef[];
  evidenceIds: string[];
  reviewNote?: string;
}

export interface HearingContradiction extends MatterContradiction {
  status: 'unresolved' | 'resolved';
  resolution?: string;
}

export interface HearingBurden {
  id: string;
  pathId: string;
  elementId: string;
  side: HearingSide;
  holder: string;
  requirement: string;
  rule: string;
  factsToProve: string[];
  status: ElementSupport;
  evidenceIds: string[];
  missingEvidenceIds: string[];
  sourceRefs: LegalSourceRef[];
}

export interface HearingEvidenceStep {
  order: number;
  evidenceId: string;
  factId: string;
  kind: EvidenceKind;
  status: LegalFactStatus;
  purpose: string;
  presentation: string;
  useBy: HearingSide[];
  reviewNotes: string[];
  sourceRefs: LegalSourceRef[];
}

export interface HearingExaminationPoint {
  id: string;
  evidenceId: string;
  authenticity: string;
  relevance: string;
  legality: string;
  probativeValue: string;
  questions: string[];
  sourceRefs: LegalSourceRef[];
}

export interface HearingRebuttalResponse {
  id: string;
  trigger: string;
  claimantResponse: string;
  respondentResponse: string;
  evidenceIds: string[];
  sourceRefs: LegalSourceRef[];
}

export interface HearingQaIssue {
  id: string;
  question: string;
  claimantAnswer: string;
  respondentAnswer: string;
  evidenceIds: string[];
  sourceRefs: LegalSourceRef[];
  reviewNote: string;
}

export interface HearingAlternativePosition {
  id: string;
  side: HearingSide;
  trigger: string;
  position: string;
  evidenceIds: string[];
  sourceRefs: LegalSourceRef[];
}

export interface HearingIssuePlan {
  id: string;
  question: string;
  strongestPositions: Record<HearingSide, string>;
  burdens: HearingBurden[];
  evidenceOrder: HearingEvidenceStep[];
  crossExamination: HearingExaminationPoint[];
  rebuttalResponses: HearingRebuttalResponse[];
  judgeQuestions: HearingQaIssue[];
  supplementalMaterials: string[];
  alternativePositions: HearingAlternativePosition[];
  unknowns: string[];
  sourceRefs: LegalSourceRef[];
}

export interface HearingAmountScenario {
  id: LossScenario['id'];
  name: string;
  total: string;
  lines: LossLine[];
  evidenceIds: string[];
  sourceRefs: LegalSourceRef[];
  caution: string;
}

export interface HearingAmountPlan {
  currency: string;
  formula: string;
  /** Kept for compatibility; selectedTotal is the current pleading/delivery amount. */
  expectedTotal?: string;
  selectedScenarioId?: LossScenario['id'];
  selectedTotal?: string;
  scenarios: HearingAmountScenario[];
  warnings: string[];
  evidenceIds: string[];
  sourceRefs: LegalSourceRef[];
}

export interface HearingPlan {
  schemaVersion: 1;
  matterId: string;
  title: string;
  causeOfAction: LegalMatterContext['causeOfAction'];
  documentStatus: 'internal-working-draft';
  parties: Record<HearingSide, HearingParty>;
  facts: HearingFact[];
  issues: HearingIssuePlan[];
  evidence: EvidenceItem[];
  authorities: LegalAuthority[];
  caseLaw: CaseLawMatch[];
  excludedCaseLaw: ExcludedCase[];
  amounts: HearingAmountPlan;
  contradictions: HearingContradiction[];
  missingItems: string[];
  warnings: string[];
  sources: HearingArtifactSource[];
  disclaimer: string;
}

export interface HearingSpeechIssue {
  issueId: string;
  question: string;
  position: string;
  opposingPosition: string;
  burdens: HearingBurden[];
  evidenceOrder: HearingEvidenceStep[];
  crossExamination: HearingExaminationPoint[];
  rebuttalResponses: HearingRebuttalResponse[];
  judgeQuestions: HearingQaIssue[];
  supplementalMaterials: string[];
  alternativePositions: HearingAlternativePosition[];
  sourceRefs: LegalSourceRef[];
}

export interface HearingSpeech {
  schemaVersion: 1;
  matterId: string;
  side: HearingSide;
  title: string;
  party: HearingParty;
  documentStatus: 'internal-working-draft';
  opening: string;
  issues: HearingSpeechIssue[];
  amountStatement: string;
  closing: string;
  reviewNotes: string[];
  sources: HearingArtifactSource[];
  disclaimer: string;
}

export type HearingValidationCode =
  | 'unsourced-fact'
  | 'unverified-fact-asserted'
  | 'court-finding-asserted'
  | 'invalid-evidence-id'
  | 'unresolved-contradiction'
  | 'unofficial-authority'
  | 'unverified-authority'
  | 'invalid-authority'
  | 'authority-outside-appendix'
  | 'amount-invalid'
  | 'amount-mismatch'
  | 'unsupported-amount'
  | 'party-role-conflict'
  | 'speech-position-mismatch'
  | 'criminal-role-in-civil-package'
  | 'placeholder-review';

export interface HearingValidationIssue {
  code: HearingValidationCode;
  message: string;
  severity: 'error' | 'review';
  issueId?: string;
  side?: HearingSide;
  sourceId?: string;
}

/** Compile-time documentation of the deterministic module's accepted upstream inputs. */
export type HearingPlanInput = readonly [LegalMatterContext, CaseAnalysis, CaseLawSearchResult?];
