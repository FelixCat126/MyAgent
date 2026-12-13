import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { FiAlertTriangle, FiCheck, FiDownload, FiGlobe, FiLock, FiPackage, FiRefreshCw, FiRotateCcw, FiUploadCloud } from 'react-icons/fi';
import { useSettingStore } from '../../store/settingStore';
import type {
  PackCatalogItem,
  PackCatalogResponse,
  PackInstallState,
  PackInstallStatus,
} from '../packs/types';
import type { PackStateResult, ProfessionalPackRendererAPI } from '../packs/api';
import { professionalPackAccess, professionalPackAvailability, type ProfessionalPackAccess } from '../entitlement/packAccess';
import { useLawyerPreferenceStore } from '../entitlement/lawyerPreference';
import { useProfessionalPreferenceStore } from '../entitlement/professionalPreference';
import { BASE_PACK_IDS, isSubscriptionPack, packDisplayName } from '../entitlement/packPolicy';
import {
  entitlementSnapshotForPack,
  useEntitlementStore,
  type ProfessionalPackSnapshots,
} from '../entitlement/store';

export interface PackCatalogLocalPack {
  id: string;
  name: string;
  version: string;
  description: string;
}

export interface PackSubscriptionSlotContext {
  packId: string;
  packName: string;
  installedVersion?: string;
  accessLocked: boolean;
  selectionEnabled: boolean;
  hasInstalled: boolean;
  expanded: boolean;
  toggleExpanded: () => void;
}

export interface PackCatalogCenterProps {
  /** Installed role-pack records are merged into catalog cards instead of rendering a second list. */
  localPacks?: readonly PackCatalogLocalPack[];
  /** Optional host-provided snapshots. When omitted, the entitlement store is used. */
  entitlementSnapshots?: ProfessionalPackSnapshots;
  /** Concise alias for entitlementSnapshots. */
  snapshots?: ProfessionalPackSnapshots;
  /** Primarily useful when snapshots are supplied by a host that is still loading them. */
  entitlementLoaded?: boolean;
  onManageSubscription?: (packId: string) => void;
  /** Optional extra global action buttons in the catalog header (e.g. global Token metrics). */
  headerActions?: React.ReactNode;
  /** Optional per-pack independent subscription/license renderer embedded directly inside each pack card. */
  renderPackSubscription?: (context: PackSubscriptionSlotContext) => React.ReactNode;
}

type PackAction = 'install' | 'update' | 'approve' | 'rollback' | 'pin';
type PackStates = Readonly<Record<string, PackInstallState>>;
type PackMessages = Readonly<Record<string, string>>;
type BusyStates = Readonly<Record<string, PackAction | undefined>>;
type PackCard = Pick<PackCatalogItem, 'packId' | 'name' | 'description'> & { remote?: PackCatalogItem; local?: PackCatalogLocalPack };

const STATUS_LABELS: Record<PackInstallStatus, string> = {
  'not-installed': '未安装',
  checking: '检查中',
  available: '待安装',
  downloading: '下载中',
  verifying: '校验中',
  staging: '准备安装',
  activating: '启用中',
  installed: '已安装',
  'update-available': '有更新',
  'awaiting-permission': '待权限确认',
  failed: '操作失败',
  disabled: '已停用',
  revoked: '已撤回',
};

const STATUS_LABELS_EN: Record<PackInstallStatus, string> = {
  'not-installed': 'Not installed',
  checking: 'Checking',
  available: 'Available',
  downloading: 'Downloading',
  verifying: 'Verifying',
  staging: 'Staging',
  activating: 'Activating',
  installed: 'Installed',
  'update-available': 'Update available',
  'awaiting-permission': 'Permission required',
  failed: 'Failed',
  disabled: 'Disabled',
  revoked: 'Revoked',
};

const ACTION_LABELS: Record<PackAction, string> = {
  install: '安装',
  update: '更新',
  approve: '权限确认',
  rollback: '回滚',
  pin: '固定版本',
};

