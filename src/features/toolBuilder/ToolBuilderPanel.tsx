import React, { useEffect, useState } from 'react';
import { FiCheck, FiPlay, FiPlus, FiTrash2 } from 'react-icons/fi';
import { useSettingStore } from '../../store/settingStore';
import type { CustomToolSpec, CustomToolValidation } from '../../../electron/utils/customTools';

const exampleSchema = JSON.stringify({ type: 'object', properties: { a: { type: 'number' }, b: { type: 'number' } }, required: ['a', 'b'] }, null, 2);
const exampleTests = JSON.stringify([{ name: '加法', args: { a: 2, b: 3 }, expect: { equals: 5 } }], null, 2);
const inputClass = 'w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-900';

export const ToolBuilderPanel: React.FC = () => {
  const locale = useSettingStore((state) => state.locale);
  const zh = locale !== 'en';
  const [name, setName] = useState('sum');
  const [description, setDescription] = useState(zh ? '两个数字相加' : 'Add two numbers');
  const [schema, setSchema] = useState(exampleSchema);
  const [code, setCode] = useState('return args.a + args.b;');
  const [tests, setTests] = useState(exampleTests);
  const [args, setArgs] = useState('{"a":2,"b":3}');
  const [validation, setValidation] = useState<CustomToolValidation | null>(null);
  const [tools, setTools] = useState<CustomToolSpec[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [result, setResult] = useState('');
  const load = async () => setTools(await window.electron.customToolsList());
  useEffect(() => { void load(); }, []);

  const spec = () => ({ name: name.trim(), description, inputSchema: JSON.parse(schema), code, tests: JSON.parse(tests) });
  const validate = async () => {
    setError(''); setNotice('');
    try {
      const value = await window.electron.customToolsValidate(spec());
      setValidation(value);
      if (!value.passed) setError(zh ? '仍有检查项未通过，请修正后再安装' : 'Fix failed checks before installing');
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
  };
  const install = async () => {
    setError('');
    try {
      const response = await window.electron.customToolsInstall(spec());
      if (response.ok) { setNotice(zh ? '工具已安装并启用' : 'Tool installed and enabled'); await load(); }
      else setError(response.error || 'Install failed');
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
  };
  const execute = async () => {
    setError(''); setResult('');
    try {
      const response = await window.electron.customToolsExecute({ name: name.trim(), args: JSON.parse(args) });
      if (response.ok) setResult(JSON.stringify(response.result, null, 2));
      else setError(response.error || 'Execute failed');
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
  };

  return (
    <div className="space-y-4" data-testid="tool-builder-panel">
      <div><h3 className="text-sm font-medium">{zh ? '沙箱工具构建 Agent' : 'Sandbox tool builder agent'}</h3><p className="mt-1 text-xs text-stone-500 dark:text-slate-400">{zh ? '先测试再安装；禁止网络、文件和进程访问，支持启停与删除。' : 'Test before install. No network, files or processes. Enable, disable and delete tools here.'}</p></div>
      <div className="grid gap-2 sm:grid-cols-2"><label className="text-xs">{zh ? '工具名' : 'Tool name'}<input aria-label={zh ? '工具名' : 'Tool name'} className={`${inputClass} mt-1`} value={name} onChange={(event) => setName(event.target.value)} /></label><label className="text-xs">{zh ? '描述' : 'Description'}<input aria-label={zh ? '描述' : 'Description'} className={`${inputClass} mt-1`} value={description} onChange={(event) => setDescription(event.target.value)} /></label></div>
      <label className="block text-xs">inputSchema<textarea aria-label="inputSchema" className={`${inputClass} mt-1 min-h-24 font-mono`} value={schema} onChange={(event) => setSchema(event.target.value)} /></label>
      <label className="block text-xs">{zh ? '同步工具源码' : 'Synchronous tool source'}<textarea aria-label={zh ? '同步工具源码' : 'Synchronous tool source'} className={`${inputClass} mt-1 min-h-24 font-mono`} value={code} onChange={(event) => setCode(event.target.value)} /></label>
      <label className="block text-xs">{zh ? '测试用例（JSON 数组）' : 'Test cases (JSON array)'}<textarea aria-label={zh ? '测试用例' : 'Test cases'} className={`${inputClass} mt-1 min-h-20 font-mono`} value={tests} onChange={(event) => setTests(event.target.value)} /></label>
      <div className="flex flex-wrap gap-2"><button type="button" className="inline-flex items-center gap-1 rounded-lg border border-primary-300 px-3 py-1.5 text-xs text-primary-700 dark:border-primary-700 dark:text-primary-300" onClick={() => void validate()}><FiCheck />{zh ? '运行检查与测试' : 'Validate & test'}</button><button type="button" disabled={!validation?.passed} className="inline-flex items-center gap-1 rounded-lg bg-primary-600 px-3 py-1.5 text-xs text-white disabled:opacity-45" onClick={() => void install()}><FiPlus />{zh ? '安装工具' : 'Install tool'}</button></div>
      {validation ? <div className="grid gap-1 text-xs sm:grid-cols-2">{validation.checks.map((check) => <p key={check.name} className={check.ok ? 'text-emerald-600' : 'text-rose-600'}>{check.ok ? '✓' : '✗'} {check.name}: {check.detail}</p>)}</div> : null}
      {error ? <p role="alert" className="text-xs text-rose-600">{error}</p> : null}{notice ? <p role="status" className="text-xs text-emerald-600">{notice}</p> : null}
      <section className="space-y-2 rounded-xl border border-stone-200 p-3 dark:border-slate-700"><h4 className="text-sm font-medium">{zh ? '传参执行' : 'Execute with arguments'}</h4><textarea aria-label={zh ? '执行参数' : 'Execution arguments'} className={`${inputClass} min-h-16 font-mono`} value={args} onChange={(event) => setArgs(event.target.value)} /><button type="button" className="inline-flex items-center gap-1 rounded-lg border border-stone-300 px-3 py-1.5 text-xs dark:border-slate-600" onClick={() => void execute()}><FiPlay />{zh ? '执行工具' : 'Execute tool'}</button>{result ? <pre className="max-h-40 overflow-auto rounded bg-stone-100 p-2 text-xs dark:bg-slate-900">{result}</pre> : null}</section>
      <section className="space-y-2"><h4 className="text-sm font-medium">{zh ? '已安装工具' : 'Installed tools'}</h4>{tools.map((tool) => <div key={tool.id} className="flex items-center gap-2 rounded-lg border border-stone-200 p-2 text-xs dark:border-slate-700"><input aria-label={`${tool.name} enabled`} type="checkbox" checked={tool.enabled} onChange={(event) => void window.electron.customToolsSetEnabled({ id: tool.id, enabled: event.target.checked }).then(load)} /><span className="min-w-0 flex-1 truncate">{tool.name} · {tool.description}</span><button type="button" aria-label={`${zh ? '删除工具' : 'Delete tool'} ${tool.name}`} className="rounded p-1 text-rose-500" onClick={() => void window.electron.customToolsDelete({ id: tool.id }).then(load)}><FiTrash2 /></button></div>)}</section>
    </div>
  );
};
