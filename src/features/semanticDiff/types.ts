/** A pure, deterministic semantic diff model for Chinese contract-like documents. */

export type DocumentSide = 'left' | 'right';

export type ChangeType = 'added' | 'deleted' | 'modified';

export type SemanticCategory =
  | 'subject'
  | 'date'
  | 'amount'
  | 'responsibility'
  | 'deadline';

export type WarningKind = 'truncation' | 'ocr' | 'parsing' | 'other';

/** Lines and pages are one-based. `path` identifies the source document, not a line id. */
export interface SourceAnchor {
  side: DocumentSide;
  path: string;
  line: number;
  excerpt: string;
  page?: number;
  sheet?: string;
  cell?: string;
  segmentId?: string;
}

export interface DocumentSegment {
  text: string;
  /** One-based line number of the first line in this segment. */
  line?: number;
  page?: number;
  path?: string;
  id?: string;
}

export interface StructuredCell {
  value: string;
  /** For example A1 or B12. Derived from the row/column when omitted. */
  cell?: string;
  line?: number;
  excerpt?: string;
}

export type StructuredCellInput = string | StructuredCell;

export interface StructuredTable {
  id?: string;
  sheet?: string;
  page?: number;
  path?: string;
  /** One-based source line for the first table row. */
  line?: number;
  rows: readonly (readonly StructuredCellInput[])[];
}

export interface FileEntry {
  name: string;
  path?: string;
  line?: number;
  page?: number;
  sheet?: string;
  cell?: string;
  excerpt?: string;
}

export interface DocumentWarning {
  kind: WarningKind;
  message: string;
  path?: string;
  line?: number;
  page?: number;
  sheet?: string;
  cell?: string;
  excerpt?: string;
}

export interface SemanticDocument {
  path: string;
  segments: readonly DocumentSegment[];
  tables?: readonly StructuredTable[];
  /** A known attachment inventory. An empty array means explicitly empty; omission means unknown. */
  attachments?: readonly FileEntry[];
  /** Optional parser-supplied references. Text references are also detected automatically. */
  references?: readonly FileEntry[];
  warnings?: readonly DocumentWarning[];
}

export interface SourcedValue {
  /** Original source text. Amounts are deliberately not converted to JavaScript numbers. */
  value: string;
  anchor: SourceAnchor;
}

export interface SemanticChange {
  id: string;
  category: SemanticCategory;
  changeType: ChangeType;
  clauseId?: string;
  clauseNumber?: string;
  clauseTitle?: string;
  /** A stable semantic label, such as 甲方, payment or delivery. */
  field: string;
  left?: SourcedValue;
  right?: SourcedValue;
  /** Canonical decimal/calendar/duration/text value, when one can be determined. */
  normalizedLeft?: string;
  normalizedRight?: string;
  currencyLeft?: string;
  currencyRight?: string;
}

export interface ClauseSnapshot {
  text: string;
  number?: string;
  title?: string;
  anchor: SourceAnchor;
}

export interface ClauseAlignment {
  id: string;
  changeType: ChangeType | 'unchanged';
  number?: string;
  title?: string;
  left?: ClauseSnapshot;
  right?: ClauseSnapshot;
  changes: SemanticChange[];
}

export interface TableCellChange {
  id: string;
  changeType: ChangeType;
  sheet: string;
  cell: string;
  left?: SourcedValue;
  right?: SourcedValue;
}

export interface TableDiff {
  id: string;
  changeType: ChangeType | 'unchanged';
  sheet: string;
  left?: SourceAnchor;
  right?: SourceAnchor;
  cells: TableCellChange[];
}

export type FileChangeKind = 'attachment' | 'reference';

export interface FileChange {
  id: string;
  kind: FileChangeKind;
  changeType: ChangeType;
  name: string;
  left?: SourceAnchor;
  right?: SourceAnchor;
}

export type ConsistencyIssueCode =
  | 'SUBJECT_CONFLICT'
  | 'AMOUNT_TOTAL_MISMATCH'
  | 'AMOUNT_TOTAL_REVIEW'
  | 'DATE_ORDER_CONFLICT'
  | 'INVALID_DATE'
  | 'ATTACHMENT_MISSING'
  | 'ATTACHMENT_INVENTORY_UNKNOWN'
  | 'RESPONSIBILITY_CONFLICT'
  | 'RESPONSIBILITY_DEADLINE_CONFLICT'
  | 'RESPONSIBILITY_DEADLINE_MISSING'
  | 'RESPONSIBILITY_SUBJECT_MISSING'
  | 'RESPONSIBILITY_REVIEW_REQUIRED';

export type IssueSeverity = 'error' | 'review';

export interface ConsistencyIssue {
  id: string;
  code: ConsistencyIssueCode;
  severity: IssueSeverity;
  message: string;
  /** Primary evidence on either side. `relatedAnchors` can contain additional same-side evidence. */
  left?: SourceAnchor;
  right?: SourceAnchor;
  relatedAnchors: readonly SourceAnchor[];
}

export interface ProcessingWarning {
  id: string;
  side: DocumentSide;
  kind: WarningKind;
  message: string;
  anchor?: SourceAnchor;
}

export interface DiffSummary {
  clausesAdded: number;
  clausesDeleted: number;
  clausesModified: number;
  semanticChanges: number;
  tableCellChanges: number;
  fileChanges: number;
  errors: number;
  reviews: number;
  warnings: number;
}

export interface SemanticDiffResult {
  leftPath: string;
  rightPath: string;
  clauses: ClauseAlignment[];
  changes: SemanticChange[];
  tables: TableDiff[];
  files: FileChange[];
  issues: ConsistencyIssue[];
  warnings: ProcessingWarning[];
  /** Any truncation/OCR/parsing/other warning makes the result incomplete. */
  incomplete: boolean;
  summary: DiffSummary;
  readonly disclaimer: '本结果由确定性规则生成，仅供复核，不构成法律意见；未识别不等于不存在问题。';
}
