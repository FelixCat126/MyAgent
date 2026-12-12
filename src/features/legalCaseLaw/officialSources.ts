import type { ResearchBrowserSession } from '../../../electron/ipc/researchBrowser';
import type { CaseLawDocument, CaseLawIndex } from './types';
import { isOfficialCaseUrl, parseCaseTextSections, validateCaseDocument, caseContentHash } from './indexStore';

function extractMarkedText(text: string, startMarker: string, endMarker?: string): string {
  const start = text.indexOf(startMarker);
  if (start < 0) throw new Error(`官方批次正文未找到当前案例标题：${startMarker}`);
  const end = endMarker ? text.indexOf(endMarker, start + startMarker.length) : -1;
  return text.slice(start, end < 0 ? text.length : end).trim();
}

function parseTypicalSections(text: string): CaseLawDocument['sections'] {
  const part = (start: string, end?: string) => {
    const from = text.indexOf(start);
    if (from < 0) return '';
    const to = end ? text.indexOf(end, from + start.length) : -1;
    return text.slice(from + start.length, to < 0 ? text.length : to);
  };
  const paragraphs = (value: string) => value.split(/\r?\n+/).map((line) => line.trim()).filter(Boolean);
  return {
    headnotes: [],
    facts: paragraphs(part('（一）基本案情', '（二）裁判结果')),
    disposition: paragraphs(part('（二）裁判结果', '（三）典型意义')),
    reasoning: paragraphs(part('（三）典型意义', undefined)),
  };
}

export async function captureOfficialCase(session: ResearchBrowserSession, seed: CaseLawDocument, signal: AbortSignal): Promise<CaseLawDocument> {
  try {
    if (!isOfficialCaseUrl(seed.officialUrl)) throw new Error('案例来源不在官方域名白名单');
    const captured = await session.capture({ url: seed.officialUrl, title: seed.title, snippet: '', depth: 0, origin: 'seed' }, seed.id.replace(/[^a-zA-Z0-9_-]/g, '-'), signal);
    if (!isOfficialCaseUrl(captured.url)) throw new Error('官方页面重定向到了非官方地址');
    const extractedText = seed.extraction ? extractMarkedText(captured.text, seed.extraction.startMarker, seed.extraction.endMarker) : captured.text;
    const candidate: CaseLawDocument = {
      ...seed,
      officialUrl: captured.url,
      fullText: extractedText,
      contentHash: caseContentHash(extractedText),
      capturedAt: captured.capturedAt,
      sections: seed.extraction?.sectionStyle === 'typical' ? parseTypicalSections(extractedText) : parseCaseTextSections(extractedText),
      sourceVerified: true,
      snapshotPaths: { text: captured.textPath, dom: captured.domPath, screenshot: captured.screenshotPath },
    };
    const errors = validateCaseDocument(candidate);
    if (errors.length) return { ...candidate, sourceVerified: false, verificationError: errors.join('；') };
    return candidate;
  } catch (error) {
    return { ...seed, sourceVerified: false, verificationError: error instanceof Error ? error.message : String(error) };
  }
}

export function mergeRefreshedCases(existing: CaseLawDocument[], refreshed: CaseLawDocument[]): { cases: CaseLawDocument[]; warnings: string[] } {
  const byId = new Map(existing.map((item) => [item.id, item]));
  const warnings: string[] = [];
  for (const candidate of refreshed) {
    const previous = byId.get(candidate.id);
    if (candidate.sourceVerified || !previous) byId.set(candidate.id, candidate);
    else {
      warnings.push(`${candidate.title}：本次官方核验失败，保留上一有效版本。${candidate.verificationError ?? ''}`);
      byId.set(candidate.id, { ...previous, verificationError: candidate.verificationError });
    }
  }
  return { cases: [...byId.values()], warnings };
}

export function mergeRefreshedIndex(existing: CaseLawIndex, refreshed: CaseLawDocument[], libraryVersion: string, updatedAt: number): { index: CaseLawIndex; warnings: string[] } {
  const merged = mergeRefreshedCases(existing.cases, refreshed);
  return { index: { ...existing, libraryVersion, updatedAt, cases: merged.cases }, warnings: merged.warnings };
}
