import { canonicalJson } from '../entitlement/canonical';
import { validateDeclarativeJson, validateRolePackManifest } from '../rolePacks/manifest';
import { compareRolePackVersions, parseRolePackSemver } from '../rolePacks/semver';
import { ROLE_PACK_PERMISSIONS, type RolePackPermission } from '../rolePacks/types';
import { professionalPackLimits, type ProfessionalPackLimits } from './limits';
import {
  assertNoPackPathCollisions,
  assertProfessionalPackPath,
  isProfessionalPackId,
  isProfessionalPackReleaseId,
  isSha256,
} from './paths';
import {
  PROFESSIONAL_PACK_BUNDLE_SCHEMA_VERSION,
  PROFESSIONAL_PACK_HOST_API_VERSION,
  PROFESSIONAL_PACK_PUBLISHER_ID,
  type PackCapabilityRequirement,
  type PackFileDescriptor,
  type PackUiControl,
  type ProfessionalPackBundleManifest,
  type ProfessionalPackEnvelope,
} from './types';

export interface PackManifestValidationOptions {
  hostVersion?: string;
  hostApiVersion?: string;
  limits?: Partial<ProfessionalPackLimits>;
  /** An embedding host may provide its capability registry; unknown IDs are then rejected. */
  allowedCapabilityIds?: readonly string[];
  allowedCapabilityHosts?: readonly string[];
}

export class ProfessionalPackValidationError extends Error {
  constructor(readonly issues: readonly string[]) {
    super(issues.join('; '));
    this.name = 'ProfessionalPackValidationError';
  }
}

const MANIFEST_KEYS = ['schemaVersion', 'packId', 'version', 'releaseId', 'publisherId', 'minHostVersion', 'hostApiVersion', 'rolePack', 'runtime', 'workspace', 'executions', 'capabilities', 'files', 'privacy'];
const MANIFEST_REQUIRED_KEYS = MANIFEST_KEYS.filter((key) => key !== 'privacy');
const RUNTIME_KEYS = ['kind', 'apiVersion', 'entry', 'memoryBytes', 'timeoutMs', 'maxOutputBytes'];
const WORKSPACE_KEYS = ['schemaVersion', 'views', 'actions', 'sourceDiscovery', 'chat'];
const VIEW_KEYS = ['id', 'label', 'description', 'controls'];
const ACTION_KEYS = ['id', 'label', 'operation', 'viewId', 'executionId', 'requiresConfirmation', 'confirmationLabel'];
const CAPABILITY_KEYS = ['id', 'apiVersion', 'permission', 'hosts'];
const FILE_KEYS = ['path', 'size', 'sha256'];
const SIGNATURE_KEYS = ['algorithm', 'keyId', 'value'];
const ID = /^[a-z][a-z0-9._-]{0,63}$/;
const KEY_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const CONTROL_ID = /^[a-z][a-z0-9._-]{0,63}$/;
const UI_PATH = /^[a-zA-Z_$][a-zA-Z0-9_$-]*(?:\.[a-zA-Z_$][a-zA-Z0-9_$-]*|\[\d+\])*$/;
const EXECUTION_PATH = /^(?:\$|[a-zA-Z_$][a-zA-Z0-9_$-]*)(?:\.[a-zA-Z_$][a-zA-Z0-9_$-]*|\[\d+\])*$/;
const HTML_LIKE = /<\/?[a-z][^>]*>|javascript\s*:|\bon[a-z]+\s*=/i;
const ACCEPT = new Set(['xlsx', 'csv', 'docx', 'pdf', 'txt', 'md', 'png', 'jpg', 'jpeg']);
const BLOCKED_UI_SEGMENTS = new Set(['__proto__', 'prototype', 'constructor']);

function isRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value) as object | null;
  return prototype === Object.prototype || prototype === null;
}

function keys(value: Record<string, unknown>, allowed: readonly string[], at: string, errors: string[]): void {
  for (const key of Object.keys(value)) if (!allowed.includes(key)) errors.push(`${at}.${key} is not allowed`);
}

function required(value: Record<string, unknown>, names: readonly string[], at: string, errors: string[]): void {
  for (const name of names) if (value[name] === undefined) errors.push(`${at}.${name} is required`);
}

