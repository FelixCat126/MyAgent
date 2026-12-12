import type { LegalSourceDocument, LegalSourceRef, SourcedField } from './types';

export function normalizedText(value: string): string {
  return value.replace(/\s+/g, '').replace(/[：:]/g, '：');
}

export function sourceRef(document: LegalSourceDocument, excerpt: string, locator: string): LegalSourceRef {
  const clean = excerpt.trim();
  if (!clean || !normalizedText(document.text).includes(normalizedText(clean))) throw new Error(`来源摘录无法定位：${document.name}`);
  return { documentId: document.id, path: document.snapshotPaths?.text || document.path, locator, excerpt: clean, ...(document.sourceUrl ? { url: document.sourceUrl } : {}) };
}

export function sourcedField(document: LegalSourceDocument, id: string, label: string, value: string, excerpt: string, locator: string, status: SourcedField['status'] = 'filled', note?: string): SourcedField {
  return { id, label, value: value.trim(), status, sourceRefs: [sourceRef(document, excerpt, locator)], ...(note ? { note } : {}) };
}

export function missingField(id: string, label: string, value: string, note: string): SourcedField {
  return { id, label, value, status: 'missing', sourceRefs: [], note };
}

export function reviewField(field: SourcedField, note: string): SourcedField {
  return { ...field, status: field.status === 'missing' ? 'missing' : 'needs-review', note };
}

export function lineMatch(document: LegalSourceDocument, pattern: RegExp): { line: string; lineNumber: number; match: RegExpMatchArray } | undefined {
  const lines = document.text.split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].trim();
    const original = line.match(pattern);
    if (original) return { line, lineNumber: index + 1, match: original };
    // OCR often inserts spaces inside labels and dates ("价 税 合计", "2026 年 4 月").
    // Match a compact copy but always retain the original line as the source excerpt.
    const compact = line.replace(/\s+/g, '').match(pattern);
    if (compact) return { line, lineNumber: index + 1, match: compact };
  }
  return undefined;
}

export function fieldFromLine(document: LegalSourceDocument, id: string, label: string, pattern: RegExp, group = 1, status: SourcedField['status'] = 'filled'): SourcedField | undefined {
  const found = lineMatch(document, pattern);
  if (!found || !found.match[group]?.trim()) return undefined;
  return sourcedField(document, id, label, found.match[group], found.line, `L${found.lineNumber}`, status);
}

export function parseMoney(value: string): string | undefined {
  const cleaned = value.replace(/[,，\s￥¥元]/g, '');
  if (!/^-?\d+(?:\.\d{1,2})?$/.test(cleaned)) return undefined;
  return cleaned;
}

export function extractUrls(text: string): string[] {
  return [...new Set((text.match(/https?:\/\/[^\s<>"'）)】]+/gi) ?? []).map((item) => item.replace(/[，。；、]+$/g, '')))].slice(0, 10);
}
