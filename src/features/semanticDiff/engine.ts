import {
  compareText, normalizeText,
} from "./normalize";
import type {
  ChangeType,
  ClauseAlignment,
  ClauseSnapshot,
  FileChange,
  FileChangeKind,
  SemanticCategory,
  SemanticChange,
  SemanticDiffResult,
  SemanticDocument,
  SourceAnchor,
  SourcedValue,
  TableCellChange,
  TableDiff,
} from './types';
import {
  type ClausePair,
  type InternalClause,
  type NamedFile,
  type Pair,
  type ParsedCell,
  type ParsedTable,
  type ResponsibilityMention,
  DISCLAIMER,
  parseDocument,
  sameSubject,
} from "./documentParser";
import { checkDocument, materializeIssues, materializeWarnings } from "./consistencyChecks";


function similarity(left: string, right: string): number {
  if (left === right) return 1;
  if (!left || !right) return 0;
  if (left.length === 1 || right.length === 1) return left === right ? 1 : 0;
  const counts = new Map<string, number>();
  for (let index = 0; index < left.length - 1; index += 1) {
    const gram = left.slice(index, index + 2);
    counts.set(gram, (counts.get(gram) ?? 0) + 1);
  }
  let intersection = 0;
  const rightCounts = new Map<string, number>();
  for (let index = 0; index < right.length - 1; index += 1) {
    const gram = right.slice(index, index + 2);
    rightCounts.set(gram, (rightCounts.get(gram) ?? 0) + 1);
    const available = counts.get(gram) ?? 0;
    const used = rightCounts.get(gram) ?? 0;
    if (used <= available) intersection += 1;
  }
  return (2 * intersection) / (left.length + right.length - 2);
}

function alignClausePairs(left: InternalClause[], right: InternalClause[]): ClausePair[] {
  const leftMatched = new Set<number>();
  const rightMatched = new Set<number>();
  const pairs: ClausePair[] = [];
  const addPair = (leftIndex: number, rightIndex: number): void => {
    leftMatched.add(leftIndex);
    rightMatched.add(rightIndex);
    pairs.push({ leftIndex, rightIndex });
  };
  const matchUnique = (key: (clause: InternalClause) => string): void => {
    const leftKeys = new Map<string, number[]>();
    const rightKeys = new Map<string, number[]>();
    left.forEach((clause, index) => {
      if (leftMatched.has(index)) return;
      const value = key(clause);
      if (!value) return;
      leftKeys.set(value, [...(leftKeys.get(value) ?? []), index]);
    });
    right.forEach((clause, index) => {
      if (rightMatched.has(index)) return;
      const value = key(clause);
      if (!value) return;
      rightKeys.set(value, [...(rightKeys.get(value) ?? []), index]);
    });
    for (const [value, leftIndexes] of leftKeys) {
      const rightIndexes = rightKeys.get(value);
      if (leftIndexes.length === 1 && rightIndexes?.length === 1) {
        addPair(leftIndexes[0] ?? 0, rightIndexes[0] ?? 0);
      }
    }
  };

  matchUnique((clause) => (clause.title ? `title:${normalizeText(clause.title)}` : ''));
  matchUnique((clause) => (clause.normalizedText ? `text:${clause.normalizedText}` : ''));

  const candidates: { leftIndex: number; rightIndex: number; score: number }[] = [];
  left.forEach((leftClause, leftIndex) => {
    if (leftMatched.has(leftIndex)) return;
    right.forEach((rightClause, rightIndex) => {
      if (rightMatched.has(rightIndex)) return;
      const titleScore =
        leftClause.title && rightClause.title
          ? similarity(normalizeText(leftClause.title), normalizeText(rightClause.title))
          : 0;
      const contentScore = similarity(leftClause.normalizedText, rightClause.normalizedText);
      const sameNumber =
        leftClause.number !== undefined && leftClause.number === rightClause.number;
      const differentNumbers =
        leftClause.number !== undefined &&
        rightClause.number !== undefined &&
        leftClause.number !== rightClause.number;
      const threshold = sameNumber ? 0.45 : differentNumbers ? 0.78 : 0.6;
      const score = Math.max(titleScore, contentScore);
      const titleMatch = titleScore >= (differentNumbers ? 0.75 : 0.6);
      const contentMatch = contentScore >= threshold;
      if (titleMatch || contentMatch) candidates.push({ leftIndex, rightIndex, score });
    });
  });
  candidates.sort(
    (leftCandidate, rightCandidate) =>
      rightCandidate.score - leftCandidate.score ||
      leftCandidate.leftIndex - rightCandidate.leftIndex ||
      leftCandidate.rightIndex - rightCandidate.rightIndex,
  );
  for (const candidate of candidates) {
    if (!leftMatched.has(candidate.leftIndex) && !rightMatched.has(candidate.rightIndex)) {
      addPair(candidate.leftIndex, candidate.rightIndex);
    }
  }

  matchUnique((clause) => (clause.number ? `number:${clause.number}` : ''));
  left.forEach((_clause, leftIndex) => {
    if (!leftMatched.has(leftIndex)) pairs.push({ leftIndex });
  });
  right.forEach((_clause, rightIndex) => {
    if (!rightMatched.has(rightIndex)) pairs.push({ rightIndex });
  });
  pairs.sort(
    (leftPair, rightPair) =>
      (leftPair.leftIndex ?? leftPair.rightIndex ?? 0) -
        (rightPair.leftIndex ?? rightPair.rightIndex ?? 0) ||
      (leftPair.rightIndex ?? leftPair.leftIndex ?? 0) -
        (rightPair.rightIndex ?? rightPair.leftIndex ?? 0),
  );
  return pairs;
}

