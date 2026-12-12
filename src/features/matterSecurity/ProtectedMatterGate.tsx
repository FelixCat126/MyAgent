import React, { useCallback, useEffect, useRef, useState } from 'react';
import { announceMatterSecurityChange, defaultMatterSecurityApi, MATTER_SECURITY_CHANGED_EVENT } from './api';
import type { MatterProtectionStatus, MatterSecurityAPI } from './types';

export interface ProtectedMatterGateProps {
  matterId: string;
  api?: MatterSecurityAPI;
  children: React.ReactNode;
  onStatusChange?: (status: MatterProtectionStatus) => void;
}

function message(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}

/** Fail-closed gate: protected matter children are never mounted while locked or status is unavailable. */
export const ProtectedMatterGate: React.FC<ProtectedMatterGateProps> = ({
  matterId,
  api: providedApi,
  children,
  onStatusChange,
}) => {
  const api = useRef(providedApi ?? defaultMatterSecurityApi()).current;
  const statusCallback = useRef(onStatusChange);
  statusCallback.current = onStatusChange;
  const [status, setStatus] = useState<MatterProtectionStatus | null>(null);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const next = await api.matterSecurityGetStatus(matterId);
      setStatus(next);
      setError('');
      statusCallback.current?.(next);
    } catch (reason) {
      setStatus(null);
      setError(message(reason));
    }
  }, [api, matterId]);

  useEffect(() => {
    setStatus(null);
    setPassword('');
    setError('');
    void refresh();
  }, [refresh]);

  useEffect(() => {
    const listener = (event: Event) => {
      if ((event as CustomEvent<{ matterId?: string }>).detail?.matterId === matterId) void refresh();
    };
    window.addEventListener(MATTER_SECURITY_CHANGED_EVENT, listener);
    return () => window.removeEventListener(MATTER_SECURITY_CHANGED_EVENT, listener);
  }, [matterId, refresh]);

  const unlock = async () => {
    setBusy(true);
    setError('');
    try {
      const next = await api.matterSecurityUnlock({ matterId, password });
      setStatus(next);
      statusCallback.current?.(next);
      announceMatterSecurityChange(matterId);
    } catch (reason) {
      setError(message(reason));
    } finally {
      setPassword('');
      setBusy(false);
    }
  };

  const lock = async () => {
    setBusy(true);
    setError('');
    try {
      const next = await api.matterSecurityLock(matterId);
      setStatus(next);
      statusCallback.current?.(next);
      announceMatterSecurityChange(matterId);
    } catch (reason) {
      setError(message(reason));
    } finally {
      setBusy(false);
    }
  };

  if (status?.protected && status.unlocked) {
    return <div className="space-y-3" data-testid="protected-matter-gate">
      <div className="flex justify-end">
        <button type="button" className="rounded-lg border border-amber-300 px-3 py-1.5 text-xs text-amber-800 hover:bg-amber-50 disabled:opacity-40 dark:border-amber-700 dark:text-amber-200 dark:hover:bg-amber-950/30" disabled={busy} onClick={() => void lock()}>锁定案件</button>
      </div>
      {children}
    </div>;
  }

  if (status && !status.protected) return <>{children}</>;

  return <section className="rounded-xl border border-amber-200 bg-amber-50/70 p-6 text-amber-950 dark:border-amber-800 dark:bg-amber-950/20 dark:text-amber-100" aria-label="受保护案件锁定门" data-testid="protected-matter-locked">
    <h3 className="text-sm font-semibold">案件已保护</h3>
    <p className="mt-2 text-xs opacity-80">验证口令后，本次应用运行期间才可查看、导出或修改该案件。口令不会保存到 renderer 或磁盘。</p>
    {status === null && !error ? <p className="mt-4 text-xs" role="status">正在检查案件保护状态…</p> : null}
    {error ? <p role="alert" className="mt-3 rounded-lg bg-rose-100 p-2 text-xs text-rose-800 dark:bg-rose-950/50 dark:text-rose-200">{error}</p> : null}
    {status?.protected || error ? <div className="mt-4 flex flex-wrap gap-2">
      {status?.protected ? <input
        aria-label="案件解锁口令"
        className="min-w-0 flex-1 rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-amber-500 focus:outline-none dark:border-amber-700 dark:bg-slate-900 dark:text-slate-100"
        type="password"
        autoComplete="current-password"
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        onKeyDown={(event) => { if (event.key === 'Enter' && password) void unlock(); }}
        placeholder="输入案件口令"
      /> : null}
      {status?.protected ? <button type="button" className="rounded-lg bg-amber-600 px-4 py-2 text-xs font-medium text-white hover:bg-amber-700 disabled:opacity-40" disabled={busy || !password} onClick={() => void unlock()}>解锁案件</button> : null}
      {!status ? <button type="button" className="rounded-lg border border-amber-300 px-3 py-2 text-xs dark:border-amber-700" onClick={() => void refresh()}>重试</button> : null}
    </div> : null}
  </section>;
};

export default ProtectedMatterGate;
