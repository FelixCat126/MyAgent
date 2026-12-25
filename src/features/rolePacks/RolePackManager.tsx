import React, { useCallback, useEffect, useState } from 'react';
import { entitlementSnapshotForPack, useEntitlementStore } from '../entitlement/store';
import { professionalPackAccess, professionalPackAvailability } from '../entitlement/packAccess';
import { useLawyerPreferenceStore } from '../entitlement/lawyerPreference';
import { useProfessionalPreferenceStore } from '../entitlement/professionalPreference';
import { PackValueComparison } from './PackValueComparison';
import { RulepackOverlayManager } from './RulepackOverlayManager';
import type {
  RolePackInstallInput,
  RolePackRecord,
  RolePackTestResult,
  RolePackVersionRecord,
  RolePacksAPI,
} from './types';

export interface RolePackManagerProps {
  /** Role-pack IDs enabled for the current conversation, owned by the chat integrator. */
  activeIds: readonly string[];
  /** Injectable for tests or a host bridge; defaults to the main thread's window.electron API. */
  api?: RolePacksAPI;
}

const inputClass = 'rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-900';
const buttonClass = 'inline-flex items-center justify-center gap-1 rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-600';

function resultKey(id: string, version: string): string {
  return `${id}@${version}`;
}

function errorText(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}