function nonEmpty(value: unknown, at: string, errors: string[], max = 4096, optional = false): value is string {
  if (optional && value === undefined) return false;
  if (typeof value !== 'string' || !value.trim() || value.length > max) {
    errors.push(`${at} must be a non-empty string of at most ${max} characters`);
    return false;
  }
  return true;
}

function bool(value: unknown, at: string, errors: string[], optional = true): void {
  if ((!optional || value !== undefined) && typeof value !== 'boolean') errors.push(`${at} must be a boolean`);
}

function jsonDepthAndNodes(input: unknown, limits: ProfessionalPackLimits): string[] {
  const errors: string[] = [];
  let nodes = 0;
  const ancestors = new WeakSet<object>();
  const visit = (value: unknown, depth: number): void => {
    nodes += 1;
    if (nodes > limits.maxNodes) { errors.push('envelope exceeds the JSON node limit'); return; }
    if (depth > limits.maxDepth) { errors.push('envelope exceeds the JSON depth limit'); return; }
    if (!value || typeof value !== 'object') return;
    if (ancestors.has(value)) { errors.push('envelope contains a cycle'); return; }
    ancestors.add(value);
    if (Array.isArray(value)) for (const item of value) visit(item, depth + 1);
    else for (const item of Object.values(value as Record<string, unknown>)) visit(item, depth + 1);
    ancestors.delete(value);
  };
  visit(input, 0);
  return [...new Set(errors)];
}

function validUiPath(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 256 && UI_PATH.test(value)
    && !value.split(/[.[\]]/).some((segment) => BLOCKED_UI_SEGMENTS.has(segment));
}

function validateControl(input: unknown, at: string, errors: string[], controlIds: Set<string>, depth: number): void {
  if (!isRecord(input)) { errors.push(`${at} must be an object`); return; }
  if (depth > 8) { errors.push(`${at} exceeds the UI nesting limit`); return; }
  const kind = input.kind;
  const basicKinds = ['text', 'textarea', 'number', 'checkbox', 'date', 'json'];
  const finalKinds = ['review-list', 'artifact-list', 'qa'];
  if (typeof kind !== 'string') { errors.push(`${at}.kind is required`); return; }
  if (basicKinds.includes(kind)) keys(input, ['kind', 'id', 'label', 'path', 'required', 'placeholder'], at, errors);
  else if (kind === 'select') keys(input, ['kind', 'id', 'label', 'path', 'required', 'options'], at, errors);
  else if (kind === 'source-picker') keys(input, ['kind', 'id', 'label', 'path', 'accept', 'multiple'], at, errors);
  else if (kind === 'array') keys(input, ['kind', 'id', 'label', 'path', 'itemFields', 'minItems', 'maxItems'], at, errors);
  else if (kind === 'table' || kind === 'result-table') keys(input, ['kind', 'id', 'label', 'path', 'columns'], at, errors);
  else if (finalKinds.includes(kind)) keys(input, ['kind', 'id', 'label', 'path'], at, errors);
  else { errors.push(`${at}.kind is not in the UI whitelist`); return; }
  required(input, ['kind', 'id', 'label', 'path'], at, errors);
  if (typeof input.id !== 'string' || !CONTROL_ID.test(input.id) || controlIds.has(input.id)) errors.push(`${at}.id is invalid or duplicated`);
  else controlIds.add(input.id);
  nonEmpty(input.label, `${at}.label`, errors, 256);
  if (!validUiPath(input.path)) errors.push(`${at}.path is not a safe declarative data path`);
  if (basicKinds.includes(kind) || kind === 'select') bool(input.required, `${at}.required`, errors);
  if (basicKinds.includes(kind) && input.placeholder !== undefined) nonEmpty(input.placeholder, `${at}.placeholder`, errors, 512);
  if (kind === 'select') {
    if (!Array.isArray(input.options) || !input.options.length || input.options.length > 256) errors.push(`${at}.options must contain 1-256 entries`);
    else {
      const values = new Set<string>();
      input.options.forEach((option, index) => {
        const optionAt = `${at}.options[${index}]`;
        if (!isRecord(option)) { errors.push(`${optionAt} must be an object`); return; }
        keys(option, ['value', 'label'], optionAt, errors);
        required(option, ['value', 'label'], optionAt, errors);
        nonEmpty(option.value, `${optionAt}.value`, errors, 256);
        nonEmpty(option.label, `${optionAt}.label`, errors, 256);
        if (typeof option.value === 'string') {
          if (values.has(option.value)) errors.push(`${optionAt}.value is duplicated`);
          values.add(option.value);
        }
      });
    }
  }
  if (kind === 'source-picker') {
    bool(input.multiple, `${at}.multiple`, errors);
    if (!Array.isArray(input.accept) || !input.accept.length || input.accept.some((item) => typeof item !== 'string' || !ACCEPT.has(item))) {
      errors.push(`${at}.accept contains an unsupported file type`);
    } else if (new Set(input.accept).size !== input.accept.length) errors.push(`${at}.accept contains duplicates`);
  }
  if (kind === 'array') {
    for (const name of ['minItems', 'maxItems']) {
      const value = input[name];
      if (value !== undefined && (!Number.isSafeInteger(value) || Number(value) < 0 || Number(value) > 10_000)) errors.push(`${at}.${name} is invalid`);
    }
    if (typeof input.minItems === 'number' && typeof input.maxItems === 'number' && input.minItems > input.maxItems) errors.push(`${at} has minItems > maxItems`);
    if (!Array.isArray(input.itemFields) || !input.itemFields.length || input.itemFields.length > 128) errors.push(`${at}.itemFields must contain 1-128 controls`);
    else input.itemFields.forEach((field, index) => validateControl(field, `${at}.itemFields[${index}]`, errors, controlIds, depth + 1));
  }
  if (kind === 'table' || kind === 'result-table') {
    if (!Array.isArray(input.columns) || !input.columns.length || input.columns.length > 128) errors.push(`${at}.columns must contain 1-128 entries`);
    else {
      const columnKeys = new Set<string>();
      input.columns.forEach((column, index) => {
        const columnAt = `${at}.columns[${index}]`;
        if (!isRecord(column)) { errors.push(`${columnAt} must be an object`); return; }
        keys(column, ['key', 'label', 'path'], columnAt, errors);
        required(column, ['key', 'label', 'path'], columnAt, errors);
        if (typeof column.key !== 'string' || !CONTROL_ID.test(column.key) || columnKeys.has(column.key)) errors.push(`${columnAt}.key is invalid or duplicated`);
        else columnKeys.add(column.key);
        nonEmpty(column.label, `${columnAt}.label`, errors, 256);
        if (!validUiPath(column.path)) errors.push(`${columnAt}.path is invalid`);
      });
    }
  }
}

