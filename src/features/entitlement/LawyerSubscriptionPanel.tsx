import React, { useState } from 'react';
import { FiCheckCircle, FiCreditCard, FiExternalLink, FiFileText, FiLock, FiRefreshCw, FiTrash2 } from 'react-icons/fi';
import { useSettingStore } from '../../store/settingStore';
import type { EntitlementMode, EntitlementSnapshot, SubscriptionPlan } from './types';

const planLabels: Record<SubscriptionPlan, string> = {
  monthly: '按月订阅',
  yearly: '按年订阅',
  perpetual: '永久授权',
  trial: '试用授权',
};
const planLabelsEn: Record<SubscriptionPlan, string> = {
  monthly: 'Monthly subscription',
  yearly: 'Yearly subscription',
  perpetual: 'Perpetual license',
  trial: 'Trial license',
};
const inputClass = 'min-w-0 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100';
const buttonClass = 'inline-flex min-h-8 max-w-full items-center justify-center gap-1.5 rounded-lg border border-stone-300 px-3 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-800/60 dark:text-slate-300 dark:hover:bg-slate-700 disabled:opacity-45';
const primaryButtonClass = 'inline-flex min-h-8 max-w-full items-center justify-center gap-1.5 rounded-lg border border-cyan-700 bg-cyan-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-cyan-800 dark:border-cyan-600 dark:bg-cyan-700 dark:text-white dark:hover:bg-cyan-600 disabled:opacity-45';

export interface PackSubscriptionPanelProps {
  packId: string;
  packName: string;
  snapshot?: EntitlementSnapshot;
  mode: EntitlementMode;
  serviceConfigured: boolean;
  packVersion: string;
  installationLoaded?: boolean;
  packSelectable?: boolean;
  busy: string;
  licenseText: string;
  error?: string;
  notice?: string;
  onLicenseText: (value: string) => void;
  onActivate: () => void;
  onRefresh: () => void;
  onPortal: () => void;
  onClear: () => void;
}

/**
 * Self-contained subscription & license lifecycle panel scoped strictly to a single professional pack.
 * Unsubscribed/expired packs display clear onboarding & activation guidance; subscribed packs display
 * their independent plan, validity, online verification, and license controls.
 */
