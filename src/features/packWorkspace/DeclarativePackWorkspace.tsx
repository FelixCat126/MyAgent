import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FiAlertTriangle, FiFolder, FiPlay, FiPlus, FiShield, FiTrash2 } from 'react-icons/fi';
import type { PackUiAction, PackUiControl, PackUiView } from '../packs/types';
import type {
  DeclarativePackWorkspaceProps,
  PackSourcePickerControl,
} from './types';
import { validateWorkspaceDeclaration } from './validateWorkspaceDeclaration';
import { professionalPackResultEnvelope } from '../packs/resultEnvelope';
import type { ProfessionalPackResultEnvelope } from '../packs/types';
import type { ProfessionalPackSourceSelection } from '../packs/api';
import { WorkbookDiscoveryPanel } from './WorkbookDiscoveryPanel';
import {
  cloneWorkspaceData,
  cloneWorkspaceInput,
  getWorkspaceValue,
  setWorkspaceValue,
  stringifyWorkspaceValue,
} from './workspaceData';
import {
  actionInputForViews,
  BASIC_KINDS,
  createArrayItem,
  createTableRow,
  errorText,
  initializeWorkspaceInput,
  isRecord,
  isResultControl,
  restoredDraftInput,
  restoredJsonDrafts,
  RESULT_KINDS,
  textValue,
  viewInputErrors,
  viewOwnsControlPath,
  type BasicControl,
  type ResultLookup,
} from './workspaceModel';
import {
  ArtifactList,
  displayValue,
  ResultCollection,
  ResultEntry,
  resultStateFor,
  ResultStateNotice,
  sourceNames,
} from './WorkspaceResultView';

const inputClass = 'mt-1 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs text-stone-800 outline-none focus:border-cyan-600 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100';
const buttonClass = 'inline-flex items-center justify-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs text-stone-700 hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-600 dark:bg-slate-800/60 dark:text-slate-300 dark:hover:bg-slate-700';
const primaryButtonClass = 'inline-flex items-center justify-center gap-1.5 rounded-lg border border-cyan-800 bg-cyan-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-cyan-900 disabled:cursor-not-allowed disabled:opacity-45 dark:border-cyan-700 dark:bg-cyan-800 dark:hover:bg-cyan-700';
const panelClass = 'rounded-xl border border-stone-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900/30';
const labelClass = 'block text-[11px] font-medium text-stone-600 dark:text-slate-400';
const CONTROLLED_CHECKPOINT_RESULT_PATHS: Readonly<Record<string, string>> = {
  'checkpoint.publications': 'result.publications',
  'checkpoint.deliveryPreparations': 'result.deliveryPreparations',
};

function RequiredMark({ required }: { required?: boolean }): React.JSX.Element | null {
  return required ? <span className="ml-0.5 text-rose-600" aria-hidden="true">*</span> : null;
}

function JsonControl({ control, value, disabled, onChange, onError, rawDraft, onDraftChange }: {
  control: Extract<PackUiControl, { kind: 'json' }>;
  value: unknown;
  disabled: boolean;
  onChange: (value: unknown) => void;
  onError: (message: string) => void;
  rawDraft?: string;
  onDraftChange?: (text: string) => void;
}): React.JSX.Element {
  const serialized = value === undefined || value === '' ? '' : stringifyWorkspaceValue(value);
  const [draft, setDraft] = useState(rawDraft ?? serialized);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState(control.required && (!serialized || serialized === 'null') ? `${control.label}不能为空` : '');
  const errorId = `${React.useId()}-json-error`;
  useEffect(() => { if (!editing) setDraft(rawDraft ?? serialized); }, [editing, serialized, rawDraft]);
  useEffect(() => { onError(error); }, [error, onError]);
  // Clear the mount-time "required empty" error only when the value transitions from empty to
  // valid (external confirm/restore fills it). A user explicitly clearing the draft keeps the error.
  const previousSerializedRef = useRef(serialized);
  useEffect(() => {
    const previous = previousSerializedRef.current;
    previousSerializedRef.current = serialized;
    if (!editing && serialized && serialized !== 'null' && (!previous || previous === 'null')
      && error === `${control.label}不能为空`) {
      setError('');
    }
  }, [editing, serialized, error, control.label]);
  const reportError = (message: string) => { setError(message); };
  const commit = () => {
    setEditing(false);
    const text = draft.trim();
    if (!text) {
      if (control.required) reportError(`${control.label}不能为空`);
      else { onChange(undefined); reportError(''); }
      return;
    }
    if (new TextEncoder().encode(text).length > 512 * 1024) { reportError(`${control.label}不能超过 512 KiB`); return; }
    try {
      const parsed = JSON.parse(text) as unknown;
      if (control.required && parsed === null) { reportError(`${control.label}不能为 null`); return; }
      const cloned = cloneWorkspaceData(parsed);
      if (cloned === undefined) { reportError(`${control.label}包含不支持或嵌套过深的值`); return; }
      onChange(cloned);
      setDraft(stringifyWorkspaceValue(cloned));
      onDraftChange?.(stringifyWorkspaceValue(cloned));
      reportError('');
    } catch {
      reportError(`${control.label}必须是完整有效的 JSON`);
    }
  };
  return <label className={labelClass}>
    <span>{control.label}<RequiredMark required={control.required} /></span>
    <textarea
      aria-label={control.label}
      data-control-id={control.id}
      aria-invalid={Boolean(error)}
      aria-describedby={error ? errorId : undefined}
      className={`${inputClass} min-h-40 resize-y font-mono`}
      value={draft}
      placeholder={control.placeholder}
      required={control.required}
      disabled={disabled}
      data-json-invalid={Boolean(error)}
      onFocus={() => setEditing(true)}
      onChange={(event) => { setDraft(event.target.value); onDraftChange?.(event.target.value); reportError(''); }}
      onBlur={commit}
    />
    {error ? <p id={errorId} role="alert" className="mt-1 text-[11px] text-rose-600">{error}</p> : null}
  </label>;
}