function validateWorkspace(input: unknown, errors: string[]): void {
  if (!isRecord(input)) { errors.push('manifest.workspace must be an object'); return; }
  keys(input, WORKSPACE_KEYS, 'manifest.workspace', errors);
  required(input, ['schemaVersion', 'views', 'actions'], 'manifest.workspace', errors);
  if (input.schemaVersion !== 1) errors.push('manifest.workspace.schemaVersion must be 1');
  const viewIds = new Set<string>();
  const controlIds = new Set<string>();
  if (!Array.isArray(input.views) || !input.views.length || input.views.length > 64) errors.push('manifest.workspace.views must contain 1-64 views');
  else input.views.forEach((view, index) => {
    const at = `manifest.workspace.views[${index}]`;
    if (!isRecord(view)) { errors.push(`${at} must be an object`); return; }
    keys(view, VIEW_KEYS, at, errors);
    required(view, ['id', 'label', 'controls'], at, errors);
    if (typeof view.id !== 'string' || !ID.test(view.id) || viewIds.has(view.id)) errors.push(`${at}.id is invalid or duplicated`);
    else viewIds.add(view.id);
    nonEmpty(view.label, `${at}.label`, errors, 256);
    if (view.description !== undefined) nonEmpty(view.description, `${at}.description`, errors, 2048);
    if (!Array.isArray(view.controls) || view.controls.length > 256) errors.push(`${at}.controls must be an array of at most 256 controls`);
    else view.controls.forEach((control, controlIndex) => validateControl(control, `${at}.controls[${controlIndex}]`, errors, controlIds, 0));
  });
  const actionIds = new Set<string>();
  if (!Array.isArray(input.actions) || input.actions.length > 64) errors.push('manifest.workspace.actions must be an array of at most 64 actions');
  else input.actions.forEach((action, index) => {
    const at = `manifest.workspace.actions[${index}]`;
    if (!isRecord(action)) { errors.push(`${at} must be an object`); return; }
    keys(action, ACTION_KEYS, at, errors);
    required(action, ['id', 'label', 'operation', 'viewId'], at, errors);
    if (typeof action.id !== 'string' || !ID.test(action.id) || actionIds.has(action.id)) errors.push(`${at}.id is invalid or duplicated`);
    else actionIds.add(action.id);
    nonEmpty(action.label, `${at}.label`, errors, 256);
    if (!['run', 'revise', 'review', 'deliver'].includes(String(action.operation))) errors.push(`${at}.operation is invalid`);
    if (typeof action.viewId !== 'string' || !viewIds.has(action.viewId)) errors.push(`${at}.viewId references an unknown view`);
    if (action.executionId !== undefined && (typeof action.executionId !== 'string' || !ID.test(action.executionId))) errors.push(`${at}.executionId is invalid`);
    bool(action.requiresConfirmation, `${at}.requiresConfirmation`, errors);
    if (action.confirmationLabel !== undefined) nonEmpty(action.confirmationLabel, `${at}.confirmationLabel`, errors, 256);
  });
  if (input.sourceDiscovery !== undefined) {
    const discovery = input.sourceDiscovery;
    if (!isRecord(discovery)) errors.push('manifest.workspace.sourceDiscovery must be an object');
    else {
      keys(discovery, ['executionId', 'sourceControlId', 'targetPath'], 'manifest.workspace.sourceDiscovery', errors);
      required(discovery, ['executionId', 'sourceControlId', 'targetPath'], 'manifest.workspace.sourceDiscovery', errors);
      if (typeof discovery.executionId !== 'string' || !ID.test(discovery.executionId)) errors.push('manifest.workspace.sourceDiscovery.executionId is invalid');
      if (typeof discovery.sourceControlId !== 'string' || !CONTROL_ID.test(discovery.sourceControlId)) errors.push('manifest.workspace.sourceDiscovery.sourceControlId is invalid');
      if (!validUiPath(discovery.targetPath)) errors.push('manifest.workspace.sourceDiscovery.targetPath is invalid');
      const controls = Array.isArray(input.views)
        ? input.views.flatMap((view) => isRecord(view) && Array.isArray(view.controls) ? view.controls : []) : [];
      const source = controls.find((control) => isRecord(control) && control.id === discovery.sourceControlId);
      if (!source || source.kind !== 'source-picker' || source.multiple !== true
        || !Array.isArray(source.accept) || !source.accept.includes('xlsx') || !source.accept.includes('csv')) {
        errors.push('manifest.workspace.sourceDiscovery.sourceControlId must reference a multi XLSX/CSV source-picker');
      }
      const target = controls.find((control) => isRecord(control) && control.path === discovery.targetPath);
      if (!target || target.kind !== 'array') errors.push('manifest.workspace.sourceDiscovery.targetPath must reference a source array');
    }
  }
  if (input.chat !== undefined) {
    const chat = input.chat;
    if (!isRecord(chat)) errors.push('manifest.workspace.chat must be an object');
    else {
      keys(chat, ['executionId', 'actionId', 'attachments', 'urls'], 'manifest.workspace.chat', errors);
      required(chat, ['executionId', 'actionId', 'attachments', 'urls'], 'manifest.workspace.chat', errors);
      if (typeof chat.executionId !== 'string' || !ID.test(chat.executionId) || typeof chat.actionId !== 'string' || !actionIds.has(chat.actionId)) errors.push('manifest.workspace.chat must reference a signed execution and action');
      bool(chat.attachments, 'manifest.workspace.chat.attachments', errors);
      bool(chat.urls, 'manifest.workspace.chat.urls', errors);
    }
  }
}

