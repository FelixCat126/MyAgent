import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { FiActivity, FiAlertTriangle, FiCheckCircle, FiDownload, FiRefreshCw } from 'react-icons/fi';
import { useModelStore } from '../../store/modelStore';
import { resolveModelConnection } from '../../store/connectionStore';
import { useSettingStore } from '../../store/settingStore';
import type { ModelDiagnosticReport } from '../connections/api';
import type { ModelExecutionRecord, ModelConfig } from '../../types';
import type { RuntimeSnapshot } from '../runtime/api';

interface Health {
  version: string;
  uptimeSec: number;
  totalLogLines: number;
  counters: Record<string, { total: number; lastAt: number }>;
}

export const DiagnosticsPanel: React.FC = () => {
  const locale = useSettingStore((state) => state.locale);
  const zh = locale !== 'en';
  const models = useModelStore((state) => state.models);
  const [health, setHealth] = useState<Health | null>(null);
  const [runtime, setRuntime] = useState<RuntimeSnapshot | null>(null);
  const [knowledge, setKnowledge] = useState<{ chunkCount: number; root: string | null; model: string | null; updatedAt: number } | null>(null);
  const [executions, setExecutions] = useState<ModelExecutionRecord[]>([]);
  const [modelReports, setModelReports] = useState<Record<string, ModelDiagnosticReport>>({});
  const [checkingId, setCheckingId] = useState('');
  const [camera, setCamera] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const refresh = useCallback(async () => {
    setError('');
    try {
      const [nextHealth, nextRuntime, nextKnowledge, nextExecutions] = await Promise.all([
        window.electron.getHealth(),
        window.electron.runtimeGetState(),
        window.electron.knowledgeGetIndexStatus(),
        window.electron.getModelExecutions(),
      ]);
      setHealth(nextHealth);
      setRuntime(nextRuntime);
      setKnowledge(nextKnowledge);
      setExecutions(nextExecutions);
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  const taskCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const task of runtime?.tasks ?? []) counts[task.status] = (counts[task.status] ?? 0) + 1;
    return counts;
  }, [runtime]);
  const executionSummary = useMemo(() => {
    const finished = executions.filter((record) => record.status === 'success' || record.status === 'failed');
    const succeeded = executions.filter((record) => record.status === 'success').length;
    const ttfts = executions.flatMap((record) => record.firstContentAt ? [record.firstContentAt - record.startedAt] : []);
    return {
      total: executions.length,
      successRate: finished.length ? succeeded / finished.length : undefined,
      averageTtft: ttfts.length ? ttfts.reduce((sum, value) => sum + value, 0) / ttfts.length : undefined,
    };
  }, [executions]);

  const diagnose = async (model: ModelConfig) => {
    setCheckingId(model.id);
    setError('');
    try {
      const report = await window.electron.diagnoseModel(resolveModelConnection(model), ['chat', 'history', 'stream', 'tools']);
      setModelReports((current) => ({ ...current, [model.id]: report }));
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setCheckingId(''); }
  };

  const checkCamera = async () => {
    try {
      const result = await window.electron.ensureCameraAccess();
      setCamera(result.ok ? (zh ? `可用（${result.status}）` : `Available (${result.status})`) : (result.error || 'Unavailable'));
    } catch (reason) { setCamera(reason instanceof Error ? reason.message : String(reason)); }
  };

  const exportSupport = async () => {
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await window.electron.exportDiagnosticsSupport({
        report: {
          checkedAt: Date.now(),
          health,
          app: { uptimeSec: health?.uptimeSec, logLines: health?.totalLogLines },
          runtime: { taskCounts, recoveryError: runtime?.recoveryError },
          knowledge,
          executionSummary,
          camera: camera || undefined,
          modelReports,
        },
      });
      if (result.ok) setNotice(`${zh ? '支持包已保存' : 'Support bundle saved'}: ${result.path} · ${zh ? '脱敏' : 'redactions'} ${result.redactions}`);
      else if (!result.canceled && result.error) setError(result.error);
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setBusy(false); }
  };

  const checks = [
    { name: zh ? '应用健康' : 'App health', ok: Boolean(health), detail: health ? `v${health.version} · ${Math.floor(health.uptimeSec / 60)}min · ${health.totalLogLines} logs` : '—' },
    { name: zh ? '任务与恢复' : 'Tasks & recovery', ok: !runtime?.recoveryError, detail: runtime?.recoveryError || Object.entries(taskCounts).map(([key, value]) => `${key}:${value}`).join(' · ') || '—' },
    { name: zh ? '知识索引' : 'Knowledge index', ok: Boolean(knowledge?.chunkCount), detail: knowledge ? `${knowledge.chunkCount} chunks · ${knowledge.model || '—'}` : '—' },
    { name: zh ? '模型执行' : 'Model executions', ok: executionSummary.successRate !== 0, detail: `${executionSummary.total} · ${executionSummary.successRate === undefined ? '—' : `${(executionSummary.successRate * 100).toFixed(1)}%`} · TTFT ${executionSummary.averageTtft === undefined ? '—' : `${executionSummary.averageTtft.toFixed(0)}ms`}` },
  ];

  return (
    <div className="space-y-4" data-testid="diagnostics-panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><h3 className="flex items-center gap-2 font-medium"><FiActivity />{zh ? '统一诊断中心' : 'Diagnostics center'}</h3><p className="mt-1 text-xs text-stone-500 dark:text-slate-400">{zh ? '只读检查自动执行；模型与摄像头诊断仅在你点击后运行。' : 'Read-only checks run automatically. Model and camera checks run only on your click.'}</p></div>
        <div className="flex gap-2"><button type="button" className="rounded-lg border border-stone-300 px-3 py-2 text-xs dark:border-slate-600" onClick={() => void refresh()}><FiRefreshCw className="mr-1 inline" />{zh ? '刷新' : 'Refresh'}</button><button type="button" disabled={busy} className="rounded-lg bg-primary-600 px-3 py-2 text-xs text-white disabled:opacity-45" onClick={() => void exportSupport()}><FiDownload className="mr-1 inline" />{busy ? (zh ? '导出中…' : 'Exporting…') : (zh ? '导出脱敏支持包' : 'Export redacted support ZIP')}</button></div>
      </div>
      {error ? <p role="alert" className="rounded-lg bg-red-50 p-2 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300">{error}</p> : null}
      {notice ? <p role="status" className="rounded-lg bg-emerald-50 p-2 text-xs text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">{notice}</p> : null}
      <div className="grid gap-2 sm:grid-cols-2">
        {checks.map((check) => <div key={check.name} className="rounded-xl border border-stone-200 p-3 dark:border-slate-700"><p className="flex items-center gap-2 text-sm font-medium">{check.ok ? <FiCheckCircle className="text-emerald-500" /> : <FiAlertTriangle className="text-amber-500" />}{check.name}</p><p className="mt-1 break-words text-xs text-stone-500 dark:text-slate-400">{check.detail}</p></div>)}
      </div>
      <section className="rounded-xl border border-stone-200 p-3 dark:border-slate-700">
        <div className="flex items-center justify-between gap-2"><h4 className="text-sm font-medium">{zh ? '摄像头与视觉' : 'Camera & vision'}</h4><button type="button" className="rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs dark:border-slate-600" onClick={() => void checkCamera()}>{zh ? '检查摄像头授权' : 'Check camera access'}</button></div>
        {camera ? <p className="mt-2 text-xs text-stone-500 dark:text-slate-400">{camera}</p> : null}
      </section>
      <section className="rounded-xl border border-stone-200 p-3 dark:border-slate-700">
        <h4 className="text-sm font-medium">{zh ? '逐模型链路诊断' : 'Per-model diagnostics'}</h4>
        <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">{zh ? '每次点击会实际调用该模型的对话、历史、流式和工具检查，可能产生费用。' : 'Each click makes real chat, history, stream and tool calls and may incur charges.'}</p>
        <div className="mt-3 space-y-2">{models.filter((model) => model.isChatModel !== false).map((model) => <div key={model.id} className="rounded-lg border border-stone-100 p-2.5 dark:border-slate-800"><div className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate text-xs font-medium">{model.name}</span><button type="button" disabled={checkingId === model.id} className="rounded-lg border border-stone-300 px-2.5 py-1 text-xs disabled:opacity-45 dark:border-slate-600" onClick={() => void diagnose(model)}>{checkingId === model.id ? (zh ? '诊断中…' : 'Checking…') : (zh ? '运行诊断' : 'Run diagnostics')}</button></div>{modelReports[model.id] ? <div className="mt-2 grid gap-1 text-[11px] sm:grid-cols-2">{modelReports[model.id].checks.map((check) => <p key={check.kind} className={check.status === 'verified' ? 'text-emerald-600' : check.status === 'failed' ? 'text-amber-600' : 'text-stone-400 dark:text-slate-500'}>{check.kind}: {check.status}{check.elapsedMs !== undefined ? ` · ${check.elapsedMs}ms` : ''}{check.detail ? ` · ${check.detail}` : ''}</p>)}</div> : null}</div>)}</div>
      </section>
      <p className="text-[11px] leading-relaxed text-stone-500 dark:text-slate-400">{zh ? '支持包不包含会话、完整配置、知识索引、附件、任务正文或运行时数据库。日志仅取最近 3 个文件并自动脱敏。' : 'The ZIP excludes chats, full config, indexes, attachments, task content and runtime state. Only the latest 3 logs are included and redacted.'}</p>
    </div>
  );
};
