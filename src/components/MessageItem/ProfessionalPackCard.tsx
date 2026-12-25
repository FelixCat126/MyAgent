import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FiAlertTriangle, FiCheckCircle, FiClock, FiExternalLink, FiFileText, FiPackage, FiRefreshCw } from 'react-icons/fi';
import type { RuntimeSnapshot, RuntimeTask } from '../../features/runtime/api';
import { projectProfessionalPackTask, type ProfessionalPackTaskProjection } from '../../features/packs/taskProjection';

export interface ProfessionalPackCardProps {
  packId: string;
  packName?: string;
  executionId?: string;
  deterministic?: boolean;
  fingerprint?: string;
  revision?: number;
  parentTaskId?: string;
  freshnessWarning?: string;
  overlayPolicyVersion?: string;
  artifactCount?: number;
  artifactNames?: string[];
  artifactWarnings?: string[];
  taskId: string;
  status: RuntimeTask['status'];
  currentStep?: string;
}

const actionButton = 'inline-flex items-center gap-1 rounded-md border border-stone-300 px-2 py-1 text-[11px] text-stone-600 hover:bg-stone-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-600 dark:bg-slate-800/50 dark:text-slate-300 dark:hover:bg-slate-700';

function hasRuntimeTaskId(taskId: string): boolean {
  return Boolean(taskId && taskId !== 'pending' && taskId !== 'unknown');
}

function errorText(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}