function validateRuntime(input: unknown, files: PackFileDescriptor[], errors: string[]): void {
  if (!isRecord(input)) { errors.push('manifest.runtime must be an object'); return; }
  keys(input, RUNTIME_KEYS, 'manifest.runtime', errors);
  required(input, RUNTIME_KEYS, 'manifest.runtime', errors);
  if (input.kind !== 'quickjs' || input.apiVersion !== PROFESSIONAL_PACK_HOST_API_VERSION) errors.push('manifest.runtime requires quickjs host API 1.0.0');
  try { assertProfessionalPackPath(input.entry, String(input.entry)); } catch (error) { errors.push(error instanceof Error ? error.message : String(error)); }
  if (typeof input.entry === 'string' && !input.entry.toLowerCase().endsWith('.js')) errors.push('manifest.runtime.entry must be a sandboxed .js file');
  if (typeof input.entry === 'string' && !files.some((file) => file.path === input.entry)) errors.push('manifest.runtime.entry is not declared in manifest.files');
  const bounds: Array<[string, number, number]> = [
    ['memoryBytes', 1024 * 1024, 64 * 1024 * 1024],
    ['timeoutMs', 1, 30_000],
    ['maxOutputBytes', 1, 8 * 1024 * 1024],
  ];
  for (const [name, minimum, maximum] of bounds) {
    const value = input[name];
    if (!Number.isSafeInteger(value) || Number(value) < minimum || Number(value) > maximum) errors.push(`manifest.runtime.${name} must be an integer in [${minimum}, ${maximum}]`);
  }
}