function pairByKey<T>(left: T[], right: T[], key: (value: T) => string): Pair<T>[] {
  const usedRight = new Set<number>();
  const pairs: Pair<T>[] = [];
  left.forEach((leftValue) => {
    const leftKey = key(leftValue);
    const rightIndex = right.findIndex(
      (rightValue, index) => !usedRight.has(index) && key(rightValue) === leftKey,
    );
    if (rightIndex >= 0) {
      usedRight.add(rightIndex);
      pairs.push({ left: leftValue, right: right[rightIndex] });
    } else {
      pairs.push({ left: leftValue });
    }
  });
  right.forEach((rightValue, index) => {
    if (!usedRight.has(index)) pairs.push({ right: rightValue });
  });
  return pairs;
}

function pairResponsibilities(
  left: ResponsibilityMention[],
  right: ResponsibilityMention[],
): Pair<ResponsibilityMention>[] {
  const exact = pairByKey(left, right, (value) => `${value.actor}|${value.action}|${value.mode}`);
  const unmatchedLeft = exact.filter((pair) => pair.left && !pair.right);
  const unmatchedRight = exact.filter((pair) => !pair.left && pair.right);
  const completed = exact.filter((pair) => pair.left && pair.right);
  const usedRight = new Set<ResponsibilityMention>();
  const result: Pair<ResponsibilityMention>[] = [...completed];
  for (const leftPair of unmatchedLeft) {
    const leftValue = leftPair.left;
    if (!leftValue) continue;
    const rightPair = unmatchedRight.find(
      (candidate) =>
        candidate.right &&
        !usedRight.has(candidate.right) &&
        candidate.right.actor === leftValue.actor,
    );
    if (rightPair?.right) {
      usedRight.add(rightPair.right);
      result.push({ left: leftValue, right: rightPair.right });
    } else {
      result.push({ left: leftValue });
    }
  }
  for (const rightPair of unmatchedRight) {
    if (rightPair.right && !usedRight.has(rightPair.right)) result.push({ right: rightPair.right });
  }
  return result;
}

function sourced(value: string, anchor: SourceAnchor): SourcedValue {
  return { value, anchor };
}

