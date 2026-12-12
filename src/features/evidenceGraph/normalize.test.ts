import { describe, expect, it } from 'vitest';
import type { WebResearchReport } from '../research/types';
import type { InvestigationReport } from '../investigation/report';
import type { SemanticDiffResult, SourceAnchor } from '../semanticDiff/types';
import { buildEvidenceGraph } from './graph';
import { evidenceAuditToMarkdown } from './audit';
import {
  investigationReportToEvidenceBundle,
  meetingToEvidenceBundle,
  semanticDiffResultToEvidenceBundle,
  webResearchReportToEvidenceBundle,
} from './normalize';

export const researchReport: WebResearchReport = {
  id: 'research-1', goal: 'Alpha 技术', createdAt: 100, summary: '摘要',
  findings: [
    { text: '有真实回链的结论', sourceRefs: ['W1', 'W2', 'W99'] },
    { text: '没有引用的结论', sourceRefs: [] },
  ],
  sources: [
    { ref: 'W1', requestedUrl: 'https://example.test/?utm_source=x', url: 'https://example.test/?utm_source=x', title: 'Alpha 来源', text: '第一行\nAlpha 原文', excerpt: 'Alpha 原文', contentHash: 'same-hash', capturedAt: 90, screenshotPath: '/tmp/W1.png', domPath: '/tmp/W1.html', textPath: '/tmp/W1.txt', links: [], depth: 0, origin: 'search', warnings: [] },
    { ref: 'W2', requestedUrl: 'https://example.test/', url: 'https://example.test/', title: '同一来源', text: '第一行\nAlpha 原文', excerpt: 'Alpha 原文', contentHash: 'same-hash', capturedAt: 91, screenshotPath: '/tmp/W2.png', domPath: '/tmp/W2.html', textPath: '/tmp/W2.txt', links: [], depth: 0, origin: 'search', warnings: [] },
  ],
  steps: [], warnings: ['访问不完整'], incomplete: true, synthesis: 'model', modelName: 'model-v1',
};

const investigationReport: InvestigationReport = {
  goal: '查明交付争议', createdAt: 200,
  sources: [{ ref: 'K1', id: 'chunk-1', path: '/tmp/contract.txt', text: '合同首页\n2026年1月2日交付设备。' }],
  questions: [
    { id: 'q1', question: '交付日期与争议', query: '交付', status: 'answered', facts: [
      { text: '供方称按期交付', sourceRef: 'K1', support: 'support', excerpt: '2026年1月2日交付设备。' },
      { text: '需方对此提出异议', sourceRef: 'K1', support: 'contradict', excerpt: '2026年1月2日交付设备。' },
    ] },
    { id: 'q2', question: '付款凭证在哪里', query: '付款', status: 'uncovered', facts: [] },
  ],
  uncovered: ['付款凭证在哪里'], conflicts: [],
};

const leftAnchor: SourceAnchor = { side: 'left', path: '/tmp/old.xlsx', line: 2, sheet: '价格', cell: 'B2', excerpt: '100元' };
const rightAnchor: SourceAnchor = { side: 'right', path: '/tmp/new.xlsx', line: 3, sheet: '价格', cell: 'B2', excerpt: '120元' };
const semanticResult: SemanticDiffResult = {
  leftPath: '/tmp/old.xlsx', rightPath: '/tmp/new.xlsx', clauses: [],
  changes: [{ id: 'amount-1', category: 'amount', changeType: 'modified', field: '价款', left: { value: '100元', anchor: leftAnchor }, right: { value: '120元', anchor: rightAnchor }, normalizedLeft: '100', normalizedRight: '120', currencyLeft: 'CNY', currencyRight: 'CNY' }],
  tables: [], files: [],
  issues: [{ id: 'issue-1', code: 'AMOUNT_TOTAL_MISMATCH', severity: 'error', message: '金额合计不一致', left: leftAnchor, right: rightAnchor, relatedAnchors: [] }],
  warnings: [], incomplete: false,
  summary: { clausesAdded: 0, clausesDeleted: 0, clausesModified: 0, semanticChanges: 1, tableCellChanges: 0, fileChanges: 0, errors: 1, reviews: 0, warnings: 0 },
  disclaimer: '本结果由确定性规则生成，仅供复核，不构成法律意见；未识别不等于不存在问题。',
};