function validateCapabilities(input: unknown, rolePermissions: Set<string>, options: PackManifestValidationOptions, errors: string[]): void {
  if (!Array.isArray(input) || input.length > 128) { errors.push('manifest.capabilities must be an array of at most 128 requirements'); return; }
  const ids = new Set<string>();
  input.forEach((item, index) => {
    const at = `manifest.capabilities[${index}]`;
    if (!isRecord(item)) { errors.push(`${at} must be an object`); return; }
    keys(item, CAPABILITY_KEYS, at, errors);
    required(item, ['id', 'apiVersion', 'permission'], at, errors);
    if (typeof item.id !== 'string' || !ID.test(item.id) || ids.has(item.id)) errors.push(`${at}.id is invalid or duplicated`);
    else ids.add(item.id);
    if (options.allowedCapabilityIds && (typeof item.id !== 'string' || !options.allowedCapabilityIds.includes(item.id))) errors.push(`${at}.id is not registered by the host`);
    if (item.apiVersion !== PROFESSIONAL_PACK_HOST_API_VERSION) errors.push(`${at}.apiVersion is incompatible`);
    if (typeof item.permission !== 'string' || !ROLE_PACK_PERMISSIONS.includes(item.permission as RolePackPermission)) errors.push(`${at}.permission is unknown`);
    else if (!rolePermissions.has(item.permission)) errors.push(`${at}.permission is not declared by rolePack.permissions`);
    if (item.hosts !== undefined) {
      if (!Array.isArray(item.hosts) || !item.hosts.length || item.hosts.length > 32) errors.push(`${at}.hosts must contain 1-32 host IDs`);
      else {
        if (new Set(item.hosts).size !== item.hosts.length) errors.push(`${at}.hosts contains duplicates`);
        for (const host of item.hosts) {
          if (typeof host !== 'string' || !/^[a-z][a-z0-9._:/-]{0,127}$/.test(host)) errors.push(`${at}.hosts contains an invalid host ID`);
          else if (options.allowedCapabilityHosts && !options.allowedCapabilityHosts.includes(host)) errors.push(`${at}.hosts references an unregistered host`);
        }
      }
    }
  });
}

function validExecutionPath(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 256 && EXECUTION_PATH.test(value)
    && !value.split(/[.[\]$]/).some((segment) => BLOCKED_UI_SEGMENTS.has(segment));
}

function containsHtml(value: unknown): boolean {
  if (typeof value === 'string') return HTML_LIKE.test(value);
  if (Array.isArray(value)) return value.some(containsHtml);
  if (isRecord(value)) return Object.values(value).some(containsHtml);
  return false;
}

