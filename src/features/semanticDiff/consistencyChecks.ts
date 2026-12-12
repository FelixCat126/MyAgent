import { addDecimals, compareText, createAnchor, normalizeText } from './normalize';
import type {
  ConsistencyIssue,
  DocumentSide,
  IssueSeverity,
  ProcessingWarning,
  SourceAnchor,
} from './types';
import {
  type AmountMention,
  type DateMention,
  type IssueDraft,
  type Pair,
  type ParsedCell,
  type ParsedDocument,
  type ResponsibilityMention,
  type WarningDraft,
  extractAmounts,
  sameSubject,
  semanticKind,
  stripDetailsForResponsibility,
} from './documentParser';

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

export function checkDocument(document: ParsedDocument): IssueDraft[] {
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

export function materializeIssues(left: IssueDraft[], right: IssueDraft[]): ConsistencyIssue[] {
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

export function materializeWarnings(left: WarningDraft[], right: WarningDraft[]): ProcessingWarning[] {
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