export const RolePackManager: React.FC<RolePackManagerProps> = ({ activeIds, api: providedApi }) => {
  const autoEnabled = useLawyerPreferenceStore((state) => state.autoEnabled);
  const setAutoEnabled = useLawyerPreferenceStore((state) => state.setAutoEnabled);
  const enabledByPack = useProfessionalPreferenceStore((state) => state.enabledByPack);
  const setPackEnabled = useProfessionalPreferenceStore((state) => state.setPackEnabled);
  const api = providedApi ?? window.electron as unknown as RolePacksAPI;
  const entitlement = useEntitlementStore((state) => state.snapshot);
  const entitlementLoaded = useEntitlementStore((state) => state.loaded);
  const snapshots = useEntitlementStore((state) => state.snapshots);
  const packSnapshot = (id: string) => entitlementSnapshotForPack({ snapshot: entitlement, snapshots }, id);
  const [packs, setPacks] = useState<RolePackRecord[]>([]);
  const [versions, setVersions] = useState<Record<string, RolePackVersionRecord[]>>({});
  const [selectedVersions, setSelectedVersions] = useState<Record<string, string>>({});
  const [tests, setTests] = useState<Record<string, RolePackTestResult>>({});
  const [installText, setInstallText] = useState('');
  const [busy, setBusy] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    const listed = await api.rolePacksList();
    setPacks(listed);
    // Official releases live in the signed repository, outside the legacy Manifest registry.
    const versionEntries = await Promise.all(listed.filter((pack) => pack.source !== 'official')
      .map(async (pack) => [pack.id, await api.rolePacksListVersions({ id: pack.id })] as const));
    setVersions(Object.fromEntries(versionEntries));
    setSelectedVersions(Object.fromEntries(listed.map((pack) => [pack.id, pack.activeVersion])));
    setLoaded(true);
  }, [api]);

  useEffect(() => {
    void load().catch((reason) => { setError(errorText(reason)); setLoaded(true); });
  }, [load]);

  const runTest = async (pack: RolePackRecord) => {
    setBusy(`test:${pack.id}`); setError(''); setNotice('');
    try {
      const response = await api.rolePacksTest({ id: pack.id });
      if (!response.ok) { setError(response.error); return; }
      setTests((current) => ({ ...current, [resultKey(pack.id, response.result.version)]: response.result }));
      setNotice(response.result.passed ? `${pack.manifest.name}：${response.result.passedCount}/${response.result.total} 项测试通过` : `${pack.manifest.name}：存在未通过测试`);
      setPacks((current) => current.map((item) => item.id === pack.id ? { ...item, lastTest: response.result } : item));
    } catch (reason) { setError(errorText(reason)); }
    finally { setBusy(''); }
  };

  const rollback = async (pack: RolePackRecord) => {
    const version = selectedVersions[pack.id] ?? pack.activeVersion;
    setBusy(`rollback:${pack.id}`); setError(''); setNotice('');
    try {
      const response = await api.rolePacksRollback({ id: pack.id, version });
      if (!response.ok) { setError(response.error); return; }
      setNotice(`${pack.manifest.name} 已切换到 ${version}；历史版本仍保留`);
      await load();
    } catch (reason) { setError(errorText(reason)); }
    finally { setBusy(''); }
  };

  const install = async () => {
    setBusy('install'); setError(''); setNotice('');
    try {
      const parsed = JSON.parse(installText) as RolePackInstallInput;
      const response = await api.rolePacksInstall(parsed);
      if (!response.ok) { setError(response.error); return; }
      setNotice(`已安装 ${response.pack.id}@${response.pack.manifest.version}；未显式授权的权限仍保持拒绝`);
      setInstallText('');
      await load();
    } catch (reason) { setError(reason instanceof SyntaxError ? `Manifest JSON 无效：${reason.message}` : errorText(reason)); }
    finally { setBusy(''); }
  };

  const toggleAvailability = (id: string) => {
    const available = professionalPackAvailability(id, autoEnabled, enabledByPack);
    if (!available && professionalPackAccess(id, packSnapshot(id), entitlementLoaded, true).locked) {
      setError('该职业包未订阅，不能设为可选；请先完成订阅。');
      return;
    }
    if (id === 'lawyer-cn') setAutoEnabled(!available);
    else setPackEnabled(id, !available);
  };

  return <section className="space-y-4" data-testid="role-pack-manager">
    <header>
      <h2 className="text-sm font-semibold">可插拔角色包</h2>
      <p className="mt-1 text-xs text-stone-500 dark:text-slate-400">角色包只包含声明式提示词、数据模式、工作流与工具引用、模板和评测；不执行包内任意代码。声明权限不等于授权，默认全部拒绝。</p>
    </header>

    <details className="rounded-xl border border-stone-200 p-3 dark:border-slate-700">
      <summary className="cursor-pointer text-xs font-medium">安装声明式角色包 JSON</summary>
      <label className="mt-3 block text-xs text-stone-500 dark:text-slate-400" htmlFor="role-pack-manifest">完整 RolePackManifest，或含 manifest / activate / grantedPermissions 的安装请求</label>
      <textarea id="role-pack-manifest" aria-label="角色包 Manifest JSON" className={`${inputClass} mt-2 min-h-32 w-full font-mono leading-5`} value={installText} onChange={(event) => setInstallText(event.target.value)} placeholder='{"id":"my-role","version":"1.0.0","apiVersion":"1.0.0", …}' />
      <button type="button" className={`${buttonClass} mt-2 bg-primary-600 text-white`} disabled={busy === 'install' || !installText.trim()} onClick={() => void install()}>{busy === 'install' ? '安装中…' : '校验并安装'}</button>
    </details>

    <RulepackOverlayManager />

    {error ? <p role="alert" className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">{error}</p> : null}
    {notice ? <p role="status" className="rounded-lg bg-emerald-50 p-2 text-xs text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300">{notice}</p> : null}

    <div className="space-y-3" aria-live="polite">
      {!loaded ? <p className="text-xs text-stone-500">正在加载角色包…</p> : null}
      {loaded && !packs.length ? <p className="text-xs text-stone-500">暂无角色包</p> : null}
      {packs.map((pack) => {
        const active = activeIds.includes(pack.id);
        const available = professionalPackAvailability(pack.id, autoEnabled, enabledByPack);
        const access = professionalPackAccess(pack.id, packSnapshot(pack.id), entitlementLoaded, available);
        const subscriptionLocked = professionalPackAccess(pack.id, packSnapshot(pack.id), entitlementLoaded, true).locked;
        const packVersions = versions[pack.id] ?? [];
        const selectedVersion = selectedVersions[pack.id] ?? pack.activeVersion;
        const test = tests[resultKey(pack.id, pack.activeVersion)] ?? pack.lastTest;
        return <article key={pack.id} className="space-y-3 rounded-xl border border-stone-200 p-3 dark:border-slate-700" data-testid={`role-pack-${pack.id}`}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="text-sm font-medium">{pack.manifest.name} <span className="font-mono text-xs font-normal text-stone-500">{pack.id}@{pack.activeVersion}</span></h3>
              <p className="mt-1 text-xs text-stone-500 dark:text-slate-400">{pack.manifest.description}</p>
              <p className="mt-1 text-[11px] text-stone-400">API {pack.manifest.apiVersion} · {pack.source === 'builtin' ? '内置' : pack.source === 'official' ? '官方签名' : '已安装'} · 共 {pack.versionCount} 个版本{active ? ' · 当前对话已启用' : ''}</p>
              <p className={`mt-1 text-[11px] ${access.locked ? 'text-amber-600 dark:text-amber-300' : 'text-emerald-600 dark:text-emerald-300'}`}>{access.label} · {access.detail}</p>
            </div>
            <button type="button" aria-label={`${pack.manifest.name}：${available ? '设为不可选' : '设为可选'}`} className={buttonClass} disabled={subscriptionLocked && !available} onClick={() => toggleAvailability(pack.id)}>{available ? '取消可选' : '设为可选'}</button>
          </div>

          {pack.source === 'official' ? <PackValueComparison packId={pack.id} /> : null}
          {access.locked ? <p className="rounded-lg bg-amber-50 p-2.5 text-xs text-amber-700 dark:bg-amber-950/30 dark:text-amber-300">未订阅，不能配置或选择此职业包；历史版本和已有会话仍保留。</p> : pack.source === 'official' ? <div className="rounded-lg bg-stone-50 p-2.5 text-xs dark:bg-slate-900/60"><p className="text-stone-500 dark:text-slate-400">此职业包由完整签名发布代际管理；代码、资源、权限与版本必须一起切换。</p><button type="button" className="mt-2 text-cyan-700 dark:text-cyan-300" onClick={() => window.dispatchEvent(new CustomEvent('myagent-open-agent-tab', { detail: { tab: 'entitlement' } }))}>管理版本与更新</button></div> : <details className="rounded-lg bg-stone-50 p-2.5 dark:bg-slate-900/60">
            <summary className="cursor-pointer text-xs font-medium text-stone-500 dark:text-slate-400">高级：能力、权限与版本</summary>
            <div className="mt-2 space-y-3">
          <section>
            <h4 className="text-xs font-medium">能力</h4>
            <ul className="mt-1 flex flex-wrap gap-1.5">{pack.manifest.capabilities.map((capability) => <li key={capability.id} title={capability.description} className="rounded-md bg-stone-100 px-2 py-1 text-[11px] text-stone-600 dark:bg-slate-800 dark:text-slate-300">{capability.name}<span className="ml-1 text-stone-400">· {capability.kind}</span></li>)}</ul>
          </section>

          <section className="text-xs">
            <h4 className="font-medium">权限</h4>
            <p className="mt-1 text-stone-500 dark:text-slate-400">已声明：{pack.manifest.permissions.length ? pack.manifest.permissions.join(', ') : '无'}</p>
            <p className={pack.grantedPermissions.length ? 'mt-1 text-amber-600' : 'mt-1 text-emerald-600'}>默认拒绝；已授权：{pack.grantedPermissions.length ? pack.grantedPermissions.join(', ') : '无'}</p>
          </section>

          <section className="rounded-lg bg-stone-50 p-2.5 dark:bg-slate-900/60">
            <div className="flex flex-wrap items-end gap-2">
              <label className="text-xs">版本回滚
                <select aria-label={`${pack.id} 回滚版本`} className={`${inputClass} ml-2`} value={selectedVersion} onChange={(event) => setSelectedVersions((current) => ({ ...current, [pack.id]: event.target.value }))}>
                  {packVersions.map((version) => <option key={version.version} value={version.version}>{version.version}{version.active ? '（当前）' : ''} · {version.source === 'builtin' ? '内置' : '已安装'}</option>)}
                </select>
              </label>
              <button type="button" aria-label={`${pack.id} 回滚到此版本`} className={buttonClass} disabled={busy === `rollback:${pack.id}` || selectedVersion === pack.activeVersion} onClick={() => void rollback(pack)}>{busy === `rollback:${pack.id}` ? '回滚中…' : '回滚到此版本'}</button>
              <button type="button" className={buttonClass} disabled={busy === `test:${pack.id}`} onClick={() => void runTest(pack)}>{busy === `test:${pack.id}` ? '测试中…' : '运行当前版本测试'}</button>
            </div>
            <p className="mt-2 text-[11px] text-stone-500 dark:text-slate-400">回滚只改变激活版本，不删除或覆盖其他版本。</p>
            {test ? <div className="mt-2 border-t border-stone-200 pt-2 dark:border-slate-700" data-testid={`role-pack-tests-${pack.id}`}>
              <p className={`text-xs font-medium ${test.passed ? 'text-emerald-600' : 'text-rose-600'}`}>测试结果：{test.passedCount}/{test.total} 通过 · {test.version}</p>
                              <ul className="mt-1 space-y-1">{test.cases.map((item) => <li key={item.caseId} className="text-[11px]" title={item.detail}><span className={item.passed ? 'text-emerald-600' : 'text-rose-600'}>{item.passed ? '通过' : '未通过'}</span><span className="ml-2 text-stone-600 dark:text-slate-300">{item.name}</span></li>)}</ul>
            </div> : null}
          </section>
            </div>
          </details>}
        </article>;
      })}
    </div>
  </section>;
};

export default RolePackManager;
