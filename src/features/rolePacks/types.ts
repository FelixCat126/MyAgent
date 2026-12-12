export const ROLE_PACK_API_VERSION = '1.0.0' as const;
export const ROLE_PACK_REGISTRY_VERSION = 1 as const;

export const ROLE_PACK_PERMISSIONS = [
  'files.read',
  'files.write',
  'network.read',
  'models.invoke',
  'tools.invoke',
  'documents.write',
] as const;

export type RolePackPermission = (typeof ROLE_PACK_PERMISSIONS)[number];
export type JsonSchema = Record<string, unknown>;
export type RolePackSchemaId = string;

/** Prompt material only. It is never evaluated as source code. */
export interface RolePackInstructions {
  system: string;
  guidelines: string[];
  outputContract?: string;
}

export interface RolePackIntent {
  id: string;
  name: string;
  description: string;
  inputSchemaRef: RolePackSchemaId;
  outputSchemaRef?: RolePackSchemaId;
  workflowRef?: string;
}

export type RolePackCapabilityKind = 'prompt' | 'data' | 'workflow' | 'tool' | 'document' | 'analysis';

export interface RolePackCapability {
  id: string;
  name: string;
  description: string;
  kind: RolePackCapabilityKind;
  /** ID of a schema, workflow, tool, template, or check. Prompt capabilities use "instructions". */
  ref: string;
}

export interface RolePackWorkflowStep {
  id: string;
  title: string;
  instructions: string;
  toolRefs?: string[];
  outputSchemaRef?: RolePackSchemaId;
  requiresReview?: boolean;
}

/** A reference to a host workflow plus a declarative outline, never an executable callback. */
export interface RolePackWorkflow {
  id: string;
  name: string;
  description: string;
  ref: string;
  steps: RolePackWorkflowStep[];
}

/** References a tool registered by the host. Package JSON cannot provide a tool implementation. */
export interface RolePackToolReference {
  id: string;
  name: string;
  description: string;
  target: string;
  permissions: RolePackPermission[];
}

export interface RolePackTemplateVariable {
  name: string;
  description: string;
  required: boolean;
}

export interface RolePackDocumentTemplate {
  id: string;
  name: string;
  description: string;
  format: 'markdown' | 'text';
  body: string;
  variables: RolePackTemplateVariable[];
}

interface RolePackCheckBase {
  id: string;
  name: string;
  description: string;
}

export type RolePackCheck =
  | (RolePackCheckBase & { kind: 'json-schema'; schemaRef: RolePackSchemaId })
  | (RolePackCheckBase & { kind: 'required-fields'; fields: string[] })
  | (RolePackCheckBase & { kind: 'evidence' })
  | (RolePackCheckBase & { kind: 'legal-citation' })
  | (RolePackCheckBase & { kind: 'loss-calculation' });

export interface RolePackCheckIssue {
  code: string;
  path: string;
  message: string;
}

export interface RolePackCheckOutput {
  passed: boolean;
  output: unknown;
  issues: RolePackCheckIssue[];
}

export interface RolePackEvalExpectation {
  /** Expected result of the deterministic check, not whether the eval itself should pass. */
  passed: boolean;
  issueCodes?: string[];
  /** Recursively matched as a subset of the check output. */
  output?: unknown;
}

export interface RolePackEvalCase {
  id: string;
  name: string;
  description?: string;
  checkId: string;
  input: unknown;
  expected: RolePackEvalExpectation;
}

/**
 * Versioned, declarative role package. Schemas, workflows, tool references,
 * document templates, checks, and eval cases intentionally have separate fields.
 */
