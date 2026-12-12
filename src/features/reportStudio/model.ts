import { newId } from '../../utils/newId';
import { normalizeSourceAnchor } from '../evidenceGraph/anchors';
import { claimSources } from '../evidenceGraph/graph';
import type { EvidenceGraph } from '../evidenceGraph/types';
import { getReportTemplate, isReportTemplateId, REPORT_BLOCK_LABELS } from './templates';
import {
  REPORT_BLOCK_KINDS,
  type ReportBlock,
  type ReportBlockKind,
  type ReportDocumentStyle,
  type ReportDraft,
  type ReportEvidenceCitation,
  type ReportSourceReference,
  type ReportTemplateId,
} from './types';

const MAX_BLOCKS = 200;
const MAX_CITATIONS_PER_BLOCK = 300;
const MAX_SOURCES_PER_CITATION = 100;
const MAX_FACTS = 500;
const MAX_EVENTS = 500;
const MAX_TABLE_ROWS = 500;
const MAX_TABLE_COLUMNS = 50;

function text(value: unknown, max = 100_000): string {
  return typeof value === 'string' ? value.slice(0, max) : '';
}

function identifier(value: unknown, fallback = newId()): string {
  return text(value, 500).trim() || fallback;
}

function timestamp(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function revisionDate(value: unknown, fallback: string): string {
  // Keep in-progress edits intact; DOCX export supplies a valid ISO fallback if needed.
  return typeof value === 'string' ? text(value, 100) : fallback;
}

function isBlockKind(value: unknown): value is ReportBlockKind {
  return typeof value === 'string' && REPORT_BLOCK_KINDS.includes(value as ReportBlockKind);
}

export function createReportBlock(kind: ReportBlockKind, now = Date.now(), id = newId()): ReportBlock {
  const base = { id, kind, title: REPORT_BLOCK_LABELS[kind], citations: [] };
  switch (kind) {
    case 'summary':
      return { ...base, kind, text: '' };
    case 'appendix':
      return { ...base, kind, text: '' };
    case 'facts':
      return { ...base, kind, facts: [{ id: newId(), text: '' }] };
    case 'timeline':
      return { ...base, kind, events: [{ id: newId(), date: '', text: '' }] };
    case 'diff':
      return {
        ...base,
        kind,
        before: '',
        after: '',
        author: 'MyAgent Report Studio',
        changedAt: new Date(now).toISOString(),
      };
    case 'table':
      return { ...base, kind, columns: ['项目', '内容'], rows: [['', '']] };
  }
}

function normalizeSource(value: unknown): ReportSourceReference | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Record<string, unknown>;
  const anchor = normalizeSourceAnchor(raw.anchor);
  if (!anchor) return undefined;
  const relation = raw.relation === 'contradict' || raw.relation === 'context' ? raw.relation : 'support';
  const capturedAt = typeof raw.capturedAt === 'number' && Number.isFinite(raw.capturedAt) ? raw.capturedAt : undefined;
  return {
    sourceId: identifier(raw.sourceId, identifier(raw.ref, 'source')),
    ref: text(raw.ref, 200).trim() || 'S',
    title: text(raw.title, 2_000).trim() || anchor.path || anchor.url || '来源',
    relation,
    anchor,
    ...(capturedAt !== undefined ? { capturedAt } : {}),
    ...(text(raw.contentHash, 500).trim() ? { contentHash: text(raw.contentHash, 500).trim() } : {}),
    ...(text(raw.version, 500).trim() ? { version: text(raw.version, 500).trim() } : {}),
  };
}

function normalizeCitation(value: unknown): ReportEvidenceCitation | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Record<string, unknown>;
  const claimId = text(raw.claimId, 500).trim();
  const sources = (Array.isArray(raw.sources) ? raw.sources : [])
    .slice(0, MAX_SOURCES_PER_CITATION)
    .map(normalizeSource)
    .filter((source): source is ReportSourceReference => Boolean(source));
  if (!claimId || !sources.length) return undefined;
  return {
    id: identifier(raw.id),
    claimId,
    claimText: text(raw.claimText),
    sources,
  };
}

function normalizeCitations(value: unknown): ReportEvidenceCitation[] {
  const seen = new Set<string>();
  const citations: ReportEvidenceCitation[] = [];
  for (const candidate of Array.isArray(value) ? value.slice(0, MAX_CITATIONS_PER_BLOCK) : []) {
    const citation = normalizeCitation(candidate);
    if (!citation) continue;
    if (seen.has(citation.id)) citation.id = newId();
    seen.add(citation.id);
    citations.push(citation);
  }
  return citations;
}

function itemId(value: unknown): string {
  return value && typeof value === 'object' ? identifier((value as Record<string, unknown>).id) : newId();
}

