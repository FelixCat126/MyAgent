import React, { useState } from 'react';
import { FiFolder, FiFile, FiPlay, FiX } from 'react-icons/fi';
import { useChatStore } from '../../store/chatStore';
import type { FileInfo } from '../../types/message';
import type { LegalIntakeRejectedSource } from './types';

const buttonClass = 'inline-flex items-center justify-center gap-1.5 rounded-lg border border-stone-300 px-3 py-2 text-xs hover:bg-stone-100 disabled:opacity-45 dark:border-slate-600 dark:hover:bg-slate-800';

export const LegalIntakeInbox: React.FC<{
  matterId: string;
  matterName: string;
  onStarted: (taskId: string) => void;
  onClose: () => void;
}> = ({ matterId, matterName, onStarted, onClose }) => {
  const [files, setFiles] = useState<FileInfo[]>([]);
  const [rejected, setRejected] = useState<LegalIntakeRejectedSource[]>([]);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const choose = async (directory: boolean) => {
    setBusy(directory ? 'directory' : 'files'); setError('');
    try {
      const result = await window.electron.legalIntakeChooseMaterials({ directory });
      if (!result.ok) { setError(result.error || '无法选择材料'); return; }
      if (!result.canceled) {
        setFiles((current) => [...current, ...(result.files ?? []).filter((file) => !current.some((item) => item.path === file.path))]);
        setRejected((current) => [...current, ...(result.rejected ?? [])]);
      }
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setBusy(''); }
  };
  const start = async () => {
    if (!files.length) return;
    setBusy('start'); setError('');
    try {
      const sessions = useChatStore.getState().sessions;
      const sessionId = sessions.find((session) => session.workspaceId === matterId)?.id ?? useChatStore.getState().createSession(null, matterId);
      const result = await window.electron.legalIntakeRun({
        sessionId,
        userMessageId: `inbox-${crypto.randomUUID()}`,
        text: `批量整理 ${files.length} 份材料`,
        files,
        urls: [],
        workspaceId: matterId,
        matterName,
      });
      if (!result.ok || !result.taskId) { setError(result.error || '材料受理未能启动'); return; }
      onStarted(result.taskId);
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setBusy(''); }
  };
  return <section className="space-y-3 rounded-xl border border-cyan-200 bg-cyan-50/40 p-3 dark:border-cyan-900 dark:bg-cyan-950/20" aria-label="批量材料收件箱">
    <div className="flex items-start justify-between gap-3"><div><h3 className="text-sm font-medium">批量材料收件箱</h3><p className="mt-1 text-xs text-stone-500 dark:text-slate-400">原件只读；自动分类、去重和编号在交付副本中完成。</p></div><button type="button" aria-label="关闭收件箱" className="p-1 text-stone-400" onClick={onClose}><FiX /></button></div>
    <div className="flex flex-wrap gap-2"><button type="button" className={buttonClass} disabled={Boolean(busy)} onClick={() => void choose(false)}><FiFile />选择文件</button><button type="button" className={buttonClass} disabled={Boolean(busy)} onClick={() => void choose(true)}><FiFolder />选择整个文件夹</button></div>
    {files.length ? <div className="rounded-lg bg-white/70 p-2 text-xs dark:bg-slate-900/50"><p className="font-medium">待整理 {files.length} 份材料</p><ul className="mt-1 space-y-1 text-stone-500 dark:text-slate-400">{files.slice(0, 5).map((file) => <li key={file.path} className="truncate">{file.name}</li>)}{files.length > 5 ? <li>另有 {files.length - 5} 份…</li> : null}</ul><button type="button" className={`${buttonClass} mt-3 border-cyan-500 text-cyan-700 dark:text-cyan-300`} disabled={Boolean(busy)} onClick={() => void start()}><FiPlay />{busy === 'start' ? '正在启动…' : '开始自动整理'}</button></div> : null}
    {rejected.length ? <p className="text-xs text-amber-700 dark:text-amber-300">{rejected.length} 份文件未加入：{rejected[0].error}{rejected.length > 1 ? ' 等' : ''}</p> : null}
    {error ? <p role="alert" className="text-xs text-rose-600 dark:text-rose-300">{error}</p> : null}
  </section>;
};
