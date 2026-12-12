// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { loadCaseLawIndex, parseCaseTextSections, saveCaseLawIndex, validateCaseDocument } from './indexStore';
import { CASE_RANKING_FIXTURES } from './testFixtures';

let fixture = '';
beforeEach(async () => { fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-case-law-')); });
afterEach(async () => { await fs.rm(fixture, { recursive: true, force: true }); });

describe('case law index integrity', () => {
  it('parses guiding-case sections without mixing reasoning into facts', () => {
    const sections = parseCaseTextSections('裁判要点：质量异议须及时提出。\n基本案情：买方采购设备。\n裁判结果：支持部分请求。\n裁判理由：结合验收和维修记录。');
    expect(sections.headnotes[0]).toContain('质量异议');
    expect(sections.facts[0]).toContain('采购设备');
    expect(sections.reasoning[0]).toContain('验收');
    expect(sections.facts.join('\n')).not.toContain('裁判理由');
  });

  it('persists a valid index atomically and falls back only to a valid seed', async () => {
    const file = path.join(fixture, 'index.json');
    const seed = path.join(fixture, 'seed.json');
    const index = { schemaVersion: 1 as const, libraryVersion: 'v1', updatedAt: 1, sources: [], cases: CASE_RANKING_FIXTURES };
    await saveCaseLawIndex(seed, index);
    await saveCaseLawIndex(file, index);
    expect((await loadCaseLawIndex(file)).index.cases).toHaveLength(3);
    await fs.writeFile(file, '{broken');
    const recovered = await loadCaseLawIndex(file, seed);
    expect(recovered.index.cases).toHaveLength(3);
    expect(recovered.warnings[0]).toContain('内置只读种子库');
  });

  it('rejects unverified metadata presented as a guiding case', () => {
    const invalid = { ...CASE_RANKING_FIXTURES[0], sections: { ...CASE_RANKING_FIXTURES[0].sections, headnotes: [] } };
    expect(validateCaseDocument(invalid).join('\n')).toContain('裁判要点');
    expect(validateCaseDocument({ ...CASE_RANKING_FIXTURES[0], officialUrl: 'https://example.com/case' }).join('\n')).toContain('官方');
  });
});
