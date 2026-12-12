import {
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  TextRun,
  UnderlineType,
  type IRunOptions,
} from 'docx';
import {
  formatChangeAnchor,
  formatRedlineAnchor,
  REDLINE_CHANGE_KIND_LABELS,
  REDLINE_CHANGE_TYPE_LABELS,
  REVIEW_STATUS_LABELS,
} from './report';
import { getReviewDecision, summarizeReviewDecisions } from './reviewStore';
import type { SourceAnchor } from '../semanticDiff/types';
import {
  VISUAL_REDLINE_DISCLAIMER,
  type RedlineChange,
  type RedlineReport,
  type ReviewDecisionMap,
} from './types';

export const REDLINE_DELETION_COLOR = 'C00000';
export const REDLINE_INSERTION_COLOR = '0000CC';

function textParagraph(text: string, bold = false): Paragraph {
  return new Paragraph({ children: [new TextRun({ text, bold })] });
}

function heading(text: string, level: (typeof HeadingLevel)[keyof typeof HeadingLevel]): Paragraph {
  return new Paragraph({ heading: level, children: [new TextRun({ text, bold: true })] });
}

function deletedRun(text: string): TextRun {
  const options: IRunOptions = {
    text: text || '（空值）',
    color: REDLINE_DELETION_COLOR,
    strike: true,
  };
  return new TextRun(options);
}

function insertedRun(text: string): TextRun {
  const options: IRunOptions = {
    text: text || '（空值）',
    color: REDLINE_INSERTION_COLOR,
    underline: { type: UnderlineType.SINGLE },
  };
  return new TextRun(options);
}

function sourceParagraph(label: string, anchor: SourceAnchor, versionIndex: number): Paragraph {
  return textParagraph(`${label}：${formatRedlineAnchor(anchor, versionIndex)}`);
}

function changeParagraphs(change: RedlineChange, decisions: ReviewDecisionMap): Paragraph[] {
  const decision = getReviewDecision(decisions, change.id);
  const paragraphs: Paragraph[] = [
    heading(`${change.label}（V${change.fromVersionIndex + 1} → V${change.toVersionIndex + 1}）`, HeadingLevel.HEADING_3),
    textParagraph(`类型：${REDLINE_CHANGE_KIND_LABELS[change.kind]} / ${REDLINE_CHANGE_TYPE_LABELS[change.changeType]}；变化 ID：${change.id}`),
    new Paragraph({
      children: [
        new TextRun({ text: '删除/旧值：', bold: true }),
        ...(change.left ? [deletedRun(change.left.value)] : [new TextRun('—')]),
      ],
    }),
    new Paragraph({
      children: [
        new TextRun({ text: '插入/新值：', bold: true }),
        ...(change.right ? [insertedRun(change.right.value)] : [new TextRun('—')]),
      ],
    }),
  ];
  if (change.left) paragraphs.push(sourceParagraph('旧值来源', change.left.anchor, change.fromVersionIndex));
  if (change.right) paragraphs.push(sourceParagraph('新值来源', change.right.anchor, change.toVersionIndex));
  paragraphs.push(
    textParagraph(`改回早期值：${change.reverted && change.reversion ? `是（V${change.reversion.earlierVersionIndex + 1} → V${change.reversion.restoredVersionIndex + 1}）` : '否'}`),
    textParagraph(`人工决定：${REVIEW_STATUS_LABELS[decision.status]}`),
    textParagraph(`人工备注：${decision.note || '—'}`),
  );
  if (change.reversion) {
    paragraphs.push(
      textParagraph(`早期值：${change.reversion.earlierValue.value}`),
      sourceParagraph('早期值来源', change.reversion.earlierValue.anchor, change.reversion.earlierVersionIndex),
      textParagraph(`恢复值：${change.reversion.restoredValue.value}`),
      sourceParagraph('恢复值来源', change.reversion.restoredValue.anchor, change.reversion.restoredVersionIndex),
    );
  }
  return paragraphs;
}

/** Build a genuine DOCX with visual formatting only; no OOXML w:ins/w:del tracked changes. */
export function createRedlineDocx(
  report: RedlineReport,
  decisions: ReviewDecisionMap = {},
): Document {
  const changeIds = report.changes.map((change) => change.id);
  const review = summarizeReviewDecisions(changeIds, decisions);
  const children: Paragraph[] = [
    new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun({ text: '多版本文档审查与视觉红线报告', bold: true })] }),
    textParagraph(`报告 ID：${report.id}`),
    textParagraph(VISUAL_REDLINE_DISCLAIMER, true),
    textParagraph('本文件不是 Word 修订模式产物；打开“审阅”不会看到这些视觉格式作为可接受/拒绝的修订。'),
    heading('变化与人工决定摘要', HeadingLevel.HEADING_1),
    textParagraph(`版本 ${report.versions.length}；相邻比较 ${report.comparisons.length}；变化 ${report.summary.totalChanges}；改回早期值 ${report.summary.revertedChanges}`),
    textParagraph(`新增 ${report.summary.added}；删除 ${report.summary.deleted}；修改 ${report.summary.modified}`),
    textParagraph(`条款 ${report.summary.clauseChanges}；语义 ${report.summary.semanticChanges}；表格单元格 ${report.summary.tableCellChanges}；附件/引用 ${report.summary.fileChanges}`),
    textParagraph(`人工决定：待审查 ${review.pending}；人工接受 ${review.accepted}；人工拒绝 ${review.rejected}；人工备注 ${review.note}`),
    heading('版本时间线', HeadingLevel.HEADING_1),
  ];
  for (const entry of report.timeline) {
    children.push(textParagraph(`V${entry.versionIndex + 1} · ${entry.path} · 新增 ${entry.added} / 删除 ${entry.deleted} / 修改 ${entry.modified} / 改回 ${entry.reverted}`));
  }
  children.push(heading('条款变化汇总', HeadingLevel.HEADING_1));
  if (!report.clauseSummaries.length) children.push(textParagraph('未识别到条款变化。'));
  for (const clause of report.clauseSummaries) {
    children.push(textParagraph(`${clause.label} · 变化 ${clause.totalChanges} · 改回 ${clause.revertedChanges} · 版本 ${clause.versionIndexes.map((index) => `V${index + 1}`).join('、')} · 最近状态 ${REDLINE_CHANGE_TYPE_LABELS[clause.latestChangeType]}`));
  }
  children.push(heading('逐项视觉红线、来源与人工审查', HeadingLevel.HEADING_1));
  if (!report.changes.length) children.push(textParagraph('未识别到相邻版本变化。'));
  for (const change of report.changes) children.push(...changeParagraphs(change, decisions));
  children.push(
    heading('复核边界', HeadingLevel.HEADING_1),
    textParagraph(report.comparisons[0]?.diff.disclaimer || '未识别不等于不存在问题。'),
    textParagraph(VISUAL_REDLINE_DISCLAIMER),
  );
  return new Document({
    creator: 'MyAgent',
    title: '多版本文档审查与视觉红线报告',
    description: VISUAL_REDLINE_DISCLAIMER,
    sections: [{ properties: {}, children }],
  });
}

export async function redlineToDocxBuffer(
  report: RedlineReport,
  decisions: ReviewDecisionMap = {},
): Promise<Uint8Array> {
  const buffer = await Packer.toBuffer(createRedlineDocx(report, decisions));
  return new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
}

export const exportRedlineDocx = redlineToDocxBuffer;

/** Convenience for callers that need the source formatter without importing the Markdown module. */
export function redlineChangeSource(change: RedlineChange, anchor: SourceAnchor): string {
  return formatChangeAnchor(change, anchor);
}
