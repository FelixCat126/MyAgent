import React, { useEffect, useMemo, useState } from 'react';
import { useChatStore } from '../../store/chatStore';
import { localFileProtocolUrl } from '../../utils/localFileUrl';
import { injectPromptToChat } from '../../utils/workspaceNavigation';
import { VirtualList } from '../../components/VirtualList';
import { DARK_QUIET_BUTTON } from '../../utils/darkButtonStyles';
import type { RuntimeAPI, RuntimeSnapshot, RuntimeTask } from '../runtime/api';
import { useRedlineReportStore } from '../redline/reportStore';
import { buildMatterPromptContext, collectCrossDocumentAlerts } from './matterContextBuilder';
import {
  buildMatterTimeline,
  collectMatterArtifacts,
  collectResearchReports,
  filterMatterSessions,
  filterMatterTasks,
  isUnfinishedTask,
  isWebResearchReport,
} from './selectors';
import { useMatterStore } from './store';
import { GenericMatterHome } from './GenericMatterHome';
import type { MatterKind } from './types';

type WorkbenchTab = 'overview' | 'materials' | 'tasks' | 'sessions' | 'sources' | 'files' | 'timeline';

export interface MatterWorkbenchProps {
  /** Injectable for tests/embedders; defaults to the existing Electron runtime API. */
  api?: RuntimeAPI;
  /** Optional host hook used to close the workbench or reveal the chat after navigation. */
  onOpenSession?: (sessionId: string) => void;
  /** Existing embedders keep the advanced workbench; the main app opts into the daily home. */
  initialView?: 'home' | 'advanced';
}

const inputClass = 'w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-cyan-500 focus:outline-none dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100';
const buttonClass = `inline-flex items-center justify-center rounded-lg border border-stone-300 px-3 py-1.5 text-xs hover:bg-stone-100 disabled:opacity-40 ${DARK_QUIET_BUTTON}`;
const cardClass = 'rounded-xl border border-stone-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900/50';
const emptyRuntime: RuntimeSnapshot = { tasks: [], schedules: [], connections: [] };
const taskStatus: Record<RuntimeTask['status'], string> = {
  queued: '等待开始',
  running: '运行中',
  awaiting_action: '等待操作',
  completed: '已完成',
  failed: '失败',
  cancelled: '已停止',
  interrupted: '可继续',
};
const timelineKind = {
  matter: '工作台',
  session: '会话',
  task: '任务',
  note: '笔记',
  todo: '待办',
  source: '研究来源',
  file: '文件',
} as const;

function dateText(value: number): string {
  return new Date(value).toLocaleString('zh-CN');
}

function taskMaterial(task: RuntimeTask): string {
  if (task.result === undefined || isWebResearchReport(task.result)) return '';
  if (typeof task.result === 'string') return task.result;
  try {
    return JSON.stringify(task.result, null, 2);
  } catch {
    return String(task.result);
  }
}

