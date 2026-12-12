import type { PackWorkspaceDeclaration } from '../packs/types';

export const PACK_WORKSPACE_SCHEMA_VERSION = 1 as const;

/**
 * Bounds for a workspace alone, before it is embedded in a professional pack.
 * These limits are deliberately lower than the container manifest limits.
 */
export const WORKSPACE_DECLARATION_LIMITS = Object.freeze({
  maxBytes: 512 * 1024,
  maxDepth: 24,
  maxNodes: 20_000,
  maxArrayNesting: 8,
  maxViews: 64,
  maxActions: 64,
  maxControlsPerView: 256,
  maxItemFields: 128,
  maxTableColumns: 128,
  maxSelectOptions: 256,
  maxArrayItems: 10_000,
});

const WORKSPACE_KEYS = ['schemaVersion', 'views', 'actions', 'sourceDiscovery', 'chat'] as const;
const WORKSPACE_REQUIRED_KEYS = ['schemaVersion', 'views', 'actions'] as const;
const CHAT_KEYS = ['executionId', 'actionId', 'attachments', 'urls'] as const;
const VIEW_KEYS = ['id', 'label', 'description', 'controls'] as const;
const ACTION_KEYS = ['id', 'label', 'operation', 'viewId', 'executionId', 'requiresConfirmation', 'confirmationLabel'] as const;
const BASE_CONTROL_KEYS = ['kind', 'id', 'label', 'path'] as const;
const BASIC_CONTROL_KEYS = [...BASE_CONTROL_KEYS, 'required', 'placeholder'] as const;
const SELECT_CONTROL_KEYS = [...BASE_CONTROL_KEYS, 'required', 'options'] as const;
const SOURCE_CONTROL_KEYS = [...BASE_CONTROL_KEYS, 'accept', 'multiple'] as const;
const ARRAY_CONTROL_KEYS = [...BASE_CONTROL_KEYS, 'itemFields', 'minItems', 'maxItems'] as const;
const TABLE_CONTROL_KEYS = [...BASE_CONTROL_KEYS, 'columns'] as const;
const OPERATIONS = new Set(['run', 'revise', 'review', 'deliver']);
const BASIC_KINDS = new Set(['text', 'textarea', 'number', 'checkbox', 'date', 'json']);
const RESULT_KINDS = new Set(['review-list', 'artifact-list', 'qa']);
const TABLE_KINDS = new Set(['table', 'result-table']);
const CONTROL_KINDS = new Set([...BASIC_KINDS, ...RESULT_KINDS, ...TABLE_KINDS, 'select', 'source-picker', 'array']);
const ACCEPTED_SOURCE_TYPES = new Set(['xlsx', 'csv', 'docx', 'pdf', 'txt', 'md', 'png', 'jpg', 'jpeg']);
const ID = /^[a-z][a-z0-9._-]{0,63}$/;
const UI_PATH = /^[a-zA-Z_$][a-zA-Z0-9_$-]*(?:\.[a-zA-Z_$][a-zA-Z0-9_$-]*|\[\d+\])*$/;
const BLOCKED_KEYS = new Set(['__proto__', 'prototype', 'constructor']);
const EVENT_KEY = /^on[a-z]/i;
const HTML_CONTENT = /<\s*\/?\s*[a-z!][^>]*>|<!--|<!\[CDATA\[|&(?:lt|gt|quot|apos|amp);/i;
const URL_CONTENT = /(?:\b(?:https?|ftp|file|data|blob|mailto|tel|javascript|vbscript):|(?:^|[\s("'=])\/\/[^\s]+|\bwww\.[^\s]+|(?:^|[\s("'=])[a-z][a-z0-9+.-]{1,31}:[^\s])/i;
const SCRIPT_CONTENT = /\b(?:eval|Function|setTimeout|setInterval)\s*\(|\bfunction(?:\s+[A-Za-z_$]|\s*\()|=>|\b(?:document|window|globalThis|localStorage|sessionStorage)\s*(?:\.|\[)|\b(?:const|let|var)\s+[A-Za-z_$]/;
const EVENT_CONTENT = /\bon[a-z][a-z0-9_-]*\s*=/i;
const EXCEL_RANGE_TEXT = /^[a-zA-Z]{1,3}\d+:[a-zA-Z]{1,3}\d+$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value) as object | null;
  return prototype === Object.prototype || prototype === null;
}

function checkKeys(value: Record<string, unknown>, allowed: readonly string[], at: string, errors: string[]): void {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) errors.push(`${at}.${key} is not in the declaration whitelist`);
  }
}

function requireKeys(value: Record<string, unknown>, required: readonly string[], at: string, errors: string[]): void {
  for (const key of required) {
    if (value[key] === undefined) errors.push(`${at}.${key} is required`);
  }
}

function nonEmptyString(value: unknown, at: string, errors: string[], maxLength: number, optional = false): value is string {
  if (optional && value === undefined) return false;
  if (typeof value !== 'string' || !value.trim() || value.length > maxLength) {
    errors.push(`${at} must be a non-empty string of at most ${maxLength} characters`);
    return false;
  }
  return true;
}

function optionalBoolean(value: unknown, at: string, errors: string[]): void {
  if (value !== undefined && typeof value !== 'boolean') errors.push(`${at} must be a boolean`);
}

function validId(value: unknown): value is string {
  return typeof value === 'string' && ID.test(value);
}

function validPath(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 256 || !UI_PATH.test(value)) return false;
  return !value.split(/[.[\]]/).some((segment) => BLOCKED_KEYS.has(segment));
}

function unsafeTextReason(value: string): string | null {
  if (HTML_CONTENT.test(value)) return 'HTML is not allowed';
  if (URL_CONTENT.test(value) && !EXCEL_RANGE_TEXT.test(value)) return 'URLs and URI schemes are not allowed';
  if (EVENT_CONTENT.test(value)) return 'inline event handlers are not allowed';
  if (SCRIPT_CONTENT.test(value)) return 'JavaScript is not allowed';
  return null;
}

interface JsonInspection {
  errors: string[];
  serializable: boolean;
}

/** Rejects executable/non-JSON data before any declaration fields are interpreted. */
function inspectJson(input: unknown): JsonInspection {
  const errors: string[] = [];
  const ancestors = new WeakSet<object>();
  let nodes = 0;
  let serializable = true;

  const visit = (value: unknown, at: string, depth: number): void => {
    nodes += 1;
    if (nodes > WORKSPACE_DECLARATION_LIMITS.maxNodes) {
      errors.push('declaration exceeds the JSON node limit');
      return;
    }
    if (depth > WORKSPACE_DECLARATION_LIMITS.maxDepth) {
      errors.push('declaration exceeds the JSON depth limit');
      serializable = false;
      return;
    }
    if (value === null || typeof value === 'boolean') return;
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) {
        errors.push(`${at} must be a finite number`);
        serializable = false;
      }
      return;
    }
    if (typeof value === 'string') {
      const reason = unsafeTextReason(value);
      if (reason) errors.push(`${at}: ${reason}`);
      return;
    }
    if (typeof value !== 'object') {
      errors.push(`${at} must contain only serializable JSON data; functions and executable values are forbidden`);
      serializable = false;
      return;
    }
    if (ancestors.has(value)) {
      errors.push(`${at} contains a circular reference`);
      serializable = false;
      return;
    }
    if (!Array.isArray(value) && !isRecord(value)) {
      errors.push(`${at} must be a plain JSON object`);
      serializable = false;
      return;
    }
    ancestors.add(value);
    if (Array.isArray(value)) {
      if (value.length > WORKSPACE_DECLARATION_LIMITS.maxNodes) {
        errors.push(`${at} exceeds the array length limit`);
        serializable = false;
      }
      for (let index = 0; index < value.length && nodes <= WORKSPACE_DECLARATION_LIMITS.maxNodes; index += 1) {
        if (!Object.prototype.hasOwnProperty.call(value, index)) {
          errors.push(`${at}[${index}] must not be a sparse array entry`);
          serializable = false;
          continue;
        }
        visit(value[index], `${at}[${index}]`, depth + 1);
      }
    } else {
      for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
        if (BLOCKED_KEYS.has(key)) {
          errors.push(`${at}.${key} is a forbidden prototype key`);
          serializable = false;
        }
        if (EVENT_KEY.test(key)) errors.push(`${at}.${key} is a forbidden event function field`);
        visit(child, `${at}.${key}`, depth + 1);
      }
    }
    ancestors.delete(value);
  };

  visit(input, 'declaration', 0);
  return { errors: [...new Set(errors)], serializable };
}

function validateControl(
  input: unknown,
  at: string,
  errors: string[],
  controlIds: Set<string>,
  arrayNesting: number,
): void {
  if (!isRecord(input)) {
    errors.push(`${at} must be a plain object`);
    return;
  }
  if (arrayNesting > WORKSPACE_DECLARATION_LIMITS.maxArrayNesting) {
    errors.push(`${at} exceeds the array nesting limit`);
    return;
  }

  const kind = input.kind;
  if (typeof kind !== 'string' || !CONTROL_KINDS.has(kind)) {
    errors.push(`${at}.kind is not in the UI control whitelist`);
    return;
  }

  if (BASIC_KINDS.has(kind)) checkKeys(input, BASIC_CONTROL_KEYS, at, errors);
  else if (kind === 'select') checkKeys(input, SELECT_CONTROL_KEYS, at, errors);
  else if (kind === 'source-picker') checkKeys(input, SOURCE_CONTROL_KEYS, at, errors);
  else if (kind === 'array') checkKeys(input, ARRAY_CONTROL_KEYS, at, errors);
  else if (TABLE_KINDS.has(kind)) checkKeys(input, TABLE_CONTROL_KEYS, at, errors);
  else checkKeys(input, BASE_CONTROL_KEYS, at, errors);

  requireKeys(input, BASE_CONTROL_KEYS, at, errors);
  if (!validId(input.id) || controlIds.has(input.id)) errors.push(`${at}.id is invalid or duplicated`);
  else controlIds.add(input.id);
  nonEmptyString(input.label, `${at}.label`, errors, 256);
  if (!validPath(input.path)) errors.push(`${at}.path is not a safe declarative data path`);

  if (BASIC_KINDS.has(kind)) {
    optionalBoolean(input.required, `${at}.required`, errors);
    if (input.placeholder !== undefined) nonEmptyString(input.placeholder, `${at}.placeholder`, errors, 512);
  }

  if (kind === 'select') {
    requireKeys(input, ['options'], at, errors);
    optionalBoolean(input.required, `${at}.required`, errors);
    if (!Array.isArray(input.options) || input.options.length < 1 || input.options.length > WORKSPACE_DECLARATION_LIMITS.maxSelectOptions) {
      errors.push(`${at}.options must contain 1-${WORKSPACE_DECLARATION_LIMITS.maxSelectOptions} entries`);
    } else {
      const values = new Set<string>();
      input.options.forEach((option, index) => {
        const optionAt = `${at}.options[${index}]`;
        if (!isRecord(option)) {
          errors.push(`${optionAt} must be a plain object`);
          return;
        }
        checkKeys(option, ['value', 'label'], optionAt, errors);
        requireKeys(option, ['value', 'label'], optionAt, errors);
        nonEmptyString(option.value, `${optionAt}.value`, errors, 256);
        nonEmptyString(option.label, `${optionAt}.label`, errors, 256);
        if (typeof option.value === 'string') {
          if (values.has(option.value)) errors.push(`${optionAt}.value is duplicated`);
          values.add(option.value);
        }
      });
    }
  }

  if (kind === 'source-picker') {
    requireKeys(input, ['accept'], at, errors);
    optionalBoolean(input.multiple, `${at}.multiple`, errors);
    if (!Array.isArray(input.accept) || input.accept.length < 1 || input.accept.length > ACCEPTED_SOURCE_TYPES.size
      || input.accept.some((item) => typeof item !== 'string' || !ACCEPTED_SOURCE_TYPES.has(item))) {
      errors.push(`${at}.accept contains an unsupported file type`);
    } else if (new Set(input.accept).size !== input.accept.length) {
      errors.push(`${at}.accept contains duplicates`);
    }
  }

  if (kind === 'array') {
    requireKeys(input, ['itemFields'], at, errors);
    for (const key of ['minItems', 'maxItems'] as const) {
      const value = input[key];
      if (value !== undefined && (!Number.isSafeInteger(value) || Number(value) < 0 || Number(value) > WORKSPACE_DECLARATION_LIMITS.maxArrayItems)) {
        errors.push(`${at}.${key} must be an integer in [0, ${WORKSPACE_DECLARATION_LIMITS.maxArrayItems}]`);
      }
    }
    if (typeof input.minItems === 'number' && typeof input.maxItems === 'number' && input.minItems > input.maxItems) {
      errors.push(`${at}.minItems must not exceed maxItems`);
    }
    if (!Array.isArray(input.itemFields) || input.itemFields.length < 1 || input.itemFields.length > WORKSPACE_DECLARATION_LIMITS.maxItemFields) {
      errors.push(`${at}.itemFields must contain 1-${WORKSPACE_DECLARATION_LIMITS.maxItemFields} controls`);
    } else {
      input.itemFields.forEach((field, index) => {
        validateControl(field, `${at}.itemFields[${index}]`, errors, controlIds, arrayNesting + 1);
      });
    }
  }

  if (TABLE_KINDS.has(kind)) {
    requireKeys(input, ['columns'], at, errors);
    if (!Array.isArray(input.columns) || input.columns.length < 1 || input.columns.length > WORKSPACE_DECLARATION_LIMITS.maxTableColumns) {
      errors.push(`${at}.columns must contain 1-${WORKSPACE_DECLARATION_LIMITS.maxTableColumns} entries`);
    } else {
      const columnKeys = new Set<string>();
      input.columns.forEach((column, index) => {
        const columnAt = `${at}.columns[${index}]`;
        if (!isRecord(column)) {
          errors.push(`${columnAt} must be a plain object`);
          return;
        }
        checkKeys(column, ['key', 'label', 'path'], columnAt, errors);
        requireKeys(column, ['key', 'label', 'path'], columnAt, errors);
        if (!validId(column.key) || columnKeys.has(column.key)) errors.push(`${columnAt}.key is invalid or duplicated`);
        else columnKeys.add(column.key);
        nonEmptyString(column.label, `${columnAt}.label`, errors, 256);
        if (!validPath(column.path)) errors.push(`${columnAt}.path is not a safe declarative data path`);
      });
    }
  }
}

/** Returns an empty list only for a fully whitelisted, serializable version-1 declaration. */
export function validateWorkspaceDeclaration(input: unknown): string[] {
  const inspection = inspectJson(input);
  const errors = [...inspection.errors];

  if (inspection.serializable) {
    try {
      const bytes = new TextEncoder().encode(JSON.stringify(input)).byteLength;
      if (bytes > WORKSPACE_DECLARATION_LIMITS.maxBytes) {
        errors.push(`declaration exceeds the ${WORKSPACE_DECLARATION_LIMITS.maxBytes}-byte size limit`);
      }
    } catch {
      errors.push('declaration must be serializable JSON');
    }
  }

  if (!isRecord(input)) {
    errors.push('declaration must be a plain object');
    return [...new Set(errors)];
  }
  checkKeys(input, WORKSPACE_KEYS, 'declaration', errors);
  requireKeys(input, WORKSPACE_REQUIRED_KEYS, 'declaration', errors);
  if (input.schemaVersion !== PACK_WORKSPACE_SCHEMA_VERSION) errors.push('declaration.schemaVersion must be 1');

  const viewIds = new Set<string>();
  const controlIds = new Set<string>();
  if (!Array.isArray(input.views) || input.views.length < 1 || input.views.length > WORKSPACE_DECLARATION_LIMITS.maxViews) {
    errors.push(`declaration.views must contain 1-${WORKSPACE_DECLARATION_LIMITS.maxViews} views`);
  } else {
    input.views.forEach((view, index) => {
      const at = `declaration.views[${index}]`;
      if (!isRecord(view)) {
        errors.push(`${at} must be a plain object`);
        return;
      }
      checkKeys(view, VIEW_KEYS, at, errors);
      requireKeys(view, ['id', 'label', 'controls'], at, errors);
      if (!validId(view.id) || viewIds.has(view.id)) errors.push(`${at}.id is invalid or duplicated`);
      else viewIds.add(view.id);
      nonEmptyString(view.label, `${at}.label`, errors, 256);
      if (view.description !== undefined) nonEmptyString(view.description, `${at}.description`, errors, 2048);
      if (!Array.isArray(view.controls) || view.controls.length > WORKSPACE_DECLARATION_LIMITS.maxControlsPerView) {
        errors.push(`${at}.controls must contain at most ${WORKSPACE_DECLARATION_LIMITS.maxControlsPerView} controls`);
      } else {
        view.controls.forEach((control, controlIndex) => {
          validateControl(control, `${at}.controls[${controlIndex}]`, errors, controlIds, 0);
        });
      }
    });
  }

  const actionIds = new Set<string>();
  if (!Array.isArray(input.actions) || input.actions.length > WORKSPACE_DECLARATION_LIMITS.maxActions) {
    errors.push(`declaration.actions must contain at most ${WORKSPACE_DECLARATION_LIMITS.maxActions} actions`);
  } else {
    input.actions.forEach((action, index) => {
      const at = `declaration.actions[${index}]`;
      if (!isRecord(action)) {
        errors.push(`${at} must be a plain object`);
        return;
      }
      checkKeys(action, ACTION_KEYS, at, errors);
      requireKeys(action, ['id', 'label', 'operation', 'viewId'], at, errors);
      if (!validId(action.id) || actionIds.has(action.id)) errors.push(`${at}.id is invalid or duplicated`);
      else actionIds.add(action.id);
      nonEmptyString(action.label, `${at}.label`, errors, 256);
      if (typeof action.operation !== 'string' || !OPERATIONS.has(action.operation)) {
        errors.push(`${at}.operation must be one of run, revise, review, deliver`);
      }
      if (typeof action.viewId !== 'string' || !viewIds.has(action.viewId)) {
        errors.push(`${at}.viewId references an unknown view`);
      }
      if (action.executionId !== undefined && !validId(action.executionId)) errors.push(`${at}.executionId is invalid`);
      optionalBoolean(action.requiresConfirmation, `${at}.requiresConfirmation`, errors);
      if (action.confirmationLabel !== undefined) nonEmptyString(action.confirmationLabel, `${at}.confirmationLabel`, errors, 256);
    });
  }

  if (input.sourceDiscovery !== undefined) {
    if (!isRecord(input.sourceDiscovery)) {
      errors.push('declaration.sourceDiscovery must be a plain object');
    } else {
      const discovery = input.sourceDiscovery;
      checkKeys(discovery, ['executionId', 'sourceControlId', 'targetPath'], 'declaration.sourceDiscovery', errors);
      requireKeys(discovery, ['executionId', 'sourceControlId', 'targetPath'], 'declaration.sourceDiscovery', errors);
      if (!validId(discovery.executionId)) errors.push('declaration.sourceDiscovery.executionId is invalid');
      if (!validId(discovery.sourceControlId)) errors.push('declaration.sourceDiscovery.sourceControlId is invalid');
      if (!validPath(discovery.targetPath)) errors.push('declaration.sourceDiscovery.targetPath is invalid');
      const controls = Array.isArray(input.views)
        ? input.views.flatMap((view) => isRecord(view) && Array.isArray(view.controls) ? view.controls : []) : [];
      const source = controls.find((control) => isRecord(control) && control.id === discovery.sourceControlId);
      if (!source || source.kind !== 'source-picker' || source.multiple !== true
        || !Array.isArray(source.accept) || !source.accept.includes('xlsx') || !source.accept.includes('csv')) {
        errors.push('declaration.sourceDiscovery.sourceControlId must reference a multi XLSX/CSV source-picker');
      }
      const target = controls.find((control) => isRecord(control) && control.path === discovery.targetPath);
      if (!target || target.kind !== 'array') {
        errors.push('declaration.sourceDiscovery.targetPath must reference a top-level source array');
      }
    }
  }

  if (input.chat !== undefined) {
    if (!isRecord(input.chat)) {
      errors.push('declaration.chat must be a plain object');
    } else {
      checkKeys(input.chat, CHAT_KEYS, 'declaration.chat', errors);
      requireKeys(input.chat, CHAT_KEYS, 'declaration.chat', errors);
      if (!validId(input.chat.executionId)) errors.push('declaration.chat.executionId is invalid');
      if (!validId(input.chat.actionId)) errors.push('declaration.chat.actionId is invalid');
      if (typeof input.chat.attachments !== 'boolean' || typeof input.chat.urls !== 'boolean') {
        errors.push('declaration.chat attachments/urls must be boolean');
      }
    }
  }

  return [...new Set(errors)];
}

export class WorkspaceDeclarationValidationError extends Error {
  constructor(readonly issues: readonly string[]) {
    super(issues.join('; '));
    this.name = 'WorkspaceDeclarationValidationError';
  }
}

export function assertWorkspaceDeclaration(input: unknown): PackWorkspaceDeclaration {
  const issues = validateWorkspaceDeclaration(input);
  if (issues.length) throw new WorkspaceDeclarationValidationError(issues);
  return JSON.parse(JSON.stringify(input)) as PackWorkspaceDeclaration;
}