interface ChangeBuildInput {
  category: SemanticCategory;
  field: string;
  left?: SourcedValue;
  right?: SourcedValue;
  normalizedLeft?: string;
  normalizedRight?: string;
  currencyLeft?: string;
  currencyRight?: string;
}

function semanticChangesForPair(
  leftClause: InternalClause | undefined,
  rightClause: InternalClause | undefined,
  clauseId: string,
  nextId: () => string,
): SemanticChange[] {
  const changes: SemanticChange[] = [];
  const clauseNumber = rightClause?.number ?? leftClause?.number;
  const clauseTitle = rightClause?.title ?? leftClause?.title;
  const add = (input: ChangeBuildInput): void => {
    const changeType: ChangeType = input.left && input.right ? 'modified' : input.left ? 'deleted' : 'added';
    changes.push({
      id: nextId(),
      category: input.category,
      changeType,
      clauseId,
      ...(clauseNumber ? { clauseNumber } : {}),
      ...(clauseTitle ? { clauseTitle } : {}),
      field: input.field,
      ...(input.left ? { left: input.left } : {}),
      ...(input.right ? { right: input.right } : {}),
      ...(input.normalizedLeft !== undefined ? { normalizedLeft: input.normalizedLeft } : {}),
      ...(input.normalizedRight !== undefined ? { normalizedRight: input.normalizedRight } : {}),
      ...(input.currencyLeft !== undefined ? { currencyLeft: input.currencyLeft } : {}),
      ...(input.currencyRight !== undefined ? { currencyRight: input.currencyRight } : {}),
    });
  };

  const leftSubjects = leftClause?.subjects ?? [];
  const rightSubjects = rightClause?.subjects ?? [];
  for (const pair of pairByKey(leftSubjects, rightSubjects, (value) => value.role)) {
    const changed = pair.left && pair.right ? !sameSubject(pair.left, pair.right) : true;
    if (!changed) continue;
    const subject = pair.right ?? pair.left;
    if (!subject) continue;
    add({
      category: 'subject',
      field: subject.role,
      ...(pair.left ? { left: sourced(pair.left.name, pair.left.anchor) } : {}),
      ...(pair.right ? { right: sourced(pair.right.name, pair.right.anchor) } : {}),
      ...(pair.left ? { normalizedLeft: pair.left.canonical } : {}),
      ...(pair.right ? { normalizedRight: pair.right.canonical } : {}),
    });
  }

  const leftDates = leftClause?.dates ?? [];
  const rightDates = rightClause?.dates ?? [];
  for (const pair of pairByKey(leftDates, rightDates, (value) => value.kind)) {
    const changed = pair.left && pair.right ? pair.left.normalized !== pair.right.normalized : true;
    if (!changed) continue;
    const date = pair.right ?? pair.left;
    if (!date) continue;
    add({
      category: 'date',
      field: date.kind,
      ...(pair.left ? { left: sourced(pair.left.value, pair.left.anchor) } : {}),
      ...(pair.right ? { right: sourced(pair.right.value, pair.right.anchor) } : {}),
      ...(pair.left ? { normalizedLeft: pair.left.normalized } : {}),
      ...(pair.right ? { normalizedRight: pair.right.normalized } : {}),
    });
  }

  const leftAmounts = leftClause?.amounts ?? [];
  const rightAmounts = rightClause?.amounts ?? [];
  for (const pair of pairByKey(leftAmounts, rightAmounts, (value) => value.kind)) {
    const currencyChanged =
      pair.left &&
      pair.right &&
      pair.left.currency &&
      pair.right.currency &&
      pair.left.currency !== pair.right.currency;
    const changed =
      pair.left && pair.right
        ? pair.left.normalized !== pair.right.normalized || Boolean(currencyChanged)
        : true;
    if (!changed) continue;
    const amount = pair.right ?? pair.left;
    if (!amount) continue;
    add({
      category: 'amount',
      field: amount.kind,
      ...(pair.left ? { left: sourced(pair.left.value, pair.left.anchor) } : {}),
      ...(pair.right ? { right: sourced(pair.right.value, pair.right.anchor) } : {}),
      ...(pair.left ? { normalizedLeft: pair.left.normalized } : {}),
      ...(pair.right ? { normalizedRight: pair.right.normalized } : {}),
      ...(pair.left ? { currencyLeft: pair.left.currency } : {}),
      ...(pair.right ? { currencyRight: pair.right.currency } : {}),
    });
  }

  const leftDeadlines = leftClause?.deadlines ?? [];
  const rightDeadlines = rightClause?.deadlines ?? [];
  for (const pair of pairByKey(leftDeadlines, rightDeadlines, (value) => value.kind)) {
    const changed = pair.left && pair.right ? pair.left.normalized !== pair.right.normalized : true;
    if (!changed) continue;
    const deadline = pair.right ?? pair.left;
    if (!deadline) continue;
    add({
      category: 'deadline',
      field: deadline.kind,
      ...(pair.left ? { left: sourced(pair.left.value, pair.left.anchor) } : {}),
      ...(pair.right ? { right: sourced(pair.right.value, pair.right.anchor) } : {}),
      ...(pair.left ? { normalizedLeft: pair.left.normalized } : {}),
      ...(pair.right ? { normalizedRight: pair.right.normalized } : {}),
    });
  }

  const leftResponsibilities = leftClause?.responsibilities ?? [];
  const rightResponsibilities = rightClause?.responsibilities ?? [];
  for (const pair of pairResponsibilities(leftResponsibilities, rightResponsibilities)) {
    const changed =
      pair.left && pair.right ? pair.left.normalized !== pair.right.normalized : true;
    if (!changed) continue;
    const responsibility = pair.right ?? pair.left;
    if (!responsibility) continue;
    add({
      category: 'responsibility',
      field: `${responsibility.actor || '未指明主体'}|${responsibility.action}`,
      ...(pair.left
        ? { left: sourced(pair.left.value, pair.left.anchor), normalizedLeft: pair.left.normalized }
        : {}),
      ...(pair.right
        ? {
            right: sourced(pair.right.value, pair.right.anchor),
            normalizedRight: pair.right.normalized,
          }
        : {}),
    });
  }
  return changes;
}