interface ControlRendererProps {
  control: PackUiControl;
  value: unknown;
  disabled: boolean;
  choosingSource: boolean;
  sourceCallbackAvailable: boolean;
  onChange: (value: unknown) => void;
  absolutePath?: string;
  onAbsoluteChange?: (path: string, value: unknown) => void;
  onJsonError: (path: string, message: string) => void;
  jsonDrafts?: Record<string, string>;
  onJsonDraftChange?: (path: string, text: string) => void;
  onChooseSources: (control: PackSourcePickerControl, current: unknown) => Promise<unknown>;
  onOpenArtifact?: (path: string) => void | Promise<void>;
  resultFound?: boolean;
}

function nestedControlPath(arrayPath: string, index: number, fieldPath: string): string {
  const itemPath = `${arrayPath}[${index}]`;
  return fieldPath === '$' ? itemPath : `${itemPath}.${fieldPath}`;
}

function ControlRenderer({
  control,
  value,
  disabled,
  choosingSource,
  sourceCallbackAvailable,
  onChange,
  absolutePath,
  onAbsoluteChange,
  onJsonError,
  jsonDrafts,
  onJsonDraftChange,
  onChooseSources,
  onOpenArtifact,
  resultFound,
}: ControlRendererProps): React.JSX.Element {
  const itemsRef = React.useRef<unknown[]>([]);
  const change = (next: unknown): void => {
    if (absolutePath && onAbsoluteChange) onAbsoluteChange(absolutePath, next);
    else onChange(next);
  };
  const resultControl = isResultControl(control);
  const found = resultFound ?? false;
  const resultState = resultStateFor(value, found);
  if (resultControl && !RESULT_KINDS.has(control.kind) && control.kind !== 'result-table' && control.kind !== 'table') {
    return <section className={`${panelClass} space-y-2`} aria-label={control.label} data-result-control={control.kind} data-result-state={resultState}>
      <h4 className="text-xs font-semibold text-stone-800 dark:text-slate-100">{control.label}</h4>
      {resultState === 'value' ? <div className="text-xs"><ResultEntry value={value} /></div> : <ResultStateNotice state={resultState} />}
    </section>;
  }
  if (control.kind === 'json') {
    return <JsonControl control={control} value={value} disabled={disabled} onChange={change} onError={(message) => onJsonError(absolutePath ?? control.path, message)} rawDraft={jsonDrafts?.[absolutePath ?? control.path]} onDraftChange={(text) => onJsonDraftChange?.(absolutePath ?? control.path, text)} />;
  }
  if (BASIC_KINDS.has(control.kind)) {
    const field = control as BasicControl;
    if (field.kind === 'checkbox') {
      return <label className="flex min-h-8 items-center gap-2 text-xs text-stone-700 dark:text-slate-300">
        <input
          type="checkbox"
          aria-label={field.label}
          data-control-id={field.id}
          className="h-4 w-4 rounded border-stone-300 text-cyan-700 disabled:cursor-not-allowed disabled:opacity-50"
          checked={Boolean(value)}
          aria-required={field.required}
          disabled={disabled}
          onChange={(event) => change(event.target.checked)}
        />
        <span>{field.label}<RequiredMark required={field.required} /></span>
      </label>;
    }
    return <label className={labelClass}>
      <span>{field.label}<RequiredMark required={field.required} /></span>
      {field.kind === 'textarea' ? <textarea
        aria-label={field.label}
        data-control-id={field.id}
        className={`${inputClass} min-h-24 resize-y`}
        value={textValue(value)}
        placeholder={field.placeholder}
        required={field.required}
        disabled={disabled}
        onChange={(event) => change(event.target.value)}
      /> : <input
        type={field.kind === 'text' ? 'text' : field.kind}
        aria-label={field.label}
        data-control-id={field.id}
        className={inputClass}
        value={textValue(value)}
        placeholder={field.placeholder}
        required={field.required}
        disabled={disabled}
        onChange={(event) => {
          if (field.kind !== 'number') change(event.target.value);
          else change(event.target.value === '' || Number.isNaN(event.target.valueAsNumber) ? '' : event.target.valueAsNumber);
        }}
      />}
    </label>;
  }

  if (control.kind === 'select') {
    return <label className={labelClass}>
      <span>{control.label}<RequiredMark required={control.required} /></span>
      <select
        aria-label={control.label}
        data-control-id={control.id}
        className={inputClass}
        value={textValue(value)}
        required={control.required}
        disabled={disabled}
        onChange={(event) => change(event.target.value)}
      >
        <option value="">请选择</option>
        {control.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </label>;
  }

  if (control.kind === 'source-picker') {
    const names = sourceNames(value);
    return <section className="rounded-lg border border-dashed border-stone-300 p-3 dark:border-slate-600" aria-label={control.label}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-xs font-medium text-stone-700 dark:text-slate-300">{control.label}</h4>
          <p className="mt-0.5 text-[10px] text-stone-400">仅支持 {control.accept.map((item) => `.${item}`).join('、')}{control.multiple ? ' · 可多选' : ''}</p>
        </div>
        <button
          type="button"
          className={buttonClass}
          disabled={disabled || choosingSource || !sourceCallbackAvailable}
          onClick={() => {
            void onChooseSources(control, value).then((selected) => {
              if (selected !== undefined) change(selected);
            });
          }}
        ><FiFolder />{choosingSource ? '选择中…' : `选择${control.label}`}</button>
      </div>
      <div className="mt-2 text-[11px] text-stone-500 dark:text-slate-400">
        {names.length ? <ul className="space-y-1">{names.map((name, index) => <li key={`${name}-${index}`} className="break-all">{name}</li>)}</ul>
          : <p>{sourceCallbackAvailable ? '未选择文件' : '宿主未提供文件选择回调'}</p>}
      </div>
    </section>;
  }

  if (control.kind === 'array') {
    const items = Array.isArray(value) ? [...value] : [];
    const minimum = control.minItems ?? 0;
    const maximum = control.maxItems ?? 10_000;
    while (items.length < minimum) items.push(createArrayItem(control.itemFields));
    itemsRef.current = items;
    const updateItems = (next: unknown[]): void => {
      itemsRef.current = next;
      change(next);
    };
    const updateItem = (index: number, update: (current: unknown) => unknown): void => {
      const nextItems = [...itemsRef.current];
      nextItems[index] = update(nextItems[index]);
      updateItems(nextItems);
    };
    return <section className={`${panelClass} space-y-3`} aria-label={control.label} data-control-id={control.id}>
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-xs font-semibold text-stone-800 dark:text-slate-100">{control.label}<span className="ml-1 font-normal text-stone-400">{items.length} 项</span></h4>
        <button
          type="button"
          aria-label={`添加${control.label}`}
          className={buttonClass}
          disabled={disabled || items.length >= maximum}
          onClick={() => updateItems([...itemsRef.current, createArrayItem(control.itemFields)])}
        ><FiPlus />添加</button>
      </div>
      {!items.length ? <p className="text-[11px] text-stone-400">暂无条目</p> : null}
      {items.map((item, index) => <section key={index} className="space-y-3 rounded-lg border border-stone-200 p-3 dark:border-slate-700" aria-label={`${control.label} ${index + 1}`}>
        <div className="flex items-center justify-between gap-2">
          <h5 className="text-[11px] font-medium text-stone-500 dark:text-slate-400">{control.label} {index + 1}</h5>
          <button
            type="button"
            aria-label={`删除${control.label} ${index + 1}`}
            className={`${buttonClass} px-2 text-rose-600`}
            disabled={disabled || items.length <= minimum}
            onClick={() => updateItems(itemsRef.current.filter((_entry, itemIndex) => itemIndex !== index))}
          ><FiTrash2 /><span className="sr-only">删除</span></button>
        </div>
        {control.itemFields.map((field) => <ControlRenderer
          key={field.id}
          control={field}
          value={isResultControl(field) ? undefined : getWorkspaceValue(item, field.path)}
          disabled={disabled || isResultControl(field)}
          choosingSource={choosingSource}
          sourceCallbackAvailable={sourceCallbackAvailable}
          absolutePath={nestedControlPath(absolutePath ?? control.path, index, field.path)}
          onAbsoluteChange={onAbsoluteChange}
          onChange={(next) => { if (!isResultControl(field)) updateItem(index, (current) => setWorkspaceValue(current, field.path, next)); }}
          onJsonError={onJsonError}
          jsonDrafts={jsonDrafts}
          onJsonDraftChange={onJsonDraftChange}
          onChooseSources={onChooseSources}
          onOpenArtifact={onOpenArtifact}
          resultFound={isResultControl(field) ? false : undefined}
        />)}
      </section>)}
    </section>;
  }

  if (control.kind === 'result-table' || (control.kind === 'table' && resultControl)) {
    const rows = Array.isArray(value) ? value : [];
    const tableState = resultState === 'value' && !rows.length ? 'empty' : resultState;
    return <section className={`${panelClass} space-y-3`} aria-label={control.label} data-result-control={control.kind} data-result-state={tableState}>
      <h4 className="text-xs font-semibold text-stone-800 dark:text-slate-100">{control.label}</h4>
      <div className="overflow-x-auto">
        <table className="min-w-full border-collapse text-left text-xs" aria-label={control.label}>
          <thead><tr>{control.columns.map((column) => <th key={column.key} scope="col" className="border-b border-stone-200 px-2 py-1.5 font-medium text-stone-500 dark:border-slate-700 dark:text-slate-400">{column.label}</th>)}</tr></thead>
          <tbody>
            {tableState !== 'value' ? <tr><td colSpan={control.columns.length} className="px-2 py-4 text-center text-[11px] text-stone-400"><ResultStateNotice state={tableState} /></td></tr> : null}
            {rows.map((row, rowIndex) => <tr key={rowIndex}>
              {control.columns.map((column) => <td key={column.key} className="min-w-32 border-b border-stone-100 px-2 py-1.5 align-top dark:border-slate-800">
                <span className="block whitespace-pre-wrap break-words text-stone-700 dark:text-slate-300">{displayValue(getWorkspaceValue(row, column.path)) || '—'}</span>
              </td>)}
            </tr>)}
          </tbody>
        </table>
      </div>
    </section>;
  }

  if (control.kind === 'table') {
    const rows = Array.isArray(value) ? [...value] : [];
    return <section className={`${panelClass} space-y-3`} aria-label={control.label} data-control-id={control.id}>
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-xs font-semibold text-stone-800 dark:text-slate-100">{control.label}</h4>
        <button type="button" aria-label={`添加${control.label}行`} className={buttonClass} disabled={disabled} onClick={() => change([...rows, createTableRow(control)])}><FiPlus />添加行</button>
      </div>
      <div className="overflow-x-auto">
        <table className="min-w-full border-collapse text-left text-xs">
          <thead><tr>{control.columns.map((column) => <th key={column.key} scope="col" className="border-b border-stone-200 px-2 py-1.5 font-medium text-stone-500 dark:border-slate-700 dark:text-slate-400">{column.label}</th>)}<th scope="col" className="border-b border-stone-200 px-2 py-1.5 dark:border-slate-700"><span className="sr-only">操作</span></th></tr></thead>
          <tbody>
            {!rows.length ? <tr><td colSpan={control.columns.length + 1} className="px-2 py-4 text-center text-[11px] text-stone-400">暂无数据</td></tr> : null}
            {rows.map((row, rowIndex) => <tr key={rowIndex}>
              {control.columns.map((column) => <td key={column.key} className="min-w-32 border-b border-stone-100 p-1.5 dark:border-slate-800">
                <input
                  type="text"
                  aria-label={`${control.label} ${column.label} ${rowIndex + 1}`}
                  className={`${inputClass} mt-0 min-w-24`}
                  value={textValue(getWorkspaceValue(row, column.path))}
                  disabled={disabled}
                  onChange={(event) => {
                    const nextRows = [...rows];
                    nextRows[rowIndex] = setWorkspaceValue(row, column.path, event.target.value);
                    change(nextRows);
                  }}
                />
              </td>)}
              <td className="border-b border-stone-100 p-1.5 dark:border-slate-800">
                <button type="button" aria-label={`删除${control.label} ${rowIndex + 1}`} className={`${buttonClass} px-2 text-rose-600`} disabled={disabled} onClick={() => change(rows.filter((_entry, index) => index !== rowIndex))}><FiTrash2 /><span className="sr-only">删除行</span></button>
              </td>
            </tr>)}
          </tbody>
        </table>
      </div>
    </section>;
  }

  return <section className={`${panelClass} space-y-2`} aria-label={control.label} data-result-control={control.kind} data-result-state={resultState}>
    <h4 className="text-xs font-semibold text-stone-800 dark:text-slate-100">{control.label}</h4>
    {control.kind === 'artifact-list' ? <ArtifactList value={value} found={found} onOpenArtifact={onOpenArtifact} /> : <ResultCollection value={value} found={found} ordered={control.kind === 'qa'} />}
  </section>;
}

function containsResultControl(controls: PackUiControl[]): boolean {
  return controls.some((control) => isResultControl(control)
    || (control.kind === 'array' && containsResultControl(control.itemFields)));
}

function resultOutputPathCandidates(path: string): string[] {
  const candidates = [path];
  for (const prefix of ['output.', 'delivery.', 'latest.']) {
    if (path.startsWith(prefix) && path.length > prefix.length) candidates.push(path.slice(prefix.length));
  }
  const controlledCheckpointField = CONTROLLED_CHECKPOINT_RESULT_PATHS[path];
  if (controlledCheckpointField) candidates.push(controlledCheckpointField);
  return [...new Set(candidates)];
}

const EXPLICIT_ENVELOPE_FIELDS = new Set(['revision', 'currentStep', 'issues', 'reviewSummary', 'deliveryPreparations', 'publications']);

function publicationAwareValue(container: unknown, path: string, value: unknown, preserve: boolean): unknown {
  if (!preserve || !isRecord(container)) return value;
  const segments = path.split('.');
  const isArtifactCollection = segments.at(-1) === 'artifacts' || segments.at(-1) === 'files';
  if (!isArtifactCollection) return value;
  const parent = segments.length > 1 ? getWorkspaceValue(container, segments.slice(0, -1).join('.')) : container;
  return isRecord(parent) && parent.published === true ? parent : value;
}

function readEnvelopeCandidate(
  envelope: ProfessionalPackResultEnvelope,
  candidate: string,
  preservePublicationReceipt: boolean,
): ResultLookup {
  const lookups: Array<{ container: unknown; path: string }> = [];
  if (candidate === 'result') lookups.push({ container: envelope, path: 'result' });
  else if (candidate.startsWith('result.')) {
    const nestedPath = candidate.slice('result.'.length);
    if (EXPLICIT_ENVELOPE_FIELDS.has(nestedPath.split('.')[0])) lookups.push({ container: envelope, path: nestedPath });
    lookups.push({ container: envelope.result, path: nestedPath });
  } else {
    lookups.push({ container: envelope, path: candidate }, { container: envelope.result, path: candidate });
  }
  for (const lookup of lookups) {
    const value = getWorkspaceValue(lookup.container, lookup.path);
    if (value === undefined) continue;
    return { found: true, value: publicationAwareValue(lookup.container, lookup.path, value, preservePublicationReceipt) };
  }
  return { found: false };
}

function readExplicitEnvelopeResult(result: unknown, path: string, preservePublicationReceipt: boolean): ResultLookup {
  const envelope = professionalPackResultEnvelope(result);
  if (!envelope) return { found: false };
  for (const candidate of resultOutputPathCandidates(path)) {
    if (candidate === 'checkpoint' || candidate.startsWith('checkpoint.')) continue;
    const match = readEnvelopeCandidate(envelope, candidate, preservePublicationReceipt);
    if (match.found) return match;
  }
  return { found: false };
}

/**
 * Prefer the explicit public envelope, then read legacy result shapes and
 * task.result.outputs. Only two controlled checkpoint projections are
 * addressable; full or nested execution checkpoints are never searched.
 */
function readResultValue(result: unknown, path: string, preservePublicationReceipt = false): ResultLookup {
  const controlledCheckpoint = Object.prototype.hasOwnProperty.call(CONTROLLED_CHECKPOINT_RESULT_PATHS, path);
  if (path.split('.').includes('checkpoint') && !controlledCheckpoint) return { found: false };
  // An explicit outputKey is more specific than the public envelope nested in
  // that same step. Honor it before the envelope-only compatibility shortcut.
  if (isRecord(result) && isRecord(result.outputs) && path.startsWith('output.')) {
    const outputPath = path.slice('output.'.length);
    const [outputKey, ...segments] = outputPath.split('.');
    if (Object.prototype.hasOwnProperty.call(result.outputs, outputKey)) {
      const output = result.outputs[outputKey];
      if (!segments.length) return { found: true, value: output };
      const nestedPath = segments.join('.');
      const direct = getWorkspaceValue(output, nestedPath);
      if (direct !== undefined) return { found: true, value: publicationAwareValue(output, nestedPath, direct, preservePublicationReceipt) };
      if (isRecord(output) && Object.prototype.hasOwnProperty.call(output, 'output')) {
        const nested = getWorkspaceValue(output.output, nestedPath);
        if (nested !== undefined) return { found: true, value: publicationAwareValue(output.output, nestedPath, nested, preservePublicationReceipt) };
      }
    }
  }
  const explicit = readExplicitEnvelopeResult(result, path, preservePublicationReceipt);
  if (professionalPackResultEnvelope(result)) return explicit;
  const direct = getWorkspaceValue(result, path);
  if (direct !== undefined) {
    return { found: true, value: publicationAwareValue(result, path, direct, preservePublicationReceipt) };
  }
  if (isRecord(result) && Object.prototype.hasOwnProperty.call(result, 'output')) {
    const legacyOutput = getWorkspaceValue(result.output, path);
    if (legacyOutput !== undefined) {
      return { found: true, value: publicationAwareValue(result.output, path, legacyOutput, preservePublicationReceipt) };
    }
  }
  if (!isRecord(result) || !isRecord(result.outputs)) return { found: false };

  const candidates = resultOutputPathCandidates(path);
  const outputs = Object.entries(result.outputs);
  const resolved = (output: unknown, candidate: string): ResultLookup => {
    const value = getWorkspaceValue(output, candidate);
    if (value !== undefined) {
      return { found: true, value: publicationAwareValue(output, candidate, value, preservePublicationReceipt) };
    }
    if (isRecord(output) && Object.prototype.hasOwnProperty.call(output, 'output')) {
      const nested = getWorkspaceValue(output.output, candidate);
      if (nested !== undefined) {
        return { found: true, value: publicationAwareValue(output.output, candidate, nested, preservePublicationReceipt) };
      }
    }
    return { found: false };
  };

  // First honor an explicitly declared outputKey, including legacy output./delivery. prefixes.
  for (let index = outputs.length - 1; index >= 0; index -= 1) {
    const [outputKey, output] = outputs[index];
    for (const candidate of candidates) {
      if (candidate === outputKey) return { found: true, value: output };
      if (!candidate.startsWith(`${outputKey}.`)) continue;
      const match = resolved(output, candidate.slice(outputKey.length + 1));
      if (match.found) return match;
    }
  }

  // Otherwise find the latest step containing the declared path, preferring final receipts over intermediates.
  for (let index = outputs.length - 1; index >= 0; index -= 1) {
    const output = outputs[index][1];
    for (const candidate of candidates) {
      const match = resolved(output, candidate);
      if (match.found) return match;
    }
  }
  return { found: false };
}

/** Generic diagnostics must not become a side channel for sealed execution state. */
function publicResultData(value: unknown, depth = 0, ancestors = new WeakSet<object>()): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (depth > 64 || ancestors.has(value)) return undefined;
  if (!Array.isArray(value) && !isRecord(value)) return undefined;
  ancestors.add(value);
  if (Array.isArray(value)) {
    const result = value.map((item) => publicResultData(item, depth + 1, ancestors) ?? null);
    ancestors.delete(value);
    return result;
  }
  const result: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    if (key === 'checkpoint') continue;
    const publicChild = publicResultData(child, depth + 1, ancestors);
    if (publicChild !== undefined) result[key] = publicChild;
  }
  ancestors.delete(value);
  return result;
}

