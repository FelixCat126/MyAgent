import React, { useCallback, useEffect, useRef, useState } from 'react';
import { announceMatterSecurityChange, defaultMatterSecurityApi, MATTER_SECURITY_CHANGED_EVENT } from './api';
import type {
  MatterContents,
  MatterImportPreview,
  MatterImportResult,
  MatterProtectionStatus,
  MatterSecurityAPI,
} from './types';

export interface ProtectedMatterPanelProps {
  matterId: string;
  api?: MatterSecurityAPI;
  onStatusChange?: (status: MatterProtectionStatus) => void;
  onImported?: (result: MatterImportResult) => void;
}

const inputClass = 'w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-cyan-500 focus:outline-none dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100';
const buttonClass = 'inline-flex items-center justify-center rounded-lg border border-stone-300 px-3 py-1.5 text-xs hover:bg-stone-100 disabled:opacity-40 dark:border-slate-600 dark:hover:bg-slate-800';
const cardClass = 'rounded-xl border border-stone-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900/50';

function errorText(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}

function sizeText(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

const IncludedCounts: React.FC<{ counts: MatterContents['counts'] }> = ({ counts }) => <ul className="grid gap-1 text-xs text-stone-600 dark:text-slate-300 sm:grid-cols-2">
  <li>案件元数据：1 项</li>
  <li>会话：{counts.sessions} 条</li>
  <li>任务：{counts.tasks} 条</li>
  <li>笔记：{counts.notes} 条</li>
  <li>待办：{counts.todos} 条</li>
  <li>证据包：{counts.evidence} 个</li>
  <li>文件：{counts.files} 个</li>
</ul>;

/** Protection, package export and two-phase import controls for one matter. */
export const ProtectedMatterPanel: React.FC<ProtectedMatterPanelProps> = ({ matterId, api: providedApi, onStatusChange, onImported }) => {
  const api = useRef(providedApi ?? defaultMatterSecurityApi()).current;
  const statusCallback = useRef(onStatusChange);
  statusCallback.current = onStatusChange;
  const [status, setStatus] = useState<MatterProtectionStatus | null>(null);
  const [contents, setContents] = useState<MatterContents | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [actionPassword, setActionPassword] = useState('');
  const [exportPassword, setExportPassword] = useState('');
  const [importPassword, setImportPassword] = useState('');
  const [selectedArtifacts, setSelectedArtifacts] = useState<Set<string>>(new Set());
  const [preview, setPreview] = useState<MatterImportPreview | null>(null);
  const [mergeResult, setMergeResult] = useState<MatterImportResult | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const applyStatus = useCallback((next: MatterProtectionStatus) => {
    setStatus(next);
    statusCallback.current?.(next);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const next = await api.matterSecurityGetStatus(matterId);
      applyStatus(next);
      if (next.unlocked) setContents(await api.matterSecurityGetContents(matterId));
      else setContents(null);
      setError('');
    } catch (reason) {
      setContents(null);
      setError(errorText(reason));
    }
  }, [api, applyStatus, matterId]);

  useEffect(() => {
    setStatus(null);
    setContents(null);
    setPreview(null);
    setMergeResult(null);
    setNewPassword('');
    setConfirmPassword('');
    setActionPassword('');
    setExportPassword('');
    setImportPassword('');
    setSelectedArtifacts(new Set());
    void refresh();
  }, [refresh]);

  useEffect(() => {
    const listener = (event: Event) => {
      if ((event as CustomEvent<{ matterId?: string }>).detail?.matterId === matterId) void refresh();
    };
    window.addEventListener(MATTER_SECURITY_CHANGED_EVENT, listener);
    return () => window.removeEventListener(MATTER_SECURITY_CHANGED_EVENT, listener);
  }, [matterId, refresh]);

  const begin = (name: string) => {
    setBusy(name);
    setError('');
    setNotice('');
  };

  const fail = (reason: unknown) => setError(errorText(reason));

  const setProtection = async () => {
    if (newPassword !== confirmPassword) {
      setError('两次输入的口令不一致');
      return;
    }
    begin('protect');
    try {
      const next = await api.matterSecuritySetProtection({ matterId, password: newPassword });
      applyStatus(next);
      setNotice('保护已设置，案件现在处于锁定状态。');
      announceMatterSecurityChange(matterId);
    } catch (reason) { fail(reason); }
    finally {
      setNewPassword('');
      setConfirmPassword('');
      setBusy('');
    }
  };

  const unlock = async () => {
    begin('unlock');
    try {
      const next = await api.matterSecurityUnlock({ matterId, password: actionPassword });
      applyStatus(next);
      setContents(await api.matterSecurityGetContents(matterId));
      setNotice('案件已解锁；重启应用或手动锁定后会再次要求口令。');
      announceMatterSecurityChange(matterId);
    } catch (reason) { fail(reason); }
    finally {
      setActionPassword('');
      setBusy('');
    }
  };

  const lock = async () => {
    begin('lock');
    try {
      const next = await api.matterSecurityLock(matterId);
      applyStatus(next);
      setContents(null);
      setNotice('案件已锁定。');
      announceMatterSecurityChange(matterId);
    } catch (reason) { fail(reason); }
    finally { setBusy(''); }
  };

  const removeProtection = async () => {
    begin('remove');
    try {
      const next = await api.matterSecurityRemoveProtection({ matterId, password: actionPassword });
      applyStatus(next);
      setNotice('已解除案件保护。现有加密工作包仍需原工作包口令打开。');
      announceMatterSecurityChange(matterId);
    } catch (reason) { fail(reason); }
    finally {
      setActionPassword('');
      setBusy('');
    }
  };

  const exportPackage = async () => {
    begin('export');
    try {
      const result = await api.matterSecurityExport({
        matterId,
        password: exportPassword,
        artifactPaths: [...selectedArtifacts],
      });
      setNotice(result.path ? `加密工作包已导出：${result.path}` : '已取消导出。');
    } catch (reason) { fail(reason); }
    finally {
      setExportPassword('');
      setBusy('');
    }
  };

  const previewImport = async () => {
    begin('preview');
    try {
      const result = await api.matterSecurityPreviewImport({ password: importPassword });
      setPreview(result);
      setMergeResult(null);
      setNotice(result ? '预检完成，尚未写入任何导入数据。请核对包含项与冲突。' : '已取消导入。');
    } catch (reason) {
      setPreview(null);
      fail(reason);
    } finally {
      setImportPassword('');
      setBusy('');
    }
  };

  const mergeImport = async () => {
    if (!preview) return;
    begin('merge');
    try {
      const result = await api.matterSecurityMergeImport({ previewId: preview.id });
      setMergeResult(result);
      setNotice('合并完成，双方记录均已保留。重新加载工作台后查看导入内容。');
      onImported?.(result);
    } catch (reason) { fail(reason); }
    finally { setBusy(''); }
  };

  const locked = Boolean(status?.protected && !status.unlocked);
  const canUseMatter = Boolean(status?.unlocked);

  return <section className="space-y-4 text-stone-800 dark:text-slate-200" aria-label="敏感案件保护与离线协作" data-testid="protected-matter-panel">
    <header>
      <h3 className="text-sm font-semibold">敏感案件保护与离线协作</h3>
      <p className="mt-1 text-xs text-stone-500 dark:text-slate-400">口令仅用于主进程校验和加密，不写入页面存储。工作包只包含当前案件，不包含其他案件、全局模型、API Key 或日志。</p>
    </header>
    {error ? <p role="alert" className="rounded-lg bg-rose-50 p-3 text-xs text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">{error}</p> : null}
    {notice ? <p role="status" className="rounded-lg bg-emerald-50 p-3 text-xs text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300">{notice}</p> : null}

    <section className={`${cardClass} space-y-3`} aria-label="案件保护设置">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-medium">保护状态</h4>
        <span className="text-xs text-stone-500 dark:text-slate-400">{status ? status.protected ? locked ? '已保护 · 已锁定' : '已保护 · 已解锁' : '未保护' : '检查中…'}</span>
      </div>
      {status && !status.protected ? <div className="grid gap-2 sm:grid-cols-2">
        <input aria-label="新案件口令" className={inputClass} type="password" autoComplete="new-password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} placeholder="至少 8 个字符" />
        <input aria-label="确认新案件口令" className={inputClass} type="password" autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} placeholder="再次输入口令" />
        <p className="text-xs text-stone-500 dark:text-slate-400 sm:col-span-2">设置后立即锁定。忘记口令将无法解锁本机保护，也无法恢复口令。</p>
        <button type="button" className={`${buttonClass} border-amber-500 text-amber-700 dark:text-amber-300 sm:col-span-2`} disabled={Boolean(busy) || newPassword.length < 8 || !confirmPassword} onClick={() => void setProtection()}>设置保护并锁定</button>
      </div> : null}
      {locked ? <div className="flex flex-wrap gap-2">
        <input aria-label="面板解锁口令" className={`${inputClass} min-w-0 flex-1`} type="password" autoComplete="current-password" value={actionPassword} onChange={(event) => setActionPassword(event.target.value)} placeholder="输入案件口令" />
        <button type="button" className={buttonClass} disabled={Boolean(busy) || !actionPassword} onClick={() => void unlock()}>解锁案件</button>
      </div> : null}
      {status?.protected && status.unlocked ? <div className="space-y-2 border-t border-stone-200 pt-3 dark:border-slate-700">
        <button type="button" className={buttonClass} disabled={Boolean(busy)} onClick={() => void lock()}>立即锁定</button>
        <div className="flex flex-wrap gap-2">
          <input aria-label="解除保护口令" className={`${inputClass} min-w-0 flex-1`} type="password" autoComplete="current-password" value={actionPassword} onChange={(event) => setActionPassword(event.target.value)} placeholder="验证案件口令以解除保护" />
          <button type="button" className={`${buttonClass} text-rose-700 dark:text-rose-300`} disabled={Boolean(busy) || !actionPassword} onClick={() => void removeProtection()}>解除保护</button>
        </div>
      </div> : null}
    </section>

    {canUseMatter ? <section className={`${cardClass} space-y-3`} aria-label="导出加密案件工作包">
      <h4 className="text-sm font-medium">导出 .myagent-matter</h4>
      {contents ? <IncludedCounts counts={contents.counts} /> : <p className="text-xs">正在统计包含项…</p>}
      <div className="space-y-2" aria-label="导出文件选择">
        <p className="text-xs font-medium">证据文件自动包含；产物按选择包含</p>
        {contents?.artifacts.map((artifact) => <label key={`${artifact.kind}-${artifact.path}`} className="flex items-start gap-2 rounded-lg bg-stone-50 p-2 text-xs dark:bg-slate-900">
          <input
            type="checkbox"
            aria-label={`${artifact.kind === 'evidence' ? '包含证据' : '选择产物'} ${artifact.name}`}
            checked={artifact.kind === 'evidence' || selectedArtifacts.has(artifact.path)}
            disabled={artifact.kind === 'evidence'}
            onChange={(event) => {
              const next = new Set(selectedArtifacts);
              if (event.target.checked) next.add(artifact.path); else next.delete(artifact.path);
              setSelectedArtifacts(next);
            }}
          />
          <span className="min-w-0"><span className="block break-all">{artifact.name}</span><span className="text-[10px] text-stone-500 dark:text-slate-400">{artifact.kind === 'evidence' ? '证据 · 自动包含' : '可选产物'}</span></span>
        </label>)}
        {contents && !contents.artifacts.length ? <p className="text-xs text-stone-500 dark:text-slate-400">没有证据文件或可选文件产物。</p> : null}
      </div>
      <div className="flex flex-wrap gap-2">
        <input aria-label="工作包导出口令" className={`${inputClass} min-w-0 flex-1`} type="password" autoComplete="new-password" value={exportPassword} onChange={(event) => setExportPassword(event.target.value)} placeholder="为此工作包单独设置口令" />
        <button type="button" className={`${buttonClass} border-cyan-500 text-cyan-700 dark:text-cyan-300`} disabled={Boolean(busy) || exportPassword.length < 8} onClick={() => void exportPackage()}>导出加密工作包</button>
      </div>
    </section> : null}

    <section className={`${cardClass} space-y-3`} aria-label="导入加密案件工作包">
      <h4 className="text-sm font-medium">导入预检与合并</h4>
      <p className="text-xs text-stone-500 dark:text-slate-400">先解密并验证完整性和包含范围，再显示冲突；此步骤不写入导入数据。</p>
      <div className="flex flex-wrap gap-2">
        <input aria-label="工作包导入口令" className={`${inputClass} min-w-0 flex-1`} type="password" autoComplete="current-password" value={importPassword} onChange={(event) => setImportPassword(event.target.value)} placeholder="输入工作包口令" />
        <button type="button" className={buttonClass} disabled={Boolean(busy) || !importPassword} onClick={() => void previewImport()}>选择工作包并预检</button>
      </div>
      {preview ? <div className="space-y-3 rounded-lg border border-cyan-200 p-3 dark:border-cyan-900" data-testid="matter-import-preview">
        <div><h5 className="text-xs font-semibold">预检：{preview.sourceMatter.title}</h5><p className="mt-1 text-[10px] text-stone-500 dark:text-slate-400">尚未写入 · 目标案件标识 {preview.targetMatterId}</p></div>
        <IncludedCounts counts={preview.counts} />
        {preview.files.length ? <details className="text-xs"><summary className="cursor-pointer">查看 {preview.files.length} 个包含文件</summary><ul className="mt-2 space-y-1">{preview.files.map((file, index) => <li key={`${file.name}-${index}`} className="flex justify-between gap-2"><span className="break-all">{file.kind === 'evidence' ? '证据' : '产物'} · {file.name}</span><span className="shrink-0 text-stone-500">{sizeText(file.size)}</span></li>)}</ul></details> : null}
        <div aria-label="导入冲突列表">
          <h6 className="text-xs font-medium">冲突（{preview.conflicts.length}）</h6>
          {preview.conflicts.length ? <ul className="mt-1 space-y-1">{preview.conflicts.map((conflict) => <li key={conflict.id} className="rounded bg-amber-50 p-2 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-100"><span className="block">{conflict.detail}</span><span className="mt-1 block break-all text-[10px] opacity-75">保留 {conflict.existingId} · 导入为 {conflict.importedId}</span></li>)}</ul> : <p className="mt-1 text-xs text-stone-500 dark:text-slate-400">无标识冲突；仍不会覆盖任何现有会话或任务。</p>}
        </div>
        <ul className="space-y-1 text-[10px] text-stone-500 dark:text-slate-400">{preview.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
        <button type="button" className={`${buttonClass} w-full border-cyan-500 text-cyan-700 dark:text-cyan-300`} disabled={Boolean(busy) || Boolean(mergeResult)} onClick={() => void mergeImport()}>{mergeResult ? '已完成合并' : busy === 'merge' ? '正在合并…' : '确认合并（保留双方）'}</button>
        {mergeResult ? <p className="text-xs text-emerald-700 dark:text-emerald-300">导入案件标识：{mergeResult.matterId}；记录 {mergeResult.conflicts.length} 项冲突。</p> : null}
      </div> : null}
    </section>
  </section>;
};

export default ProtectedMatterPanel;
