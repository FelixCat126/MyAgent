import React, { useEffect, useMemo, useState } from 'react';
import type { RuntimeTask } from '../runtime/api';
import { processContract } from './processors/contract';
import { processInvoice } from './processors/invoice';
import type { LegalIntakeResult, SourcedField } from './types';

interface EditableField {
  documentId: string;
  documentName: string;
  field: SourcedField;
}

const inputClass = 'w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100';

export const LegalRevisionPanel: React.FC<{
  task: RuntimeTask;
  result: LegalIntakeResult;
  onStarted: (taskId: string) => void;
}> = ({ task, result, onStarted }) => {
  const fields = useMemo(() => result.matter.sources.flatMap((source): EditableField[] => {
    if (source.kind === 'contract') {
      const extraction = processContract(source, result.overrides ?? []);
      return [
        ...extraction.parties.map((party) => party.name),
        ...extraction.fields,
      ].map((field) => ({ documentId: source.id, documentName: source.name, field }));
    }
    if (source.kind === 'invoice') return processInvoice(source, result.overrides ?? []).fields.map((field) => ({ documentId: source.id, documentName: source.name, field }));
    return [];
  }), [result]);
  const [selected, setSelected] = useState('');
  const [value, setValue] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const first = fields[0];
    setSelected(first ? `${first.documentId}:${first.field.id}` : '');
    setValue(first?.field.value ?? '');
    setReason(''); setError('');
  }, [task.id, fields]);
  const current = fields.find((item) => `${item.documentId}:${item.field.id}` === selected) ?? fields[0];
  const choose = (key: string) => {
    setSelected(key);
    const next = fields.find((item) => `${item.documentId}:${item.field.id}` === key);
    setValue(next?.field.value ?? '');
  };
  const revise = async () => {
    if (!current || !value.trim() || !reason.trim()) return;
    setBusy(true); setError('');
    const response = await window.electron.legalIntakeRevise({ taskId: task.id, overrides: [{ documentId: current.documentId, fieldId: current.field.id, value, reason }] });
    setBusy(false);
    if (!response.ok || !response.taskId) { setError(response.error || '修订未能启动'); return; }
    onStarted(response.taskId);
  };
  if (!fields.length) return null;
  return <details className="rounded-xl border border-stone-200 p-3 dark:border-slate-700">
    <summary className="cursor-pointer text-sm font-medium">修订事实并生成更新版本</summary>
    <p className="mt-2 text-xs text-stone-500 dark:text-slate-400">不修改原始材料。系统会保留本版，重新生成事实、金额、起诉状、类案和全部成果。</p>
    <div className="mt-3 grid gap-2">
      <select aria-label="修订字段" className={inputClass} value={current ? `${current.documentId}:${current.field.id}` : ''} onChange={(event) => choose(event.target.value)}>{fields.map((item) => <option key={`${item.documentId}:${item.field.id}`} value={`${item.documentId}:${item.field.id}`}>{item.documentName} · {item.field.label}</option>)}</select>
      {current ? <div className="rounded-lg bg-stone-50 p-2 text-xs dark:bg-slate-900/60"><p className="text-stone-500 dark:text-slate-400">当前值：{current.field.value || '【缺失】'}</p>{current.field.sourceRefs[0] ? <p className="mt-1 line-clamp-2 text-stone-400">原文：{current.field.sourceRefs[0].excerpt}</p> : <p className="mt-1 text-amber-600">暂无原文定位，将作为人工补录并保留待复核状态。</p>}</div> : null}
      <input aria-label="修订后的值" className={inputClass} value={value} onChange={(event) => setValue(event.target.value)} placeholder="修订后的值" />
      <input aria-label="修订理由" className={inputClass} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="修订依据或理由（必填）" />
      <button type="button" className="rounded-lg bg-primary-600 px-3 py-2 text-xs font-medium text-white disabled:opacity-45" disabled={busy || !current || !value.trim() || !reason.trim() || value.trim() === current?.field.value} onClick={() => void revise()}>{busy ? '正在创建…' : `生成 v${(result.revision ?? 1) + 1} 更新版本`}</button>
      {error ? <p role="alert" className="text-xs text-rose-600 dark:text-rose-300">{error}</p> : null}
    </div>
  </details>;
};
