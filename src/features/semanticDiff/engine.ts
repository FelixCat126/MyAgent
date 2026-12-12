import {
  compareText, normalizeText, createAnchor, addDecimals,
} from "./normalize";
import type {
  ChangeType,
  ClauseAlignment,
  ClauseSnapshot,
  ConsistencyIssue,
  DocumentSide,
  FileChange,
  FileChangeKind,
  IssueSeverity,
  ProcessingWarning,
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
  type AmountMention,
  type ClausePair,
  type DateMention,
  type InternalClause,
  type IssueDraft,
  type NamedFile,
  type Pair,
  type ParsedCell,
  type ParsedDocument,
  type ParsedTable,
  type ResponsibilityMention,
  type WarningDraft,
  DISCLAIMER,
  extractAmounts,
  parseDocument,
  sameSubject,
  semanticKind,
  stripDetailsForResponsibility,
} from "./documentParser";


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

function documentAnchor(document: ParsedDocument): SourceAnchor {
  return (
    document.clauses[0]?.anchor ??
    document.tables[0]?.anchor ??
    createAnchor(document.side, document.input.path, { excerpt: '' })
  );
}

function checkSubjectConflicts(document: ParsedDocument): IssueDraft[] {
  const issues: IssueDraft[] = [];
  const seen = new Set<string>();
  const subjects = document.clauses.flatMap((clause) => clause.subjects);
  for (let leftIndex = 0; leftIndex < subjects.length; leftIndex += 1) {
    const left = subjects[leftIndex];
    if (!left) continue;
    for (let rightIndex = leftIndex + 1; rightIndex < subjects.length; rightIndex += 1) {
      const right = subjects[rightIndex];
      if (!right || left.role !== right.role || sameSubject(left, right)) continue;
      const names = [left.name, right.name].sort(compareText);
      const key = `${left.role}|${names[0] ?? ''}|${names[1] ?? ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
      issues.push({
        code: 'SUBJECT_CONFLICT',
        severity: 'error',
        message: `${left.role}被明确指向不同主体“${left.name}”与“${right.name}”，并非可由空白、标点或公司后缀解释的同一写法`,
        anchor: left.anchor,
        relatedAnchors: [right.anchor],
      });
    }
  }
  return issues;
}

function rowLabel(row: ParsedCell[] | undefined): string {
  return row?.[0]?.value ?? '';
}

function isTotalRow(row: ParsedCell[] | undefined): boolean {
  return /合计|总计|共计/.test(rowLabel(row));
}

function checkAmountTotals(document: ParsedDocument): IssueDraft[] {
  const issues: IssueDraft[] = [];
  for (const table of document.tables) {
    const firstRow = table.rows[0];
    const hasHeader = Boolean(
      firstRow?.some((cell) => /项目|名称|金额|单价|数量|币种|费用/.test(cell.value)),
    );
    let previousTotalRow = hasHeader ? 0 : -1;
    table.rows.forEach((totalRow, totalRowIndex) => {
      if (!isTotalRow(totalRow)) return;
      let foundTotal = false;
      let foundComponents = false;
      totalRow.forEach((totalCell, columnIndex) => {
        const header = firstRow?.[columnIndex]?.value ?? '';
        const context = `${header} ${rowLabel(totalRow)} ${totalCell.value}`;
        const totalAmount = extractAmounts(totalCell.value, totalCell.anchor, context)[0];
        if (!totalAmount) return;
        foundTotal = true;
        const components: AmountMention[] = [];
        for (let rowIndex = previousTotalRow + 1; rowIndex < totalRowIndex; rowIndex += 1) {
          const row = table.rows[rowIndex];
          if (!row || isTotalRow(row)) continue;
          const cell = row[columnIndex];
          if (!cell) continue;
          const cellContext = `${header} ${rowLabel(row)} ${cell.value}`;
          const amount = extractAmounts(cell.value, cell.anchor, cellContext)[0];
          if (amount) components.push(amount);
        }
        if (components.length === 0) return;
        foundComponents = true;
        const incompatible = components.some((component) => component.currency !== totalAmount.currency);
        if (incompatible) {
          issues.push({
            code: 'AMOUNT_TOTAL_REVIEW',
            severity: 'review',
            message: `${table.sheet} ${totalCell.address} 的合计与分项存在未知或不同币种，未直接相加，需人工验算`,
            anchor: totalAmount.anchor,
            relatedAnchors: components.map((component) => component.anchor),
          });
          return;
        }
        const sum = components.reduce((total, component) => addDecimals(total, component.normalized), '0');
        if (sum !== totalAmount.normalized) {
          issues.push({
            code: 'AMOUNT_TOTAL_MISMATCH',
            severity: 'error',
            message: `${table.sheet} ${totalCell.address} 合计不一致：合计行规范化金额为 ${totalAmount.normalized}，分项精确相加为 ${sum}${totalAmount.currency ? ` ${totalAmount.currency}` : ''}`,
            anchor: totalAmount.anchor,
            relatedAnchors: components.map((component) => component.anchor),
          });
        }
      });
      if (!foundTotal || !foundComponents) {
        const anchor = totalRow[0]?.anchor ?? table.anchor;
        issues.push({
          code: 'AMOUNT_TOTAL_REVIEW',
          severity: 'review',
          message: `${table.sheet} 存在明确合计行，但没有足够的可识别金额完成自动验算，需人工复核`,
          anchor,
        });
      }
      previousTotalRow = totalRowIndex;
    });
  }
  return issues;
}

function checkDateOrder(
  document: ParsedDocument,
  earlierKind: string,
  laterKind: string,
  label: string,
  severity: IssueSeverity,
): IssueDraft[] {
  const allDates = document.clauses.flatMap((clause) => clause.dates);
  const earlierAll = allDates.filter(
    (date) => date.kind === earlierKind && date.valid && date.normalized.length === 10,
  );
  const laterAll = allDates.filter(
    (date) => date.kind === laterKind && date.valid && date.normalized.length === 10,
  );
  const pairs: Pair<DateMention>[] = [];
  if (earlierAll.length === 1 && laterAll.length === 1) {
    pairs.push({ left: earlierAll[0], right: laterAll[0] });
  } else {
    for (const clause of document.clauses) {
      const earlier = clause.dates.filter(
        (date) => date.kind === earlierKind && date.valid && date.normalized.length === 10,
      );
      const later = clause.dates.filter(
        (date) => date.kind === laterKind && date.valid && date.normalized.length === 10,
      );
      for (const left of earlier) {
        for (const right of later) pairs.push({ left, right });
      }
    }
  }
  const issues: IssueDraft[] = [];
  for (const pair of pairs) {
    if (!pair.left || !pair.right || pair.left.normalized <= pair.right.normalized) continue;
    issues.push({
      code: 'DATE_ORDER_CONFLICT',
      severity,
      message: `${label}先后顺序矛盾：${pair.left.value} 晚于 ${pair.right.value}`,
      anchor: pair.left.anchor,
      relatedAnchors: [pair.right.anchor],
    });
  }
  return issues;
}

function responsibilityScope(value: ResponsibilityMention): string {
  return normalizeText(
    stripDetailsForResponsibility(value.value).replace(
      /应当|必须|不得|不应|严禁|禁止|须|负责|承担|应|需|有权|可以|可/g,
      '',
    ),
  );
}

function checkResponsibilities(document: ParsedDocument): IssueDraft[] {
  const issues: IssueDraft[] = [];
  let mandatoryCount = 0;
  for (const clause of document.clauses) {
    mandatoryCount += clause.responsibilities.filter((value) => value.mode !== 'may').length;
    for (const responsibility of clause.responsibilities) {
      if (!responsibility.actor && responsibility.mode !== 'may') {
        issues.push({
          code: 'RESPONSIBILITY_SUBJECT_MISSING',
          severity: 'review',
          message: `责任/动作“${responsibility.value}”未识别到明确责任主体，需人工复核`,
          anchor: responsibility.anchor,
        });
      }
      const responsibilityKind = semanticKind(responsibility.value);
      const hasApplicableClauseTemporal =
        clause.dates.some((date) => date.kind === responsibilityKind) ||
        clause.deadlines.some((deadline) => deadline.kind === responsibilityKind) ||
        (clause.responsibilities.length === 1 &&
          (clause.dates.length > 0 || clause.deadlines.length > 0));
      if (
        responsibility.mode !== 'may' &&
        !responsibility.hasTemporal &&
        !hasApplicableClauseTemporal
      ) {
        issues.push({
          code: 'RESPONSIBILITY_DEADLINE_MISSING',
          severity: 'review',
          message: `责任/动作“${responsibility.value}”未识别到明确日期或期限，需人工复核是否缺失`,
          anchor: responsibility.anchor,
        });
      }
    }

    for (let leftIndex = 0; leftIndex < clause.responsibilities.length; leftIndex += 1) {
      const left = clause.responsibilities[leftIndex];
      if (!left) continue;
      for (let rightIndex = leftIndex + 1; rightIndex < clause.responsibilities.length; rightIndex += 1) {
        const right = clause.responsibilities[rightIndex];
        if (!right || left.actor !== right.actor || left.action !== right.action) continue;
        const opposite =
          (left.mode === 'must' && right.mode === 'prohibit') ||
          (left.mode === 'prohibit' && right.mode === 'must');
        if (opposite && responsibilityScope(left) === responsibilityScope(right)) {
          issues.push({
            code: 'RESPONSIBILITY_CONFLICT',
            severity: 'error',
            message: `${left.actor || '未指明主体'}对“${left.action}”同时出现要求与禁止表述，需确认责任冲突`,
            anchor: left.anchor,
            relatedAnchors: [right.anchor],
          });
        }
      }
    }

    const temporalValues = new Map<string, SourceAnchor>();
    for (const date of clause.dates) {
      if (date.valid) temporalValues.set(`date:${date.kind}:${date.normalized}`, date.anchor);
    }
    for (const deadline of clause.deadlines) {
      temporalValues.set(`duration:${deadline.kind}:${deadline.normalized}`, deadline.anchor);
    }
    const kinds = new Set(
      [...temporalValues.keys()].map((key) => key.split(':').slice(0, 2).join(':')),
    );
    const hasRange = /自[\s\S]{0,40}(?:至|到)[\s\S]{0,40}/.test(clause.text);
    if (clause.responsibilities.length > 0 && kinds.size < temporalValues.size && !hasRange) {
      const firstTemporal = clause.dates[0]?.anchor ?? clause.deadlines[0]?.anchor;
      if (firstTemporal) {
        issues.push({
          code: 'RESPONSIBILITY_DEADLINE_CONFLICT',
          severity: 'review',
          message: `条款“${clause.title ?? clause.number ?? clause.anchor.line}”中同一类责任对应多个不同日期/期限，可能存在期限冲突，需人工确认`,
          anchor: clause.responsibilities[0]?.anchor ?? firstTemporal,
          relatedAnchors: [...temporalValues.values()],
        });
      }
    }
  }
  if (mandatoryCount === 0 && document.clauses.length > 0) {
    issues.push({
      code: 'RESPONSIBILITY_REVIEW_REQUIRED',
      severity: 'review',
      message: '未识别到明确的责任/动作表述，无法判断责任与期限是否齐备，需人工复核',
      anchor: documentAnchor(document),
    });
  }
  return issues;
}

function checkAttachments(document: ParsedDocument): IssueDraft[] {
  const issues: IssueDraft[] = [];
  if (!document.attachments) {
    const firstReference = document.references[0];
    if (firstReference) {
      issues.push({
        code: 'ATTACHMENT_INVENTORY_UNKNOWN',
        severity: 'review',
        message: '文档包含附件/文件引用，但未提供附件清单，无法确认引用文件是否齐备',
        anchor: firstReference.anchor,
      });
    }
    return issues;
  }
  const available = new Set(document.attachments.map((attachment) => attachment.normalized));
  for (const reference of document.references) {
    if (!available.has(reference.normalized)) {
      issues.push({
        code: 'ATTACHMENT_MISSING',
        severity: 'error',
        message: `引用的附件/文件“${reference.name}”不在已提供的附件清单中`,
        anchor: reference.anchor,
      });
    }
  }
  return issues;
}

function checkDocument(document: ParsedDocument): IssueDraft[] {
  const issues: IssueDraft[] = [
    ...checkSubjectConflicts(document),
    ...checkAmountTotals(document),
    ...checkDateOrder(document, 'start', 'end', '开始/结束日期', 'error'),
    ...checkDateOrder(document, 'signing', 'effective', '签订/生效日期', 'review'),
    ...checkDateOrder(document, 'effective', 'end', '生效/结束日期', 'error'),
    ...checkAttachments(document),
    ...checkResponsibilities(document),
  ];
  for (const date of document.invalidDates) {
    issues.push({
      code: 'INVALID_DATE',
      severity: 'review',
      message: `日期“${date.value}”不是可有效解释的日历日期，需核对原文或解析结果`,
      anchor: date.anchor,
    });
  }
  return issues;
}

function materializeIssues(left: IssueDraft[], right: IssueDraft[]): ConsistencyIssue[] {
  let counter = 0;
  const materialize = (draft: IssueDraft): ConsistencyIssue => ({
    id: `issue-${(++counter).toString().padStart(3, '0')}`,
    code: draft.code,
    severity: draft.severity,
    message: draft.message,
    ...(draft.anchor.side === 'left' ? { left: draft.anchor } : { right: draft.anchor }),
    relatedAnchors: draft.relatedAnchors ?? [],
  });
  return [...left.map(materialize), ...right.map(materialize)];
}

function materializeWarnings(left: WarningDraft[], right: WarningDraft[]): ProcessingWarning[] {
  let counter = 0;
  const materialize = (side: DocumentSide, draft: WarningDraft): ProcessingWarning => ({
    id: `warning-${(++counter).toString().padStart(3, '0')}`,
    side,
    kind: draft.kind,
    message: draft.message,
    ...(draft.anchor ? { anchor: draft.anchor } : {}),
  });
  return [
    ...left.map((warning) => materialize('left', warning)),
    ...right.map((warning) => materialize('right', warning)),
  ];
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
