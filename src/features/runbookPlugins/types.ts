export const RUNBOOK_PLUGIN_API_VERSION = '1.0.0' as const;
export const RUNBOOK_PLUGIN_TEMPLATE_VERSION = 2 as const;
export const RUNBOOK_PLUGIN_CAPABILITIES = ['network', 'writeFile', 'paidModel', 'sideEffects'] as const;

export type RunbookPluginCapability = (typeof RUNBOOK_PLUGIN_CAPABILITIES)[number];
export type JsonSchema = Record<string, unknown>;

export interface RunbookPluginPermissionOptions {
  network?: boolean;
  writeFile?: boolean;
  paidModel?: boolean;
  sideEffects?: boolean | readonly string[];
}

/** Array form is canonical. Object and top-level legacy flags are accepted by migration/normalization. */
export type RunbookPluginPermissions = readonly RunbookPluginCapability[] | RunbookPluginPermissionOptions;

export interface RunbookPluginManifest {
  id: string;
  version: string;
  apiVersion: string;
  kind: string;
  inputSchema: JsonSchema;
  outputSchema: JsonSchema;
  permissions: RunbookPluginPermissions;
  /** Legacy/explicit capability flags; false or omission never grants a capability. */
  network?: boolean;
  writeFile?: boolean;
  paidModel?: boolean;
  sideEffects?: boolean | readonly string[];
}

export interface RunbookPluginTestCase {
  name: string;
  args: Record<string, unknown>;
  expect?: { equals?: unknown; contains?: string; rejects?: boolean };
}

export interface RunbookPluginTemplate {
  templateVersion: typeof RUNBOOK_PLUGIN_TEMPLATE_VERSION;
  manifest: RunbookPluginManifest;
  /** Synchronous function body evaluated by the existing custom-tool sandbox with `args`. */
  code: string;
  tests: RunbookPluginTestCase[];
}

export type RunbookPluginRegisterRequest = RunbookPluginTemplate & { enabled?: boolean };

export interface RunbookPluginRecord extends RunbookPluginTemplate {
  enabled: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface RunbookPluginTestResult {
  pluginId: string;
  version: string;
  passed: boolean;
  checks: Array<{ name: string; ok: boolean; detail: string }>;
  results?: unknown[];
}

export type RunbookPluginCapabilityRequest = Partial<Record<RunbookPluginCapability, boolean>>;

export interface RunbookPluginExecuteRequest {
  id: string;
  /** Optional exact registered version guard for Runbook checkpoints. */
  version?: string;
  input: Record<string, unknown>;
  /** Main-process approval is mandatory for declared write/side-effect plugins unless explicitly true. */
  approved?: boolean;
  /** Capabilities requested by a host executor; undeclared capabilities are rejected. */
  capabilities?: RunbookPluginCapabilityRequest;
}

export interface RunbookPluginExecutionResult {
  pluginId: string;
  version: string;
  kind: string;
  output: unknown;
  executedAt: number;
}

export type RunbookPluginErrorCode =
  | 'PLUGIN_NOT_FOUND'
  | 'PLUGIN_DISABLED'
  | 'PLUGIN_VERSION_INCOMPATIBLE'
  | 'PLUGIN_PERMISSION_DENIED'
  | 'APPROVAL_REQUIRED'
  | 'PLUGIN_INPUT_INVALID'
  | 'PLUGIN_OUTPUT_INVALID'
  | 'PLUGIN_TEST_FAILED';

export interface RunbookPluginFailure {
  ok: false;
  error: string;
  code?: RunbookPluginErrorCode;
}

export type RunbookPluginRegisterResponse = { ok: true; plugin: RunbookPluginRecord } | RunbookPluginFailure;
export type RunbookPluginSetEnabledResponse = { ok: true; plugin: RunbookPluginRecord } | RunbookPluginFailure;
export type RunbookPluginTestResponse = { ok: true; result: RunbookPluginTestResult } | RunbookPluginFailure;
export type RunbookPluginExecuteResponse = { ok: true; result: RunbookPluginExecutionResult } | RunbookPluginFailure;

export interface RunbookPluginsAPI {
  runbookPluginsRegister(arg: RunbookPluginRegisterRequest): Promise<RunbookPluginRegisterResponse>;
  runbookPluginsList(): Promise<RunbookPluginRecord[]>;
  runbookPluginsSetEnabled(arg: { id: string; enabled: boolean }): Promise<RunbookPluginSetEnabledResponse>;
  runbookPluginsTest(arg: { id: string }): Promise<RunbookPluginTestResponse>;
  runbookPluginsExecute(arg: RunbookPluginExecuteRequest): Promise<RunbookPluginExecuteResponse>;
}

export const RUNBOOK_PLUGINS_IPC_CHANNELS = {
  register: 'runbookPlugins:register',
  list: 'runbookPlugins:list',
  setEnabled: 'runbookPlugins:set-enabled',
  test: 'runbookPlugins:test',
  execute: 'runbookPlugins:execute',
} as const;
