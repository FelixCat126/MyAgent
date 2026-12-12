import React, { useState } from 'react';
import { FiBarChart2, FiDownload, FiFolder, FiPlay } from 'react-icons/fi';
import { useSettingStore } from '../../store/settingStore';
import { showError } from '../../store/errorStore';
import type { AnalysisResult, AnalysisOperation, DataColumnProfile } from './dataProfiler';

export const DataAnalysisPanel: React.FC = () => {
  const locale = useSettingStore((state) => state.locale);
  const zh = locale !== 'en';
  const [path, setPath] = useState('');
  const [columns, setColumns] = useState<string[]>([]);
  const [profiles, setProfiles] = useState<DataColumnProfile[]>([]);
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [totalRows, setTotalRows] = useState(0);
  const [duplicates, setDuplicates] = useState(0);
  const [groupBy, setGroupBy] = useState('');
  const [metric, setMetric] = useState('');
  const [operation, setOperation] = useState<AnalysisOperation>('count');
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const inspect = async (target: string) => {
    if (!target.trim()) return;
    setBusy(true); setError('');
    try {
      const response = await window.electron.analysisInspect({ path: target.trim() });
      if (!response.ok) { setError(response.error || 'Inspect failed'); return; }
      setPath(target.trim());
      setColumns(response.columns ?? []);
      setProfiles(response.profiles ?? []);
      setRows(response.rows ?? []);
      setTotalRows(response.totalRows ?? 0);
      setDuplicates(response.duplicates ?? 0);
      setResult(null);
      setMetric((response.profiles ?? []).find((profile) => profile.type === 'number')?.name ?? '');
      setGroupBy((response.columns ?? [])[0] ?? '');
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setBusy(false); }
  };

  const run = async () => {
    setBusy(true); setError('');
    try {
      const response = await window.electron.analysisRun({ path, groupBy: groupBy || undefined, metric: metric || undefined, operation });
      if (response.ok && response.result) setResult(response.result);
      else setError(response.error || 'Analysis failed');
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setBusy(false); }
  };

  const exportXlsx = async () => {
    const response = await window.electron.analysisExport({ path, groupBy: groupBy || undefined, metric: metric || undefined, operation, defaultName: zh ? '数据分析' : 'Data analysis' });
    if (response.ok && response.path) setNotice(`${zh ? '已导出' : 'Exported'}: ${response.path}`);
    else if (!response.canceled && response.error) showError('common.operationFailed', { detail: response.error });
  };

  const maxValue = result ? Math.max(...result.chartData.values.map((value) => Math.abs(value)), 1) : 1;

  return (
    <div className="space-y-4" data-testid="data-analysis-panel">
      <div><h3 className="flex items-center gap-2 text-sm font-medium"><FiBarChart2 />{zh ? '可复现数据分析 Agent' : 'Reproducible data analysis agent'}</h3><p className="mt-1 text-xs text-stone-500 dark:text-slate-400">{zh ? '计算在主进程执行，不用模型猜数值；支持 CSV、TSV、XLSX、XLSM。' : 'Calculations run in the main process, not model guesses. CSV, TSV, XLSX and XLSM supported.'}</p></div>
      <div className="flex flex-wrap gap-2"><input aria-label={zh ? '数据文件路径' : 'Data file path'} className="min-w-0 flex-1 rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900" value={path} onChange={(event) => setPath(event.target.value)} placeholder={zh ? '数据文件路径' : 'Data file path'} /><button type="button" className="inline-flex items-center gap-1 rounded-lg border border-stone-300 px-3 py-2 text-xs dark:border-slate-600" onClick={() => void window.electron.analysisChoose().then((value) => { if (value) void inspect(value); })}><FiFolder />{zh ? '选择文件' : 'Choose file'}</button><button type="button" disabled={busy || !path.trim()} className="rounded-lg border border-primary-300 px-3 py-2 text-xs text-primary-700 disabled:opacity-45 dark:border-primary-700 dark:text-primary-300" onClick={() => void inspect(path)}>{zh ? '读取画像' : 'Inspect'}</button></div>
      {error ? <p role="alert" className="text-xs text-rose-600">{error}</p> : null}{notice ? <p role="status" className="text-xs text-emerald-600">{notice}</p> : null}
      {columns.length ? <section className="rounded-xl border border-stone-200 p-3 dark:border-slate-700"><div className="flex flex-wrap gap-2 text-xs text-stone-500 dark:text-slate-400"><span>{zh ? '数据行' : 'Rows'}: {totalRows}</span><span>{zh ? '重复行' : 'Duplicates'}: {duplicates}</span></div><div className="mt-3 overflow-auto"><table className="w-full min-w-[680px] text-left text-xs"><thead><tr className="text-stone-500"><th className="p-1">{zh ? '字段' : 'Column'}</th><th className="p-1">{zh ? '类型' : 'Type'}</th><th className="p-1">{zh ? '缺失' : 'Missing'}</th><th className="p-1">{zh ? '唯一值' : 'Unique'}</th><th className="p-1">{zh ? '异常值' : 'Outliers'}</th></tr></thead><tbody>{profiles.map((profile) => <tr key={profile.name} className="border-t border-stone-100 dark:border-slate-800"><td className="p-1 font-medium">{profile.name}</td><td className="p-1">{profile.type}</td><td className="p-1">{profile.missing}</td><td className="p-1">{profile.unique}</td><td className="p-1">{profile.outliers.length ? profile.outliers.join('、') : '—'}</td></tr>)}</tbody></table></div>
        <div className="mt-3 grid gap-2 sm:grid-cols-4"><label className="text-xs">{zh ? '分组字段' : 'Group by'}<select aria-label={zh ? '分组字段' : 'Group by'} className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-2 py-1.5 dark:border-slate-700 dark:bg-slate-900" value={groupBy} onChange={(event) => setGroupBy(event.target.value)}><option value="">{zh ? '不分组' : 'No grouping'}</option>{columns.map((column) => <option key={column}>{column}</option>)}</select></label><label className="text-xs">{zh ? '指标字段' : 'Metric'}<select aria-label={zh ? '指标字段' : 'Metric'} className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-2 py-1.5 dark:border-slate-700 dark:bg-slate-900" value={metric} onChange={(event) => setMetric(event.target.value)}><option value="">{zh ? '无' : 'None'}</option>{profiles.filter((profile) => profile.type === 'number').map((profile) => <option key={profile.name}>{profile.name}</option>)}</select></label><label className="text-xs">{zh ? '计算方式' : 'Operation'}<select aria-label={zh ? '计算方式' : 'Operation'} className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-2 py-1.5 dark:border-slate-700 dark:bg-slate-900" value={operation} onChange={(event) => setOperation(event.target.value as AnalysisOperation)}>{['count','sum','avg','min','max'].map((value) => <option key={value}>{value}</option>)}</select></label><div className="flex items-end gap-2"><button type="button" disabled={busy} className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-primary-600 px-3 py-2 text-xs text-white disabled:opacity-45" onClick={() => void run()}><FiPlay />{zh ? '计算' : 'Run'}</button><button type="button" className="inline-flex items-center gap-1 rounded-lg border border-stone-300 px-3 py-2 text-xs dark:border-slate-600" onClick={() => void exportXlsx()}><FiDownload />XLSX</button></div></div>
      </section> : null}
      {result ? <section className="space-y-3 rounded-xl border border-stone-200 p-3 dark:border-slate-700"><h4 className="text-sm font-medium">{zh ? '分组结果' : 'Grouped result'}</h4><div className="space-y-2">{result.groups.map((group) => { const value = group.sum ?? group.avg ?? group.min ?? group.max ?? group.count; return <div key={group.group} className="grid grid-cols-[minmax(80px,1fr)_3fr_auto] items-center gap-2 text-xs"><span className="truncate">{group.group}</span><div className="h-3 overflow-hidden rounded bg-stone-200 dark:bg-slate-700"><div className="h-full rounded bg-primary-500" style={{ width: `${Math.max(2, Math.abs(value) / maxValue * 100)}%` }} /></div><span className="tabular-nums">{value}</span></div>; })}</div><details className="text-xs text-stone-500 dark:text-slate-400"><summary>{zh ? '计算过程' : 'Calculation trace'}</summary>{result.trace.map((line) => <p key={line}>{line}</p>)}</details></section> : null}
      {rows.length ? <details className="text-xs"><summary className="cursor-pointer text-stone-500 dark:text-slate-400">{zh ? '前 100 行预览' : 'First 100 rows preview'}</summary><div className="mt-2 max-h-64 overflow-auto rounded-lg border border-stone-200 dark:border-slate-700"><table className="w-full text-left text-[11px]"><thead className="bg-stone-100 dark:bg-slate-900"><tr>{columns.map((column) => <th key={column} className="p-1">{column}</th>)}</tr></thead><tbody>{rows.map((row, index) => <tr key={index} className="border-t border-stone-100 dark:border-slate-800">{columns.map((column) => <td key={column} className="max-w-48 truncate p-1">{String(row[column] ?? '')}</td>)}</tr>)}</tbody></table></div></details> : null}
    </div>
  );
};
