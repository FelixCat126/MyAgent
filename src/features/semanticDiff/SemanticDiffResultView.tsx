import React from 'react';
import { FiDownload, FiFileText } from 'react-icons/fi';
import type { ClauseAlignment, ConsistencyIssue, SemanticCategory, SemanticDiffResult, SourceAnchor, SourcedValue } from './types';

const inputClass = 'rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-900';
const categoryLabels: Record<SemanticCategory, { zh: string; en: string }> = {
  subject: { zh: '主体', en: 'Party' }, date: { zh: '日期', en: 'Date' }, amount: { zh: '金额', en: 'Amount' },
  responsibility: { zh: '责任/动作', en: 'Responsibility' }, deadline: { zh: '期限', en: 'Deadline' },
};

function fileName(filePath: string): string {
  return filePath.split(/[\\/]/).pop() || filePath;
}

export const SourceAnchorButton: React.FC<{ anchor?: SourceAnchor }> = ({ anchor }) => {
  if (!anchor) return null;
  const location = [anchor.page ? `第${anchor.page}页` : '', anchor.sheet ? anchor.sheet : '', anchor.cell ? anchor.cell : '', anchor.line ? `行${anchor.line}` : ''].filter(Boolean).join(' · ');
  return <button type="button" className="ml-1 inline-flex items-center gap-1 text-[10px] text-sky-600 hover:underline dark:text-sky-300" title={`${anchor.path}\n${anchor.excerpt}`} onClick={() => void window.electron.openLocalFile({ path: anchor.path })}><FiFileText />{fileName(anchor.path)}{location ? ` · ${location}` : ''}</button>;
};

const Value: React.FC<{ value?: SourcedValue }> = ({ value }) => value
  ? <span><span className="whitespace-pre-wrap">{value.value}</span><SourceAnchorButton anchor={value.anchor} /></span>
  : <span className="text-stone-400">—</span>;

const ClauseView: React.FC<{ clause: ClauseAlignment; zh?: boolean }> = ({ clause, zh = true }) => (
  <article className="rounded-lg border border-stone-200 p-2.5 text-xs dark:border-slate-700">
    <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{clause.changeType}</span><span>{[clause.number, clause.title].filter(Boolean).join(' ') || clause.id}</span></div>
    <div className="mt-2 grid gap-2 md:grid-cols-2">
      <div className="rounded bg-rose-50/60 p-2 dark:bg-rose-950/20"><p className="mb-1 text-[10px] text-stone-500 dark:text-slate-400">{zh ? '旧版' : 'Old / left'}</p><p className="whitespace-pre-wrap">{clause.left?.text || '—'}</p><SourceAnchorButton anchor={clause.left?.anchor} /></div>
      <div className="rounded bg-emerald-50/60 p-2 dark:bg-emerald-950/20"><p className="mb-1 text-[10px] text-stone-500 dark:text-slate-400">{zh ? '新版' : 'New / right'}</p><p className="whitespace-pre-wrap">{clause.right?.text || '—'}</p><SourceAnchorButton anchor={clause.right?.anchor} /></div>
    </div>
  </article>
);

const IssueView: React.FC<{ issue: ConsistencyIssue; zh?: boolean }> = ({ issue, zh = true }) => (
  <article className={`rounded-lg border p-2.5 text-xs ${issue.severity === 'error' ? 'border-rose-200 bg-rose-50/60 dark:border-rose-900/60 dark:bg-rose-950/20' : 'border-amber-200 bg-amber-50/60 dark:border-amber-900/60 dark:bg-amber-950/20'}`}>
    <p><span className="mr-2 font-medium">{issue.severity === 'error' ? zh ? '错误' : 'Error' : zh ? '需复核' : 'Review'}</span>{issue.message}</p>
    <p className="mt-1 text-[10px] text-stone-500 dark:text-slate-400">{issue.code}<SourceAnchorButton anchor={issue.left} /><SourceAnchorButton anchor={issue.right} />{issue.relatedAnchors.map((anchor, index) => <SourceAnchorButton key={index} anchor={anchor} />)}</p>
  </article>
);

