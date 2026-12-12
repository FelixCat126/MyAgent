import React, { useEffect, useMemo, useState } from 'react';
import { FiGitMerge, FiHash } from 'react-icons/fi';
import type { SemanticDiffResult } from '../semanticDiff/types';
import { SemanticDiffResultView } from '../semanticDiff/SemanticDiffResultView';
import { ProfessionalSourceRefs } from '../packs/ProfessionalSourceRefs';
import {
  compareProfessionalPackTasks,
  type ProfessionalPackArtifactComparison,
  type ProfessionalPackTimelineNode,
} from './professionalPackTaskProjection';

const buttonClass = 'inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-[11px] text-stone-700 hover:bg-stone-50 disabled:opacity-45 dark:border-slate-600 dark:bg-slate-800/60 dark:text-slate-300 dark:hover:bg-slate-700';
const inputClass = 'rounded-lg border border-stone-300 bg-white px-2 py-1 text-xs dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100';
const CHANGE_LABELS = { added: '新增', removed: '关闭/移除', changed: '已变化', unchanged: '未变化' } as const;
const ARTIFACT_CHANGE_LABELS = { added: '新增', removed: '新回执未包含（旧成果仍保留）', changed: '已变化', unchanged: '未变化' } as const;
const SEMANTIC_EXTENSIONS = new Set(['docx', 'pdf', 'xlsx', 'xlsm', 'md', 'txt', 'csv']);

function semanticArtifact(item: ProfessionalPackArtifactComparison): boolean {
  if (!item.before || !item.after || item.change !== 'changed') return false;
  const extension = item.after.artifact.name.split('.').at(-1)?.toLowerCase() ?? '';
  return SEMANTIC_EXTENSIONS.has(extension);
}