const PROGRESS_STATUSES = new Set<PackInstallStatus>(['downloading', 'verifying', 'staging', 'activating']);
const INSTALLED_STATUSES = new Set<PackInstallStatus>(['installed', 'update-available', 'awaiting-permission']);
const buttonClass = 'inline-flex min-h-8 max-w-full items-center justify-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs text-stone-700 hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-600 dark:bg-slate-800/60 dark:text-slate-200 dark:hover:bg-slate-700';
const primaryButtonClass = 'inline-flex min-h-8 max-w-full items-center justify-center gap-1.5 rounded-lg border border-cyan-800 bg-cyan-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-cyan-900 disabled:cursor-not-allowed disabled:opacity-45 dark:border-cyan-700 dark:bg-cyan-800 dark:hover:bg-cyan-700';
const inputClass = 'min-w-0 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs text-stone-800 outline-none focus:border-cyan-600 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100';

function errorText(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}

function packApi(): ProfessionalPackRendererAPI {
  return window.electron as unknown as ProfessionalPackRendererAPI;
}

function stateMap(states: PackInstallState[]): PackStates {
  return Object.fromEntries(states.map((state) => [state.packId, state]));
}

function fallbackState(packId: string): PackInstallState {
  return { packId, status: 'not-installed', pinned: false, updatedAt: 0 };
}

function subscriptionCodes(ids: string[]): string[] {
  return ids.filter((id) => id !== 'base'
    && !BASE_PACK_IDS.includes(id as typeof BASE_PACK_IDS[number]));
}