function validateExecutionInput(input: unknown, at: string, previousSteps: ReadonlySet<string>, errors: string[]): void {
  if (!isRecord(input)) { errors.push(`${at} must be a literal/input/checkpoint/prior-step expression object`); return; }
  if (input.kind === 'literal') {
    keys(input, ['kind', 'value'], at, errors);
    required(input, ['kind', 'value'], at, errors);
    if (containsHtml(input.value)) errors.push(`${at}.value must be data, not HTML/markup`);
    return;
  }
  if (input.kind === 'reference') {
    keys(input, ['kind', 'source', 'path'], at, errors);
    required(input, ['kind', 'source', 'path'], at, errors);
    if (!['input', 'checkpoint', 'engine'].includes(input.source as string)) errors.push(`${at}.source must be input, checkpoint or engine`);
    if (!validExecutionPath(input.path)) errors.push(`${at}.path must be a constrained JSON path`);
    return;
  }
  if (input.kind === 'step') {
    keys(input, ['kind', 'stepId', 'path'], at, errors);
    required(input, ['kind', 'stepId', 'path'], at, errors);
    if (typeof input.stepId !== 'string' || !previousSteps.has(input.stepId)) errors.push(`${at}.stepId must reference a prior step in the same execution`);
    if (!validExecutionPath(input.path)) errors.push(`${at}.path must be a constrained JSON path`);
    return;
  }
  errors.push(`${at}.kind is not allowed; arbitrary expressions and functions are forbidden`);
}

function validateExecutions(input: unknown, capabilities: unknown, errors: string[]): void {
  const capabilityIds = new Set(Array.isArray(capabilities) ? capabilities.flatMap((item) => isRecord(item) && typeof item.id === 'string' ? [item.id] : []) : []);
  if (!Array.isArray(input) || !input.length || input.length > 64) { errors.push('manifest.executions must contain 1-64 declarations'); return; }
  const executionIds = new Set<string>();
  input.forEach((execution, executionIndex) => {
    const at = `manifest.executions[${executionIndex}]`;
    if (!isRecord(execution)) { errors.push(`${at} must be an object`); return; }
    keys(execution, ['id', 'operation', 'purpose', 'deliveryScope', 'steps'], at, errors);
    required(execution, ['id', 'operation', 'steps'], at, errors);
    if (typeof execution.id !== 'string' || !ID.test(execution.id) || executionIds.has(execution.id)) errors.push(`${at}.id is invalid or duplicated`);
    else executionIds.add(execution.id);
    if (!['run', 'revise', 'review', 'deliver'].includes(String(execution.operation))) errors.push(`${at}.operation is invalid`);
    if (execution.purpose !== undefined && !['preflight', 'business', 'delivery'].includes(String(execution.purpose))) {
      errors.push(`${at}.purpose is invalid`);
    }
    if (execution.purpose === 'preflight' && execution.operation !== 'run') errors.push(`${at}.preflight must use run`);
    if (execution.purpose === 'delivery' && execution.operation !== 'deliver') errors.push(`${at}.delivery must use deliver`);
    if (execution.deliveryScope !== undefined && (!['ordinary', 'sensitive'].includes(String(execution.deliveryScope))
      || execution.operation !== 'deliver' || execution.purpose !== 'delivery')) {
      errors.push(`${at}.deliveryScope requires an explicit delivery execution`);
    }
    if (!Array.isArray(execution.steps) || !execution.steps.length || execution.steps.length > 128) { errors.push(`${at}.steps must contain 1-128 steps`); return; }
    const stepIds = new Set<string>();
    const outputKeys = new Set<string>();
    execution.steps.forEach((step, stepIndex) => {
      const stepAt = `${at}.steps[${stepIndex}]`;
      if (!isRecord(step)) { errors.push(`${stepAt} must be an object`); return; }
      keys(step, ['id', 'title', 'kind', 'operation', 'capabilityId', 'input', 'outputKey', 'requiresReview'], stepAt, errors);
      required(step, ['id', 'title', 'kind', 'input', 'outputKey'], stepAt, errors);
      if (typeof step.id !== 'string' || !ID.test(step.id) || stepIds.has(step.id)) errors.push(`${stepAt}.id is invalid or duplicated`);
      nonEmpty(step.title, `${stepAt}.title`, errors, 256);
      if (containsHtml(step.title)) errors.push(`${stepAt}.title cannot contain HTML`);
      if (!['engine', 'capability', 'review'].includes(String(step.kind))) errors.push(`${stepAt}.kind is invalid`);
      if (step.kind === 'engine') {
        if (!['run', 'revise', 'review', 'deliver'].includes(String(step.operation))) errors.push(`${stepAt}.operation is required for an engine step`);
        if (step.capabilityId !== undefined) errors.push(`${stepAt}.capabilityId is only valid for capability steps`);
      } else if (step.kind === 'capability') {
        if (typeof step.capabilityId !== 'string' || !capabilityIds.has(step.capabilityId)) errors.push(`${stepAt}.capabilityId must reference manifest.capabilities`);
        if (step.operation !== undefined) errors.push(`${stepAt}.operation is only valid for engine steps`);
      } else if (step.kind === 'review') {
        if (step.operation !== undefined || step.capabilityId !== undefined) errors.push(`${stepAt} review steps cannot declare engine/capability targets`);
      }
      if (typeof step.outputKey !== 'string' || !CONTROL_ID.test(step.outputKey) || outputKeys.has(step.outputKey)) errors.push(`${stepAt}.outputKey is invalid or duplicated`);
      else outputKeys.add(step.outputKey);
      bool(step.requiresReview, `${stepAt}.requiresReview`, errors);
      validateExecutionInput(step.input, `${stepAt}.input`, stepIds, errors);
      if (typeof step.id === 'string' && ID.test(step.id)) stepIds.add(step.id);
    });
  });
}