export const MatterWorkbench: React.FC<MatterWorkbenchProps> = ({ api: providedApi, onOpenSession, initialView = 'advanced' }) => {
  const [view, setView] = useState<'home' | 'advanced'>(() => {
    if (initialView === 'home' && typeof sessionStorage !== 'undefined') {
      const retained = sessionStorage.getItem('myagent-matter-workbench-view');
      if (retained === 'home' || retained === 'advanced') return retained;
    }
    return initialView;
  });
  useEffect(() => {
    if (initialView === 'home' && typeof sessionStorage !== 'undefined') sessionStorage.setItem('myagent-matter-workbench-view', view);
  }, [initialView, view]);
  const matters = useMatterStore((state) => state.matters);
  const notes = useMatterStore((state) => state.notes);
  const todos = useMatterStore((state) => state.todos);
  const activeMatterId = useMatterStore((state) => state.activeMatterId);
  const sessions = useChatStore((state) => state.sessions);
  const activeMatter = matters.find((matter) => matter.id === activeMatterId && matter.status === 'active');
  const activeId = activeMatter?.id;

  const [tab, setTab] = useState<WorkbenchTab>('overview');
  const [showCreate, setShowCreate] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [createForm, setCreateForm] = useState<{ title: string; kind: MatterKind; description: string }>({ title: '', kind: 'case', description: '' });
  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState(createForm);
  const [noteDraft, setNoteDraft] = useState('');
  const [todoDraft, setTodoDraft] = useState('');
  const [pendingOnly, setPendingOnly] = useState(false);
  const [snapshot, setSnapshot] = useState<RuntimeSnapshot>(emptyRuntime);
  const [error, setError] = useState('');
  const [contextNotice, setContextNotice] = useState('');
  const redlineRecords = useRedlineReportStore((state) => state.reports);
  const api = providedApi ?? window.electron as unknown as RuntimeAPI;

  useEffect(() => {
    let disposed = false;
    void api.runtimeGetState()
      .then((next) => { if (!disposed) setSnapshot(next); })
      .catch((reason) => { if (!disposed) setError(reason instanceof Error ? reason.message : String(reason)); });
    const unsubscribe = api.onRuntimeChanged((next) => { if (!disposed) setSnapshot(next); });
    return () => { disposed = true; unsubscribe(); };
  }, [api]);

  useEffect(() => {
    setEditing(false);
    setNoteDraft('');
    setTodoDraft('');
    setPendingOnly(false);
  }, [activeId]);

  const matterSessions = useMemo(
    () => activeId ? filterMatterSessions(sessions, activeId) : [],
    [sessions, activeId],
  );
  const matterTasks = useMemo(
    () => activeId ? filterMatterTasks(snapshot.tasks, activeId) : [],
    [snapshot.tasks, activeId],
  );
  const matterNotes = useMemo(
    () => notes.filter((note) => note.matterId === activeId),
    [notes, activeId],
  );
  const matterTodos = useMemo(
    () => todos.filter((todo) => todo.matterId === activeId),
    [todos, activeId],
  );
  const reports = useMemo(() => collectResearchReports(matterTasks), [matterTasks]);
  const artifacts = useMemo(() => collectMatterArtifacts(matterTasks), [matterTasks]);
  const sourceItems = useMemo(() => reports.flatMap(({ task, report }) => report.sources.map((source) => ({ taskId: task.id, source }))), [reports]);
  const timeline = useMemo(() => activeMatter ? buildMatterTimeline({
    matter: activeMatter,
    sessions: matterSessions,
    tasks: matterTasks,
    notes: matterNotes,
    todos: matterTodos,
  }) : [], [activeMatter, matterSessions, matterTasks, matterNotes, matterTodos]);
  const unfinishedCount = matterTasks.filter(isUnfinishedTask).length;
  const matterRedlineReports = useMemo(
    () => (activeId ? redlineRecords.filter((item) => item.matterId === activeId).map((item) => item.report) : []),
    [redlineRecords, activeId],
  );
  const crossAlerts = useMemo(
    () => (activeId ? collectCrossDocumentAlerts({ matterId: activeId, tasks: matterTasks, redlineReports: matterRedlineReports }) : []),
    [activeId, matterTasks, matterRedlineReports],
  );
  const matterContext = useMemo(
    () => (activeMatter ? buildMatterPromptContext({ matter: activeMatter, tasks: matterTasks, redlineReports: matterRedlineReports }) : null),
    [activeMatter, matterTasks, matterRedlineReports],
  );
  const visibleTasks = (pendingOnly ? matterTasks.filter(isUnfinishedTask) : matterTasks)
    .slice()
    .sort((a, b) => b.updatedAt - a.updatedAt);
  const archived = matters.filter((matter) => matter.status === 'archived');

  const selectMatter = (id: string) => {
    if (useMatterStore.getState().selectMatter(id)) setTab('overview');
  };

  const createMatter = () => {
    setError('');
    try {
      const created = useMatterStore.getState().createMatter(createForm);
      useMatterStore.getState().selectMatter(created.id);
      setCreateForm({ title: '', kind: 'case', description: '' });
      setShowCreate(false);
      setTab('overview');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  };

  const beginEdit = () => {
    if (!activeMatter) return;
    setEditForm({ title: activeMatter.title, kind: activeMatter.kind, description: activeMatter.description });
    setEditing(true);
  };

  const saveEdit = () => {
    if (!activeMatter) return;
    setError('');
    try {
      useMatterStore.getState().updateMatter(activeMatter.id, editForm);
      setEditing(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  };

  const archive = (id: string) => {
    useMatterStore.getState().archiveMatter(id);
    if (id === activeId) setShowArchived(true);
    setEditing(false);
  };

  const restore = (id: string) => {
    useMatterStore.getState().restoreMatter(id);
    selectMatter(id);
  };

  const openSession = (sessionId: string) => {
    setError('');
    try {
      useChatStore.getState().switchSession(sessionId);
      onOpenSession?.(sessionId);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  };

  const createSession = () => {
    if (!activeMatter) return;
    setError('');
    try {
      const sessionId = useChatStore.getState().createSession(null, activeMatter.id);
      onOpenSession?.(sessionId);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  };

  const injectMatterContext = () => {
    if (!activeMatter || !matterContext) return;
    setError('');
    injectPromptToChat(matterContext.markdown);
    setContextNotice(`已注入「${activeMatter.title}」项目上下文（${matterContext.artifactCount} 份产物 / ${matterContext.alertCount} 项预警）`);
    const targetSessionId = matterSessions[0]?.id ?? useChatStore.getState().currentSessionId;
    if (targetSessionId) onOpenSession?.(targetSessionId);
  };

  const openFile = (path: string) => {
    setError('');
    void window.electron.openLocalFile({ path })
      .then((result) => { if (!result.ok) setError(result.error || '无法打开本地文件'); })
      .catch((reason) => setError(reason instanceof Error ? reason.message : String(reason)));
  };

  const addNote = () => {
    if (!activeMatter) return;
    if (useMatterStore.getState().addNote(activeMatter.id, noteDraft)) setNoteDraft('');
  };

  const addTodo = () => {
    if (!activeMatter) return;
    if (useMatterStore.getState().addTodo(activeMatter.id, todoDraft)) setTodoDraft('');
  };

  const tabs: Array<{ id: WorkbenchTab; label: string }> = [
    { id: 'overview', label: '概览' },
    { id: 'materials', label: '资料' },
    { id: 'tasks', label: `任务 (${matterTasks.length})` },
    { id: 'sessions', label: `会话 (${matterSessions.length})` },
    { id: 'sources', label: `研究来源 (${reports.reduce((sum, item) => sum + item.report.sources.length, 0)})` },
    { id: 'files', label: `文件产物 (${artifacts.length})` },
    { id: 'timeline', label: '时间线' },
  ];

  if (view === 'home') return <GenericMatterHome api={api} onOpenSession={onOpenSession} onAdvanced={() => setView('advanced')} />;

  return (
    <section className="space-y-4 text-stone-800 dark:text-slate-200" aria-label="案件与项目工作台" data-testid="matter-workbench">
      <header className="flex items-start justify-between gap-3"><div><h2 className="text-lg font-semibold">案件 / 项目高级工作台</h2><p className="mt-1 text-xs text-stone-500 dark:text-slate-400">以工作台汇集会话、任务、研究证据和文件。归档可恢复，不会删除关联数据。</p></div><button type="button" className={buttonClass} onClick={() => setView('home')}>返回日常首页</button></header>
      {error ? <p role="alert" className="rounded-lg bg-rose-50 p-3 text-xs text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">{error}</p> : null}
      <div className="grid items-start gap-4 lg:grid-cols-[240px_minmax(0,1fr)]">
        <aside className="space-y-3 rounded-xl border border-stone-200 p-3 dark:border-slate-700" aria-label="案件与项目列表">
          <button type="button" className={`${buttonClass} w-full border-cyan-500 text-cyan-700 dark:border-cyan-800 dark:bg-cyan-950/40 dark:text-cyan-100`} onClick={() => setShowCreate((value) => !value)}>{showCreate ? '收起新建' : '新建工作台'}</button>
          {showCreate ? <div className="space-y-2 rounded-lg bg-stone-50 p-2 dark:bg-slate-900/60">
            <input aria-label="事项名称" className={inputClass} value={createForm.title} onChange={(event) => setCreateForm({ ...createForm, title: event.target.value })} placeholder="案件或项目名称" />
            <select aria-label="工作台类型" className={inputClass} value={createForm.kind} onChange={(event) => setCreateForm({ ...createForm, kind: event.target.value as MatterKind })}><option value="case">案件</option><option value="project">项目</option></select>
            <textarea aria-label="事项描述" className={`${inputClass} min-h-16`} value={createForm.description} onChange={(event) => setCreateForm({ ...createForm, description: event.target.value })} placeholder="背景与目标（可选）" />
            <button type="button" className={`${buttonClass} w-full`} disabled={!createForm.title.trim()} onClick={createMatter}>创建工作台</button>
          </div> : null}
          <div className="space-y-2">
            {matters.filter((matter) => matter.status === 'active').map((matter) => <article key={matter.id} className={`rounded-lg border p-2 ${matter.id === activeId ? 'border-cyan-500 bg-cyan-50/60 dark:bg-cyan-950/20' : 'border-stone-200 dark:border-slate-700'}`}>
              <button type="button" className="w-full text-left" onClick={() => selectMatter(matter.id)} aria-label={`选择工作台 ${matter.title}`}>
                <span className="block truncate text-sm font-medium">{matter.title}</span>
                <span className="text-[10px] text-stone-500 dark:text-slate-400">{matter.kind === 'case' ? '案件' : '项目'}{matter.id === activeId ? ' · 当前' : ''}</span>
              </button>
              <button type="button" className="mt-2 text-[10px] text-stone-500 hover:text-amber-700 dark:text-slate-400" aria-label={`归档工作台 ${matter.title}`} onClick={() => archive(matter.id)}>归档</button>
            </article>)}
            {!matters.some((matter) => matter.status === 'active') ? <p className="text-xs text-stone-500 dark:text-slate-400">暂无进行中的工作台。</p> : null}
          </div>
          {archived.length ? <div className="border-t border-stone-200 pt-2 dark:border-slate-700">
            <button type="button" className="text-xs text-stone-500 dark:text-slate-400" onClick={() => setShowArchived((value) => !value)}>{showArchived ? '隐藏' : '显示'}归档 ({archived.length})</button>
            {showArchived ? <div className="mt-2 space-y-2">{archived.map((matter) => <div key={matter.id} className="rounded-lg bg-stone-50 p-2 text-xs dark:bg-slate-900/60"><p className="truncate">{matter.title}</p><button type="button" className="mt-1 text-cyan-700 dark:border-cyan-800 dark:bg-cyan-950/40 dark:text-cyan-100" aria-label={`恢复工作台 ${matter.title}`} onClick={() => restore(matter.id)}>恢复</button></div>)}</div> : null}
          </div> : null}
        </aside>

        <main className="min-w-0 space-y-4">
          {!activeMatter ? <div className="rounded-xl border border-dashed border-stone-300 p-10 text-center dark:border-slate-700"><h3 className="font-medium">选择或创建一个工作台</h3><p className="mt-2 text-xs text-stone-500 dark:text-slate-400">归档事项可在左侧恢复，所有笔记和待办都会保留。</p></div> : <>
            <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-stone-200 p-4 dark:border-slate-700">
              <div className="min-w-0"><h3 className="truncate text-base font-semibold">{activeMatter.title}</h3><p className="mt-1 text-xs text-stone-500 dark:text-slate-400">{activeMatter.kind === 'case' ? '案件' : '项目'} · 更新于 {dateText(activeMatter.updatedAt)}</p></div>
              <div className="flex flex-wrap gap-2"><button type="button" className={`${buttonClass} border-emerald-500 text-emerald-700 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-200`} data-testid="matter-inject-context" onClick={injectMatterContext}>注入项目上下文到对话</button><button type="button" className={buttonClass} onClick={() => { setTab('tasks'); setPendingOnly(true); }}>查看未完成任务 ({unfinishedCount})</button><button type="button" className={`${buttonClass} border-cyan-500 text-cyan-700 dark:border-cyan-800 dark:bg-cyan-950/40 dark:text-cyan-100`} onClick={createSession}>新建关联会话</button><button type="button" className={buttonClass} onClick={beginEdit}>编辑</button><button type="button" className={buttonClass} onClick={() => archive(activeMatter.id)}>归档</button></div>
            </div>
            {contextNotice ? <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200">{contextNotice}</p> : null}
            {editing ? <div className={`${cardClass} space-y-2`} aria-label="编辑工作台"><div className="grid gap-2 sm:grid-cols-[1fr_120px]"><input aria-label="编辑事项名称" className={inputClass} value={editForm.title} onChange={(event) => setEditForm({ ...editForm, title: event.target.value })} /><select aria-label="编辑工作台类型" className={inputClass} value={editForm.kind} onChange={(event) => setEditForm({ ...editForm, kind: event.target.value as MatterKind })}><option value="case">案件</option><option value="project">项目</option></select></div><textarea aria-label="编辑事项描述" className={`${inputClass} min-h-20`} value={editForm.description} onChange={(event) => setEditForm({ ...editForm, description: event.target.value })} /><div className="flex gap-2"><button type="button" className={buttonClass} disabled={!editForm.title.trim()} onClick={saveEdit}>保存修改</button><button type="button" className={buttonClass} onClick={() => setEditing(false)}>取消</button></div></div> : null}
            <nav className="flex flex-wrap gap-1.5" aria-label="工作台内容">{tabs.map((item) => <button key={item.id} type="button" aria-pressed={tab === item.id} className={`rounded-lg px-3 py-1.5 text-xs ${tab === item.id ? 'bg-cyan-100 text-cyan-800 dark:bg-cyan-950/50 dark:text-cyan-100' : 'text-stone-500 hover:bg-stone-100 dark:text-slate-400 dark:hover:bg-slate-800'}`} onClick={() => setTab(item.id)}>{item.label}</button>)}</nav>

            {tab === 'overview' ? <div className="space-y-4">
              <section className={`${cardClass} space-y-2`} aria-label="跨文档冲突与待复核预警" data-testid="matter-cross-alerts">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-sm font-medium">跨文档冲突与待复核预警 ({crossAlerts.length})</h4>
                  {matterContext ? <span className="text-[11px] text-stone-500 dark:text-slate-400">已聚合 {matterContext.artifactCount} 份产物 · {matterRedlineReports.length} 份红线比对</span> : null}
                </div>
                {crossAlerts.length ? <ul className="space-y-1.5">
                  {crossAlerts.slice(0, 6).map((alert) => (
                    <li key={alert.id} className="flex items-start gap-2 rounded-lg bg-stone-50 px-2.5 py-2 text-xs dark:bg-slate-900">
                      <span className={`mt-0.5 shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${alert.severity === 'high' ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-200' : 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-200'}`}>{alert.severity === 'high' ? '高风险' : '待复核'}</span>
                      <div className="min-w-0 flex-1">
                        <p className="font-medium text-stone-800 dark:text-slate-200">{alert.title}</p>
                        <p className="mt-0.5 truncate text-[11px] text-stone-500 dark:text-slate-400">{alert.detail}</p>
                      </div>
                    </li>
                  ))}
                </ul> : <p className="text-xs text-emerald-700 dark:text-emerald-300">当前案件暂无跨文档条款冲突或待人工复核的职业包任务。</p>}
              </section>
              <div className="grid items-start gap-4 xl:grid-cols-2">
              <section className={`${cardClass} space-y-3`} aria-label="事项笔记"><h4 className="text-sm font-medium">事项笔记</h4><textarea aria-label="新事项笔记" className={`${inputClass} min-h-20`} value={noteDraft} onChange={(event) => setNoteDraft(event.target.value)} placeholder="记录事实、决定或下一步" /><button type="button" className={buttonClass} disabled={!noteDraft.trim()} onClick={addNote}>保存笔记</button><div className="space-y-2">{matterNotes.slice().reverse().map((note, index) => <article key={note.id} className="rounded-lg bg-stone-50 p-2.5 dark:bg-slate-900"><p className="whitespace-pre-wrap text-sm">{note.content}</p><div className="mt-2 flex items-center justify-between gap-2 text-[10px] text-stone-500 dark:text-slate-400"><span>{dateText(note.updatedAt)}</span><button type="button" aria-label={`删除笔记 ${matterNotes.length - index}`} onClick={() => useMatterStore.getState().deleteNote(note.id)}>删除</button></div></article>)}{!matterNotes.length ? <p className="text-xs text-stone-500 dark:text-slate-400">暂无笔记。</p> : null}</div></section>
              <section className={`${cardClass} space-y-3`} aria-label="事项待办"><h4 className="text-sm font-medium">待办</h4><div className="flex gap-2"><input aria-label="新待办" className={inputClass} value={todoDraft} onChange={(event) => setTodoDraft(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') addTodo(); }} placeholder="要跟进的事项" /><button type="button" className={`${buttonClass} shrink-0`} disabled={!todoDraft.trim()} onClick={addTodo}>添加待办</button></div><div className="space-y-2">{matterTodos.map((todo) => <div key={todo.id} className="flex items-start gap-2 rounded-lg bg-stone-50 p-2.5 dark:bg-slate-900"><input type="checkbox" className="mt-1" aria-label={`完成待办 ${todo.text}`} checked={todo.done} onChange={() => useMatterStore.getState().toggleTodo(todo.id)} /><span className={`min-w-0 flex-1 break-words text-sm ${todo.done ? 'line-through text-stone-400' : ''}`}>{todo.text}</span><button type="button" className="text-[10px] text-stone-400" aria-label={`删除待办 ${todo.text}`} onClick={() => useMatterStore.getState().deleteTodo(todo.id)}>删除</button></div>)}{!matterTodos.length ? <p className="text-xs text-stone-500 dark:text-slate-400">暂无待办。</p> : null}</div></section>
            </div>
            </div> : null}

            {tab === 'materials' ? <div className="space-y-3"><section className={cardClass}><h4 className="text-sm font-medium">工作台说明</h4><p className="mt-2 whitespace-pre-wrap text-sm">{activeMatter.description || '尚未填写事项描述。'}</p></section>{reports.map(({ task, report }) => <article key={task.id} className={cardClass}><h4 className="text-sm font-medium">{report.goal || task.title}</h4><p className="mt-2 whitespace-pre-wrap text-sm">{report.summary || '暂无研究摘要。'}</p><div className="mt-2 space-y-1">{report.findings.map((finding, index) => <p key={index} className="rounded bg-stone-50 p-2 text-xs dark:bg-slate-900">{finding.text}</p>)}</div></article>)}{matterTasks.map((task) => { const material = taskMaterial(task); return material ? <details key={task.id} className={cardClass}><summary className="cursor-pointer text-sm font-medium">任务资料：{task.title}</summary><pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap text-xs text-stone-600 dark:text-slate-300">{material}</pre></details> : null; })}{!activeMatter.description && !reports.length && !matterTasks.some((task) => taskMaterial(task)) ? <p className="text-sm text-stone-500 dark:text-slate-400">暂无资料。</p> : null}</div> : null}

            {tab === 'tasks' ? <div className="space-y-3"><button type="button" aria-pressed={pendingOnly} className={buttonClass} onClick={() => setPendingOnly((value) => !value)}>{pendingOnly ? '显示全部任务' : '仅显示未完成任务'}</button><VirtualList items={visibleTasks} getKey={(task) => task.id} estimateHeight={76} renderItem={(task) => <details className={cardClass}><summary className="cursor-pointer"><span className="text-sm font-medium">{task.title}</span><span className="ml-2 text-xs text-stone-500 dark:text-slate-400">{taskStatus[task.status]} · {dateText(task.updatedAt)}</span></summary><div className="mt-3 space-y-2">{task.prompt ? <p className="whitespace-pre-wrap text-xs">{task.prompt}</p> : null}{task.error ? <p className="text-xs text-rose-600">{task.error}</p> : null}{task.steps.map((step) => <p key={step.key} className="text-xs text-stone-500 dark:text-slate-400">{step.status} · {step.title}</p>)}</div></details>} />{!visibleTasks.length ? <p className="text-sm text-stone-500 dark:text-slate-400">{pendingOnly ? '没有未完成任务。' : '暂无关联任务；任务需要带 workspaceId 或 checkpoint.workspaceId。'}</p> : null}</div> : null}

            {tab === 'sessions' ? <div className="space-y-2"><VirtualList items={matterSessions} getKey={(session) => session.id} estimateHeight={76} renderItem={(session) => <article className={`${cardClass} flex flex-wrap items-center justify-between gap-2`}><div><h4 className="text-sm font-medium">{session.title || '未命名会话'}</h4><p className="mt-1 text-xs text-stone-500 dark:text-slate-400">{session.messages.length} 条消息 · {dateText(session.updatedAt)}</p></div><button type="button" className={buttonClass} aria-label={`打开会话 ${session.title}`} onClick={() => openSession(session.id)}>打开会话</button></article>} />{!matterSessions.length ? <p className="text-sm text-stone-500 dark:text-slate-400">暂无关联会话；新建会话时主线程会写入 session.workspaceId。</p> : null}</div> : null}

            {tab === 'sources' ? <div className="space-y-3"><VirtualList items={sourceItems} getKey={(item) => `${item.taskId}-${item.source.ref}`} estimateHeight={190} renderItem={({ source }) => <article className={cardClass}><div className="grid gap-3 sm:grid-cols-[160px_minmax(0,1fr)]"><img className="aspect-video w-full rounded-lg border border-stone-200 object-cover object-top dark:border-slate-700" src={localFileProtocolUrl(source.screenshotPath)} alt={`${source.ref} ${source.title}`} /><div className="min-w-0"><h4 className="text-xs font-semibold">[{source.ref}] {source.title}</h4><a className="mt-1 block truncate text-xs text-sky-600 dark:text-sky-300" href={source.url} target="_blank" rel="noreferrer">{source.url}</a><p className="mt-2 whitespace-pre-wrap text-xs text-stone-500 dark:text-slate-400">{source.excerpt}</p><div className="mt-2 flex flex-wrap gap-1.5"><button type="button" className={buttonClass} onClick={() => openFile(source.domPath)}>DOM</button><button type="button" className={buttonClass} onClick={() => openFile(source.screenshotPath)}>截图</button><button type="button" className={buttonClass} onClick={() => openFile(source.textPath)}>正文</button></div></div></div></article>} />{!reports.some((item) => item.report.sources.length) ? <p className="text-sm text-stone-500 dark:text-slate-400">暂无研究来源。</p> : null}</div> : null}

            {tab === 'files' ? <div className="space-y-2"><VirtualList items={artifacts} getKey={(artifact) => `${artifact.taskId}-${artifact.path}`} estimateHeight={82} renderItem={(artifact) => <div className={`${cardClass} flex flex-wrap items-center justify-between gap-2`}><div className="min-w-0"><p className="truncate text-sm font-medium">{artifact.name}</p><p className="mt-1 break-all text-xs text-stone-500 dark:text-slate-400">{artifact.taskTitle} · {artifact.path}</p></div><button type="button" className={buttonClass} aria-label={`打开文件 ${artifact.name}`} onClick={() => openFile(artifact.path)}>打开文件</button></div>} />{!artifacts.length ? <p className="text-sm text-stone-500 dark:text-slate-400">暂无文件产物；任务结果的 files / artifacts 会显示在这里。</p> : null}</div> : null}

            {tab === 'timeline' ? <ol className="space-y-2">{timeline.map((entry) => <li key={entry.id} className={`${cardClass} flex flex-wrap items-start gap-3`}><span className="shrink-0 rounded bg-stone-100 px-2 py-1 text-[10px] text-stone-500 dark:bg-slate-800 dark:text-slate-400">{timelineKind[entry.kind]}</span><div className="min-w-0 flex-1"><p className="text-sm font-medium">{entry.title}</p>{entry.detail ? <p className="mt-1 break-all text-xs text-stone-500 dark:text-slate-400">{entry.detail}</p> : null}<p className="mt-1 text-[10px] text-stone-400">{dateText(entry.at)}</p></div>{entry.sessionId ? <button type="button" className={buttonClass} onClick={() => openSession(entry.sessionId!)}>打开会话</button> : null}{entry.path ? <button type="button" className={buttonClass} onClick={() => openFile(entry.path!)}>打开文件</button> : null}</li>)}</ol> : null}
          </>}
        </main>
      </div>
    </section>
  );
};

export default MatterWorkbench;
