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
  /** Optional invalidity/office-action attorney work-product lifecycle. */
  procedure?: PatentProcedureInput;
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
  procedure?: PatentProcedureResult;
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

export type PatentProcedureMode = 'invalidity' | 'office-action';

/** A locator into a host-frozen source. The engine resolves sourceId to the real frozen SHA-256. */
export interface PatentSourceLocator {
  sourceId: string;
  locator: string;
  excerpt?: string;
}

export interface PatentSourceIdentity extends PatentSourceLocator {
  sha256: string;
  source: IpSourceRef;
}

export interface PatentClaimCombinationInput {
  id: string;
  /** Claim IDs whose explicitly referenced and own features are merged without linguistic inference. */
  citedClaimIds: readonly string[];
  note?: string;
}

export interface PatentClaimCombinationFeature {
  id: string;
  sourceElementId: string;
  claimId: string;
  claimNumber: string;
  text: string;
  start: number;
  end: number;
  dependencyPath: readonly string[];
  source: IpSourceRef;
}

export interface PatentClaimCombinationResult extends PatentClaimCombinationInput {
  features: PatentClaimCombinationFeature[];
  missingClaimIds: readonly string[];
  cyclicClaimIds: readonly string[];
}

export type PatentInterpretationSide = 'invalidity-requester' | 'patentee' | 'applicant' | 'examiner' | 'other';

export interface PatentClaimInterpretation {
  side: PatentInterpretationSide;
  text: string;
  sourceRefs: readonly PatentSourceLocator[];
}

export interface PatentClaimConstructionInput {
  id: string;
  term: string;
  featureIds: readonly string[];
  interpretations: readonly PatentClaimInterpretation[];
}

export interface PatentClaimConstructionResult extends PatentClaimConstructionInput {
  interpretations: readonly (PatentClaimInterpretation & { resolvedSources: readonly PatentSourceIdentity[] })[];
  competing: boolean;
}

export interface PatentFeatureContentMappingInput {
  id: string;
  /** A source element ID or a feature ID from the issue's claim combination. */
  featureId: string;
  /** Human-authored content proposition; never an engine-generated legal conclusion. */
  content: string;
  evidenceIds: readonly string[];
  counterEvidenceIds: readonly string[];
}

export interface PatentFeatureContentMappingResult extends PatentFeatureContentMappingInput {
  combinedFeatureId?: string;
  sourceElementId?: string;
  featureText?: string;
}

export interface PatentIssueMappingInput {
  id: string;
  title: string;
  combinationId: string;
  constructionIds: readonly string[];
  featureMappings: readonly PatentFeatureContentMappingInput[];
}

export interface PatentIssueMappingResult extends PatentIssueMappingInput {
  featureMappings: readonly PatentFeatureContentMappingResult[];
}

export type PatentEvidenceAvailabilityStatus = 'available' | 'unavailable' | 'pending' | 'unknown';

export interface PatentEvidenceAvailability {
  status: PatentEvidenceAvailabilityStatus;
  reason: string;
  /** Explicit user/host timestamp; never read from a clock by the engine. */
  checkedAt?: string;
}

export interface PatentEvidenceItem {
  id: string;
  side: 'evidence' | 'counter-evidence';
  title: string;
  content: string;
  decisive: boolean;
  sourceRefs: readonly PatentSourceLocator[];
  publicationDate?: IpEvidenceDate | string;
  availability: PatentEvidenceAvailability;
}

export type PatentPublicationDateRelation = 'before' | 'after' | 'same-day' | 'overlapping' | 'unknown';

export interface PatentEvidenceResult extends PatentEvidenceItem {
  resolvedSources: readonly PatentSourceIdentity[];
  resolvedPublicationDate: IpResolvedEvidenceDate;
  relationToReferenceDate: PatentPublicationDateRelation;
}

export interface PatentInvalidityGround {
  id: string;
  issueId: string;
  /** Human-selected statutory/argument category, not an engine legal determination. */
  category: 'novelty' | 'inventiveness' | 'enablement' | 'support' | 'clarity' | 'added-matter' | 'other';
  statement: string;
  sourceRefs: readonly PatentSourceLocator[];
}