function validateFiles(input: unknown, runtimeEntry: unknown, limits: ProfessionalPackLimits, errors: string[]): PackFileDescriptor[] {
  if (!Array.isArray(input) || !input.length || input.length > limits.maxFiles) {
    errors.push(`manifest.files must contain 1-${limits.maxFiles} files`);
    return [];
  }
  const files: PackFileDescriptor[] = [];
  let total = 0;
  input.forEach((item, index) => {
    const at = `manifest.files[${index}]`;
    if (!isRecord(item)) { errors.push(`${at} must be an object`); return; }
    keys(item, FILE_KEYS, at, errors);
    required(item, FILE_KEYS, at, errors);
    try { assertProfessionalPackPath(item.path, typeof runtimeEntry === 'string' ? runtimeEntry : undefined); }
    catch (error) { errors.push(error instanceof Error ? error.message : String(error)); }
    if (!Number.isSafeInteger(item.size) || Number(item.size) < 0 || Number(item.size) > limits.maxFileBytes) errors.push(`${at}.size exceeds the per-file limit`);
    else {
      total += Number(item.size);
      if (total > limits.maxTotalBytes) errors.push('manifest.files exceeds the expanded size limit');
    }
    if (!isSha256(item.sha256)) errors.push(`${at}.sha256 must be lowercase SHA-256 hex`);
    if (typeof item.path === 'string' && typeof item.size === 'number' && typeof item.sha256 === 'string') files.push(item as unknown as PackFileDescriptor);
  });
  const paths = input.flatMap((item) => isRecord(item) && typeof item.path === 'string' ? [item.path] : []);
  try { assertNoPackPathCollisions(paths); } catch (error) { errors.push(error instanceof Error ? error.message : String(error)); }
  return files;
}

