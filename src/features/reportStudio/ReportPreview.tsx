import React from 'react';
import { formatSourceAnchor } from '../evidenceGraph/anchors';
import type { ReportBlock, ReportDraft } from './types';

function PreviewBlock({ block, headingFont }: { block: ReportBlock; headingFont: string }): React.ReactElement {
  return (
    <section className="border-b border-stone-200 py-4 last:border-0" data-testid={`report-preview-block-${block.id}`}>
      <h2 className="mb-3 text-lg font-semibold" style={{ fontFamily: headingFont || undefined }}>{block.title || block.kind}</h2>
      {block.kind === 'summary' || block.kind === 'appendix' ? <p className="whitespace-pre-wrap">{block.text}</p> : null}
      {block.kind === 'facts' ? <ul className="list-disc space-y-1 pl-5">{block.facts.map((fact) => <li key={fact.id} className="whitespace-pre-wrap">{fact.text}</li>)}</ul> : null}
      {block.kind === 'timeline' ? <ol className="space-y-2 border-l border-stone-300 pl-4">{block.events.map((event) => <li key={event.id}><time className="mr-2 font-medium">{event.date || '未定时间'}</time><span className="whitespace-pre-wrap">{event.text}</span></li>)}</ol> : null}
      {block.kind === 'diff' ? <div className="space-y-2 rounded-lg bg-stone-50 p-3">
        <p><span className="mr-2 text-xs font-semibold">删除</span><del className="whitespace-pre-wrap">{block.before}</del></p>
        <p><span className="mr-2 text-xs font-semibold">插入</span><ins className="whitespace-pre-wrap">{block.after}</ins></p>
        <p className="text-xs text-stone-500">{block.author} · {block.changedAt} · DOCX 中为可接受/拒绝的原生修订</p>
      </div> : null}
      {block.kind === 'table' && block.columns.length ? <div className="overflow-x-auto"><table className="w-full border-collapse text-left text-sm"><thead><tr>{block.columns.map((column, index) => <th key={index} className="border border-stone-300 bg-stone-50 p-2">{column}</th>)}</tr></thead><tbody>{block.rows.map((row, rowIndex) => <tr key={rowIndex}>{row.map((cell, cellIndex) => <td key={cellIndex} className="border border-stone-300 p-2 align-top">{cell}</td>)}</tr>)}</tbody></table></div> : null}
      {block.citations.length ? <div className="mt-4 space-y-3 rounded-lg bg-sky-50/60 p-3 text-xs">
        {block.citations.map((citation) => <article key={citation.id} data-testid={`preview-citation-${citation.id}`}>
          <p className="font-medium">声明 {citation.claimId}：{citation.claimText}</p>
          <ul className="mt-1 space-y-1">{citation.sources.map((source, sourceIndex) => <li key={`${source.sourceId}-${source.relation}-${sourceIndex}`}>
            <span>[{source.ref}] {source.title} · {source.relation}</span>
            <span className="block break-all text-sky-800">{formatSourceAnchor(source.anchor)}</span>
            {source.anchor.excerpt ? <q className="block text-stone-600">{source.anchor.excerpt}</q> : null}
          </li>)}</ul>
        </article>)}
      </div> : null}
    </section>
  );
}

export const ReportPreview: React.FC<{ draft: ReportDraft }> = ({ draft }) => (
  <article
    className="mx-auto min-h-[560px] max-w-[820px] bg-white p-8 text-stone-900 shadow-sm"
    style={{ fontFamily: draft.style.bodyFont || undefined }}
    data-testid="report-preview"
  >
    <header className="border-b border-stone-300 pb-3 text-xs text-stone-500" style={{ fontFamily: draft.style.headingFont || undefined }}>{draft.style.header}</header>
    <h1 className="py-8 text-center text-3xl font-bold" style={{ fontFamily: draft.style.headingFont || undefined }}>{draft.title}</h1>
    <div>{draft.blocks.map((block) => <PreviewBlock key={block.id} block={block} headingFont={draft.style.headingFont} />)}</div>
    <footer className="border-t border-stone-300 pt-3 text-center text-xs text-stone-500">{draft.style.footer}</footer>
  </article>
);
