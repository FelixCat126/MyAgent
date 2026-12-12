import React, { useState } from 'react';
import { FiBarChart2, FiCheckCircle, FiCreditCard, FiExternalLink, FiFileText, FiRefreshCw, FiTrash2 } from 'react-icons/fi';
import type { EntitlementMode, EntitlementSnapshot, SubscriptionPlan } from './types';

const planLabels: Record<SubscriptionPlan, string> = { monthly: '按月订阅', yearly: '按年订阅', perpetual: '永久授权', trial: '试用授权' };
const inputClass = 'min-w-0 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100';
const buttonClass = 'inline-flex min-h-8 max-w-full items-center justify-center gap-1.5 rounded-lg border border-stone-300 px-3 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-800/60 dark:text-slate-300 dark:hover:bg-slate-700 disabled:opacity-45';

export const LawyerSubscriptionPanel: React.FC<{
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
  onLicenseText: (value: string) => void;
  onActivate: () => void;
  onRefresh: () => void;
  onPortal: () => void;
  onClear: () => void;
  onOpenUsage: () => void;
}> = ({ packId, packName, snapshot, mode, serviceConfigured, packVersion, installationLoaded = true, packSelectable = true, busy, licenseText, onLicenseText, onActivate, onRefresh, onPortal, onClear, onOpenUsage }) => {
  const [showLicense, setShowLicense] = useState(false);
  const active = Boolean(snapshot?.active);
  const plan = mode === 'community' ? '社区版包含' : snapshot?.plan ? planLabels[snapshot.plan] : '尚未开通';
  const readiness = !installationLoaded ? '正在读取安装状态' : !packVersion ? '未安装' : !active ? '授权不可用' : !packSelectable ? '已暂停新选择' : '允许新选择';
  const detail = !installationLoaded ? '正在读取本机职业包安装状态…' : !packVersion
    ? `${active ? '授权有效。' : ''}请先在职业包目录中安装独立职业包，再允许新选择。`
    : !active ? snapshot?.message || '尚未激活有效授权'
      : !packSelectable ? '已安装但已暂停新选择；请在对应职业包卡片中开启，再到当前对话手动选择使用。'
        : '已安装并允许新选择；请在当前对话的职业能力菜单中手动选择使用。';
  return <section className="min-w-0 space-y-4 rounded-xl bg-stone-50/70 p-4 sm:p-5 dark:bg-slate-900/25" data-testid="lawyer-subscription-panel" data-pack-id={packId} aria-label={`${packName}订阅管理`}>
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="flex min-w-0 flex-1 basis-52 items-start gap-3"><span className="mt-0.5 shrink-0 text-stone-400"><FiCreditCard size={16} /></span><div className="min-w-0"><p className="break-words text-[11px] text-stone-500 dark:text-slate-400">当前套餐 · {packName}</p><h3 className="mt-1 text-sm font-semibold">{plan}</h3><p className={`mt-2 break-words text-[11px] leading-5 ${active && packVersion && packSelectable ? 'text-emerald-600 dark:text-emerald-300' : 'text-stone-500 dark:text-slate-400'}`}>{detail}</p></div></div>
      <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] ${readiness === '允许新选择' ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300' : 'bg-stone-100 text-stone-500 dark:bg-slate-800 dark:text-slate-400'}`}>{readiness}</span>
    </div>
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,14rem),1fr))] gap-x-6 gap-y-3 break-words border-t border-stone-200/70 pt-4 text-[11px] leading-5 text-stone-500 dark:border-slate-700/70 dark:text-slate-400">
      <span>权益范围：{packName}</span>
      <span>授权状态：{active ? mode === 'community' ? '社区版包含' : '授权有效' : '授权不可用'}</span>
      {!active && snapshot?.message ? <span className="text-amber-600 dark:text-amber-300">{snapshot.message}</span> : null}
      <span>{snapshot?.expiresAt ? `有效期至：${new Date(snapshot.expiresAt).toLocaleDateString()}` : mode === 'community' ? '有效期：社区版持续可用' : '有效期：以授权服务为准'}</span>
      {snapshot?.offlineGraceUntil ? <span>离线宽限至：{new Date(snapshot.offlineGraceUntil).toLocaleDateString()}</span> : null}
      <span>本机安装：{installationLoaded ? packVersion ? `v${packVersion}` : '尚未安装' : '读取中'}</span>
    </div>
    <div className="flex flex-wrap gap-2 border-t border-stone-200/70 pt-4 dark:border-slate-700/70">
      {mode === 'subscription' ? <button type="button" className={`${buttonClass} border-cyan-600 bg-cyan-600 text-white dark:border-cyan-700 dark:bg-cyan-700 dark:text-white`} disabled={busy === 'portal'} onClick={onPortal}><FiExternalLink />{active ? '续期' : serviceConfigured ? '选择套餐' : '订阅门户'}</button> : null}
      <button type="button" className={buttonClass} onClick={() => setShowLicense((value) => !value)}><FiFileText />{showLicense ? '收起许可证' : '导入许可证'}</button>
      <button type="button" className={buttonClass} onClick={onOpenUsage}><FiBarChart2 />使用统计</button>
      <button type="button" className={buttonClass} disabled={busy === 'refresh'} onClick={onRefresh}><FiRefreshCw />{busy === 'refresh' ? '正在核验…' : '在线核验'}</button>
    </div>
    {showLicense ? <div className="space-y-4 border-t border-stone-200/70 pt-5 dark:border-slate-700/70" data-testid="license-management">
      <div><h4 className="text-xs font-medium">许可证管理</h4><p className="mt-2 text-[11px] leading-5 text-stone-500 dark:text-slate-400">用于已有激活码或服务器签发的许可证；不影响在线订阅和续期。</p></div>
      <label className="block text-xs text-stone-500 dark:text-slate-400">激活码或签名许可证 JSON<textarea aria-label="许可证或激活码" className={`${inputClass} mt-2 min-h-24 font-mono`} value={licenseText} onChange={(event) => onLicenseText(event.target.value)} placeholder="输入激活码，或粘贴服务器签发的许可证 JSON" /></label>
      <div className="flex flex-wrap gap-2"><button type="button" className={`${buttonClass} border-cyan-600 bg-cyan-600 text-white dark:border-cyan-700 dark:bg-cyan-700 dark:text-white`} disabled={busy === 'activate' || !licenseText.trim()} onClick={onActivate}>{busy === 'activate' ? '正在验证…' : '验证并启用'}</button><button type="button" className={`${buttonClass} text-stone-400`} disabled={busy === 'clear' || !snapshot} onClick={onClear}><FiTrash2 />移除本机许可证</button></div>
      {snapshot?.status === 'active' ? <p className="flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-300"><FiCheckCircle />当前许可证有效</p> : null}
    </div> : null}
  </section>;
};