export interface RolePackManifest {
  id: string;
  version: string;
  apiVersion: string;
  name: string;
  description: string;
  instructions: RolePackInstructions;
  intents: RolePackIntent[];
  schemas: Record<RolePackSchemaId, JsonSchema>;
  workflows: RolePackWorkflow[];
  tools: RolePackToolReference[];
  capabilities: RolePackCapability[];
  permissions: RolePackPermission[];
  templates: RolePackDocumentTemplate[];
  checks: RolePackCheck[];
  evalCases: RolePackEvalCase[];
  /** Optional model-routing metadata; contains literal keywords only, never executable regex. */
  routing?: { kind: 'legal' | 'code'; includes: string[] };
}

export type RolePackSource = 'builtin' | 'installed' | 'official';

export interface RolePackEvalResult {
  caseId: string;
  name: string;
  checkId: string;
  passed: boolean;
  detail: string;
  actual: RolePackCheckOutput;
}

export interface RolePackTestResult {
  rolePackId: string;
  version: string;
  passed: boolean;
  total: number;
  passedCount: number;
  cases: RolePackEvalResult[];
  testedAt: number;
}

export interface RolePackVersionRecord {
  version: string;
  manifest: RolePackManifest;
  source: RolePackSource;
  installedAt: number;
  /** Empty by default. Declaring a permission never grants it. */
  grantedPermissions: RolePackPermission[];
  active: boolean;
  lastTest?: RolePackTestResult;
}

export interface RolePackRecord {
  id: string;
  activeVersion: string;
  manifest: RolePackManifest;
  source: RolePackSource;
  versionCount: number;
  installedAt: number;
  updatedAt: number;
  grantedPermissions: RolePackPermission[];
  lastTest?: RolePackTestResult;
}

export interface RolePackInstallRequest {
  manifest: RolePackManifest;
  /** Defaults to true. Older installed versions remain available either way. */
  activate?: boolean;
  /** Defaults to [] and must be a subset of manifest.permissions. */
  grantedPermissions?: RolePackPermission[];
}

export type RolePackInstallInput = RolePackManifest | RolePackInstallRequest;

export interface RolePackTestRequest {
  id: string;
  version?: string;
}

export interface RolePackRollbackRequest {
  id: string;
  version: string;
}

export type RolePackErrorCode =
  | 'ROLE_PACK_NOT_FOUND'
  | 'ROLE_PACK_VERSION_NOT_FOUND'
  | 'ROLE_PACK_VERSION_EXISTS'
  | 'ROLE_PACK_MANIFEST_INVALID'
  | 'ROLE_PACK_API_INCOMPATIBLE'
  | 'ROLE_PACK_PERMISSION_DENIED'
  | 'ROLE_PACK_PERMISSION_UNDECLARED';

export interface RolePackFailure {
  ok: false;
  error: string;
  code?: RolePackErrorCode;
}

export type RolePackInstallResponse = { ok: true; pack: RolePackRecord } | RolePackFailure;
export type RolePackTestResponse = { ok: true; result: RolePackTestResult } | RolePackFailure;
export type RolePackRollbackResponse = { ok: true; pack: RolePackRecord } | RolePackFailure;

/** Preload-facing API names. The main thread owns the actual bridge and shared type wiring. */
export interface RolePacksAPI {
  rolePacksList(): Promise<RolePackRecord[]>;
  rolePacksInstall(input: RolePackInstallInput): Promise<RolePackInstallResponse>;
  rolePacksListVersions(arg: { id: string }): Promise<RolePackVersionRecord[]>;
  rolePacksTest(arg: RolePackTestRequest): Promise<RolePackTestResponse>;
  rolePacksRollback(arg: RolePackRollbackRequest): Promise<RolePackRollbackResponse>;
}

export type RolePackAPI = RolePacksAPI;

export const ROLE_PACKS_IPC_CHANNELS = {
  list: 'rolePacks:list',
  install: 'rolePacks:install',
  listVersions: 'rolePacks:list-versions',
  test: 'rolePacks:test',
  rollback: 'rolePacks:rollback',
} as const;

export const ROLE_PACK_IPC_CHANNELS = ROLE_PACKS_IPC_CHANNELS;