export const ProfessionalPackCard: React.FC<ProfessionalPackCardProps> = ({ packId, packName, executionId, deterministic, fingerprint, revision, parentTaskId, freshnessWarning, overlayPolicyVersion, artifactCount, artifactNames, artifactWarnings, taskId, status, currentStep }) => {
  const validTaskId = hasRuntimeTaskId(taskId);
  const [task, setTask] = useState<RuntimeTask>();
  const [snapshotError, setSnapshotError] = useState(false);
  const [actionError, setActionError] = useState('');
  const [retrying, setRetrying] = useState(false);
  const mounted = useRef(true);
  const latestTaskId = useRef(taskId);
  latestTaskId.current = taskId;

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    setTask(undefined);
    setSnapshotError(false);
    setActionError('');
    setRetrying(false);
    if (!validTaskId) return;
    let disposed = false;
    const applySnapshot = (snapshot: RuntimeSnapshot) => {
      if (disposed) return;
      const next = snapshot.tasks.find((item) => item.id === taskId);
      if (!next) return;
      setSnapshotError(false);
      // A delayed snapshot response must not overwrite a newer runtime event.
      setTask((current) => current?.id === next.id && current.updatedAt > next.updatedAt ? current : next);
    };
    // Subscribe first so completion between the initial read and subscription is not lost.
    const unsubscribe = window.electron.onRuntimeChanged(applySnapshot);
    void window.electron.runtimeGetState().then(applySnapshot).catch(() => {
      // Keep the last message state, but keep listening for later execution and retry events.
      if (!disposed) setSnapshotError(true);
    });
    return () => { disposed = true; unsubscribe(); };
  }, [taskId, validTaskId]);

  const fallback = useMemo<ProfessionalPackTaskProjection>(() => ({
    taskId,
    status,
    ...(currentStep ? { currentStep } : {}),
    artifacts: [],
    pendingReview: null,
    deliveryRejected: false,
    // Persisted message status alone is insufficient authority for a paid or review-bound retry.
    canRetry: false,
  }), [currentStep, status, taskId]);
  const currentTask = task?.id === taskId ? task : undefined;
  const projection = currentTask ? projectProfessionalPackTask(currentTask) : fallback;
  const completed = projection.status === 'completed';
  const failed = ['failed', 'cancelled', 'interrupted'].includes(projection.status);
  const pendingReview = projection.pendingReview !== null;

  const openTask = (): void => {
    if (!validTaskId) return;
    window.dispatchEvent(new CustomEvent('myagent-open-agent-tab', {
      detail: { tab: 'signed-pack', packId, taskId },
    }));
  };

  const openReview = (): void => {
    if (!validTaskId || !projection.pendingReview) return;
    window.dispatchEvent(new CustomEvent('myagent-open-review', {
      detail: { packId, taskId, reviewId: projection.pendingReview.reviewId },
    }));
  };

  const retry = async (): Promise<void> => {
    // Check both the real task and the projection; stale message metadata cannot authorize retry.
    if (!currentTask || !projection.canRetry || projection.pendingReview || retrying) return;
    const requestedTaskId = currentTask.id;
    setRetrying(true);
    setActionError('');
    try {
      const next = await window.electron.runtimeRetryTask(requestedTaskId);
      if (next.id !== requestedTaskId) throw new Error('续跑返回的任务标识不匹配');
      if (mounted.current && latestTaskId.current === requestedTaskId) setTask(next);
    } catch (reason) {
      if (mounted.current && latestTaskId.current === requestedTaskId) setActionError(errorText(reason));
    } finally {
      if (mounted.current && latestTaskId.current === requestedTaskId) setRetrying(false);
    }
  };

  const openArtifact = async (path: string): Promise<void> => {
    setActionError('');
    try {
      const response = await window.electron.openLocalFile({ path });
      if (!response.ok) setActionError(response.error || '无法打开成果文件');
    } catch (reason) {
      setActionError(errorText(reason));
    }
  };

  const statusText = projection.deliveryRejected
    ? '本次交付已人工驳回；请打开任务，从已完成 revision 明确创建新交付或修订'
    : projection.currentStep || (completed
    ? '任务已完成'
    : failed ? '任务未完成，可在任务中心处理'
      : projection.status === 'awaiting_action' ? pendingReview ? '等待人工复核；提案尚未交付' : '等待人工处理或授权'
        : projection.status === 'queued' ? '等待执行' : '任务正在持久运行');

  return <section className="my-3 rounded-xl border border-stone-200 bg-white p-3 text-xs dark:border-slate-700 dark:bg-slate-900/45" aria-label="职业包任务状态" data-runtime-task-id={validTaskId ? taskId : undefined}>
    <div className="flex flex-wrap items-center gap-2 font-medium text-stone-700 dark:text-slate-200">
      {completed ? <FiCheckCircle className="text-emerald-600" /> : failed ? <FiAlertTriangle className="text-amber-600" /> : <FiPackage className="text-cyan-600" />}
      <span>{packName ? `${packName} · ${packId}` : `签名职业包 · ${packId}`}</span>
      {deterministic && completed ? (
        <span className="inline-flex items-center rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700 ring-1 ring-inset ring-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:ring-emerald-800/70">
          确定性沙箱核验
        </span>
      ) : null}
      {revision ? (
        <span className="inline-flex items-center rounded-full bg-cyan-50 px-1.5 py-0.5 font-mono text-[10px] text-cyan-700 ring-1 ring-inset ring-cyan-200 dark:bg-cyan-950/40 dark:text-cyan-300 dark:ring-cyan-800/70">
          Rev {revision}{parentTaskId ? ' · 已衔接前版' : ''}
        </span>
      ) : null}
      {artifactCount ? (
        <span className="inline-flex items-center rounded-full bg-stone-100 px-1.5 py-0.5 text-[10px] text-stone-700 dark:bg-slate-800 dark:text-slate-300">
          已附 {artifactCount} 份产物
        </span>
      ) : null}
      {overlayPolicyVersion ? (
        <span className="inline-flex items-center rounded-full bg-indigo-50 px-1.5 py-0.5 font-mono text-[10px] text-indigo-700 ring-1 ring-inset ring-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:ring-indigo-800/70">
          规则 v{overlayPolicyVersion}
        </span>
      ) : null}
    </div>
    <p className="mt-2 flex items-center gap-1.5 text-stone-500 dark:text-slate-400"><FiClock />{statusText}</p>
    {fingerprint ? <p className="mt-1 break-all font-mono text-[10px] text-emerald-700/80 dark:text-emerald-400/80">校验指纹：{fingerprint.slice(0, 16)}…{executionId ? ` · 入口：${executionId}` : ''}</p> : null}
    {freshnessWarning ? <p role="status" className="mt-1.5 rounded-md bg-amber-50 px-2 py-1 text-[11px] text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">规则新鲜度提示：{freshnessWarning}</p> : null}
    {artifactNames?.length ? <p className="mt-1 text-[10px] text-stone-500 dark:text-slate-400">随附产物：{artifactNames.join('、')}</p> : null}
    {artifactWarnings?.length ? <p role="status" className="mt-1.5 rounded-md bg-amber-50 px-2 py-1 text-[11px] text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">产物降级提示：{artifactWarnings.join('；')}</p> : null}
    {projection.error ? <p role="alert" className="mt-2 whitespace-pre-wrap break-words text-amber-700 dark:text-amber-300">{projection.error}</p> : null}
    {snapshotError ? <p role="status" className="mt-2 text-stone-500 dark:text-slate-400">暂时无法读取任务快照，将持续等待运行事件更新。</p> : null}
    {actionError ? <p role="alert" className="mt-2 whitespace-pre-wrap break-words text-rose-700 dark:text-rose-300">{actionError}</p> : null}
    {validTaskId ? <p className="mt-1 break-all font-mono text-[10px] text-stone-400 dark:text-slate-500">任务：{taskId}</p> : null}
    {projection.artifacts.length ? <ul aria-label="正式成果" className="mt-2 space-y-1 border-t border-stone-100 pt-2 dark:border-slate-800">
      {projection.artifacts.map((file) => <li key={file.path}>
        <button type="button" className={actionButton} onClick={() => void openArtifact(file.path)} title={file.path}><FiFileText />{file.name}</button>
      </li>)}
    </ul> : null}
    {validTaskId ? <div className="mt-3 flex flex-wrap gap-2">
      <button type="button" className={actionButton} onClick={openTask}><FiExternalLink />打开此任务</button>
      {pendingReview ? <button type="button" className={actionButton} onClick={openReview}><FiExternalLink />打开复核中心</button> : null}
      {projection.canRetry ? <button type="button" className={actionButton} disabled={retrying} onClick={() => void retry()}><FiRefreshCw />{retrying ? '正在继续…' : '继续任务'}</button> : null}
    </div> : null}
  </section>;
};
