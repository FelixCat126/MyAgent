import type { SourceAnchor } from './types';

export const MAX_EVIDENCE_BUNDLES = 40;
export const MAX_SOURCES_PER_BUNDLE = 300;
export const MAX_CLAIMS_PER_BUNDLE = 800;
export const MAX_EDGES_PER_BUNDLE = 2000;
export const MAX_COVERAGE_PER_BUNDLE = 400;
export const MAX_CONFLICTS_PER_BUNDLE = 400;
export const MAX_INVALID_CITATIONS_PER_BUNDLE = 800;
export const MAX_WARNINGS_PER_BUNDLE = 100;
export const MAX_CLAIM_TEXT = 4000;
export const MAX_EXCERPT_TEXT = 4000;

const PLACEHOLDER_PATH = /^(?:-|—|unknown|none|null|undefined|n\/?a|source|待补充|未知|来源|无)$/i;

export function cleanText(value: unknown, max = MAX_CLAIM_TEXT): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

export function optionalMatterId(value: unknown): string | undefined {
  const matterId = cleanText(value, 300);
  return matterId || undefined;
}

export function finiteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

export function positiveInteger(value: unknown): number | undefined {
  const number = finiteNumber(value);
  return number !== undefined && number >= 1 ? Math.floor(number) : undefined;
}

export function nonNegativeNumber(value: unknown): number | undefined {
  const number = finiteNumber(value);
  return number !== undefined && number >= 0 ? number : undefined;
}

export function stableHash(value: string): string {
  let left = 0x811c9dc5;
  let right = 0x9e3779b9;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    left = Math.imul(left ^ code, 0x01000193);
    right = Math.imul(right ^ code, 0x85ebca6b);
  }
  return `${(left >>> 0).toString(36)}${(right >>> 0).toString(36)}`;
}

export function evidenceId(prefix: string, ...parts: unknown[]): string {
  return `${prefix}-${stableHash(parts.map((part) => String(part ?? '')).join('\u001f'))}`;
}

export function isRealPath(value: unknown): value is string {
  return typeof value === 'string' && Boolean(value.trim()) && !value.includes('\0') && !PLACEHOLDER_PATH.test(value.trim());
}

export function normalizeHttpUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  try {
    const url = new URL(value.trim());
    if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password) return undefined;
    url.hash = '';
    for (const key of [...url.searchParams.keys()]) {
      if (/^(?:utm_|fbclid$|gclid$)/i.test(key)) url.searchParams.delete(key);
    }
    return url.href;
  } catch {
    return undefined;
  }
}

export function canonicalPath(value: string): string {
  let path = value.trim();
  if (path.startsWith('file://')) {
    try { path = decodeURIComponent(new URL(path).pathname); } catch { /* retain the supplied path */ }
  }
  path = path.replace(/\\/g, '/').replace(/\/{2,}/g, '/').replace(/\/$/, '');
  if (/^[A-Z]:\//.test(path)) path = `${path[0].toLowerCase()}${path.slice(1)}`;
  return path || value.trim();
}

function optionalPath(value: unknown): string | undefined {
  return isRealPath(value) ? value.trim() : undefined;
}

/** Clone and sanitize untrusted/persisted anchors without inventing locations. */
export function normalizeSourceAnchor(value: unknown): SourceAnchor | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const url = normalizeHttpUrl(raw.url);
  const path = optionalPath(raw.path);
  const anchor: SourceAnchor = {
    ...(path ? { path } : {}),
    ...(url ? { url } : {}),
    ...(positiveInteger(raw.page) !== undefined ? { page: positiveInteger(raw.page) } : {}),
    ...(positiveInteger(raw.line) !== undefined ? { line: positiveInteger(raw.line) } : {}),
    ...(positiveInteger(raw.endLine) !== undefined ? { endLine: positiveInteger(raw.endLine) } : {}),
    ...(cleanText(raw.sheet, 300) ? { sheet: cleanText(raw.sheet, 300) } : {}),
    ...(cleanText(raw.cell, 100) ? { cell: cleanText(raw.cell, 100) } : {}),
    ...(cleanText(raw.segmentId, 300) ? { segmentId: cleanText(raw.segmentId, 300) } : {}),
    ...(raw.side === 'left' || raw.side === 'right' ? { side: raw.side } : {}),
    ...(nonNegativeNumber(raw.start) !== undefined ? { start: nonNegativeNumber(raw.start) } : {}),
    ...(nonNegativeNumber(raw.end) !== undefined ? { end: nonNegativeNumber(raw.end) } : {}),
    ...(cleanText(raw.selector, 1000) ? { selector: cleanText(raw.selector, 1000) } : {}),
    ...(optionalPath(raw.screenshotPath) ? { screenshotPath: optionalPath(raw.screenshotPath) } : {}),
    ...(optionalPath(raw.domPath) ? { domPath: optionalPath(raw.domPath) } : {}),
    ...(optionalPath(raw.textPath) ? { textPath: optionalPath(raw.textPath) } : {}),
    ...(cleanText(raw.excerpt, MAX_EXCERPT_TEXT) ? { excerpt: cleanText(raw.excerpt, MAX_EXCERPT_TEXT) } : {}),
  };
  return anchor.path || anchor.url ? anchor : null;
}