export interface PatentResponseOpinion {
  id: string;
  issueId: string;
  /** Attorney/user-authored opinion text retained verbatim; the engine never authors it. */
  text: string;
  sourceRefs: readonly PatentSourceLocator[];
  amendmentIds: readonly string[];
}

export interface PatentClaimAmendment {
  id: string;
  claimId: string;
  basisClaimIds: readonly string[];
  amendedText: string;
  reason: string;
  sourceRefs: readonly PatentSourceLocator[];
}

/** A complete candidate claim set uses source text only; no text is inherited implicitly. */
export interface PatentAmendmentCandidateClaim {
  id: string;
  patentId: string;
  claimNumber: string;
  text: string;
  kind: PatentClaimKind;
  references?: readonly string[];
  source: IpSourceRef;
}

export type PatentAmendmentClaimSet = 'original' | 'candidate';
export type PatentAmendmentClaimStatus = 'unchanged' | 'modified' | 'added' | 'deleted';
export type PatentAmendmentFeatureChangeKind = 'added' | 'deleted' | 'modified';

export interface PatentAmendmentBasisInput {
  /** Human-selected support locations. Resolution still requires the frozen source SHA-256. */
  sourceRefs: readonly PatentSourceLocator[];
  /** Must confirm the current procedure content revision; review decisions never advance it. */
  confirmation: IpReviewDecision;
}

export interface PatentAmendmentFeatureChangeInput {
  id: string;
  claimId: string;
  change: PatentAmendmentFeatureChangeKind;
  /** Deterministic segment ID from the original complete claim set. */
  originalElementId?: string;
  /** Deterministic segment ID independently rebuilt from this candidate complete claim set. */
  candidateElementId?: string;
  /** Mandatory for every added or modified candidate feature. */
  basis?: PatentAmendmentBasisInput;
  evidenceIds: readonly string[];
  counterEvidenceIds: readonly string[];
  note?: string;
}

export type PatentAmendmentOpinionDisposition =
  | 'retained'
  | 'revise-required'
  | 'withdrawn'
  | 'not-applicable';

/**
 * Every response opinion must classify every original and candidate claim exactly once.
 * This deliberately verbose input prevents an opinion from floating outside the claim comparison.
 */
export interface PatentAmendmentOpinionClassificationInput {
  opinionId: string;
  claimSet: PatentAmendmentClaimSet;
  claimId: string;
  disposition: PatentAmendmentOpinionDisposition;
  rationale: string;
}

export interface PatentAmendmentVersionInput {
  id: string;
  title: string;
  /** The entire candidate claim set, including claims whose text is unchanged. */
  claims: readonly PatentAmendmentCandidateClaim[];
  featureChanges: readonly PatentAmendmentFeatureChangeInput[];
  opinionClassifications: readonly PatentAmendmentOpinionClassificationInput[];
}

export interface PatentClaimDependencyFailure {
  claimId: string;
  reference: string;
  reason: 'missing' | 'ambiguous';
}

export interface PatentClaimDependencyNode {
  claimId: string;
  claimNumber: string;
  kind: PatentClaimKind;
  referenceNumbers: readonly string[];
  dependencyClaimIds: readonly string[];
  dependentClaimIds: readonly string[];
  resolvedDependencyClaimIds: readonly string[];
  ownElementIds: readonly string[];
}

export interface PatentClaimDependencyGraph {
  claimSet: PatentAmendmentClaimSet;
  patentId: string;
  nodes: readonly PatentClaimDependencyNode[];
  /** Dependencies precede dependents. Empty whenever the graph is not valid. */
  topologicalOrder: readonly string[];
  cyclicClaimIds: readonly string[];
  unknownClaimIds: readonly string[];
  foreignClaimIds: readonly string[];
  duplicateClaimIds: readonly string[];
  duplicateClaimNumbers: readonly string[];
  missingReferences: readonly PatentClaimDependencyFailure[];
  valid: boolean;
}

