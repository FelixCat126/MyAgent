import type { SemanticChange, SemanticDiffResult, SemanticDocument, SourceAnchor } from '../semanticDiff/types';
import {
  SEMANTIC_REVIEW_SUGGESTION_KINDS,
  type HybridSemanticInput,
  type HybridSemanticReview,
  type SemanticReviewCandidate,
  type SemanticReviewCitation,
  type SemanticReviewDecisionRequest,
  type SemanticReviewModelIdentity,
  type SemanticReviewStatus,
  type SemanticReviewSuggestion,
} from './types';

const MAX_EXCERPT = 4000;
const MAX_SUGGESTIONS = 100;

interface SourceText {
  path: string;
  text: string;
}

function addSource(target: SourceText[], path: string | undefined, text: unknown): void {
  if (typeof text === 'string' && text) target.push({ path: path || '', text });
}

function documentSources(document: SemanticDocument): SourceText[] {
  const sources: SourceText[] = [];
  for (const segment of document.segments) addSource(sources, segment.path || document.path, segment.text);
  for (const table of document.tables ?? []) {
    for (const row of table.rows) for (const cell of row) {
      if (typeof cell === 'string') addSource(sources, table.path || document.path, cell);
      else {
        addSource(sources, table.path || document.path, cell.value);
        addSource(sources, table.path || document.path, cell.excerpt);
      }
    }
  }
  for (const entry of [...(document.attachments ?? []), ...(document.references ?? [])]) {
    addSource(sources, entry.path || document.path, entry.name);
    addSource(sources, entry.path || document.path, entry.excerpt);
  }
  for (const warning of document.warnings ?? []) addSource(sources, warning.path || document.path, warning.excerpt);
  return sources;
}

function collectDiffAnchors(value: unknown, side: 'left' | 'right', path: string, sources: SourceText[], seen = new Set<object>()): void {
  if (!value || typeof value !== 'object' || seen.has(value)) return;
  seen.add(value);
  if (Array.isArray(value)) {
    for (const item of value) collectDiffAnchors(item, side, path, sources, seen);
    return;
  }
  const record = value as Record<string, unknown>;
  if (record.side === side && typeof record.excerpt === 'string') {
    addSource(sources, typeof record.path === 'string' ? record.path : path, record.excerpt);
  }
  for (const item of Object.values(record)) collectDiffAnchors(item, side, path, sources, seen);
}

function sourcesFor(input: HybridSemanticInput, side: 'left' | 'right'): SourceText[] {
  const document = input[side];
  const path = side === 'left' ? input.diff.leftPath : input.diff.rightPath;
  const sources = documentSources(document);
  collectDiffAnchors(input.diff, side, path || document.path, sources);
  return sources;
}

function validCitation(citation: SemanticReviewCitation, input: HybridSemanticInput): boolean {
  if (!citation || (citation.side !== 'left' && citation.side !== 'right') || typeof citation.excerpt !== 'string') return false;
  const excerpt = citation.excerpt.trim();
  if (!excerpt || excerpt.length > MAX_EXCERPT) return false;
  const document = input[citation.side];
  const diffPath = citation.side === 'left' ? input.diff.leftPath : input.diff.rightPath;
  if (citation.path && citation.path !== document.path && citation.path !== diffPath) {
    const knownPaths = new Set([
      ...document.segments.map((segment) => segment.path),
      ...(document.tables ?? []).map((table) => table.path),
      ...(document.attachments ?? []).map((entry) => entry.path),
      ...(document.references ?? []).map((entry) => entry.path),
    ]);
    if (!knownPaths.has(citation.path)) return false;
  }
  return sourcesFor(input, citation.side).some((source) => {
    if (citation.path && source.path && citation.path !== source.path) return false;
    return source.text.includes(excerpt);
  });
}

function linkedChange(diff: SemanticDiffResult, clauseId: string, changeId: string): SemanticChange | undefined {
  const clause = diff.clauses.find((item) => item.id === clauseId);
  const change = diff.changes.find((item) => item.id === changeId);
  if (!clause || !change) return undefined;
  if (change.clauseId !== clauseId && !clause.changes.some((item) => item.id === changeId)) return undefined;
  return change;
}

function citationKey(citation: SemanticReviewCitation): string {
  return `${citation.side}\u0000${citation.path || ''}\u0000${citation.excerpt.trim()}`;
}