function snapshot(clause: InternalClause | undefined): ClauseSnapshot | undefined {
  if (!clause) return undefined;
  return {
    text: clause.text,
    ...(clause.number ? { number: clause.number } : {}),
    ...(clause.title ? { title: clause.title } : {}),
    anchor: clause.anchor,
  };
}

function alignClauses(
  left: InternalClause[],
  right: InternalClause[],
): { clauses: ClauseAlignment[]; changes: SemanticChange[] } {
  let changeCounter = 0;
  const nextChangeId = (): string => `change-${(++changeCounter).toString().padStart(3, '0')}`;
  const clauses: ClauseAlignment[] = [];
  const changes: SemanticChange[] = [];
  const pairs = alignClausePairs(left, right);
  pairs.forEach((pair, index) => {
    const leftClause = pair.leftIndex === undefined ? undefined : left[pair.leftIndex];
    const rightClause = pair.rightIndex === undefined ? undefined : right[pair.rightIndex];
    const clauseId = `clause-${(index + 1).toString().padStart(3, '0')}`;
    const semanticChanges = semanticChangesForPair(leftClause, rightClause, clauseId, nextChangeId);
    const changeType: ClauseAlignment['changeType'] = !leftClause
      ? 'added'
      : !rightClause
        ? 'deleted'
        : leftClause.normalizedText === rightClause.normalizedText
          ? 'unchanged'
          : 'modified';
    const leftSnapshot = snapshot(leftClause);
    const rightSnapshot = snapshot(rightClause);
    const number = rightClause?.number ?? leftClause?.number;
    const title = rightClause?.title ?? leftClause?.title;
    clauses.push({
      id: clauseId,
      changeType,
      ...(number ? { number } : {}),
      ...(title ? { title } : {}),
      ...(leftSnapshot ? { left: leftSnapshot } : {}),
      ...(rightSnapshot ? { right: rightSnapshot } : {}),
      changes: semanticChanges,
    });
    changes.push(...semanticChanges);
  });
  return { clauses, changes };
}

