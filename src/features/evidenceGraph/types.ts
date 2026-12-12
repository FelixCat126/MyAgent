import type { WebResearchReport } from '../research/types';
import type { InvestigationReport } from '../investigation/report';
import type { SemanticDiffResult } from '../semanticDiff/types';
import type { MeetingActionItem, MeetingTurn } from '../meeting/transcript';

export type EvidenceBundleKind = 'research' | 'investigation' | 'semantic-diff' | 'meeting';
export type EvidenceOrigin = 'web' | 'document' | 'audio' | 'transcript';
export type EvidenceRelation = 'support' | 'contradict' | 'context';
export type EvidenceClaimKind = 'finding' | 'fact' | 'change' | 'issue' | 'transcript' | 'action';
export type CoverageStatus = 'missing' | 'partial' | 'incomplete';
export type ConflictKind = 'contradiction' | 'version-change';
export type CitationStatus = 'valid' | 'invalid' | 'missing';

/**
 * Unified, serializable source location. Paths and URLs come only from captured
 * source inventories; a citation is valid only when a usable locator is present.
 * Lines/pages are one-based and media timestamps are seconds from the start.
 */
export interface SourceAnchor {
  path?: string;
  url?: string;
  page?: number;
  line?: number;
  endLine?: number;
  sheet?: string;
  cell?: string;
  segmentId?: string;
  side?: 'left' | 'right';
  start?: number;
  end?: number;
  selector?: string;
  screenshotPath?: string;
  domPath?: string;
  textPath?: string;
  excerpt?: string;
}

export interface EvidenceSource {
  id: string;
  dedupeKey: string;
  bundleIds: string[];
  matterId?: string;
  origin: EvidenceOrigin;
  ref: string;
  refs: string[];
  title: string;
  anchor: SourceAnchor;
  capturedAt?: number;
  contentHash?: string;
  version?: string;
}

export interface EvidenceClaim {
  id: string;
  bundleId: string;
  matterId?: string;
  kind: EvidenceClaimKind;
  text: string;
  topic?: string;
  createdAt?: number;
  occurredAt?: number;
  version?: string;
  citationStatus: CitationStatus;
}

export interface ClaimSourceEdge {
  id: string;
  claimId: string;
  sourceId: string;
  bundleId: string;
  matterId?: string;
  relation: EvidenceRelation;
  anchor: SourceAnchor;
}

export interface CoverageGap {
  id: string;
  bundleId: string;
  matterId?: string;
  status: CoverageStatus;
  subject: string;
  reason: string;
  claimIds: string[];
}

export interface EvidenceConflict {
  id: string;
  bundleId: string;
  matterId?: string;
  kind: ConflictKind;
  description: string;
  claimIds: string[];
  sourceIds: string[];
}

export type InvalidCitationReason =
  | 'unknown-ref'
  | 'missing-ref'
  | 'invalid-source'
  | 'invalid-anchor'
  | 'excerpt-not-found'
  | 'dangling-source';

export interface InvalidCitation {
  id: string;
  bundleId: string;
  matterId?: string;
  claimId?: string;
  claimText: string;
  reference: string;
  reason: InvalidCitationReason;
  detail: string;
}

export interface EvidenceBundle {
  id: string;
  kind: EvidenceBundleKind;
  matterId?: string;
  title: string;
  createdAt: number;
  sources: EvidenceSource[];
  claims: EvidenceClaim[];
  edges: ClaimSourceEdge[];
  coverage: CoverageGap[];
  conflicts: EvidenceConflict[];
  invalidCitations: InvalidCitation[];
  warnings: string[];
}

export interface EvidenceGraphSummary {
  bundles: number;
  sources: number;
  claims: number;
  validClaims: number;
  invalidClaims: number;
  edges: number;
  coverageGaps: number;
  conflicts: number;
  invalidCitations: number;
}

export interface EvidenceGraph {
  /** Undefined means all matters, including unscoped evidence. */
  matterId?: string;
  bundleIds: string[];
  sources: EvidenceSource[];
  claims: EvidenceClaim[];
  edges: ClaimSourceEdge[];
  coverage: CoverageGap[];
  conflicts: EvidenceConflict[];
  invalidCitations: InvalidCitation[];
  summary: EvidenceGraphSummary;
}

export interface MeetingEvidenceReport {
  id?: string;
  audioPath: string;
  turns: MeetingTurn[];
  actions?: MeetingActionItem[];
  createdAt?: number;
  recordedAt?: number;
  title?: string;
}

export interface EvidenceRegistrationOptions {
  matterId?: string;
  bundleId?: string;
}

export type EvidenceRegistration =
  | ({ kind: 'research'; report: WebResearchReport } & EvidenceRegistrationOptions)
  | ({ kind: 'investigation'; report: InvestigationReport } & EvidenceRegistrationOptions)
  | ({ kind: 'semantic-diff'; report: SemanticDiffResult } & EvidenceRegistrationOptions)
  | ({ kind: 'meeting'; report: MeetingEvidenceReport } & EvidenceRegistrationOptions);

/** Raw reports are accepted to keep host integration a one-call operation. */
export type EvidenceBundleInput =
  | EvidenceBundle
  | EvidenceRegistration
  | WebResearchReport
  | InvestigationReport
  | SemanticDiffResult
  | MeetingEvidenceReport;

export interface EvidenceRuntimeResearch {
  taskId: string;
  matterId?: string;
  report: WebResearchReport;
}
