import { compareSemanticDocuments } from '../semanticDiff/engine';
import type {
  ChangeType,
  ClauseAlignment,
  FileChange,
  SemanticChange,
  SemanticDiffResult,
  SourceAnchor,
  SourcedValue,
  TableCellChange,
} from '../semanticDiff/types';
import {
  REDLINE_MAX_VERSIONS,
  REDLINE_MIN_VERSIONS,
  VISUAL_REDLINE_DISCLAIMER,
  type AdjacentVersionComparison,
  type ClauseChangeSummary,
  type RedlineChange,
  type RedlineDocumentInput,
  type RedlineReport,
  type RedlineReversion,
  type RedlineSummary,
  type RedlineTimelineEntry,
  type RedlineVersion,
} from './types';

function fileName(filePath: string): string {
  return filePath.split(/[\\/]/).pop() || filePath;
}

function normalizedKey(value: string): string {
  return value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
}

function clauseKey(clause: ClauseAlignment): string {
  const title = clause.title?.trim();
  if (title && title.length <= 60 && !/[\d０-９。]/.test(title)) return `clause:title:${normalizedKey(title)}`;
  if (clause.number) return `clause:number:${clause.number}`;
  if (title) return `clause:title:${normalizedKey(title)}`;
  return `clause:position:${clause.id}`;
}

function clauseLabel(clause: ClauseAlignment): string {
  return [clause.number ? `第${clause.number}条` : '', clause.title || '']
    .filter(Boolean)
    .join(' ') || clause.id;
}

function sourcedText(text: string, anchor: SourceAnchor): SourcedValue {
  return { value: text, anchor };
}

function comparisonId(fromVersionIndex: number): string {
  return `comparison-${fromVersionIndex + 1}-${fromVersionIndex + 2}`;
}

function changeId(comparison: string, kind: RedlineChange['kind'], sourceId: string): string {
  return `${comparison}:${kind}:${sourceId}`;
}

function semanticToRedline(
  change: SemanticChange,
  comparison: string,
  fromVersionIndex: number,
  clauses: ReadonlyMap<string, ClauseAlignment>,
): RedlineChange {
  const clause = change.clauseId ? clauses.get(change.clauseId) : undefined;
  const logicalClauseKey = clause ? clauseKey(clause) : change.clauseId ? `clause:position:${change.clauseId}` : 'clause:document';
  return {
    id: changeId(comparison, 'semantic', change.id),
    sourceChangeId: change.id,
    comparisonId: comparison,
    fromVersionIndex,
    toVersionIndex: fromVersionIndex + 1,
    kind: 'semantic',
    key: `${logicalClauseKey}|semantic:${change.category}:${normalizedKey(change.field)}`,
    label: `${clause ? clauseLabel(clause) : change.clauseNumber || '文档'} · ${change.field}`,
    changeType: change.changeType,
    category: change.category,
    field: change.field,
    ...(change.clauseId ? { clauseId: change.clauseId, clauseKey: logicalClauseKey } : {}),
    ...(change.clauseNumber ? { clauseNumber: change.clauseNumber } : {}),
    ...(change.clauseTitle ? { clauseTitle: change.clauseTitle } : {}),
    ...(change.left ? { left: change.left } : {}),
    ...(change.right ? { right: change.right } : {}),
    ...(change.normalizedLeft !== undefined ? { normalizedLeft: change.normalizedLeft } : {}),
    ...(change.normalizedRight !== undefined ? { normalizedRight: change.normalizedRight } : {}),
    ...(change.currencyLeft !== undefined ? { currencyLeft: change.currencyLeft } : {}),
    ...(change.currencyRight !== undefined ? { currencyRight: change.currencyRight } : {}),
    reverted: false,
  };
}

function clauseToRedline(
  clause: ClauseAlignment,
  comparison: string,
  fromVersionIndex: number,
): RedlineChange {
  const key = clauseKey(clause);
  return {
    id: changeId(comparison, 'clause', clause.id),
    sourceChangeId: clause.id,
    comparisonId: comparison,
    fromVersionIndex,
    toVersionIndex: fromVersionIndex + 1,
    kind: 'clause',
    key,
    clauseKey: key,
    label: clauseLabel(clause),
    changeType: clause.changeType as ChangeType,
    clauseId: clause.id,
    ...(clause.number ? { clauseNumber: clause.number } : {}),
    ...(clause.title ? { clauseTitle: clause.title } : {}),
    ...(clause.left ? { left: sourcedText(clause.left.text, clause.left.anchor) } : {}),
    ...(clause.right ? { right: sourcedText(clause.right.text, clause.right.anchor) } : {}),
    reverted: false,
  };
}

function cellToRedline(
  cell: TableCellChange,
  comparison: string,
  fromVersionIndex: number,
): RedlineChange {
  return {
    id: changeId(comparison, 'table-cell', cell.id),
    sourceChangeId: cell.id,
    comparisonId: comparison,
    fromVersionIndex,
    toVersionIndex: fromVersionIndex + 1,
    kind: 'table-cell',
    key: `table:${normalizedKey(cell.sheet)}|cell:${cell.cell.toUpperCase()}`,
    label: `${cell.sheet} · ${cell.cell}`,
    changeType: cell.changeType,
    sheet: cell.sheet,
    cell: cell.cell,
    ...(cell.left ? { left: cell.left } : {}),
    ...(cell.right ? { right: cell.right } : {}),
    reverted: false,
  };
}

