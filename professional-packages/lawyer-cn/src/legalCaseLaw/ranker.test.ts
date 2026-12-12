import { describe, expect, it } from 'vitest';
import { legalIntakeDemoDocuments } from '../legalIntake/fixtures';
import { synthesizeMatter } from '../legalIntake/matterSynthesis';
import { buildCaseResearchProfile } from './caseProfile';
import { searchCaseLaw, scoreCaseLaw } from './ranker';
import { CASE_RANKING_FIXTURES } from './testFixtures';

describe('case law profile and explainable ranking', () => {
  it('retrieves the relevant guiding case and rejects transaction conflicts', () => {
    const profile = buildCaseResearchProfile(synthesizeMatter(legalIntakeDemoDocuments()));
    const result = searchCaseLaw(profile, CASE_RANKING_FIXTURES, 'test-v1', 1);
    expect(result.guidingCases.map((match) => match.case.id)).toEqual(['equipment-quality']);
    expect(result.guidingCases[0].score.total).toBeGreaterThanOrEqual(55);
    expect(result.guidingCases[0].excerpts[0].text).toContain('维修');
    expect(result.excluded.find((item) => item.case.id === 'real-estate')?.reason).toContain('交易结构不同');
    expect(result.extendedCases.every((match) => match.case.kind !== 'guiding')).toBe(true);
  });

  it('does not turn unverified or low relevance cases into recommendations', () => {
    const profile = buildCaseResearchProfile(synthesizeMatter(legalIntakeDemoDocuments()));
    const result = searchCaseLaw(profile, [
      { ...CASE_RANKING_FIXTURES[0], sourceVerified: false },
      { ...CASE_RANKING_FIXTURES[1] },
    ], 'test-v1', 1);
    expect(result.guidingCases).toHaveLength(0);
    expect(result.warnings.join('\n')).toContain('未完成官方正文核验');
    expect(result.warnings.join('\n')).toContain('未找到达到阈值');
  });

  it('exposes score components and unknown facts instead of pretending certainty', () => {
    const profile = buildCaseResearchProfile(synthesizeMatter(legalIntakeDemoDocuments()));
    const match = scoreCaseLaw(profile, CASE_RANKING_FIXTURES[0], CASE_RANKING_FIXTURES);
    expect(match.score).toMatchObject({ cause: 20, transaction: 10, penalty: 0 });
    expect(match.ruleCandidates.length).toBeGreaterThan(0);
    expect(match.cautions.join('\n')).toContain('不等于当前案件必然');
    expect(match.unknownFacts.every((fact) => fact.includes('未显示'))).toBe(true);
  });
});