/** Drops untrusted ids and citations. A suggestion without verifiable evidence is dropped as a whole. */
export function verifySemanticReviewCandidates(
  input: HybridSemanticInput,
  candidates: readonly SemanticReviewCandidate[],
): { suggestions: Array<Omit<SemanticReviewSuggestion, 'id' | 'status' | 'note'>>; droppedSuggestions: number; droppedCitations: number } {
  const suggestions: Array<Omit<SemanticReviewSuggestion, 'id' | 'status' | 'note'>> = [];
  const seen = new Set<string>();
  let droppedSuggestions = 0;
  let droppedCitations = 0;
  for (const candidate of candidates.slice(0, MAX_SUGGESTIONS)) {
    const linked = candidate && linkedChange(input.diff, candidate.clauseId, candidate.changeId);
    const validKind = candidate && SEMANTIC_REVIEW_SUGGESTION_KINDS.includes(candidate.kind);
    if (!linked || !validKind || typeof candidate.title !== 'string' || !candidate.title.trim()
      || typeof candidate.rationale !== 'string' || !candidate.rationale.trim() || !Array.isArray(candidate.citations)) {
      droppedSuggestions += 1;
      continue;
    }
    const citations: SemanticReviewCitation[] = [];
    for (const citation of candidate.citations) {
      if (!validCitation(citation, input)) {
        droppedCitations += 1;
        continue;
      }
      const normalized = { side: citation.side, excerpt: citation.excerpt.trim(), ...(citation.path ? { path: citation.path } : {}) };
      if (!citations.some((item) => citationKey(item) === citationKey(normalized))) citations.push(normalized);
    }
    if (!citations.length) {
      droppedSuggestions += 1;
      continue;
    }
    const confidence = typeof candidate.confidence === 'number' && Number.isFinite(candidate.confidence)
      ? Math.max(0, Math.min(1, candidate.confidence))
      : undefined;
    const normalized = {
      kind: candidate.kind,
      title: candidate.title.trim().slice(0, 500),
      rationale: candidate.rationale.trim().slice(0, 6000),
      clauseId: candidate.clauseId,
      changeId: candidate.changeId,
      citations,
      ...(confidence === undefined ? {} : { confidence }),
      source: candidate.source === 'model' ? 'model' as const : 'deterministic' as const,
    };
    const key = `${normalized.source}\u0000${normalized.kind}\u0000${normalized.changeId}\u0000${normalized.rationale}`;
    if (seen.has(key)) continue;
    seen.add(key);
    suggestions.push(normalized);
  }
  return { suggestions, droppedSuggestions, droppedCitations };
}

function deterministicKind(change: SemanticChange): SemanticReviewCandidate['kind'] | null {
  if (change.category === 'subject') return 'subject-alias';
  if (change.category === 'amount') return 'amount-basis';
  if (change.category === 'date' || change.category === 'deadline') return 'date-expression';
  if (change.category === 'responsibility') return 'paraphrase';
  return null;
}

/** Deterministic review is deliberately limited to differently expressed but canonically equal values. */
export function deterministicSemanticReviewCandidates(input: HybridSemanticInput): SemanticReviewCandidate[] {
  const candidates: SemanticReviewCandidate[] = [];
  for (const change of input.diff.changes) {
    const kind = deterministicKind(change);
    if (!kind || !change.clauseId || !change.left || !change.right) continue;
    if (change.normalizedLeft === undefined || change.normalizedLeft !== change.normalizedRight) continue;
    if (change.left.value === change.right.value) continue;
    const citations = [
      { side: 'left' as const, excerpt: change.left.anchor.excerpt || change.left.value, path: change.left.anchor.path },
      { side: 'right' as const, excerpt: change.right.anchor.excerpt || change.right.value, path: change.right.anchor.path },
    ];
    candidates.push({
      kind,
      title: '规范化值一致，请复核原文表达是否真正同义',
      rationale: `左右值经确定性规则均规范化为“${change.normalizedLeft}”，但原文不同；此项仅是复核建议，不会修改差异结果。`,
      clauseId: change.clauseId,
      changeId: change.id,
      citations,
      source: 'deterministic',
    });
  }
  return candidates;
}

export function parseSemanticReviewModelOutput(content: string): SemanticReviewCandidate[] {
  const trimmed = content.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    const start = Math.min(...[trimmed.indexOf('['), trimmed.indexOf('{')].filter((index) => index >= 0));
    const end = Math.max(trimmed.lastIndexOf(']'), trimmed.lastIndexOf('}'));
    if (!Number.isFinite(start) || start < 0 || end <= start) throw new Error('模型复核结果不是有效 JSON');
    parsed = JSON.parse(trimmed.slice(start, end + 1));
  }
  const suggestions = Array.isArray(parsed) ? parsed : (parsed as { suggestions?: unknown })?.suggestions;
  if (!Array.isArray(suggestions)) throw new Error('模型复核结果缺少 suggestions 数组');
  return suggestions.slice(0, MAX_SUGGESTIONS).map((item) => ({
    ...(item as Omit<SemanticReviewCandidate, 'source'>),
    source: 'model' as const,
  }));
}

export interface CreateSemanticReviewOptions {
  id?: string;
  now?: number;
  model?: SemanticReviewModelIdentity;
  createId?: () => string;
}

