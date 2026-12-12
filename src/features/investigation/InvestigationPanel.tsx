import React, { useEffect, useState } from 'react';
import { FiDownload, FiExternalLink, FiSearch } from 'react-icons/fi';
import { useKnowledgeStore } from '../../store/knowledgeStore';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { useModelStore } from '../../store/modelStore';
import { useSettingStore } from '../../store/settingStore';
import { showError } from '../../store/errorStore';
import type { InvestigationReport } from './report';
import { investigationToMarkdown } from './report';
import { registerEvidenceBundle } from '../evidenceGraph/store';
import { useMatterStore } from '../matters/store';

export const InvestigationPanel: React.FC = () => {
  const locale = useSettingStore((state) => state.locale);
  const zh = locale !== 'en';
  const workspaceId = useMatterStore((state) => state.activeMatterId) ?? undefined;
  const getEmbedConfigForIpc = useKnowledgeStore((state) => state.getEmbedConfigForIpc);
  const workspaceRoot = useWorkspaceStore((state) => state.rootPath);
  const models = useModelStore((state) => state.models);
  const [goal, setGoal] = useState('');
  const [root, setRoot] = useState(workspaceRoot);
  const [modelId, setModelId] = useState('');
  const [report, setReport] = useState<InvestigationReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (report) registerEvidenceBundle(report, { matterId: workspaceId, bundleId: `investigation:${report.goal}:${report.createdAt}` });
  }, [report, workspaceId]);

  const run = async () => {
    if (!goal.trim()) { setError(zh ? '请输入调查目标' : 'Enter an investigation goal'); return; }
    const embed = getEmbedConfigForIpc();
    if (!embed) { setError(zh ? '请先配置嵌入服务并建立知识索引' : 'Configure embeddings and build the knowledge index first'); return; }
    if (!root.trim()) { setError(zh ? '请选择资料目录' : 'Choose a source directory'); return; }
    setBusy(true); setError('');
    try {
      const result = await window.electron.investigationRun({ goal: goal.trim(), root: root.trim(), embed, model: models.find((model) => model.id === modelId) });
      if (result.ok && result.report) setReport(result.report);
      else setError(result.error || (zh ? '调查失败' : 'Investigation failed'));
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setBusy(false); }
  };

  const exportReport = async (format: 'docx' | 'pdf') => {
    if (!report) return;
    const result = await window.electron.saveAssistantExport({ format, content: investigationToMarkdown(report), defaultBaseName: zh ? '证据调查报告' : 'Evidence investigation' });
    if (!result.ok && result.error) showError('common.operationFailed', { detail: result.error });
  };

  return (
    <div className="space-y-4" data-testid="investigation-panel">
      <div><h3 className="text-sm font-medium">{zh ? '证据调查 Agent' : 'Evidence investigation agent'}</h3><p className="mt-1 text-xs text-stone-500 dark:text-slate-400">{zh ? '调查问题 → 多轮检索 → 覆盖与冲突矩阵。模型只能引用真实来源。' : 'Plan → iterative search → coverage and conflicts. Only real sources are allowed.'}</p></div>
      <textarea aria-label={zh ? '调查目标' : 'Investigation goal'} className="min-h-20 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900" value={goal} onChange={(event) => setGoal(event.target.value)} placeholder={zh ? '例如：查明设备质量异议的最早日期及双方陈述差异' : 'e.g. Find the first quality objection and conflicting statements'} />
      <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto]"><div className="flex gap-2"><input aria-label={zh ? '资料目录' : 'Source directory'} className="min-w-0 flex-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900" value={root} onChange={(event) => setRoot(event.target.value)} placeholder={zh ? '资料目录' : 'Source directory'} /><button type="button" className="rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs dark:border-slate-600" onClick={() => void window.electron.runtimeChooseDirectory().then((value) => { if (value) setRoot(value); })}>{zh ? '选择目录' : 'Choose'}</button></div><select aria-label={zh ? '分析模型（可选）' : 'Analysis model (optional)'} className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900" value={modelId} onChange={(event) => setModelId(event.target.value)}><option value="">{zh ? '本地事实矩阵（不调用模型）' : 'Local matrix (no model)'}</option>{models.filter((model) => model.isChatModel !== false).map((model) => <option key={model.id} value={model.id}>{model.name}</option>)}</select><button type="button" disabled={busy} className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-primary-600 px-4 py-2 text-xs font-semibold text-white disabled:opacity-45" onClick={() => void run()}><FiSearch />{busy ? (zh ? '调查中…' : 'Investigating…') : (zh ? '开始调查' : 'Investigate')}</button></div>
      {error ? <p role="alert" className="text-xs text-rose-600">{error}</p> : null}
      {report ? <section className="space-y-3 rounded-xl border border-stone-200 p-3 dark:border-slate-700"><div className="flex items-center justify-between gap-2"><h4 className="text-sm font-medium">{zh ? '调查结果' : 'Investigation result'}</h4><div className="flex gap-2"><button type="button" className="rounded-lg border border-stone-300 px-2 py-1 text-xs dark:border-slate-600" onClick={() => void exportReport('docx')}><FiDownload className="mr-1 inline" />Word</button><button type="button" className="rounded-lg border border-stone-300 px-2 py-1 text-xs dark:border-slate-600" onClick={() => void exportReport('pdf')}><FiDownload className="mr-1 inline" />PDF</button></div></div>
        {report.questions.map((question) => <article key={question.id} className="rounded-lg border border-stone-100 p-3 dark:border-slate-800"><div className="flex items-center gap-2"><h5 className="min-w-0 flex-1 text-xs font-semibold">{question.question}</h5><span className={`text-[10px] ${question.status === 'uncovered' ? 'text-amber-600' : 'text-emerald-600'}`}>{question.status}</span></div><div className="mt-2 space-y-2">{question.facts.map((fact, index) => <div key={index} className="rounded bg-stone-50 p-2 text-xs dark:bg-slate-900/60"><p>{fact.text} <span className="text-primary-600">[{fact.sourceRef}]</span> · {fact.support}</p><details className="mt-1 text-stone-500 dark:text-slate-400"><summary>{zh ? '原文' : 'Excerpt'}</summary><p className="mt-1 whitespace-pre-wrap">{fact.excerpt}</p></details></div>)}</div></article>)}
        {report.conflicts.length ? <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs dark:border-amber-900/50 dark:bg-amber-950/20"><h5 className="font-medium">{zh ? '冲突与差异' : 'Conflicts'}</h5>{report.conflicts.map((fact, index) => <p key={index} className="mt-1">{fact.text} [{fact.sourceRef}]</p>)}</div> : null}
        {report.uncovered.length ? <div className="rounded-lg border border-stone-200 p-3 text-xs dark:border-slate-700"><h5 className="font-medium">{zh ? '未覆盖问题' : 'Uncovered'}</h5>{report.uncovered.map((item) => <p key={item} className="mt-1 text-amber-600">{item}</p>)}</div> : null}
        <div className="flex flex-wrap gap-1.5">{report.sources.map((source) => <button key={source.ref} type="button" className="inline-flex items-center gap-1 rounded-full border border-sky-200 px-2 py-0.5 text-[10px] text-sky-700 dark:border-sky-800 dark:text-sky-300" title={source.path} onClick={() => void window.electron.knowledgeOpenSource({ root, path: source.path, action: 'open' })}><FiExternalLink size={10} />[{source.ref}] {source.path.split(/[\\/]/).pop()}</button>)}</div>
      </section> : null}
    </div>
  );
};
