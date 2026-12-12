import type { PackUiControl, PackUiView } from '../packs/types';
import type { PackWorkspaceDraftRestore, PackWorkspaceInput } from './types';
import {
  cloneWorkspaceData,
  cloneWorkspaceInput,
  getWorkspaceValue,
  setWorkspaceValue,
} from './workspaceData';

export const RESULT_KINDS = new Set(['review-list', 'artifact-list', 'qa']);
export const BASIC_KINDS = new Set(['text', 'textarea', 'number', 'checkbox', 'date', 'json']);

export type ResultLookup = { found: true; value: unknown } | { found: false };
export type ResultState = 'not-generated' | 'not-applicable' | 'empty' | 'value';

export type BasicControl = {
  kind: 'text' | 'textarea' | 'number' | 'checkbox' | 'date' | 'json';
  id: string;
  label: string;
  path: string;
  required?: boolean;
  placeholder?: string;
};

export function isResultControl(control: PackUiControl): boolean {
  return RESULT_KINDS.has(control.kind) || control.kind === 'result-table'
    || control.path === 'output' || control.path.startsWith('output.')
    || control.path === 'latest' || control.path.startsWith('latest.')
    || control.path === 'checkpoint' || control.path.startsWith('checkpoint.');
}

export function errorText(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}

