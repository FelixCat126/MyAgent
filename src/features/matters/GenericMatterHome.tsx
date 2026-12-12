import React, { useEffect, useMemo, useState } from 'react';
import { FiArrowRight, FiBriefcase, FiFileText, FiFolder, FiPlus } from 'react-icons/fi';
import type { RuntimeAPI, RuntimeSnapshot } from '../runtime/api';
import { useMatterStore } from './store';
import { useChatStore } from '../../store/chatStore';
import { collectMatterArtifacts, filterMatterTasks } from './selectors';

const emptyRuntime: RuntimeSnapshot = { tasks: [], schedules: [], connections: [] };
const buttonClass = 'inline-flex items-center justify-center gap-1.5 rounded-lg border border-stone-300 px-3 py-2 text-xs hover:bg-stone-100 disabled:opacity-45 dark:border-slate-600 dark:hover:bg-slate-800';
const cardClass = 'rounded-xl border border-stone-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900/40';

/** Base-only matter home: history and files remain available without any professional pack. */
export const GenericMatterHome: React.FC<{ api?: RuntimeAPI; onOpenSession?: (sessionId: string) => void; onAdvanced: () => void }> = ({ api: providedApi, onOpenSession, onAdvanced }) => {
  const matters = useMatterStore((state) => state.matters);
  const todos = useMatterStore((state) => state.todos);
  const activeMatterId = useMatterStore((state) => state.activeMatterId);
  const sessions = useChatStore((state) => state.sessions);
  const [selectedId, setSelectedId] = useState(activeMatterId ?? '');
  const [snapshot, setSnapshot] = useState<RuntimeSnapshot>(emptyRuntime);
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState('');
  const [error, setError] = useState('');
  const api = providedApi ?? window.electron as unknown as RuntimeAPI;
  useEffect(() => {
    let disposed = false;
    void api.runtimeGetState().then((value) => { if (!disposed) setSnapshot(value); }).catch((reason) => { if (!disposed) setError(reason instanceof Error ? reason.message : String(reason)); });
    const unsubscribe = api.onRuntimeChanged((value) => { if (!disposed) setSnapshot(value); });
    return () => { disposed = true; unsubscribe(); };
  }, [api]);
  const active = useMemo(() => matters.filter((matter) => matter.status === 'active'), [matters]);
  const selected = active.find((matter) => matter.id === selectedId) ?? active[0];
  const tasks = useMemo(() => selected ? filterMatterTasks(snapshot.tasks, selected.id) : [], [snapshot.tasks, selected]);
  const artifacts = useMemo(() => collectMatterArtifacts(tasks), [tasks]);
  const pending = todos.filter((todo) => todo.matterId === selected?.id && !todo.done);
  const create = () => {
    if (!title.trim()) return;
    const matter = useMatterStore.getState().createMatter({ title: title.trim(), kind: 'case', description: '' });
    setSelectedId(matter.id); setTitle(''); setCreating(false);
  };
  const open = (path: string) => { void window.electron.openLocalFile({ path }).then((result) => { if (!result.ok) setError(result.error || '无法打开文件'); }); };
  return <section className="space-y-4 text-stone-800 dark:text-slate-200" aria-label="案件与项目首页" data-view="generic-home">
    <header className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-lg font-semibold">案件与项目</h2><p className="mt-1 text-xs text-stone-500 dark:text-slate-400">查看会话、任务和成果。职业能力由已安装的签名职业包按需扩展。</p></div><button type="button" className={buttonClass} onClick={onAdvanced}>高级工作台<FiArrowRight /></button></header>
    {error ? <p role="alert" className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">{error}</p> : null}
    <div className="grid items-start gap-4 lg:grid-cols-[220px_minmax(0,1fr)]">
      <aside className="space-y-2" aria-label="工作台列表">
        <button type="button" className={`${buttonClass} w-full border-cyan-500 text-cyan-700 dark:text-cyan-300`} onClick={() => setCreating((value) => !value)}><FiPlus />新建工作台</button>
        {creating ? <div className={`${cardClass} space-y-2`}><input aria-label="新工作台名称" className="w-full rounded-lg border border-stone-300 bg-white px-2 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-900" value={title} onChange={(event) => setTitle(event.target.value)} /><button type="button" className={`${buttonClass} w-full`} disabled={!title.trim()} onClick={create}>创建</button></div> : null}
        {active.map((matter) => <button key={matter.id} type="button" className={`w-full rounded-xl border p-3 text-left ${selected?.id === matter.id ? 'border-cyan-500 bg-cyan-50/50 dark:bg-cyan-950/20' : 'border-stone-200 dark:border-slate-700'}`} onClick={() => setSelectedId(matter.id)}><FiBriefcase className="mb-2 text-stone-400" /><span className="block truncate text-sm font-medium">{matter.title}</span></button>)}
      </aside>
      <main className="min-w-0 space-y-4">
        {!selected ? <div className="rounded-xl border border-dashed border-stone-300 p-10 text-center dark:border-slate-700"><FiBriefcase className="mx-auto text-2xl text-stone-400" /><h3 className="mt-3 text-sm font-medium">选择或创建一个工作台</h3></div> : <>
          <h3 className="text-base font-semibold">{selected.title}</h3>
          <div className="grid gap-3 sm:grid-cols-3"><div className={cardClass}><span className="text-xs text-stone-500 dark:text-slate-400">待办</span><strong className="mt-1 block text-xl">{pending.length}</strong></div><div className={cardClass}><span className="text-xs text-stone-500 dark:text-slate-400">进行中</span><strong className="mt-1 block text-xl">{tasks.filter((task) => ['queued', 'running', 'awaiting_action', 'interrupted'].includes(task.status)).length}</strong></div><div className={cardClass}><span className="text-xs text-stone-500 dark:text-slate-400">成果</span><strong className="mt-1 block text-xl">{artifacts.length}</strong></div></div>
          <section className={cardClass}><h4 className="flex items-center gap-2 text-sm font-medium"><FiFileText />成果文件</h4>{artifacts.length ? <div className="mt-2 space-y-2">{artifacts.map((file) => <button key={file.path} type="button" className={`${buttonClass} w-full justify-start`} onClick={() => open(file.path)}><FiFolder />{file.name}</button>)}</div> : <p className="mt-2 text-xs text-stone-500 dark:text-slate-400">暂无成果文件；历史任务和会话仍会保留。</p>}</section>
          <button type="button" className="text-xs text-cyan-700 dark:text-cyan-300" onClick={() => { useMatterStore.getState().selectMatter(selected.id); const id = sessions.find((session) => session.workspaceId === selected.id)?.id ?? useChatStore.getState().createSession(null, selected.id); onOpenSession?.(id); }}>进入关联对话<FiArrowRight className="ml-1 inline" /></button>
        </>}
      </main>
    </div>
  </section>;
};

export default GenericMatterHome;
