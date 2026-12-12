import React, { useEffect, useMemo, useState } from 'react';
import { FiDownload, FiExternalLink, FiFileText, FiImage, FiSearch, FiStopCircle } from 'react-icons/fi';
import { useModelStore } from '../../store/modelStore';
import { useSettingStore } from '../../store/settingStore';
import { useWebSearchStore } from '../../store/webSearchStore';
import { showError } from '../../store/errorStore';
import type { RuntimeSnapshot } from '../runtime/api';
import type { WebResearchReport } from './types';
import { researchReportToMarkdown } from './report';
import { localFileProtocolUrl } from '../../utils/localFileUrl';
import { useMatterStore } from '../matters/store';
import { registerEvidenceBundle } from '../evidenceGraph/store';
import { privacyCandidates } from '../routing/privacyPolicy';

const inputClass = 'w-full min-w-0 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-900';

export const ResearchPanel: React.FC = () => {
  const locale = useSettingStore((state) => state.locale);
  const zh = locale !== 'en';
  const models = useModelStore((state) => state.models);
  const privacyMode = useModelStore((state) => state.routingPrivacyMode);
  const provider = useWebSearchStore((state) => state.provider);
  const apiKey = useWebSearchStore((state) => state.apiKey);
  const workspaceId = useMatterStore((state) => state.activeMatterId) ?? undefined;
  const synthesisModels = useMemo(() => privacyCandidates(models.filter((model) => model.isChatModel !== false), privacyMode), [models, privacyMode]);
  const [goal, setGoal] = useState('');
  const [seedUrls, setSeedUrls] = useState('');
  const [maxPages, setMaxPages] = useState(6);
  const [modelId, setModelId] = useState('');
  const [taskId, setTaskId] = useState('');
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState('');
  const [snapshot, setSnapshot] = useState<RuntimeSnapshot>({ tasks: [], schedules: [], connections: [] });
  useEffect(() => {
    void window.electron.runtimeGetState().then(setSnapshot).catch((reason) => setError(reason instanceof Error ? reason.message : String(reason)));
    return window.electron.onRuntimeChanged(setSnapshot);
  }, []);
  const task = snapshot.tasks.find((item) => item.id === taskId);
  const latestReport = useMemo(() => [...snapshot.tasks].reverse().find((item) => item.kind === 'research' && item.status === 'completed' && item.result && (!workspaceId || item.workspaceId === workspaceId))?.result as WebResearchReport | undefined, [snapshot.tasks, workspaceId]);
  const report = (task?.status === 'completed' ? task.result as WebResearchReport : undefined) ?? (!taskId ? latestReport : undefined);
  const running = starting || task?.status === 'queued' || task?.status === 'running';
  useEffect(() => {
    if (report) registerEvidenceBundle(report, { matterId: report.workspaceId ?? workspaceId, bundleId: `research:${report.id}` });
  }, [report, workspaceId]);

  const run = async () => {
    if (!goal.trim()) { setError(zh ? '请输入研究目标' : 'Enter a research goal'); return; }
    setStarting(true); setError('');
    try {
      const model = synthesisModels.find((item) => item.id === modelId);
      const result = await window.electron.researchRun({
        goal: goal.trim(), seedUrls: seedUrls.split(/\s+/).map((item) => item.trim()).filter(Boolean), maxPages, workspaceId,
        search: { provider, apiKey }, ...(model ? { model } : {}),
      });
      if (result.ok && result.taskId) setTaskId(result.taskId);
      else setError(result.error || (zh ? '无法启动研究' : 'Unable to start research'));
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setStarting(false); }
  };

  const exportReport = async (format: 'md' | 'docx' | 'pdf') => {
    if (!report) return;
    if (format === 'md') {
      const result = await window.electron.saveTextFile({ defaultName: 'web-research.md', content: researchReportToMarkdown(report), filters: [{ name: 'Markdown', extensions: ['md'] }] });
      if (!result.ok && result.error) showError('common.operationFailed', { detail: result.error });
    } else {
      const result = await window.electron.saveAssistantExport({ format, content: researchReportToMarkdown(report), defaultBaseName: 'web-research' });
      if (!result.ok && result.error) showError('common.operationFailed', { detail: result.error });
    }
  };

  return (
    <div className="min-w-0 space-y-4 [container-type:inline-size]" data-testid="research-panel">
      <div><h3 className="text-sm font-medium">{zh ? '深度网页研究 Agent' : 'Deep web research agent'}</h3><p className="mt-1 text-xs text-stone-500 dark:text-slate-400">{zh ? '搜索、逐页读取、相关链接追踪与综合；每个来源保留 URL、DOM、正文和截图。' : 'Search, read pages, follow relevant links and synthesize with URL, DOM, text and screenshot evidence.'}</p></div>
      <textarea aria-label={zh ? '网页研究目标' : 'Web research goal'} className={`${inputClass} min-h-20 text-sm`} value={goal} onChange={(event) => setGoal(event.target.value)} placeholder={zh ? '例如：研究某项技术的当前方案、差异和官方依据' : 'Research a topic, compare approaches and collect primary sources'} />
      <textarea aria-label={zh ? '起始网址' : 'Seed URLs'} className={`${inputClass} min-h-14`} value={seedUrls} onChange={(event) => setSeedUrls(event.target.value)} placeholder={zh ? '起始网址（可选，每行或空格分隔，最多 6 个）' : 'Optional seed URLs, up to 6'} />
      <div className="grid min-w-0 gap-2 [@container(min-width:36rem)]:grid-cols-[100px_minmax(0,1fr)_auto]">
        <label className="min-w-0 text-xs">{zh ? '最多页数' : 'Max pages'}<input aria-label={zh ? '最多抓取页数' : 'Maximum pages'} type="number" min="1" max="12" className={`${inputClass} mt-1`} value={maxPages} onChange={(event) => setMaxPages(Math.min(12, Math.max(1, Number(event.target.value) || 1)))} /></label>
        <label className="min-w-0 text-xs">{zh ? '综合方式' : 'Synthesis'}<select aria-label={zh ? '研究综合模型' : 'Research synthesis model'} className={`${inputClass} mt-1`} value={modelId} onChange={(event) => setModelId(event.target.value)}><option value="">{zh ? '原文证据摘录（不调用模型）' : 'Evidence excerpts (no model)'}</option>{synthesisModels.map((model) => <option key={model.id} value={model.id}>{model.name}</option>)}</select></label>
        <div className="flex flex-wrap items-end gap-2">
          {running && taskId ? <button type="button" className="inline-flex items-center gap-1 rounded-lg border border-rose-300 px-3 py-2 text-xs text-rose-600" onClick={() => void window.electron.runtimeCancelTask(taskId)}><FiStopCircle />{zh ? '停止' : 'Stop'}</button> : null}
          <button type="button" disabled={running} className="inline-flex items-center gap-1.5 rounded-lg bg-primary-600 px-4 py-2 text-xs font-semibold text-white disabled:opacity-45" onClick={() => void run()}><FiSearch />{running ? (zh ? '研究中…' : 'Researching…') : (zh ? '开始研究' : 'Start research')}</button>
        </div>
      </div>
      {error ? <p role="alert" className="text-xs text-rose-600">{error}</p> : null}
      {task && running ? <section className="rounded-xl border border-stone-200 p-3 text-xs dark:border-slate-700"><p>{zh ? '后台研究任务正在执行，离开此页不会中断。' : 'The durable research task continues if you leave this panel.'}</p><div className="mt-2 space-y-1">{task.steps.slice(-6).map((item) => <p key={item.key} className="text-stone-500 dark:text-slate-400">{item.status} · {item.title}</p>)}</div></section> : null}
      {task?.status === 'failed' ? <p role="alert" className="rounded-lg bg-rose-50 p-3 text-xs text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">{task.error}</p> : null}
      {report ? <section className="space-y-3 rounded-xl border border-stone-200 p-3 dark:border-slate-700">
        <div className="flex flex-wrap items-center justify-between gap-2"><div><h4 className="text-sm font-medium">{zh ? '研究报告' : 'Research report'}</h4><p className="text-xs text-stone-500 dark:text-slate-400">{report.sources.length} {zh ? '个真实来源' : 'captured sources'} · {report.synthesis === 'model' ? report.modelName : (zh ? '原文摘录' : 'Evidence only')}</p></div><div className="flex flex-wrap gap-1.5"><button type="button" className="rounded-lg border border-stone-300 px-2 py-1 text-xs dark:border-slate-600" onClick={() => void exportReport('md')}><FiDownload className="mr-1 inline" />MD</button><button type="button" className="rounded-lg border border-stone-300 px-2 py-1 text-xs dark:border-slate-600" onClick={() => void exportReport('docx')}>Word</button><button type="button" className="rounded-lg border border-stone-300 px-2 py-1 text-xs dark:border-slate-600" onClick={() => void exportReport('pdf')}>PDF</button></div></div>
        {report.incomplete ? <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-700 dark:bg-amber-950/30 dark:text-amber-300">{zh ? '存在访问或完整性警告，请结合下方来源复核。' : 'Some access or completeness warnings need review.'}</p> : null}
        <p className="whitespace-pre-wrap break-words text-sm">{report.summary}</p>
        <div className="space-y-2">{report.findings.map((finding, index) => <p key={index} className="rounded-lg bg-stone-50 p-2.5 text-xs dark:bg-slate-900/60">{finding.text} <span className="text-primary-600 dark:text-primary-300">{finding.sourceRefs.map((ref) => `[${ref}]`).join(' ')}</span></p>)}</div>
        <div className="space-y-3">{report.sources.map((source) => <article key={source.ref} className="overflow-hidden rounded-xl border border-stone-200 dark:border-slate-700"><div className="grid min-w-0 gap-3 p-3 [@container(min-width:34rem)]:grid-cols-[180px_minmax(0,1fr)]"><img className="aspect-video w-full rounded-lg border border-stone-200 object-cover object-top dark:border-slate-700" src={localFileProtocolUrl(source.screenshotPath)} alt={`${source.ref} ${source.title}`} /><div className="min-w-0"><h5 className="break-words text-xs font-semibold">[{source.ref}] {source.title}</h5><a className="mt-1 inline-flex max-w-full items-center gap-1 truncate text-xs text-sky-600 dark:text-sky-300" href={source.url} target="_blank" rel="noreferrer"><FiExternalLink /> <span className="truncate">{source.url}</span></a><p className="mt-2 line-clamp-4 whitespace-pre-wrap text-xs text-stone-500 dark:text-slate-400">{source.excerpt}</p><div className="mt-2 flex flex-wrap gap-1.5"><button type="button" className="rounded border border-stone-300 px-2 py-1 text-[10px] dark:border-slate-600" onClick={() => void window.electron.openLocalFile({ path: source.domPath })}><FiFileText className="mr-1 inline" />DOM</button><button type="button" className="rounded border border-stone-300 px-2 py-1 text-[10px] dark:border-slate-600" onClick={() => void window.electron.openLocalFile({ path: source.screenshotPath })}><FiImage className="mr-1 inline" />{zh ? '截图' : 'Screenshot'}</button><button type="button" className="rounded border border-stone-300 px-2 py-1 text-[10px] dark:border-slate-600" onClick={() => void window.electron.openLocalFile({ path: source.textPath })}>{zh ? '正文' : 'Text'}</button></div></div></div></article>)}</div>
        {report.warnings.length ? <details className="text-xs text-amber-700 dark:text-amber-300"><summary>{zh ? '警告与执行轨迹' : 'Warnings and execution trace'}</summary><div className="mt-2 space-y-1">{report.warnings.map((warning, index) => <p key={index}>{warning}</p>)}{report.steps.map((item) => <p key={item.id} className="text-stone-500 dark:text-slate-400">{item.kind} · {item.title} · {item.status}</p>)}</div></details> : null}
      </section> : null}
    </div>
  );
};
