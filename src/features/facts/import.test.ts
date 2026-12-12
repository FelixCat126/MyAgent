import { describe, expect, it } from 'vitest';
import { webResearchReportToEvidenceBundle } from '../evidenceGraph/normalize';
import { buildEvidenceGraph } from '../evidenceGraph/graph';
import { importEvidenceFacts } from './import';

const report = {
  id: 'r1', goal: '首次质量异议', createdAt: 100, summary: '', findings: [{ text: '2026年4月5日买方首次提出质量异议', sourceRefs: ['W1'] }],
  sources: [{ ref: 'W1', requestedUrl: 'https://example.test/a', url: 'https://example.test/a', title: '通话记录', text: '2026年4月5日买方首次提出质量异议', excerpt: '2026年4月5日买方首次提出质量异议', contentHash: 'abc', capturedAt: 90, screenshotPath: '/tmp/W1.png', domPath: '/tmp/W1.html', textPath: '/tmp/W1.txt', links: [], depth: 0, origin: 'search' as const, warnings: [] }],
  steps: [], warnings: [], incomplete: false, synthesis: 'evidence-only' as const,
};

describe('evidence fact import', () => {
  it('keeps exact occurred date separate from capture and preserves confirmed facts', () => {
    const graph = buildEvidenceGraph([webResearchReportToEvidenceBundle(report, { matterId: 'matter' })], 'matter');
    const [fact] = importEvidenceFacts(graph, 'matter');
    expect(fact).toMatchObject({ eventType: 'quality-objection', occurredAt: { kind: 'exact', value: '2026-04-05' }, capturedAt: { kind: 'exact' }, status: 'unconfirmed' });
    expect(fact.sources[0].url).toBe('https://example.test/a');
    const confirmed = { ...fact, status: 'confirmed' as const, confirmedAt: 200, confirmedBy: 'local-user' };
    expect(importEvidenceFacts(graph, 'matter', [confirmed])[0]).toBe(confirmed);
  });
});
