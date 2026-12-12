import React, { useEffect, useState } from 'react';
import { FiPackage, FiX } from 'react-icons/fi';
import { useI18n } from '../../hooks/useI18n';
import { entitlementSnapshotForPack, useEntitlementStore } from '../entitlement/store';
import { ProfessionalPackWorkspaceHost } from './ProfessionalPackWorkspaceHost';

export interface ProfessionalPackWorkspaceDialogProps {
  packId: string;
  taskId?: string;
  workspaceId?: string;
  onClose: () => void;
}

/** A signed pack workspace exists only for a selected pack or an existing professional task. */
export const ProfessionalPackWorkspaceDialog: React.FC<ProfessionalPackWorkspaceDialogProps> = ({ packId, taskId, workspaceId, onClose }) => {
  const { locale } = useI18n();
  const loaded = useEntitlementStore((state) => state.loaded);
  const snapshot = useEntitlementStore((state) => state.snapshot);
  const snapshots = useEntitlementStore((state) => state.snapshots);
  const registerPackCodes = useEntitlementStore((state) => state.registerPackCodes);
  const refresh = useEntitlementStore((state) => state.refresh);
  const [entitlementError, setEntitlementError] = useState('');

  useEffect(() => {
    registerPackCodes([packId]);
    setEntitlementError('');
    void refresh([packId]).catch((reason) => setEntitlementError(reason instanceof Error ? reason.message : String(reason)));
  }, [packId, registerPackCodes, refresh]);

  useEffect(() => {
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [onClose]);

  const entitlement = entitlementSnapshotForPack({ snapshot, snapshots }, packId);
  const title = locale === 'en' ? 'Professional task' : '职业任务';

  return <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/35 p-5 backdrop-blur-sm" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div role="dialog" aria-modal="true" aria-label={title} className="flex h-[min(760px,88vh)] w-[min(880px,94vw)] min-h-0 flex-col overflow-hidden rounded-2xl border border-stone-300 bg-stone-50 shadow-2xl dark:border-slate-700 dark:bg-slate-900" data-testid="professional-task-workspace-dialog">
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-stone-200 px-4 py-3 dark:border-slate-700">
        <div className="flex min-w-0 items-center gap-2 text-sm font-semibold text-stone-800 dark:text-slate-100"><FiPackage className="shrink-0 text-cyan-700 dark:text-cyan-400" /><span>{title}</span><span className="truncate font-mono text-xs font-normal text-stone-400">{packId}</span></div>
        <button type="button" aria-label={locale === 'en' ? 'Close' : '关闭'} onClick={onClose} className="rounded-lg p-2 text-stone-500 hover:bg-stone-200 dark:text-slate-400 dark:hover:bg-slate-800"><FiX /></button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
        {entitlementError ? <p role="alert" className="mb-3 rounded-lg bg-rose-50 p-3 text-xs text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">{entitlementError}</p> : null}
        <ProfessionalPackWorkspaceHost packId={packId} initialTaskId={taskId} workspaceId={workspaceId} active={!entitlementError && loaded && entitlement?.active === true} />
      </div>
    </div>
  </div>;
};

export default ProfessionalPackWorkspaceDialog;