/** Presentational only: callers decide whether parsing, export or evidence registration is appropriate. */
export const SemanticDiffResultView: React.FC<{
  result: SemanticDiffResult;
  onExport?: (format: 'md' | 'docx' | 'pdf') => void;
  heading?: string;
  zh?: boolean;
}> = ({ result, onExport, heading, zh = true }) => {
  const t = (cn: string, en: string): string => zh ? cn : en;
  return <section className="space-y-4 rounded-xl border border-stone-200 p-3 dark:border-slate-700" data-testid="semantic-diff-result-view">
  <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="text-sm font-medium">{heading ?? t('比较报告', 'Comparison report')}</h4>{onExport ? <div className="flex gap-1.5"><button type="button" className={inputClass} onClick={() => onExport('md')}><FiDownload className="mr-1 inline" />MD</button><button type="button" className={inputClass} onClick={() => onExport('docx')}>Word</button><button type="button" className={inputClass} onClick={() => onExport('pdf')}>PDF</button></div> : null}</div>
  {result.incomplete ? <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-700 dark:bg-amber-950/30 dark:text-amber-300">{t('存在截断、OCR 或解析警告；未识别不等于不存在问题，不能据此认定全文一致。', 'Warnings make this report incomplete; unrecognized content is not proof of consistency.')}</p> : null}
  <div className="grid grid-cols-2 gap-2 text-center text-xs sm:grid-cols-4 lg:grid-cols-7">{[
    [t('新增条款', 'Clauses added'), result.summary.clausesAdded], [t('删除条款', 'Deleted'), result.summary.clausesDeleted], [t('修改条款', 'Modified'), result.summary.clausesModified],
    [t('要素变化', 'Semantic'), result.summary.semanticChanges], [t('表格单元格', 'Table cells'), result.summary.tableCellChanges], [t('错误/复核', 'Errors/review'), `${result.summary.errors}/${result.summary.reviews}`], [t('警告', 'Warnings'), result.summary.warnings],
  ].map(([label, value]) => <div key={String(label)} className="rounded-lg bg-stone-50 p-2 dark:bg-slate-900/60"><p className="text-base font-semibold">{value}</p><p className="mt-1 text-[10px] text-stone-500 dark:text-slate-400">{label}</p></div>)}</div>

  <details open className="space-y-2"><summary className="cursor-pointer text-sm font-medium">{t('关键要素变化', 'Semantic changes')} ({result.changes.length})</summary><div className="space-y-2 pt-2">{result.changes.map((change) => <article key={change.id} className="rounded-lg border border-stone-200 p-2.5 text-xs dark:border-slate-700"><div className="flex flex-wrap gap-2 font-medium"><span>{categoryLabels[change.category]?.[zh ? 'zh' : 'en'] || change.category}</span><span>{change.changeType}</span><span>{change.clauseNumber || change.field}</span></div><div className="mt-2 grid gap-2 md:grid-cols-2"><div className="rounded bg-rose-50/60 p-2 dark:bg-rose-950/20"><Value value={change.left} /></div><div className="rounded bg-emerald-50/60 p-2 dark:bg-emerald-950/20"><Value value={change.right} /></div></div>{change.currencyLeft || change.currencyRight ? <p className="mt-1 text-[10px] text-stone-500 dark:text-slate-400">{change.currencyLeft || '—'} → {change.currencyRight || '—'}</p> : null}</article>)}</div></details>
  {result.issues.length ? <details open className="space-y-2"><summary className="cursor-pointer text-sm font-medium">{t('一致性检查', 'Consistency issues')} ({result.issues.length})</summary><div className="space-y-2 pt-2">{result.issues.map((issue) => <IssueView key={issue.id} issue={issue} zh={zh} />)}</div></details> : null}
  <details className="space-y-2"><summary className="cursor-pointer text-sm font-medium">{t('条款结构', 'Clause structure')} ({result.clauses.filter((clause) => clause.changeType !== 'unchanged').length})</summary><div className="space-y-2 pt-2">{result.clauses.filter((clause) => clause.changeType !== 'unchanged').map((clause) => <ClauseView key={clause.id} clause={clause} zh={zh} />)}</div></details>
  {result.tables.length ? <details className="space-y-2"><summary className="cursor-pointer text-sm font-medium">{t('表格差异', 'Table differences')}</summary><div className="space-y-2 pt-2">{result.tables.map((table) => <article key={table.id} className="rounded-lg border border-stone-200 p-2 text-xs dark:border-slate-700"><p className="font-medium">{table.sheet} · {table.changeType}</p>{table.cells.map((cell) => <div key={cell.id} className="mt-2 grid gap-1 border-t border-stone-100 pt-2 dark:border-slate-800 md:grid-cols-[80px_1fr_1fr]"><span>{cell.cell}</span><Value value={cell.left} /><Value value={cell.right} /></div>)}</article>)}</div></details> : null}
  {result.files.length ? <details className="space-y-2"><summary className="cursor-pointer text-sm font-medium">{t('附件与引用', 'Attachments & references')}</summary><div className="space-y-1 pt-2">{result.files.map((file) => <p key={file.id} className="text-xs">{file.changeType} · {file.kind} · {file.name}<SourceAnchorButton anchor={file.left} /><SourceAnchorButton anchor={file.right} /></p>)}</div></details> : null}
  {result.warnings.length ? <details className="space-y-1 text-xs text-amber-700 dark:text-amber-300"><summary className="cursor-pointer">{t('解析与完整性警告', 'Processing warnings')}</summary><div className="pt-2">{result.warnings.map((warning) => <p key={warning.id}>{warning.side} · {warning.message}<SourceAnchorButton anchor={warning.anchor} /></p>)}</div></details> : null}
</section>;
};

export default SemanticDiffResultView;
