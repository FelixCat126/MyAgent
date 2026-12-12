import React, { useCallback, useEffect, useState } from 'react';
import { LawyerSubscriptionPanel } from './LawyerSubscriptionPanel';
import { professionalPackAvailability } from './packAccess';
import { entitlementSnapshotForPack, useEntitlementStore } from './store';
import { packDisplayName, type SubscriptionPackId } from './packPolicy';
import { useLawyerPreferenceStore } from './lawyerPreference';
import { useProfessionalPreferenceStore } from './professionalPreference';
import { PackCatalogCenter, type PackCatalogLocalPack } from '../packCatalog';

export const EntitlementCenter: React.FC = () => {
  const { snapshot, snapshots, mode, serviceConfigured, refresh } = useEntitlementStore();
  const [licenseText, setLicenseText] = useState('');
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [packList, setPackList] = useState<PackCatalogLocalPack[]>([]);
  const [installationLoaded, setInstallationLoaded] = useState(false);
  const [subscriptionPackId, setSubscriptionPackId] = useState<SubscriptionPackId>('lawyer-cn');
  const autoEnabled = useLawyerPreferenceStore((state) => state.autoEnabled);
  const enabledByPack = useProfessionalPreferenceStore((state) => state.enabledByPack);
  useEffect(() => { void refresh().catch((reason) => setError(reason instanceof Error ? reason.message : String(reason))); }, [refresh]);
  const loadPacks = useCallback(async () => {
    const packs = await window.electron.rolePacksList();
    const ids = packs.filter((pack) => pack.source === 'official').map((pack) => pack.id);
    if (ids.length) await refresh(ids);
    setPackList(packs.map((pack) => ({ id: pack.id, name: pack.manifest.name, version: pack.activeVersion, description: pack.manifest.description })));
    setInstallationLoaded(true);
  }, [refresh]);
  useEffect(() => {
    const reload = () => { void loadPacks().catch((reason) => setError(reason instanceof Error ? reason.message : String(reason))); };
    reload();
    return window.electron.onProfessionalPackChanged(reload);
  }, [loadPacks]);
  useEffect(() => { setLicenseText(''); setError(''); setNotice(''); }, [subscriptionPackId]);
  const packSnapshot = (id: string) => entitlementSnapshotForPack({ snapshot, snapshots }, id);
  const run = async (key: string, action: () => Promise<void>) => {
    setBusy(key); setError(''); setNotice('');
    try { await action(); } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setBusy(''); }
  };
  const activate = () => run('activate', async () => {
    if (!licenseText.trim()) { setError('请输入激活码或服务器签发的许可证 JSON'); return; }
    const result = await window.electron.entitlementActivate(licenseText.trim(), subscriptionPackId);
    await refresh();
    if (result.active) {
      const selectionEnabled = professionalPackAvailability(subscriptionPackId, autoEnabled, enabledByPack);
      setNotice(selectionEnabled
        ? `${packDisplayName(subscriptionPackId)}授权有效；请确认安装状态，并在当前对话中手动选择使用`
        : `${packDisplayName(subscriptionPackId)}授权有效；已保留暂停新选择偏好`);
      setLicenseText('');
    } else setError(result.message || '许可证激活失败');
  });
  const refreshOnline = () => run('refresh', async () => {
    // A failed refresh keeps the last locally valid snapshot, including active=true.
    // Only a newly recorded online-validation timestamp confirms this operation succeeded.
    const previousValidatedAt = packSnapshot(subscriptionPackId)?.lastOnlineValidatedAt;
    const result = await window.electron.entitlementRefresh(subscriptionPackId);
    await refresh();
    const validatedAt = result.lastOnlineValidatedAt;
    const confirmed = typeof validatedAt === 'number'
      && (previousValidatedAt === undefined || validatedAt > previousValidatedAt);
    if (!confirmed) {
      setError(`在线核验未完成：${result.message || '授权服务未确认本次核验'}。当前仍显示本机保存的授权状态`);
      return;
    }
    setNotice(result.active
      ? `${packDisplayName(subscriptionPackId)}已完成在线核验：授权有效`
      : `${packDisplayName(subscriptionPackId)}已完成在线核验：${result.message || '当前授权不可用'}`);
  });
  const portal = () => run('portal', async () => {
    const result = await window.electron.entitlementPortal();
    if (!result.ok) setError(result.error || '无法打开订阅门户');
  });
  const clear = () => run('clear', async () => {
    await window.electron.entitlementClear();
    await refresh();
    setNotice('已移除本机全部许可证；历史案件、会话和生成文件均未删除');
  });
  const selectedPack = packList.find((pack) => pack.id === subscriptionPackId);
  const selectedSnapshot = packSnapshot(subscriptionPackId);
  const needsActivation = !selectedSnapshot?.active;
  return <section className="min-w-0 space-y-6" data-testid="entitlement-center" aria-label="职业能力配置">
    <PackCatalogCenter localPacks={packList} onManageSubscription={setSubscriptionPackId} />

    <details open={needsActivation} className="rounded-xl border border-stone-200/80 bg-stone-50/70 p-4 dark:border-slate-700/70 dark:bg-slate-900/25">
      <summary className="cursor-pointer select-none text-xs font-medium text-stone-700 dark:text-slate-200">
        {packDisplayName(subscriptionPackId)} · 许可证与订阅管理（{selectedSnapshot?.active ? '已激活' : '待激活'}）
      </summary>
      <div className="mt-4">
        <LawyerSubscriptionPanel packId={subscriptionPackId} packName={packDisplayName(subscriptionPackId)} snapshot={selectedSnapshot} mode={mode} serviceConfigured={serviceConfigured} packVersion={selectedPack?.version ?? ''} installationLoaded={installationLoaded} packSelectable={Boolean(selectedPack) && professionalPackAvailability(subscriptionPackId, autoEnabled, enabledByPack)} busy={busy} licenseText={licenseText} onLicenseText={setLicenseText} onActivate={() => void activate()} onRefresh={() => void refreshOnline()} onPortal={() => void portal()} onClear={() => void clear()} onOpenUsage={() => window.dispatchEvent(new CustomEvent('myagent-open-metrics'))} />
      </div>
    </details>
    {error ? <p role="alert" className="break-words rounded-lg bg-rose-50 p-4 text-xs leading-5 text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">{error}</p> : null}
    {notice ? <p role="status" className="break-words rounded-lg bg-emerald-50 p-4 text-xs leading-5 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300">{notice}</p> : null}
    <p className="text-[11px] leading-5 text-stone-500 dark:text-slate-400">通用基础版始终可用。暂停新选择或授权到期仅停止新的职业工作；历史会话、案件材料、已生成文书和通用对话始终可查看、下载和导出，续期后按原任务检查点恢复。</p>
  </section>;
};
