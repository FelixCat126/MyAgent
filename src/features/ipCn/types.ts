/** Shared, source-first models for the deterministic ip-cn review engine. */

export type IpSourceQuality =
  | 'original'
  | 'verified-copy'
  | 'unverified-copy'
  | 'ocr'
  | 'manual'
  | 'unknown';

export type IpSourceWarningCode = 'ocr' | 'truncation' | 'source-quality' | 'other';

export interface IpSourceWarning {
  code: IpSourceWarningCode;
  message: string;
}

export interface IpSourceRef {
  id: string;
  quality: IpSourceQuality;
  title?: string;
  uri?: string;
  /** A human-verifiable page, claim, paragraph, cell or other source locator. */
  locator?: string;
  excerpt?: string;
  sha256?: string;
  mimeType?: string;
  capturedAt?: string;
  ocr?: boolean;
  truncated?: boolean;
  warnings?: readonly IpSourceWarning[];
}

export type IpReviewStatus = 'pending' | 'confirmed' | 'rejected';

/** A decision is valid only for the exact subject revision it names. */
export interface IpReviewDecision {
  status: IpReviewStatus;
  subjectRevision: number;
  reviewer?: string;
  /** Supplied explicitly; the engine never invents a review timestamp. */
  decidedAt?: string;
  note?: string;
}

export type IpQaSeverity = 'info' | 'warning' | 'error';

export interface IpQaIssue {
  id: string;
  code: string;
  severity: IpQaSeverity;
  message: string;
  sourceIds?: readonly string[];
  relatedIds?: readonly string[];
}

export interface IpQaWarning {
  id: string;
  code: IpSourceWarningCode;
  message: string;
  sourceId?: string;
}

export type PatentClaimKind = 'independent' | 'dependent' | 'unknown';

export interface PatentClaim {
  id: string;
  patentId: string;
  claimNumber: string;
  /** Complete source text. Candidate segmentation never replaces this value. */
  text: string;
  kind: PatentClaimKind;
  /** Claim numbers referenced by this claim; referenced text is never merged implicitly. */
  references?: readonly string[];
  source: IpSourceRef;
  revision: number;
  confirmation?: IpReviewDecision;
}

export interface ClaimElement {
  id: string;
  claimId: string;
  claimNumber: string;
  /** Zero-based candidate order. */
  index: number;
  /** Trimmed candidate text; start/end address the exact text in the complete claim. */
  text: string;
  /** UTF-16 offsets, start inclusive and end exclusive. */
  start: number;
  end: number;
  source: IpSourceRef;
}

export interface ClaimCandidateBoundary {
  delimiter: ';' | '；';
  /** UTF-16 offset of the delimiter in the complete claim. */
  offset: number;
}

export interface ClaimSegmentationResult {
  patentId: string;
  claimId: string;
  originalText: string;
  candidates: ClaimElement[];
  boundaries: ClaimCandidateBoundary[];
  references: readonly string[];
}

export type ClaimLocationBasis = 'verbatim' | 'normalized-verbatim' | 'manual';
export type ClaimNormalization = 'none' | 'nfkc-whitespace';

export interface ClaimComparisonMaterial {
  id: string;
  text: string;
  source: IpSourceRef;
  revision: number;
}

export interface ManualClaimLocation {
  elementId: string;
  materialId: string;
  claimRevision: number;
  materialRevision: number;
  excerpt: string;
  source: IpSourceRef;
  confirmation: IpReviewDecision;
}

export interface ClaimChartRow {
  id: string;
  element: ClaimElement;
  materialId: string;
  status: 'located' | 'unlocated';
  basis?: ClaimLocationBasis;
  materialExcerpt?: string;
  source?: IpSourceRef;
  review: IpReviewDecision;
  note?: string;
}

export interface PatentClaimChartInput {
  patentId: string;
  claims: readonly PatentClaim[];
  /** Explicit user selection is mandatory; independence alone never selects a claim. */
  selectedClaimId?: string;
  materials: readonly ClaimComparisonMaterial[];
  /** Defaults to none. Normalized location is used only when explicitly requested. */
  normalization?: ClaimNormalization;
  manualLocations?: readonly ManualClaimLocation[];
}

export interface PatentClaimChartResult {
  kind: 'patent';
  patentId: string;
  claims: readonly PatentClaim[];
  materials: readonly ClaimComparisonMaterial[];
  selectedClaimId?: string;
  segmentation?: ClaimSegmentationResult;
  rows: ClaimChartRow[];
  normalization: ClaimNormalization;
  issues: IpQaIssue[];
  readonly disclaimer: '仅生成候选分段和来源定位；未定位不等于未具备该特征。';
}

export interface TrademarkImageMetadata {
  uri: string;
  mimeType: 'image/png' | 'image/jpeg';
  width: number;
  height: number;
  byteLength: number;
  sha256: string;
  source: IpSourceRef;
}

export interface GoodsServiceItem {
  id: string;
  description: string;
  classNumber: number;
  classificationVersion: string;
  subclass?: string;
  sources: readonly IpSourceRef[];
}

