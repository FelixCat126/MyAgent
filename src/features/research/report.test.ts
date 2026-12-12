import { describe, expect, it } from 'vitest';
import { buildEvidenceOnlySynthesis, buildResearchQueries, normalizeResearchSynthesis, normalizeResearchUrl, researchReportToMarkdown, selectFollowUpLinks } from './report';
import type { WebResearchReport, WebResearchSource } from './types';

const source = (patch: Partial<WebResearchSource> = {}): WebResearchSource => ({
  ref: 'W1', requestedUrl: 'https://example.test/start', url: 'https://example.test/start', title: 'Alpha 官方说明',
  text: 'Alpha 方案支持离线运行，并保留完整的来源记录。第二句话说明其他内容。', excerpt: 'Alpha 方案支持离线运行，并保留完整的来源记录。',
  contentHash: 'abc', capturedAt: 1, screenshotPath: '/tmp/W1.png', domPath: '/tmp/W1.html', textPath: '/tmp/W1.txt',
  links: [{ text: 'Alpha 技术规范', url: '/spec' }, { text: '登录', url: '/login' }, { text: '无关页面', url: '/other' }],
  depth: 0, origin: 'search', warnings: [], ...patch,
});

describe('web research evidence report', () => {
  it('normalizes URLs and plans distinct subqueries', () => {
    expect(normalizeResearchUrl('https://example.test/a?utm_source=x&b=1#top')).toBe('https://example.test/a?b=1');
    expect(() => normalizeResearchUrl('file:///tmp/a')).toThrow();
    expect(() => normalizeResearchUrl('https://user:pass@example.test')).toThrow();
    expect(buildResearchQueries('研究 Alpha；比较 Beta')).toEqual(['研究 Alpha；比较 Beta', '研究 Alpha', '比较 Beta']);
  });

  it('follows only relevant, unvisited HTTP links', () => {
    const links = selectFollowUpLinks(source(), 'Alpha 技术', new Set(['https://example.test/other']), 3);
    expect(links).toEqual([{ text: 'Alpha 技术规范', url: 'https://example.test/spec' }]);
  });

  it('drops fabricated model citations and preserves real references', () => {
    const result = normalizeResearchSynthesis('```json\n{"summary":"摘要","findings":[{"text":"可靠结论","sourceRefs":["W1","W99"]},{"text":"伪造结论","sourceRefs":["W99"]}]}\n```', [source()]);
    expect(result.findings).toEqual([{ text: '可靠结论', sourceRefs: ['W1'] }]);
    expect(() => normalizeResearchSynthesis('{"summary":"无证据","findings":[]}', [source()])).toThrow();
  });

  it('builds evidence-only findings and exports source locations and warnings', () => {
    const synthesis = buildEvidenceOnlySynthesis('Alpha 来源', [source()]);
    expect(synthesis.findings[0]).toMatchObject({ sourceRefs: ['W1'] });
    const report: WebResearchReport = { id: 'r', goal: 'Alpha 来源', createdAt: 1, ...synthesis, sources: [{ ...source(), warnings: ['DOM 快照已截断'] }], steps: [], warnings: ['W1：DOM 快照已截断'], incomplete: true, synthesis: 'evidence-only' };
    const markdown = researchReportToMarkdown(report);
    expect(markdown).toContain('[W1]');
    expect(markdown).toContain('/tmp/W1.png');
    expect(markdown).toContain('不能视为完整覆盖');
  });
});
