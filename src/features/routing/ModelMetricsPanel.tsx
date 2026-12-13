import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { FiDownload, FiRefreshCw, FiTrash2 } from 'react-icons/fi';
import type { ModelExecutionRecord } from '../../types';
import { aggregateExecutionMetrics } from './executionMetrics';
import { RoutingRecommendations } from './RoutingRecommendations';
import { RoutingPolicyPanel } from './RoutingPolicyPanel';
import { useSettingStore } from '../../store/settingStore';
import {
  buildModelMetricsCsv,
  filterModelExecutions,
  formatTokenCount,
  recordTokenCell,
  rolePackSceneLabel,
  summarizeTokenUsage,
  type MetricsTimeRange,
} from './modelMetricsHelpers';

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
  const [rolePackId, setRolePackId] = useState('');
  const [timeRange, setTimeRange] = useState<MetricsTimeRange>('all');
  const zh = locale !== 'en';
  const load = useCallback(async () => {
    try { setRecords(await window.electron.getModelExecutions()); setError(''); }
    catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const filtered = useMemo(
    () => filterModelExecutions(records, { modelId, rolePackId, timeRange }),
    [records, modelId, rolePackId, timeRange],
  );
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
  const tokenTotals = useMemo(() => summarizeTokenUsage(filtered), [filtered]);
  const models = useMemo(() => [...new Map(records.map((record) => [record.modelId, record.modelName])).entries()], [records]);
  const rolePacks = useMemo(() => {
    const ids = new Set<string>();
    for (const record of records) {
      if (record.rolePackId) ids.add(record.rolePackId);
    }
    return [...ids].sort();
  }, [records]);

  const exportCsv = () => {
    const csv = buildModelMetricsCsv(filtered, zh);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `myagent-model-metrics-${new Date().toISOString().slice(0, 10)}.csv`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="space-y-4" data-testid="model-metrics-panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-medium">{zh ? '模型执行与估算费用' : 'Model executions & estimated cost'}</h3>
          <p className="mt-1 text-xs text-stone-500 dark:text-slate-400">{zh ? '按真实请求记录；失败与备用模型分别计量。Token 仅采用供应商返回值。' : 'Recorded per real request. Primary and fallback attempts are separate; tokens come only from providers.'}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <select aria-label={zh ? '筛选时间' : 'Filter time range'} className="rounded-lg border border-stone-300 bg-white px-2 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-900" value={timeRange} onChange={(event) => setTimeRange(event.target.value as MetricsTimeRange)}>
            <option value="all">{zh ? '全部时间' : 'All time'}</option>
            <option value="today">{zh ? '今日' : 'Today'}</option>
            <option value="7d">{zh ? '近 7 天' : 'Last 7 days'}</option>
            <option value="30d">{zh ? '近 30 天' : 'Last 30 days'}</option>
          </select>
          <select aria-label={zh ? '筛选模型' : 'Filter model'} className="rounded-lg border border-stone-300 bg-white px-2 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-900" value={modelId} onChange={(event) => setModelId(event.target.value)}>
            <option value="">{zh ? '全部模型' : 'All models'}</option>
            {models.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
          <select aria-label={zh ? '筛选场景' : 'Filter scene'} className="rounded-lg border border-stone-300 bg-white px-2 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-900" value={rolePackId} onChange={(event) => setRolePackId(event.target.value)}>
            <option value="">{zh ? '全部场景' : 'All scenes'}</option>
            <option value="__general__">{zh ? '通用对话' : 'General chat'}</option>
            {rolePacks.map((id) => <option key={id} value={id}>{rolePackSceneLabel(id, zh)}</option>)}
          </select>
          <button type="button" className="inline-flex items-center gap-1 rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs disabled:opacity-45 dark:border-slate-600" disabled={!filtered.length} title={zh ? '导出 CSV 账单明细' : 'Export CSV'} onClick={exportCsv}>
            <FiDownload />
            {zh ? '导出 CSV' : 'Export CSV'}
          </button>
          <button type="button" className="rounded-lg border border-stone-300 p-2 dark:border-slate-600" title={zh ? '刷新' : 'Refresh'} onClick={() => void load()}><FiRefreshCw /></button>
          <button type="button" className="rounded-lg border border-stone-300 p-2 dark:border-slate-600" title={zh ? '清除已结束记录' : 'Clear finished records'} onClick={() => void window.electron.clearModelExecutions().then(load)}><FiTrash2 /></button>
        </div>
      </div>
      {error ? <p role="alert" className="text-sm text-red-600">{error}</p> : null}
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-6">
        {([
          {
            label: zh ? '累计 Token' : 'Total tokens',
            value: tokenTotals.hasTotal ? formatTokenCount(tokenTotals.total) : '—',
            sub: tokenTotals.hasBreakdown
              ? (zh ? `输入 ${formatTokenCount(tokenTotals.input)} · 输出 ${formatTokenCount(tokenTotals.output)}` : `In ${formatTokenCount(tokenTotals.input)} · Out ${formatTokenCount(tokenTotals.output)}`)
              : (zh ? (modelId ? '当前模型汇总' : '全部模型汇总') : (modelId ? 'Selected model' : 'All models')),
            testId: 'metrics-total-tokens',
          },
          {
            label: zh ? '成功率' : 'Success rate',
            value: summary.successRate === undefined ? '—' : `${(summary.successRate * 100).toFixed(1)}%`,
          },
          {
            label: zh ? '请求 / 失败' : 'Requests / failed',
            value: `${summary.totalCount} / ${summary.failureCount}`,
          },
          {
            label: zh ? '取消 / 未知' : 'Cancelled / unknown',
            value: `${summary.cancelledCount} / ${summary.unknownCount}`,
          },
          {
            label: zh ? '平均首字 / 总耗时' : 'Avg TTFT / duration',
            value: `${summary.averageTtftMs === undefined ? '—' : `${summary.averageTtftMs.toFixed(0)}ms`} / ${summary.averageTotalDurationMs === undefined ? '—' : `${summary.averageTotalDurationMs.toFixed(0)}ms`}`,
          },
          {
            label: zh ? '估算费用' : 'Estimated cost',
            value: costs,
          },
        ] as Array<{ label: string; value: string; sub?: string; testId?: string }>).map(({ label, value, sub, testId }) => (
          <div key={label} data-testid={testId} className="rounded-xl border border-stone-200 p-3 dark:border-slate-700">
            <p className="text-xs text-stone-500 dark:text-slate-400">{label}</p>
            <p className="mt-1 break-words text-sm font-semibold">{value}</p>
            {sub ? <p className="mt-0.5 break-words text-[10px] text-stone-500 dark:text-slate-400">{sub}</p> : null}
          </div>
        ))}
      </div>
      <div className="overflow-auto rounded-xl border border-stone-200 dark:border-slate-700">
        <table className="w-full min-w-[920px] text-left text-xs">
          <thead className="bg-stone-50 text-stone-500 dark:bg-slate-900/50 dark:text-slate-400"><tr><th className="p-2">{zh ? '模型' : 'Model'}</th><th className="p-2">{zh ? '状态' : 'Status'}</th><th className="p-2">{zh ? '类型' : 'Kind'}</th><th className="p-2">{zh ? '场景' : 'Scene'}</th><th className="p-2">TTFT</th><th className="p-2">{zh ? '总耗时' : 'Duration'}</th><th className="p-2">Token</th><th className="p-2">{zh ? '估算费用' : 'Cost'}</th><th className="p-2">{zh ? '时间' : 'Time'}</th></tr></thead>
          <tbody>{filtered.slice(0, 100).map((record) => <tr key={record.id} className="border-t border-stone-100 dark:border-slate-800"><td className="p-2"><span className="font-medium">{record.modelName}</span><span className="ml-1 text-stone-400 dark:text-slate-500">#{record.requestId.slice(0, 8)}</span></td><td className="p-2">{record.status}{record.errorKind ? ` · ${record.errorKind}` : ''}</td><td className="p-2">{record.kind}</td><td className="p-2">{rolePackSceneLabel(record.rolePackId, zh)}</td><td className="p-2">{record.firstContentAt ? duration(record.startedAt, record.firstContentAt) : '—'}</td><td className="p-2">{duration(record.startedAt, record.endedAt)}</td><td className="p-2">{recordTokenCell(record, zh)}</td><td className="p-2">{money(record)}</td><td className="p-2">{new Date(record.startedAt).toLocaleString()}</td></tr>)}</tbody>
        </table>
        {!filtered.length ? <p className="p-4 text-sm text-stone-500 dark:text-slate-400">{zh ? '尚无模型执行记录。' : 'No model executions yet.'}</p> : null}
      </div>
      <RoutingPolicyPanel />
      <RoutingRecommendations />
    </div>
  );
};