export interface TrademarkSign {
  id: string;
  text?: string;
  image?: TrademarkImageMetadata;
  goods: readonly GoodsServiceItem[];
  sources: readonly IpSourceRef[];
  revision: number;
  review?: IpReviewDecision;
}

export type TrademarkNormalizationStep =
  | 'nfkc'
  | 'remove-unicode-whitespace'
  | 'latin-lower-case';

export interface TrademarkTextComparison {
  status: 'same' | 'different' | 'unknown';
  leftOriginal?: string;
  rightOriginal?: string;
  leftNormalized?: string;
  rightNormalized?: string;
  normalization: readonly TrademarkNormalizationStep[];
}

export interface GoodsComparisonRow {
  id: string;
  kind: 'exact-description' | 'same-class-intersection';
  classNumber: number;
  classificationVersion: string;
  leftItemId: string;
  rightItemId: string;
  leftDescription: string;
  rightDescription: string;
  leftNormalizedDescription: string;
  rightNormalizedDescription: string;
  sources: readonly IpSourceRef[];
}

export interface TrademarkClassificationRecord {
  side: 'left' | 'right';
  itemId: string;
  classNumber: number;
  classificationVersion: string;
}

export interface TrademarkComparisonResult {
  kind: 'trademark';
  left: TrademarkSign;
  right: TrademarkSign;
  text: TrademarkTextComparison;
  goodsRows: GoodsComparisonRow[];
  classifications: TrademarkClassificationRecord[];
  issues: IpQaIssue[];
  readonly disclaimer: '仅比较明确规范化文字、商品描述和同类交集；图样仅保留真实元数据。';
}

export type IpEvidenceEventKind =
  | 'creation-claim'
  | 'fixation'
  | 'publication'
  | 'registration'
  | 'license'
  | 'capture'
  | 'record';

export type IpEvidenceDate =
  | { kind: 'unknown'; raw?: string; reason: string }
  | { kind: 'year'; raw: string; year: number }
  | { kind: 'month'; raw: string; year: number; month: number }
  | { kind: 'day'; raw: string; year: number; month: number; day: number }
  | { kind: 'instant'; raw: string; timestamp: number; timezone: string };

export type IpEvidenceDatePrecision = 'unknown' | 'year' | 'month' | 'day' | 'instant';

export interface IpResolvedEvidenceDate {
  date: IpEvidenceDate;
  precision: IpEvidenceDatePrecision;
  /** False for unknown, invalid and date-time values without a timezone. */
  orderable: boolean;
}

export interface IpEvidenceEvent {
  id: string;
  workId: string;
  kind: IpEvidenceEventKind;
  occurredAt: IpEvidenceDate | string;
  capturedAt?: IpEvidenceDate | string;
  recordedAt?: IpEvidenceDate | string;
  /** Separates independent assertions of the same kind, such as different licences. */
  assertionKey?: string;
  description?: string;
  sources: readonly IpSourceRef[];
  revision: number;
  review?: IpReviewDecision;
}

export interface IpTimelineEntry {
  event: IpEvidenceEvent;
  occurredAt: IpResolvedEvidenceDate;
  capturedAt: IpResolvedEvidenceDate;
  recordedAt: IpResolvedEvidenceDate;
}

export interface IpEvidenceConflict {
  id: string;
  workId: string;
  kind: IpEvidenceEventKind;
  assertionKey?: string;
  eventIds: readonly string[];
  dates: readonly { eventId: string; raw: string }[];
}

export interface IpEarliestAssertion {
  eventId: string;
  workId: string;
  kind: IpEvidenceEventKind;
  date: IpEvidenceDate;
  sources: readonly IpSourceRef[];
}

export interface IpEarliestAssertionResult {
  status: 'answered' | 'no-sourced-date' | 'ambiguous';
  assertion?: IpEarliestAssertion;
  candidates: IpEarliestAssertion[];
  excludedUnsourcedEventIds: readonly string[];
  excludedUnknownDateEventIds: readonly string[];
}

export interface IpEvidenceTimeline {
  kind: 'work';
  entries: IpTimelineEntry[];
  conflicts: IpEvidenceConflict[];
  issues: IpQaIssue[];
  earliest: IpEarliestAssertionResult;
  readonly disclaimer: '仅按来源和已声明日期精度排列主张；冲突并列保留。';
}

export interface EvidenceTimelineOptions {
  workId?: string;
  kind?: IpEvidenceEventKind;
}

export type IpQaInput =
  | { kind: 'patent'; result: PatentClaimChartResult }
  | { kind: 'trademark'; result: TrademarkComparisonResult }
  | { kind: 'work'; result: IpEvidenceTimeline };

export interface IpQaReport {
  kind: IpQaInput['kind'];
  issues: IpQaIssue[];
  warnings: IpQaWarning[];
  sources: IpSourceRef[];
  pendingReviewCount: number;
  readonly disclaimer: '确定性来源核查结果，仅供人工复核，不构成法律意见。';
}
