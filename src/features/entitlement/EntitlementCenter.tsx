import React, { useCallback, useEffect, useState } from 'react';
import { FiBarChart2 } from 'react-icons/fi';
import { useSettingStore } from '../../store/settingStore';
import { PackSubscriptionPanel } from './LawyerSubscriptionPanel';
import { professionalPackAvailability } from './packAccess';
import { entitlementSnapshotForPack, useEntitlementStore } from './store';
import { packDisplayName, type SubscriptionPackId } from './packPolicy';
import { useLawyerPreferenceStore } from './lawyerPreference';
import { useProfessionalPreferenceStore } from './professionalPreference';
import { PackCatalogCenter, type PackCatalogLocalPack, type PackSubscriptionSlotContext } from '../packCatalog';

const headerButtonClass = 'inline-flex min-h-8 max-w-full items-center justify-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs text-stone-700 hover:bg-stone-50 dark:border-slate-600 dark:bg-slate-800/60 dark:text-slate-200 dark:hover:bg-slate-700';

interface PackActionFeedback {
  licenseText: string;
  busy: string;
  error: string;
  notice: string;
}

const EMPTY_FEEDBACK: PackActionFeedback = {
  licenseText: '',
  busy: '',
  error: '',
  notice: '',
};

export const EntitlementCenter: React.FC = () => {
  const locale = useSettingStore((state) => state.locale);
  const zh = locale !== 'en';
  const { snapshot, snapshots, mode, serviceConfigured, refresh } = useEntitlementStore();
  const [globalError, setGlobalError] = useState('');
  const [feedbackByPack, setFeedbackByPack] = useState<Record<string, PackActionFeedback>>({});
  const [packList, setPackList] = useState<PackCatalogLocalPack[]>([]);
  const [installationLoaded, setInstallationLoaded] = useState(false);
  const autoEnabled = useLawyerPreferenceStore((state) => state.autoEnabled);
  const enabledByPack = useProfessionalPreferenceStore((state) => state.enabledByPack);

  useEffect(() => {
    void refresh().catch((reason) => setGlobalError(reason instanceof Error ? reason.message : String(reason)));
  }, [refresh]);

  const loadPacks = useCallback(async () => {
    const packs = await window.electron.rolePacksList();
    const ids = packs.filter((pack) => pack.source === 'official').map((pack) => pack.id);
    if (ids.length) await refresh(ids);
    setPackList(packs.map((pack) => ({
      id: pack.id,
      name: pack.manifest.name,
      version: pack.activeVersion,
      description: pack.manifest.description,
    })));
    setInstallationLoaded(true);
  }, [refresh]);

  useEffect(() => {
    const reload = () => {
      void loadPacks().catch((reason) => setGlobalError(reason instanceof Error ? reason.message : String(reason)));
    };
    reload();
    return window.electron.onProfessionalPackChanged(reload);
  }, [loadPacks]);

  const packSnapshot = (id: string) => entitlementSnapshotForPack({ snapshot, snapshots }, id);
  const feedbackFor = (id: string): PackActionFeedback => feedbackByPack[id] ?? EMPTY_FEEDBACK;
  const patchFeedback = (id: string, patch: Partial<PackActionFeedback>) => {
    setFeedbackByPack((current) => ({
      ...current,
      [id]: { ...(current[id] ?? EMPTY_FEEDBACK), ...patch },
    }));
  };

  const runForPack = async (packId: string, key: string, action: () => Promise<void>) => {
    patchFeedback(packId, { busy: key, error: '', notice: '' });
    try {
      await action();
    } catch (reason) {
      patchFeedback(packId, { error: reason instanceof Error ? reason.message : String(reason) });
    } finally {
      patchFeedback(packId, { busy: '' });
    }
  };

  const activateForPack = (packId: SubscriptionPackId, displayName: string) => runForPack(packId, 'activate', async () => {
    const licenseText = feedbackFor(packId).licenseText.trim();
    if (!licenseText) {
      patchFeedback(packId, { error: '请输入激活码或服务器签发的许可证 JSON' });
      return;
    }
    const result = await window.electron.entitlementActivate(licenseText, packId);
    await refresh([packId]);
    if (result.active) {
      const selectionEnabled = professionalPackAvailability(packId, autoEnabled, enabledByPack);
      patchFeedback(packId, {
        notice: selectionEnabled
          ? `${displayName}授权有效；请确认安装状态，并在当前对话中手动选择使用`
          : `${displayName}授权有效；已保留暂停新选择偏好`,
        licenseText: '',
      });
    } else {
      patchFeedback(packId, { error: result.message || '许可证激活失败' });
    }
  });

  const refreshOnlineForPack = (packId: SubscriptionPackId, displayName: string) => runForPack(packId, 'refresh', async () => {
    // A failed refresh keeps the last locally valid snapshot, including active=true.
    // Only a newly recorded online-validation timestamp confirms this operation succeeded.
    const previousValidatedAt = packSnapshot(packId)?.lastOnlineValidatedAt;
    const result = await window.electron.entitlementRefresh(packId);
    await refresh([packId]);
    const validatedAt = result.lastOnlineValidatedAt;
    const confirmed = typeof validatedAt === 'number'
      && (previousValidatedAt === undefined || validatedAt > previousValidatedAt);
    if (!confirmed) {
      patchFeedback(packId, {
        error: `在线核验未完成：${result.message || '授权服务未确认本次核验'}。当前仍显示本机保存的授权状态`,
      });
      return;
    }
    patchFeedback(packId, {
      notice: result.active
        ? `${displayName}已完成在线核验：授权有效`
        : `${displayName}已完成在线核验：${result.message || '当前授权不可用'}`,
    });
  });

  const portalForPack = (packId: SubscriptionPackId) => runForPack(packId, 'portal', async () => {
    const result = await window.electron.entitlementPortal();
    if (!result.ok) patchFeedback(packId, { error: result.error || '无法打开订阅门户' });
  });

  const clearForPack = (packId: SubscriptionPackId) => runForPack(packId, 'clear', async () => {
    await window.electron.entitlementClear();
    await refresh();
    patchFeedback(packId, { notice: '已移除本机全部许可证；历史案件、会话和生成文件均未删除' });
  });

  const renderPackSubscription = (context: PackSubscriptionSlotContext) => {
    const packId = context.packId;
    const displayName = context.packName || packDisplayName(packId);
    const localPack = packList.find((item) => item.id === packId);
    const version = context.installedVersion ?? localPack?.version ?? '';
    const feedback = feedbackFor(packId);
    return (
      <PackSubscriptionPanel
        packId={packId}
        packName={displayName}
        snapshot={packSnapshot(packId)}
        mode={mode}
        serviceConfigured={serviceConfigured}
        packVersion={version}
        installationLoaded={installationLoaded}
        packSelectable={Boolean(version) && professionalPackAvailability(packId, autoEnabled, enabledByPack)}
        busy={feedback.busy}
        licenseText={feedback.licenseText}
        error={feedback.error}
        notice={feedback.notice}
        onLicenseText={(value) => patchFeedback(packId, { licenseText: value })}
        onActivate={() => void activateForPack(packId, displayName)}
        onRefresh={() => void refreshOnlineForPack(packId, displayName)}
        onPortal={() => void portalForPack(packId)}
        onClear={() => void clearForPack(packId)}
      />
    );
  };

  return (
    <section className="min-w-0 space-y-5" data-testid="entitlement-center" aria-label={zh ? '职业能力配置' : 'Professional capabilities'}>
      <PackCatalogCenter
        localPacks={packList}
        headerActions={(
          <button
            type="button"
            className={headerButtonClass}
            title={zh ? '查看整个应用的全部大模型请求、累计 Token 用量与估算费用（非单个职业包统计）' : 'View global LLM requests, cumulative tokens, and estimated costs across the app'}
            onClick={() => window.dispatchEvent(new CustomEvent('myagent-open-metrics'))}
          >
            <FiBarChart2 />
            {zh ? '全局模型与 Token 计量' : 'Global Model & Token Metrics'}
          </button>
        )}
        renderPackSubscription={renderPackSubscription}
      />

      {globalError ? (
        <p role="alert" className="break-words rounded-lg bg-rose-50 p-4 text-xs leading-5 text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">
          {globalError}
        </p>
      ) : null}

      <p className="text-[11px] leading-5 text-stone-500 dark:text-slate-400">
        {zh
          ? '各职业包的订阅授权、安装版本与启用开关完全独立管理。通用基础版始终可用；单个职业包暂停新选择或授权到期仅停止该职业包的新任务，历史会话、案件材料、已生成文书和通用对话始终可查看、下载和导出。'
          : 'Each professional pack manages its own subscription, installed version, and selection switch independently. The general base edition always remains available, and historical sessions or generated files are never deleted.'}
      </p>
    </section>
  );
};
