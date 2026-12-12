import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../utils/zustandFileStorage', async () => {
  const { createJSONStorage } = await import('zustand/middleware');
  return { zustandPersistJson: createJSONStorage(() => localStorage), flushZustandFilePersist: async () => {} };
});

import { buildEvidenceGraph } from '../evidenceGraph/graph';
import type { EvidenceBundle } from '../evidenceGraph/types';
import { createCitationFromEvidenceClaim, createReportDraft } from './model';
import { REPORT_STUDIO_STORAGE_KEY, REPORT_STUDIO_STORAGE_VERSION, useReportStudioStore } from './store';

const store = () => useReportStudioStore.getState();

function citation() {
  const anchor = { url: 'https://example.test/evidence', line: 3, excerpt: '证据摘录' };
  const bundle: EvidenceBundle = {
    id: 'b', kind: 'research', title: '证据', createdAt: 1,
    sources: [{ id: 's', dedupeKey: 's', bundleIds: ['b'], origin: 'web', ref: 'W1', refs: ['W1'], title: '网页证据', anchor }],
    claims: [{ id: 'c', bundleId: 'b', kind: 'finding', text: '持久化声明', citationStatus: 'valid' }],
    edges: [{ id: 'e', claimId: 'c', sourceId: 's', bundleId: 'b', relation: 'support', anchor }],
    coverage: [], conflicts: [], invalidCitations: [], warnings: [],
  };
  return createCitationFromEvidenceClaim(buildEvidenceGraph([bundle]), 'c', 'citation-persisted');
}

beforeEach(() => {
  localStorage.removeItem(REPORT_STUDIO_STORAGE_KEY);
  useReportStudioStore.setState({ draft: createReportDraft('case-review', { id: 'draft-test', now: 10 }) });
});

afterEach(() => {
  localStorage.removeItem(REPORT_STUDIO_STORAGE_KEY);
  vi.restoreAllMocks();
});

describe('reportStudioStore block operations', () => {
  it('edits, inserts, reorders and deletes blocks without losing identity', () => {
    const initial = store().draft.blocks;
    const summary = initial[0];
    const facts = initial[1];
    expect(summary.kind).toBe('summary');
    expect(facts.kind).toBe('facts');
    const updated = store().updateBlock(summary.id, { title: '复核结论', text: '编辑后的摘要' });
    expect(updated).toMatchObject({ id: summary.id, kind: 'summary', title: '复核结论', text: '编辑后的摘要' });
    expect(store().moveBlock(facts.id, 0)).toBe(true);
    expect(store().draft.blocks.slice(0, 2).map((block) => block.id)).toEqual([facts.id, summary.id]);

    const diff = store().addBlock('diff', 1);
    store().updateBlock(diff.id, { before: '旧合同', after: '新合同', author: 'Tester', changedAt: '2026-10-27T00:00:00.000Z' });
    expect(store().draft.blocks[1]).toMatchObject({ id: diff.id, kind: 'diff', before: '旧合同', after: '新合同', author: 'Tester' });
    expect(store().removeBlock(facts.id)).toBe(true);
    expect(store().removeBlock(facts.id)).toBe(false);
    expect(store().draft.blocks.some((block) => block.id === facts.id)).toBe(false);
    expect(store().updateBlock('missing', { text: 'no-op' })).toBeUndefined();
  });

  it('stores one durable citation per claim on a block and can remove it', () => {
    const block = store().draft.blocks[0];
    const evidence = citation();
    expect(store().insertCitation(block.id, evidence)).toBe(true);
    expect(store().insertCitation(block.id, { ...evidence, id: 'replacement', claimText: '更新后的声明快照' })).toBe(true);
    expect(store().draft.blocks[0].citations).toHaveLength(1);
    expect(store().draft.blocks[0].citations[0]).toMatchObject({ id: 'replacement', claimText: '更新后的声明快照' });
    expect(store().draft.blocks[0].citations[0].sources[0].anchor.url).toBe('https://example.test/evidence');
    expect(store().removeCitation(block.id, 'replacement')).toBe(true);
    expect(store().draft.blocks[0].citations).toEqual([]);
  });

  it('applies template defaults and independently editable document style', () => {
    store().applyTemplate('research-evidence');
    expect(store().draft.title).toBe('研究证据报告');
    expect(store().draft.blocks.map((block) => block.kind)).toEqual(['summary', 'facts', 'table', 'appendix']);
    store().updateStyle({ bodyFont: 'Custom Body', headingFont: 'Custom Heading', header: '页眉甲', footer: '页脚乙' });
    expect(store().draft.style).toEqual({ bodyFont: 'Custom Body', headingFont: 'Custom Heading', header: '页眉甲', footer: '页脚乙' });
  });
});

describe('reportStudioStore persistence', () => {
  it('uses report-studio-storage and zustandPersistJson, persisting only the draft', () => {
    const options = useReportStudioStore.persist.getOptions();
    expect(options.name).toBe(REPORT_STUDIO_STORAGE_KEY);
    expect(options.version).toBe(REPORT_STUDIO_STORAGE_VERSION);
    expect(options.storage).toBeDefined();
    store().setTitle('持久化报告');
    const block = store().draft.blocks[0];
    store().updateBlock(block.id, { text: '重新打开后仍需保留' });
    store().insertCitation(block.id, citation());
    const partial = options.partialize!(store()) as Record<string, unknown>;
    expect(Object.keys(partial)).toEqual(['draft']);
    const saved = JSON.parse(localStorage.getItem(REPORT_STUDIO_STORAGE_KEY)!);
    expect(saved.version).toBe(REPORT_STUDIO_STORAGE_VERSION);
    expect(saved.state.draft.title).toBe('持久化报告');
    expect(saved.state.draft.blocks[0].text).toBe('重新打开后仍需保留');
    expect(saved.state.draft.blocks[0].citations[0].sources[0].anchor.excerpt).toBe('证据摘录');
    expect(saved.state.setTitle).toBeUndefined();
  });

  it('rehydrates a real persisted draft and keeps store actions available', async () => {
    const persisted = createReportDraft('contract-diff', { id: 'rehydrated', now: 20 });
    persisted.title = '已保存合同报告';
    persisted.blocks[0] = { ...persisted.blocks[0], text: '持久化摘要' } as typeof persisted.blocks[0];
    localStorage.setItem(REPORT_STUDIO_STORAGE_KEY, JSON.stringify({ state: { draft: persisted }, version: REPORT_STUDIO_STORAGE_VERSION }));
    await useReportStudioStore.persist.rehydrate();
    expect(store().draft.id).toBe('rehydrated');
    expect(store().draft.title).toBe('已保存合同报告');
    expect(store().draft.blocks[0]).toMatchObject({ kind: 'summary', text: '持久化摘要' });
    expect(typeof store().addBlock).toBe('function');
  });

  it('merge normalizes malformed persisted fields instead of discarding the whole draft', () => {
    const options = useReportStudioStore.persist.getOptions();
    const merged = options.merge!({
      draft: {
        id: 'legacy', templateId: 'case-review', title: '旧版', createdAt: 1,
        blocks: [{ id: 'summary', kind: 'summary', text: '旧正文' }, { kind: 'bad' }],
      },
    }, store()) as ReturnType<typeof store>;
    expect(merged.draft.blocks).toHaveLength(1);
    expect(merged.draft.blocks[0]).toMatchObject({ id: 'summary', text: '旧正文', citations: [] });
    expect(merged.draft.style.bodyFont).toBe('SimSun');
    expect(typeof merged.updateBlock).toBe('function');
  });
});