export interface PatentAmendmentFeature {
  id: string;
  elementId: string;
  claimSet: PatentAmendmentClaimSet;
  claimId: string;
  claimNumber: string;
  index: number;
  text: string;
  start: number;
  end: number;
  source: IpSourceRef;
}

export interface PatentAmendmentBasisResult extends PatentAmendmentBasisInput {
  resolvedSources: readonly PatentSourceIdentity[];
}

export type PatentAmendmentFeatureChangeResult = Omit<PatentAmendmentFeatureChangeInput, 'basis'> & {
  originalFeature?: PatentAmendmentFeature;
  candidateFeature?: PatentAmendmentFeature;
  basis?: PatentAmendmentBasisResult;
  basisCoverage: 'not-required' | 'covered' | 'missing';
  evidence: readonly PatentEvidenceResult[];
  counterEvidence: readonly PatentEvidenceResult[];
};

export interface PatentAmendmentClaimClassification {
  claimSet: PatentAmendmentClaimSet;
  claimId: string;
  claimNumber: string;
  counterpartClaimId?: string;
  status: PatentAmendmentClaimStatus;
  featureChangeIds: readonly string[];
}

export interface PatentAmendmentOpinionClassificationResult extends PatentAmendmentOpinionClassificationInput {
  id: string;
  claimNumber?: string;
  claimStatus?: PatentAmendmentClaimStatus;
  featureChangeIds: readonly string[];
  evidenceIds: readonly string[];
  counterEvidenceIds: readonly string[];
}

export interface PatentAmendmentResponseImpact {
  versionId: string;
  opinionId: string;
  recalculationRevision: number;
  classifications: readonly PatentAmendmentOpinionClassificationResult[];
  featureChangeIds: readonly string[];
  evidenceIds: readonly string[];
  counterEvidenceIds: readonly string[];
  dispositionCounts: Readonly<Record<PatentAmendmentOpinionDisposition, number>>;
}

export interface PatentAmendmentVersionResult {
  id: string;
  title: string;
  revision: number;
  claims: readonly PatentAmendmentCandidateClaim[];
  originalDag: PatentClaimDependencyGraph;
  candidateDag: PatentClaimDependencyGraph;
  originalFeatures: readonly PatentAmendmentFeature[];
  candidateFeatures: readonly PatentAmendmentFeature[];
  featureChanges: readonly PatentAmendmentFeatureChangeResult[];
  claimClassifications: readonly PatentAmendmentClaimClassification[];
  responseImpacts: readonly PatentAmendmentResponseImpact[];
  basisCoverage: {
    requiredChangeIds: readonly string[];
    coveredChangeIds: readonly string[];
    missingChangeIds: readonly string[];
  };
  resolvedSources: readonly PatentSourceIdentity[];
  /** False means downstream adoption/final delivery is fail-closed through current QA blockers. */
  valid: boolean;
}

export interface PatentRestorationInput {
  /** A user-recorded procedural fact, never an official acceptance or merits conclusion inferred by the engine. */
  outcome: 'pending' | 'granted' | 'rejected';
  requestedAt: IpEvidenceDate | string;
  /** Optional manually supplied request boundary; the engine never derives a two-month or other statutory period. */
  requestDueAt?: IpEvidenceDate | string;
  outcomeAt?: IpEvidenceDate | string;
  sourceRefs: readonly PatentSourceLocator[];
  receiptReference?: string;
  note?: string;
}

export type PatentRestoration = PatentRestorationInput;

export interface PatentRestorationResult extends PatentRestorationInput {
  resolvedRequestedAt: IpResolvedEvidenceDate;
  resolvedRequestDueAt: IpResolvedEvidenceDate;
  resolvedOutcomeAt: IpResolvedEvidenceDate;
  resolvedSources: readonly PatentSourceIdentity[];
}

export interface PatentProceduralDeadline {
  id: string;
  title: string;
  dueAt?: IpEvidenceDate | string;
  status: 'pending' | 'completed' | 'missed' | 'unknown';
  sourceRefs: readonly PatentSourceLocator[];
  /** Optional restoration-of-rights record; valid only on an explicitly missed deadline. */
  restoration?: PatentRestorationInput;
  note?: string;
}

