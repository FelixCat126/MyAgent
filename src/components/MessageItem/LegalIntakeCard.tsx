import React from 'react';
import { FiAlertTriangle, FiCheckSquare, FiFileText, FiLink, FiLoader } from 'react-icons/fi';
import type { LegalIntakeMessageMeta, LegalSourceRef } from '../../features/legalIntake/types';
import { CaseLawPanel } from './CaseLawPanel';
import { showError } from '../../store/errorStore';

const quietButton = 'inline-flex items-center gap-1 rounded-md border border-stone-300 px-2 py-1 text-[11px] text-stone-600 hover:bg-stone-100 dark:border-slate-600 dark:bg-slate-800/50 dark:text-slate-300 dark:hover:bg-slate-700';

export const LegalIntakeCard: React.FC<{ value: LegalIntakeMessageMeta }> = ({ value }) => {
  const openSource = async (ref: LegalSourceRef) => {
    const result = await window.electron.openLocalFile({ path: ref.path });
    if (!result.ok) showError('message.fileOpenFailed', { detail: result.error || '' });
  };
  if (value.status === 'running') {
    return <section className="mt-3 rounded-xl border border-cyan-200 bg-cyan-50/60 p-3 dark:border-cyan-900/50 dark:bg-cyan-950/20" data-testid="legal-intake-card" role="status"><h4 className="flex items-center gap-2 text-xs font-medium"><FiLoader className="animate-spin" />法律材料受理中</h4><p className="mt-2 text-xs text-stone-600 dark:text-slate-300">{value.currentStep || '正在创建任务'}</p><p className="mt-1 text-[11px] text-stone-500 dark:text-slate-400">正在执行真实解析、案件合成和文书任务，可随当前对话停止。</p></section>;
  }
  if (value.status !== 'completed' || !value.result) {
    return <section className="mt-3 rounded-xl border border-rose-200 bg-rose-50/60 p-3 text-xs text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/20 dark:text-rose-300" data-testid="legal-intake-card" role="alert"><FiAlertTriangle className="mr-1 inline" />{value.error || '法律材料受理未完成'}</section>;
  }
  const { matter, pleading } = value.result;
  return <section className="mt-3 space-y-3 rounded-xl border border-stone-200 bg-white/70 p-3 dark:border-slate-700 dark:bg-slate-900/40" data-testid="legal-intake-card">
    <div><h4 className="flex items-center gap-2 text-xs font-semibold"><FiCheckSquare className="text-emerald-600" />法律材料整理与要素式起诉状</h4><p className="mt-1 text-[11px] text-stone-500 dark:text-slate-400">{pleading.templateName} · {pleading.templateKind === 'official' ? '官方示范文本' : '通用工作底稿'} · {pleading.templateVersion}</p>{pleading.officialSourceUrl ? <a className="mt-1 inline-flex items-center gap-1 text-[11px] text-cyan-700 hover:underline dark:text-cyan-300" href={pleading.officialSourceUrl} target="_blank" rel="noreferrer"><FiLink />模板来源</a> : null}</div>
    <div className="grid grid-cols-3 gap-2 text-center text-[11px]"><div className="rounded-lg bg-stone-100 p-2 dark:bg-slate-800"><strong className="block text-sm">{matter.sources.length}</strong>材料</div><div className="rounded-lg bg-stone-100 p-2 dark:bg-slate-800"><strong className="block text-sm">{matter.facts.length}</strong>事实</div><div className="rounded-lg bg-stone-100 p-2 dark:bg-slate-800"><strong className="block text-sm">{matter.contradictions.length}</strong>矛盾/差异</div></div>
    <details open className="rounded-lg border border-stone-200 p-2.5 dark:border-slate-700"><summary className="cursor-pointer text-xs font-medium">材料里有什么、能证明什么</summary><div className="mt-2 space-y-2">{matter.facts.slice(0, 8).map((fact) => <div key={fact.id} className="text-xs"><p>{fact.text}</p><div className="mt-1 flex flex-wrap gap-1">{fact.sourceRefs.map((ref, index) => <button type="button" className={quietButton} key={`${ref.documentId}-${index}`} onClick={() => void openSource(ref)} title={ref.excerpt}>{ref.locator}</button>)}</div></div>)}</div></details>
    <details className="rounded-lg border border-amber-200 p-2.5 dark:border-amber-900/50"><summary className="cursor-pointer text-xs font-medium">不能证明什么、矛盾和缺口</summary><div className="mt-2 space-y-1.5 text-xs">{matter.warnings.slice(0, 6).map((warning, index) => <p key={index} className="text-stone-600 dark:text-slate-300">{warning}</p>)}{matter.contradictions.map((item) => <p key={item.id} className="text-amber-700 dark:text-amber-300">[{item.severity}] {item.message}</p>)}{matter.missingItems.slice(0, 10).map((item, index) => <p key={index} className="text-stone-600 dark:text-slate-300">· {item}</p>)}</div></details>
    {value.result.caseLaw ? <CaseLawPanel result={value.result.caseLaw} /> : null}
    <details className="rounded-lg border border-stone-200 p-2.5 dark:border-slate-700" data-testid="legal-pleading-fields"><summary className="cursor-pointer text-xs font-medium"><FiFileText className="mr-1 inline" />查看 {pleading.fields.length} 个起诉状栏目及来源</summary><div className="mt-2 max-h-96 space-y-2 overflow-auto">{pleading.fields.map((field) => <article key={field.id} className="rounded-lg bg-stone-50 p-2 dark:bg-slate-800/70"><div className="flex items-start justify-between gap-2"><strong className="text-xs">{field.label}</strong><span className={`shrink-0 text-[10px] ${field.status === 'filled' ? 'text-emerald-600' : field.status === 'conflict' ? 'text-rose-600' : 'text-amber-600'}`}>{field.status}</span></div><p className="mt-1 whitespace-pre-wrap break-words text-[11px] text-stone-600 dark:text-slate-300">{field.value}</p>{field.note ? <p className="mt-1 text-[10px] text-stone-500 dark:text-slate-400">{field.note}</p> : null}<div className="mt-1 flex flex-wrap gap-1">{field.sourceRefs.map((ref, index) => <button type="button" className={quietButton} key={`${ref.documentId}-${index}`} onClick={() => void openSource(ref)} title={ref.excerpt}>来源：{ref.locator}</button>)}</div></article>)}</div></details>
    <p className="text-[11px] text-amber-700 dark:text-amber-300">自动填写不等于完成法律审查。事实、诉讼请求、金额、管辖、证据及签署均须承办律师复核。</p>
  </section>;
};