describe('evidence normalization', () => {
  it('normalizes web research, deduplicates captured sources and rejects fabricated refs', () => {
    const bundle = webResearchReportToEvidenceBundle(researchReport, { matterId: 'matter-a' });
    const graph = buildEvidenceGraph([bundle], 'matter-a');
    expect(graph.sources).toHaveLength(1);
    expect(graph.sources[0].refs).toEqual(expect.arrayContaining(['W1', 'W2']));
    expect(graph.claims[0].citationStatus).toBe('valid');
    expect(graph.edges.some((edge) => edge.sourceId.includes('W99'))).toBe(false);
    expect(graph.invalidCitations).toEqual(expect.arrayContaining([
      expect.objectContaining({ reference: 'W99', reason: 'unknown-ref' }),
      expect.objectContaining({ reason: 'missing-ref' }),
    ]));
    expect(graph.coverage).toEqual(expect.arrayContaining([expect.objectContaining({ status: 'incomplete' })]));
    expect(graph.edges[0].anchor).toMatchObject({ url: 'https://example.test/', line: 2, domPath: '/tmp/W1.html', screenshotPath: '/tmp/W1.png' });
  });

  it('normalizes investigation relations, exact excerpt lines, conflicts and missing coverage', () => {
    const bundle = investigationReportToEvidenceBundle(investigationReport, { matterId: 'matter-a' });
    expect(bundle.claims).toHaveLength(2);
    expect(bundle.edges.map((edge) => edge.relation)).toEqual(['support', 'contradict']);
    expect(bundle.edges.every((edge) => edge.anchor.line === 2)).toBe(true);
    expect(bundle.conflicts).toHaveLength(1);
    expect(bundle.coverage).toEqual(expect.arrayContaining([expect.objectContaining({ subject: '付款凭证在哪里', status: 'missing' })]));
  });

  it('rejects an excerpt that cannot be located instead of inventing a line', () => {
    const forged: InvestigationReport = {
      ...investigationReport,
      questions: [{ id: 'q1', question: '伪造摘录', query: 'x', status: 'answered', facts: [{ text: '伪造事实', sourceRef: 'K1', support: 'support', excerpt: '原文不存在这句话' }] }],
      conflicts: [], uncovered: [],
    };
    const bundle = investigationReportToEvidenceBundle(forged);
    expect(bundle.edges).toHaveLength(0);
    expect(bundle.claims[0].citationStatus).toBe('invalid');
    expect(bundle.invalidCitations).toEqual(expect.arrayContaining([expect.objectContaining({ reason: 'excerpt-not-found' })]));
  });

  it('retains left/right versions, cell anchors and semantic conflicts', () => {
    const bundle = semanticDiffResultToEvidenceBundle(semanticResult, { matterId: 'matter-a' });
    const graph = buildEvidenceGraph([bundle]);
    expect(graph.conflicts.map((conflict) => conflict.kind)).toEqual(expect.arrayContaining(['version-change', 'contradiction']));
    expect(graph.edges.map((edge) => edge.anchor.cell)).toContain('B2');
    expect(graph.claims.map((claim) => claim.version)).toEqual(expect.arrayContaining(['left', 'right']));
    expect(graph.sources.map((source) => source.anchor.path)).toEqual(expect.arrayContaining(['/tmp/old.xlsx', '/tmp/new.xlsx']));
  });

  it('links transcript and action items to real audio timestamps', () => {
    const bundle = meetingToEvidenceBundle({
      id: 'meeting-1', audioPath: '/tmp/meeting.mp3', createdAt: 300, recordedAt: 1000,
      turns: [{ id: 'turn-1', speaker: '甲方', text: '请下周提交验收报告', start: 12, end: 15 }],
    }, { matterId: 'matter-a' });
    expect(bundle.claims.map((claim) => claim.kind)).toEqual(['transcript', 'action']);
    expect(bundle.edges.map((edge) => edge.relation)).toEqual(['context', 'support']);
    expect(bundle.edges.every((edge) => edge.anchor.path === '/tmp/meeting.mp3' && edge.anchor.start === 12)).toBe(true);
    expect(bundle.claims[0].occurredAt).toBe(13000);
  });

  it('exports real paths, invalid references, conflicts and coverage in Markdown audit', () => {
    const graph = buildEvidenceGraph([
      webResearchReportToEvidenceBundle(researchReport, { matterId: 'matter-a' }),
      semanticDiffResultToEvidenceBundle(semanticResult, { matterId: 'matter-a' }),
    ], 'matter-a');
    const markdown = evidenceAuditToMarkdown(graph);
    expect(markdown).toContain('https://example.test/#line 2');
    expect(markdown).toContain('/tmp/old.xlsx');
    expect(markdown).toContain('W99');
    expect(markdown).toContain('Coverage gaps');
    expect(markdown).toContain('version-change');
    expect(markdown).toContain('does not establish');
  });
});