export const PackSubscriptionPanel: React.FC<PackSubscriptionPanelProps> = ({
  packId,
  packName,
  snapshot,
  mode,
  serviceConfigured,
  packVersion,
  installationLoaded = true,
  packSelectable = true,
  busy,
  licenseText,
  error,
  notice,
  onLicenseText,
  onActivate,
  onRefresh,
  onPortal,
  onClear,
}) => {
  const locale = useSettingStore((state) => state.locale);
  const zh = locale !== 'en';
  const active = Boolean(snapshot?.active);
  const expired = snapshot?.status === 'expired';
  const [showLicense, setShowLicense] = useState(false);

  const plan = mode === 'community'
    ? (zh ? '社区版包含' : 'Included in Community')
    : snapshot?.plan
      ? (zh ? planLabels[snapshot.plan] : planLabelsEn[snapshot.plan])
      : expired
        ? (zh ? '订阅已到期' : 'Subscription expired')
        : (zh ? '尚未开通' : 'Not activated');

  const readiness = !installationLoaded
    ? (zh ? '正在读取安装状态' : 'Loading install state')
    : !active
      ? expired ? (zh ? '需续期或重新激活' : 'Renewal required') : (zh ? '未订阅' : 'Unsubscribed')
      : !packVersion
        ? (zh ? '已授权待安装' : 'Authorized · Not installed')
        : !packSelectable
          ? (zh ? '已暂停新选择' : 'Selection paused')
          : (zh ? '已开通可用' : 'Active & ready');

  const detail = !installationLoaded
    ? '正在读取本机职业包安装状态…'
    : !active
      ? (snapshot?.message || (expired
        ? `${packName}订阅已到期；可续期或导入新许可证恢复新任务，历史记录与已生成文件不受影响。`
        : `尚未开通${packName}；开通订阅或导入该职业包专属许可证后即可安装与使用。`))
      : !packVersion
        ? `${packName}授权有效。请先安装独立职业包，再开启“允许新选择”。`
        : !packSelectable
          ? `${packName}已开通且已安装，当前处于暂停新选择状态；勾选上方“允许新选择”后即可在对话中选用。`
          : `${packName}已开通并允许新选择；请在对话的职业能力菜单中手动选用。`;

  return (
    <section
      className={`min-w-0 space-y-3 rounded-xl border p-3.5 sm:p-4 ${
        active
          ? 'border-stone-200/80 bg-white/80 dark:border-slate-700/70 dark:bg-slate-900/40'
          : 'border-amber-200/80 bg-amber-50/50 dark:border-amber-900/50 dark:bg-amber-950/20'
      }`}
      data-testid={`pack-subscription-panel-${packId}`}
      data-pack-id={packId}
      aria-label={`${packName}订阅与许可证管理`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 basis-52 items-start gap-2.5">
          <span className={`mt-0.5 shrink-0 ${active ? 'text-cyan-600 dark:text-cyan-400' : 'text-amber-600 dark:text-amber-400'}`}>
            {active ? <FiCreditCard size={15} /> : <FiLock size={15} />}
          </span>
          <div className="min-w-0">
            <p className="break-words text-[11px] text-stone-500 dark:text-slate-400">
              {active ? `独立订阅状态 · ${packName}` : `开通引导 · ${packName}`}
            </p>
            <h4 className="mt-0.5 text-xs font-semibold text-stone-900 dark:text-slate-100">{plan}</h4>
            <p className={`mt-1 break-words text-[11px] leading-5 ${
              active && packVersion && packSelectable
                ? 'text-emerald-700 dark:text-emerald-300'
                : !active
                  ? 'text-amber-800 dark:text-amber-200'
                  : 'text-stone-500 dark:text-slate-400'
            }`}>{detail}</p>
          </div>
        </div>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${
          active && packVersion && packSelectable
            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
            : !active
              ? 'bg-amber-100/80 text-amber-800 dark:bg-amber-950/50 dark:text-amber-200'
              : 'bg-stone-100 text-stone-600 dark:bg-slate-800 dark:text-slate-300'
        }`}>{readiness}</span>
      </div>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))] gap-x-5 gap-y-2 break-words border-t border-stone-200/70 pt-3 text-[11px] leading-5 text-stone-500 dark:border-slate-700/70 dark:text-slate-400">
        <span>权益范围：{packName}</span>
        <span>授权状态：{active ? (mode === 'community' ? '社区版包含' : '授权有效') : (expired ? '已到期' : '未开通')}</span>
        <span>{snapshot?.expiresAt ? `有效期至：${new Date(snapshot.expiresAt).toLocaleDateString()}` : mode === 'community' ? '有效期：社区版持续可用' : '有效期：以授权服务为准'}</span>
        {snapshot?.offlineGraceUntil ? <span>离线宽限至：{new Date(snapshot.offlineGraceUntil).toLocaleDateString()}</span> : null}
        <span>本机安装：{installationLoaded ? (packVersion ? `v${packVersion}` : '尚未安装') : '读取中'}</span>
      </div>

      <div className="flex flex-wrap gap-2 border-t border-stone-200/70 pt-3 dark:border-slate-700/70">
        {mode === 'subscription' ? (
          <button
            type="button"
            className={primaryButtonClass}
            disabled={busy === 'portal'}
            onClick={onPortal}
          >
            <FiExternalLink />
            {active ? '管理 / 续期' : expired ? '立即续期' : serviceConfigured ? '前往订阅' : '打开订阅门户'}
          </button>
        ) : null}
        <button
          type="button"
          className={!active && mode !== 'subscription' ? primaryButtonClass : buttonClass}
          onClick={() => setShowLicense((value) => !value)}
        >
          <FiFileText />
          {showLicense ? '收起许可证' : '导入许可证'}
        </button>
        <button
          type="button"
          className={buttonClass}
          disabled={busy === 'refresh'}
          onClick={onRefresh}
        >
          <FiRefreshCw />
          {busy === 'refresh' ? '正在核验…' : '在线核验'}
        </button>
      </div>

      {showLicense ? (
        <div className="space-y-3 border-t border-stone-200/70 pt-3.5 dark:border-slate-700/70" data-testid={`license-management-${packId}`}>
          <div>
            <h5 className="text-xs font-medium text-stone-800 dark:text-slate-200">{packName} · 许可证激活</h5>
            <p className="mt-1 text-[11px] leading-5 text-stone-500 dark:text-slate-400">
              仅用于激活或更新「{packName}」的离线激活码或服务器签发许可证，不影响其他职业包。
            </p>
          </div>
          <label className="block text-xs text-stone-500 dark:text-slate-400">
            激活码或签名许可证 JSON
            <textarea
              aria-label={`${packName}许可证或激活码`}
              className={`${inputClass} mt-1.5 min-h-20 font-mono`}
              value={licenseText}
              onChange={(event) => onLicenseText(event.target.value)}
              placeholder={`输入${packName}激活码，或粘贴服务器签发的许可证 JSON`}
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={primaryButtonClass}
              disabled={busy === 'activate' || !licenseText.trim()}
              onClick={onActivate}
            >
              {busy === 'activate' ? '正在验证…' : '验证并启用'}
            </button>
            <button
              type="button"
              className={`${buttonClass} text-stone-500`}
              disabled={busy === 'clear' || !snapshot}
              onClick={onClear}
            >
              <FiTrash2 />
              移除本机许可证
            </button>
          </div>
          {snapshot?.status === 'active' ? (
            <p className="flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-300">
              <FiCheckCircle />
              当前许可证有效
            </p>
          ) : null}
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="break-words rounded-lg bg-rose-50 p-3 text-xs leading-5 text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="break-words rounded-lg bg-emerald-50 p-3 text-xs leading-5 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300">
          {notice}
        </p>
      ) : null}
    </section>
  );
};

export { PackSubscriptionPanel as LawyerSubscriptionPanel };