export function validateProfessionalPackBundleManifest(input: unknown, options: PackManifestValidationOptions = {}): string[] {
  const limits = professionalPackLimits(options.limits);
  if (!isRecord(input)) return ['manifest must be a plain object'];
  const errors: string[] = [...validateDeclarativeJson(input, 'manifest'), ...jsonDepthAndNodes(input, limits)];
  if (errors.length) return [...new Set(errors)];
  keys(input, MANIFEST_KEYS, 'manifest', errors);
  required(input, MANIFEST_REQUIRED_KEYS, 'manifest', errors);
  if (input.schemaVersion !== PROFESSIONAL_PACK_BUNDLE_SCHEMA_VERSION) errors.push('manifest.schemaVersion must be 1');
  if (!isProfessionalPackId(input.packId)) errors.push('manifest.packId is invalid');
  if (!isProfessionalPackReleaseId(input.releaseId)) errors.push('manifest.releaseId is invalid');
  if (typeof input.version !== 'string' || input.version.length > 64 || !parseRolePackSemver(input.version)) errors.push('manifest.version must be valid semver of at most 64 characters');
  if (input.publisherId !== PROFESSIONAL_PACK_PUBLISHER_ID) errors.push('manifest.publisherId is not trusted');
  const hostApiVersion = options.hostApiVersion ?? PROFESSIONAL_PACK_HOST_API_VERSION;
  if (input.hostApiVersion !== PROFESSIONAL_PACK_HOST_API_VERSION || input.hostApiVersion !== hostApiVersion) errors.push('manifest.hostApiVersion is incompatible with the host');
  if (typeof input.minHostVersion !== 'string' || input.minHostVersion.length > 64 || !parseRolePackSemver(input.minHostVersion)) errors.push('manifest.minHostVersion must be valid semver of at most 64 characters');
  else if (options.hostVersion !== undefined) {
    if (!parseRolePackSemver(options.hostVersion)) throw new Error('The configured host version is not valid semver');
    if (compareRolePackVersions(input.minHostVersion as string, options.hostVersion) > 0) errors.push('manifest.minHostVersion is newer than the host');
  }
  if (input.privacy !== undefined && (!isRecord(input.privacy)
    || Object.keys(input.privacy).some((key) => key !== 'classification')
    || input.privacy.classification !== 'sensitive')) errors.push('manifest.privacy must declare only classification: sensitive');
  if (isRecord(input.rolePack)) {
    if (input.rolePack.id !== input.packId || input.rolePack.version !== input.version) errors.push('RolePack id/version must exactly match the bundle packId/version');
  }
  for (const error of validateRolePackManifest(input.rolePack, PROFESSIONAL_PACK_HOST_API_VERSION)) errors.push(`rolePack: ${error}`);
  const rolePermissions = new Set(isRecord(input.rolePack) && Array.isArray(input.rolePack.permissions)
    ? input.rolePack.permissions.filter((item): item is string => typeof item === 'string') : []);
  const files = validateFiles(input.files, isRecord(input.runtime) ? input.runtime.entry : undefined, limits, errors);
  validateRuntime(input.runtime, files, errors);
  validateWorkspace(input.workspace, errors);
  validateCapabilities(input.capabilities, rolePermissions, options, errors);
  validateExecutions(input.executions, input.capabilities, errors);
  if (!errors.length) {
    const bytes = new TextEncoder().encode(canonicalJson(input)).byteLength;
    if (bytes > limits.maxManifestBytes) errors.push('canonical manifest exceeds the size limit');
  }
  return [...new Set(errors)];
}

export function assertProfessionalPackBundleManifest(input: unknown, options: PackManifestValidationOptions = {}): ProfessionalPackBundleManifest {
  const errors = validateProfessionalPackBundleManifest(input, options);
  if (errors.length) throw new ProfessionalPackValidationError(errors);
  return JSON.parse(canonicalJson(input)) as ProfessionalPackBundleManifest;
}

export function validateProfessionalPackEnvelope(input: unknown, options: PackManifestValidationOptions = {}): string[] {
  const limits = professionalPackLimits(options.limits);
  const errors = [...validateDeclarativeJson(input, 'envelope'), ...jsonDepthAndNodes(input, limits)];
  if (!isRecord(input)) return [...new Set([...errors, 'envelope must be a plain object'])];
  if (errors.length) return [...new Set(errors)];
  keys(input, ['manifest', 'signature'], 'envelope', errors);
  required(input, ['manifest', 'signature'], 'envelope', errors);
  errors.push(...validateProfessionalPackBundleManifest(input.manifest, options));
  if (!isRecord(input.signature)) errors.push('envelope.signature must be an object');
  else {
    keys(input.signature, SIGNATURE_KEYS, 'envelope.signature', errors);
    required(input.signature, SIGNATURE_KEYS, 'envelope.signature', errors);
    if (input.signature.algorithm !== 'Ed25519') errors.push('envelope.signature.algorithm must be Ed25519');
    if (typeof input.signature.keyId !== 'string' || !KEY_ID.test(input.signature.keyId)) errors.push('envelope.signature.keyId is invalid');
    if (typeof input.signature.value !== 'string' || input.signature.value.length > 256 || !input.signature.value) errors.push('envelope.signature.value is invalid');
  }
  if (!errors.length && new TextEncoder().encode(canonicalJson(input)).byteLength > limits.maxEnvelopeBytes) errors.push('envelope exceeds the size limit');
  return [...new Set(errors)];
}

export function assertProfessionalPackEnvelope(input: unknown, options: PackManifestValidationOptions = {}): ProfessionalPackEnvelope {
  const errors = validateProfessionalPackEnvelope(input, options);
  if (errors.length) throw new ProfessionalPackValidationError(errors);
  return JSON.parse(canonicalJson(input)) as ProfessionalPackEnvelope;
}

export function canonicalProfessionalPackManifest(manifest: ProfessionalPackBundleManifest): string {
  return canonicalJson(manifest);
}

export type { PackCapabilityRequirement, PackUiControl };