export function textValue(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function defaultControlValue(control: PackUiControl): unknown {
  if (control.kind === 'json') return null;
  if (BASIC_KINDS.has(control.kind)) return control.kind === 'checkbox' ? false : '';
  switch (control.kind) {
    case 'array': {
      const minimum = control.minItems ?? 0;
      return Array.from({ length: minimum }, () => createArrayItem(control.itemFields));
    }
    case 'table': return [];
    case 'source-picker': return control.multiple ? [] : '';
    case 'result-table':
    case 'review-list':
    case 'artifact-list':
    case 'qa': return null;
    default: return '';
  }
}

export function createArrayItem(fields: PackUiControl[]): unknown {
  let item: unknown = {};
  for (const field of fields) {
    item = setWorkspaceValue(item, field.path, defaultControlValue(field));
  }
  return item;
}

export function createTableRow(control: Extract<PackUiControl, { kind: 'table' }>): Record<string, unknown> {
  let row: Record<string, unknown> = {};
  for (const column of control.columns) row = setWorkspaceValue(row, column.path, '') as Record<string, unknown>;
  return row;
}

export function initializeControlValue(root: Record<string, unknown>, control: PackUiControl): Record<string, unknown> {
  if (!control || typeof control !== 'object' || typeof control.path !== 'string' || isResultControl(control)) return root;
  if (control.kind === 'checkbox') {
    return getWorkspaceValue(root, control.path) === undefined
      ? setWorkspaceValue(root, control.path, false) as Record<string, unknown> : root;
  }
  if (control.kind !== 'array' || !Array.isArray(control.itemFields)) return root;
  let value = getWorkspaceValue(root, control.path);
  if (!Array.isArray(value)) {
    value = Array.from({ length: control.minItems ?? 0 }, () => createArrayItem(control.itemFields));
    root = setWorkspaceValue(root, control.path, value) as Record<string, unknown>;
  }
  if (!Array.isArray(value)) return root;
  let items = value;
  for (let index = 0; index < value.length; index += 1) {
    let item = value[index];
    for (const field of control.itemFields) {
      if (!isRecord(item)) break;
      item = initializeControlValue(item, field);
    }
    if (item !== value[index]) {
      if (items === value) items = [...value];
      items[index] = item;
    }
  }
  return items === value ? root : setWorkspaceValue(root, control.path, items) as Record<string, unknown>;
}

export function initializeWorkspaceInput(views: PackUiView[], initialInput?: PackWorkspaceInput): Record<string, unknown> {
  let input = cloneWorkspaceInput(initialInput);
  for (const view of views) {
    if (!Array.isArray(view.controls)) continue;
    for (const control of view.controls) input = initializeControlValue(input, control);
  }
  return input;
}

export function controlValueErrors(control: PackUiControl, value: unknown, context = ''): string[] {
  if (isResultControl(control)) return [];
  const label = context ? `${context} / ${control.label}` : control.label;
  if (control.kind === 'array') {
    const minimum = control.minItems ?? 0;
    if (!Array.isArray(value)) {
      if (value !== undefined && value !== null) return [`${label}必须是数组`];
      return minimum > 0 ? [`${label}至少需要 ${minimum} 项`] : [];
    }
    const maximum = control.maxItems ?? Number.POSITIVE_INFINITY;
    const errors = value.length < minimum ? [`${label}至少需要 ${minimum} 项`]
      : value.length > maximum ? [`${label}最多允许 ${maximum} 项，当前 ${value.length} 项`] : [];
    value.forEach((item, index) => {
      const itemLabel = `${label} ${index + 1}`;
      for (const field of control.itemFields) {
        errors.push(...controlValueErrors(field, getWorkspaceValue(item, field.path), itemLabel));
      }
    });
    return errors;
  }
  if (!('required' in control) || !control.required) return [];
  if (control.kind === 'checkbox') {
    return typeof value === 'boolean' ? [] : [`${label}必须明确为是或否`];
  }
  if (control.kind === 'number') {
    if (value === undefined || value === null || value === '') return [`${label}不能为空`];
    return typeof value === 'number' && Number.isFinite(value) ? [] : [`${label}必须是有效数字`];
  }
  if (control.kind === 'json') {
    return value === undefined || value === null || value === '' ? [`${label}不能为空`] : [];
  }
  if (control.kind === 'select' || control.kind === 'text' || control.kind === 'textarea' || control.kind === 'date') {
    return textValue(value).trim() ? [] : [`${label}不能为空`];
  }
  return [];
}

export function viewInputErrors(view: PackUiView, input: Record<string, unknown>): string[] {
  return view.controls.flatMap((control) => controlValueErrors(control, getWorkspaceValue(input, control.path)));
}

export function viewOwnsControlPath(view: PackUiView, path: string): boolean {
  return view.controls.some((control) => path === control.path
    || path.startsWith(`${control.path}[`) || path.startsWith(`${control.path}.`));
}

export function restoredDraftInput(
  current: Record<string, unknown>,
  restore: PackWorkspaceDraftRestore,
  views: PackUiView[],
): Record<string, unknown> {
  if (restore.mode === 'task') return initializeWorkspaceInput(views, restore.input);
  const view = views.find((candidate) => candidate.id === restore.viewId);
  if (!view) return current;
  let next = cloneWorkspaceInput(current);
  for (const control of view.controls) {
    if (isResultControl(control)) continue;
    const value = cloneWorkspaceData(getWorkspaceValue(restore.input, control.path));
    next = setWorkspaceValue(next, control.path, value) as Record<string, unknown>;
  }
  return initializeWorkspaceInput([view], next);
}

export function restoredJsonDrafts(
  current: Record<string, string>,
  restore: PackWorkspaceDraftRestore,
  views: PackUiView[],
): Record<string, string> {
  if (restore.mode === 'task') return { ...restore.jsonDrafts };
  const view = views.find((candidate) => candidate.id === restore.viewId);
  if (!view) return current;
  const next = { ...current };
  for (const path of Object.keys(next)) if (viewOwnsControlPath(view, path)) delete next[path];
  for (const [path, text] of Object.entries(restore.jsonDrafts)) {
    if (viewOwnsControlPath(view, path)) next[path] = text;
  }
  return next;
}

export function withoutOptionalControlBlanks(root: unknown, control: PackUiControl): unknown {
  if (isResultControl(control)) return root;
  if (control.kind === 'array') {
    const value = getWorkspaceValue(root, control.path);
    if (!Array.isArray(value)) return root;
    const items = value.map((item) => {
      let next = item;
      for (const field of control.itemFields) next = withoutOptionalControlBlanks(next, field);
      return next;
    }).filter((item) => item !== undefined);
    return setWorkspaceValue(root, control.path, items);
  }
  const required = 'required' in control && control.required;
  const value = getWorkspaceValue(root, control.path);
  const blank = value === undefined || value === '' || (control.kind === 'json' && value === null);
  return !required && blank ? setWorkspaceValue(root, control.path, undefined) : root;
}

export function pruneEmptyObjects(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(pruneEmptyObjects);
  if (!isRecord(value)) return value;
  const result: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    if (child === undefined) continue;
    const cleaned = pruneEmptyObjects(child);
    if (isRecord(child) && isRecord(cleaned) && !Object.keys(cleaned).length) continue;
    result[key] = cleaned;
  }
  return result;
}

export function actionInputForViews(views: PackUiView[], input: Record<string, unknown>, actionViewId?: string): Record<string, unknown> {
  let next = cloneWorkspaceInput(input);
  for (const view of views) {
    for (const control of view.controls) next = withoutOptionalControlBlanks(next, control) as Record<string, unknown>;
  }
  if (actionViewId) {
    const activeView = views.find((view) => view.id === actionViewId);
    const activeDelivery = activeView?.controls
      .filter((control) => !isResultControl(control) && (control.path === 'delivery' || control.path.startsWith('delivery.')))
      .map((control) => ({ path: control.path, value: getWorkspaceValue(next, control.path) })) ?? [];
    next = setWorkspaceValue(next, 'delivery', undefined) as Record<string, unknown>;
    for (const control of activeDelivery) {
      if (control.value !== undefined) next = setWorkspaceValue(next, control.path, control.value) as Record<string, unknown>;
    }
  }
  return pruneEmptyObjects(next) as Record<string, unknown>;
}
