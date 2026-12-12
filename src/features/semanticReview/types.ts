import type { ModelConfig } from '../../types/model';
import type { DocumentSide, SemanticDiffResult, SemanticDocument } from '../semanticDiff/types';

export const SEMANTIC_REVIEW_SUGGESTION_KINDS = [
  'paraphrase',
  'subject-alias',
  'responsibility-transfer',
  'responsibility-strength',
  'amount-basis',
  'date-expression',
] as const;

export type SemanticReviewSuggestionKind = (typeof SEMANTIC_REVIEW_SUGGESTION_KINDS)[number];
export type SemanticReviewStatus = 'pending' | 'accepted' | 'rejected';
export type SemanticReviewSource = 'deterministic' | 'model';

export interface HybridSemanticInput {
  diff: SemanticDiffResult;
  left: SemanticDocument;
  right: SemanticDocument;
}

export interface SemanticReviewCitation {
  side: DocumentSide;
  /** Verbatim, non-empty source text. Surrounding whitespace is not significant. */
  excerpt: string;
  /** Optional source disambiguation; it must belong to the cited side. */
  path?: string;
}

export interface SemanticReviewCandidate {
  kind: SemanticReviewSuggestionKind;
  title: string;
  rationale: string;
  clauseId: string;
  changeId: string;
  citations: SemanticReviewCitation[];
  confidence?: number;
  source?: SemanticReviewSource;
}

export interface SemanticReviewSuggestion extends SemanticReviewCandidate {
  id: string;
  source: SemanticReviewSource;
  /** Always pending on creation, irrespective of model output. */
  status: SemanticReviewStatus;
  note: string;
  reviewedAt?: number;
}

export interface SemanticReviewModelIdentity {
  id: string;
  name: string;
  provider: ModelConfig['provider'];
  isLocal: boolean;
}

export interface SemanticReviewAuditEvent {
  at: number;
  action: 'created' | 'accepted' | 'rejected';
  suggestionId?: string;
  note?: string;
}

export interface HybridSemanticReview {
  version: 1;
  id: string;
  createdAt: number;
  leftPath: string;
  rightPath: string;
  model?: SemanticReviewModelIdentity;
  suggestions: SemanticReviewSuggestion[];
  droppedSuggestions: number;
  droppedCitations: number;
  warnings: string[];
  audit: SemanticReviewAuditEvent[];
}

export interface SemanticReviewRunRequest extends HybridSemanticInput {
  /** No model is selected implicitly. Omit for deterministic-only review. */
  model?: ModelConfig;
}

export interface SemanticReviewDecisionRequest {
  reviewId: string;
  suggestionId: string;
  status: Exclude<SemanticReviewStatus, 'pending'>;
  note?: string;
}

export type SemanticReviewResponse =
  | { ok: true; review: HybridSemanticReview }
  | { ok: false; error: string };

export type SemanticReviewExportResponse =
  | { ok: true; path: string }
  | { ok: false; canceled?: boolean; error?: string };

export interface SemanticReviewAPI {
  semanticReviewRun(arg: SemanticReviewRunRequest): Promise<SemanticReviewResponse>;
  semanticReviewGet(reviewId: string): Promise<SemanticReviewResponse>;
  semanticReviewDecide(arg: SemanticReviewDecisionRequest): Promise<SemanticReviewResponse>;
  semanticReviewExport(arg: { reviewId: string; format?: 'md' | 'json' }): Promise<SemanticReviewExportResponse>;
}

export const SEMANTIC_REVIEW_IPC_CHANNELS = {
  run: 'semantic-review:run',
  get: 'semantic-review:get',
  decide: 'semantic-review:decide',
  export: 'semantic-review:export',
} as const;
