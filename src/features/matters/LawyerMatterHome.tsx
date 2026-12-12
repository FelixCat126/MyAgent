import React, { useEffect, useMemo, useState } from 'react';
import { FiArrowRight, FiBriefcase, FiCheckSquare, FiDownload, FiFileText, FiFolder, FiPlus, FiRefreshCw } from 'react-icons/fi';
import { useChatStore } from '../../store/chatStore';
import { LegalIntakeInbox } from '../legalIntake/LegalIntakeInbox';
import { LegalRevisionPanel } from '../legalIntake/LegalRevisionPanel';
import { useEntitlementStore } from '../entitlement/store';
import { useLawyerPreferenceStore } from '../entitlement/lawyerPreference';
import type { RuntimeAPI, RuntimeSnapshot } from '../runtime/api';
import { buildMatterHomeSummary } from './homeSelectors';
import { useMatterStore } from './store';

const emptyRuntime: RuntimeSnapshot = { tasks: [], schedules: [], connections: [] };
const buttonClass = 'inline-flex items-center justify-center gap-1.5 rounded-lg border border-stone-300 px-3 py-2 text-xs hover:bg-stone-100 disabled:opacity-45 dark:border-slate-600 dark:hover:bg-slate-800';
const cardClass = 'rounded-xl border border-stone-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900/40';
type HomeTab = 'case' | 'todo' | 'results';

