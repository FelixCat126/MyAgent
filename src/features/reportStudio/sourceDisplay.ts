import type { SourceAnchor } from '../evidenceGraph/types';

/** Compact source display for formal reports; artifact paths remain in the durable draft, not inline in prose. */
export function formatReportSourceAnchor(anchor: SourceAnchor): string {
  const target = anchor.url || anchor.path || anchor.domPath || anchor.textPath || anchor.screenshotPath || '来源位置未提供';
  const parts: string[] = [];
  if (anchor.line !== undefined) parts.push(anchor.endLine !== undefined && anchor.endLine !== anchor.line ? `line ${anchor.line}–${anchor.endLine}` : `line ${anchor.line}`);
  if (anchor.page !== undefined) parts.push(`第${anchor.page}页`);
  if (anchor.sheet) parts.push(anchor.cell ? `${anchor.sheet}!${anchor.cell}` : anchor.sheet);
  else if (anchor.cell) parts.push(anchor.cell);
  return parts.length ? `${target}#${parts.join(' · ')}` : target;
}