function fileValue(name: string, anchor: SourceAnchor | undefined): SourcedValue | undefined {
  return anchor ? sourcedText(name, anchor) : undefined;
}

function fileToRedline(
  file: FileChange,
  comparison: string,
  fromVersionIndex: number,
): RedlineChange {
  const left = fileValue(file.name, file.left);
  const right = fileValue(file.name, file.right);
  return {
    id: changeId(comparison, 'file', file.id),
    sourceChangeId: file.id,
    comparisonId: comparison,
    fromVersionIndex,
    toVersionIndex: fromVersionIndex + 1,
    kind: 'file',
    key: `file:${file.kind}:${normalizedKey(file.name)}`,
    label: `${file.kind === 'attachment' ? '附件' : '引用'} · ${file.name}`,
    changeType: file.changeType,
    ...(left ? { left } : {}),
    ...(right ? { right } : {}),
    reverted: false,
  };
}

/** Flatten every reviewable item without changing the adjacent SemanticDiffResult. */
export function flattenSemanticDiff(
  diff: SemanticDiffResult,
  comparison: string,
  fromVersionIndex: number,
): RedlineChange[] {
  const clauses = new Map(diff.clauses.map((clause) => [clause.id, clause]));
  const clauseChanges = diff.clauses
    .filter((clause) => clause.changeType !== 'unchanged')
    .map((clause) => clauseToRedline(clause, comparison, fromVersionIndex));
  const semanticChanges = diff.changes.map((change) =>
    semanticToRedline(change, comparison, fromVersionIndex, clauses),
  );
  const cellChanges = diff.tables.flatMap((table) =>
    table.cells.map((cell) => cellToRedline(cell, comparison, fromVersionIndex)),
  );
  const fileChanges = diff.files.map((file) => fileToRedline(file, comparison, fromVersionIndex));
  return [...clauseChanges, ...semanticChanges, ...cellChanges, ...fileChanges];
}

interface ValueObservation {
  versionIndex: number;
  signature: string;
  value: SourcedValue;
}

function valueSignature(change: RedlineChange, side: 'left' | 'right'): string | undefined {
  const value = change[side];
  if (!value) return undefined;
  const normalized = side === 'left' ? change.normalizedLeft : change.normalizedRight;
  const currency = side === 'left' ? change.currencyLeft : change.currencyRight;
  return `${normalized === undefined ? normalizedKey(value.value) : normalized}|${currency || ''}`;
}

function observation(
  change: RedlineChange,
  side: 'left' | 'right',
  versionIndex: number,
): ValueObservation | undefined {
  const value = change[side];
  const signature = valueSignature(change, side);
  return value && signature !== undefined ? { versionIndex, signature, value } : undefined;
}

/** Mark a later value restored from any non-adjacent earlier version, retaining both anchors. */
export function detectRevertedChanges(changes: RedlineChange[]): RedlineReversion[] {
  const history = new Map<string, ValueObservation[]>();
  const reversions: RedlineReversion[] = [];
  for (const change of changes) {
    const previous = history.get(change.key) || [];
    const current = observation(change, 'right', change.toVersionIndex);
    const beforeSignature = valueSignature(change, 'left');
    if (current && beforeSignature !== current.signature) {
      const candidates = previous.filter(
        (item) => item.versionIndex < change.fromVersionIndex && item.signature === current.signature,
      );
      const earlier = candidates[candidates.length - 1];
      if (earlier) {
        const reversion: RedlineReversion = {
          changeId: change.id,
          key: change.key,
          earlierVersionIndex: earlier.versionIndex,
          restoredVersionIndex: change.toVersionIndex,
          earlierValue: earlier.value,
          restoredValue: current.value,
          ...(change.left ? { intermediateValue: change.left } : {}),
        };
        change.reverted = true;
        change.reversion = reversion;
        reversions.push(reversion);
      }
    }
    const observations = [
      observation(change, 'left', change.fromVersionIndex),
      observation(change, 'right', change.toVersionIndex),
    ].filter((item): item is ValueObservation => Boolean(item));
    history.set(change.key, [...previous, ...observations]);
  }
  return reversions;
}

function makeTimeline(
  versions: RedlineVersion[],
  comparisons: AdjacentVersionComparison[],
  changes: RedlineChange[],
): RedlineTimelineEntry[] {
  return versions.map((version) => {
    const comparison = comparisons.find((item) => item.toVersionIndex === version.index);
    const currentChanges = comparison
      ? comparison.changeIds.map((id) => changes.find((change) => change.id === id)).filter((change): change is RedlineChange => Boolean(change))
      : [];
    return {
      versionId: version.id,
      versionIndex: version.index,
      path: version.path,
      ...(comparison ? { comparisonId: comparison.id } : {}),
      changeIds: comparison?.changeIds || [],
      added: currentChanges.filter((change) => change.changeType === 'added').length,
      deleted: currentChanges.filter((change) => change.changeType === 'deleted').length,
      modified: currentChanges.filter((change) => change.changeType === 'modified').length,
      reverted: currentChanges.filter((change) => change.reverted).length,
    };
  });
}

