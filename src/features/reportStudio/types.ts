import type { EvidenceRelation, SourceAnchor } from '../evidenceGraph/types';

export const REPORT_BLOCK_KINDS = ['summary', 'facts', 'timeline', 'diff', 'table', 'appendix'] as const;
export type ReportBlockKind = (typeof REPORT_BLOCK_KINDS)[number];

export const REPORT_TEMPLATE_IDS = ['case-review', 'contract-diff', 'research-evidence'] as const;
export type ReportTemplateId = (typeof REPORT_TEMPLATE_IDS)[number];

export interface ReportSourceReference {
  sourceId: string;
  ref: string;
  title: string;
  relation: EvidenceRelation;
  anchor: SourceAnchor;
  capturedAt?: number;
  contentHash?: string;
  version?: string;
}

/** A durable snapshot: exports remain complete if the evidence graph later changes. */
export interface ReportEvidenceCitation {
  id: string;
  claimId: string;
  claimText: string;
  sources: ReportSourceReference[];
}

interface ReportBlockBase<Kind extends ReportBlockKind> {
  id: string;
  kind: Kind;
  title: string;
  citations: ReportEvidenceCitation[];
}

export interface ReportFact {
  id: string;
  text: string;
}

export interface ReportTimelineEvent {
  id: string;
  date: string;
  text: string;
}

export interface SummaryReportBlock extends ReportBlockBase<'summary'> {
  text: string;
}

export interface FactsReportBlock extends ReportBlockBase<'facts'> {
  facts: ReportFact[];
}

export interface TimelineReportBlock extends ReportBlockBase<'timeline'> {
  events: ReportTimelineEvent[];
}

export interface DiffReportBlock extends ReportBlockBase<'diff'> {
  before: string;
  after: string;
  author: string;
  changedAt: string;
}

export interface TableReportBlock extends ReportBlockBase<'table'> {
  columns: string[];
  rows: string[][];
}

export interface AppendixReportBlock extends ReportBlockBase<'appendix'> {
  text: string;
}

export type ReportBlock =
  | SummaryReportBlock
  | FactsReportBlock
  | TimelineReportBlock
  | DiffReportBlock
  | TableReportBlock
  | AppendixReportBlock;

/** Kind-specific editable fields; identity and citations use dedicated store actions. */
export interface ReportBlockPatch {
  title?: string;
  text?: string;
  facts?: ReportFact[];
  events?: ReportTimelineEvent[];
  before?: string;
  after?: string;
  author?: string;
  changedAt?: string;
  columns?: string[];
  rows?: string[][];
}

export interface ReportDocumentStyle {
  bodyFont: string;
  headingFont: string;
  header: string;
  footer: string;
}

export interface ReportTemplate {
  id: ReportTemplateId;
  name: string;
  description: string;
  title: string;
  style: ReportDocumentStyle;
  blockKinds: ReportBlockKind[];
}

export interface ReportDraft {
  id: string;
  title: string;
  templateId: ReportTemplateId;
  style: ReportDocumentStyle;
  blocks: ReportBlock[];
  createdAt: number;
  updatedAt: number;
}

export interface ReportExportRequest {
  draft: ReportDraft;
  /** Isolated release-tour only; production ignores renderer paths and always uses a save dialog. */
  outputPath?: string;
}

export type ReportExportResponse =
  | { ok: true; path: string }
  | { ok: false; error?: string; canceled?: boolean };
