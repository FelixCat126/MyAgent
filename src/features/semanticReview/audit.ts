import type { HybridSemanticReview, SemanticReviewStatus } from './types';

const labels: Record<SemanticReviewStatus, string> = {
  pending: '待人工复核',
  accepted: '人工接受',
  rejected: '人工拒绝',
};

function text(value: string): string {
  return value.replace(/\r/g, '').trim();
}

export function semanticReviewSummary(review: HybridSemanticReview): Record<SemanticReviewStatus, number> {
  const summary: Record<SemanticReviewStatus, number> = { pending: 0, accepted: 0, rejected: 0 };
  for (const suggestion of review.suggestions) summary[suggestion.status] += 1;
  return summary;
}

/** The audit describes suggestions and human decisions only; it never represents an edited diff. */
export function semanticReviewAuditToMarkdown(review: HybridSemanticReview): string {
  const summary = semanticReviewSummary(review);
  const lines = [
    '# 可验证混合语义复核审计',
    '',
    `- 复核 ID：${review.id}`,
    `- 创建时间：${new Date(review.createdAt).toISOString()}`,
    `- 左文档：${review.leftPath}`,
    `- 右文档：${review.rightPath}`,
    `- 模型：${review.model ? `${review.model.name} (${review.model.id}, ${review.model.provider}, ${review.model.isLocal ? '本地' : '云端'})` : '未使用模型'}`,
    `- 建议状态：待复核 ${summary.pending} / 接受 ${summary.accepted} / 拒绝 ${summary.rejected}`,
    `- 无效建议/引用剔除：${review.droppedSuggestions} / ${review.droppedCitations}`,
    '- 声明：接受或拒绝仅记录人工复核决定，不会自动修改 SemanticDiffResult。',
    '',
    '## 建议与原文证据',
    '',
  ];
  if (!review.suggestions.length) lines.push('无通过原文验证的建议。', '');
  for (const suggestion of review.suggestions) {
    lines.push(
      `### ${text(suggestion.title)}`,
      '',
      `- 建议 ID：${suggestion.id}`,
      `- 类型/来源：${suggestion.kind} / ${suggestion.source}`,
      `- 状态：${labels[suggestion.status]}`,
      `- 关联：clauseId=${suggestion.clauseId}；changeId=${suggestion.changeId}`,
      `- 理由：${text(suggestion.rationale)}`,
      ...(suggestion.reviewedAt ? [`- 人工决定时间：${new Date(suggestion.reviewedAt).toISOString()}`] : []),
      ...(suggestion.note ? [`- 人工备注：${text(suggestion.note)}`] : []),
      '- 原文：',
    );
    for (const citation of suggestion.citations) {
      lines.push(`  - ${citation.side}${citation.path ? ` · ${citation.path}` : ''}：`, '', '    > ' + text(citation.excerpt).split('\n').join('\n    > '));
    }
    lines.push('');
  }
  lines.push('## 审计事件', '');
  for (const event of review.audit) {
    lines.push(`- ${new Date(event.at).toISOString()} · ${event.action}${event.suggestionId ? ` · ${event.suggestionId}` : ''}${event.note ? ` · ${text(event.note)}` : ''}`);
  }
  lines.push('', '未识别或未生成建议不等于不存在语义问题；本审计不构成法律意见。', '');
  return lines.join('\n');
}
