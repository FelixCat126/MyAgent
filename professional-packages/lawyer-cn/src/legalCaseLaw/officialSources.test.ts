import { describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { CaseLawIndex } from './types';
import { buildOfficialCaseRefresh, mergeRefreshedCases } from './officialSources';
import { CASE_RANKING_FIXTURES } from './testFixtures';

describe('official case capture normalization and refresh preservation', () => {
  it('validates host-captured text, hash and snapshots before accepting a case', () => {
    const seed = CASE_RANKING_FIXTURES[0];
    const result = buildOfficialCaseRefresh(seed, { url: seed.officialUrl, text: seed.fullText, capturedAt: 2, snapshotPaths: { text: '/tmp/case.txt', dom: '/tmp/case.html', screenshot: '/tmp/case.png' } });
    expect(result.sourceVerified).toBe(true);
    expect(result.contentHash).toBe(seed.contentHash);
    expect(result.snapshotPaths).toEqual({ text: '/tmp/case.txt', dom: '/tmp/case.html', screenshot: '/tmp/case.png' });
  });

  it('rejects redirects and preserves the previous valid version on refresh failure', () => {
    const previous = CASE_RANKING_FIXTURES[0];
    const rejected = buildOfficialCaseRefresh(previous, { url: 'https://example.com/copied', text: previous.fullText, capturedAt: 2 });
    expect(rejected.sourceVerified).toBe(false);
    const merged = mergeRefreshedCases([previous], [rejected]);
    expect(merged.cases[0]).toMatchObject({ sourceVerified: true, fullText: previous.fullText });
    expect(merged.warnings[0]).toContain('保留上一有效版本');
  });

  it('splits a typical case from a host-captured batch page before hashing', async () => {
    const seedPath = fileURLToPath(new URL('../../resources/legal-case-law/seed-v1.json', import.meta.url));
    const index = JSON.parse(await fs.readFile(seedPath, 'utf8')) as CaseLawIndex;
    const seed = index.cases.find((item) => item.id === 'typical-sale-equipment')!;
    const batch = `其他案件内容\n${seed.fullText}\n十八、黄某楼诉李某民间借贷纠纷案\n其他后续案件`;
    const result = buildOfficialCaseRefresh(seed, { url: seed.officialUrl, text: batch, capturedAt: 2 });
    expect(result.sourceVerified).toBe(true);
    expect(result.fullText).toBe(seed.fullText);
    expect(result.fullText).not.toContain('其他案件内容');
    expect(result.contentHash).toBe(seed.contentHash);
    expect(result.sections.facts[0]).toContain('游某');
    expect(result.sections.reasoning[0]).toContain('合同当事人');
  });
});
