import type { WebResearchFinding, WebResearchReport, WebResearchSource } from '../research/types';
import type { InvestigationFact, InvestigationQuestion, InvestigationReport } from '../investigation/report';
import type { KnowledgeSource } from '../../types/knowledge';
import { extractMeetingActionItems, type MeetingActionItem, type MeetingTurn } from '../meeting/transcript';
import type { SemanticChange, SemanticDiffResult, SourceAnchor as SemanticSourceAnchor } from '../semanticDiff/types';
import { BundleBuilder } from './bundleBuilder';
import {
  canonicalPath,
  cleanText,
  evidenceId,
  locateExcerptLine,
  normalizeHttpUrl,
  normalizeSourceAnchor,
  optionalMatterId,
} from './anchors';
import type {
  EvidenceBundle,
  EvidenceBundleInput,
  EvidenceClaim,
  EvidenceRegistrationOptions,
  EvidenceRelation,
  MeetingEvidenceReport,
  SourceAnchor,
} from './types';

function items<T>(value: unknown): T[] {
  return Array.isArray(value) ? value as T[] : [];
}

function createdAt(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function sourceIdsFor(builder: BundleBuilder, claimIds: string[]): string[] {
  const claims = new Set(claimIds);
  return [...new Set(builder.edges.filter((edge) => claims.has(edge.claimId)).map((edge) => edge.sourceId))];
}

export function webResearchReportToEvidenceBundle(report: WebResearchReport, options: EvidenceRegistrationOptions = {}): EvidenceBundle {
  const bundleId = options.bundleId || `research:${cleanText(report.id, 500) || evidenceId('report', report.goal, report.createdAt)}`;
  const builder = new BundleBuilder(bundleId, 'research', cleanText(report.goal, 2000) || 'Web research', createdAt(report.createdAt), optionalMatterId(options.matterId));
  const sources = items<WebResearchSource>(report.sources);
  for (const source of sources.slice(0, 300)) {
    const url = normalizeHttpUrl(source.url);
    const excerpt = cleanText(source.excerpt, 4000);
    const line = locateExcerptLine(String(source.text ?? ''), excerpt);
    const anchor: SourceAnchor | null = url ? {
      url,
      ...(line !== undefined ? { line } : {}),
      ...(cleanText(source.domPath, 4000) ? { domPath: cleanText(source.domPath, 4000) } : {}),
      ...(cleanText(source.screenshotPath, 4000) ? { screenshotPath: cleanText(source.screenshotPath, 4000) } : {}),
      ...(cleanText(source.textPath, 4000) ? { textPath: cleanText(source.textPath, 4000) } : {}),
      ...(excerpt ? { excerpt } : {}),
    } : null;
    builder.addSource({
      ref: String(source.ref ?? ''),
      origin: 'web',
      title: cleanText(source.title, 1000) || url || String(source.ref ?? ''),
      anchor,
      capturedAt: createdAt(source.capturedAt),
      contentHash: cleanText(source.contentHash, 300) || undefined,
      version: url,
    });
  }
  const findings = items<WebResearchFinding>(report.findings);
  findings.forEach((finding, index) => {
    const claim = builder.addClaim({ localId: `finding-${index}-${cleanText(finding.text, 100)}`, kind: 'finding', text: String(finding.text ?? ''), topic: report.goal, createdAt: createdAt(report.createdAt), version: cleanText(report.modelName, 300) || report.synthesis });
    const refs = items<unknown>(finding.sourceRefs).map((ref) => String(ref));
    if (!refs.length) builder.addInvalid(claim, '', 'missing-ref', 'Research finding has no captured source reference.');
    for (const ref of refs) builder.link(claim, ref, 'support');
  });
  for (const warning of items<unknown>(report.warnings)) builder.addWarning(String(warning));
  for (const source of sources) for (const warning of items<unknown>(source.warnings)) builder.addWarning(`${source.ref}: ${String(warning)}`);
  if (report.incomplete) builder.addCoverage({ status: 'incomplete', subject: report.goal || bundleId, reason: items<unknown>(report.warnings).map(String).join('；') || 'Research report is marked incomplete.' });
  if (!findings.length) builder.addCoverage({ status: 'missing', subject: report.goal || bundleId, reason: 'No source-linked findings were produced.' });
  return builder.finish();
}

function investigationAnchor(source: KnowledgeSource, fact: InvestigationFact): SourceAnchor | null {
  const path = cleanText(source.path, 4000);
  const excerpt = cleanText(fact.excerpt, 4000);
  if (!path || !excerpt) return null;
  const line = locateExcerptLine(String(source.text ?? ''), excerpt);
  return line === undefined ? null : { path, line, excerpt };
}

export function investigationReportToEvidenceBundle(report: InvestigationReport, options: EvidenceRegistrationOptions = {}): EvidenceBundle {
  const bundleId = options.bundleId || evidenceId('investigation', report.goal, report.createdAt, items<KnowledgeSource>(report.sources).map((source) => `${source.ref}:${source.path}`).join('|'));
  const builder = new BundleBuilder(bundleId, 'investigation', cleanText(report.goal, 2000) || 'Evidence investigation', createdAt(report.createdAt), optionalMatterId(options.matterId));
  const sources = items<KnowledgeSource>(report.sources);
  const sourceByRef = new Map<string, KnowledgeSource>();
  for (const source of sources.slice(0, 300)) {
    const ref = String(source.ref ?? '');
    sourceByRef.set(ref.toUpperCase(), source);
    builder.addSource({ ref, origin: 'document', title: cleanText(source.path, 1000), anchor: normalizeSourceAnchor({ path: source.path }) });
  }
  const seenFacts = new Set<string>();
  const factKey = (fact: InvestigationFact) => `${fact.text}|${fact.sourceRef}|${fact.support}|${fact.excerpt}`;
  const addFact = (fact: InvestigationFact, question: InvestigationQuestion | undefined, index: number, forcedRelation?: EvidenceRelation): EvidenceClaim => {
    const relation = forcedRelation ?? (fact.support === 'contradict' ? 'contradict' : fact.support === 'context' ? 'context' : 'support');
    const claim = builder.addClaim({
      localId: `${question?.id ?? 'conflict'}-fact-${index}-${factKey(fact)}`,
      kind: 'fact',
      text: String(fact.text ?? ''),
      topic: question?.question || 'Conflicts and differences',
      createdAt: createdAt(report.createdAt),
    });
    const source = sourceByRef.get(String(fact.sourceRef ?? '').toUpperCase());
    if (!source) {
      builder.addInvalid(claim, String(fact.sourceRef ?? ''), 'unknown-ref', 'Investigation fact references a source outside the report inventory.');
      return claim;
    }
    const anchor = investigationAnchor(source, fact);
    if (!anchor) {
      builder.addInvalid(claim, fact.sourceRef, 'excerpt-not-found', 'The quoted excerpt cannot be located in the supplied source text, so no line is inferred.');
      return claim;
    }
    builder.link(claim, fact.sourceRef, relation, anchor);
    return claim;
  };

  const questions = items<InvestigationQuestion>(report.questions);
  for (const question of questions) {
    const claims = items<InvestigationFact>(question.facts).map((fact, index) => {
      seenFacts.add(factKey(fact));
      return addFact(fact, question, index);
    });
    if (question.status === 'uncovered' || !items<InvestigationFact>(question.facts).length) {
      builder.addCoverage({ status: 'missing', subject: question.question, reason: `Investigation question is ${question.status || 'uncovered'}.`, claimIds: claims.map((claim) => claim.id) });
    } else if (question.status === 'partial') {
      builder.addCoverage({ status: 'partial', subject: question.question, reason: 'Investigation question is only partially covered.', claimIds: claims.map((claim) => claim.id) });
    }
    const contradictory = claims.filter((claim) => builder.edges.some((edge) => edge.claimId === claim.id && edge.relation === 'contradict'));
    if (contradictory.length) {
      const claimIds = claims.map((claim) => claim.id);
      builder.addConflict({ kind: 'contradiction', description: question.question, claimIds, sourceIds: sourceIdsFor(builder, claimIds) });
    }
  }
  items<InvestigationFact>(report.conflicts).forEach((fact, index) => {
    if (seenFacts.has(factKey(fact))) return;
    const claim = addFact(fact, undefined, index, 'contradict');
    builder.addConflict({ kind: 'contradiction', description: claim.text || 'Conflicting investigation fact', claimIds: [claim.id], sourceIds: sourceIdsFor(builder, [claim.id]) });
  });
  for (const uncovered of items<unknown>(report.uncovered)) {
    builder.addCoverage({ status: 'missing', subject: String(uncovered), reason: 'Listed as uncovered by the investigation report.' });
  }
  if (!questions.length) builder.addCoverage({ status: 'missing', subject: report.goal || bundleId, reason: 'No investigation questions were supplied.' });
  return builder.finish();
}

function semanticLink(builder: BundleBuilder, claim: EvidenceClaim, rawAnchor: SemanticSourceAnchor | SourceAnchor, relation: EvidenceRelation): void {
  const anchor = normalizeSourceAnchor(rawAnchor);
  if (!anchor) {
    builder.addInvalid(claim, 'anchor', 'invalid-source', 'Semantic result contains no real document path or URL.');
    return;
  }
  const ref = `D:${anchor.side ?? '-'}:${canonicalPath(anchor.path || anchor.url || '')}`;
  builder.addSource({
    ref,
    origin: 'document',
    title: anchor.path || anchor.url || ref,
    anchor,
    version: anchor.side || 'unversioned',
  });
  builder.link(claim, ref, relation, anchor);
}

interface VersionedValue {
  value: string;
  anchor: SemanticSourceAnchor;
}

function addVersionedClaim(builder: BundleBuilder, input: { localId: string; label: string; changeType: string; topic?: string; left?: VersionedValue; right?: VersionedValue }): void {
  const left = input.left;
  const right = input.right;
  if (input.changeType === 'modified' && left && right) {
    const leftClaim = builder.addClaim({ localId: `${input.localId}-left`, kind: 'change', text: `${input.label}: ${left.value}`, topic: input.topic, version: 'left' });
    const rightClaim = builder.addClaim({ localId: `${input.localId}-right`, kind: 'change', text: `${input.label}: ${right.value}`, topic: input.topic, version: 'right' });
    semanticLink(builder, leftClaim, left.anchor, 'support');
    semanticLink(builder, rightClaim, right.anchor, 'support');
    if (leftClaim.citationStatus === 'valid' && rightClaim.citationStatus === 'valid') {
      const claimIds = [leftClaim.id, rightClaim.id];
      builder.addConflict({ kind: 'version-change', description: `${input.label}: ${left.value} → ${right.value}`, claimIds, sourceIds: sourceIdsFor(builder, claimIds) });
    }
    return;
  }
  const claim = builder.addClaim({
    localId: input.localId,
    kind: 'change',
    text: `${input.label} (${input.changeType}): ${left?.value ?? '—'} → ${right?.value ?? '—'}`,
    topic: input.topic,
    version: left && !right ? 'left' : right && !left ? 'right' : undefined,
  });
  if (left) semanticLink(builder, claim, left.anchor, 'support');
  if (right) semanticLink(builder, claim, right.anchor, 'support');
}

export function semanticDiffResultToEvidenceBundle(result: SemanticDiffResult, options: EvidenceRegistrationOptions = {}): EvidenceBundle {
  const bundleId = options.bundleId || evidenceId('semantic-diff', result.leftPath, result.rightPath, result.summary?.semanticChanges, result.summary?.errors, result.summary?.warnings);
  const title = `${cleanText(result.leftPath, 1000)} ↔ ${cleanText(result.rightPath, 1000)}`;
  const builder = new BundleBuilder(bundleId, 'semantic-diff', title, 0, optionalMatterId(options.matterId));
  items<SemanticDiffResult['clauses'][number]>(result.clauses).forEach((clause, index) => {
    if (clause.changeType === 'unchanged') return;
    addVersionedClaim(builder, {
      localId: `clause-${index}-${clause.id}`,
      label: `Clause ${clause.number || clause.title || clause.id}`,
      changeType: clause.changeType,
      topic: clause.title || clause.number || clause.id,
      left: clause.left ? { value: clause.left.text, anchor: clause.left.anchor } : undefined,
      right: clause.right ? { value: clause.right.text, anchor: clause.right.anchor } : undefined,
    });
  });
  items<SemanticChange>(result.changes).forEach((change, index) => {
    addVersionedClaim(builder, {
      localId: `change-${index}-${change.id}`,
      label: `${change.category}/${change.field}`,
      changeType: change.changeType,
      topic: change.field,
      left: change.left,
      right: change.right,
    });
  });
  items<SemanticDiffResult['tables'][number]>(result.tables).forEach((table, tableIndex) => {
    items<SemanticDiffResult['tables'][number]['cells'][number]>(table.cells).forEach((cell, cellIndex) => {
      addVersionedClaim(builder, {
        localId: `table-${tableIndex}-cell-${cellIndex}-${cell.id}`,
        label: `${cell.sheet || table.sheet}!${cell.cell}`,
        changeType: cell.changeType,
        topic: table.sheet,
        left: cell.left,
        right: cell.right,
      });
    });
    if (!table.cells?.length && table.changeType !== 'unchanged') {
      const claim = builder.addClaim({ localId: `table-${tableIndex}-${table.id}`, kind: 'change', text: `Table ${table.sheet} (${table.changeType})`, topic: table.sheet });
      if (table.left) semanticLink(builder, claim, table.left, 'support');
      if (table.right) semanticLink(builder, claim, table.right, 'support');
    }
  });
  items<SemanticDiffResult['files'][number]>(result.files).forEach((file, index) => {
    const claim = builder.addClaim({ localId: `file-${index}-${file.id}`, kind: 'change', text: `${file.kind} ${file.name} (${file.changeType})`, topic: file.name });
    if (file.left) semanticLink(builder, claim, file.left, 'support');
    if (file.right) semanticLink(builder, claim, file.right, 'support');
  });
  items<SemanticDiffResult['issues'][number]>(result.issues).forEach((issue, index) => {
    const claim = builder.addClaim({ localId: `issue-${index}-${issue.id}`, kind: 'issue', text: `${issue.code}: ${issue.message}`, topic: issue.code });
    const anchors = [issue.left, issue.right, ...items<SemanticSourceAnchor>(issue.relatedAnchors)].filter((anchor): anchor is SemanticSourceAnchor => Boolean(anchor));
    for (const anchor of anchors) semanticLink(builder, claim, anchor, 'support');
    if (issue.severity === 'error' && claim.citationStatus === 'valid') {
      builder.addConflict({ kind: 'contradiction', description: issue.message, claimIds: [claim.id], sourceIds: sourceIdsFor(builder, [claim.id]) });
    }
  });
  items<SemanticDiffResult['warnings'][number]>(result.warnings).forEach((warning) => {
    builder.addWarning(`${warning.side}/${warning.kind}: ${warning.message}`);
    builder.addCoverage({ status: 'incomplete', subject: warning.anchor?.path || (warning.side === 'left' ? result.leftPath : result.rightPath), reason: `${warning.kind}: ${warning.message}` });
    if (warning.anchor) {
      const placeholder = builder.addClaim({ localId: `warning-anchor-${warning.id}`, kind: 'issue', text: `${warning.kind}: ${warning.message}`, topic: warning.kind });
      semanticLink(builder, placeholder, warning.anchor, 'context');
    }
  });
  if (result.incomplete && !items<unknown>(result.warnings).length) {
    builder.addCoverage({ status: 'incomplete', subject: title, reason: 'Semantic diff is marked incomplete.' });
  }
  return builder.finish();
}

function meetingAnchor(audioPath: string, turn: MeetingTurn | MeetingActionItem): SourceAnchor {
  return {
    path: audioPath,
    ...(typeof turn.start === 'number' && Number.isFinite(turn.start) && turn.start >= 0 ? { start: turn.start } : {}),
    ...('end' in turn && typeof turn.end === 'number' && Number.isFinite(turn.end) && turn.end >= 0 ? { end: turn.end } : {}),
    segmentId: turn.id,
    excerpt: cleanText(turn.text, 4000),
  };
}

export function meetingToEvidenceBundle(report: MeetingEvidenceReport, options: EvidenceRegistrationOptions = {}): EvidenceBundle {
  const turns = items<MeetingTurn>(report.turns);
  const created = createdAt(report.createdAt);
  const bundleId = options.bundleId || cleanText(report.id, 500) || evidenceId('meeting', report.audioPath, created, turns.map((turn) => turn.id).join(','));
  const builder = new BundleBuilder(bundleId, 'meeting', cleanText(report.title, 2000) || `Meeting ${cleanText(report.audioPath, 1000)}`, created, optionalMatterId(options.matterId));
  builder.addSource({ ref: 'M1', origin: 'audio', title: cleanText(report.audioPath, 1000), anchor: normalizeSourceAnchor({ path: report.audioPath }), capturedAt: createdAt(report.recordedAt ?? report.createdAt) });
  turns.forEach((turn, index) => {
    const claim = builder.addClaim({
      localId: `turn-${index}-${turn.id}`,
      kind: 'transcript',
      text: `${turn.speaker}: ${turn.text}`,
      topic: 'Meeting transcript',
      createdAt: created,
      occurredAt: typeof report.recordedAt === 'number' && typeof turn.start === 'number' ? report.recordedAt + turn.start * 1000 : undefined,
    });
    builder.link(claim, 'M1', 'context', meetingAnchor(report.audioPath, turn));
  });
  const actions = report.actions === undefined ? extractMeetingActionItems(turns) : items<MeetingActionItem>(report.actions);
  actions.forEach((action, index) => {
    const claim = builder.addClaim({
      localId: `action-${index}-${action.id}`,
      kind: 'action',
      text: `${action.speaker}: ${action.text}`,
      topic: 'Meeting action items',
      createdAt: created,
      occurredAt: typeof report.recordedAt === 'number' && typeof action.start === 'number' ? report.recordedAt + action.start * 1000 : undefined,
    });
    builder.link(claim, 'M1', 'support', meetingAnchor(report.audioPath, action));
  });
  if (!turns.length) builder.addCoverage({ status: 'missing', subject: report.audioPath || bundleId, reason: 'No transcript turns were supplied.' });
  return builder.finish();
}

/** Revalidate persisted or host-built bundles; unknown source ids never survive as edges. */
export function normalizeEvidenceBundle(bundle: EvidenceBundle, options: EvidenceRegistrationOptions = {}): EvidenceBundle {
  const matterId = optionalMatterId(options.matterId ?? bundle.matterId);
  const builder = new BundleBuilder(options.bundleId || bundle.id, bundle.kind, bundle.title, createdAt(bundle.createdAt), matterId);
  const sourceRefs = new Map<string, string>();
  for (const source of items<EvidenceBundle['sources'][number]>(bundle.sources)) {
    const ref = cleanText(source.ref, 200) || source.id;
    sourceRefs.set(source.id, ref);
    builder.addSource({ ref, origin: source.origin, title: source.title, anchor: normalizeSourceAnchor(source.anchor), capturedAt: source.capturedAt, contentHash: source.contentHash, version: source.version });
  }
  const claims = new Map<string, EvidenceClaim>();
  for (const raw of items<EvidenceBundle['claims'][number]>(bundle.claims)) {
    const claim = builder.addClaim({ id: raw.id, localId: raw.id, kind: raw.kind, text: raw.text, topic: raw.topic, createdAt: raw.createdAt, occurredAt: raw.occurredAt, version: raw.version });
    claims.set(raw.id, claim);
  }
  for (const edge of items<EvidenceBundle['edges'][number]>(bundle.edges)) {
    const claim = claims.get(edge.claimId);
    const ref = sourceRefs.get(edge.sourceId);
    if (!claim || !ref) {
      builder.addInvalid(claim, ref || edge.sourceId, 'dangling-source', 'The persisted claim-source edge points to a missing node.');
      continue;
    }
    builder.link(claim, ref, edge.relation, normalizeSourceAnchor(edge.anchor));
  }
  const mapClaimIds = (ids: unknown) => items<unknown>(ids).map((id) => claims.get(String(id))?.id).filter((id): id is string => Boolean(id));
  for (const gap of items<EvidenceBundle['coverage'][number]>(bundle.coverage)) builder.addCoverage({ status: gap.status, subject: gap.subject, reason: gap.reason, claimIds: mapClaimIds(gap.claimIds) });
  for (const conflict of items<EvidenceBundle['conflicts'][number]>(bundle.conflicts)) {
    const claimIds = mapClaimIds(conflict.claimIds);
    builder.addConflict({ kind: conflict.kind, description: conflict.description, claimIds, sourceIds: sourceIdsFor(builder, claimIds) });
  }
  for (const invalid of items<EvidenceBundle['invalidCitations'][number]>(bundle.invalidCitations)) builder.addInvalid(invalid.claimId ? claims.get(invalid.claimId) : undefined, invalid.reference, invalid.reason, invalid.detail);
  for (const warning of items<unknown>(bundle.warnings)) builder.addWarning(String(warning));
  return builder.finish();
}

function isBundle(input: EvidenceBundleInput): input is EvidenceBundle {
  return Boolean(input && typeof input === 'object' && 'claims' in input && 'edges' in input && 'kind' in input && !('report' in input));
}

function isResearch(input: EvidenceBundleInput): input is WebResearchReport {
  return Boolean(input && typeof input === 'object' && 'findings' in input && 'goal' in input && 'sources' in input);
}

function isInvestigation(input: EvidenceBundleInput): input is InvestigationReport {
  return Boolean(input && typeof input === 'object' && 'questions' in input && 'goal' in input && 'sources' in input);
}

function isSemanticDiff(input: EvidenceBundleInput): input is SemanticDiffResult {
  return Boolean(input && typeof input === 'object' && 'leftPath' in input && 'rightPath' in input && 'changes' in input);
}

function isMeeting(input: EvidenceBundleInput): input is MeetingEvidenceReport {
  return Boolean(input && typeof input === 'object' && 'audioPath' in input && 'turns' in input);
}

export function normalizeEvidenceBundleInput(input: EvidenceBundleInput, options: EvidenceRegistrationOptions = {}): EvidenceBundle {
  if (!input || typeof input !== 'object') throw new Error('Unsupported evidence bundle input');
  if ('report' in input && 'kind' in input) {
    const registrationOptions = { matterId: options.matterId ?? input.matterId, bundleId: options.bundleId ?? input.bundleId };
    switch (input.kind) {
      case 'research': return webResearchReportToEvidenceBundle(input.report, registrationOptions);
      case 'investigation': return investigationReportToEvidenceBundle(input.report, registrationOptions);
      case 'semantic-diff': return semanticDiffResultToEvidenceBundle(input.report, registrationOptions);
      case 'meeting': return meetingToEvidenceBundle(input.report, registrationOptions);
      default: throw new Error('Unsupported evidence registration kind');
    }
  }
  if (isBundle(input)) return normalizeEvidenceBundle(input, options);
  if (isResearch(input)) return webResearchReportToEvidenceBundle(input, options);
  if (isInvestigation(input)) return investigationReportToEvidenceBundle(input, options);
  if (isSemanticDiff(input)) return semanticDiffResultToEvidenceBundle(input, options);
  if (isMeeting(input)) return meetingToEvidenceBundle(input, options);
  throw new Error('Unsupported evidence report shape');
}

export const normalizeWebResearchReport = webResearchReportToEvidenceBundle;
export const normalizeInvestigationReport = investigationReportToEvidenceBundle;
export const normalizeSemanticDiffResult = semanticDiffResultToEvidenceBundle;
export const normalizeMeetingEvidence = meetingToEvidenceBundle;
