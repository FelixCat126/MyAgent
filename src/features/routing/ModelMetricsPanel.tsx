import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { FiRefreshCw, FiTrash2 } from 'react-icons/fi';
import type { ModelExecutionRecord } from '../../types';
import { aggregateExecutionMetrics } from './executionMetrics';
import { RoutingRecommendations } from './RoutingRecommendations';
import { RoutingPolicyPanel } from './RoutingPolicyPanel';
import { useSettingStore } from '../../store/settingStore';

function duration(startedAt: number, endedAt?: number): string {
  if (!endedAt) return '—';
  const ms = Math.max(0, endedAt - startedAt);
  return ms >= 1000 ? `${(ms / 1000).toFixed(2)}s` : `${ms}ms`;
}

function money(record: ModelExecutionRecord): string {
  return typeof record.estimatedCost === 'number' ? `${record.currency ?? ''} ${record.estimatedCost.toFixed(6)}` : '—';
}

export const ModelMetricsPanel: React.FC = () => {
  const locale = useSettingStore((state) => state.locale);
  const [records, setRecords] = useState<ModelExecutionRecord[]>([]);
  const [error, setError] = useState('');
  const [modelId, setModelId] = useState('');
  const zh = locale !== 'en';
  const load = useCallback(async () => {
    try { setRecords(await window.electron.getModelExecutions()); setError(''); }
    catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const filtered = useMemo(() => modelId ? records.filter((record) => record.modelId === modelId) : records, [records, modelId]);
  const summary = useMemo(() => aggregateExecutionMetrics(filtered.map((record) => ({
    status: record.status === 'running' ? 'unknown' : record.status,
    metrics: record,
  }))), [filtered]);
  const costs = useMemo(() => {
    const totals = new Map<string, number>();
    for (const record of filtered) {
      if (typeof record.estimatedCost !== 'number') continue;
      const currency = record.currency ?? '';
      totals.set(currency, (totals.get(currency) ?? 0) + record.estimatedCost);
    }
    return [...totals].map(([currency, cost]) => `${currency} ${cost.toFixed(6)}`).join(' · ') || '—';
  }, [filtered]);
  const models = useMemo(() => [...new Map(records.map((record) => [record.modelId, record.modelName])).entries()], [records]);

  return (
    <div className="space-y-4" data-testid="model-metrics-panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-medium">{zh ? '模型执行与估算费用' : 'Model executions & estimated cost'}</h3>
          <p className="mt-1 text-xs text-stone-500 dark:text-slate-400">{zh ? '按真实请求记录；失败与备用模型分别计量。Token 仅采用供应商返回值。' : 'Recorded per real request. Primary and fallback attempts are separate; tokens come only from providers.'}</p>
        </div>
        <div className="flex gap-2">
          <select aria-label={zh ? '筛选模型' : 'Filter model'} className="rounded-lg border border-stone-300 bg-white px-2 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-900" value={modelId} onChange={(event) => setModelId(event.target.value)}>
            <option value="">{zh ? '全部模型' : 'All models'}</option>
            {models.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
          <button type="button" className="rounded-lg border border-stone-300 p-2 dark:border-slate-600" title={zh ? '刷新' : 'Refresh'} onClick={() => void load()}><FiRefreshCw /></button>
          <button type="button" className="rounded-lg border border-stone-300 p-2 dark:border-slate-600" title={zh ? '清除已结束记录' : 'Clear finished records'} onClick={() => void window.electron.clearModelExecutions().then(load)}><FiTrash2 /></button>
        </div>
      </div>
      {error ? <p role="alert" className="text-sm text-red-600">{error}</p> : null}
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
        {[
          [zh ? '成功率' : 'Success rate', summary.successRate === undefined ? '—' : `${(summary.successRate * 100).toFixed(1)}%`],
          [zh ? '请求 / 失败' : 'Requests / failed', `${summary.totalCount} / ${summary.failureCount}`],
          [zh ? '取消 / 未知' : 'Cancelled / unknown', `${summary.cancelledCount} / ${summary.unknownCount}`],
          [zh ? '平均首字 / 总耗时' : 'Avg TTFT / duration', `${summary.averageTtftMs === undefined ? '—' : `${summary.averageTtftMs.toFixed(0)}ms`} / ${summary.averageTotalDurationMs === undefined ? '—' : `${summary.averageTotalDurationMs.toFixed(0)}ms`}`],
          [zh ? '估算费用' : 'Estimated cost', costs],
        ].map(([label, value]) => <div key={label} className="rounded-xl border border-stone-200 p-3 dark:border-slate-700"><p className="text-xs text-stone-500 dark:text-slate-400">{label}</p><p className="mt-1 break-words text-sm font-semibold">{value}</p></div>)}
      </div>
      <div className="overflow-auto rounded-xl border border-stone-200 dark:border-slate-700">
        <table className="w-full min-w-[850px] text-left text-xs">
          <thead className="bg-stone-50 text-stone-500 dark:text-slate-400 dark:bg-slate-900/50 dark:text-slate-400"><tr><th className="p-2">{zh ? '模型' : 'Model'}</th><th className="p-2">{zh ? '状态' : 'Status'}</th><th className="p-2">{zh ? '类型' : 'Kind'}</th><th className="p-2">TTFT</th><th className="p-2">{zh ? '总耗时' : 'Duration'}</th><th className="p-2">Token</th><th className="p-2">{zh ? '估算费用' : 'Cost'}</th><th className="p-2">{zh ? '时间' : 'Time'}</th></tr></thead>
          <tbody>{filtered.slice(0, 100).map((record) => <tr key={record.id} className="border-t border-stone-100 dark:border-slate-800"><td className="p-2"><span className="font-medium">{record.modelName}</span><span className="ml-1 text-stone-400 dark:text-slate-500">#{record.requestId.slice(0, 8)}</span></td><td className="p-2">{record.status}{record.errorKind ? ` · ${record.errorKind}` : ''}</td><td className="p-2">{record.kind}</td><td className="p-2">{record.firstContentAt ? duration(record.startedAt, record.firstContentAt) : '—'}</td><td className="p-2">{duration(record.startedAt, record.endedAt)}</td><td className="p-2">{record.usage?.totalTokens ?? '—'}</td><td className="p-2">{money(record)}</td><td className="p-2">{new Date(record.startedAt).toLocaleString()}</td></tr>)}</tbody>
        </table>
        {!filtered.length ? <p className="p-4 text-sm text-stone-500 dark:text-slate-400">{zh ? '尚无模型执行记录。' : 'No model executions yet.'}</p> : null}
      </div>
      <RoutingPolicyPanel />
      <RoutingRecommendations />
    </div>
  );
};
