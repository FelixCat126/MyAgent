import { describe, expect, it } from 'vitest';
import { formatConversationHtml } from '../export/conversationExport';
import { buildDesktopHealthReportMarkdown } from './healthReport';

describe('R7 & R9: XSS-safe HTML export & desktop health report', () => {
  it('escapes untrusted script/HTML tags in conversation HTML export', () => {
    const html = formatConversationHtml({
      title: '测试<script>alert(1)</script>',
      messages: [
        { role: 'user', content: '<img src=x onerror=alert(1)>' },
        { role: 'assistant', content: '安全回复 & 正常内容' },
      ],
    }, '2026-12-12T04:00:00.000Z');

    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).toContain('MyAgent v1.5.0');
  });

  it('generates a PII-free Markdown desktop health report', () => {
    const md = buildDesktopHealthReportMarkdown({
      appVersion: '1.5.0',
      sessionCount: 12,
      modelCount: 4,
      activeModelId: 'gpt-5',
      online: true,
    });
    expect(md).toContain('v1.5.0');
    expect(md).toContain('12 个');
    expect(md).toContain('4 个（财税 / 知识产权 / 法律 / 医学循证 2.0）');

    const enMd = buildDesktopHealthReportMarkdown({
      appVersion: '1.5.0',
      sessionCount: 5,
      modelCount: 2,
      activeModelId: 'gpt-5',
      online: true,
      locale: 'en',
    });
    expect(enMd).toContain('# MyAgent Desktop Environment Health Report');
    expect(enMd).toContain('**App Version**: v1.5.0');
  });
});