export const DeclarativePackWorkspace: React.FC<DeclarativePackWorkspaceProps> = ({
  declaration,
  active,
  initialInput,
  requestedViewId,
  running = false,
  operationUnavailableReason,
  result,
  onAction,
  onChooseSources,
  onDiscoverWorkbooks,
  onOpenArtifact,
  draftRestore,
  draftEditVersion = 0,
  onDraftChange,
  onDraftClear,
  onViewChange,
}) => {
  const validationErrors = useMemo(() => validateWorkspaceDeclaration(declaration), [declaration]);
  const candidateViews = (declaration as { views?: unknown } | null | undefined)?.views;
  const views: PackUiView[] = Array.isArray(candidateViews) ? candidateViews as PackUiView[] : [];
  const [input, setInput] = useState<Record<string, unknown>>(() => initializeWorkspaceInput(views, initialInput));
  const [selectedViewId, setSelectedViewId] = useState(() => views[0] && typeof views[0].id === 'string' ? views[0].id : '');
  const tabListId = React.useId();
  const tabButtons = useRef<Array<HTMLButtonElement | null>>([]);
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const [pendingSource, setPendingSource] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [jsonErrors, setJsonErrors] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(false);
  const [formCheck, setFormCheck] = useState<{ errors: string[]; notes: string[] } | null>(null);
  const [jsonDrafts, setJsonDrafts] = useState<Record<string, string>>({});
  const latestDraftRef = useRef({ input, jsonDrafts });
  const dirtyRef = useRef(dirty);
  latestDraftRef.current = { input, jsonDrafts };
  dirtyRef.current = dirty;

  useEffect(() => {
    if (!draftRestore || draftEditVersion > 0) return;
    setInput((current) => restoredDraftInput(current, draftRestore, views));
    setJsonDrafts((current) => restoredJsonDrafts(current, draftRestore, views));
    setDirty((current) => draftRestore.mode === 'view' ? current || draftRestore.restored : draftRestore.restored);
    setFormCheck(null);
  }, [draftRestore, draftEditVersion]);

  useEffect(() => {
    if (dirty) onDraftChange?.(latestDraftRef.current, { flush: false });
  }, [dirty, input, jsonDrafts, onDraftChange]);

  useEffect(() => () => {
    if (dirtyRef.current) onDraftChange?.(latestDraftRef.current, { flush: true });
  }, [onDraftChange]);

  useEffect(() => {
    if (!requestedViewId || !views.some((view) => view.id === requestedViewId)) return;
    setSelectedViewId(requestedViewId);
    setFormCheck(null);
    onViewChange?.(requestedViewId);
  }, [requestedViewId, views, onViewChange]);

  useEffect(() => {
    if (!dirty) {
      setInput(initializeWorkspaceInput(views, initialInput));
      setJsonDrafts({});
    }
  }, [declaration, dirty, initialInput]);

  if (validationErrors.length) {
    return <section role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200" data-testid="pack-workspace-invalid">
      <h3 className="flex items-center gap-2 font-semibold"><FiAlertTriangle />职业包工作区声明无效</h3>
      <p className="mt-1">已阻止渲染未通过安全校验的声明，不会执行任何操作。</p>
      <ul className="mt-2 max-h-48 list-disc space-y-1 overflow-auto pl-5">{validationErrors.map((issue) => <li key={issue}>{issue}</li>)}</ul>
    </section>;
  }

  const currentView = views.find((view) => view.id === selectedViewId) ?? views[0];
  const selectView = (viewId: string): void => {
    setSelectedViewId(viewId);
    setFormCheck(null);
    onViewChange?.(viewId);
  };
  const actions = declaration.actions.filter((action) => action.viewId === currentView.id);
  const discoveryDeclaration = declaration.sourceDiscovery;
  const discoverySourceControl = discoveryDeclaration
    ? views.flatMap((view) => view.controls).find((control): control is PackSourcePickerControl => control.kind === 'source-picker' && control.id === discoveryDeclaration.sourceControlId)
    : undefined;
  const discoveryTarget = discoveryDeclaration
    ? views.flatMap((view) => view.controls).find((control): control is Extract<PackUiControl, { kind: 'array' }> => control.kind === 'array' && control.path === discoveryDeclaration.targetPath)
    : undefined;
  const discoveryKindControl = discoveryTarget?.itemFields.find((control): control is Extract<PackUiControl, { kind: 'select' }> => control.kind === 'select' && control.path === 'kind');
  const discoveryFilesValue = discoverySourceControl ? getWorkspaceValue(input, discoverySourceControl.path) : undefined;
  const discoveryFiles = Array.isArray(discoveryFilesValue)
    ? discoveryFilesValue.filter((file): file is ProfessionalPackSourceSelection['files'][number] => isRecord(file) && typeof file.path === 'string') : [];
  const writeDisabled = !active || running || pendingAction !== null;
  const hasResultControls = containsResultControl(currentView.controls);

  const updateControl = (path: string, value: unknown): void => {
    if (writeDisabled) return;
    let nextInput: Record<string, unknown> | undefined;
    setInput((current) => {
      let next = setWorkspaceValue(current, path, value) as Record<string, unknown>;
      // Replacing a source file through a source-picker clears the stale discovery hash binding;
      // the new file must be re-identified and confirmed before hash binding applies again.
      const recordPath = path.endsWith('.path') ? path.slice(0, path.length - '.path'.length) : '';
      if (recordPath && getWorkspaceValue(current, path) !== value) {
        next = setWorkspaceValue(next, `${recordPath}.discoverySha256`, undefined) as Record<string, unknown>;
        next = setWorkspaceValue(next, `${recordPath}.discoverySize`, undefined) as Record<string, unknown>;
      }
      nextInput = next;
      return next;
    });
    if (nextInput) onDraftChange?.({ ...latestDraftRef.current, input: nextInput }, { flush: false });
    setDirty(true);
    setFormCheck(null);
  };

  const confirmDiscoveredSources = (records: Record<string, unknown>[]): void => {
    if (!discoveryDeclaration || writeDisabled) return;
    let nextInput: Record<string, unknown> | undefined;
    setInput((current) => {
      const next = setWorkspaceValue(current, discoveryDeclaration.targetPath, records) as Record<string, unknown>;
      nextInput = next;
      return next;
    });
    if (nextInput) onDraftChange?.({ ...latestDraftRef.current, input: nextInput }, { flush: false });
    setDirty(true);
    setFormCheck(null);
    setError('');
  };

  const requestSources = async (control: PackSourcePickerControl, current: unknown): Promise<unknown> => {
    if (!active || running || pendingAction !== null || pendingSource !== null || !onChooseSources) return undefined;
    setPendingSource(control.id);
    setError('');
    try {
      const selected = await onChooseSources(control, current, input);
      if (selected === undefined) return undefined;
      const safeSelection = cloneWorkspaceData(selected);
      if (safeSelection === undefined) throw new Error('文件选择结果必须是可序列化的路径或来源记录');
      if (isRecord(safeSelection) && Object.prototype.hasOwnProperty.call(safeSelection, 'selection')) {
        if (Array.isArray(safeSelection.sourceRecords)) {
          setInput((currentInput) => setWorkspaceValue(currentInput, 'sources', safeSelection.sourceRecords) as Record<string, unknown>);
          setDirty(true);
        }
        return safeSelection.selection;
      }
      return safeSelection;
    } catch (reason) {
      setError(`选择文件失败：${errorText(reason)}`);
      return undefined;
    } finally {
      setPendingSource(null);
    }
  };

  const updateJsonDraft = (path: string, text: string): void => {
    if (writeDisabled) return;
    const next = { ...jsonDrafts, [path]: text };
    setJsonDrafts(next);
    onDraftChange?.({ ...latestDraftRef.current, jsonDrafts: next }, { flush: false });
    setDirty(true);
    setFormCheck(null);
  };

  const updateJsonError = (path: string, message: string): void => {
    setJsonErrors((current) => {
      if ((current[path] ?? '') === message) return current;
      const next = { ...current };
      if (message) next[path] = message;
      else delete next[path];
      return next;
    });
  };

  const checkForm = (): void => {
    const jsonMessages = Object.entries(jsonErrors)
      .filter(([path, message]) => viewOwnsControlPath(currentView, path) && message)
      .map(([, message]) => `JSON：${message}`);
    const actionInput = actionInputForViews(views, input);
    const notes: string[] = [];
    for (const control of currentView.controls) {
      if (control.kind === 'source-picker') {
        const value = getWorkspaceValue(actionInput, control.path);
        const count = Array.isArray(value) ? value.length : textValue(value).trim() ? 1 : 0;
        notes.push(`${control.label}：已选择 ${count} 份文件`);
      }
      if (control.kind === 'array' && control.path === 'sources') {
        const value = getWorkspaceValue(actionInput, control.path);
        notes.push(`${control.label}：已配置 ${Array.isArray(value) ? value.length : 0} 条来源映射`);
      }
    }
    setFormCheck({ errors: [...jsonMessages, ...viewInputErrors(currentView, actionInput)], notes });
  };

  const runAction = async (action: PackUiAction): Promise<void> => {
    if (!active || running || pendingAction !== null || pendingSource !== null) return;
    const unavailableReason = operationUnavailableReason?.(action.operation);
    if (unavailableReason) { setError(unavailableReason); return; }
    const jsonError = Object.entries(jsonErrors).find(([path, message]) => viewOwnsControlPath(currentView, path) && message)?.[1];
    if (jsonError) { setError(`请先修正 JSON 输入：${jsonError}`); return; }
    const actionInput = actionInputForViews(views, input, currentView.id);
    const inputErrors = viewInputErrors(currentView, actionInput);
    if (inputErrors.length) {
      const suffix = inputErrors.length > 1 ? ` 等 ${inputErrors.length} 项` : '';
      setError(`请先完善输入：${inputErrors[0]}${suffix}`);
      return;
    }
    if (action.requiresConfirmation && !window.confirm(action.confirmationLabel || `确认执行“${action.label}”？`)) return;
    setPendingAction(action.id);
    setError('');
    setFormCheck(null);
    try {
      onDraftChange?.(latestDraftRef.current, { flush: true });
      await onAction(action.operation, cloneWorkspaceInput(actionInput), action.id);
      onDraftClear?.();
      setDirty(false);
    } catch (reason) {
      setError(`操作失败：${errorText(reason)}`);
    } finally {
      setPendingAction(null);
    }
  };

  return <div className="space-y-4" data-testid="declarative-pack-workspace" data-active={active}>
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h3 className="flex items-center gap-2 text-sm font-semibold text-stone-900 dark:text-slate-100"><FiShield className="text-cyan-700 dark:text-cyan-400" />职业任务工作区</h3>
        <details className="mt-1 text-[11px] text-stone-500 dark:text-slate-400">
          <summary className="cursor-pointer">版本与技术信息</summary>
          <p className="mt-1">Schema v{declaration.schemaVersion} · 表单、操作与文件选择均由签名声明约束</p>
        </details>
      </div>
      <span className={`rounded-full px-2.5 py-1 text-[10px] ${active ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300' : 'bg-amber-50 text-amber-700 dark:bg-amber-950/30 dark:text-amber-300'}`}>
        {active ? '可执行新工作' : '历史只读'}
      </span>
    </header>

    {!active ? <p role="note" className="rounded-lg border border-amber-200 bg-amber-50/70 p-2.5 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/20 dark:text-amber-200">
      当前职业包未激活、已停用或订阅已失效。历史结果和已交付文件仍可查看；编辑、文件选择及新任务已禁用。
    </p> : null}
    {running ? <p role="status" className="rounded-lg bg-cyan-50 p-2 text-xs text-cyan-800 dark:bg-cyan-950/30 dark:text-cyan-200">职业包正在运行，请等待当前任务完成。</p> : null}
    {dirty && result !== undefined ? <p role="note" className="rounded-lg bg-amber-50 p-2 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">草稿已修改；当前显示的是旧结果，请运行或创建修订后再使用。</p> : null}
    {error ? <p role="alert" className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">{error}</p> : null}

    {views.length > 1 ? <div className="sticky top-0 z-10 flex flex-wrap gap-2 bg-stone-50 py-2 dark:bg-slate-900" role="tablist" aria-label="职业包工作区视图" aria-orientation="horizontal">
      {views.map((view, index) => <button
        ref={(element) => { tabButtons.current[index] = element; }}
        key={view.id}
        id={`${tabListId}-tab-${view.id}`}
        type="button"
        role="tab"
        aria-selected={currentView.id === view.id}
        aria-controls={`${tabListId}-panel`}
        tabIndex={currentView.id === view.id ? 0 : -1}
        className={`${buttonClass} ${currentView.id === view.id ? 'border-cyan-800 bg-cyan-50 text-cyan-900 dark:bg-cyan-950/40 dark:text-cyan-100' : ''}`}
        onClick={() => selectView(view.id)}
        onKeyDown={(event) => {
          let next = index;
          if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (index + 1) % views.length;
          else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = (index + views.length - 1) % views.length;
          else if (event.key === 'Home') next = 0;
          else if (event.key === 'End') next = views.length - 1;
          else return;
          event.preventDefault();
          selectView(views[next].id);
          tabButtons.current[next]?.focus();
        }}
      >{view.label}</button>)}
    </div> : null}

    <section role="tabpanel" id={`${tabListId}-panel`} aria-labelledby={`${tabListId}-tab-${currentView.id}`} className="space-y-4">
      <div>
        <h4 className="text-sm font-semibold text-stone-800 dark:text-slate-100">{currentView.label}</h4>
        {currentView.description ? <p className="mt-1 whitespace-pre-wrap text-xs leading-5 text-stone-500 dark:text-slate-400">{currentView.description}</p> : null}
      </div>
      {!currentView.controls.length ? <p className="rounded-lg border border-dashed border-stone-300 p-4 text-center text-xs text-stone-400 dark:border-slate-700">此视图没有声明控件</p> : null}
      {currentView.controls.map((control) => {
        const resultControl = isResultControl(control);
        const lookup = resultControl ? readResultValue(result, control.path, control.kind === 'artifact-list') : undefined;
        return <ControlRenderer
          key={control.id}
          control={control}
          value={lookup ? (lookup.found ? publicResultData(lookup.value) : undefined) : getWorkspaceValue(input, control.path)}
          disabled={writeDisabled || resultControl}
          choosingSource={pendingSource === control.id}
          sourceCallbackAvailable={Boolean(onChooseSources)}
          absolutePath={control.path}
          onAbsoluteChange={updateControl}
          onChange={(value) => { if (!resultControl) updateControl(control.path, value); }}
          onJsonError={updateJsonError}
          jsonDrafts={jsonDrafts}
          onJsonDraftChange={updateJsonDraft}
          onChooseSources={requestSources}
          onOpenArtifact={onOpenArtifact}
          resultFound={lookup?.found}
        />;
      })}
      {discoveryDeclaration && discoverySourceControl && onDiscoverWorkbooks
        && currentView.controls.some((control) => control.id === discoverySourceControl.id) ? <WorkbookDiscoveryPanel
          sourceControl={discoverySourceControl}
          files={discoveryFiles}
          kindOptions={discoveryKindControl?.options ?? []}
          disabled={writeDisabled || pendingSource !== null}
          onDiscover={onDiscoverWorkbooks}
          onConfirm={confirmDiscoveredSources}
        /> : null}
    </section>

    {formCheck ? <section
      className={`rounded-xl border p-3 text-xs ${formCheck.errors.length ? 'border-amber-200 bg-amber-50/70 text-amber-900 dark:border-amber-900 dark:bg-amber-950/20 dark:text-amber-200' : 'border-emerald-200 bg-emerald-50/70 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/20 dark:text-emerald-200'}`}
      role={formCheck.errors.length ? 'alert' : 'status'}
      data-testid="pack-form-preflight"
    >
      <h4 className="font-semibold">{formCheck.errors.length ? `表单检查发现 ${formCheck.errors.length} 项待完善` : '表单声明检查通过'}</h4>
      {formCheck.errors.length ? <ul className="mt-2 list-disc space-y-1 pl-5">{formCheck.errors.map((issue) => <li key={issue}>{issue}</li>)}</ul> : null}
      {formCheck.notes.length ? <ul className="mt-2 space-y-1">{formCheck.notes.map((note) => <li key={note}>{note}</li>)}</ul> : null}
      <p className="mt-2">仅检查当前声明、JSON 和来源配置完整性；不代表材料已验真、规则当前有效、业务已完成或可以交付。</p>
    </section> : null}

    {actions.length ? <footer className="sticky bottom-0 z-10 flex flex-wrap items-center gap-2 border-t border-stone-200 bg-stone-50 pt-3 pb-2 dark:border-slate-700 dark:bg-slate-900">
      <button type="button" data-form-preflight="true" className={buttonClass} disabled={!active || running || pendingAction !== null || pendingSource !== null} onClick={checkForm}><FiShield />检查表单</button>
      {actions.map((action) => {
        const unavailableReason = operationUnavailableReason?.(action.operation);
        return <button
          key={action.id}
          type="button"
          data-action-id={action.id}
          className={action.operation === 'run' ? primaryButtonClass : buttonClass}
          disabled={!active || running || pendingAction !== null || pendingSource !== null || Boolean(unavailableReason)}
          title={unavailableReason}
          onClick={() => void runAction(action)}
        ><FiPlay />{pendingAction === action.id ? '处理中…' : action.label}</button>;
      })}
    </footer> : null}

    {result !== undefined && !hasResultControls ? <details className="rounded-xl border border-stone-200 bg-stone-50/60 p-3 text-xs dark:border-slate-700 dark:bg-slate-900/40">
      <summary className="cursor-pointer font-medium text-stone-600 dark:text-slate-300">查看历史结果数据</summary>
      <pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-white p-3 font-mono text-[11px] leading-5 text-stone-700 dark:bg-slate-950/60 dark:text-slate-300" data-testid="pack-workspace-result">{stringifyWorkspaceValue(publicResultData(result))}</pre>
    </details> : null}
  </div>;
};

export default DeclarativePackWorkspace;
