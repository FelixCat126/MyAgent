import { describe, expect, it, vi } from 'vitest';
import { captureOfficialCase, mergeRefreshedCases } from './officialSources';
import { caseContentHash } from './indexStore';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { CaseLawIndex } from './types';
import { CASE_RANKING_FIXTURES } from './testFixtures';
import type { ResearchBrowserSession } from '../../../electron/ipc/researchBrowser';

describe('official case capture and refresh preservation', () => {
  it('verifies text, hash and snapshots before accepting a case', async () => {
    const seed = CASE_RANKING_FIXTURES[0];
    const session = {
      capture: vi.fn(async () => ({ url: seed.officialUrl, requestedUrl: seed.officialUrl, title: seed.title, text: seed.fullText, excerpt: seed.fullText.slice(0, 100), contentHash: seed.contentHash, capturedAt: 2, screenshotPath: '/tmp/case.png', domPath: '/tmp/case.html', textPath: '/tmp/case.txt', links: [], depth: 0, origin: 'seed', ref: 'case', warnings: [] })),
    };
    const result = await captureOfficialCase(session as unknown as ResearchBrowserSession, seed, new AbortController().signal);
    expect(result.sourceVerified).toBe(true);
    expect(result.snapshotPaths).toEqual({ text: '/tmp/case.txt', dom: '/tmp/case.html', screenshot: '/tmp/case.png' });
  });

  it('rejects redirected or malformed pages and preserves the previous valid version', async () => {
    const previous = CASE_RANKING_FIXTURES[0];
    const failed = { ...previous, sourceVerified: false, verificationError: '重定向到非官方地址' };
    const merged = mergeRefreshedCases([previous], [failed]);
    expect(merged.cases[0]).toMatchObject({ sourceVerified: true, fullText: previous.fullText });
    expect(merged.warnings[0]).toContain('保留上一有效版本');
    const session = { capture: vi.fn(async () => { throw new Error('重定向到非官方地址'); }) };
    const rejected = await captureOfficialCase(session as unknown as ResearchBrowserSession, previous, new AbortController().signal);
    expect(rejected.sourceVerified).toBe(false);
  });

  it('splits each typical case from a batch page before hashing and verification', async () => {
    const index = JSON.parse(await fs.readFile(path.join(process.cwd(), 'resources', 'legal-case-law', 'seed-v1.json'), 'utf8')) as CaseLawIndex;
    const seed = index.cases.find((item) => item.id === 'typical-sale-equipment')!;
    const batch = `其他案件内容\n${seed.fullText}\n十八、黄某楼诉李某民间借贷纠纷案\n其他后续案件`;
    const session = { capture: vi.fn(async () => ({ url: seed.officialUrl, requestedUrl: seed.officialUrl, title: seed.title, text: batch, excerpt: '', contentHash: caseContentHash(batch), capturedAt: 2, screenshotPath: '/tmp/batch.png', domPath: '/tmp/batch.html', textPath: '/tmp/batch.txt', links: [], depth: 0, origin: 'seed', ref: 'batch', warnings: [] })) };
    const result = await captureOfficialCase(session as unknown as ResearchBrowserSession, seed, new AbortController().signal);
    expect(result.sourceVerified).toBe(true);
    expect(result.fullText).toBe(seed.fullText);
    expect(result.fullText).not.toContain('其他案件内容');
    expect(result.contentHash).toBe(seed.contentHash);
    expect(result.sections.facts[0]).toContain('游某');
    expect(result.sections.reasoning[0]).toContain('合同当事人');
  });
});
