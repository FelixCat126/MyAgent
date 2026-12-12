import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RuntimeSnapshot } from '../runtime/api';
import {
  financeReconciliationRun,
  type FinanceSourceKind,
} from './api';
import {
  FINANCE_UI,
  SOURCE_LABELS,
  TASK_STATUS_LABELS,
  buildSource,
  createRequestId,
  emptySource,
  errorText,
  financeResult,
  formatTime,
  isFinanceDeliveryResult,
  isFinanceTask,
  isReconciliationTask,
  type SourceDraft,
} from './financeWorkspaceHelpers';
import { FinanceResultView, SourceCard } from './FinanceResultViews';

const { inputClass, primaryButtonClass, panelClass } = FINANCE_UI;

export interface FinanceWorkspaceProps {
  workspaceId?: string;
  active: boolean;
}

export const FinanceWorkspace: React.FC<FinanceWorkspaceProps> = ({ workspaceId, active }) => {
  const [runtime, setRuntime] = useState<RuntimeSnapshot | null>(null);
  const [runtimeError, setRuntimeError] = useState('');
  const [sources, setSources] = useState<Record<FinanceSourceKind, SourceDraft>>(() => ({
    invoice: emptySource('invoice'),
    bank: emptySource('bank'),
    ledger: emptySource('ledger'),
  }));
  const [title, setTitle] = useState('财务对账');
  const [selectedTaskId, setSelectedTaskId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const mounted = useRef(false);

  const refreshRuntime = useCallback(async (): Promise<void> => {
    try {
      const snapshot = await window.electron.runtimeGetState();
      if (mounted.current) {
        setRuntime(snapshot);
        setRuntimeError('');
      }
    } catch (reason) {
      if (mounted.current) setRuntimeError(`无法读取持久任务：${errorText(reason)}`);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void refreshRuntime();
    const unsubscribe = window.electron.onRuntimeChanged((snapshot) => {
      if (mounted.current) {
        setRuntime(snapshot);
        setRuntimeError('');
      }
    });
    return () => {
      mounted.current = false;
      unsubscribe();
    };
  }, [refreshRuntime]);

  const financeTasks = useMemo(() => (runtime?.tasks ?? [])
    .filter((task) => isFinanceTask(task) && (!workspaceId || !task.workspaceId || task.workspaceId === workspaceId))
    .sort((left, right) => right.updatedAt - left.updatedAt), [runtime, workspaceId]);
  const reconciliationTasks = useMemo(() => financeTasks.filter(isReconciliationTask), [financeTasks]);
  const selectedTask = selectedTaskId ? reconciliationTasks.find((task) => task.id === selectedTaskId) : reconciliationTasks[0];
  const selectedResult = selectedTask ? financeResult(selectedTask) : null;
  const completedTasks = reconciliationTasks.filter((task) => financeResult(task));
  const pendingTasks = financeTasks.filter((task) => task.status !== 'completed').slice(0, 8);
  const selectedDeliveries = useMemo(() => {
    if (!selectedTask || !selectedResult) return [];
    const records = [...(selectedResult.deliveries ?? [])];
    for (const task of financeTasks) {
      if (task.kind !== 'finance-delivery' || task.status !== 'completed' || !isFinanceDeliveryResult(task.result)) continue;
      if (task.result.record.sourceTaskId === selectedTask.id) records.push(task.result.record);
    }
    return [...new Map(records.map((record) => [record.generationId, record])).values()]
      .sort((left, right) => right.createdAt - left.createdAt);
  }, [financeTasks, selectedResult, selectedTask]);

  const updateSource = (kind: FinanceSourceKind, patch: Partial<SourceDraft>): void => {
    setSources((current) => ({ ...current, [kind]: { ...current[kind], ...patch } }));
  };

  const chooseSource = async (kind: FinanceSourceKind): Promise<void> => {
    if (!active || busy) return;
    setError('');
    setNotice('');
    try {
      const paths = await window.electron.redlineChoose();
      if (!paths.length) return;
      const path = paths[0];
      if (!/\.(xlsx|csv)$/i.test(path)) throw new Error(`${SOURCE_LABELS[kind]}仅支持 XLSX/CSV；不提供扫描、OCR 或 PDF 识别`);
      updateSource(kind, { path });
      if (paths.length > 1) setNotice(`${SOURCE_LABELS[kind]}每次使用一份文件，已取所选第一项。`);
    } catch (reason) {
      setError(errorText(reason));
    }
  };

  const run = async (): Promise<void> => {
    if (!active || busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const input = {
        requestId: createRequestId(),
        title: title.trim() || '财务对账',
        ...(workspaceId ? { workspaceId } : {}),
        sources: (['invoice', 'bank', 'ledger'] as const).map((kind) => buildSource(sources[kind])),
      };
      const response = await financeReconciliationRun(input);
      if (!response.ok) throw new Error(response.error);
      setSelectedTaskId(response.taskId);
      setNotice(`对账任务已提交：${response.taskId}。任务结果会从持久运行时自动更新。`);
      await refreshRuntime();
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4 text-stone-800 dark:text-slate-200" data-testid="finance-workspace">
      <header>
        <h3 className="text-sm font-semibold">finance-cn · 本地财务对账</h3>
        <p className="mt-1 text-xs text-stone-500 dark:text-slate-400">严格读取三份 XLSX/CSV，保留单元格来源、异常与版本。仅处理结构化表格，不伪装扫描或 OCR 能力。</p>
      </header>
      {!active ? (
        <section className="rounded-xl border border-dashed border-amber-300 bg-amber-50/60 p-3 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/20 dark:text-amber-300" data-testid="finance-inactive-banner">
          finance-cn 未启用、欠费或当前未选择。已禁止新建对账、交付、复核和修订；持久历史版本与已交付文件仍可查看、打开。
        </section>
      ) : null}
      {runtimeError ? <p role="alert" className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">{runtimeError}</p> : null}
      {error ? <p role="alert" className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">{error}</p> : null}
      {notice ? <p role="status" className="rounded-lg bg-emerald-50 p-2 text-xs text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300">{notice}</p> : null}

      <section className={panelClass} aria-labelledby="finance-new-task">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h4 id="finance-new-task" className="text-xs font-semibold">新建对账</h4>
            <p className="mt-1 text-[11px] text-stone-500 dark:text-slate-400">只填写 Excel 列字母（A、B、C…），不是中文表头；固定方向和方向列二选一，不自动推断。</p>
          </div>
          <label className="w-full max-w-xs text-[11px] text-stone-600 dark:text-slate-400">任务名称
            <input aria-label="任务名称" className={`${inputClass} mt-1`} value={title} disabled={!active || busy} onChange={(event) => setTitle(event.target.value)} />
          </label>
        </div>
        <fieldset disabled={!active || busy} className="grid gap-3 xl:grid-cols-3 disabled:opacity-70">
          {(['invoice', 'bank', 'ledger'] as const).map((kind) => (
            <SourceCard key={kind} source={sources[kind]} disabled={!active || busy} onChange={(patch) => updateSource(kind, patch)} onChoose={() => void chooseSource(kind)} />
          ))}
        </fieldset>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button type="button" className={primaryButtonClass} disabled={!active || busy} onClick={() => void run()}>{busy ? '正在提交…' : '开始对账'}</button>
          <p className="text-[11px] text-stone-500 dark:text-slate-400">提交即生成独立 requestId；任务持久化运行，不自动核销，原始文件保持不变。</p>
        </div>
      </section>

      {pendingTasks.length ? (
        <section className={panelClass} aria-labelledby="finance-task-progress">
          <h4 id="finance-task-progress" className="mb-2 text-xs font-semibold">任务进展</h4>
          <div className="space-y-2">
            {pendingTasks.map((task) => (
              <article className="rounded-lg bg-stone-50 p-2 text-[11px] dark:bg-slate-900" key={task.id}>
                <div className="flex flex-wrap justify-between gap-2"><span>{task.title}</span><strong>{TASK_STATUS_LABELS[task.status]}</strong></div>
                <p className="mt-1 break-all font-mono text-stone-500">{task.id}</p>
                {task.error ? <p className="mt-1 text-rose-600">{task.error}</p> : null}
                {task.steps.length ? <p className="mt-1 text-stone-500">{task.steps[task.steps.length - 1].title} · {task.steps[task.steps.length - 1].status}</p> : null}
              </article>
            ))}
          </div>
        </section>
      ) : null}

      <section className={panelClass} aria-labelledby="finance-selected-result">
        <h4 id="finance-selected-result" className="sr-only">当前对账结果</h4>
        {selectedTask && selectedResult ? (
          <FinanceResultView
            key={selectedTask.id}
            task={selectedTask}
            result={selectedResult}
            deliveries={selectedDeliveries}
            active={active}
            onTaskSelected={setSelectedTaskId}
            onRuntimeRefresh={refreshRuntime}
          />
        ) : selectedTask ? (
          <div className="rounded-lg bg-stone-50 p-4 text-xs dark:bg-slate-900">
            <p>{selectedTask.title} · {TASK_STATUS_LABELS[selectedTask.status]}</p>
            <p className="mt-1 break-all font-mono text-[11px] text-stone-500">{selectedTask.id}</p>
            {selectedTask.error ? <p className="mt-2 text-rose-600">{selectedTask.error}</p> : <p className="mt-2 text-stone-500">任务尚无完整结果；运行完成后将在此显示汇总、异常与来源。</p>}
          </div>
        ) : selectedTaskId ? (
          <p className="rounded-lg bg-stone-50 p-4 text-xs text-stone-500 dark:bg-slate-900 dark:text-slate-400">任务 {selectedTaskId} 已提交，等待持久运行时状态。</p>
        ) : (
          <p className="rounded-lg border border-dashed border-stone-300 p-6 text-center text-xs text-stone-500 dark:border-slate-700 dark:text-slate-400">{runtime ? '尚无对账结果。请选择三份本地表格并明确配置后启动。' : '正在读取持久对账历史…'}</p>
        )}
      </section>

      <section className={panelClass} aria-labelledby="finance-history">
        <h4 id="finance-history" className="text-xs font-semibold">已完成历史版本（{completedTasks.length}）</h4>
        <p className="mt-1 text-[11px] text-stone-500 dark:text-slate-400">修订生成新 taskId，并保留 parentTaskId 与 lineageId；查看历史不会启动新任务。</p>
        {completedTasks.length ? (
          <div className="mt-3 space-y-2">
            {completedTasks.map((task) => {
              const result = financeResult(task)!;
              return (
                <button type="button" className={`w-full rounded-lg border p-2.5 text-left text-xs ${selectedTask?.id === task.id ? 'border-cyan-700 bg-cyan-50/50 dark:border-cyan-700 dark:bg-cyan-950/20' : 'border-stone-200 hover:bg-stone-50 dark:border-slate-700 dark:hover:bg-slate-800/50'}`} key={task.id} onClick={() => setSelectedTaskId(task.id)}>
                  <span className="flex flex-wrap items-center justify-between gap-2"><strong>{task.title} · v{result.revision}</strong><span className="text-[11px] text-stone-500">{formatTime(task.updatedAt)}</span></span>
                  <span className="mt-1 block break-all font-mono text-[11px] text-stone-500">taskId {task.id}{task.parentTaskId ? ` · parent ${task.parentTaskId}` : ''} · lineage {result.lineageId}</span>
                </button>
              );
            })}
          </div>
        ) : <p className="mt-3 text-xs text-stone-500 dark:text-slate-400">暂无已完成版本。</p>}
      </section>
    </div>
  );
};

export default FinanceWorkspace;
