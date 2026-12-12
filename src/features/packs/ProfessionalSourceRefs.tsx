import React from 'react';
import { FiFileText, FiArrowUpRight } from 'react-icons/fi';
import type { ProfessionalPackSourceRef } from '../packWorkspace/professionalPackTaskProjection';

function localPath(value: string | undefined): string | undefined {
  if (!value) return undefined;
  if (value.startsWith('/') || /^[A-Za-z]:[\\/]/.test(value)) return value;
  return undefined;
}

function locationText(ref: ProfessionalPackSourceRef): string {
  if (ref.address) return ref.address;
  return [
    ref.sheet,
    ref.cell,
    ref.page !== undefined ? `第 ${ref.page} 页` : '',
    ref.line !== undefined ? `第 ${ref.line} 行` : '',
    ref.locator ?? '',
  ].filter(Boolean).join(' · ');
}

export const ProfessionalSourceRefs: React.FC<{
  refs: ProfessionalPackSourceRef[];
  onOpenPath?: (path: string) => void | Promise<void>;
  onOpenTask?: () => void;
}> = ({ refs, onOpenPath, onOpenTask }) => {
  if (!refs.length) return null;
  const openPath = onOpenPath ?? ((path: string) => window.electron.openLocalFile({ path }));
  return <div className="mt-2 space-y-1" data-testid="professional-source-refs">
    {refs.map((ref, index) => {
      const path = localPath(ref.path);
      const location = locationText(ref);
      const label = ref.sourceId ?? ref.path ?? ref.url ?? `来源 ${index + 1}`;
      return <div key={`${label}|${location}|${index}`} className="rounded-lg bg-stone-50 p-2 text-[11px] dark:bg-slate-950/40">
        <div className="flex flex-wrap items-center gap-1.5">
          <FiFileText className="shrink-0 text-sky-600 dark:text-sky-300" />
          {path ? <button type="button" className="inline-flex items-center gap-1 break-all text-left text-sky-700 hover:underline dark:text-sky-300" title={path} onClick={() => void openPath(path)}>{label}<FiArrowUpRight /></button> : <span className="break-all text-stone-600 dark:text-slate-300">{label}</span>}
          {location ? <span className="break-all text-stone-500 dark:text-slate-400">{location}</span> : <span className="text-stone-400">未提供精确位置</span>}
          {!path && onOpenTask ? <button type="button" className="text-sky-700 hover:underline dark:text-sky-300" onClick={onOpenTask}>打开所属任务</button> : null}
        </div>
        {ref.excerpt ? <p className="mt-1 whitespace-pre-wrap break-words text-stone-500 dark:text-slate-400">{ref.excerpt}</p> : null}
        {ref.url ? <p className="mt-1 break-all text-stone-400">URL（仅展示，未自动请求）：{ref.url}</p> : null}
      </div>;
    })}
  </div>;
};

export default ProfessionalSourceRefs;
