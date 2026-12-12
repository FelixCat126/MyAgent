import React, { useMemo, useState } from 'react';
import { FiDownload, FiFileText, FiPlus, FiTrash2, FiX } from 'react-icons/fi';
import type { Message } from '../../types';
import { useI18n } from '../../hooks/useI18n';
import { showError } from '../../store/errorStore';
import { DARK_QUIET_BUTTON } from '../../utils/darkButtonStyles';
import {
  buildLegalReviewIssues,
  diffLegalDocuments,
  extractLegalFacts,
  legalFactsToMarkdown,
  sortLegalFacts,
  type DocumentDiffResult,
  type LegalFact,
} from './evidence';

type Tab = 'timeline' | 'matrix' | 'diff' | 'review';
const inputClass = 'w-full rounded border border-stone-300 bg-white px-2 py-1 text-xs dark:border-slate-600 dark:bg-slate-900';
const actionButtonClass = `inline-flex items-center gap-1 rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs ${DARK_QUIET_BUTTON}`;

export const LegalWorkbench: React.FC<{
  sessionId: string;
  originMessages: Message[];
  onClose: () => void;
}> = ({ sessionId, originMessages, onClose }) => {
  const { locale } = useI18n();
  const zh = locale !== 'en';
  const [tab, setTab] = useState<Tab>('timeline');
  const [facts, setFacts] = useState<LegalFact[]>([]);
  const [rawText, setRawText] = useState('');
  const [sourcePath, setSourcePath] = useState('');
  const [oldText, setOldText] = useState('');
  const [newText, setNewText] = useState('');
  const [diff, setDiff] = useState<DocumentDiffResult | undefined>();
  const issues = useMemo(() => buildLegalReviewIssues(facts), [facts]);
  const timeline = useMemo(() => sortLegalFacts(facts), [facts]);

  const extractSession = () => {
    const extracted = originMessages.flatMap((message) => {
      const source = message.knowledge?.sources[0]
        ? { path: message.knowledge.sources[0].path, ref: message.knowledge.sources[0].ref }
        : { path: `${zh ? '会话' : 'Session'}:${sessionId}/${message.id}` };
      return extractLegalFacts(message.content, source).map((fact) => ({ ...fact, id: `${message.id}-${fact.id}` }));
    });
    setFacts(extracted);
    setTab('timeline');
  };

  const extractPasted = () => {
    if (!rawText.trim()) return;
    setFacts(extractLegalFacts(rawText, { path: sourcePath.trim() }).map((fact, index) => ({ ...fact, id: `paste-${index + 1}` })));
    setTab('timeline');
  };

  const update = (id: string, patch: Partial<LegalFact>) => setFacts((current) => current.map((fact) => fact.id === id ? { ...fact, ...patch } : fact));
  const addFact = () => setFacts((current) => [...current, { id: crypto.randomUUID(), actors: [], text: '', source: { path: sourcePath, excerpt: '' }, verified: false, order: current.length }]);
  const exportDocument = async (format: 'docx' | 'pdf') => {
    const content = legalFactsToMarkdown(facts, issues, diff);
    const result = await window.electron.saveAssistantExport({ format, content, defaultBaseName: zh ? '事实与来源工作底稿' : 'Evidence workpaper' });
    if (!result.ok && result.error) showError('common.operationFailed', { detail: result.error });
  };

  return (
    <div className="fixed inset-0 z-[75] flex items-center justify-center bg-black/45 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={zh ? '事实与来源工作台' : 'Evidence workbench'}>
      <div className="flex h-[90vh] w-full max-w-7xl flex-col overflow-hidden rounded-2xl border border-stone-200 bg-stone-50 shadow-2xl dark:border-slate-700 dark:bg-slate-950">
        <header className="flex shrink-0 items-center gap-3 border-b border-stone-200 px-5 py-3 dark:border-slate-800">
          <div className="min-w-0 flex-1"><h2 className="font-semibold text-stone-800 dark:text-slate-100">{zh ? '事实与来源工作台' : 'Evidence workbench'}</h2><p className="text-xs text-stone-500 dark:text-slate-400">{zh ? '本地整理事实、来源与版本差异，不作法律判断。' : 'Local fact, source and document comparison workbench; no legal conclusions.'}</p></div>
          <button type="button" className={actionButtonClass} onClick={() => void exportDocument('docx')}><FiDownload className="mr-1 inline" />Word</button>
          <button type="button" className={actionButtonClass} onClick={() => void exportDocument('pdf')}><FiDownload className="mr-1 inline" />PDF</button>
          <button type="button" aria-label={zh ? '关闭' : 'Close'} className="rounded-lg p-2 text-stone-500 dark:text-slate-400 hover:bg-stone-200 dark:hover:bg-slate-800" onClick={onClose}><FiX /></button>
        </header>
        <div className="shrink-0 border-b border-stone-200 px-5 py-3 dark:border-slate-800">
          <div className="flex flex-wrap gap-2"><button type="button" className="rounded-lg bg-primary-600 px-3 py-1.5 text-xs text-white" onClick={extractSession}>{zh ? '从当前会话提取' : 'Extract current chat'}</button>{(['timeline', 'matrix', 'diff', 'review'] as Tab[]).map((key) => <button key={key} type="button" className={`rounded-lg px-3 py-1.5 text-xs ${tab === key ? 'bg-primary-100 text-primary-700 dark:border-cyan-800 dark:bg-cyan-950/40 dark:text-cyan-100' : 'text-stone-500 dark:text-slate-400 hover:bg-stone-200 dark:hover:bg-slate-800'}`} onClick={() => setTab(key)}>{key === 'timeline' ? (zh ? '事实时间线' : 'Timeline') : key === 'matrix' ? (zh ? '证据矩阵' : 'Evidence matrix') : key === 'diff' ? (zh ? '版本对比' : 'Document diff') : `${zh ? '待核查清单' : 'Review checklist'} (${issues.length})`}</button>)}</div>
          {tab !== 'diff' ? <details className="mt-2"><summary className="cursor-pointer text-xs text-stone-500 dark:text-slate-400">{zh ? '或粘贴材料后本地提取' : 'Or extract from pasted text'}</summary><div className="mt-2 grid gap-2 lg:grid-cols-[1fr_280px]"><textarea aria-label={zh ? '粘贴材料' : 'Pasted material'} className={`${inputClass} min-h-20`} value={rawText} onChange={(event) => setRawText(event.target.value)} placeholder={zh ? '粘贴录音文字、合同或聊天记录' : 'Paste transcripts, contracts or chat records'} /><div className="flex flex-col gap-2"><input aria-label={zh ? '来源路径' : 'Source path'} className={inputClass} value={sourcePath} onChange={(event) => setSourcePath(event.target.value)} placeholder={zh ? '来源路径 / 文件名' : 'Source path / file name'} /><button type="button" disabled={!rawText.trim()} className="rounded-lg border border-primary-300 px-3 py-1.5 text-xs text-primary-700 disabled:opacity-40 dark:border-cyan-800 dark:bg-cyan-950/40 dark:text-cyan-100" onClick={extractPasted}>{zh ? '本地提取事实' : 'Extract locally'}</button></div></div></details> : null}
        </div>
        <main className="min-h-0 flex-1 overflow-y-auto p-5">
          {tab === 'timeline' ? <div className="space-y-3">{!timeline.length ? <p className="py-10 text-center text-sm text-stone-400 dark:text-slate-500">{zh ? '先从当前会话或粘贴材料提取事实。' : 'Extract facts from the current chat or pasted text first.'}</p> : timeline.map((fact) => <article key={fact.id} className="rounded-xl border border-stone-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/50"><div className="flex flex-wrap items-center gap-2 text-xs"><span className="rounded bg-primary-100 px-2 py-0.5 font-medium text-primary-700 dark:border-cyan-800 dark:bg-cyan-950/40 dark:text-cyan-100">{fact.dateText ?? (zh ? '日期待定' : 'Date TBD')}</span><span className="text-stone-500 dark:text-slate-400">{fact.actors.join('、') || (zh ? '主体待补充' : 'Actors TBD')}</span><span className={`ml-auto ${fact.verified ? 'text-emerald-600' : 'text-amber-600'}`}>{fact.verified ? (zh ? '已复核' : 'Verified') : (zh ? '待复核' : 'Needs review')}</span></div><p className="mt-2 text-sm leading-relaxed">{fact.text}</p><details className="mt-2 text-xs text-stone-500 dark:text-slate-400"><summary>{fact.source.path}{fact.source.ref ? ` [${fact.source.ref}]` : ''}</summary><p className="mt-1 whitespace-pre-wrap rounded bg-stone-50 p-2 dark:bg-slate-900">{fact.source.excerpt}</p></details></article>)}</div> : null}

          {tab === 'matrix' ? <div className="space-y-2"><button type="button" className={actionButtonClass} onClick={addFact}><FiPlus />{zh ? '添加事实' : 'Add fact'}</button><div className="overflow-auto rounded-xl border border-stone-200 dark:border-slate-800"><table className="w-full min-w-[1050px] text-left text-xs"><thead className="bg-stone-100 dark:bg-slate-900"><tr><th className="p-2">{zh ? '日期' : 'Date'}</th><th className="p-2">{zh ? '主体' : 'Actors'}</th><th className="p-2">{zh ? '事实' : 'Fact'}</th><th className="p-2">{zh ? '来源' : 'Source'}</th><th className="p-2">{zh ? '原文' : 'Excerpt'}</th><th className="p-2">{zh ? '复核' : 'Verified'}</th><th className="p-2" /></tr></thead><tbody>{facts.map((fact) => <tr key={fact.id} className="border-t border-stone-100 align-top dark:border-slate-800"><td className="p-1"><input aria-label={`${fact.id} date`} className={inputClass} value={fact.date ?? ''} placeholder="YYYY-MM-DD" onChange={(event) => update(fact.id, { date: event.target.value || undefined, dateText: event.target.value || undefined })}/></td><td className="p-1"><input aria-label={`${fact.id} actors`} className={inputClass} value={fact.actors.join('、')} onChange={(event) => update(fact.id, { actors: event.target.value.split(/[、,，]/).map((value) => value.trim()).filter(Boolean) })}/></td><td className="p-1"><textarea aria-label={`${fact.id} fact`} className={`${inputClass} min-w-64`} value={fact.text} onChange={(event) => update(fact.id, { text: event.target.value })}/></td><td className="p-1"><input aria-label={`${fact.id} source`} className={inputClass} value={fact.source.path} onChange={(event) => update(fact.id, { source: { ...fact.source, path: event.target.value } })}/></td><td className="p-1"><textarea aria-label={`${fact.id} excerpt`} className={`${inputClass} min-w-56`} value={fact.source.excerpt} onChange={(event) => update(fact.id, { source: { ...fact.source, excerpt: event.target.value } })}/></td><td className="p-1 text-center"><input aria-label={`${fact.id} verified`} type="checkbox" checked={fact.verified} onChange={(event) => update(fact.id, { verified: event.target.checked })}/></td><td className="p-1"><button type="button" aria-label={`${fact.id} delete`} className="rounded p-1 text-rose-500" onClick={() => setFacts((current) => current.filter((item) => item.id !== fact.id))}><FiTrash2 /></button></td></tr>)}</tbody></table></div></div> : null}

          {tab === 'diff' ? <div className="space-y-3"><div className="grid gap-3 lg:grid-cols-2"><label className="text-xs">{zh ? '旧版本' : 'Old version'}<textarea aria-label={zh ? '旧版本' : 'Old version'} className={`${inputClass} mt-1 min-h-48`} value={oldText} onChange={(event) => setOldText(event.target.value)}/></label><label className="text-xs">{zh ? '新版本' : 'New version'}<textarea aria-label={zh ? '新版本' : 'New version'} className={`${inputClass} mt-1 min-h-48`} value={newText} onChange={(event) => setNewText(event.target.value)}/></label></div><button type="button" className="rounded-lg bg-primary-600 px-3 py-1.5 text-xs text-white" onClick={() => setDiff(diffLegalDocuments(oldText, newText))}>{zh ? '比较版本' : 'Compare versions'}</button>{diff ? <div className="rounded-xl border border-stone-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900"><p className="text-xs text-stone-500 dark:text-slate-400">+{diff.added} / -{diff.deleted}{diff.truncated ? (zh ? '（仅前 400 行）' : ' (first 400 lines)') : ''}</p><div className="mt-2 font-mono text-xs">{diff.lines.map((line, index) => <div key={index} className={line.kind === 'add' ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300' : line.kind === 'delete' ? 'bg-rose-50 text-rose-800 dark:bg-rose-950/30 dark:text-rose-300' : 'text-stone-500 dark:text-slate-400'}>{line.kind === 'add' ? '+' : line.kind === 'delete' ? '-' : ' '}{line.text || ' '}</div>)}</div></div> : null}</div> : null}

          {tab === 'review' ? <div className="space-y-2">{!issues.length ? <p className="text-sm text-emerald-600">{zh ? '当前没有待核查项。' : 'No review items.'}</p> : issues.map((issue) => <button key={issue.id} type="button" className="flex w-full items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-left text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/20 dark:text-amber-100" onClick={() => setTab('matrix')}><FiFileText className="mt-0.5 shrink-0" />{issue.message}<span className="ml-auto shrink-0 text-stone-400 dark:text-slate-500">{issue.factId}</span></button>)}</div> : null}
        </main>
      </div>
    </div>
  );
};