export interface PatentProcedureInput {
  mode: PatentProcedureMode;
  caseId: string;
  /** A user-supplied comparison boundary; no priority or validity conclusion is inferred. */
  referenceDate?: IpEvidenceDate | string;
  claimCombinations: readonly PatentClaimCombinationInput[];
  claimConstructions: readonly PatentClaimConstructionInput[];
  issues: readonly PatentIssueMappingInput[];
  evidence: readonly PatentEvidenceItem[];
  invalidityGrounds: readonly PatentInvalidityGround[];
  responseOpinions: readonly PatentResponseOpinion[];
  amendments: readonly PatentClaimAmendment[];
  /** Optional 1.2.0 multi-version amendment/basis/response-impact loop; legacy amendments remain traceable. */
  amendmentVersions?: readonly PatentAmendmentVersionInput[];
  proceduralDeadlines: readonly PatentProceduralDeadline[];
}

export type PatentQaResolution = 'acknowledge' | 'revise';
export type PatentQaReviewStatus = 'pending' | 'acknowledged' | 'rejected' | 'revise-required';
export type PatentAdoptionStatus = 'pending' | 'adopted' | 'not-adopted';
export type PatentReviewDecisionValue = 'acknowledge' | 'reject' | 'revise-required' | 'adopt' | 'not-adopt';

export interface PatentReviewDecisionInput {
  targetType: 'qa' | 'analysis';
  targetId: string;
  fingerprint: string;
  /** Current content revision, not the lineage revision incremented by review. */
  revision: number;
  decision: PatentReviewDecisionValue;
  reviewer: string;
  reason: string;
  decidedAt?: string;
}

export interface PatentReviewDecision extends PatentReviewDecisionInput {
  /** Immutable lineage revision at which this historical decision was appended. */
  lineageRevision: number;
}

export interface PatentCurrentQaIssue extends IpQaIssue {
  fingerprint: string;
  revision: number;
  resolution: PatentQaResolution;
  status: PatentQaReviewStatus;
  decision?: PatentReviewDecision;
}

export interface PatentReviewItem {
  id: string;
  subjectId: string;
  subjectType: 'claim-combination' | 'claim-construction' | 'issue-mapping' | 'evidence' | 'invalidity-ground' | 'response-opinion' | 'amendment' | 'amendment-version';
  label: string;
  fingerprint: string;
  revision: number;
  status: PatentAdoptionStatus;
  decision?: PatentReviewDecision;
  sourceRefs: readonly PatentSourceIdentity[];
}

export interface PatentReviewSummary {
  revision: number;
  sourceFingerprint: string;
  pendingIssueCount: number;
  acknowledgedIssueCount: number;
  rejectedIssueCount: number;
  reviseRequiredIssueCount: number;
  pendingAdoptionCount: number;
  adoptedCount: number;
  notAdoptedCount: number;
  amendmentVersionCount: number;
  adoptedAmendmentVersionId?: string;
  responseFingerprint: string;
  responseDeliveryStatus: 'not-recorded' | 'matched';
  responseDeliveryReceiptId?: string;
  unclosedResponseDeadlineIds: readonly string[];
  readyForFinalDelivery: boolean;
  finalDeliveryBlockers: readonly string[];
}

export interface PatentDeadlineResult extends Omit<PatentProceduralDeadline, 'restoration'> {
  restoration?: PatentRestorationResult;
  resolvedDueAt: IpResolvedEvidenceDate;
  resolvedSources: readonly PatentSourceIdentity[];
  /** A receipt can close only deadlines explicitly named by the user/host; no outcome is inferred. */
  responseClosureStatus: 'completed' | 'closed-by-response-delivery' | 'open';
  closedByResponseDeliveryId?: string;
}

export interface PatentResponseDeliveryReceiptInput {
  kind: 'patent-response-delivery';
  id: string;
  responseFingerprint: string;
  contentRevision: number;
  generationId: string;
  /** Null explicitly binds a response for which no amendment-version workflow exists. */
  adoptedAmendmentVersionId: string | null;
  evidenceSource: 'user' | 'host';
  receiptReference: string;
  deliveredAt: string;
  /** Pending procedural deadline IDs explicitly closed by this response receipt. */
  closesDeadlineIds: readonly string[];
  note?: string;
}

