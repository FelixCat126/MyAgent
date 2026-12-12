import React, { useEffect, useState } from 'react';
import { FiCheckCircle, FiPlay, FiPlus, FiRefreshCw, FiShield } from 'react-icons/fi';
import { useSettingStore } from '../../store/settingStore';
import { migrateRunbookPluginTemplate } from './sdk';
import { runbookPluginPermissions } from './permissions';
import type { RunbookPluginRecord, RunbookPluginsAPI, RunbookPluginTestResult } from './types';

const example = {
  templateVersion: 2,
  manifest: {
    id: 'contract-summary', version: '1.0.0', apiVersion: '1.0.0', kind: 'plugin',
    inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
    outputSchema: { type: 'object', properties: { length: { type: 'integer' } }, required: ['length'] },
    permissions: [], network: false, writeFile: false, paidModel: false, sideEffects: false,
  },
  code: 'return { length: args.text.length };',
  tests: [{ name: '统计文本长度', args: { text: '合同' }, expect: { equals: { length: 2 } } }],
};
const inputClass = 'w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-900';
const buttonClass = 'inline-flex items-center gap-1 rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs disabled:opacity-45 dark:border-slate-600';

export const RunbookPluginsPanel: React.FC<{ api?: RunbookPluginsAPI }> = ({ api: providedApi }) => {
  const locale = useSettingStore((state) => state.locale);
  const zh = locale !== 'en';
  const api = providedApi ?? window.electron as unknown as RunbookPluginsAPI;
  const [plugins, setPlugins] = useState<RunbookPluginRecord[]>([]);
  const [templateText, setTemplateText] = useState(JSON.stringify(example, null, 2));
  const [selectedId, setSelectedId] = useState('');
  const [tests, setTests] = useState<Record<string, RunbookPluginTestResult>>({});
  const [executionInput, setExecutionInput] = useState('{"text":"合同"}');
  const [approved, setApproved] = useState(false);
  const [output, setOutput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = async () => {
    const records = await api.runbookPluginsList();
    setPlugins(records);
    setSelectedId((current) => records.some((plugin) => plugin.manifest.id === current) ? current : records[0]?.manifest.id || '');
  };
  useEffect(() => { void load().catch((reason) => setError(reason instanceof Error ? reason.message : String(reason))); }, []);

  const migrate = () => {
    setError(''); setNotice('');
    try {
      const migrated = migrateRunbookPluginTemplate(JSON.parse(templateText));
      setTemplateText(JSON.stringify(migrated, null, 2));
      setNotice(zh ? `已迁移到模板 v${migrated.templateVersion}；注册时仍会检查 API 兼容性并真实运行测试` : `Migrated to template v${migrated.templateVersion}; registration still checks API compatibility and runs real tests`);
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
  };

  const register = async () => {
    setBusy(true); setError(''); setNotice('');
    try {
      const template = migrateRunbookPluginTemplate(JSON.parse(templateText));
      const response = await api.runbookPluginsRegister(template);
      if (!response.ok) { setError(response.error); return; }
      setTemplateText(JSON.stringify(template, null, 2));
      setNotice(zh ? '插件测试通过并已注册' : 'Plugin tests passed and plugin registered');
      await load();
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setBusy(false); }
  };

  const toggle = async (id: string, enabled: boolean) => {
    setError('');
    try {
      const response = await api.runbookPluginsSetEnabled({ id, enabled });
      if (!response.ok) { setError(response.error); return; }
      await load();
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
  };

  const test = async (id: string) => {
    setError(''); setNotice('');
    try {
      const response = await api.runbookPluginsTest({ id });
      if (!response.ok) { setError(response.error); return; }
      setTests((current) => ({ ...current, [id]: response.result }));
      setNotice(response.result.passed ? (zh ? '真实沙箱测试全部通过' : 'All real sandbox tests passed') : (zh ? '测试未通过' : 'Tests failed'));
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
  };

  const execute = async () => {
    if (!selectedId) return;
    setBusy(true); setError(''); setNotice(''); setOutput('');
    try {
      const response = await api.runbookPluginsExecute({ id: selectedId, input: JSON.parse(executionInput), approved });
      if (!response.ok) { setError(`${response.code ? `${response.code}: ` : ''}${response.error}`); return; }
      setOutput(JSON.stringify(response.result, null, 2));
      setNotice(zh ? '插件已在同步沙箱中执行' : 'Plugin executed in the synchronous sandbox');
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setBusy(false); }
  };

  return <section className="space-y-4" data-testid="runbook-plugins-panel">
    <div><h3 className="flex items-center gap-2 text-sm font-medium"><FiShield />{zh ? '版本化 Runbook 节点插件' : 'Versioned Runbook node plugins'}</h3><p className="mt-1 text-xs text-stone-500 dark:text-slate-400">{zh ? '注册前检查 semver/API、迁移模板并运行真实同步沙箱测试。未声明能力一律拒绝，写入与副作用默认需人工批准。' : 'Registration checks semver/API, migrates templates and runs real synchronous sandbox tests. Capabilities are deny-by-default; writes and side effects require approval.'}</p></div>
    <div className="rounded-xl border border-stone-200 p-3 dark:border-slate-700">
      <label className="block text-xs font-medium">{zh ? '插件模板 JSON（manifest / code / tests）' : 'Plugin template JSON (manifest / code / tests)'}<textarea aria-label={zh ? '插件模板 JSON' : 'Plugin template JSON'} className={`${inputClass} mt-2 min-h-64 font-mono leading-5`} value={templateText} onChange={(event) => setTemplateText(event.target.value)} /></label>
      <div className="mt-2 flex gap-2"><button type="button" className={buttonClass} onClick={migrate}><FiRefreshCw />{zh ? '迁移模板' : 'Migrate template'}</button><button type="button" disabled={busy} className="inline-flex items-center gap-1 rounded-lg bg-primary-600 px-3 py-1.5 text-xs text-white disabled:opacity-45" onClick={() => void register()}><FiPlus />{zh ? '测试并注册插件' : 'Test & register plugin'}</button></div>
    </div>
    {error ? <p role="alert" className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700 dark:bg-rose-950/30">{error}</p> : null}
    {notice ? <p role="status" className="text-xs text-emerald-600">{notice}</p> : null}
    <section className="space-y-2"><h4 className="text-sm font-medium">{zh ? '插件注册表' : 'Plugin registry'} ({plugins.length})</h4>{plugins.map((plugin) => {
      const permissions = runbookPluginPermissions(plugin.manifest);
      const declared = ['network', 'writeFile', 'paidModel', 'sideEffects'].filter((key) => permissions[key as keyof typeof permissions] === true);
      return <article key={plugin.manifest.id} className="rounded-xl border border-stone-200 p-3 text-xs dark:border-slate-700">
        <div className="flex flex-wrap items-center gap-2"><input aria-label={`${plugin.manifest.id} enabled`} type="checkbox" checked={plugin.enabled} onChange={(event) => void toggle(plugin.manifest.id, event.target.checked)} /><button type="button" className="min-w-0 flex-1 text-left font-medium" onClick={() => setSelectedId(plugin.manifest.id)}>{plugin.manifest.id}@{plugin.manifest.version}</button><span>{plugin.manifest.kind} · API {plugin.manifest.apiVersion}</span><button type="button" className={buttonClass} onClick={() => void test(plugin.manifest.id)}><FiPlay />{zh ? '运行测试' : 'Run tests'}</button></div>
        <p className="mt-2 text-[11px] text-stone-500 dark:text-slate-400">{zh ? '已声明权限' : 'Declared permissions'}: {declared.length ? declared.join(', ') : (zh ? '无（纯同步计算）' : 'none (pure synchronous computation)')}{permissions.sideEffectNames.length ? ` · ${permissions.sideEffectNames.join(', ')}` : ''}</p>
        {(permissions.writeFile || permissions.sideEffects) ? <p className="mt-1 text-[11px] text-amber-600">approval required</p> : null}
        {tests[plugin.manifest.id] ? <div className="mt-2 grid gap-1 sm:grid-cols-2">{tests[plugin.manifest.id].checks.map((check) => <p key={check.name} className={check.ok ? 'text-emerald-600' : 'text-rose-600'}><FiCheckCircle className="mr-1 inline" />{check.name}: {check.detail}</p>)}</div> : null}
      </article>;
    })}</section>
    {selectedId ? <section className="space-y-2 rounded-xl border border-stone-200 p-3 dark:border-slate-700"><h4 className="text-xs font-medium">{zh ? '执行插件' : 'Execute plugin'} · {selectedId}</h4><textarea aria-label={zh ? '插件执行输入' : 'Plugin execution input'} className={`${inputClass} min-h-20 font-mono`} value={executionInput} onChange={(event) => setExecutionInput(event.target.value)} /><label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={approved} onChange={(event) => setApproved(event.target.checked)} />{zh ? '人工批准本次写入/副作用（纯计算插件无需勾选）' : 'Approve writes/side effects for this execution (not needed for pure computation)'}</label><button type="button" disabled={busy} className={buttonClass} onClick={() => void execute()}><FiPlay />{zh ? '执行插件' : 'Execute plugin'}</button>{output ? <pre className="max-h-56 overflow-auto rounded-lg bg-stone-50 p-2 text-xs dark:bg-slate-900">{output}</pre> : null}</section> : null}
  </section>;
};

export const RunbookPluginPanel = RunbookPluginsPanel;
export default RunbookPluginsPanel;