export function normalizeReportBlock(value: unknown, index = 0): ReportBlock | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Record<string, unknown>;
  if (!isBlockKind(raw.kind)) return undefined;
  const fallback = createReportBlock(raw.kind);
  const base = {
    id: identifier(raw.id, `block-${index + 1}-${newId()}`),
    kind: raw.kind,
    title: typeof raw.title === 'string' ? text(raw.title, 2_000) : fallback.title,
    citations: normalizeCitations(raw.citations),
  };
  switch (raw.kind) {
    case 'summary':
      return { ...base, kind: raw.kind, text: text(raw.text) };
    case 'appendix':
      return { ...base, kind: raw.kind, text: text(raw.text) };
    case 'facts': {
      const facts = (Array.isArray(raw.facts) ? raw.facts : []).slice(0, MAX_FACTS).map((fact) => ({
        id: itemId(fact),
        text: fact && typeof fact === 'object' ? text((fact as Record<string, unknown>).text) : text(fact),
      }));
      return { ...base, kind: raw.kind, facts };
    }
    case 'timeline': {
      const events = (Array.isArray(raw.events) ? raw.events : []).slice(0, MAX_EVENTS).map((event) => {
        const value = event && typeof event === 'object' ? event as Record<string, unknown> : {};
        return { id: itemId(event), date: text(value.date, 200), text: text(value.text) };
      });
      return { ...base, kind: raw.kind, events };
    }
    case 'diff':
      return {
        ...base,
        kind: raw.kind,
        before: text(raw.before),
        after: text(raw.after),
        author: text(raw.author, 500) || 'MyAgent Report Studio',
        changedAt: revisionDate(raw.changedAt, new Date(0).toISOString()),
      };
    case 'table': {
      const columns = (Array.isArray(raw.columns) ? raw.columns : []).slice(0, MAX_TABLE_COLUMNS).map((column) => text(column, 2_000));
      const rows = (Array.isArray(raw.rows) ? raw.rows : []).slice(0, MAX_TABLE_ROWS).map((row) => {
        const cells = Array.isArray(row) ? row.slice(0, columns.length).map((cell) => text(cell)) : [];
        while (cells.length < columns.length) cells.push('');
        return cells;
      });
      return { ...base, kind: raw.kind, columns, rows };
    }
  }
}

export interface CreateReportDraftOptions {
  id?: string;
  now?: number;
}

export function createReportDraft(templateId: ReportTemplateId = 'case-review', options: CreateReportDraftOptions = {}): ReportDraft {
  const template = getReportTemplate(templateId);
  const now = options.now ?? Date.now();
  return {
    id: options.id || newId(),
    title: template.title,
    templateId: template.id,
    style: { ...template.style },
    blocks: template.blockKinds.map((kind) => createReportBlock(kind, now)),
    createdAt: now,
    updatedAt: now,
  };
}

function normalizeStyle(value: unknown, templateId: ReportTemplateId): ReportDocumentStyle {
  const fallback = getReportTemplate(templateId).style;
  const raw = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  return {
    bodyFont: typeof raw.bodyFont === 'string' ? text(raw.bodyFont, 300) : fallback.bodyFont,
    headingFont: typeof raw.headingFont === 'string' ? text(raw.headingFont, 300) : fallback.headingFont,
    header: typeof raw.header === 'string' ? text(raw.header, 5_000) : fallback.header,
    footer: typeof raw.footer === 'string' ? text(raw.footer, 5_000) : fallback.footer,
  };
}

/** Accept persisted/IPC data without allowing malformed entries to break hydration or export. */
export function normalizeReportDraft(value: unknown): ReportDraft {
  if (!value || typeof value !== 'object') return createReportDraft();
  const raw = value as Record<string, unknown>;
  const templateId = isReportTemplateId(raw.templateId) ? raw.templateId : 'case-review';
  const template = getReportTemplate(templateId);
  const createdAt = timestamp(raw.createdAt, Date.now());
  const seen = new Set<string>();
  const blocks: ReportBlock[] = [];
  for (const candidate of Array.isArray(raw.blocks) ? raw.blocks.slice(0, MAX_BLOCKS) : []) {
    const block = normalizeReportBlock(candidate, blocks.length);
    if (!block) continue;
    if (seen.has(block.id)) block.id = newId();
    seen.add(block.id);
    blocks.push(block);
  }
  return {
    id: identifier(raw.id),
    title: typeof raw.title === 'string' ? text(raw.title, 5_000) : template.title,
    templateId,
    style: normalizeStyle(raw.style, templateId),
    blocks,
    createdAt,
    updatedAt: timestamp(raw.updatedAt, createdAt),
  };
}

/** Capture the selected claim and every valid claim-source edge as a durable citation. */
export function createCitationFromEvidenceClaim(
  graph: EvidenceGraph,
  claimId: string,
  id = newId(),
): ReportEvidenceCitation {
  const claim = graph.claims.find((candidate) => candidate.id === claimId);
  if (!claim) throw new Error('证据声明不存在或已移出当前范围');
  const sources = claimSources(graph, claimId).map(({ edge, source }): ReportSourceReference => ({
    sourceId: source.id,
    ref: source.ref,
    title: source.title,
    relation: edge.relation,
    anchor: { ...edge.anchor },
    ...(source.capturedAt !== undefined ? { capturedAt: source.capturedAt } : {}),
    ...(source.contentHash ? { contentHash: source.contentHash } : {}),
    ...(source.version ? { version: source.version } : {}),
  }));
  if (!sources.length) throw new Error('该声明没有有效的 claim-source 回链，不能作为已核验引用插入');
  return { id, claimId: claim.id, claimText: claim.text, sources };
}
