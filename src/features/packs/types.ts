import type { RolePackManifest, RolePackPermission } from '../rolePacks/types';

export const PROFESSIONAL_PACK_BUNDLE_SCHEMA_VERSION = 1 as const;
export const PROFESSIONAL_PACK_HOST_API_VERSION = '1.0.0' as const;
export const PROFESSIONAL_PACK_PUBLISHER_ID = 'myagent-official' as const;

export interface ProfessionalPackOrigin {
  packId: string;
  version: string;
  releaseDigest: string;
  checkpointVersion: number;
}

export interface PackFileDescriptor {
  path: string;
  size: number;
  sha256: string;
}

export interface PackRuntimeDeclaration {
  kind: 'quickjs';
  apiVersion: '1.0.0';
  entry: string;
  memoryBytes: number;
  timeoutMs: number;
  maxOutputBytes: number;
}

export type PackUiControl =
  | { kind: 'text' | 'textarea' | 'number' | 'checkbox' | 'date'; id: string; label: string; path: string; required?: boolean; placeholder?: string }
  | { kind: 'json'; id: string; label: string; path: string; required?: boolean; placeholder?: string }
  | { kind: 'select'; id: string; label: string; path: string; required?: boolean; options: Array<{ value: string; label: string }> }
  | { kind: 'source-picker'; id: string; label: string; path: string; accept: Array<'xlsx' | 'csv' | 'docx' | 'pdf' | 'txt' | 'md' | 'png' | 'jpg' | 'jpeg'>; multiple?: boolean }
  | { kind: 'array'; id: string; label: string; path: string; itemFields: PackUiControl[]; minItems?: number; maxItems?: number }
  | { kind: 'table'; id: string; label: string; path: string; columns: Array<{ key: string; label: string; path: string }> }
  | { kind: 'result-table'; id: string; label: string; path: string; columns: Array<{ key: string; label: string; path: string }> }
  | { kind: 'review-list' | 'artifact-list' | 'qa'; id: string; label: string; path: string };

export interface PackUiView {
  id: string;
  label: string;
  description?: string;
  controls: PackUiControl[];
}

export interface PackUiAction {
  id: string;
  label: string;
  operation: 'run' | 'revise' | 'review' | 'deliver';
  viewId: string;
  /** Required when several signed executions share this operation. */
  executionId?: string;
  requiresConfirmation?: boolean;
  confirmationLabel?: string;
}

export interface PackWorkspaceDeclaration {
  schemaVersion: 1;
  views: PackUiView[];
  actions: PackUiAction[];
  /** Optional signed read-only workbook intake orchestration; never a business run. */
  sourceDiscovery?: {
    executionId: string;
    sourceControlId: string;
    targetPath: string;
  };
  chat?: {
    executionId: string;
    actionId: string;
    attachments: boolean;
    urls: boolean;
  };
}

export interface PackCapabilityRequirement {
  id: string;
  apiVersion: '1.0.0';
  permission: RolePackPermission;
  hosts?: string[];
}

export type PackValueExpression =
  | { kind: 'literal'; value: unknown }
  | { kind: 'reference'; source: 'input' | 'checkpoint' | 'engine'; path: string }
  | { kind: 'step'; stepId: string; path: string };

export interface PackExecutionStep {
  id: string;
  title: string;
  kind: 'engine' | 'capability' | 'review';
  operation?: 'run' | 'revise' | 'review' | 'deliver';
  capabilityId?: string;
  input: PackValueExpression;
  outputKey: string;
  requiresReview?: boolean;
}

export interface PackExecutionDeclaration {
  id: string;
  operation: 'run' | 'revise' | 'review' | 'deliver';
  /** Signed host semantics; optional only for legacy immutable manifests. */
  purpose?: 'preflight' | 'business' | 'delivery';
  deliveryScope?: 'ordinary' | 'sensitive';
  steps: PackExecutionStep[];
}

export interface ProfessionalPackBundleManifest {
  schemaVersion: typeof PROFESSIONAL_PACK_BUNDLE_SCHEMA_VERSION;
  packId: string;
  version: string;
  releaseId: string;
  publisherId: typeof PROFESSIONAL_PACK_PUBLISHER_ID;
  minHostVersion: string;
  hostApiVersion: typeof PROFESSIONAL_PACK_HOST_API_VERSION;
  rolePack: RolePackManifest;
  runtime: PackRuntimeDeclaration;
  workspace: PackWorkspaceDeclaration;
  executions: PackExecutionDeclaration[];
  capabilities: PackCapabilityRequirement[];
  /** Sensitive tasks are sealed by the host before persistence or portable backup. */
  privacy?: { classification: 'sensitive' };
  files: PackFileDescriptor[];
}

export interface PackSignature {
  algorithm: 'Ed25519';
  keyId: string;
  value: string;
}

export interface ProfessionalPackEnvelope {
  manifest: ProfessionalPackBundleManifest;
  signature: PackSignature;
}

export interface PackCatalogItem {
  packId: string;
  name: string;
  description: string;
  publisherId: typeof PROFESSIONAL_PACK_PUBLISHER_ID;
  latest: ProfessionalPackBundleManifest;
  archiveSha256: string;
  archiveBytes: number;
  publishedAt: string;
  revoked?: boolean;
  minimumSafeVersion?: string;
}

export interface PackCatalogResponse {
  /** local means no online catalog is configured; packs contains no fabricated remote entries. */
  source?: 'remote' | 'local';
  generatedAt: string;
  packs: PackCatalogItem[];
}

export interface PackDownloadTicket {
  packId: string;
  releaseId: string;
  downloadUrl: string;
  archiveSha256: string;
  archiveBytes: number;
  expiresAt: string;
}

