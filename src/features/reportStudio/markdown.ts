import { formatReportSourceAnchor } from './sourceDisplay';
import { getReportTemplate } from './templates';
import type { ReportBlock, ReportDraft, ReportEvidenceCitation } from './types';

function clean(value: string): string {
  return value.replace(/\r\n?/g, '\n').trim();
}

function tableCell(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\r\n?|\n/g, '<br>');
}

function citationMarkdown(citation: ReportEvidenceCitation): string[] {
  const lines = [`> 声明 ${citation.claimId}：${clean(citation.claimText)}`];
  for (const source of citation.sources) {
    lines.push(`> [${source.ref}] ${source.title} · ${source.relation} · ${formatReportSourceAnchor(source.anchor)}`);
    if (source.anchor.excerpt) lines.push(`> 原文：${clean(source.anchor.excerpt)}`);
  }
  return lines;
}

export function reportBlockToMarkdown(block: ReportBlock): string {
  const lines = [`## ${clean(block.title) || block.kind}`, ''];
  switch (block.kind) {
    case 'summary':
    case 'appendix':
      lines.push(clean(block.text), '');
      break;
    case 'facts':
      for (const fact of block.facts) lines.push(`- ${clean(fact.text)}`);
      lines.push('');
      break;
    case 'timeline':
      for (const event of block.events) lines.push(`- ${clean(event.date) || '未定时间'} · ${clean(event.text)}`);
      lines.push('');
      break;
    case 'diff':
      lines.push('**删除 / 旧文本**', '', clean(block.before), '', '**插入 / 新文本**', '', clean(block.after), '');
      lines.push(`> Word 修订：${block.author} · ${block.changedAt}`, '');
      break;
    case 'table':
      if (block.columns.length) {
        lines.push(`| ${block.columns.map(tableCell).join(' | ')} |`);
        lines.push(`| ${block.columns.map(() => '---').join(' | ')} |`);
        for (const row of block.rows) lines.push(`| ${row.map(tableCell).join(' | ')} |`);
      }
      lines.push('');
      break;
  }
  for (const citation of block.citations) lines.push(...citationMarkdown(citation));
  if (block.citations.length) lines.push('');
  return lines.join('\n');
}

/** Markdown is generated from the same ordered blocks as preview and DOCX. */
export function reportToMarkdown(draft: ReportDraft): string {
  const template = getReportTemplate(draft.templateId);
  const lines = [
    `# ${clean(draft.title) || template.title}`,
    '',
    `> 模板：${template.name} · 正文字体：${draft.style.bodyFont} · 标题字体：${draft.style.headingFont}`,
  ];
  if (clean(draft.style.header)) lines.push(`> 页眉：${clean(draft.style.header)}`);
  if (clean(draft.style.footer)) lines.push(`> 页脚：${clean(draft.style.footer)}`);
  lines.push('');
  for (const block of draft.blocks) lines.push(reportBlockToMarkdown(block));
  return lines.join('\n').replace(/\n{4,}/g, '\n\n\n').trimEnd() + '\n';
}

export const serializeReportMarkdown = reportToMarkdown;