export const PackCatalogCenter: React.FC<PackCatalogCenterProps> = ({
  localPacks = [],
  entitlementSnapshots,
  snapshots: snapshotAlias,
  entitlementLoaded,
  onManageSubscription,
  headerActions,
  renderPackSubscription,
}) => {
  const api = packApi();
  const locale = useSettingStore((state) => state.locale);
  const zh = locale !== 'en';
  const statusLabel = (value: PackInstallStatus) => (zh ? STATUS_LABELS[value] : STATUS_LABELS_EN[value]);
  const storeSnapshot = useEntitlementStore((state) => state.snapshot);
  const storeSnapshots = useEntitlementStore((state) => state.snapshots);
  const storeLoaded = useEntitlementStore((state) => state.loaded);
  const registerPackCodes = useEntitlementStore((state) => state.registerPackCodes);
  const refreshEntitlement = useEntitlementStore((state) => state.refresh);
  const providedSnapshots = entitlementSnapshots ?? snapshotAlias;
  const snapshots = providedSnapshots ?? storeSnapshots;
  const snapshot = providedSnapshots ? providedSnapshots['lawyer-cn'] : storeSnapshot;
  const accessLoaded = entitlementLoaded ?? (providedSnapshots ? true : storeLoaded);
  const lawyerEnabled = useLawyerPreferenceStore((state) => state.autoEnabled);
  const setLawyerEnabled = useLawyerPreferenceStore((state) => state.setAutoEnabled);
  const enabledByPack = useProfessionalPreferenceStore((state) => state.enabledByPack);
  const setPackEnabled = useProfessionalPreferenceStore((state) => state.setPackEnabled);

  const [catalog, setCatalog] = useState<PackCatalogResponse | null>(null);
  const [states, setStates] = useState<PackStates>({});
  const [catalogLoaded, setCatalogLoaded] = useState(false);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [statesLoading, setStatesLoading] = useState(false);
  const [catalogError, setCatalogError] = useState('');
  const [statesError, setStatesError] = useState('');
  const [busy, setBusy] = useState<BusyStates>({});
  const [errors, setErrors] = useState<PackMessages>({});
  const [notices, setNotices] = useState<PackMessages>({});
  const [rollbackVersions, setRollbackVersions] = useState<Record<string, string>>({});
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState('');
  const [importNotice, setImportNotice] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const [feedUrl, setFeedUrl] = useState('');
  const [feedSaving, setFeedSaving] = useState(false);
  const [feedMessage, setFeedMessage] = useState('');
  const [feedError, setFeedError] = useState('');
  const [expandedSubscriptions, setExpandedSubscriptions] = useState<Record<string, boolean>>({});

  const refreshStates = useCallback(async (): Promise<void> => {
    setStatesLoading(true);
    try {
      const response = await api.professionalPackStates();
      if (!response.ok) {
        setStatesError(response.error || '无法读取职业包安装状态');
        return;
      }
      const codes = subscriptionCodes(response.states.map((state) => state.packId));
      registerPackCodes(codes);
      await refreshEntitlement(codes);
      setStates(stateMap(response.states));
      setStatesError('');
    } catch (reason) {
      setStatesError(errorText(reason));
    } finally {
      setStatesLoading(false);
    }
  }, [api, registerPackCodes, refreshEntitlement]);

  const load = useCallback(async (): Promise<void> => {
    setCatalogLoading(true);
    const statesRequest = refreshStates();
    try {
      const response = await api.professionalPackCatalog();
      if (!response.ok) {
        setCatalogError(response.error || '无法读取职业包目录');
        return;
      }
      // Register and fetch before rendering cards: unknown dynamic packs must never fail open.
      const codes = subscriptionCodes(response.catalog.packs.map((pack) => pack.packId));
      registerPackCodes(codes);
      await refreshEntitlement(codes);
      setCatalog(response.catalog);
      setCatalogError('');
    } catch (reason) {
      setCatalogError(errorText(reason));
    } finally {
      setCatalogLoaded(true);
      setCatalogLoading(false);
      await statesRequest;
    }
  }, [api, refreshStates, registerPackCodes, refreshEntitlement]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (typeof api.professionalPackFeedGet !== 'function') return;
    void api.professionalPackFeedGet().then((res) => {
      if (res?.ok) setFeedUrl(res.feedUrl);
    }).catch(() => undefined);
  }, [api]);

  useEffect(() => {
    if (typeof api.onProfessionalPackChanged !== 'function') return undefined;
    return api.onProfessionalPackChanged(() => { void load(); });
  }, [api, load]);

  const localOnly = catalog?.source === 'local';
  const packs = useMemo((): PackCard[] => {
    const remote = catalog?.source === 'local' ? [] : catalog?.packs ?? [];
    const cards: PackCard[] = remote.map((pack) => ({ ...pack, remote: pack }));
    const byId = new Map(cards.map((pack) => [pack.packId, pack]));
    for (const local of localPacks) {
      const existing = byId.get(local.id);
      if (existing) existing.local = local;
      else {
        const card: PackCard = { packId: local.id, name: local.name, description: local.description, local };
        cards.push(card);
        byId.set(local.id, card);
      }
    }
    for (const state of Object.values(states)) {
      if (!state.active || byId.has(state.packId)) continue;
      const name = packDisplayName(state.packId);
      const card: PackCard = {
        packId: state.packId,
        name: name === '职业能力包' ? state.packId : name,
        description: '本机已安装版本，可管理版本固定与回滚。',
      };
      cards.push(card);
      byId.set(state.packId, card);
    }
    return cards;
  }, [catalog, states, localPacks]);

  const importLocal = async (droppedFilePath?: string): Promise<void> => {
    if (importing) return;
    setImporting(true);
    setImportError('');
    setImportNotice('');
    try {
      const result = droppedFilePath
        ? await api.professionalPackImportLocal(droppedFilePath)
        : await api.professionalPackImportLocal();
      if (!result.ok) { setImportError(result.error); return; }
      if (result.canceled) return;
      setImportNotice(zh
        ? '职业包已安装。请在对应卡片中管理“允许新选择”，再到当前对话手动选择使用。'
        : 'Pack installed. Manage "Allow selection" on its card and select it manually in your chat.');
      await load();
    } catch (reason) {
      setImportError(errorText(reason));
    } finally { setImporting(false); }
  };

  const handleDropPack = (event: React.DragEvent<HTMLElement>): void => {
    event.preventDefault();
    setDragOver(false);
    const files = Array.from(event.dataTransfer.files ?? []);
    const candidate = files.find((file) => file.name.toLowerCase().endsWith('.myagentpack')) as (File & { path?: string }) | undefined;
    if (!candidate) {
      setImportError(zh ? '请拖入 .myagentpack 格式的已签名职业包文件' : 'Please drop a signed .myagentpack file');
      return;
    }
    const droppedPath = typeof candidate.path === 'string' && candidate.path ? candidate.path : undefined;
    void importLocal(droppedPath);
  };

  const saveFeedUrl = async (nextUrl: string): Promise<void> => {
    if (typeof api.professionalPackFeedSet !== 'function' || feedSaving) return;
    setFeedSaving(true);
    setFeedError('');
    setFeedMessage('');
    try {
      const result = await api.professionalPackFeedSet(nextUrl);
      if (!result.ok) {
        setFeedError(result.error);
        return;
      }
      setFeedUrl(result.feedUrl);
      setFeedMessage(result.feedUrl
        ? (zh ? '已保存在线更新源并刷新目录。' : 'Online feed URL saved and catalog refreshed.')
        : (zh ? '已清除在线更新源，恢复为本地目录模式。' : 'Online feed URL cleared; switched back to local catalog.'));
      await load();
    } catch (reason) {
      setFeedError(errorText(reason));
    } finally {
      setFeedSaving(false);
    }
  };

  const toggleNewSelection = (
    pack: PackCard,
    enabled: boolean,
    access: ProfessionalPackAccess,
    hasInstalled: boolean,
    unavailable: boolean,
  ): void => {
    const packId = pack.packId;
    setErrors((current) => ({ ...current, [packId]: '' }));
    setNotices((current) => ({ ...current, [packId]: '' }));
    if (enabled && (access.locked || !hasInstalled || unavailable)) {
      const reason = access.locked ? access.detail : !hasInstalled ? '请先完成安装' : '当前安装版本不可用';
      setErrors((current) => ({ ...current, [packId]: `${reason}，暂不能允许新选择` }));
      return;
    }
    if (packId === 'lawyer-cn') setLawyerEnabled(enabled);
    else setPackEnabled(packId, enabled);
    setNotices((current) => ({
      ...current,
      [packId]: enabled
        ? `${pack.name}已允许新选择；请在当前对话中手动选择使用，本页不会自动切换。`
        : `${pack.name}已暂停新选择；当前对话与历史记录保持不变。`,
    }));
  };

  const perform = async (
    pack: PackCard,
    action: PackAction,
    access: ProfessionalPackAccess,
    request: () => Promise<PackStateResult>,
    success: string,
    requiresAccess = true,
  ): Promise<void> => {
    const packId = pack.packId;
    if (busy[packId]) return;
    if (requiresAccess && access.locked) {
      setErrors((current) => ({ ...current, [packId]: `${pack.name}${access.label}，不能${ACTION_LABELS[action]}` }));
      return;
    }
    setBusy((current) => ({ ...current, [packId]: action }));
    setErrors((current) => ({ ...current, [packId]: '' }));
    setNotices((current) => ({ ...current, [packId]: '' }));
    try {
      const response = await request();
      if (!response.ok) {
        setErrors((current) => ({ ...current, [packId]: response.error || `${ACTION_LABELS[action]}失败` }));
        return;
      }
      setStates((current) => ({ ...current, [packId]: response.state }));
      setNotices((current) => ({ ...current, [packId]: success }));
      if (action === 'rollback') setRollbackVersions((current) => ({ ...current, [packId]: '' }));
    } catch (reason) {
      setErrors((current) => ({ ...current, [packId]: errorText(reason) }));
    } finally {
      setBusy((current) => {
        const next = { ...current };
        delete next[packId];
        return next;
      });
    }
  };

  return <section
    className={`min-w-0 space-y-5 rounded-xl transition-colors ${dragOver ? 'ring-2 ring-cyan-500/70 bg-cyan-50/30 dark:bg-cyan-950/20' : ''}`}
    data-testid="pack-catalog-center"
    aria-label={zh ? '职业包目录与安装' : 'Professional pack catalog'}
    onDragOver={(event) => { event.preventDefault(); if (!dragOver) setDragOver(true); }}
    onDragLeave={() => setDragOver(false)}
    onDrop={handleDropPack}
  >
    <header className="flex flex-wrap items-start justify-between gap-x-5 gap-y-4">
      <div className="min-w-0 flex-1 basis-56">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-stone-900 dark:text-slate-100"><FiPackage className="text-cyan-700 dark:text-cyan-400" />{zh ? '职业包目录' : 'Professional Packs'}</h2>
        <p className="mt-2 text-xs leading-5 text-stone-500 dark:text-slate-400">{zh ? '统一管理授权、安装、更新与“允许新选择”。支持将 .myagentpack 拖拽到此区域完成本地热升级。' : 'Manage subscriptions, installs, updates, and selection preferences. Drop a signed .myagentpack here to upgrade locally.'}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {headerActions}
        <button type="button" className={buttonClass} disabled={importing} onClick={() => void importLocal()}><FiDownload />{importing ? (zh ? '正在安装…' : 'Installing…') : (zh ? '安装本地职业包' : 'Import local pack')}</button>
        <button type="button" className={buttonClass} disabled={catalogLoading} onClick={() => void load()}><FiRefreshCw />{catalogLoading ? (zh ? '刷新中…' : 'Refreshing…') : (zh ? '刷新目录' : 'Refresh catalog')}</button>
      </div>
    </header>

    {dragOver ? (
      <div data-testid="pack-dropzone-active" className="flex items-center justify-center gap-2 rounded-xl border-2 border-dashed border-cyan-500 bg-cyan-50/70 px-4 py-6 text-xs font-medium text-cyan-800 dark:bg-cyan-950/30 dark:text-cyan-200">
        <FiUploadCloud size={18} />
        {zh ? '松开鼠标以校验并安装 .myagentpack 职业包' : 'Release to verify and install .myagentpack'}
      </div>
    ) : null}

    {typeof api.professionalPackFeedSet === 'function' ? (
      <details className="rounded-lg border border-stone-200/70 bg-stone-50/60 px-4 py-3 text-xs dark:border-slate-700/70 dark:bg-slate-900/25">
        <summary className="flex cursor-pointer select-none items-center gap-1.5 font-medium text-stone-600 dark:text-slate-300">
          <FiGlobe size={13} />
          {zh ? '在线更新源配置（主程序不发版即可热升级职业包）' : 'Online pack feed settings (hot-upgrade packs without reinstalling app)'}
        </summary>
        <div className="mt-3 space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="url"
              aria-label={zh ? '在线职业包更新源地址' : 'Online pack feed URL'}
              className={`${inputClass} flex-1 basis-56`}
              value={feedUrl}
              onChange={(event) => setFeedUrl(event.target.value)}
              placeholder="https://packs.example.com"
            />
            <button type="button" className={primaryButtonClass} disabled={feedSaving} onClick={() => void saveFeedUrl(feedUrl)}>
              {feedSaving ? (zh ? '保存中…' : 'Saving…') : (zh ? '保存并检查更新' : 'Save & check updates')}
            </button>
            {feedUrl ? (
              <button type="button" className={buttonClass} disabled={feedSaving} onClick={() => void saveFeedUrl('')}>
                {zh ? '清除' : 'Clear'}
              </button>
            ) : null}
          </div>
          {feedError ? <p role="alert" className="text-[11px] text-rose-600 dark:text-rose-300">{feedError}</p> : null}
          {feedMessage ? <p role="status" className="text-[11px] text-emerald-700 dark:text-emerald-300">{feedMessage}</p> : null}
        </div>
      </details>
    ) : null}

    {localOnly ? <div role="status" className="rounded-lg bg-stone-50 px-4 py-4 text-xs leading-5 text-stone-600 dark:bg-slate-900/25 dark:text-slate-300">
      <p className="font-medium">{zh ? '在线职业包目录尚未开放' : 'Online pack catalog is not configured'}</p>
      <p className="mt-1 text-stone-500 dark:text-slate-400">{zh ? '可通过“安装本地职业包”或直接拖入 .myagentpack 文件导入独立职业包，也可在上方配置 HTTPS 在线更新源。' : 'Import signed .myagentpack files via the button or drag-and-drop, or configure an HTTPS feed URL above.'}</p>
    </div> : null}
    {importError ? <p role="alert" className="break-words rounded-lg bg-rose-50 p-4 text-xs leading-5 text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">本地职业包安装失败：{importError}</p> : null}
    {importNotice ? <p role="status" className="break-words rounded-lg bg-emerald-50 p-4 text-xs leading-5 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300">{importNotice}</p> : null}
    {catalogError ? <div role="alert" className="flex min-w-0 flex-wrap items-start justify-between gap-4 rounded-lg border border-rose-200 bg-rose-50 p-4 text-xs text-rose-700 sm:p-5 dark:border-rose-900/70 dark:bg-rose-950/30 dark:text-rose-300">
      <span className="flex min-w-0 flex-1 basis-52 items-start gap-2 break-words leading-5"><FiAlertTriangle className="mt-0.5 shrink-0" /><span className="min-w-0 break-words">目录加载失败：{catalogError}</span></span>
      <button type="button" className={buttonClass} disabled={catalogLoading} onClick={() => void load()}>重试</button>
    </div> : null}
    {statesError ? <div role="alert" className="flex min-w-0 flex-wrap items-start justify-between gap-4 rounded-lg border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800 sm:p-5 dark:border-amber-900/70 dark:bg-amber-950/25 dark:text-amber-200">
      <span className="min-w-0 flex-1 basis-52 break-words leading-5">安装状态读取失败：{statesError}</span>
      <button type="button" className={buttonClass} disabled={statesLoading} onClick={() => void refreshStates()}>重试安装状态</button>
    </div> : null}
    {!catalogLoaded && catalogLoading ? <p role="status" className="rounded-lg bg-stone-50 px-4 py-5 text-xs text-stone-500 dark:bg-slate-900/25 dark:text-slate-400">正在读取职业包目录与安装状态…</p> : null}
    {catalogLoaded && !catalogError && !statesLoading && !statesError && !packs.length ? <p className="rounded-lg bg-stone-50 px-4 py-6 text-center text-xs text-stone-500 dark:bg-slate-900/25 dark:text-slate-400">{localOnly ? '本机尚未安装职业能力包' : '暂无可安装的职业能力包'}</p> : null}

    {packs.length ? <div className="min-w-0 divide-y divide-stone-200/70 rounded-xl bg-stone-50/70 dark:divide-slate-700/70 dark:bg-slate-900/25">
      {packs.map((pack) => {
        const packId = pack.packId;
        const storedState = states[packId];
        const state = storedState ?? fallbackState(packId);
        const remote = pack.remote;
        const hasInstalled = Boolean(state.active) || INSTALLED_STATUSES.has(state.status) || (!storedState && Boolean(pack.local?.version));
        const status = remote?.revoked ? 'revoked' : !storedState && hasInstalled ? 'installed' : state.status;
        const access = professionalPackAccess(packId, entitlementSnapshotForPack({ snapshot, snapshots }, packId), accessLoaded, true);
        const currentBusy = busy[packId];
        const unavailable = remote?.revoked || status === 'disabled' || status === 'revoked';
        const selectionEnabled = professionalPackAvailability(packId, lawyerEnabled, enabledByPack);
        const selectable = hasInstalled && !access.locked && !unavailable && selectionEnabled;
        const localError = errors[packId] || (state.status === 'failed' ? state.error : '');
        const notice = notices[packId];
        const lifecycleDisabled = Boolean(currentBusy) || access.locked || unavailable;
        const showInstall = Boolean(remote) && !hasInstalled && ['not-installed', 'available', 'failed'].includes(state.status);
        const showUpdate = Boolean(remote) && (state.status === 'update-available' || (state.status === 'failed' && hasInstalled));
        const showApprove = Boolean(remote) && state.status === 'awaiting-permission';
        const showPin = hasInstalled && Boolean(remote || storedState);
        const rollbackVersion = (rollbackVersions[packId] ?? '').trim();
        const installedVersion = state.active?.version ?? (hasInstalled ? pack.local?.version : undefined);
        const releaseRequest = { packId, releaseId: remote?.latest.releaseId };
        const subscriptionEligible = isSubscriptionPack(packId);
        const subscriptionExpanded = subscriptionEligible && (expandedSubscriptions[packId] ?? access.locked);
        const toggleSubscriptionExpanded = () => {
          setExpandedSubscriptions((current) => ({ ...current, [packId]: !subscriptionExpanded }));
          onManageSubscription?.(packId);
        };
        return <article key={packId} className="flex min-w-0 flex-col px-4 py-5 sm:px-5" data-testid={`pack-catalog-${packId}`} data-status={status} data-entitlement={access.state} aria-label={pack.name}>
          <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
            <div className="min-w-0 flex-1 basis-52">
              <h3 className="break-words text-sm font-semibold text-stone-900 dark:text-slate-100">{pack.name}</h3>
              <p className="mt-2 break-words text-xs leading-5 text-stone-500 dark:text-slate-400">{pack.description}</p>
            </div>
            <span className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-medium ${status === 'failed' || status === 'revoked' ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/30 dark:text-rose-300' : status === 'awaiting-permission' || status === 'update-available' ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/30 dark:text-amber-300' : 'bg-stone-100 text-stone-600 dark:bg-slate-800 dark:text-slate-300'}`} data-testid={`pack-install-status-${packId}`}>{statusLabel(status)}</span>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2 text-[10px]">
            <span className={`inline-flex items-center gap-1 rounded-md px-2 py-1 ${access.locked ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/30 dark:text-amber-300' : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300'}`} data-testid={`pack-subscription-${packId}`}>{access.locked ? <FiLock /> : <FiCheck />}{access.label}</span>
            {state.pinned ? <span className="rounded-md bg-cyan-50 px-2 py-1 text-cyan-700 dark:bg-cyan-950/30 dark:text-cyan-300">固定版本</span> : null}
            <span className="max-w-full break-all rounded-md bg-stone-50 px-2 py-1 font-mono text-stone-500 dark:bg-slate-900/70 dark:text-slate-400">{installedVersion ? `当前 v${installedVersion}` : remote ? `目录 v${remote.latest.version}` : '尚未安装'}</span>
            {!remote ? <span className="text-stone-500 dark:text-slate-400">本机版本</span> : null}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
            {(renderPackSubscription || onManageSubscription) && subscriptionEligible ? (
              <button
                type="button"
                className="self-start text-left text-[11px] font-medium text-cyan-700 hover:underline dark:text-cyan-300"
                onClick={toggleSubscriptionExpanded}
              >
                {renderPackSubscription
                  ? (subscriptionExpanded ? '收起订阅与许可证' : (access.locked ? '订阅与激活' : '订阅与许可证管理'))
                  : '管理订阅'}
              </button>
            ) : null}
            <label className="inline-flex items-center gap-1.5 text-[11px] text-cyan-700 dark:text-cyan-300"><input type="checkbox" aria-label={`允许新选择${pack.name}`} checked={selectable} disabled={access.locked || !hasInstalled || unavailable} onChange={(event) => toggleNewSelection(pack, event.target.checked, access, hasInstalled, unavailable)} />允许新选择</label>
          </div>
          <p className={`mt-3 break-words text-[11px] leading-5 ${selectable ? 'text-emerald-700 dark:text-emerald-300' : 'text-stone-500 dark:text-slate-400'}`}>
            {access.state === 'loading' ? '正在确认授权与安装状态。'
              : access.locked ? `${access.detail}；${hasInstalled ? '不能用于新选择，本机版本与历史记录仍保留。' : '尚未安装，不能用于新选择。'}`
                : !hasInstalled ? `${access.label}；尚未安装，不能用于新选择。`
                  : unavailable ? '当前安装版本不可用，不能用于新选择；本机版本与历史记录仍保留。'
                    : !selectionEnabled ? '已安装，已暂停新选择；开启后可在当前对话中手动选择使用。'
                      : '已安装并允许新选择；请在当前对话中手动选择使用，本页不会自动切换。'}
          </p>

          {renderPackSubscription && subscriptionEligible && subscriptionExpanded ? (
            <div className="mt-4">
              {renderPackSubscription({
                packId,
                packName: pack.name,
                installedVersion,
                accessLocked: access.locked,
                selectionEnabled,
                hasInstalled,
                expanded: subscriptionExpanded,
                toggleExpanded: toggleSubscriptionExpanded,
              })}
            </div>
          ) : null}

          {PROGRESS_STATUSES.has(state.status) ? <div className="mt-4 flex items-center gap-2 text-[11px] text-cyan-700 dark:text-cyan-300">
            <progress className="h-1.5 min-w-0 flex-1" max={100} value={state.progress ?? 0} aria-label={`${pack.name} 安装进度`} />
            <span>{Math.round(state.progress ?? 0)}%</span>
          </div> : null}
          {showApprove ? <p className="mt-4 rounded-lg bg-amber-50/70 p-4 text-xs leading-5 text-amber-800 dark:bg-amber-950/20 dark:text-amber-200">更新需要权限确认。确认前不会启用新版本。</p> : null}
          {localError ? <p role="alert" className="mt-4 break-words rounded-lg bg-rose-50 p-4 text-xs leading-5 text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">{localError}</p> : null}
          {notice ? <p role="status" className="mt-4 break-words rounded-lg bg-emerald-50 p-4 text-xs leading-5 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300">{notice}</p> : null}

          <div className="space-y-4 pt-4">
            <div className="flex flex-wrap gap-2">
              {showInstall ? <button type="button" className={primaryButtonClass} disabled={lifecycleDisabled} onClick={() => void perform(pack, 'install', access, () => api.professionalPackInstall(releaseRequest), `${pack.name}安装完成；可在本卡管理“允许新选择”，当前对话不会自动切换。`)}><FiDownload />{currentBusy === 'install' ? '安装中…' : access.locked ? '授权有效后安装' : '安装'}</button> : null}
              {showUpdate ? <button type="button" className={primaryButtonClass} disabled={lifecycleDisabled} onClick={() => void perform(pack, 'update', access, () => api.professionalPackUpdate(releaseRequest), `${pack.name}更新完成；当前对话使用不会自动切换。`)}><FiDownload />{currentBusy === 'update' ? '更新中…' : '更新'}</button> : null}
              {showApprove ? <button type="button" className={primaryButtonClass} disabled={lifecycleDisabled} onClick={() => void perform(pack, 'approve', access, () => api.professionalPackApproveUpdate(releaseRequest), `${pack.name}权限已确认，更新已启用。`)}><FiCheck />{currentBusy === 'approve' ? '确认中…' : '确认权限并更新'}</button> : null}
            </div>

            {state.active || showPin ? <details className="border-t border-stone-200/70 pt-4 dark:border-slate-700/70">
              <summary className="cursor-pointer text-xs font-medium text-stone-600 dark:text-slate-300">高级版本管理（固定版本 / 回滚）</summary>
              <div className="mt-3 space-y-3">
                {showPin ? <div>
                  <button type="button" className={buttonClass} disabled={Boolean(currentBusy) || unavailable} onClick={() => void perform(pack, 'pin', access, () => api.professionalPackSetPinned({ packId, pinned: !state.pinned }), state.pinned ? `${pack.name}已取消固定。` : `${pack.name}已固定当前版本。`, false)}><FiLock />{currentBusy === 'pin' ? '处理中…' : state.pinned ? '取消固定' : '固定版本'}</button>
                </div> : null}
                {state.active ? <div className="flex flex-wrap items-center gap-3">
                  <input className={`${inputClass} w-full flex-1 basis-36`} aria-label={`${pack.name} 回滚版本`} value={rollbackVersions[packId] ?? ''} disabled={Boolean(currentBusy)} placeholder="例如 1.0.0" onChange={(event) => setRollbackVersions((current) => ({ ...current, [packId]: event.target.value }))} />
                  <button type="button" className={buttonClass} disabled={Boolean(currentBusy) || unavailable || !rollbackVersion || rollbackVersion === state.active?.version} onClick={() => void perform(pack, 'rollback', access, () => api.professionalPackRollback({ packId, version: rollbackVersion }), `${pack.name}已回滚到 ${rollbackVersion}；其他已安装版本仍保留。`, false)}><FiRotateCcw />{currentBusy === 'rollback' ? '回滚中…' : '回滚'}</button>
                </div> : null}
              </div>
              <p className="mt-3 text-[10px] leading-4 text-stone-500 dark:text-slate-400">仅切换本机已安装的完整版本，不删除历史版本，也不修改任何对话。</p>
            </details> : null}
          </div>
        </article>;
      })}
    </div> : null}
  </section>;
};

export default PackCatalogCenter;
