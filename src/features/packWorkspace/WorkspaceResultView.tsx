import React from 'react';
import { FiFileText } from 'react-icons/fi';
import { hasProfessionalPackArtifactMetadata } from '../packs/resultProtocol';
import { stringifyWorkspaceValue } from './workspaceData';
import { isRecord, type ResultState } from './workspaceModel';

const buttonClass = 'inline-flex items-center justify-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs text-stone-700 hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-600 dark:bg-slate-800/60 dark:text-slate-300 dark:hover:bg-slate-700';

export function displayValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') return String(value);
  return stringifyWorkspaceValue(value);
}

export function resultStateFor(value: unknown, found: boolean): ResultState {
  if (!found || value === undefined) return 'not-generated';
  if (value === null) return 'not-applicable';
  if (value === '' || (Array.isArray(value) && !value.length) || (isRecord(value) && !Object.keys(value).length)) return 'empty';
  return 'value';
}

export function ResultStateNotice({ state }: { state: Exclude<ResultState, 'value'> }): React.JSX.Element {
  const text = state === 'not-generated' ? '尚未生成' : state === 'not-applicable' ? '不适用' : '结果为空';
  return <p className="text-[11px] text-stone-400 dark:text-slate-500">{text}</p>;
}

export function ResultEntry({ value }: { value: unknown }): React.JSX.Element {
  if (isRecord(value)) {
    const entries = Object.entries(value);
    if (!entries.length) return <span className="text-stone-400">空记录</span>;
    return <dl className="grid gap-x-3 gap-y-1 sm:grid-cols-[minmax(80px,auto)_1fr]">
      {entries.map(([key, child]) => <React.Fragment key={key}>
        <dt className="font-medium text-stone-500 dark:text-slate-400">{key}</dt>
        <dd className="min-w-0 whitespace-pre-wrap break-words text-stone-700 dark:text-slate-300">{displayValue(child) || '—'}</dd>
      </React.Fragment>)}
    </dl>;
  }
  return <span className="whitespace-pre-wrap break-words">{displayValue(value) || '—'}</span>;
}

export function ResultCollection({ value, found, ordered = false }: { value: unknown; found: boolean; ordered?: boolean }): React.JSX.Element {
  const state = resultStateFor(value, found);
  if (state !== 'value') return <ResultStateNotice state={state} />;
  if (!Array.isArray(value)) {
    return <div className="text-xs"><ResultEntry value={value} /></div>;
  }
  const List = ordered ? 'ol' : 'ul';
  return <List className={`space-y-2 ${ordered ? 'list-decimal pl-5' : ''}`}>
    {value.map((item, index) => <li key={index} className="rounded-lg bg-stone-50 p-2.5 text-xs dark:bg-slate-900/60">
      <ResultEntry value={item} />
    </li>)}
  </List>;
}

export function sourceNames(value: unknown): string[] {
  if (typeof value === 'string') return value ? [value] : [];
  if (Array.isArray(value)) return value.flatMap(sourceNames);
  if (isRecord(value)) {
    for (const key of ['path', 'name', 'relativePath', 'sourcePath', 'id']) {
      if (typeof value[key] === 'string' && value[key]) return [value[key] as string];
    }
    return [stringifyWorkspaceValue(value)];
  }
  return value === null || value === undefined ? [] : [String(value)];
}

export interface ArtifactItem {
  value: unknown;
  fromPublicationReceipt: boolean;
}

function artifactItems(value: unknown): ArtifactItem[] {
  const unwrap = (item: unknown): unknown => isRecord(item) && isRecord(item.artifact) ? item.artifact : item;
  if (Array.isArray(value)) return value.flatMap((item): ArtifactItem[] => {
    if (isRecord(item) && item.published === true && Array.isArray(item.artifacts)) {
      return item.artifacts.map((artifact) => ({ value: unwrap(artifact), fromPublicationReceipt: true }));
    }
    if (isRecord(item) && item.published === true && isRecord(item.archive)) {
      return [{ value: unwrap(item.archive), fromPublicationReceipt: true }];
    }
    return [{ value: unwrap(item), fromPublicationReceipt: false }];
  });
  if (isRecord(value)) {
    const fromPublicationReceipt = value.published === true;
    if (Array.isArray(value.artifacts)) return value.artifacts.map((item) => ({ value: unwrap(item), fromPublicationReceipt }));
    if (Array.isArray(value.files)) return value.files.map((item) => ({ value: unwrap(item), fromPublicationReceipt }));
    if (fromPublicationReceipt && isRecord(value.archive)) return [{ value: unwrap(value.archive), fromPublicationReceipt: true }];
    return [{ value: unwrap(value), fromPublicationReceipt }];
  }
  return value === null || value === undefined ? [] : [{ value, fromPublicationReceipt: false }];
}

function artifactPath(value: unknown): string {
  if (!isRecord(value)) return '';
  for (const key of ['path', 'localPath'] as const) {
    if (typeof value[key] === 'string' && value[key]) return value[key] as string;
  }
  return '';
}

function artifactName(value: unknown): string {
  if (isRecord(value)) {
    for (const key of ['name', 'relativePath'] as const) {
      if (typeof value[key] === 'string' && value[key]) return value[key] as string;
    }
  }
  return sourceNames(value)[0] || '';
}

export function ArtifactList({ value, found, onOpenArtifact }: {
  value: unknown;
  found: boolean;
  onOpenArtifact?: (path: string) => void | Promise<void>;
}): React.JSX.Element {
  const state = resultStateFor(value, found);
  if (state !== 'value') return <ResultStateNotice state={state} />;
  const items = artifactItems(value);
  if (!items.length) return <ResultStateNotice state="empty" />;
  return <ul className="space-y-2">
    {items.map(({ value: item, fromPublicationReceipt }, index) => {
      const title = artifactName(item) || `文件 ${index + 1}`;
      const path = artifactPath(item);
      const hostFile = hasProfessionalPackArtifactMetadata(item);
      const delivered = hostFile && fromPublicationReceipt;
      const status = !hostFile
        ? '待生成计划 · 尚未交付'
        : delivered ? '已交付文件 · 发布回执已确认' : '宿主已生成文件 · 可查看';
      return <li key={index} className="rounded-lg border border-stone-200 bg-stone-50 p-2.5 dark:border-slate-700 dark:bg-slate-900/60" data-artifact-state={!hostFile ? 'planned' : delivered ? 'published' : 'generated'}>
        <div className="flex items-start gap-2">
          <FiFileText className="mt-0.5 shrink-0 text-cyan-700 dark:text-cyan-400" />
          <div className="min-w-0 flex-1">
            <p className="break-all text-xs font-medium text-stone-800 dark:text-slate-100">{title}</p>
            <p className={`mt-0.5 text-[10px] ${hostFile ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`}>{status}</p>
            {hostFile && path && onOpenArtifact ? <button type="button" className={`${buttonClass} mt-2`} onClick={() => { void onOpenArtifact(path); }}><FiFileText />打开文件 · {title}</button> : null}
            {isRecord(item) ? <div className="mt-2"><ResultEntry value={item} /></div> : null}
          </div>
        </div>
      </li>;
    })}
  </ul>;
}
