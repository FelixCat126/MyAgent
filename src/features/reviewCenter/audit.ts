import { verifyReviewAuditLog } from './auditStore';
import type { ReviewAuditEntry, ReviewAuditSnapshot } from './types';

function md(value: unknown): string {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\|/g, '\\|')
    .replace(/\r?\n/g, '<br>')
    .trim();
}

function code(value: unknown): string {
  return `\`${String(value ?? '').replace(/`/g, "'")}\``;
}

function snapshot(value: ReviewAuditSnapshot): string {
  return md(JSON.stringify(value));
}

/** Deterministic Markdown export of the independent, append-only review audit. */
export function reviewAuditToMarkdown(entries: readonly ReviewAuditEntry[]): string {
  const verification = verifyReviewAuditLog(entries);
  const lines = [
    '# 统一复核与审批中心审计日志',
    '',
    `- 记录数：${entries.length}`,
    `- 完整性校验：${verification.ok ? '通过' : `失败（第 ${verification.index + 1} 条：${md(verification.error)}）`}`,
    '- 操作者：所有记录均应为 `local-user`',
    '',
    '> 本日志只追加记录。阅读回执、人工复核与批准均不等于证据问题已自动解决；原始证据和来源记录不因导出而改变。',
    '',
  ];
  if (!entries.length) lines.push('暂无审计记录。', '');
  for (const entry of entries) {
    lines.push(`## ${entry.sequence}. ${md(entry.itemTitle) || code(entry.itemId)}`, '');
    lines.push(`- 审计 ID：${code(entry.id)}`);
    lines.push(`- 时间：${new Date(entry.at).toISOString()} (${entry.at})`);
    lines.push(`- 操作者：${code(entry.actor)}`);
    lines.push(`- 复核项：${code(entry.itemId)}`);
    lines.push(`- 类型：${md(entry.itemType)}；事项：${entry.matterId ? code(entry.matterId) : '未关联事项'}`);
    lines.push(`- 操作：${md(entry.action)}；结果：${entry.outcome === 'success' ? '成功' : '失败'}`);
    lines.push(`- 理由：${md(entry.reason)}`);
    lines.push(`- 前状态：${code(snapshot(entry.before))}`);
    lines.push(`- 后状态：${code(snapshot(entry.after))}`);
    if (entry.error) lines.push(`- 错误：${md(entry.error)}`);
    lines.push(`- 前向摘要：${code(entry.previousHash)}`);
    lines.push(`- 完整性摘要：${code(entry.integrity)}`, '');
  }
  return lines.join('\n');
}

export const exportReviewAuditMarkdown = reviewAuditToMarkdown;
