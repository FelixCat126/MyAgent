import React, { useEffect, useState } from 'react';
import { FiPlay, FiPlus, FiRefreshCw, FiTrash2 } from 'react-icons/fi';
import { useSettingStore } from '../../store/settingStore';
import type { FileOperation, FileTransaction } from './types';

const newOperation = (): FileOperation => ({ id: crypto.randomUUID(), type: 'copy', source: '', target: '', format: 'docx', overwrite: false });
const inputClass = 'w-full rounded-lg border border-stone-300 bg-white px-2 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-900';

export const LocalAutomationPanel: React.FC = () => {
  const locale = useSettingStore((state) => state.locale);
  const zh = locale !== 'en';
  const [root, setRoot] = useState('');
  const [operations, setOperations] = useState<FileOperation[]>([newOperation()]);
  const [plan, setPlan] = useState<FileTransaction | null>(null);
  const [recent, setRecent] = useState<Array<Pick<FileTransaction, 'id' | 'createdAt' | 'status' | 'operations'>>>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const load = async () => setRecent(await window.electron.automationList());
  useEffect(() => { void load(); }, []);

  const preview = async () => {
    setBusy(true); setError('');
    try {
      const result = await window.electron.automationPlan({ root, operations });
      if (result.ok && result.plan) { setPlan(result.plan); setNotice(zh ? '预览已通过，可以执行' : 'Preview passed; ready to execute'); }
      else setError(result.error || 'Preview failed');
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setBusy(false); }
  };

  const execute = async () => {
    if (!plan) { await preview(); return; }
    setBusy(true); setError('');
    try {
      const result = await window.electron.automationExecute({ plan });
      if (result.ok) {
        setNotice(zh ? '事务已完成，可在最近事务中撤销' : 'Transaction completed; undo is available below');
        setPlan(null);
        setOperations([newOperation()]);
        await load();
      } else setError(result.error || 'Execute failed');
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setBusy(false); }
  };

  return (
    <div className="space-y-4" data-testid="local-automation-panel">
      <div><h3 className="text-sm font-medium">{zh ? '事务型本机操作 Agent' : 'Transactional local automation agent'}</h3><p className="mt-1 text-xs text-stone-500 dark:text-slate-400">{zh ? '先预览再执行；源和目标必须位于同一授权目录，失败自动回滚。' : 'Preview before execution. All paths stay inside one authorized directory; failures roll back.'}</p></div>
      <div className="flex gap-2"><input aria-label={zh ? '授权目录' : 'Authorized directory'} className={inputClass} value={root} onChange={(event) => { setRoot(event.target.value); setPlan(null); }} placeholder={zh ? '授权目录（源与目标均在其中）' : 'Authorized directory for source and target'} /><button type="button" className="shrink-0 rounded-lg border border-stone-300 px-3 py-2 text-xs dark:border-slate-600" onClick={() => void window.electron.automationChooseRoot().then((value) => { if (value) setRoot(value); })}>{zh ? '选择目录' : 'Choose'}</button></div>
      <div className="space-y-2">{operations.map((operation, index) => <div key={operation.id} className="space-y-2 rounded-xl border border-stone-200 p-3 dark:border-slate-700"><div className="grid gap-2 sm:grid-cols-[140px_1fr_1fr_auto]"><select aria-label={`${zh ? '操作类型' : 'Operation'} ${index + 1}`} className={inputClass} value={operation.type} onChange={(event) => setOperations((current) => current.map((item, i) => i === index ? { ...item, type: event.target.value as FileOperation['type'] } : item))}><option value="copy">{zh ? '复制' : 'Copy'}</option><option value="move">{zh ? '移动' : 'Move'}</option><option value="convert">{zh ? '格式转换' : 'Convert'}</option></select><input aria-label={`${zh ? '源文件' : 'Source'} ${index + 1}`} className={inputClass} value={operation.source} placeholder={zh ? '源文件相对路径' : 'Source relative path'} onChange={(event) => setOperations((current) => current.map((item, i) => i === index ? { ...item, source: event.target.value } : item))} /><input aria-label={`${zh ? '目标文件' : 'Target'} ${index + 1}`} className={inputClass} value={operation.target} placeholder={zh ? '目标文件相对路径' : 'Target relative path'} onChange={(event) => setOperations((current) => current.map((item, i) => i === index ? { ...item, target: event.target.value } : item))} /><button type="button" aria-label={`${zh ? '删除操作' : 'Remove operation'} ${index + 1}`} className="rounded-lg p-2 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30" onClick={() => setOperations((current) => current.filter((_, i) => i !== index))}><FiTrash2 /></button></div><div className="flex flex-wrap items-center gap-3 text-xs text-stone-500 dark:text-slate-400">{operation.type === 'convert' ? <select aria-label={`${zh ? '目标格式' : 'Target format'} ${index + 1}`} className={inputClass + ' max-w-32'} value={operation.format} onChange={(event) => setOperations((current) => current.map((item, i) => i === index ? { ...item, format: event.target.value as FileOperation['format'] } : item))}>{['docx','pdf','md','txt'].map((format) => <option key={format}>{format}</option>)}</select> : null}<label className="flex items-center gap-1.5"><input type="checkbox" checked={operation.overwrite} onChange={(event) => setOperations((current) => current.map((item, i) => i === index ? { ...item, overwrite: event.target.checked } : item))} />{zh ? '允许覆盖并保留撤销备份' : 'Overwrite with undo backup'}</label></div></div>)}</div>
      <div className="flex flex-wrap gap-2"><button type="button" className="inline-flex items-center gap-1 rounded-lg border border-stone-300 px-3 py-2 text-xs dark:border-slate-600" onClick={() => setOperations((current) => [...current, newOperation()])}><FiPlus />{zh ? '添加操作' : 'Add operation'}</button><button type="button" disabled={busy || !root.trim()} className="rounded-lg border border-primary-300 px-3 py-2 text-xs text-primary-700 disabled:opacity-45 dark:border-primary-700 dark:text-primary-300" onClick={() => void preview()}>{plan ? (zh ? '重新预览' : 'Preview again') : (zh ? '预览事务' : 'Preview transaction')}</button><button type="button" disabled={busy || !plan} className="inline-flex items-center gap-1 rounded-lg bg-primary-600 px-3 py-2 text-xs text-white disabled:opacity-45" onClick={() => void execute()}><FiPlay />{zh ? '执行事务' : 'Execute'}</button></div>
      {error ? <p role="alert" className="text-xs text-rose-600">{error}</p> : null}{notice ? <p role="status" className="text-xs text-emerald-600">{notice}</p> : null}
      {plan ? <section className="rounded-xl border border-primary-200 bg-primary-50/60 p-3 text-xs dark:border-primary-900/50 dark:bg-primary-950/20"><h4 className="font-medium">{zh ? '执行预览' : 'Execution preview'}</h4>{plan.operations.map((operation) => <p key={operation.id} className="mt-1 break-all">{operation.type}: {operation.source} → {operation.target}{operation.format ? ` (${operation.format})` : ''}</p>)}</section> : null}
      <section className="space-y-2"><div className="flex items-center justify-between"><h4 className="text-sm font-medium">{zh ? '最近事务' : 'Recent transactions'}</h4><button type="button" className="rounded p-1 text-stone-500" title={zh ? '刷新' : 'Refresh'} onClick={() => void load()}><FiRefreshCw /></button></div>{recent.map((transaction: Pick<FileTransaction, 'id' | 'createdAt' | 'status' | 'operations'>) => <div key={transaction.id} className="flex items-center gap-2 rounded-lg border border-stone-200 p-2 text-xs dark:border-slate-700"><span className="min-w-0 flex-1 truncate">{transaction.id.slice(0, 8)} · {transaction.status} · {transaction.operations.length} {zh ? '步' : 'steps'}</span>{transaction.status !== 'undone' ? <button type="button" className="rounded-lg border border-stone-300 px-2 py-1 dark:border-slate-600" onClick={() => void window.electron.automationUndo({ id: transaction.id }).then(load)}>{zh ? '撤销' : 'Undo'}</button> : null}</div>)}</section>
    </div>
  );
};
