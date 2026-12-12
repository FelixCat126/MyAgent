import { semanticDiffToMarkdown } from '../semanticDiff/report';
import type { SourceAnchor, SourcedValue } from '../semanticDiff/types';
import { getReviewDecision, summarizeReviewDecisions } from './reviewStore';
import {
  sourceVersionIndex,
  VISUAL_REDLINE_DISCLAIMER,
  type RedlineChange,
  type RedlineReport,
  type ReviewDecisionMap,
  type ReviewStatus,
} from './types';

export const REVIEW_STATUS_LABELS: Record<ReviewStatus, string> = {
  pending: '待审查',
  accepted: '人工接受',
  rejected: '人工拒绝',
  note: '人工备注',
};

export const REDLINE_CHANGE_TYPE_LABELS = {
  added: '新增',
  deleted: '删除',
  modified: '修改',
} as const;

export const REDLINE_CHANGE_KIND_LABELS = {
  clause: '条款',
  semantic: '语义要素',
  'table-cell': '表格单元格',
  file: '附件/引用',
} as const;

function escapeMarkdown(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\r\n?|\n/g, '<br>');
}

export function formatRedlineAnchor(anchor: SourceAnchor, versionIndex?: number): string {
  const location = [
    versionIndex === undefined ? '' : `V${versionIndex + 1}`,
    `${anchor.path}#L${anchor.line}`,
    anchor.page === undefined ? '' : `第${anchor.page}页`,
    anchor.sheet === undefined ? '' : `工作表=${anchor.sheet}`,
    anchor.cell === undefined ? '' : `单元格=${anchor.cell}`,
    anchor.segmentId === undefined ? '' : `分段=${anchor.segmentId}`,
  ].filter(Boolean).join(' · ');
  return `${location}${anchor.excerpt ? `；原文“${anchor.excerpt}”` : ''}`;
}

export function formatChangeAnchor(change: RedlineChange, anchor: SourceAnchor): string {
  return formatRedlineAnchor(anchor, sourceVersionIndex(change, anchor));
}

function optionalValue(change: RedlineChange, side: 'left' | 'right'): SourcedValue | undefined {
  return change[side];
}

function markdownValue(change: RedlineChange, side: 'left' | 'right'): string {
  const value = optionalValue(change, side);
  return value
    ? `${escapeMarkdown(value.value)}<br>${escapeMarkdown(formatChangeAnchor(change, value.anchor))}`
    : '—';
}

export function redlineToMarkdown(
  report: RedlineReport,
  decisions: ReviewDecisionMap = {},
): string {
  const review = summarizeReviewDecisions(report.changes.map((change) => change.id), decisions);
  const lines: string[] = [
    '# 多版本文档审查与视觉红线报告',
    '',
    `- 报告 ID：${report.id}`,
    `- 版本数：${report.versions.length}`,
    `- 声明：${VISUAL_REDLINE_DISCLAIMER}`,
    `- 人工决定：待审查 ${review.pending} / 接受 ${review.accepted} / 拒绝 ${review.rejected} / 备注 ${review.note}`,
    '',
    '## 版本时间线',
    '',
    '| 版本 | 文档 | 相对上一版新增 | 删除 | 修改 | 改回早期值 |',
    '| --- | --- | ---: | ---: | ---: | ---: |',
    ...report.timeline.map((entry) => {
      const version = report.versions[entry.versionIndex];
      return `| ${version?.label || `V${entry.versionIndex + 1}`} | ${escapeMarkdown(entry.path)} | ${entry.added} | ${entry.deleted} | ${entry.modified} | ${entry.reverted} |`;
    }),
    '',
    '## 条款变化汇总',
    '',
  ];
  if (!report.clauseSummaries.length) lines.push('未识别到条款变化。', '');
  else {
    lines.push('| 条款 | 变化数 | 改回次数 | 涉及版本 | 最近状态 |', '| --- | ---: | ---: | --- | --- |');
    for (const clause of report.clauseSummaries) {
      lines.push(`| ${escapeMarkdown(clause.label)} | ${clause.totalChanges} | ${clause.revertedChanges} | ${clause.versionIndexes.map((index) => `V${index + 1}`).join('、')} | ${REDLINE_CHANGE_TYPE_LABELS[clause.latestChangeType]} |`);
    }
    lines.push('');
  }

  lines.push('## 全部变化与人工审查', '');
  if (!report.changes.length) lines.push('未识别到相邻版本变化。', '');
  for (const [index, change] of report.changes.entries()) {
    const decision = getReviewDecision(decisions, change.id);
    lines.push(
      `### ${index + 1}. ${escapeMarkdown(change.label)}`,
      '',
      `- 比较：V${change.fromVersionIndex + 1} → V${change.toVersionIndex + 1}`,
      `- 类型：${REDLINE_CHANGE_KIND_LABELS[change.kind]} / ${REDLINE_CHANGE_TYPE_LABELS[change.changeType]}`,
      `- 变化 ID：${change.id}`,
      `- 改回早期值：${change.reverted && change.reversion ? `是，V${change.reversion.earlierVersionIndex + 1} → V${change.reversion.restoredVersionIndex + 1}` : '否'}`,
      `- 人工决定：${REVIEW_STATUS_LABELS[decision.status]}`,
      `- 人工备注：${decision.note ? escapeMarkdown(decision.note) : '—'}`,
      '',
      '| 删除/旧值（视觉红色删除线） | 插入/新值（视觉蓝色下划线） |',
      '| --- | --- |',
      `| ${markdownValue(change, 'left')} | ${markdownValue(change, 'right')} |`,
      '',
    );
    if (change.reversion) {
      lines.push(
        '改回来源：',
        `- 早期值（V${change.reversion.earlierVersionIndex + 1}）：${escapeMarkdown(change.reversion.earlierValue.value)}；${escapeMarkdown(formatRedlineAnchor(change.reversion.earlierValue.anchor, change.reversion.earlierVersionIndex))}`,
        `- 恢复值（V${change.reversion.restoredVersionIndex + 1}）：${escapeMarkdown(change.reversion.restoredValue.value)}；${escapeMarkdown(formatRedlineAnchor(change.reversion.restoredValue.anchor, change.reversion.restoredVersionIndex))}`,
        '',
      );
    }
  }

  lines.push('## 相邻版本 SemanticDiffResult 原始报告', '');
  for (const comparison of report.comparisons) {
    lines.push(
      `### V${comparison.fromVersionIndex + 1} → V${comparison.toVersionIndex + 1}`,
      '',
      `比较 ID：${comparison.id}`,
      '',
      semanticDiffToMarkdown(comparison.diff),
      '',
    );
  }
  lines.push('## 复核边界', '', report.comparisons[0]?.diff.disclaimer || '未识别不等于不存在问题。', VISUAL_REDLINE_DISCLAIMER, '');
  return lines.join('\n');
}

export const exportRedlineMarkdown = redlineToMarkdown;
