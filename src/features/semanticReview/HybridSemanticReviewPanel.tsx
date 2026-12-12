import React, { useEffect, useMemo, useState } from 'react';
import { FiCheck, FiDownload, FiPlay, FiShield, FiX } from 'react-icons/fi';
import { useSettingStore } from '../../store/settingStore';
import type { ModelConfig } from '../../types/model';
import { semanticReviewSummary } from './audit';
import type { HybridSemanticInput, HybridSemanticReview, SemanticReviewAPI, SemanticReviewStatus } from './types';

const inputClass = 'rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-900';
const kindLabels = {
  paraphrase: { zh: '同义改写', en: 'Paraphrase' },
  'subject-alias': { zh: '主体别名', en: 'Subject alias' },
  'responsibility-transfer': { zh: '责任转移', en: 'Responsibility transfer' },
  'responsibility-strength': { zh: '责任强度', en: 'Responsibility strength' },
  'amount-basis': { zh: '金额口径', en: 'Amount basis' },
  'date-expression': { zh: '日期表达', en: 'Date expression' },
} as const;

export interface HybridSemanticReviewPanelProps {
  input?: HybridSemanticInput | null;
  /** Explicitly selected by the caller. No model means deterministic-only review. */
  model?: ModelConfig;
  api?: SemanticReviewAPI;
  onReviewChange?: (review: HybridSemanticReview) => void;
}

