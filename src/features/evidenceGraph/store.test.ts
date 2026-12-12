import { beforeEach, describe, expect, it } from 'vitest';
import type { WebResearchReport } from '../research/types';
import { MAX_EVIDENCE_BUNDLES } from './anchors';
import { registerEvidenceBundle, clearBundle, normalizePersistedEvidence, selectActiveEvidenceGraph, useEvidenceStore } from './store';

function report(id = 'research-store'): WebResearchReport {
  return {
    id, goal: 'Store goal', createdAt: 1, summary: '',
    findings: [{ text: `claim-${id}`, sourceRefs: ['W1'] }],
    sources: [{ ref: 'W1', requestedUrl: 'https://example.test/', url: 'https://example.test/', title: 'Source', text: 'line one', excerpt: 'line one', contentHash: id, capturedAt: 1, screenshotPath: '/tmp/source.png', domPath: '/tmp/source.html', textPath: '/tmp/source.txt', links: [], depth: 0, origin: 'seed', warnings: [] }],
    steps: [], warnings: [], incomplete: false, synthesis: 'evidence-only',
  };
}

beforeEach(() => {
  useEvidenceStore.setState({ bundles: [], activeMatterId: undefined });
});

describe('evidence store integration', () => {
  it('registers raw reports, replaces by bundle id, filters the active matter and clears bundles', () => {
    const bundle = registerEvidenceBundle(report(), { matterId: 'matter-a' });
    registerEvidenceBundle({ ...report(), findings: [{ text: 'replacement', sourceRefs: ['W1'] }] }, { matterId: 'matter-a' });
    registerEvidenceBundle(report('research-other'), { matterId: 'matter-b' });
    expect(useEvidenceStore.getState().bundles).toHaveLength(2);
    expect(useEvidenceStore.getState().bundles.find((item) => item.id === bundle.id)?.claims[0].text).toBe('replacement');
    useEvidenceStore.getState().setActiveMatter('matter-a');
    const graph = selectActiveEvidenceGraph(useEvidenceStore.getState());
    expect(graph.claims.map((claim) => claim.text)).toEqual(['replacement']);
    clearBundle(bundle.id);
    expect(useEvidenceStore.getState().bundles.map((item) => item.id)).toEqual(['research:research-other']);
  });

  it('migrates flat legacy graphs and raw report arrays while revalidating edges', () => {
    const migrated = normalizePersistedEvidence({
      activeMatterId: 'legacy-matter',
      id: 'legacy-1',
      sources: [{ id: 's1', ref: 'S1', path: '/tmp/legacy.txt', line: 4, title: 'Legacy' }],
      claims: [{ id: 'c1', text: 'Legacy claim', sourceRefs: ['S1', 'FAKE'] }],
    });
    expect(migrated.activeMatterId).toBe('legacy-matter');
    expect(migrated.bundles[0].edges).toHaveLength(1);
    expect(migrated.bundles[0].claims[0].id).toBe('c1');
    expect(migrated.bundles[0].invalidCitations).toEqual(expect.arrayContaining([expect.objectContaining({ reference: 'FAKE' })]));

    const reports = normalizePersistedEvidence({ reports: [report('legacy-report')] });
    expect(reports.bundles[0].claims[0].text).toBe('claim-legacy-report');
  });

  it('keeps normalized claim ids stable across repeated persistence migration', () => {
    const bundle = registerEvidenceBundle(report());
    const once = normalizePersistedEvidence({ bundles: [bundle] }).bundles[0];
    const twice = normalizePersistedEvidence({ bundles: [once] }).bundles[0];
    expect(once.claims[0].id).toBe(bundle.claims[0].id);
    expect(twice.claims[0].id).toBe(bundle.claims[0].id);
    expect(twice.edges[0].claimId).toBe(bundle.claims[0].id);
  });

  it('enforces the persisted bundle capacity', () => {
    for (let index = 0; index < MAX_EVIDENCE_BUNDLES + 5; index += 1) {
      registerEvidenceBundle({ kind: 'meeting', report: { id: `meeting-${index}`, audioPath: `/tmp/${index}.mp3`, turns: [], createdAt: index } });
    }
    expect(useEvidenceStore.getState().bundles).toHaveLength(MAX_EVIDENCE_BUNDLES);
    expect(useEvidenceStore.getState().bundles[0].id).toBe(`meeting-${MAX_EVIDENCE_BUNDLES + 4}`);
    expect(useEvidenceStore.getState().bundles.some((bundle) => bundle.id === 'meeting-0')).toBe(false);
  });
});
