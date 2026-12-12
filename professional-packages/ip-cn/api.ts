import type {
  IpEvidenceTimeline,
  IpQaReport,
  IpReviewDecision,
  IpSourceQuality,
  IpSourceRef,
  PatentClaimChartInput,
  PatentClaimChartResult,
  PatentReviewDecision,
  PatentReviewDecisionInput,
  PatentResponseDeliveryReceipt,
  PatentResponseDeliveryReceiptInput,
  PatentSubsequentNoticeInput,
  PatentSubsequentNoticeRecord,
  TrademarkComparisonResult,
  TrademarkSign,
} from './src/engine/types';
import type { EvidenceTimelineOptions, IpEvidenceEvent } from './src/engine/types';

export const IP_CN_PACK_ID = 'ip-cn' as const;
export const IP_CN_GENERATOR_VERSION = 'ip-cn-professional-pack-2.0.0' as const;
export const IP_CN_CHECKPOINT_VERSION = 1 as const;
export const IP_CN_DISCLAIMER = '仅呈现确定性材料处理、来源定位与人工复核状态，不构成侵权、无效、近似、混淆、权属或其他法律结论。' as const;

export type IpCnKind = 'patent' | 'trademark' | 'work';
export type IpCnOperation = 'run' | 'revise' | 'review' | 'deliver';

export interface IpTrademarkInput {
  left: TrademarkSign;
  right: TrademarkSign;
}

export interface IpWorkInput {
  events: readonly IpEvidenceEvent[];
  options?: EvidenceTimelineOptions;
}

export type IpCnEngineInput = PatentClaimChartInput | IpTrademarkInput | IpWorkInput;
export type IpCnEngineResult = PatentClaimChartResult | TrademarkComparisonResult | IpEvidenceTimeline;

interface RequestBase {
  schemaVersion: 1;
  kind: IpCnKind;
}

/** A new lineage. Structured source references must already be enriched by host capabilities. */
export interface IpCnRunRequest extends RequestBase {
  operation: 'run';
  input: IpCnEngineInput;
}

export const IP_CN_TRADEMARK_PREFLIGHT_ACTION = 'ip-cn-trademark-preflight' as const;

/** Host-only envelope produced by host.material.freeze followed by host.image.metadata. */
export interface IpCnTrademarkPreflightRequest {
  action: typeof IP_CN_TRADEMARK_PREFLIGHT_ACTION;
  engineRequest: IpCnRunRequest & { kind: 'trademark'; input: IpTrademarkInput };
  frozenMaterials: readonly {
    sourceId: string;
    path: string;
    originalPath: string;
    size: number;
    sha256: string;
  }[];
}

export interface IpCnTrademarkPreflightPayload {
  currentStep: 'preflight';
  preflightOnly: true;
  kind: 'trademark';
  revision: 1;
  text: { status: 'same' | 'different' | 'unknown' };
  goods: {
    status: 'exact-description' | 'same-class-intersection' | 'no-comparable-same-class-version' | 'unknown';
    leftItemCount: number;
    rightItemCount: number;
    comparisonRowCount: number;
    exactDescriptionCount: number;
    sameClassIntersectionCount: number;
  };
  images: {
    left: { mimeType: 'image/png' | 'image/jpeg'; width: number; height: number; byteLength: number; sha256: string };
    right: { mimeType: 'image/png' | 'image/jpeg'; width: number; height: number; byteLength: number; sha256: string };
  };
  issues: readonly { code: string; severity: 'info' | 'warning' | 'error' }[];
  warnings: readonly { code: 'ocr' | 'truncation' | 'source-quality' | 'other' }[];
  sourceQuality: {
    left: Readonly<Partial<Record<IpSourceQuality, number>>>;
    right: Readonly<Partial<Record<IpSourceQuality, number>>>;
  };
  counts: { issueCount: number; warningCount: number; errorCount: number; warningIssueCount: number; infoCount: number };
  boundary: {
    imageSimilarity: 'not-performed';
    confusionAssessment: 'not-performed';
    legalConclusion: 'not-provided';
    checkpointCreated: false;
    reportCreated: false;
    deliveryCreated: false;
    publicationCreated: false;
    externalSubmission: false;
  };
  input?: never;
  result?: never;
  qa?: never;
  sources?: never;
  report?: never;
  workbook?: never;
  documentModel?: never;
  delivery?: never;
  publications?: never;
  publication?: never;
}

