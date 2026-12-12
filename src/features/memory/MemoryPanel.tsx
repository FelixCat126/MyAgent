import React, { useState } from 'react';
import { FiPlus, FiTrash2 } from 'react-icons/fi';
import { useMemoryStore } from './store';
import type { MemoryKind, MemorySource } from './types';
import { useSettingStore } from '../../store/settingStore';
import { GlobalMemorySection } from './GlobalMemorySection';

const inputClass = 'w-full min-w-0 max-w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-900';

export const MemoryPanel: React.FC = () => {
  const locale = useSettingStore((state) => state.locale);
  const zh = locale !== 'en';
  const { cards, createMemory, updateMemory, deleteMemory, toggleMemory, removeExpired } = useMemoryStore();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [kind, setKind] = useState<MemoryKind>('preference');
  const [source, setSource] = useState<MemorySource>('user-explicit');
  const [content, setContent] = useState('');
  const [sensitive, setSensitive] = useState(false);
  const [expiry, setExpiry] = useState('');

  const save = () => {
    if (!content.trim()) return;
    const payload = { kind, source, content: content.trim(), sensitive, enabled: true, expiresAt: expiry ? new Date(expiry).getTime() : undefined };
    if (editingId) updateMemory(editingId, payload);
    else createMemory(payload);
    setEditingId(null); setContent(''); setSensitive(false); setExpiry('');
  };

  return (
    <div className="min-w-0 space-y-4 [container-type:inline-size]" data-testid="memory-panel">
      <GlobalMemorySection zh={zh} />
      <div><h3 className="text-sm font-medium">{zh ? '可控个人记忆' : 'Controlled personal memory'}</h3><p className="mt-1 text-xs text-stone-500 dark:text-slate-400">{zh ? '仅本机保存；敏感、过期和禁用记忆不会进入模型上下文。' : 'Stored locally only. Sensitive, expired and disabled memories are never injected.'}</p></div>
      <section className="space-y-2 rounded-xl border border-stone-200 p-3 dark:border-slate-700"><div className="grid min-w-0 gap-2 [@container(min-width:28rem)]:grid-cols-2"><select aria-label={zh ? '记忆类型' : 'Memory kind'} className={inputClass} value={kind} onChange={(event) => setKind(event.target.value as MemoryKind)}><option value="preference">{zh ? '偏好' : 'Preference'}</option><option value="project">{zh ? '项目背景' : 'Project'}</option><option value="instruction">{zh ? '明确要求' : 'Instruction'}</option><option value="fact">{zh ? '事实' : 'Fact'}</option></select><select aria-label={zh ? '来源' : 'Source'} className={inputClass} value={source} onChange={(event) => setSource(event.target.value as MemorySource)}><option value="user-explicit">{zh ? '用户明确要求' : 'User explicit'}</option><option value="model-inferred">{zh ? '模型临时推测' : 'Model inferred'}</option></select></div><textarea aria-label={zh ? '记忆内容' : 'Memory content'} className={`${inputClass} min-h-20`} value={content} onChange={(event) => setContent(event.target.value)} placeholder={zh ? '例如：导出法律文档时优先使用 Word，并保留来源' : 'e.g. Prefer Word with sources for legal documents'} /><div className="flex flex-wrap items-center gap-3 text-xs text-stone-600 dark:text-slate-300"><label className="flex items-center gap-1.5"><input type="checkbox" checked={sensitive} onChange={(event) => setSensitive(event.target.checked)} />{zh ? '敏感内容（不自动注入）' : 'Sensitive (never auto-inject)'}</label><label className="flex min-w-0 max-w-full flex-1 basis-full flex-wrap items-center gap-1.5">{zh ? '到期时间（可选）' : 'Expires (optional)'}<input aria-label={zh ? '到期时间' : 'Expiry'} type="datetime-local" className={inputClass} value={expiry} onChange={(event) => setExpiry(event.target.value)} /></label></div><div className="flex flex-wrap gap-2"><button type="button" className="inline-flex items-center gap-1 rounded-lg bg-primary-600 px-3 py-1.5 text-xs text-white" onClick={save}><FiPlus />{editingId ? (zh ? '保存修改' : 'Save changes') : (zh ? '保存记忆' : 'Save memory')}</button>{editingId ? <button type="button" className="rounded-lg border border-stone-300 px-3 py-1.5 text-xs dark:border-slate-600" onClick={() => { setEditingId(null); setContent(''); }}>{zh ? '取消' : 'Cancel'}</button> : null}<button type="button" className="rounded-lg border border-stone-300 px-3 py-1.5 text-xs dark:border-slate-600" onClick={removeExpired}>{zh ? '清理过期记忆' : 'Clear expired'}</button></div></section>
      <div className="space-y-2">{cards.map((card) => <article key={card.id} className={`rounded-xl border border-stone-200 p-3 dark:border-slate-700 ${card.enabled ? '' : 'opacity-55'}`}><div className="flex min-w-0 flex-wrap items-start gap-2"><div className="min-w-0 flex-1 basis-full [@container(min-width:24rem)]:basis-0"><div className="flex flex-wrap items-center gap-1.5 text-[10px] text-stone-500 dark:text-slate-400"><span>{card.kind}</span><span>·</span><span>{card.source === 'user-explicit' ? (zh ? '用户明确' : 'Explicit') : (zh ? '临时推测' : 'Inferred')}</span>{card.sensitive ? <span className="text-amber-600">{zh ? '敏感' : 'Sensitive'}</span> : null}{card.expiresAt ? <span>· {new Date(card.expiresAt).toLocaleDateString()}</span> : null}</div><p className="mt-1 whitespace-pre-wrap break-words text-xs [overflow-wrap:anywhere]">{card.content}</p></div><input aria-label={`${card.content} enabled`} type="checkbox" checked={card.enabled} onChange={() => toggleMemory(card.id)} title={zh ? '启用/禁用' : 'Enable/disable'} /><button type="button" className="rounded-lg border border-stone-300 px-2 py-1 text-xs dark:border-slate-600" onClick={() => { setEditingId(card.id); setKind(card.kind); setSource(card.source); setContent(card.content); setSensitive(card.sensitive); setExpiry(card.expiresAt ? new Date(card.expiresAt - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : ''); }}>{zh ? '编辑' : 'Edit'}</button><button type="button" aria-label={`${zh ? '删除记忆' : 'Delete memory'} ${card.content}`} className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30" onClick={() => deleteMemory(card.id)}><FiTrash2 /></button></div></article>)}</div>
    </div>
  );
};