export interface PatentResponseDeliveryReceipt extends PatentResponseDeliveryReceiptInput {
  lineageRevision: number;
  externalSubmissionByPack: false;
  officialAcceptanceInferred: false;
  proceduralOutcomeInferred: false;
}

export interface PatentSubsequentNoticeInput {
  id: string;
  title: string;
  receivedAt: string;
  registeredAt: string;
  sourceRefs: readonly PatentSourceLocator[];
  note?: string;
}

export interface PatentSubsequentNoticeRecord extends PatentSubsequentNoticeInput {
  contentRevision: number;
  lineageRevision: number;
}

export interface PatentSubsequentNoticeResult extends PatentSubsequentNoticeRecord {
  resolvedSources: readonly PatentSourceIdentity[];
}

export interface PatentCurrentResponseDelivery {
  status: 'not-recorded' | 'matched';
  responseFingerprint: string;
  contentRevision: number;
  adoptedAmendmentVersionId: string | null;
  receiptId?: string;
  generationId?: string;
  historicalReceiptIds: readonly string[];
  officialAcceptanceInferred: false;
  patentabilityInferred: false;
  validityInferred: false;
  infringementInferred: false;
  proceduralOutcomeInferred: false;
  externalSubmissionByPack: false;
}

export interface PatentResponseLifecycleProjection {
  responseFingerprint: string;
  currentResponseDelivery: PatentCurrentResponseDelivery;
  responseDeliveries: readonly PatentResponseDeliveryReceipt[];
  subsequentNotices: readonly PatentSubsequentNoticeResult[];
}

export type PatentSourcedGround = PatentInvalidityGround & { resolvedSources: readonly PatentSourceIdentity[] };
export type PatentSourcedOpinion = PatentResponseOpinion & { resolvedSources: readonly PatentSourceIdentity[] };
export type PatentSourcedAmendment = PatentClaimAmendment & { resolvedSources: readonly PatentSourceIdentity[] };

export interface PatentProcedureResult {
  kind: 'patent-procedure';
  mode: PatentProcedureMode;
  caseId: string;
  referenceDate: IpResolvedEvidenceDate;
  claimCombinations: readonly PatentClaimCombinationResult[];
  claimConstructions: readonly PatentClaimConstructionResult[];
  issues: readonly PatentIssueMappingResult[];
  evidence: readonly PatentEvidenceResult[];
  invalidityGrounds: readonly PatentSourcedGround[];
  responseOpinions: readonly PatentSourcedOpinion[];
  amendments: readonly PatentSourcedAmendment[];
  amendmentVersions: readonly PatentAmendmentVersionResult[];
  adoptedAmendmentVersionId?: string;
  responseFingerprint: string;
  currentResponseDelivery: PatentCurrentResponseDelivery;
  responseDeliveries: readonly PatentResponseDeliveryReceipt[];
  subsequentNotices: readonly PatentSubsequentNoticeResult[];
  proceduralDeadlines: readonly PatentDeadlineResult[];
  qaIssues: readonly PatentCurrentQaIssue[];
  reviewItems: readonly PatentReviewItem[];
  currentReview: PatentReviewSummary;
  decisionHistory: readonly PatentReviewDecision[];
  readonly disclaimer: '仅合并明确权利要求特征、保留双方解释与人工意见；不自动形成侵权、无效或其他法律结论，不对外提交。';
}

export interface IpQaInputBase {
  currentUnresolvedIssues?: readonly IpQaIssue[];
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
  /** Source identity is the triple sourceId + locator + real frozen SHA-256. */
  sourceIdentities: PatentSourceIdentity[];
  pendingReviewCount: number;
  currentUnresolvedIssues: IpQaIssue[];
  currentReview?: PatentReviewSummary;
  sourceFingerprint?: string;
  readonly disclaimer: '确定性来源核查结果，仅供人工复核，不构成法律意见。';
}
