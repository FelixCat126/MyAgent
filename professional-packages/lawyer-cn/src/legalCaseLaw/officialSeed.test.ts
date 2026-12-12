// @vitest-environment node
import { describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { CaseLawIndex } from './types';
import { validateCaseLawIndex } from './indexStore';
import { buildCaseResearchProfile } from './caseProfile';
import { searchCaseLaw } from './ranker';
import { legalIntakeDemoDocuments } from '../legalIntake/fixtures';
import { synthesizeMatter } from '../legalIntake/matterSynthesis';

async function seed(): Promise<CaseLawIndex> {
  return JSON.parse(await fs.readFile(fileURLToPath(new URL('../../resources/legal-case-law/seed-v1.json', import.meta.url)), 'utf8')) as CaseLawIndex;
}

describe('verified official case seed', () => {
  it('keeps official metadata and distinct case types intact', async () => {
    const index = await seed();
    expect(validateCaseLawIndex(index)).toEqual([]);
    expect(index.cases).toHaveLength(5);
    expect(index.cases.filter((item) => item.kind === 'guiding').map((item) => item.caseNumber)).toEqual(['指导案例107号', '指导案例17号', '指导案例166号']);
    expect(index.cases.find((item) => item.id === 'guiding-107')?.fullText).toContain('HGI指数');
    expect(index.cases.find((item) => item.id === 'typical-sale-equipment')?.caseNumber).toBeUndefined();
  });

  it('retrieves real quality-related cases with explicit CISG, consumer and historical-law boundaries', async () => {
    const index = await seed();
    const result = searchCaseLaw(buildCaseResearchProfile(synthesizeMatter(legalIntakeDemoDocuments())), index.cases, index.libraryVersion, 1);
    const ids = result.guidingCases.map((match) => match.case.id);
    expect(ids).toContain('guiding-107');
    expect(ids).toContain('guiding-17');
    expect(ids).not.toContain('guiding-166');
    expect(result.extendedCases.map((match) => match.case.id)).toContain('typical-sale-equipment');
    expect(result.guidingCases.find((match) => match.case.id === 'guiding-107')?.cautions.join('\n')).toContain('CISG');
    expect(result.guidingCases.find((match) => match.case.id === 'guiding-17')?.cautions.join('\n')).toContain('生活消费购车');
    expect(result.guidingCases.every((match) => match.case.sourceVerified && match.excerpts.length > 0)).toBe(true);
  });
});