export const LawyerMatterHome: React.FC<{
  api?: RuntimeAPI;
  onOpenSession?: (sessionId: string) => void;
  onAdvanced: () => void;
}> = ({ api: providedApi, onOpenSession, onAdvanced }) => {
  const matters = useMatterStore((state) => state.matters);
  const todos = useMatterStore((state) => state.todos);
  const activeMatterId = useMatterStore((state) => state.activeMatterId);
  const sessions = useChatStore((state) => state.sessions);
  const entitlement = useEntitlementStore((state) => state.snapshot);
  const entitlementLoaded = useEntitlementStore((state) => state.loaded);
  const refreshEntitlement = useEntitlementStore((state) => state.refresh);
  const autoEnabled = useLawyerPreferenceStore((state) => state.autoEnabled);
  const [selectedId, setSelectedId] = useState(activeMatterId ?? '');
  const [tab, setTab] = useState<HomeTab>('case');
  const [snapshot, setSnapshot] = useState<RuntimeSnapshot>(emptyRuntime);
  const [showInbox, setShowInbox] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const api = providedApi ?? window.electron as unknown as RuntimeAPI;
  useEffect(() => { void refreshEntitlement().catch(() => undefined); }, [refreshEntitlement]);
  useEffect(() => {
    let disposed = false;
    void api.runtimeGetState().then((value) => { if (!disposed) setSnapshot(value); }).catch((reason) => { if (!disposed) setError(reason instanceof Error ? reason.message : String(reason)); });
    const unsubscribe = api.onRuntimeChanged((value) => { if (!disposed) setSnapshot(value); });
    return () => { disposed = true; unsubscribe(); };
  }, [api]);
  const activeMatters = useMemo(() => matters.filter((matter) => matter.status === 'active' && matter.kind === 'case'), [matters]);
  const selected = activeMatters.find((matter) => matter.id === selectedId) ?? activeMatters[0];
  const summary = useMemo(() => selected ? buildMatterHomeSummary({ matter: selected, sessions, tasks: snapshot.tasks, todos }) : undefined, [selected, sessions, snapshot.tasks, todos]);
  const entitled = Boolean(entitlementLoaded && entitlement?.active);
  const openFile = (path: string) => { void window.electron.openLocalFile({ path }).then((result) => { if (!result.ok) setError(result.error || '无法打开文件'); }); };
  const createMatter = () => {
    if (!newTitle.trim()) return;
    const matter = useMatterStore.getState().createMatter({ title: newTitle.trim(), kind: 'case', description: '' });
    setSelectedId(matter.id); setNewTitle(''); setCreating(false); setTab('case');
  };
  const generateDelivery = async () => {
    if (!summary?.latestIntake) return;
    setBusy(true); setError('');
    const result = await window.electron.legalDeliveryRun({ taskId: summary.latestIntake.id });
    setBusy(false);
    if (!result.ok) { setError(result.error || '交付包未能启动'); return; }
    setTab('results');
  };
  const generateHearing = async () => {
    if (!summary?.latestIntake) return;
    setBusy(true); setError('');
    const result = await window.electron.legalHearingRun({ taskId: summary.latestIntake.id });
    setBusy(false);
    if (!result.ok) { setError(result.error || '开庭准备未能启动'); return; }
    setTab('results');
  };
  const revisionStarted = () => { setShowInbox(false); setTab('case'); };
  return <section className="space-y-4 text-stone-800 dark:text-slate-200" aria-label="律师案件首页" data-testid="matter-workbench" data-view="lawyer-home">
    <header className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-lg font-semibold">案件工作台</h2><p className="mt-1 text-xs text-stone-500 dark:text-slate-400">丢入材料，处理必要复核，直接拿取成果。</p></div><button type="button" className={buttonClass} onClick={onAdvanced}>高级工作台<FiArrowRight /></button></header>
    {entitlementLoaded && !entitled ? <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">律师专业新工作当前不可用；历史案件、会话和成果仍可打开。<button type="button" className="ml-2 underline" onClick={() => window.dispatchEvent(new CustomEvent('myagent-open-agent-tab', { detail: { tab: 'entitlement' } }))}>查看授权</button></div> : null}
    {entitled && !autoEnabled ? <p className="rounded-lg bg-stone-100 p-2 text-xs text-stone-500 dark:bg-slate-800/60 dark:text-slate-400">对话中的律师自动处理已停用；案件内仍可手动整理材料和生成成果。</p> : null}
    {error ? <p role="alert" className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">{error}</p> : null}
    <div className="grid items-start gap-4 lg:grid-cols-[220px_minmax(0,1fr)]">
      <aside className="space-y-2" aria-label="案件列表">
        <button type="button" className={`${buttonClass} w-full border-cyan-500 text-cyan-700 dark:text-cyan-300`} onClick={() => setCreating((value) => !value)}><FiPlus />新建案件</button>
        {creating ? <div className={`${cardClass} space-y-2`}><input aria-label="新案件名称" className="w-full rounded-lg border border-stone-300 bg-white px-2 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-900" value={newTitle} onChange={(event) => setNewTitle(event.target.value)} placeholder="案件名称" /><button type="button" className={`${buttonClass} w-full`} disabled={!newTitle.trim()} onClick={createMatter}>创建</button></div> : null}
        {activeMatters.map((matter) => <button key={matter.id} type="button" className={`w-full rounded-xl border p-3 text-left ${selected?.id === matter.id ? 'border-cyan-500 bg-cyan-50/50 dark:bg-cyan-950/20' : 'border-stone-200 dark:border-slate-700'}`} onClick={() => { setSelectedId(matter.id); setShowInbox(false); }}><FiBriefcase className="mb-2 text-stone-400" /><span className="block truncate text-sm font-medium">{matter.title}</span><span className="mt-1 block text-[11px] text-stone-500 dark:text-slate-400">{snapshot.tasks.filter((task) => task.workspaceId === matter.id && ['queued', 'running', 'awaiting_action', 'interrupted'].includes(task.status)).length} 项进行中</span></button>)}
        {!activeMatters.length ? <p className="p-3 text-xs text-stone-500 dark:text-slate-400">还没有进行中的案件。</p> : null}
      </aside>
      <main className="min-w-0 space-y-4">
        {!selected || !summary ? <div className="rounded-xl border border-dashed border-stone-300 p-10 text-center dark:border-slate-700"><FiBriefcase className="mx-auto text-2xl text-stone-400" /><h3 className="mt-3 text-sm font-medium">从一个案件开始</h3><p className="mt-2 text-xs text-stone-500 dark:text-slate-400">创建后即可批量加入合同、票据和网页材料。</p></div> : <>
          <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="text-base font-semibold">{selected.title}</h3><p className="mt-1 text-xs text-stone-500 dark:text-slate-400">{summary.legalResult ? `当前 v${summary.legalResult.revision ?? 1} · ${summary.legalResult.matter.sources.length} 份材料` : '等待添加材料'}</p></div><div className="flex flex-wrap gap-2"><button type="button" className={`${buttonClass} border-cyan-500 text-cyan-700 dark:text-cyan-300`} disabled={!entitled} onClick={() => setShowInbox((value) => !value)}><FiFolder />添加材料</button><button type="button" className={buttonClass} disabled={!entitled || !summary.latestIntake || busy} onClick={() => void generateHearing()}><FiFileText />开庭准备</button><button type="button" className={buttonClass} disabled={!entitled || !summary.latestIntake || busy} onClick={() => void generateDelivery()}><FiDownload />{busy ? '正在启动…' : '生成工作包'}</button></div></div>
          <nav className="flex gap-1.5" aria-label="案件日常视图">{([['case', '案件'], ['todo', `待办 ${summary.reviewEntries.length + summary.todos.filter((todo) => !todo.done).length + summary.runningCount}`], ['results', `成果 ${summary.legalResult?.artifacts.length ?? 0}`]] as const).map(([id, label]) => <button key={id} type="button" aria-pressed={tab === id} className={`rounded-lg px-3 py-1.5 text-xs ${tab === id ? 'bg-cyan-100 text-cyan-800 dark:bg-cyan-950/50 dark:text-cyan-100' : 'text-stone-500 dark:text-slate-400'}`} onClick={() => setTab(id)}>{label}</button>)}</nav>
          {tab === 'case' ? <div className="space-y-3">
            {showInbox ? <LegalIntakeInbox matterId={selected.id} matterName={selected.title} onStarted={revisionStarted} onClose={() => setShowInbox(false)} /> : null}
            <div className="grid gap-3 sm:grid-cols-3"><button type="button" className={`${cardClass} text-left`} onClick={() => setTab('todo')}><span className="text-xs text-stone-500 dark:text-slate-400">待确认</span><strong className="mt-1 block text-xl">{summary.reviewEntries.length}</strong></button><div className={cardClass}><span className="text-xs text-stone-500 dark:text-slate-400">进行中</span><strong className="mt-1 block text-xl">{summary.runningCount}</strong></div><button type="button" className={`${cardClass} text-left`} onClick={() => setTab('results')}><span className="text-xs text-stone-500 dark:text-slate-400">交付状态</span><strong className="mt-1 block text-sm">{summary.deliveryFreshness === 'current' ? '已有当前工作包' : summary.deliveryFreshness === 'stale' ? '有更新可生成' : '尚未生成'}</strong></button></div>
            {summary.latestIntake && summary.legalResult ? <LegalRevisionPanel task={summary.latestIntake} result={summary.legalResult} onStarted={revisionStarted} /> : <div className={`${cardClass} text-center`}><FiFolder className="mx-auto text-xl text-stone-400" /><p className="mt-2 text-sm">把第一批材料丢进来</p><p className="mt-1 text-xs text-stone-500 dark:text-slate-400">支持多文件或整个文件夹；原件不会被重命名或覆盖。</p><button type="button" className={`${buttonClass} mt-3`} disabled={!entitled} onClick={() => setShowInbox(true)}>选择材料</button></div>}
            <button type="button" className="text-xs text-cyan-700 dark:text-cyan-300" onClick={() => { useMatterStore.getState().selectMatter(selected.id); const sessionId = useChatStore.getState().createSession(null, selected.id); onOpenSession?.(sessionId); }}>进入案件对话<FiArrowRight className="ml-1 inline" /></button>
          </div> : null}
          {tab === 'todo' ? <div className="space-y-3">
            <div className="flex items-center justify-between"><h3 className="text-sm font-medium">需要律师处理</h3><button type="button" className={buttonClass} onClick={() => window.dispatchEvent(new CustomEvent('myagent-open-review'))}><FiCheckSquare />打开统一复核</button></div>
            {summary.reviewEntries.slice(0, 20).map((item) => <article key={item.id} className={cardClass}><p className={`text-xs font-medium ${item.severity === 'error' ? 'text-rose-600 dark:text-rose-300' : 'text-amber-600 dark:text-amber-300'}`}>{item.title}</p><p className="mt-1 text-sm">{item.detail}</p></article>)}
            {summary.todos.map((todo) => <label key={todo.id} className={`${cardClass} flex items-center gap-2 text-sm`}><input type="checkbox" checked={todo.done} onChange={() => useMatterStore.getState().toggleTodo(todo.id)} />{todo.text}</label>)}
            {!summary.reviewEntries.length && !summary.todos.length && !summary.runningCount ? <p className={`${cardClass} text-sm text-stone-500 dark:text-slate-400`}>当前没有待处理事项。</p> : null}
          </div> : null}
          {tab === 'results' ? <div className="space-y-3">
            <div className="flex items-center justify-between"><h3 className="text-sm font-medium">当前成果 {summary.legalResult ? `· v${summary.legalResult.revision ?? 1}` : ''}</h3>{summary.latestIntake ? <button type="button" className={buttonClass} disabled={!entitled || busy} onClick={() => void generateDelivery()}><FiRefreshCw />{summary.deliveries.length ? '生成更新工作包' : '生成工作包'}</button> : null}</div>
            {summary.hearingTask ? <article className={`${cardClass} border-cyan-200 dark:border-cyan-900`}><div className="flex flex-wrap items-start justify-between gap-2"><div><p className="text-sm font-medium">开庭准备 · 基于 v{summary.legalResult?.revision ?? 1}</p><p className="mt-1 text-xs text-stone-500 dark:text-slate-400">开庭策略、原告/被告代理工作稿与来源 QA；仍须承办律师复核。</p></div><div className="flex flex-wrap gap-2">{summary.hearingFiles.map((file) => <button key={file.path} type="button" className={buttonClass} onClick={() => openFile(file.path)}>{file.name.includes('阅读版') ? '阅读版' : file.name.includes('原告') ? '原告代理词' : file.name.includes('被告') ? '被告代理词' : file.name.includes('策略') ? '开庭策略' : '来源 QA'}</button>)}</div></div></article> : null}
            {summary.deliveries.slice().reverse().map((delivery) => <article key={delivery.generationId} className={`${cardClass} border-cyan-200 dark:border-cyan-900`}><div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-sm font-medium">交付工作包 · v{delivery.revision}</p><p className="mt-1 text-xs text-stone-500 dark:text-slate-400">{delivery.artifactCount} 个文件 · {new Date(delivery.createdAt).toLocaleString()}{delivery.sourceFingerprint === summary.legalResult?.sourceFingerprint && (!summary.hearingTask || delivery.hearingTaskId === summary.hearingTask.id) ? ' · 当前版本' : ' · 历史版本'}</p></div><div className="flex gap-2"><button type="button" className={buttonClass} onClick={() => openFile(delivery.archive.path)}><FiDownload />下载 ZIP</button>{delivery.assembly ? <button type="button" className={buttonClass} onClick={() => openFile(delivery.assembly!.path)}><FiFileText />材料汇编</button> : null}</div></div></article>)}
            {(summary.legalResult?.artifacts ?? []).map((file) => <article key={file.path} className={`${cardClass} flex items-center justify-between gap-3`}><div className="min-w-0"><p className="truncate text-sm">{file.name}</p><p className="mt-1 text-xs text-stone-500 dark:text-slate-400">{Math.ceil(file.size / 1024)} KB</p></div><button type="button" className={buttonClass} onClick={() => openFile(file.path)}>打开</button></article>)}
            {!summary.legalResult ? <p className={`${cardClass} text-sm text-stone-500 dark:text-slate-400`}>完成第一次材料整理后，成果会集中在这里。</p> : null}
          </div> : null}
        </>}
      </main>
    </div>
  </section>;
};

export default LawyerMatterHome;
