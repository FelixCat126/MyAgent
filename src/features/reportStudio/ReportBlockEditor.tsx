import React from 'react';
import { FiPlus, FiTrash2 } from 'react-icons/fi';
import { newId } from '../../utils/newId';
import { formatSourceAnchor } from '../evidenceGraph/anchors';
import type { ReportBlock, ReportBlockPatch } from './types';

const inputClass = 'mt-1 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-900';
const smallButton = 'inline-flex items-center gap-1 rounded-lg border border-stone-300 px-2 py-1 text-[11px] hover:bg-stone-50 dark:border-slate-600 dark:hover:bg-slate-800';

interface ReportBlockEditorProps {
  block: ReportBlock;
  index: number;
  onChange: (patch: ReportBlockPatch) => void;
  onRemoveCitation: (citationId: string) => void;
}

export const ReportBlockEditor: React.FC<ReportBlockEditorProps> = ({ block, index, onChange, onRemoveCitation }) => (
  <div className="space-y-3">
    <label className="block text-[11px] text-stone-500">区块标题
      <input aria-label={`区块标题 ${index + 1}`} className={inputClass} value={block.title} onChange={(event) => onChange({ title: event.target.value })} />
    </label>

    {block.kind === 'summary' || block.kind === 'appendix' ? <label className="block text-[11px] text-stone-500">正文
      <textarea aria-label={`区块正文 ${index + 1}`} className={`${inputClass} min-h-28`} value={block.text} onChange={(event) => onChange({ text: event.target.value })} />
    </label> : null}

    {block.kind === 'facts' ? <div className="space-y-2">
      {block.facts.map((fact, factIndex) => <div key={fact.id} className="flex items-start gap-2">
        <textarea aria-label={`事实 ${index + 1}-${factIndex + 1}`} className={`${inputClass} mt-0 min-h-16`} value={fact.text} onChange={(event) => onChange({ facts: block.facts.map((item) => item.id === fact.id ? { ...item, text: event.target.value } : item) })} />
        <button type="button" aria-label={`删除事实 ${index + 1}-${factIndex + 1}`} className={smallButton} onClick={() => onChange({ facts: block.facts.filter((item) => item.id !== fact.id) })}><FiTrash2 /></button>
      </div>)}
      <button type="button" className={smallButton} onClick={() => onChange({ facts: [...block.facts, { id: newId(), text: '' }] })}><FiPlus />添加事实</button>
    </div> : null}

    {block.kind === 'timeline' ? <div className="space-y-2">
      {block.events.map((event, eventIndex) => <div key={event.id} className="grid gap-2 sm:grid-cols-[150px_1fr_auto]">
        <input aria-label={`时间 ${index + 1}-${eventIndex + 1}`} className={`${inputClass} mt-0`} value={event.date} placeholder="2026-10-27 或 阶段" onChange={(e) => onChange({ events: block.events.map((item) => item.id === event.id ? { ...item, date: e.target.value } : item) })} />
        <textarea aria-label={`事件 ${index + 1}-${eventIndex + 1}`} className={`${inputClass} mt-0 min-h-16`} value={event.text} onChange={(e) => onChange({ events: block.events.map((item) => item.id === event.id ? { ...item, text: e.target.value } : item) })} />
        <button type="button" aria-label={`删除事件 ${index + 1}-${eventIndex + 1}`} className={smallButton} onClick={() => onChange({ events: block.events.filter((item) => item.id !== event.id) })}><FiTrash2 /></button>
      </div>)}
      <button type="button" className={smallButton} onClick={() => onChange({ events: [...block.events, { id: newId(), date: '', text: '' }] })}><FiPlus />添加事件</button>
    </div> : null}

    {block.kind === 'diff' ? <div className="space-y-3">
      <div className="grid gap-3 md:grid-cols-2">
        <label className="text-[11px] text-stone-500">旧文本（w:del）<textarea aria-label={`旧文本 ${index + 1}`} className={`${inputClass} min-h-28`} value={block.before} onChange={(event) => onChange({ before: event.target.value })} /></label>
        <label className="text-[11px] text-stone-500">新文本（w:ins）<textarea aria-label={`新文本 ${index + 1}`} className={`${inputClass} min-h-28`} value={block.after} onChange={(event) => onChange({ after: event.target.value })} /></label>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-[11px] text-stone-500">修订作者<input aria-label={`修订作者 ${index + 1}`} className={inputClass} value={block.author} onChange={(event) => onChange({ author: event.target.value })} /></label>
        <label className="text-[11px] text-stone-500">修订时间（ISO 日期）<input aria-label={`修订时间 ${index + 1}`} className={inputClass} value={block.changedAt} onChange={(event) => onChange({ changedAt: event.target.value })} /></label>
      </div>
      <p className="rounded-lg bg-blue-50 p-2 text-[11px] text-blue-800 dark:bg-blue-950/30 dark:text-blue-200">DOCX 将写入带唯一 id、author、date 的 w:del / w:ins；此处颜色仅用于编辑预览。</p>
    </div> : null}

    {block.kind === 'table' ? <div className="space-y-3">
      <div className="overflow-x-auto">
        <table className="min-w-full border-collapse"><thead><tr>{block.columns.map((column, columnIndex) => <th key={columnIndex} className="border border-stone-200 p-1 dark:border-slate-700">
          <input aria-label={`表头 ${index + 1}-${columnIndex + 1}`} className="min-w-24 bg-transparent p-1 text-xs font-medium" value={column} onChange={(event) => onChange({ columns: block.columns.map((item, itemIndex) => itemIndex === columnIndex ? event.target.value : item) })} />
          <button type="button" aria-label={`删除列 ${index + 1}-${columnIndex + 1}`} className="ml-1 text-rose-600" onClick={() => onChange({ columns: block.columns.filter((_item, itemIndex) => itemIndex !== columnIndex), rows: block.rows.map((row) => row.filter((_cell, itemIndex) => itemIndex !== columnIndex)) })}><FiTrash2 /></button>
        </th>)}</tr></thead><tbody>{block.rows.map((row, rowIndex) => <tr key={rowIndex}>{row.map((cell, cellIndex) => <td key={cellIndex} className="border border-stone-200 p-1 dark:border-slate-700"><textarea aria-label={`单元格 ${index + 1}-${rowIndex + 1}-${cellIndex + 1}`} className="min-h-12 min-w-24 bg-transparent p-1 text-xs" value={cell} onChange={(event) => onChange({ rows: block.rows.map((item, itemIndex) => itemIndex === rowIndex ? item.map((value, valueIndex) => valueIndex === cellIndex ? event.target.value : value) : item) })} /></td>)}<td className="border border-stone-200 p-1 dark:border-slate-700"><button type="button" aria-label={`删除行 ${index + 1}-${rowIndex + 1}`} className="text-rose-600" onClick={() => onChange({ rows: block.rows.filter((_item, itemIndex) => itemIndex !== rowIndex) })}><FiTrash2 /></button></td></tr>)}</tbody></table>
      </div>
      <div className="flex gap-2"><button type="button" className={smallButton} onClick={() => onChange({ rows: [...block.rows, block.columns.map(() => '')] })}><FiPlus />添加行</button><button type="button" className={smallButton} onClick={() => onChange({ columns: [...block.columns, `列 ${block.columns.length + 1}`], rows: block.rows.map((row) => [...row, '']) })}><FiPlus />添加列</button></div>
    </div> : null}

    {block.citations.length ? <div className="space-y-2 rounded-lg border border-sky-200 bg-sky-50/50 p-3 dark:border-sky-900 dark:bg-sky-950/20">
      <h4 className="text-xs font-semibold">声明与来源快照（{block.citations.length}）</h4>
      {block.citations.map((citation) => <article key={citation.id} className="rounded-lg bg-white p-2 text-[11px] dark:bg-slate-900/70">
        <div className="flex items-start justify-between gap-2"><p><span className="mr-2 text-stone-400">{citation.claimId}</span>{citation.claimText}</p><button type="button" aria-label={`删除引用 ${citation.id}`} className="shrink-0 text-rose-600" onClick={() => onRemoveCitation(citation.id)}><FiTrash2 /></button></div>
        <ul className="mt-2 space-y-1">{citation.sources.map((source, sourceIndex) => <li key={`${source.sourceId}-${source.relation}-${sourceIndex}`} className="break-all text-sky-700 dark:text-sky-300">[{source.ref}] {source.title} · {source.relation} · {formatSourceAnchor(source.anchor)}</li>)}</ul>
      </article>)}
    </div> : null}
  </div>
);