export const HybridSemanticReviewPanel: React.FC<HybridSemanticReviewPanelProps> = ({ input, model, api: providedApi, onReviewChange }) => {
  const locale = useSettingStore((state) => state.locale);
  const zh = locale !== 'en';
  const api = providedApi ?? window.electron as unknown as SemanticReviewAPI;
  const [review, setReview] = useState<HybridSemanticReview | null>(null);
  const [filter, setFilter] = useState<'all' | SemanticReviewStatus>('all');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => { setReview(null); setError(''); setNotice(''); }, [input]);
  const summary = useMemo(() => review ? semanticReviewSummary(review) : { pending: 0, accepted: 0, rejected: 0 }, [review]);
  const update = (value: HybridSemanticReview) => { setReview(value); onReviewChange?.(value); };

  const run = async () => {
    if (!input) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const response = await api.semanticReviewRun({ ...input, ...(model ? { model } : {}) });
      if (response.ok) update(response.review);
      else setError(response.error);
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setBusy(false); }
  };

  const decide = async (suggestionId: string, status: 'accepted' | 'rejected') => {
    if (!review) return;
    setError(''); setNotice('');
    try {
      const response = await api.semanticReviewDecide({ reviewId: review.id, suggestionId, status });
      if (response.ok) update(response.review);
      else setError(response.error);
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
  };

  const exportAudit = async () => {
    if (!review) return;
    setError(''); setNotice('');
    try {
      const response = await api.semanticReviewExport({ reviewId: review.id, format: 'md' });
      if (response.ok) setNotice(zh ? '复核审计已导出' : 'Review audit exported');
      else if (response.error) setError(response.error);
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
  };

  const visible = review?.suggestions.filter((suggestion) => filter === 'all' || suggestion.status === filter) ?? [];
  return <section className="space-y-4" data-testid="hybrid-semantic-review-panel">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div><h3 className="flex items-center gap-2 text-sm font-medium"><FiShield />{zh ? '可验证混合语义复核' : 'Verifiable hybrid semantic review'}</h3><p className="mt-1 text-xs text-stone-500 dark:text-slate-400">{zh ? '仅保留能回链已有条款、变化与逐字原文的建议；人工决定不会改写差异结果。' : 'Only suggestions linked to existing clauses, changes and verbatim source text are retained. Human decisions never edit the diff.'}</p></div>
      {review ? <button type="button" className={inputClass} onClick={() => void exportAudit()}><FiDownload className="mr-1 inline" />{zh ? '导出审计' : 'Export audit'}</button> : null}
    </div>
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" disabled={!input || busy} className="inline-flex items-center gap-1.5 rounded-lg bg-primary-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-45" onClick={() => void run()}><FiPlay />{busy ? (zh ? '复核中…' : 'Reviewing…') : (zh ? '运行语义复核' : 'Run semantic review')}</button>
      <span className="text-[11px] text-stone-500 dark:text-slate-400">{model ? `${zh ? '调用方指定模型' : 'Caller-selected model'}: ${model.name} · ${model.isLocal ? (zh ? '本地' : 'local') : (zh ? '云端' : 'cloud')}` : (zh ? '未传入模型：仅确定性复核，不访问云端' : 'No model supplied: deterministic review only; no cloud access')}</span>
    </div>
    {!input ? <p className="rounded-xl border border-dashed border-stone-300 p-5 text-center text-xs text-stone-500 dark:border-slate-700">{zh ? '请由语义比较流程传入已有 SemanticDiffResult 与左右 SemanticDocument。' : 'Provide an existing SemanticDiffResult and both SemanticDocument values from the comparison flow.'}</p> : null}
    {error ? <p role="alert" className="text-xs text-rose-600">{error}</p> : null}
    {notice ? <p role="status" className="text-xs text-emerald-600">{notice}</p> : null}
    {review ? <>
      {review.warnings.map((warning) => <p key={warning} className="rounded-lg bg-amber-50 p-2 text-xs text-amber-700 dark:bg-amber-950/30 dark:text-amber-300">{warning}</p>)}
      <div className="flex flex-wrap items-center gap-3 text-xs">
        <span>{zh ? '待复核' : 'Pending'} <strong>{summary.pending}</strong></span><span>{zh ? '已接受' : 'Accepted'} <strong>{summary.accepted}</strong></span><span>{zh ? '已拒绝' : 'Rejected'} <strong>{summary.rejected}</strong></span>
        <select aria-label={zh ? '复核状态筛选' : 'Review status filter'} className={inputClass} value={filter} onChange={(event) => setFilter(event.target.value as typeof filter)}><option value="all">{zh ? '全部建议' : 'All suggestions'}</option><option value="pending">{zh ? '待复核' : 'Pending'}</option><option value="accepted">{zh ? '已接受' : 'Accepted'}</option><option value="rejected">{zh ? '已拒绝' : 'Rejected'}</option></select>
      </div>
      <div className="space-y-2">{visible.map((suggestion) => <article key={suggestion.id} className="rounded-xl border border-stone-200 p-3 text-xs dark:border-slate-700">
        <div className="flex flex-wrap items-center gap-2"><span className="font-medium text-primary-600 dark:text-primary-300">{kindLabels[suggestion.kind][zh ? 'zh' : 'en']}</span><h4 className="min-w-0 flex-1 font-medium">{suggestion.title}</h4><span data-testid={`status-${suggestion.id}`} className={suggestion.status === 'accepted' ? 'text-emerald-600' : suggestion.status === 'rejected' ? 'text-rose-600' : 'text-amber-600'}>{suggestion.status}</span></div>
        <p className="mt-2 leading-5">{suggestion.rationale}</p>
        <p className="mt-1 text-[10px] text-stone-400">clauseId={suggestion.clauseId} · changeId={suggestion.changeId} · {suggestion.source}</p>
        <div className="mt-2 space-y-1">{suggestion.citations.map((citation, index) => <blockquote key={`${citation.side}-${index}`} className="border-l-2 border-stone-300 pl-2 text-[11px] text-stone-600 dark:text-slate-300"><span className="mr-2 text-[10px] text-stone-400">{citation.side}</span>{citation.excerpt}</blockquote>)}</div>
        <div className="mt-3 flex gap-2"><button type="button" aria-label={`${zh ? '接受建议' : 'Accept suggestion'} ${suggestion.id}`} className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 px-2.5 py-1 text-emerald-700 disabled:opacity-45 dark:border-emerald-800 dark:text-emerald-300" disabled={suggestion.status === 'accepted'} onClick={() => void decide(suggestion.id, 'accepted')}><FiCheck />{zh ? '人工接受' : 'Accept'}</button><button type="button" aria-label={`${zh ? '拒绝建议' : 'Reject suggestion'} ${suggestion.id}`} className="inline-flex items-center gap-1 rounded-lg border border-rose-300 px-2.5 py-1 text-rose-700 disabled:opacity-45 dark:border-rose-800 dark:text-rose-300" disabled={suggestion.status === 'rejected'} onClick={() => void decide(suggestion.id, 'rejected')}><FiX />{zh ? '人工拒绝' : 'Reject'}</button></div>
      </article>)}{!visible.length ? <p className="rounded-lg bg-stone-50 p-4 text-center text-xs text-stone-500 dark:bg-slate-900/50">{zh ? '当前筛选下没有通过验证的建议。' : 'No verified suggestions in this filter.'}</p> : null}</div>
    </> : null}
  </section>;
};

export const SemanticReviewPanel = HybridSemanticReviewPanel;
export default HybridSemanticReviewPanel;