function cellSortPosition(address: string): { row: number; column: number } | undefined {
  const match = /^([A-Z]+)([1-9]\d*)$/i.exec(address.trim());
  if (!match) return undefined;
  const letters = (match[1] ?? '').toUpperCase();
  let column = 0;
  for (const letter of letters) column = column * 26 + letter.charCodeAt(0) - 64;
  return { row: Number(match[2]), column };
}

function compareCellAddresses(left: string, right: string): number {
  const leftPosition = cellSortPosition(left);
  const rightPosition = cellSortPosition(right);
  if (leftPosition && rightPosition) {
    return (
      leftPosition.row - rightPosition.row ||
      leftPosition.column - rightPosition.column ||
      compareText(left, right)
    );
  }
  if (leftPosition) return -1;
  if (rightPosition) return 1;
  return compareText(left, right);
}

function alignTables(left: ParsedTable[], right: ParsedTable[]): TableDiff[] {
  const usedRight = new Set<number>();
  const pairs: { left?: ParsedTable; right?: ParsedTable; order: number }[] = [];
  left.forEach((leftTable) => {
    const rightIndex = right.findIndex(
      (rightTable, index) => !usedRight.has(index) && rightTable.key === leftTable.key,
    );
    if (rightIndex >= 0) {
      usedRight.add(rightIndex);
      pairs.push({ left: leftTable, right: right[rightIndex], order: leftTable.index });
    } else {
      pairs.push({ left: leftTable, order: leftTable.index });
    }
  });
  right.forEach((rightTable, index) => {
    if (!usedRight.has(index)) pairs.push({ right: rightTable, order: rightTable.index });
  });
  pairs.sort(
    (leftPair, rightPair) =>
      leftPair.order - rightPair.order ||
      (leftPair.right?.index ?? leftPair.left?.index ?? 0) -
        (rightPair.right?.index ?? rightPair.left?.index ?? 0),
  );
  let cellCounter = 0;
  return pairs.map((pair, tableIndex) => {
    const cells: TableCellChange[] = [];
    const leftCells = new Map<string, ParsedCell>();
    const rightCells = new Map<string, ParsedCell>();
    for (const row of pair.left?.rows ?? []) {
      for (const cell of row) leftCells.set(cell.address.toUpperCase(), cell);
    }
    for (const row of pair.right?.rows ?? []) {
      for (const cell of row) rightCells.set(cell.address.toUpperCase(), cell);
    }
    const addresses = [...new Set([...leftCells.keys(), ...rightCells.keys()])].sort(
      compareCellAddresses,
    );
    for (const address of addresses) {
      const leftCell = leftCells.get(address);
      const rightCell = rightCells.get(address);
      const leftValue = leftCell?.value.normalize('NFKC').trim();
      const rightValue = rightCell?.value.normalize('NFKC').trim();
      if (leftCell && rightCell && leftValue === rightValue) continue;
      if (!pair.left || !pair.right) {
        if (!leftValue && !rightValue) continue;
      }
      const changeType: ChangeType = !leftCell ? 'added' : !rightCell ? 'deleted' : 'modified';
      cells.push({
        id: `cell-${(++cellCounter).toString().padStart(3, '0')}`,
        changeType,
        sheet: pair.right?.sheet ?? pair.left?.sheet ?? '未命名表格',
        cell: rightCell?.address ?? leftCell?.address ?? address,
        ...(leftCell ? { left: sourced(leftCell.value, leftCell.anchor) } : {}),
        ...(rightCell ? { right: sourced(rightCell.value, rightCell.anchor) } : {}),
      });
    }
    const sheet = pair.right?.sheet ?? pair.left?.sheet ?? '未命名表格';
    const changeType: TableDiff['changeType'] = !pair.left
      ? 'added'
      : !pair.right
        ? 'deleted'
        : cells.length > 0 || pair.left.sheet !== pair.right.sheet
          ? 'modified'
          : 'unchanged';
    return {
      id: `table-${(tableIndex + 1).toString().padStart(3, '0')}`,
      changeType,
      sheet,
      ...(pair.left ? { left: pair.left.anchor } : {}),
      ...(pair.right ? { right: pair.right.anchor } : {}),
      cells,
    };
  });
}