export function createHybridSemanticReview(
  input: HybridSemanticInput,
  modelCandidates: readonly SemanticReviewCandidate[] = [],
  options: CreateSemanticReviewOptions = {},
): HybridSemanticReview {
  const candidates = [
    ...deterministicSemanticReviewCandidates(input),
    ...modelCandidates.map((candidate) => ({ ...candidate, source: 'model' as const })),
  ];
  const verified = verifySemanticReviewCandidates(input, candidates);
  const createId = options.createId || (() => `suggestion-${verified.suggestions.length + 1}`);
  const suggestions: SemanticReviewSuggestion[] = verified.suggestions.map((candidate, index) => ({
    ...candidate,
    id: options.createId ? createId() : `suggestion-${index + 1}`,
    status: 'pending',
    note: '',
  }));
  const createdAt = options.now ?? Date.now();
  const warnings: string[] = [];
  if (verified.droppedSuggestions) warnings.push(`已剔除 ${verified.droppedSuggestions} 条引用或结构无效的建议`);
  if (verified.droppedCitations) warnings.push(`已剔除 ${verified.droppedCitations} 条无法在对应原文中验证的引用`);
  return {
    version: 1,
    id: options.id || options.createId?.() || `review-${createdAt}`,
    createdAt,
    leftPath: input.diff.leftPath || input.left.path,
    rightPath: input.diff.rightPath || input.right.path,
    ...(options.model ? { model: options.model } : {}),
    suggestions,
    droppedSuggestions: verified.droppedSuggestions,
    droppedCitations: verified.droppedCitations,
    warnings,
    audit: [{ at: createdAt, action: 'created' }],
  };
}

export function decideSemanticReviewSuggestion(
  review: HybridSemanticReview,
  request: Omit<SemanticReviewDecisionRequest, 'reviewId'>,
  now = Date.now(),
): HybridSemanticReview {
  if (request.status !== 'accepted' && request.status !== 'rejected') throw new Error('人工决定只能是 accepted 或 rejected');
  if (!review.suggestions.some((suggestion) => suggestion.id === request.suggestionId)) throw new Error('复核建议不存在');
  const note = (request.note || '').slice(0, 4000);
  return {
    ...review,
    suggestions: review.suggestions.map((suggestion) => suggestion.id === request.suggestionId
      ? { ...suggestion, status: request.status as SemanticReviewStatus, note, reviewedAt: now }
      : suggestion),
    audit: [...review.audit, { at: now, action: request.status, suggestionId: request.suggestionId, ...(note ? { note } : {}) }],
  };
}

function promptClause(clause: SemanticDiffResult['clauses'][number]) {
  return {
    clauseId: clause.id,
    left: clause.left ? { text: clause.left.text, excerpt: clause.left.anchor.excerpt, path: clause.left.anchor.path } : undefined,
    right: clause.right ? { text: clause.right.text, excerpt: clause.right.anchor.excerpt, path: clause.right.anchor.path } : undefined,
    changes: clause.changes.map((change) => ({
      changeId: change.id,
      category: change.category,
      left: change.left ? { value: change.left.value, excerpt: change.left.anchor.excerpt } : undefined,
      right: change.right ? { value: change.right.value, excerpt: change.right.anchor.excerpt } : undefined,
    })),
  };
}

export function createSemanticReviewPrompt(input: HybridSemanticInput): string {
  const context = {
    leftPath: input.diff.leftPath || input.left.path,
    rightPath: input.diff.rightPath || input.right.path,
    clauses: input.diff.clauses.map(promptClause),
    leftSegments: input.left.segments.map((segment) => ({ id: segment.id, path: segment.path || input.left.path, text: segment.text })),
    rightSegments: input.right.segments.map((segment) => ({ id: segment.id, path: segment.path || input.right.path, text: segment.text })),
  };
  return `你是混合语义复核器。只提出同义改写(paraphrase)、主体别名(subject-alias)、责任转移(responsibility-transfer)、责任强度(responsibility-strength)、金额口径(amount-basis)、日期表达(date-expression)六类人工复核建议。不要作法律结论，不要修改 diff，不要创造条款、变化或引文。每条建议必须引用输入中同时存在且相互关联的 clauseId/changeId，并逐字摘录对应 left/right 原文 excerpt；不得规范化、补写或拼接 excerpt。没有可靠建议就返回空数组。只返回 JSON：{"suggestions":[{"kind":"paraphrase|subject-alias|responsibility-transfer|responsibility-strength|amount-basis|date-expression","title":"简短标题","rationale":"复核理由","clauseId":"已有ID","changeId":"已有ID","citations":[{"side":"left|right","excerpt":"逐字原文","path":"可选来源路径"}],"confidence":0.0}]}\n输入：\n${JSON.stringify(context).slice(0, 120000)}`;
}

/** Useful for consumers that need to assert that no review operation mutated the source diff. */
export function semanticDiffSnapshot(diff: SemanticDiffResult): string {
  return JSON.stringify(diff);
}

export function isVerifiedSourceAnchor(anchor: SourceAnchor, input: HybridSemanticInput): boolean {
  return validCitation({ side: anchor.side, excerpt: anchor.excerpt, path: anchor.path }, input);
}