export type PackInstallStatus =
  | 'not-installed'
  | 'checking'
  | 'available'
  | 'downloading'
  | 'verifying'
  | 'staging'
  | 'activating'
  | 'installed'
  | 'update-available'
  | 'awaiting-permission'
  | 'failed'
  | 'disabled'
  | 'revoked';

export interface PackInstallState {
  packId: string;
  status: PackInstallStatus;
  active?: ProfessionalPackOrigin;
  available?: ProfessionalPackOrigin;
  pinned?: boolean;
  progress?: number;
  error?: string;
  updatedAt: number;
}

export interface PackEngineInvocation {
  origin: ProfessionalPackOrigin;
  operation: 'run' | 'revise' | 'review' | 'deliver';
  input: unknown;
  checkpoint?: unknown;
}

export interface PackEngineOutput {
  output: unknown;
  checkpoint?: unknown;
  warnings?: string[];
}

export interface ProfessionalPackReviewIssue {
  id: string;
  fingerprint: string;
  revision: number;
  status: 'pending' | 'reviewed' | 'rejected';
  resolution: 'review' | 'revise';
  message: string;
  code?: string;
  severity?: 'info' | 'warning' | 'error';
  recordIds?: string[];
  candidateIds?: string[];
  sourceRefs?: Array<Record<string, unknown>>;
}

export interface ProfessionalPackReviewSummary {
  revision: number;
  total: number;
  pendingCount: number;
  reviewedCount: number;
  rejectedCount: number;
  reviseRequiredCount: number;
  readyForFinalDelivery: boolean;
}

export type ProfessionalPackDeliveryMode = 'draft' | 'final';

/** A byte hash bound to a resource in the signed release manifest, not to caller-provided JSON. */
export interface ProfessionalPackSignedRuleResource {
  ruleSetId: string;
  relativePath: string;
  sha256: string;
}

export type ProfessionalPackRuleBasis =
  | {
    kind: 'rule-free-deterministic';
    /** Why this work product is deterministic without external rule resources. */
    reason: string;
  }
  | {
    kind: 'no-cross-border-rule-required';
    /** Civil date of the compliance assessment with no active cross-border route. */
    asOf: string;
    reason: string;
  }
  | {
    kind: 'signed-rule-resources';
    /** Explicit civil date used to check every signed production rule. */
    asOf: string;
    resources: ProfessionalPackSignedRuleResource[];
  };

export type ProfessionalPackResolvedRuleBasis = ProfessionalPackRuleBasis | {
  kind: 'legacy-unclassified';
  reason: string;
};

export interface ProfessionalPackDeliveryClassification {
  mode: ProfessionalPackDeliveryMode;
  testDraft: boolean;
  readyForFinalDelivery: boolean;
  ruleBasis: ProfessionalPackResolvedRuleBasis;
}

export interface ProfessionalPackPublishedArtifact {
  kind: 'workbook' | 'explanation' | 'run' | 'manifest' | 'archive' | 'document' | 'other';
  name: string;
  path: string;
  type: string;
  size: number;
  sha256: string;
}

export interface ProfessionalPackPublication {
  published: true;
  generationId: string;
  lineageId: string;
  revision: number;
  artifacts: ProfessionalPackPublishedArtifact[];
  externalSubmission: false;
}

export interface ProfessionalPackPublicationContext {
  origin: ProfessionalPackOrigin;
  taskId: string;
  executionId: string;
  generationId: string;
  purpose?: PackExecutionDeclaration['purpose'];
  scope: PackExecutionDeclaration['deliveryScope'] | 'legacy-unclassified';
  planDigest: string;
  artifacts: ProfessionalPackPublishedArtifact[];
}

/** Real host output; classification is copied from the persisted archive manifest. */
export interface ProfessionalPackPublishReceipt {
  published: true;
  generationId: string;
  directory: string;
  artifacts: ProfessionalPackPublishedArtifact[];
  archive?: ProfessionalPackPublishedArtifact;
  externalSubmission: false;
  mode: ProfessionalPackDeliveryMode;
  testDraft: boolean;
  readyForFinalDelivery: boolean;
  ruleBasis: ProfessionalPackResolvedRuleBasis;
  classification: ProfessionalPackDeliveryClassification;
  /** Absent only in receipts persisted by legacy hosts. */
  publicationContext?: ProfessionalPackPublicationContext;
}

export interface ProfessionalPackResultEnvelope {
  schemaVersion: 1;
  revision?: number;
  currentStep?: string;
  issues?: ProfessionalPackReviewIssue[];
  reviewSummary?: ProfessionalPackReviewSummary;
  deliveryPreparations?: unknown[];
  publications?: ProfessionalPackPublication[];
  result: unknown;
}

export interface ProfessionalPackRuleSet {
  ruleSetId: string;
  version: string;
  jurisdiction: string;
  effectiveFrom: string;
  effectiveTo?: string | null;
  issuer: string;
  source: string;
  retrievedAt: string;
  reviewStatus: 'synthetic-not-official' | 'pending' | 'verified' | 'rejected';
  hash: string;
  synthetic: boolean;
  testOnly: boolean;
}

export interface ProfessionalPackOfficialSourceSnapshot {
  source: string;
  finalUrl: string;
  capturedAt: string;
  contentHash: string;
  status: 'pending' | 'verified' | 'invalid';
}

export interface PackCapabilityCall {
  capabilityId: string;
  apiVersion: '1.0.0';
  input: unknown;
}

export interface PackCapabilityGrant {
  id: string;
  packId: string;
  releaseDigest: string;
  capabilityId: string;
  createdAt: number;
  sourcePaths?: string[];
  outputRoot?: string;
  hosts?: string[];
}
