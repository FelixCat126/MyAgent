import type { SemanticDiffResult } from '../semanticDiff/types';

export type LegalFactStatus = 'alleged' | 'verified' | 'inferred' | 'reviewed';
export type EvidenceKind = 'original' | 'copy' | 'recording' | 'electronic';
export type EvidenceSupport = 'direct' | 'corroborating' | 'weak';

export interface LegalSource {
  path: string;
  ref: string;
  excerpt: string;
  url?: string;
}

export interface EvidenceItem {
  id: string;
  factId: string;
  kind: EvidenceKind;
  source: LegalSource;
  status: LegalFactStatus;
  support: EvidenceSupport;
  formedAt?: string;
  acquiredAt?: string;
  purpose?: string;
  authenticity?: 'verified' | 'unverified';
  legality?: 'clear' | 'review';
  fileHash?: string;
  transcriptVersion?: string;
  speakerConfidence?: number;
  editHistory?: Array<{ at: string; author: string; note: string }>;
}

export interface LegalElement {
  id: string;
  title: string;
  rule: string;
  burdenHolder: string;
  factsToProve: string[];
  requiredEvidenceIds: string[];
  counterEvidenceIds?: string[];
}

export interface ClaimPath {
  id: string;
  name: string;
  party: 'claimant' | 'respondent';
  position: string;
  elements: LegalElement[];
}

export interface CaseIssue {
  id: string;
  question: string;
  positions: { claimant: string; respondent: string };
  relatedFactIds: string[];
  paths: ClaimPath[];
}

export type ElementSupport = 'supported' | 'partially-supported' | 'unsupported' | 'needs-review';

export interface EvidenceIssue {
  code: 'missing-source' | 'unverified-source' | 'copy-requires-original' | 'recording-hash-missing' | 'recording-version-missing' | 'speaker-confidence-low' | 'edit-history-missing' | 'weak-relevance' | 'legality-review';
  message: string;
  evidenceId: string;
}

export interface ElementAssessment extends LegalElement {
  status: ElementSupport;
  supportingEvidenceIds: string[];
  missingEvidenceIds: string[];
  counterEvidenceIds: string[];
  explanation: string;
}

export interface PathAssessment extends Omit<ClaimPath, 'elements'> {
  elements: ElementAssessment[];
  status: ElementSupport;
}

export interface EvidenceGap {
  id: string;
  kind: 'missing-evidence' | 'source-verification' | 'rebuttal' | 'recording';
  message: string;
  evidenceIds: string[];
}

export interface CaseAnalysis {
  issues: Array<Omit<CaseIssue, 'paths'> & { paths: PathAssessment[] }>;
  evidenceIssues: EvidenceIssue[];
  gaps: EvidenceGap[];
  disclaimer: string;
}

export type LossItemKind = 'principal' | 'interest' | 'penalty' | 'repair' | 'price-reduction' | 'legal-cost' | 'lost-profit' | 'avoided-cost' | 'recovery';

export interface LossItem {
  id: string;
  label: string;
  kind: LossItemKind;
  amount: string;
  evidenceIds: string[];
  explanation: string;
  expectedFactor?: string;
  conservativeFactor?: string;
}

export interface LossInput {
  currency: string;
  items: LossItem[];
  interest?: { principal: string; annualRate: string; start: string; end: string };
}

export interface LossLine {
  label: string;
  formula: string;
  amount: string;
}

export interface LossScenario {
  id: 'best' | 'expected' | 'conservative';
  name: string;
  total: string;
  lines: LossLine[];
}

export interface LossResult {
  currency: string;
  total: string;
  formula: string;
  scenarios: LossScenario[];
  warnings: string[];
}

/** User-supplied claim selection. Arithmetic remains exclusively in calculateLoss. */
export interface LegalLossClaimInput {
  input: LossInput;
  scenarioId: LossScenario['id'];
  reason: string;
}

export interface DeadlineInput {
  id: string;
  label: string;
  start: string;
  offsetDays: number;
  mode: 'calendar' | 'workday';
  holidays?: string[];
  extensionDays?: number;
}

export interface DeadlineResult {
  id: string;
  label: string;
  dueDate: string;
  explanation: string;
  confirmed: false;
}

export type AuthorityStatus = 'official-pending' | 'official-verified' | 'unofficial' | 'invalid';

export interface LegalAuthority {
  id: string;
  law: string;
  article: string;
  quotedText: string;
  sourceUri: string;
  effectiveDate: string;
  repealed?: boolean;
  kind: 'statute' | 'judicial-view' | 'reference-case' | 'analysis';
  status: AuthorityStatus;
  checkedAt?: number;
  contentHash?: string;
  error?: string;
}

export interface PlaybookCheck {
  id: string;
  title: string;
  focus: string;
  risk: 'low' | 'medium' | 'high';
  keywords: string[];
  evidencePrompt: string;
}

export interface ContractPlaybook {
  id: string;
  name: string;
  description: string;
  checks: PlaybookCheck[];
}

export interface PlaybookAssessmentItem extends PlaybookCheck {
  changeIds: string[];
  excerpts: string[];
}

export interface PlaybookAssessment {
  playbook: ContractPlaybook;
  items: PlaybookAssessmentItem[];
  warnings: string[];
}

export type LegalDocumentKind = 'civil-complaint' | 'defense' | 'agency-statement' | 'evidence-list' | 'cross-examination' | 'preservation' | 'investigation' | 'memo';

export interface DraftInput {
  matterName: string;
  claimant: string;
  respondent: string;
  court?: string;
  kind: LegalDocumentKind;
  issues: CaseIssue[];
  evidence: EvidenceItem[];
  loss?: LossResult;
  authorities?: LegalAuthority[];
  claimedAmount?: string;
  lossScenarioId?: LossScenario['id'];
}

export interface DraftIssue {
  code: 'missing-party' | 'missing-court' | 'amount-mismatch' | 'invalid-authority' | 'unverified-authority' | 'missing-evidence-source' | 'unverified-fact' | 'placeholder-review' | 'unsupported-amount';
  message: string;
  severity: 'error' | 'review';
}

export interface LegalDraft {
  id: string;
  kind: LegalDocumentKind;
  title: string;
  content: string;
  issues: DraftIssue[];
}

export interface LegalWorkPackage {
  draft: LegalDraft;
  json: string;
  markdown: string;
}

export type { SemanticDiffResult };

export interface LegalProAPI {
  legalProAnalyze(input: { issues: CaseIssue[]; evidence: EvidenceItem[] }): Promise<{ ok: boolean; analysis?: CaseAnalysis; error?: string }>;
  legalProCalculateLoss(input: LossInput): Promise<{ ok: boolean; result?: LossResult; error?: string }>;
  legalProDeadline(input: DeadlineInput): Promise<{ ok: boolean; result?: DeadlineResult; error?: string }>;
  legalProPlaybook(input: { playbookId: string; diff: SemanticDiffResult }): Promise<{ ok: boolean; assessment?: PlaybookAssessment; error?: string }>;
  legalProVerifyAuthority(input: LegalAuthority): Promise<{ ok: boolean; authority?: LegalAuthority; error?: string }>;
  legalProDraft(input: DraftInput): Promise<{ ok: boolean; work?: LegalWorkPackage; error?: string }>;
  legalProExportDocx(input: DraftInput & { outputPath?: string }): Promise<{ ok: boolean; path?: string; canceled?: boolean; error?: string }>;
}
