import { describe, expect, it } from 'vitest';
import { buildEvidenceGraph } from '../evidenceGraph/graph';
import type { EvidenceBundle } from '../evidenceGraph/types';
import { reportBlockToMarkdown, reportToMarkdown } from './markdown';
import { createCitationFromEvidenceClaim, createReportBlock, createReportDraft, normalizeReportDraft } from './model';
import { REPORT_TEMPLATES } from './templates';
import type { DiffReportBlock, ReportBlock } from './types';

export function evidenceFixture(): EvidenceBundle {
  const anchor = { path: '/tmp/contract.txt', line: 8, excerpt: '价款原文' };
  return {
    id: 'bundle-a', kind: 'investigation', matterId: 'matter-a', title: '案件证据', createdAt: 1,
    sources: [{
      id: 'source-a', dedupeKey: 'source-a', bundleIds: ['bundle-a'], matterId: 'matter-a', origin: 'document',
      ref: 'E1', refs: ['E1'], title: '合同原件', anchor, capturedAt: 10, contentHash: 'hash-a',
    }],
    claims: [{ id: 'claim-a', bundleId: 'bundle-a', matterId: 'matter-a', kind: 'fact', text: '价款由100元变更为120元', citationStatus: 'valid' }],
    edges: [{ id: 'edge-a', claimId: 'claim-a', sourceId: 'source-a', bundleId: 'bundle-a', matterId: 'matter-a', relation: 'support', anchor }],
    coverage: [], conflicts: [], invalidCitations: [], warnings: [],
  };
}

describe('reportStudio blocks, templates and citations', () => {
  it('provides three native report templates and creates all six editable block shapes', () => {
    expect(REPORT_TEMPLATES.map((template) => template.name)).toEqual(['案件复核报告', '合同差异报告', '研究证据报告']);
    const kinds = ['summary', 'facts', 'timeline', 'diff', 'table', 'appendix'] as const;
    const blocks = kinds.map((kind) => createReportBlock(kind, 1, `id-${kind}`));
    expect(blocks.map((block) => block.kind)).toEqual(kinds);
    expect(blocks.map((block) => block.id)).toEqual(kinds.map((kind) => `id-${kind}`));
    expect(blocks.every((block) => Array.isArray(block.citations))).toBe(true);
    const diff = blocks[3] as DiffReportBlock;
    expect(diff.author).toBe('MyAgent Report Studio');
    expect(diff.changedAt).toBe(new Date(1).toISOString());
  });

  it('captures a claim with its real source edge and serializes all ordered block content', () => {
    const graph = buildEvidenceGraph([evidenceFixture()], 'matter-a');
    const citation = createCitationFromEvidenceClaim(graph, 'claim-a', 'citation-a');
    expect(citation.sources[0]).toMatchObject({ sourceId: 'source-a', ref: 'E1', relation: 'support', contentHash: 'hash-a' });
    expect(citation.sources[0].anchor).toMatchObject({ path: '/tmp/contract.txt', line: 8, excerpt: '价款原文' });

    const draft = createReportDraft('contract-diff', { id: 'draft-a', now: 1 });
    const summary = { ...createReportBlock('summary', 1, 'summary-a'), title: '执行摘要', text: '摘要正文', citations: [citation] };
    const facts = { ...createReportBlock('facts', 1, 'facts-a'), facts: [{ id: 'fact-a', text: '事实甲' }] };
    const timeline = { ...createReportBlock('timeline', 1, 'timeline-a'), events: [{ id: 'event-a', date: '2026-10-27', text: '完成复核' }] };
    const diff = { ...createReportBlock('diff', 1, 'diff-a'), before: '100元', after: '120元', author: '复核员', changedAt: '2026-10-27T08:00:00.000Z' };
    const table = { ...createReportBlock('table', 1, 'table-a'), columns: ['项目', '变更|值'], rows: [['价款', '100→120']] };
    const appendix = { ...createReportBlock('appendix', 1, 'appendix-a'), text: '附录说明' };
    draft.blocks = [summary, facts, timeline, diff, table, appendix];
    const markdown = reportToMarkdown(draft);
    for (const content of ['摘要正文', '事实甲', '2026-10-27', '完成复核', '100元', '120元', '复核员', '变更\\|值', '附录说明', 'claim-a', '/tmp/contract.txt#line 8', '价款原文']) {
      expect(markdown).toContain(content);
    }
    expect(markdown.indexOf('摘要正文')).toBeLessThan(markdown.indexOf('事实甲'));
    expect(markdown.indexOf('事实甲')).toBeLessThan(markdown.indexOf('完成复核'));
    expect(reportBlockToMarkdown(diff)).toContain('Word 修订：复核员');
  });

  it('rejects claims without sources and normalizes malformed persisted blocks safely', () => {
    const bundle = evidenceFixture();
    bundle.edges = [];
    const graph = buildEvidenceGraph([bundle]);
    expect(() => createCitationFromEvidenceClaim(graph, 'claim-a')).toThrow('没有有效');

    const normalized = normalizeReportDraft({
      id: 'legacy', templateId: 'contract-diff', title: '旧草稿', createdAt: 5,
      style: { bodyFont: 'Body X', headingFont: 'Heading X', header: 'H', footer: 'F' },
      blocks: [
        { id: 'same', kind: 'summary', title: 'A', text: 'text', citations: [{ claimId: 'bad', claimText: 'bad', sources: [{ ref: 'X', anchor: {} }] }] },
        { id: 'same', kind: 'table', columns: ['A', 'B'], rows: [['only-one']] },
        { kind: 'unknown', text: 'discard' },
      ],
    });
    expect(normalized.blocks).toHaveLength(2);
    expect(new Set(normalized.blocks.map((block) => block.id)).size).toBe(2);
    expect(normalized.blocks[0].citations).toEqual([]);
    expect(normalized.blocks[1]).toMatchObject({ kind: 'table', columns: ['A', 'B'], rows: [['only-one', '']] });
    expect(normalized.style.bodyFont).toBe('Body X');
  });

  it('keeps report block markdown tied to the supplied block rather than a fixed template', () => {
    const block: ReportBlock = { ...createReportBlock('appendix', 1, 'last'), title: '自定义附录', text: '只存在于此区块的内容' };
    expect(reportBlockToMarkdown(block)).toContain('## 自定义附录');
    expect(reportBlockToMarkdown(block)).toContain('只存在于此区块的内容');
  });
});
