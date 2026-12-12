import { describe, expect, it } from 'vitest';
import { parseCaseTextSections, validateCaseDocument, validateCaseLawIndex } from './indexStore';
import { CASE_RANKING_FIXTURES } from './testFixtures';

describe('portable case law index integrity', () => {
  it('parses guiding-case sections without mixing reasoning into facts', () => {
    const sections = parseCaseTextSections('裁判要点：质量异议须及时提出。\n基本案情：买方采购设备。\n裁判结果：支持部分请求。\n裁判理由：结合验收和维修记录。');
    expect(sections.headnotes[0]).toContain('质量异议');
    expect(sections.facts[0]).toContain('采购设备');
    expect(sections.reasoning[0]).toContain('验收');
    expect(sections.facts.join('\n')).not.toContain('裁判理由');
  });

  it('validates a complete index and rejects unverified guiding metadata', () => {
    const index = { schemaVersion: 1 as const, libraryVersion: 'v1', updatedAt: 1, sources: [], cases: CASE_RANKING_FIXTURES };
    expect(validateCaseLawIndex(index)).toEqual([]);
    const invalid = { ...CASE_RANKING_FIXTURES[0], sections: { ...CASE_RANKING_FIXTURES[0].sections, headnotes: [] } };
    expect(validateCaseDocument(invalid).join('\n')).toContain('裁判要点');
    expect(validateCaseDocument({ ...CASE_RANKING_FIXTURES[0], officialUrl: 'https://example.com/case' }).join('\n')).toContain('官方');
  });
});
