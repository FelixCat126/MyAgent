import React, { useEffect, useRef, useState } from 'react';
import { FiCheck, FiChevronDown, FiChevronUp, FiUser, FiUsers } from 'react-icons/fi';
import { useChatStore } from '../store/chatStore';
import { entitlementSnapshotForPack, useEntitlementStore } from '../features/entitlement/store';
import { useLawyerPreferenceStore } from '../features/entitlement/lawyerPreference';
import { useProfessionalPreferenceStore } from '../features/entitlement/professionalPreference';
import { professionalPackAccess, professionalPackAvailability } from '../features/entitlement/packAccess';
import { isSubscriptionPack } from '../features/entitlement/packPolicy';
import { primeRolePackRouting } from '../chat/rolePackContext';

export interface RolePackSelectorProps {
  sessionId: string | null;
  disabled?: boolean;
}

interface PackOption {
  id: string;
  name: string;
  version: string;
  description: string;
}

export const RolePackSelector: React.FC<RolePackSelectorProps> = ({ sessionId, disabled = false }) => {
  const session = useChatStore((state) => state.sessions.find((item) => item.id === sessionId));
  const setSessionRolePacks = useChatStore((state) => state.setSessionRolePacks);
  const [packs, setPacks] = useState<PackOption[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const entitlement = useEntitlementStore((state) => state.snapshot);
  const snapshots = useEntitlementStore((state) => state.snapshots);
  const packSnapshot = (id: string) => entitlementSnapshotForPack({ snapshot: entitlement, snapshots }, id);
  const entitlementLoaded = useEntitlementStore((state) => state.loaded);
  const refreshEntitlement = useEntitlementStore((state) => state.refresh);
  const registerPackCodes = useEntitlementStore((state) => state.registerPackCodes);
  const authorizeRolePack = useEntitlementStore((state) => state.authorizeRolePack);
  useEffect(() => { void refreshEntitlement().catch((reason) => setError(reason instanceof Error ? reason.message : String(reason))); }, [refreshEntitlement]);
  useEffect(() => {
    let mounted = true;
    const load = async () => {
      try {
        const items = await window.electron.rolePacksList();
        if (!mounted) return;
        const officialIds = items.filter((item) => item.source === 'official').map((item) => item.id);
        registerPackCodes(officialIds);
        if (officialIds.length) await refreshEntitlement(officialIds);
        if (!mounted) return;
        primeRolePackRouting(items);
        setPacks(items.map((item) => ({ id: item.id, name: item.manifest.name, version: item.activeVersion, description: item.manifest.description })));
      } catch (reason) { if (mounted) setError(reason instanceof Error ? reason.message : String(reason)); }
    };
    void load();
    const unsubscribe = window.electron.onProfessionalPackChanged(() => { void load(); });
    return () => { mounted = false; unsubscribe(); };
  }, [refreshEntitlement, registerPackCodes]);
  useEffect(() => {
    if (!open) return;
    const pointer = (event: PointerEvent) => { if (!rootRef.current?.contains(event.target as Node)) setOpen(false); };
    const keyboard = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', pointer);
    document.addEventListener('keydown', keyboard);
    return () => { document.removeEventListener('pointerdown', pointer); document.removeEventListener('keydown', keyboard); };
  }, [open]);
  useEffect(() => { setOpen(false); setError(''); }, [sessionId]);
  const activeIds = session?.rolePackIds ?? [];
  const autoEnabled = useLawyerPreferenceStore((state) => state.autoEnabled);
  const enabledByPack = useProfessionalPreferenceStore((state) => state.enabledByPack);
  const rawId = activeIds[0] ?? '';
  const retiredMissing = (rawId === 'researcher' || rawId === 'code-reviewer') && !packs.some((pack) => pack.id === rawId);
  const currentId = retiredMissing ? '' : rawId;
  const currentPack = packs.find((pack) => pack.id === currentId);
  const currentName = currentId ? `${currentPack?.name ?? currentId}${currentPack ? '' : '（未安装）'}` : '通用 Agent';
  const choose = async (id: string) => {
    if (!sessionId || busy) return;
    const access = professionalPackAccess(id, packSnapshot(id), entitlementLoaded, professionalPackAvailability(id, autoEnabled, enabledByPack));
    if (access.locked) { setError(access.detail); return; }
    setBusy(id); setError('');
    try {
      const result = await authorizeRolePack(id);
      if (!result.ok) { setError(result.error || '当前职业包未授权'); return; }
      setSessionRolePacks(sessionId, id ? [id] : []);
      setOpen(false);
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setBusy(''); }
  };
  const currentAccess = currentId ? professionalPackAccess(currentId, packSnapshot(currentId), entitlementLoaded, professionalPackAvailability(currentId, autoEnabled, enabledByPack)) : undefined;
  const compactName = !currentId ? '通用' : currentPack?.name ?? currentId;
  const CurrentIcon = currentId ? FiUsers : FiUser;
  const statusTone = currentAccess?.state === 'loading' || currentAccess?.state === 'disabled' ? 'bg-stone-400' : currentAccess?.locked ? 'bg-amber-500' : 'bg-emerald-500';
  return (
    <div ref={rootRef} className="relative inline-flex shrink-0 items-center" data-testid="role-pack-selector">
      <button type="button" aria-label="对话角色包" aria-haspopup="menu" aria-expanded={open} title={error || `${currentName}${currentAccess ? ` · ${currentAccess.label}` : ''}；点击切换职业能力`} className={`inline-flex h-7 items-center gap-1 rounded-md px-1.5 text-xs text-stone-600 hover:bg-stone-200/70 dark:text-slate-300 dark:hover:bg-slate-800 ${open ? 'bg-stone-100 dark:bg-slate-800' : ''}`} disabled={disabled || !sessionId || Boolean(busy)} onClick={() => setOpen((value) => !value)}>
        <span className="relative inline-flex items-center"><CurrentIcon size={13} aria-hidden />{currentAccess ? <span aria-label={currentAccess.label} title={`${currentName}：${currentAccess.label}`} data-testid={currentId === 'lawyer-cn' ? 'lawyer-entitlement-badge' : 'role-status-dot'} className={`absolute -right-1 -top-1 h-1.5 w-1.5 rounded-full ring-2 ring-white dark:ring-slate-900 ${statusTone}`} /> : null}</span>
        <span>{busy ? '验证中…' : compactName}</span>{open ? <FiChevronUp size={11} /> : <FiChevronDown size={11} />}
      </button>
      {open ? <div role="menu" aria-label="职业能力选择" className="absolute bottom-full left-0 z-50 mb-2 w-[310px] overflow-hidden rounded-xl border border-stone-200 bg-white text-stone-800 shadow-xl dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
        <div className="flex items-center justify-between border-b border-stone-100 px-3 py-2 dark:border-slate-800"><span className="text-xs font-medium">选择职业能力</span><span className="text-[10px] text-stone-400">仅当前对话</span></div>
        <div className="max-h-[360px] space-y-1 overflow-y-auto p-1.5">
          <button type="button" role="menuitemradio" aria-checked={!currentId} data-testid="role-option-general" className="flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left hover:bg-stone-100 dark:hover:bg-slate-800" onClick={() => void choose('')}>
            <FiUser className="mt-0.5 shrink-0 text-stone-400" /><span className="min-w-0 flex-1"><span className="flex items-center justify-between gap-2 text-xs font-medium">通用 Agent<span className="text-[10px] font-normal text-emerald-600 dark:text-emerald-300">基础版包含</span></span><span className="mt-0.5 block text-[11px] text-stone-500 dark:text-slate-400">通用对话、研究、文档与自动化</span></span>{!currentId ? <FiCheck className="mt-0.5 text-cyan-600" /> : null}
          </button>
          {packs.map((pack) => {
            const access = professionalPackAccess(pack.id, packSnapshot(pack.id), entitlementLoaded, professionalPackAvailability(pack.id, autoEnabled, enabledByPack));
            const selected = currentId === pack.id;
            return <button key={pack.id} type="button" role="menuitemradio" aria-checked={selected} data-testid={`role-option-${pack.id}`} disabled={access.locked || Boolean(busy)} title={access.detail} className="flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left hover:bg-stone-100 disabled:cursor-not-allowed disabled:opacity-50 dark:hover:bg-slate-800" onClick={() => void choose(pack.id)}>
              <FiUsers className="mt-0.5 shrink-0 text-stone-400" /><span className="min-w-0 flex-1"><span className="flex items-center justify-between gap-2 text-xs font-medium"><span className="truncate">{pack.name}</span><span className={`shrink-0 text-[10px] font-normal ${access.locked ? 'text-amber-600 dark:text-amber-300' : 'text-emerald-600 dark:text-emerald-300'}`}>{access.label}</span></span><span className="mt-0.5 line-clamp-2 block text-[11px] leading-4 text-stone-500 dark:text-slate-400">{pack.description}</span><span className="mt-0.5 block font-mono text-[10px] text-stone-400">v{pack.version}</span></span>{selected ? <FiCheck className="mt-0.5 text-cyan-600" /> : null}
            </button>;
          })}
        </div>
        {error ? <p role="alert" className="mx-2 mb-1 rounded-lg bg-amber-50 p-2 text-[11px] text-amber-700 dark:bg-amber-950/30 dark:text-amber-300">{error}</p> : null}
        <button type="button" className="w-full border-t border-stone-100 px-3 py-2 text-left text-[11px] text-cyan-700 dark:border-slate-800 dark:text-cyan-300" onClick={() => { setOpen(false); window.dispatchEvent(new CustomEvent('myagent-open-agent-tab', { detail: { tab: 'entitlement' } })); }}>安装职业包</button>
        {currentId && currentPack && isSubscriptionPack(currentId) ? <button type="button" className="w-full border-t border-stone-100 px-3 py-2 text-left text-[11px] text-cyan-700 dark:border-slate-800 dark:text-cyan-300" onClick={() => { setOpen(false); window.dispatchEvent(new CustomEvent('myagent-open-agent-tab', { detail: { tab: 'signed-pack', packId: currentId } })); }}>打开当前职业任务</button> : null}
      </div> : null}
    </div>
  );
};
