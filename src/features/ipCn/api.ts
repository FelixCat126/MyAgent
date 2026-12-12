import type { FileInfo } from '../../types/message';
import type {
  EvidenceTimelineOptions,
  IpEvidenceEvent,
  IpEvidenceTimeline,
  IpQaReport,
  IpSourceWarning,
  PatentClaimChartInput,
  PatentClaimChartResult,
  TrademarkComparisonResult,
  TrademarkSign,
} from './types';

/** Renderer-facing channels. Main/preload registration is intentionally separate. */
export const IP_REVIEW_RUN_CHANNEL = 'ip-review:run';
export const IP_REVIEW_REVISE_CHANNEL = 'ip-review:revise';
export const IP_DELIVERY_RUN_CHANNEL = 'ip-delivery:run';
export const IP_CN_GENERATOR_VERSION = 'ip-cn-1.0.0';

export type IpReviewKind = 'patent' | 'trademark' | 'work';

export interface IpTrademarkReviewInput {
  left: TrademarkSign;
  right: TrademarkSign;
}

export interface IpWorkReviewInput {
  events: readonly IpEvidenceEvent[];
  options?: EvidenceTimelineOptions;
}

/** A source binding points at a real local file; structured text remains explicit in input. */
export interface IpMaterialSourceInput {
  sourceId: string;
  path: string;
  name?: string;
  mimeType?: string;
  capturedAt?: string;
  ocr?: boolean;
  truncated?: boolean;
  warnings?: readonly IpSourceWarning[];
}

interface IpReviewRequestBase {
  /** Used as the persistent task title and delivery document title. */
  title: string;
  /** Optional explicit root. Every run/revision still publishes below a new generation directory. */
  outputDirectory?: string;
  workspaceId?: string;
  sources: readonly IpMaterialSourceInput[];
}

export type IpReviewRunInput = IpReviewRequestBase & (
  | { kind: 'patent'; input: PatentClaimChartInput }
  | { kind: 'trademark'; input: IpTrademarkReviewInput }
  | { kind: 'work'; input: IpWorkReviewInput }
);

export interface IpReviewReviseInput {
  /** Completed ip-review task whose lineage is being revised. */
  taskId: string;
  input: IpReviewRunInput;
  /** Optimistic concurrency guard; a mismatch never changes the prior revision. */
  expectedRevision?: number;
}

export interface IpDeliveryRunInput {
  /** Completed ip-review task to deliver. */
  taskId: string;
  /** Optional delivery root; generationId is always appended by the main process. */
  outputDirectory?: string;
}

export type IpEngineResult = PatentClaimChartResult | TrademarkComparisonResult | IpEvidenceTimeline;
export type IpEngineInput = PatentClaimChartInput | IpTrademarkReviewInput | IpWorkReviewInput;

export interface IpMaterialRecord {
  sourceId: string;
  name: string;
  originalPath: string;
  /** Absolute path in this immutable review generation. */
  path: string;
  relativePath: string;
  mimeType: string;
  size: number;
  sha256: string;
  capturedAt?: string;
  ocr: boolean;
  truncated: boolean;
  warnings: IpSourceWarning[];
}

export interface IpReviewResult {
  schemaVersion: 1;
  generatorVersion: typeof IP_CN_GENERATOR_VERSION;
  kind: IpReviewKind;
  lineageId: string;
  revision: number;
  generationId: string;
  createdAt: number;
  inputFingerprint: string;
  directory: string;
  /** The exact enriched structured input used by the deterministic engine. */
  input: IpEngineInput;
  result: IpEngineResult;
  qa: IpQaReport;
  sources: IpMaterialRecord[];
  reviewJson: FileInfo & { sha256: string };
}

export type IpDeliveryArtifactKind = 'docx' | 'pdf' | 'json' | 'source-material';

export interface IpDeliveryArtifact {
  id: string;
  kind: IpDeliveryArtifactKind;
  relativePath: string;
  mimeType: string;
  size: number;
  sha256: string;
  sourceId?: string;
}

export interface IpDeliveryManifest {
  schemaVersion: 1;
  generatorVersion: typeof IP_CN_GENERATOR_VERSION;
  kind: IpReviewKind;
  generationId: string;
  reviewTaskId: string;
  lineageId: string;
  revision: number;
  createdAt: number;
  sourceFingerprint: string;
  artifacts: IpDeliveryArtifact[];
  sources: IpMaterialRecord[];
  warnings: IpQaReport['warnings'];
  issues: IpQaReport['issues'];
  disclaimer: '仅交付确定性来源核查成果，不构成侵权、无效、近似、混淆或权属结论。';
}

export interface IpDeliveryFile extends FileInfo {
  sha256: string;
}

export interface IpDeliveryRecord {
  generationId: string;
  reviewTaskId: string;
  lineageId: string;
  revision: number;
  createdAt: number;
  directory: string;
  manifestPath: string;
  docx: IpDeliveryFile;
  pdf: IpDeliveryFile;
  json: IpDeliveryFile;
  archive: IpDeliveryFile;
  artifactCount: number;
}

export interface IpDeliveryResult {
  manifest: IpDeliveryManifest;
  record: IpDeliveryRecord;
}

export type IpTaskStartResult = { ok: true; taskId: string } | { ok: false; error: string };

/** API shape to be exposed by a preload adapter without putting Electron types in this module. */
export interface IpCnApi {
  ipReviewRun(input: IpReviewRunInput): Promise<IpTaskStartResult>;
  ipReviewRevise(input: IpReviewReviseInput): Promise<IpTaskStartResult>;
  ipDeliveryRun(input: IpDeliveryRunInput): Promise<IpTaskStartResult>;
}
