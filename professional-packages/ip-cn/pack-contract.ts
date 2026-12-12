// Structural mirror of host API 1.0.0; intentionally no application-src import.
import type { RolePackManifest, RolePackPermission } from './role-pack-contract';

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
  | { kind: 'table' | 'result-table'; id: string; label: string; path: string; columns: Array<{ key: string; label: string; path: string }> }
  | { kind: 'review-list' | 'artifact-list' | 'qa' | 'text'; id: string; label: string; path: string };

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
  /** Explicit declaration binding prevents same-operation actions from becoming ambiguous. */
  executionId?: string;
  requiresConfirmation?: boolean;
  confirmationLabel?: string;
}

export interface PackWorkspaceDeclaration {
  schemaVersion: 1;
  views: PackUiView[];
  actions: PackUiAction[];
}

export interface PackCapabilityRequirement {
  id: string;
  apiVersion: '1.0.0';
  permission: RolePackPermission;
  hosts?: string[];
}

export type PackValueExpression =
  | { kind: 'literal'; value: unknown }
  | { kind: 'reference'; source: 'input' | 'checkpoint'; path: string }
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
