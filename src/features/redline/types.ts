import type {
  ChangeType,
  SemanticCategory,
  SemanticDiffResult,
  SemanticDocument,
  SourceAnchor,
  SourcedValue,
} from '../semanticDiff/types';

export const REDLINE_MIN_VERSIONS = 2;
export const REDLINE_MAX_VERSIONS = 8;
export const VISUAL_REDLINE_DISCLAIMER =
  '视觉红线：删除内容使用红色删除线，插入内容使用蓝色下划线；这不是 Word 修订标记（tracked changes），不会自动接受或拒绝任何变化。';

export interface RedlineVersion {
  id: string;
  /** Zero-based position in the user-supplied version order. */
  index: number;
  label: string;
  name: string;
  path: string;
}

export type RedlineChangeKind = 'clause' | 'semantic' | 'table-cell' | 'file';

export interface RedlineReversion {
  changeId: string;
  key: string;
  /** Version which contained the earlier value. */
  earlierVersionIndex: number;
  /** Version in which that earlier value was restored. */
  restoredVersionIndex: number;
  earlierValue: SourcedValue;
  restoredValue: SourcedValue;
  /** The immediately preceding value, when one exists. */
  intermediateValue?: SourcedValue;
}

export interface RedlineChange {
  /** Stable for an unchanged ordered input and suitable for persisting human decisions. */
  id: string;
  /** Semantic diff item id, namespaced by its adjacent comparison. */
  sourceChangeId: string;
  comparisonId: string;
  fromVersionIndex: number;
  toVersionIndex: number;
  kind: RedlineChangeKind;
  /** Logical clause/field/location key used across adjacent comparisons. */
  key: string;
  label: string;
  changeType: ChangeType;
  category?: SemanticCategory;
  field?: string;
  clauseId?: string;
  clauseKey?: string;
  clauseNumber?: string;
  clauseTitle?: string;
  sheet?: string;
  cell?: string;
  left?: SourcedValue;
  right?: SourcedValue;
  normalizedLeft?: string;
  normalizedRight?: string;
  currencyLeft?: string;
  currencyRight?: string;
  reverted: boolean;
  reversion?: RedlineReversion;
}

export interface AdjacentVersionComparison {
  id: string;
  fromVersionIndex: number;
  toVersionIndex: number;
  fromVersionId: string;
  toVersionId: string;
  diff: SemanticDiffResult;
  changeIds: string[];
}

export interface RedlineTimelineEntry {
  versionId: string;
  versionIndex: number;
  path: string;
  comparisonId?: string;
  changeIds: string[];
  added: number;
  deleted: number;
  modified: number;
  reverted: number;
}

export interface ClauseChangeSummary {
  key: string;
  label: string;
  clauseNumber?: string;
  clauseTitle?: string;
  changeIds: string[];
  comparisonIds: string[];
  versionIndexes: number[];
  totalChanges: number;
  revertedChanges: number;
  latestChangeType: ChangeType;
}

export interface RedlineSummary {
  totalChanges: number;
  added: number;
  deleted: number;
  modified: number;
  revertedChanges: number;
  clauseChanges: number;
  semanticChanges: number;
  tableCellChanges: number;
  fileChanges: number;
  incompleteComparisons: number;
}

export interface RedlineReport {
  /** Deterministic fingerprint of ordered paths and values; no clock or random input. */
  id: string;
  versions: RedlineVersion[];
  comparisons: AdjacentVersionComparison[];
  timeline: RedlineTimelineEntry[];
  changes: RedlineChange[];
  clauseSummaries: ClauseChangeSummary[];
  reversions: RedlineReversion[];
  revertedChangeIds: string[];
  summary: RedlineSummary;
  readonly visualOnly: true;
  readonly disclaimer: typeof VISUAL_REDLINE_DISCLAIMER;
}

export type RedlineDocumentInput = SemanticDocument;

export type ReviewStatus = 'pending' | 'accepted' | 'rejected' | 'note';

export interface ReviewDecision {
  status: ReviewStatus;
  note: string;
  /** Zero for the implicit pending decision; otherwise set only by a human action. */
  updatedAt: number;
}

export type ReviewDecisionMap = Record<string, ReviewDecision>;
export type ReviewDecisionsByReport = Record<string, ReviewDecisionMap>;

export interface RedlineRunSuccess {
  ok: true;
  report: RedlineReport;
}

export interface RedlineRunFailure {
  ok: false;
  error: string;
  canceled?: boolean;
}

export type RedlineRunResponse = RedlineRunSuccess | RedlineRunFailure;

export interface RedlineExportRequest {
  report: RedlineReport;
  decisions?: ReviewDecisionMap;
  /** 'visual' renders styled comparison cards; 'track-changes' generates native OOXML w:del/w:ins + comments. */
  mode?: 'visual' | 'track-changes';
  /** Isolated release-tour only; production always uses the save dialog. */
  outputPath?: string;
}

export interface RedlineExportResponse {
  ok: boolean;
  path?: string;
  error?: string;
  canceled?: boolean;
}

export function isReviewStatus(value: unknown): value is ReviewStatus {
  return value === 'pending' || value === 'accepted' || value === 'rejected' || value === 'note';
}

export function sourceVersionIndex(change: RedlineChange, anchor: SourceAnchor): number {
  return anchor.side === 'left' ? change.fromVersionIndex : change.toVersionIndex;
}