export const PackRevisionComparison: React.FC<{
  nodes: ProfessionalPackTimelineNode[];
}> = ({ nodes }) => {
  const after = nodes.at(-1);
  const candidates = useMemo(() => nodes.slice(0, -1), [nodes]);
  const [beforeTaskId, setBeforeTaskId] = useState(() => candidates.at(-1)?.taskId ?? '');
  const [busyKey, setBusyKey] = useState('');
  const [error, setError] = useState('');
  const [diffResult, setDiffResult] = useState<SemanticDiffResult | null>(null);

  useEffect(() => {
    if (!candidates.some((node) => node.taskId === beforeTaskId)) setBeforeTaskId(candidates.at(-1)?.taskId ?? '');
    setDiffResult(null);
    setError('');
  }, [beforeTaskId, candidates]);

  if (!after) return null;
  const before = candidates.find((node) => node.taskId === beforeTaskId)?.task;
  const comparison = compareProfessionalPackTasks(before, after.task);
  const changedIssues = comparison.issues.filter((item) => item.change !== 'unchanged');
  const changedArtifacts = comparison.artifacts.filter((item) => item.change !== 'unchanged');

  const compareArtifact = async (item: ProfessionalPackArtifactComparison): Promise<void> => {
    if (!item.before || !item.after) return;
    setBusyKey(item.key);
    setError('');
    setDiffResult(null);
    try {
      const response = await window.electron.semanticDiffCompare({
        leftPath: item.before.artifact.path,
        rightPath: item.after.artifact.path,
        requestId: crypto.randomUUID(),
      });
      if (!response.ok || !response.result) throw new Error(response.error || '成果语义比较失败');
      setDiffResult(response.result);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusyKey('');
    }
  };

  return <section className="rounded-xl border border-stone-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900/30" aria-label="revision 与成果比较" data-testid="pack-revision-comparison">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div><h3 className="flex items-center gap-2 text-xs font-semibold text-stone-800 dark:text-slate-100"><FiGitMerge className="text-cyan-700 dark:text-cyan-400" />revision 与成果比较</h3><p className="mt-1 text-[11px] text-stone-500 dark:text-slate-400">只比较公开业务问题和真实发布回执；不会注册证据包或自动创建交付。</p></div>
      {candidates.length ? <label className="text-[11px] text-stone-500 dark:text-slate-400">旧 revision
        <select aria-label="选择旧 revision" className={`${inputClass} ml-1`} value={beforeTaskId} onChange={(event) => setBeforeTaskId(event.target.value)}>
          {candidates.map((node) => <option key={node.taskId} value={node.taskId}>revision {node.revision || '—'} · {node.executionId ?? node.taskId}</option>)}
        </select>
      </label> : null}
    </div>
    <p className="mt-2 text-[11px] text-stone-500 dark:text-slate-400">当前：revision {after.revision || '—'} · {after.executionId ?? after.taskId} · 原 origin v{after.task.origin?.version ?? '未知'}</p>

    {!before ? <p className="mt-3 rounded-lg border border-dashed border-stone-300 p-3 text-xs text-stone-500 dark:border-slate-700 dark:text-slate-400">当前 lineage 没有可比较的旧任务。继续完成复核或修订后可比较版本。</p> : <div className="mt-3 grid gap-3 lg:grid-cols-2">
      <section className="rounded-lg bg-stone-50 p-2.5 dark:bg-slate-950/40">
        <h4 className="text-xs font-medium">业务问题变化（{changedIssues.length}）</h4>
        <div className="mt-2 space-y-2">{comparison.issues.map((item) => {
          const issue = item.after ?? item.before;
          return <article key={item.issueId} className="rounded border border-stone-200 bg-white p-2 text-[11px] dark:border-slate-700 dark:bg-slate-900/40">
            <p className="font-medium">{CHANGE_LABELS[item.change]} · {item.issueId}</p>
            <p className="mt-1 whitespace-pre-wrap text-stone-600 dark:text-slate-300">{issue?.message}</p>
            {issue ? <ProfessionalSourceRefs refs={issue.sourceRefs} /> : null}
          </article>;
        })}</div>
      </section>
      <section className="rounded-lg bg-stone-50 p-2.5 dark:bg-slate-950/40">
        <h4 className="text-xs font-medium">真实成果变化（{changedArtifacts.length}）</h4>
        <div className="mt-2 space-y-2">{comparison.artifacts.length ? comparison.artifacts.map((item) => {
          const current = item.after ?? item.before;
          return <article key={item.key} className="rounded border border-stone-200 bg-white p-2 text-[11px] dark:border-slate-700 dark:bg-slate-900/40">
            <p className="break-all font-medium">{ARTIFACT_CHANGE_LABELS[item.change]} · {item.key}</p>
            <p className="mt-1 break-all text-stone-500 dark:text-slate-400"><FiHash className="mr-1 inline" />{current?.artifact.sha256 ?? '—'}</p>
            <p className="mt-1 text-stone-500 dark:text-slate-400">generation：{item.before?.generationId ?? '—'} → {item.after?.generationId ?? '—'}</p>
            {semanticArtifact(item) ? <button type="button" className={`${buttonClass} mt-2`} disabled={Boolean(busyKey)} onClick={() => void compareArtifact(item)}>{busyKey === item.key ? '正在比较…' : `语义比较 ${item.key}`}</button> : item.change === 'changed' ? <p className="mt-1 text-stone-400">格式不支持语义比较，仅展示哈希变化</p> : null}
          </article>;
        }) : <p className="text-[11px] text-stone-500 dark:text-slate-400">{!comparison.afterHasPublications ? '所选后续节点没有新发布回执；旧成果仍保留，未据此推断删除。' : '没有真实发布成果；交付计划或预检输出不会冒充成果。'}</p>}</div>
      </section>
    </div>}
    {error ? <p role="alert" className="mt-2 rounded-lg bg-rose-50 p-2 text-xs text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">{error}</p> : null}
    {diffResult ? <div className="mt-3"><SemanticDiffResultView result={diffResult} /></div> : null}
  </section>;
};

export default PackRevisionComparison;
