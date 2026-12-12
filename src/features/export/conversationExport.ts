import { APP_VERSION } from '../../constants/appVersion';

export interface ExportableMessage {
  role: string;
  content: string;
  timestamp?: number;
}

export interface ExportableSession {
  title?: string;
  messages: readonly ExportableMessage[];
}

/**
 * Formats a desktop chat session into a clean, publication-ready Markdown archive
 * with metadata header, message count, and structured role sections.
 */
export function formatConversationMarkdown(session: ExportableSession, exportedAtIso = new Date().toISOString()): string {
  const title = (session.title ?? '').trim() || 'MyAgent 对话记录';
  const lines: string[] = [
    `# ${title}`,
    '',
    `- **导出时间**：${exportedAtIso}`,
    `- **消息总数**：${session.messages.length} 条`,
    `- **生成工具**：MyAgent v${APP_VERSION}`,
    '',
    '---',
    '',
  ];

  for (let i = 0; i < session.messages.length; i += 1) {
    const m = session.messages[i];
    const roleLabel = m.role === 'user' ? '用户' : m.role === 'assistant' ? '助手' : m.role;
    const ts = typeof m.timestamp === 'number' && Number.isFinite(m.timestamp)
      ? `（${new Date(m.timestamp).toISOString().replace('T', ' ').slice(0, 19)} UTC）`
      : '';
    lines.push(`## ${i + 1}. ${roleLabel}${ts}`, '', (m.content ?? '').trim(), '', '---', '');
  }

  return lines.join('\n').trimEnd() + '\n';
}

export function escapeHtml(raw: string): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Formats a desktop chat session into an XSS-safe, print-ready standalone HTML document.
 */
export function formatConversationHtml(session: ExportableSession, exportedAtIso = new Date().toISOString()): string {
  const title = escapeHtml((session.title ?? '').trim() || 'MyAgent 对话记录');
  const turns = session.messages.map((m, idx) => {
    const roleLabel = m.role === 'user' ? '用户' : m.role === 'assistant' ? '助手' : escapeHtml(m.role);
    const body = escapeHtml((m.content ?? '').trim()).replace(/\n/g, '<br/>');
    return `<section class="turn turn-${m.role === 'user' ? 'user' : 'assistant'}"><h2>${idx + 1}. ${roleLabel}</h2><div class="body">${body}</div></section>`;
  }).join('\n');

  return [
    '<!doctype html>',
    '<html lang="zh-CN">',
    '<head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>',
    `<title>${title}</title>`,
    '<style>body{font-family:-apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;max-width:860px;margin:2rem auto;padding:0 1.2rem;color:#1f2937;line-height:1.65}header{border-bottom:1px solid #e5e7eb;padding-bottom:1rem;margin-bottom:1.5rem}.meta{font-size:12px;color:#6b7280}.turn{margin-bottom:1.25rem;padding:1rem;border-radius:10px;border:1px solid #e5e7eb}.turn-user{background:#f8fafc}.turn-assistant{background:#fff}h2{margin:0 0 .5rem;font-size:14px;color:#0f766e}.body{font-size:14px;word-break:break-word}@media print{body{margin:0;max-width:none}}</style>',
    '</head><body>',
    `<header><h1>${title}</h1><div class="meta">导出时间：${escapeHtml(exportedAtIso)} · 消息总数：${session.messages.length} 条 · MyAgent v${APP_VERSION}</div></header>`,
    turns,
    '</body></html>',
  ].join('\n');
}
