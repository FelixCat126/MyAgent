import { describe, expect, it } from 'vitest';
import { buildPatentPortfolioDiagnostics } from './claimCoverage';
import { computeTrademarkTextMetrics } from './trademarkSimilarity';
import { analyzeWorkOwnershipChain } from './workChain';
import type { ClaimChartRow, IpEvidenceEvent, PatentClaim } from './types';

describe('ip-cn 1.5.0 enhanced IP diagnostics', () => {
  it('detects multiple-dependent-on-multiple claims and computes element coverage ratio', () => {
    const source = { id: 's1', quality: 'original' as const };
    const claims: PatentClaim[] = [
      { id: 'c1', patentId: 'CN1', claimNumber: '1', kind: 'independent', text: '一种装置，包括A；B。', source, revision: 1 },
      { id: 'c2', patentId: 'CN1', claimNumber: '2', kind: 'dependent', text: '根据权利要求1所述的装置，包括C。', references: ['1'], source, revision: 1 },
      { id: 'c3', patentId: 'CN1', claimNumber: '3', kind: 'dependent', text: '根据权利要求1或2所述的装置，包括D。', references: ['1', '2'], source, revision: 1 },
      { id: 'c4', patentId: 'CN1', claimNumber: '4', kind: 'dependent', text: '根据权利要求2或3所述的装置，包括E。', references: ['2', '3'], source, revision: 1 },
    ];
    const rows: ClaimChartRow[] = [
      {
        id: 'r1',
        materialId: 'm1',
        element: { id: 'e1', claimId: 'c1', claimNumber: '1', index: 0, text: 'A', start: 0, end: 1, source },
        status: 'located',
        review: { status: 'confirmed', subjectRevision: 1 },
      },
      {
        id: 'r2',
        materialId: 'm1',
        element: { id: 'e2', claimId: 'c1', claimNumber: '1', index: 1, text: 'B', start: 2, end: 3, source },
        status: 'unlocated',
        review: { status: 'pending', subjectRevision: 1 },
      },
    ];
    const diag = buildPatentPortfolioDiagnostics(claims, rows);
    expect(diag.dependencies.find((d) => d.claimNumber === '4')?.hasMultipleDependentParent).toBe(true);
    expect(diag.issues.some((i) => i.code === 'MULTIPLE_DEPENDENT_ON_MULTIPLE')).toBe(true);
    expect(diag.coverage.find((c) => c.claimNumber === '1')).toMatchObject({
      totalElements: 2,
      locatedElements: 1,
      coverageRatio: 0.5,
      screeningBand: 'partially-located',
    });
  });

  it('computes deterministic Levenshtein, LCS and Jaccard metrics for trademarks', () => {
    const metrics = computeTrademarkTextMetrics('星辰智算 AI', '星辰智脑AI');
    expect(metrics.levenshteinDistance).toBe(1);
    expect(metrics.longestCommonSubstring).toBe('星辰智');
    expect(metrics.normalizedSimilarity).toBeGreaterThan(0.8);
    expect(metrics.reviewHint).toBe('high-lexical-overlap');
  });

  it('detects ownership chain origin gaps and publication-before-creation anomalies', () => {
    const source = { id: 'w1', quality: 'verified-copy' as const };
    const events: IpEvidenceEvent[] = [
      { id: 'e1', workId: 'work-1', kind: 'creation-claim', occurredAt: '2025-05-01', sources: [source], revision: 1 },
      { id: 'e2', workId: 'work-1', kind: 'publication', occurredAt: '2025-03-01', sources: [source], revision: 1 },
    ];
    const diag = analyzeWorkOwnershipChain(events);
    expect(diag.issues.some((i) => i.code === 'PUBLICATION_BEFORE_CREATION')).toBe(true);
  });
});