export interface IpCnTrademarkPreflightOutput {
  output: IpCnTrademarkPreflightPayload;
  checkpoint?: never;
  /** Static issue/warning codes only; no source text, paths or locators. */
  warnings: string[];
}

/**
 * A complete next snapshot. Existing entity edits advance their subject revision and revoke
 * old confirmations; new manualLocations must confirm the resulting claim/material revisions.
 */
export interface IpCnReviseRequest extends RequestBase {
  operation: 'revise';
  expectedRevision: number;
  input: IpCnEngineInput;
  /** Appends a notice and opens a new content/response cycle in the same lineage. */
  subsequentNotice?: PatentSubsequentNoticeInput;
}

export interface IpCnReviewDecisions {
  /** Patent claim ID -> decision for that claim's current subject revision. */
  patentClaims?: Readonly<Record<string, IpReviewDecision>>;
  /** Claim chart row ID -> decision; row IDs are deterministic. */
  claimRows?: Readonly<Record<string, IpReviewDecision>>;
  trademarkSigns?: {
    left?: IpReviewDecision;
    right?: IpReviewDecision;
  };
  /** Work event ID -> decision for that event's current subject revision. */
  evidenceEvents?: Readonly<Record<string, IpReviewDecision>>;
  /** Append-only current content revision + fingerprint decisions for invalidity/office-action work. */
  patentProcedure?: readonly PatentReviewDecisionInput[];
}

/** Review changes decisions only; it cannot silently change evidence or material content. */
export interface IpCnReviewRequest extends RequestBase {
  operation: 'review';
  expectedRevision: number;
  decisions: IpCnReviewDecisions;
  /** A separate user/host external-delivery fact; never a local publish.artifacts receipt. */
  responseDelivery?: PatentResponseDeliveryReceiptInput;
}

export interface IpCnWorkProductMetadata {
  status: 'draft' | 'final';
  testOnly: boolean;
  /** Visible ASCII/Chinese marking included in output, report and document model. */
  label: string;
}

export interface IpCnDeliveryClassification {
  mode: 'draft' | 'final';
  testDraft: boolean;
  readyForFinalDelivery: boolean;
  ruleBasis: { kind: 'rule-free-deterministic'; reason: string };
}

export interface IpCnResponseBinding {
  responseFingerprint: string;
  contentRevision: number;
  generationId: string;
  adoptedAmendmentVersionId: string | null;
}

export interface IpCnPublication {
  published: true;
  generationId: string;
  sourceFingerprint: string;
  revision: number;
  /** Present for patent response generations; local publication still is not delivery evidence. */
  responseBinding?: IpCnResponseBinding;
  mode: 'draft' | 'final';
  testDraft: boolean;
  readyForFinalDelivery: boolean;
  classification: IpCnDeliveryClassification;
  externalSubmission: false;
  artifacts: Array<{
    kind: 'explanation' | 'document' | 'run' | 'manifest' | 'archive' | 'other';
    name: string;
    path: string;
    type: string;
    size: number;
    sha256: string;
  }>;
}

/** Produce a host-renderable document model, never DOCX/PDF/ZIP bytes or a publication receipt. */
export interface IpCnDeliverRequest extends RequestBase {
  operation: 'deliver';
  expectedRevision: number;
  delivery: { generationId: string };
  /** Omitted legacy delivery is explicitly a non-test working draft. Final requires all current gates. */
  workProduct?: {
    status: 'draft' | 'final';
    testOnly?: boolean;
    label?: string;
  };
}

export type IpCnEngineRequest =
  | IpCnRunRequest
  | IpCnReviseRequest
  | IpCnReviewRequest
  | IpCnDeliverRequest;

/** Only source input and decisions are trusted across calls; results and reports are recomputed. */
export interface IpCnCheckpoint {
  schemaVersion: typeof IP_CN_CHECKPOINT_VERSION;
  packId: typeof IP_CN_PACK_ID;
  kind: IpCnKind;
  revision: number;
  input: IpCnEngineInput;
  /** Content revision changes once per revise and is unchanged by review/deliver. */
  contentRevision?: number;
  claimRowDecisions?: Readonly<Record<string, IpReviewDecision>>;
  patentDecisionHistory?: readonly PatentReviewDecision[];
  /** Legacy decisions are retained as history too; historical entries never become current implicitly. */
  decisionHistory?: readonly {
    lineageRevision: number;
    contentRevision: number;
    decisions: IpCnReviewDecisions;
  }[];
  /** The latest plan binds a later real host receipt; it is not itself a file. */
  deliveryPreparation?: IpCnDocumentModel;
  /** Immutable generation plans retained for exact response-delivery binding. */
  deliveryPreparations?: readonly IpCnDocumentModel[];
  publications?: readonly IpCnPublication[];
  patentResponseDeliveries?: readonly PatentResponseDeliveryReceipt[];
  patentSubsequentNotices?: readonly PatentSubsequentNoticeRecord[];
}