function makeClauseSummaries(changes: RedlineChange[]): ClauseChangeSummary[] {
  const summaries = new Map<string, ClauseChangeSummary>();
  for (const change of changes) {
    if (!change.clauseKey) continue;
    const existing = summaries.get(change.clauseKey);
    if (existing) {
      existing.changeIds.push(change.id);
      if (!existing.comparisonIds.includes(change.comparisonId)) existing.comparisonIds.push(change.comparisonId);
      for (const index of [change.fromVersionIndex, change.toVersionIndex]) {
        if (!existing.versionIndexes.includes(index)) existing.versionIndexes.push(index);
      }
      existing.versionIndexes.sort((left, right) => left - right);
      existing.totalChanges += 1;
      if (change.reverted) existing.revertedChanges += 1;
      existing.latestChangeType = change.changeType;
      continue;
    }
    summaries.set(change.clauseKey, {
      key: change.clauseKey,
      label: change.clauseNumber
        ? `第${change.clauseNumber}条${change.clauseTitle ? ` ${change.clauseTitle}` : ''}`
        : change.clauseTitle || change.label,
      ...(change.clauseNumber ? { clauseNumber: change.clauseNumber } : {}),
      ...(change.clauseTitle ? { clauseTitle: change.clauseTitle } : {}),
      changeIds: [change.id],
      comparisonIds: [change.comparisonId],
      versionIndexes: [change.fromVersionIndex, change.toVersionIndex].sort((left, right) => left - right),
      totalChanges: 1,
      revertedChanges: change.reverted ? 1 : 0,
      latestChangeType: change.changeType,
    });
  }
  return [...summaries.values()];
}

function makeSummary(
  comparisons: AdjacentVersionComparison[],
  changes: RedlineChange[],
): RedlineSummary {
  return {
    totalChanges: changes.length,
    added: changes.filter((change) => change.changeType === 'added').length,
    deleted: changes.filter((change) => change.changeType === 'deleted').length,
    modified: changes.filter((change) => change.changeType === 'modified').length,
    revertedChanges: changes.filter((change) => change.reverted).length,
    clauseChanges: changes.filter((change) => change.kind === 'clause').length,
    semanticChanges: changes.filter((change) => change.kind === 'semantic').length,
    tableCellChanges: changes.filter((change) => change.kind === 'table-cell').length,
    fileChanges: changes.filter((change) => change.kind === 'file').length,
    incompleteComparisons: comparisons.filter((comparison) => comparison.diff.incomplete).length,
  };
}

function fingerprint(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function assertValidVersionCount(count: number): void {
  if (!Number.isInteger(count) || count < REDLINE_MIN_VERSIONS || count > REDLINE_MAX_VERSIONS) {
    throw new Error(`多版本红线需要 ${REDLINE_MIN_VERSIONS}–${REDLINE_MAX_VERSIONS} 个版本`);
  }
}

/** Compare already parsed documents in their exact user-supplied order. */
export function buildRedlineReport(documents: readonly RedlineDocumentInput[]): RedlineReport {
  assertValidVersionCount(documents.length);
  const versions: RedlineVersion[] = documents.map((document, index) => ({
    id: `version-${index + 1}`,
    index,
    label: `V${index + 1}`,
    name: fileName(document.path),
    path: document.path,
  }));
  const comparisons: AdjacentVersionComparison[] = [];
  const changes: RedlineChange[] = [];
  for (let index = 1; index < documents.length; index += 1) {
    const left = documents[index - 1];
    const right = documents[index];
    if (!left || !right) continue;
    const id = comparisonId(index - 1);
    const diff = compareSemanticDocuments(left, right);
    const adjacentChanges = flattenSemanticDiff(diff, id, index - 1);
    comparisons.push({
      id,
      fromVersionIndex: index - 1,
      toVersionIndex: index,
      fromVersionId: versions[index - 1]?.id || `version-${index}`,
      toVersionId: versions[index]?.id || `version-${index + 1}`,
      diff,
      changeIds: adjacentChanges.map((change) => change.id),
    });
    changes.push(...adjacentChanges);
  }
  const reversions = detectRevertedChanges(changes);
  const reportIdentity = JSON.stringify({
    paths: versions.map((version) => version.path),
    changes: changes.map((change) => [change.id, change.key, change.left?.value || '', change.right?.value || '']),
  });
  return {
    id: `redline-${fingerprint(reportIdentity)}`,
    versions,
    comparisons,
    timeline: makeTimeline(versions, comparisons, changes),
    changes,
    clauseSummaries: makeClauseSummaries(changes),
    reversions,
    revertedChangeIds: reversions.map((reversion) => reversion.changeId),
    summary: makeSummary(comparisons, changes),
    visualOnly: true,
    disclaimer: VISUAL_REDLINE_DISCLAIMER,
  };
}

export const compareDocumentVersions = buildRedlineReport;
