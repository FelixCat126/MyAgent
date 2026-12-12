import React, { useState } from 'react';
import { FiAlertTriangle, FiBookOpen, FiCheckSquare, FiLink } from 'react-icons/fi';
import type { CaseLawMatch, CaseLawSearchResult } from '../../features/legalCaseLaw/types';
import { ArgumentMatrixPanel } from './ArgumentMatrixPanel';

function kindLabel(kind: CaseLawMatch['case']['kind']): string {
  return kind === 'guiding' ? '最高院指导案例' : kind === 'gazette' ? '最高院公报案例' : kind === 'typical' ? '典型案例' : '其他裁判文书';
}

const MatchCard: React.FC<{ match: CaseLawMatch; review: boolean; onToggle: () => void }> = ({ match, review, onToggle }) => {
  const { case: item } = match;
  return <article className="rounded-lg border border-stone-200 bg-stone-50 p-2.5 dark:border-slate-700 dark:bg-slate-800/60">
    <div className="flex flex-wrap items-start justify-between gap-2"><div><h5 className="text-xs font-medium">{item.caseNumber ? `${item.caseNumber} · ` : ''}{item.title}</h5><p className="mt-0.5 text-[11px] text-stone-500 dark:text-slate-400">{kindLabel(item.kind)} · {item.court} · 相关性分数 {match.score.total}（不是胜诉率）</p></div><button type="button" onClick={onToggle} className="rounded-md border border-stone-300 px-2 py-1 text-[10px] text-stone-600 hover:bg-stone-100 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-700">{review ? '已标记复核' : '标记复核'}</button></div>
    <a href={item.officialUrl} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-[11px] text-cyan-700 hover:underline dark:text-cyan-300"><FiLink />官方原文</a>
    <p className="mt-2 text-[11px] text-stone-600 dark:text-slate-300">相近要素：{match.sharedConcepts.join('、') || '无明确共同要素'}</p>
    {match.ruleCandidates.length ? <details className="mt-2 text-[11px]"><summary className="cursor-pointer font-medium">裁判规则候选原文</summary>{match.ruleCandidates.map((rule, index) => <blockquote key={index} className="mt-1 border-l-2 border-cyan-700 pl-2 text-stone-600 dark:text-slate-300">{rule}</blockquote>)}</details> : null}
    {match.excerpts.length ? <details className="mt-2 text-[11px]"><summary className="cursor-pointer font-medium">匹配原文与定位</summary>{match.excerpts.map((excerpt, index) => <p key={index} className="mt-1 rounded bg-white p-2 text-stone-600 dark:bg-slate-900/60 dark:text-slate-300">[{excerpt.section}] {excerpt.text}</p>)}</details> : null}
    {match.materialDifferences.length ? <p className="mt-2 text-[11px] text-rose-600 dark:text-rose-300">{match.materialDifferences.join('；')}</p> : null}
    {match.unknownFacts.length ? <p className="mt-2 text-[11px] text-amber-700 dark:text-amber-300">{match.unknownFacts.join('；')}</p> : null}
    <p className="mt-2 text-[10px] text-stone-500 dark:text-slate-400">{match.cautions[0]}</p>
  </article>;
};

export const CaseLawPanel: React.FC<{ result: CaseLawSearchResult }> = ({ result }) => {
  const [reviewIds, setReviewIds] = useState<Set<string>>(new Set());
  const [refreshState, setRefreshState] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const refresh = async () => {
    setRefreshing(true); setRefreshState('正在核验官方案例正文…');
    try {
      const response = await window.electron.legalCaseLawRefresh();
      setRefreshState(response.ok ? `案例库已更新为 ${response.index?.libraryVersion}，重新发送材料即可按新库检索。${response.warnings.length ? ` ${response.warnings.length} 条更新警告` : ''}` : response.error || '案例库更新失败，已保留上一有效版本');
    } finally { setRefreshing(false); }
  };
  const toggle = (id: string) => setReviewIds((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  return <details className="rounded-lg border border-stone-200 p-2.5 dark:border-slate-700" data-testid="case-law-panel"><summary className="cursor-pointer text-xs font-medium"><FiBookOpen className="mr-1 inline" />类案与裁判规则（指导案例 {result.guidingCases.length} · 扩展 {result.extendedCases.length}）</summary><div className="mt-2 space-y-3">
    <p className="text-[11px] text-stone-500 dark:text-slate-400">案例库 {result.libraryVersion} · 本地检索画像 {result.profile.fingerprint.slice(0, 12)} · 评分只用于排序</p>
    <div className="flex flex-wrap items-center gap-2"><button type="button" disabled={refreshing} onClick={() => void refresh()} className="rounded-md border border-stone-300 px-2 py-1 text-[11px] text-stone-600 hover:bg-stone-100 disabled:opacity-45 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-700">{refreshing ? '正在更新官方库' : '更新官方案例库'}</button>{refreshState ? <p className="text-[11px] text-stone-500 dark:text-slate-400" role="status">{refreshState}</p> : null}</div>
    <section><h5 className="mb-2 text-xs font-medium" data-testid="case-law-guiding">最高人民法院指导案例</h5>{result.guidingCases.length ? <div className="space-y-2">{result.guidingCases.map((match) => <MatchCard key={match.case.id} match={match} review={reviewIds.has(match.case.id)} onToggle={() => toggle(match.case.id)} />)}</div> : <p className="text-xs text-stone-500 dark:text-slate-400">未达到纳入阈值的指导案例，不使用其他案例冒充。</p>}</section>
    <section><h5 className="mb-2 text-xs font-medium" data-testid="case-law-extended">公报、典型案例及其他裁判文书</h5>{result.extendedCases.length ? <div className="space-y-2">{result.extendedCases.map((match) => <MatchCard key={match.case.id} match={match} review={reviewIds.has(match.case.id)} onToggle={() => toggle(match.case.id)} />)}</div> : <p className="text-xs text-stone-500 dark:text-slate-400">没有达到阈值的扩展案例。</p>}</section>
    <ArgumentMatrixPanel entries={result.argumentMatrix} />
    {result.excluded.length ? <details className="text-[11px]"><summary className="cursor-pointer text-stone-500 dark:text-slate-400">查看候选排除原因</summary>{result.excluded.map((item) => <p key={item.case.id} className="mt-1 text-stone-500 dark:text-slate-400">{item.case.title}：{item.reason}</p>)}</details> : null}
    <div className="space-y-1 text-[11px] text-amber-700 dark:text-amber-300">{result.warnings.map((warning, index) => <p key={index}><FiAlertTriangle className="mr-1 inline" />{warning}</p>)}</div>
    {reviewIds.size ? <p className="flex items-center gap-1 text-[11px] text-emerald-700 dark:text-emerald-300"><FiCheckSquare />已标记 {reviewIds.size} 个案例供承办律师复核，未自动写入起诉状。</p> : null}
  </div></details>;
};