export function hasUsableSourceLocator(anchor: SourceAnchor): boolean {
  return anchor.page !== undefined
    || anchor.line !== undefined
    || anchor.cell !== undefined
    || anchor.start !== undefined
    || Boolean(anchor.selector)
    || Boolean(anchor.screenshotPath && isRealPath(anchor.screenshotPath))
    || Boolean(anchor.domPath && isRealPath(anchor.domPath));
}

export function isUsableSourceAnchor(anchor: SourceAnchor | null | undefined): anchor is SourceAnchor {
  return Boolean(anchor && (isRealPath(anchor.path) || normalizeHttpUrl(anchor.url)) && hasUsableSourceLocator(anchor));
}

/** Locate an exact quotation (allowing whitespace layout differences) and return its one-based line. */
export function locateExcerptLine(text: string, excerpt: string): number | undefined {
  const needle = excerpt.trim();
  if (!text || !needle) return undefined;
  let index = text.indexOf(needle);
  if (index < 0 && /\s/.test(needle)) {
    const escape = (part: string) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = needle.split(/\s+/).filter(Boolean).map(escape).join('\\s+');
    if (pattern) {
      const match = new RegExp(pattern).exec(text);
      index = match?.index ?? -1;
    }
  }
  return index >= 0 ? text.slice(0, index).split(/\r\n|\r|\n/).length : undefined;
}

export function sourceDedupeKey(origin: string, anchor: SourceAnchor, contentHash?: string, version?: string): string {
  const base = anchor.url && normalizeHttpUrl(anchor.url)
    ? `url:${normalizeHttpUrl(anchor.url)}`
    : `path:${canonicalPath(anchor.path ?? '')}`;
  return [origin, base, contentHash?.trim() || '', version?.trim() || ''].join('|');
}

export function formatSourceAnchor(anchor: SourceAnchor): string {
  const base = anchor.path || anchor.url || '';
  const locations = [
    anchor.page !== undefined ? `page ${anchor.page}` : '',
    anchor.line !== undefined ? `line ${anchor.line}${anchor.endLine !== undefined && anchor.endLine !== anchor.line ? `–${anchor.endLine}` : ''}` : '',
    anchor.sheet ? `sheet ${anchor.sheet}` : '',
    anchor.cell ? `cell ${anchor.cell}` : '',
    anchor.start !== undefined ? `time ${anchor.start}${anchor.end !== undefined ? `–${anchor.end}` : ''}s` : '',
    anchor.selector ? `DOM ${anchor.selector}` : '',
    anchor.domPath ? `DOM file ${anchor.domPath}` : '',
    anchor.screenshotPath ? `screenshot ${anchor.screenshotPath}` : '',
    anchor.textPath ? `text ${anchor.textPath}` : '',
    anchor.side ? `side ${anchor.side}` : '',
  ].filter(Boolean);
  return `${base}${locations.length ? `#${locations.join('; ')}` : ''}`;
}

export function mergeSourceAnchors(anchors: readonly SourceAnchor[]): SourceAnchor[] {
  const seen = new Set<string>();
  const merged: SourceAnchor[] = [];
  for (const anchor of anchors) {
    const normalized = normalizeSourceAnchor(anchor);
    if (!normalized) continue;
    const key = formatSourceAnchor(normalized);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(normalized);
  }
  return merged;
}
