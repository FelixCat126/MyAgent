import React, { useCallback, useEffect, useState } from 'react';
import { FiArchive, FiDownload, FiRefreshCw, FiSearch, FiTrash2, FiRotateCcw } from 'react-icons/fi';
import { useMatterStore } from '../matters/store';
import { VirtualList } from '../../components/VirtualList';
import type { EvidenceArtifact, EvidenceCleanupPreview, EvidenceStorageStats } from './types';

const inputClass = 'rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-900';
const buttonClass = 'inline-flex items-center gap-1 rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs disabled:opacity-40 dark:border-slate-600 dark:hover:bg-slate-800';
const emptyStats: EvidenceStorageStats = { totalArtifacts: 0, activeArtifacts: 0, archivedArtifacts: 0, blobCount: 0, logicalBytes: 0, physicalBytes: 0, deduplicatedBytes: 0, workspaceCount: 0, undoRecordCount: 0, byWorkspace: [] };

function bytes(value: number): string {
  return value >= 1024 * 1024 ? `${(value / 1024 / 1024).toFixed(1)} MB` : `${Math.max(0, Math.round(value / 1024))} KB`;
}

export const EvidenceRepositoryPanel: React.FC<{ workspaceId?: string }> = ({ workspaceId: controlledWorkspace }) => {
  const activeMatterId = useMatterStore((state) => state.activeMatterId);
  const workspaceId = controlledWorkspace ?? activeMatterId ?? undefined;
  const [query, setQuery] = useState('');
  const [includeArchived, setIncludeArchived] = useState(false);
  const [olderThanDays, setOlderThanDays] = useState(30);
  const [artifacts, setArtifacts] = useState<EvidenceArtifact[]>([]);
  const [stats, setStats] = useState<EvidenceStorageStats>(emptyStats);
  const [preview, setPreview] = useState<EvidenceCleanupPreview | null>(null);
  const [undoId, setUndoId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const refresh = useCallback(async () => {
    setError('');
    try {
      const [nextArtifacts, nextStats] = await Promise.all([
        window.electron.evidenceRepositorySearch({ workspaceId, text: query.trim() || undefined, includeArchived, limit: 500 }),
        window.electron.evidenceRepositoryStats(),
      ]);
      setArtifacts(nextArtifacts);
      setStats(nextStats);
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
  }, [workspaceId, query, includeArchived]);
  useEffect(() => { void refresh(); }, [refresh]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true); setError(''); setNotice('');
    try { await action(); } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setBusy(false); }
  };
  const importRuntime = () => run(async () => {
    const snapshot = await window.electron.runtimeGetState();
    const result = await window.electron.evidenceRepositoryImportRuntime({ tasks: snapshot.tasks, workspaceId });
    setNotice(`已导入 ${result.artifacts.length} 项，失败 ${result.failures.length} 项；相同内容不会重复占用空间。`);
    await refresh();
  });
  const previewCleanup = () => run(async () => {
    const result = await window.electron.evidenceRepositoryPreviewCleanup({ olderThanDays, workspaceId, includeUnarchived: false, limit: 100 });
    setPreview(result);
    if (!result.artifacts.length) setNotice('当前策略没有可清理的已归档产物。');
  });
  const cleanup = () => run(async () => {
    if (!preview) return;
    const result = await window.electron.evidenceRepositoryCleanup(preview.id);
    setUndoId(result.undoId);
    setPreview(null);
    setNotice(`已清理 ${result.artifactCount} 项；可通过撤销记录完整恢复。`);
    await refresh();
  });
  const undo = () => run(async () => {
    if (!undoId) return;
    const result = await window.electron.evidenceRepositoryUndoCleanup(undoId);
    setNotice(`已恢复 ${result.restoredArtifacts} 项及 ${result.restoredBlobs} 份物理内容。`);
    setUndoId('');
    await refresh();
  });

  return (
    <div className="space-y-4" data-testid="evidence-repository-panel">
      <div><h3 className="text-sm font-medium">本地证据与产物数据底座</h3><p className="mt-1 text-xs text-stone-500 dark:text-slate-400">SHA-256 内容去重、可恢复索引、归档和可撤销生命周期；清理必须先预览。</p></div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{[
        ['逻辑产物', stats.totalArtifacts], ['物理内容', stats.blobCount], ['物理占用', bytes(stats.physicalBytes)], ['去重节省', bytes(stats.deduplicatedBytes)],
      ].map(([label, value]) => <div key={String(label)} className="rounded-xl bg-stone-50 p-3 dark:bg-slate-900/60"><p className="text-lg font-semibold">{value}</p><p className="mt-1 text-[10px] text-stone-500 dark:text-slate-400">{label}</p></div>)}</div>
      <div className="flex flex-wrap gap-2">
        <input aria-label="搜索产物" className={`${inputClass} min-w-48 flex-1`} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="按名称、正文或来源检索" />
        <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={includeArchived} onChange={(event) => setIncludeArchived(event.target.checked)} />含归档</label>
        <button type="button" className={buttonClass} onClick={() => void refresh()}><FiSearch />检索</button>
        <button type="button" className={buttonClass} disabled={busy} onClick={() => void importRuntime()}><FiRefreshCw />导入运行时</button>
      </div>
      <section className="space-y-2 rounded-xl border border-stone-200 p-3 dark:border-slate-700">
        <div className="flex flex-wrap items-center gap-2"><label className="text-xs">归档超过<input aria-label="清理天数" type="number" min="1" className={`${inputClass} ml-1 w-20`} value={olderThanDays} onChange={(event) => setOlderThanDays(Math.max(1, Number(event.target.value) || 1))} />天</label><button type="button" className={buttonClass} disabled={busy} onClick={() => void previewCleanup()}><FiTrash2 />预览清理</button>{preview?.artifacts.length ? <button type="button" className={`${buttonClass} border-rose-300 text-rose-600`} disabled={busy} onClick={() => void cleanup()}>清理 {preview.artifacts.length} 项</button> : null}{undoId ? <button type="button" className={buttonClass} disabled={busy} onClick={() => void undo()}><FiRotateCcw />撤销清理</button> : null}</div>
        {preview ? <p className="text-xs text-amber-700 dark:text-amber-300">预览 {preview.artifacts.length} 项、{preview.blobCount} 份物理内容，共 {bytes(preview.logicalBytes)}；仅处理已归档项。</p> : null}
      </section>
      {error ? <p role="alert" className="text-xs text-rose-600">{error}</p> : null}{notice ? <p role="status" className="text-xs text-emerald-600">{notice}</p> : null}
      <VirtualList items={artifacts} getKey={(artifact) => artifact.id} estimateHeight={96} maxHeight={520} renderItem={(artifact) => <article className="rounded-xl border border-stone-200 p-3 dark:border-slate-700"><div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0 flex-1"><h4 className="truncate text-xs font-medium">{artifact.name}</h4><p className="mt-1 text-[11px] text-stone-500 dark:text-slate-400">{artifact.kind} · {bytes(artifact.size)} · {new Date(artifact.createdAt).toLocaleDateString()} · SHA {artifact.sha256.slice(0, 12)}{artifact.archivedAt ? ' · 已归档' : ''}</p></div><div className="flex gap-1.5"><button type="button" className={buttonClass} onClick={() => void window.electron.evidenceRepositoryExport({ id: artifact.id }).then((result) => { if ('path' in result) setNotice(`已导出：${result.path}`); })}><FiDownload />导出</button><button type="button" className={buttonClass} onClick={() => void window.electron.evidenceRepositoryArchive({ id: artifact.id, archived: !artifact.archivedAt }).then(refresh)}><FiArchive />{artifact.archivedAt ? '恢复' : '归档'}</button></div></div></article>} />
      {!artifacts.length ? <p className="text-xs text-stone-500 dark:text-slate-400">当前范围没有产物；可先导入运行时任务与研究证据。</p> : null}
    </div>
  );
};
