import { describe, expect, it } from 'vitest';
import { buildLegalReviewIssues, diffLegalDocuments, extractLegalFacts, legalFactsToMarkdown, sortLegalFacts } from './evidence';

describe('legal evidence workbench', () => {
  it('extracts dated facts with actors and source snapshots without legal conclusions', () => {
    const facts = extractLegalFacts('2026年4月5日，原告通知被告设备异常。\n2026-04-06 被告回复会检查。', { path: '录音/04-05.m4a', ref: 'K2' });
    expect(facts).toHaveLength(2);
    expect(facts[0]).toMatchObject({ date: '2026-04-05', verified: false });
    expect(facts[0].actors).toEqual(expect.arrayContaining(['原告', '被告']));
    expect(facts[1].date).toBe('2026-04-06');
    expect(facts[0].source).toMatchObject({ path: '录音/04-05.m4a', ref: 'K2' });
    expect(sortLegalFacts(facts)[0].date).toBe('2026-04-05');
  });

  it('builds an editable-review checklist and exportable workpaper', () => {
    const facts = extractLegalFacts('设备异常。', { path: '' });
    const issues = buildLegalReviewIssues(facts);
    expect(issues.map((issue) => issue.kind)).toEqual(expect.arrayContaining(['missing-date', 'missing-actor', 'missing-source', 'unverified']));
    const markdown = legalFactsToMarkdown(facts, issues);
    expect(markdown).toContain('不构成法律意见');
    expect(markdown).toContain('待核查清单');
  });

  it('computes line-level document differences', () => {
    const diff = diffLegalDocuments('第一条\n第二条\n第三条', '第一条\n第二条之二\n第三条');
    expect(diff.added).toBe(1);
    expect(diff.deleted).toBe(1);
    expect(diff.lines).toContainEqual({ kind: 'equal', text: '第一条', oldLine: 1, newLine: 1 });
  });
});
