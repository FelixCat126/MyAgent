import { describe, expect, it } from 'vitest';
import { legalIntakeDemoDocuments } from '../legalIntake/fixtures';
import { synthesizeMatter } from '../legalIntake/matterSynthesis';
import { buildCaseResearchProfile } from './caseProfile';
import { buildArgumentMatrix, argumentMatrixMarkdown } from './argumentMatrix';
import { scoreCaseLaw } from './ranker';
import { CASE_RANKING_FIXTURES } from './testFixtures';

describe('case law argument matrix', () => {
  it('maps elements to supporting and distinguishable authorities without declaring victory', () => {
    const matter = synthesizeMatter(legalIntakeDemoDocuments());
    const profile = buildCaseResearchProfile(matter);
    const matches = CASE_RANKING_FIXTURES.map((item) => scoreCaseLaw(profile, item, CASE_RANKING_FIXTURES));
    const matrix = buildArgumentMatrix(matter, matches);
    expect(matrix.length).toBeGreaterThan(0);
    expect(matrix.some((entry) => entry.status === 'distinguishable')).toBe(true);
    expect(matrix.flatMap((entry) => entry.supportingCaseIds)).toContain('equipment-quality');
    expect(matrix.flatMap((entry) => entry.unresolvedFacts).join('\n')).toContain('尚未完成人工复核');
    expect(argumentMatrixMarkdown(matrix).join('\n')).toContain('不自动认定要件成立或裁判结果');
  });
});