export interface IpCnReportModel {
  format: 'markdown';
  content: string;
}

export type IpCnWorkbookCell = string | number | boolean | null;
export interface IpCnWorkbookModel {
  format: 'xlsx';
  artifactStage: 'plan-only-no-file-created';
  sheets: readonly {
    name: string;
    columns: readonly string[];
    rows: readonly (readonly IpCnWorkbookCell[])[];
    stringAmountColumns: readonly number[];
  }[];
}

export type IpCnPlannedArtifact =
  | {
      id: 'review-json' | 'report-markdown';
      kind: 'json' | 'markdown';
      relativePath: string;
      mimeType: 'application/json' | 'text/markdown';
      /** Structured model or Markdown text; the host performs UTF-8 serialization and hashing. */
      model: unknown;
    }
  | {
      id: 'report-docx' | 'report-pdf';
      kind: 'docx' | 'pdf';
      relativePath: string;
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' | 'application/pdf';
      /** No placeholder bytes, size or hash. A host renderer must create these from documentModel. */
      renderer: 'host-required';
      sourceModel: 'documentModel';
    };

export interface IpCnDocumentModel {
  schemaVersion: 1;
  generatorVersion: typeof IP_CN_GENERATOR_VERSION;
  kind: IpCnKind;
  revision: number;
  generationId: string;
  title: string;
  disclaimer: typeof IP_CN_DISCLAIMER;
  qa: IpQaReport;
  report: IpCnReportModel;
  workbook: IpCnWorkbookModel;
  workProduct: IpCnWorkProductMetadata;
  mode: 'draft' | 'final';
  testDraft: boolean;
  readyForFinalDelivery: boolean;
  ruleBasis: IpCnDeliveryClassification['ruleBasis'];
  classification: IpCnDeliveryClassification;
  /** Recomputed from original source/content input, never copied from a checkpoint summary/report. */
  sourceFingerprint: string;
  /** Exact substantive response binding; generation/workProduct labels do not alter this fingerprint. */
  responseBinding?: IpCnResponseBinding;
  /** Planned artifacts are not files; only host capability receipts establish actual files/publication. */
  artifactStage: 'plan-only-no-files-created';
  /** Original image bytes are deliberately absent; hosts resolve them from frozen source IDs. */
  imageSourceIds: string[];
  artifacts: IpCnPlannedArtifact[];
  archive: {
    includeReviewJson: true;
    includeMarkdown: true;
    includeHostRenderedDocx: true;
    includeHostRenderedPdf: true;
    includeFrozenSources: true;
    immutableManifest: true;
  };
  publication: {
    mode: 'immutable-new-generation';
    requiresReview: true;
    externalSubmission: false;
  };
}

export interface IpCnEnginePayload {
  schemaVersion: 1;
  generatorVersion: typeof IP_CN_GENERATOR_VERSION;
  kind: IpCnKind;
  revision: number;
  operation: IpCnOperation;
  input: IpCnEngineInput;
  result: IpCnEngineResult;
  qa: IpQaReport;
  sources: IpSourceRef[];
  report: IpCnReportModel;
  workbook: IpCnWorkbookModel;
  workProduct: IpCnWorkProductMetadata;
  sourceFingerprint: string;
  disclaimer: typeof IP_CN_DISCLAIMER;
  documentModel?: IpCnDocumentModel;
  publications?: readonly IpCnPublication[];
  publication?: IpCnPublication;
  responseDeliveries?: readonly PatentResponseDeliveryReceipt[];
  responseDelivery?: PatentResponseDeliveryReceipt;
  subsequentNotices?: readonly PatentSubsequentNoticeRecord[];
}

export interface IpCnEngineOutput {
  output: IpCnEnginePayload;
  checkpoint: IpCnCheckpoint;
  warnings: string[];
}
