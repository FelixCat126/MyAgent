import React, { useEffect, useRef, useState } from 'react';
import { FiFolder, FiPlus, FiTrash2 } from 'react-icons/fi';
import type { PackUiControl } from '../packs/types';
import type { PackSourcePickerControl } from './types';
import {
  cloneWorkspaceData,
  getWorkspaceValue,
  setWorkspaceValue,
  stringifyWorkspaceValue,
} from './workspaceData';
import {
  BASIC_KINDS,
  createArrayItem,
  createTableRow,
  isResultControl,
  RESULT_KINDS,
  textValue,
  type BasicControl,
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

export const DECLARATIVE_UI = {
  inputClass: 'mt-1 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs text-stone-800 outline-none focus:border-cyan-600 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100',
  buttonClass: 'inline-flex items-center justify-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs text-stone-700 hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-600 dark:bg-slate-800/60 dark:text-slate-300 dark:hover:bg-slate-700',
  primaryButtonClass: 'inline-flex items-center justify-center gap-1.5 rounded-lg border border-cyan-800 bg-cyan-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-cyan-900 disabled:cursor-not-allowed disabled:opacity-45 dark:border-cyan-700 dark:bg-cyan-800 dark:hover:bg-cyan-700',
  panelClass: 'rounded-xl border border-stone-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900/30',
  labelClass: 'block text-[11px] font-medium text-stone-600 dark:text-slate-400',
} as const;

const { inputClass, buttonClass, panelClass, labelClass } = DECLARATIVE_UI;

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

export interface ControlRendererProps {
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

export function ControlRenderer({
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