function diffNamedFiles(
  kind: FileChangeKind,
  left: NamedFile[],
  right: NamedFile[],
  startCounter: number,
): { files: FileChange[]; nextCounter: number } {
  const usedRight = new Set<number>();
  const files: FileChange[] = [];
  let counter = startCounter;
  const add = (leftFile?: NamedFile, rightFile?: NamedFile): void => {
    const file = rightFile ?? leftFile;
    if (!file) return;
    files.push({
      id: `file-${(++counter).toString().padStart(3, '0')}`,
      kind,
      changeType: leftFile ? 'deleted' : 'added',
      name: file.name,
      ...(leftFile ? { left: leftFile.anchor } : {}),
      ...(rightFile ? { right: rightFile.anchor } : {}),
    });
  };
  left.forEach((leftFile) => {
    const rightIndex = right.findIndex(
      (rightFile, index) => !usedRight.has(index) && rightFile.normalized === leftFile.normalized,
    );
    if (rightIndex >= 0) {
      usedRight.add(rightIndex);
    } else {
      add(leftFile);
    }
  });
  right.forEach((rightFile, index) => {
    if (!usedRight.has(index)) add(undefined, rightFile);
  });
  return { files, nextCounter: counter };
}

/** Compare two documents without models, clocks, randomness, filesystem access or numeric floating point. */
export function compareDocuments(left: SemanticDocument, right: SemanticDocument): SemanticDiffResult {
  const leftDocument = parseDocument('left', left);
  const rightDocument = parseDocument('right', right);
  const aligned = alignClauses(leftDocument.clauses, rightDocument.clauses);
  const tables = alignTables(leftDocument.tables, rightDocument.tables);
  const attachments =
    leftDocument.attachments && rightDocument.attachments
      ? diffNamedFiles('attachment', leftDocument.attachments, rightDocument.attachments, 0)
      : { files: [], nextCounter: 0 };
  const references = diffNamedFiles(
    'reference',
    leftDocument.references,
    rightDocument.references,
    attachments.nextCounter,
  );
  const files = [...attachments.files, ...references.files];
  const issues = materializeIssues(checkDocument(leftDocument), checkDocument(rightDocument));
  const warnings = materializeWarnings(leftDocument.warnings, rightDocument.warnings);
  const tableCellChanges = tables.reduce((count, table) => count + table.cells.length, 0);
  return {
    leftPath: left.path,
    rightPath: right.path,
    clauses: aligned.clauses,
    changes: aligned.changes,
    tables,
    files,
    issues,
    warnings,
    incomplete: warnings.length > 0,
    summary: {
      clausesAdded: aligned.clauses.filter((clause) => clause.changeType === 'added').length,
      clausesDeleted: aligned.clauses.filter((clause) => clause.changeType === 'deleted').length,
      clausesModified: aligned.clauses.filter((clause) => clause.changeType === 'modified').length,
      semanticChanges: aligned.changes.length,
      tableCellChanges,
      fileChanges: files.length,
      errors: issues.filter((issue) => issue.severity === 'error').length,
      reviews: issues.filter((issue) => issue.severity === 'review').length,
      warnings: warnings.length,
    },
    disclaimer: DISCLAIMER,
  };
}

/** Explicit integration entry point with the domain-specific name. */
export function compareSemanticDocuments(
  left: SemanticDocument,
  right: SemanticDocument,
): SemanticDiffResult {
  return compareDocuments(left, right);
}
