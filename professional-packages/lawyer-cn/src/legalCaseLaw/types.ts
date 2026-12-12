import type { LegalMatterContext } from '../legalIntake/types';

export type CaseLawKind = 'guiding' | 'gazette' | 'typical' | 'judgment';

export interface CaseLawDocument {
  id: string;
  kind: CaseLawKind;
  title: string;
  caseNumber?: string;
  docket?: string;
  causeOfAction: string;
  court: string;
  publishedAt?: string;
  decisionAt?: string;
  officialUrl: string;
  contentHash: string;
  capturedAt: number;
  sourceVerified: boolean;
  verificationError?: string;
  fullText: string;
  sections: {
    headnotes: string[];
    facts: string[];
    reasoning: string[];
    disposition: string[];
  };
  transactionType: string;
  concepts: string[];
  issues: string[];
  snapshotPaths?: { text?: string; dom?: string; screenshot?: string };
  extraction?: { startMarker: string; endMarker?: string; sectionStyle: 'guiding' | 'typical' };
}

export interface CaseLawIndex {
  schemaVersion: 1;
  libraryVersion: string;
  updatedAt: number;
  sources: Array<{ id: string; name: string; officialUrl: string; kind: CaseLawKind | 'index'; verifiedAt: number }>;
  cases: CaseLawDocument[];
}

export interface CaseResearchProfile {
  matterId: string;
  fingerprint: string;
  causeOfAction: string;
  transactionType: string;
  issues: string[];
  claims: string[];
  defenses: string[];
  facts: string[];
  authorities: string[];
  concepts: string[];
}

export interface CaseLawScoreBreakdown {
  lexical: number;
  cause: number;
  issues: number;
  facts: number;
  authorities: number;
  transaction: number;
  penalty: number;
  total: number;
}

export interface CaseLawExcerpt {
  section: 'headnotes' | 'facts' | 'reasoning' | 'disposition';
  text: string;
  concepts: string[];
}

export interface CaseLawMatch {
  case: CaseLawDocument;
  score: CaseLawScoreBreakdown;
  sharedConcepts: string[];
  unknownFacts: string[];
  materialDifferences: string[];
  excerpts: CaseLawExcerpt[];
  ruleCandidates: string[];
  cautions: string[];
}

export interface ExcludedCase {
  case: CaseLawDocument;
  score: number;
  reason: string;
}

export interface CaseLawSearchResult {
  profile: CaseResearchProfile;
  libraryVersion: string;
  searchedAt: number;
  guidingCases: CaseLawMatch[];
  extendedCases: CaseLawMatch[];
  excluded: ExcludedCase[];
  warnings: string[];
  argumentMatrix: import('./argumentMatrix').ArgumentMatrixEntry[];
}

export interface CaseLawReportArtifact {
  name: string;
  path: string;
  type: string;
  size: number;
}

export interface CaseLawAPI {
  legalCaseLawSearch(input: { matter: LegalMatterContext; sessionId: string; userMessageId: string }): Promise<{ ok: boolean; result?: CaseLawSearchResult; error?: string }>;
  legalCaseLawRefresh(): Promise<{ ok: boolean; index?: CaseLawIndex; warnings: string[]; error?: string }>;
}
