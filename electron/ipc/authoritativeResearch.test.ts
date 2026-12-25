// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  assertAllowedResearchUrl,
  normalizeArxivAtom,
  normalizeClinicalTrials,
  normalizeCrossref,
  normalizeEuropePmc,
  normalizeOpenAlex,
  reconstructOpenAlexAbstract,
  runAuthoritativeResearch,
} from './authoritativeResearch';

describe('authoritativeResearch IPC connector', () => {
  it('enforces strict HTTPS domain allowlist and blocks SSRF targets', () => {
    expect(assertAllowedResearchUrl('https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi').hostname).toBe('eutils.ncbi.nlm.nih.gov');
    expect(() => assertAllowedResearchUrl('http://eutils.ncbi.nlm.nih.gov/')).toThrow('拒绝访问非白名单');
    expect(() => assertAllowedResearchUrl('https://127.0.0.1:8080/internal')).toThrow('拒绝访问非白名单');
    expect(() => assertAllowedResearchUrl('https://example.com/data')).toThrow('拒绝访问非白名单');
  });

  it('reconstructs OpenAlex inverted-index abstracts deterministically', () => {
    expect(reconstructOpenAlexAbstract({ Liquid: [0], cooling: [1], plate: [2], reduces: [3], thermal: [4], resistance: [5] }))
      .toBe('Liquid cooling plate reduces thermal resistance');
  });

  it('normalizes Europe PMC, ClinicalTrials.gov, and OpenAlex payloads', () => {
    const ep = normalizeEuropePmc({ resultList: { result: [{ pmid: '12345678', title: 'RCT Study', authorString: 'A Zhang, B Li', pubYear: '2025', journalTitle: 'Lancet', abstractText: '<p>HR 0.72</p>' }] } });
    expect(ep[0]).toMatchObject({ id: 'PMID:12345678', source: 'europepmc', year: '2025', abstractOrSummary: 'HR 0.72' });

    const ct = normalizeClinicalTrials({ studies: [{ protocolSection: { identificationModule: { nctId: 'NCT00001234', briefTitle: 'Trial X' }, statusModule: { overallStatus: 'RECRUITING', startDateStruct: { date: '2025-02-01' } }, conditionsModule: { conditions: ['Sepsis'] }, descriptionModule: { briefSummary: 'Phase 3 trial' } } }] });
    expect(ct[0]).toMatchObject({ id: 'NCT00001234', source: 'clinicaltrials', year: '2025' });

    const oa = normalizeOpenAlex({ results: [{ doi: 'https://doi.org/10.1000/xyz', display_name: 'Cold Plate', publication_year: 2024, abstract_inverted_index: { Novel: [0], fin: [1] } }] });
    expect(oa[0]).toMatchObject({ id: 'https://doi.org/10.1000/xyz', source: 'openalex', abstractOrSummary: 'Novel fin' });

    const cr = normalizeCrossref({ message: { items: [{ DOI: '10.1000/abc', title: ['Thermal Study'], author: [{ given: 'Ada', family: 'Lovelace' }], issued: { 'date-parts': [[2025]] }, 'container-title': ['Nature'] }] } });
    expect(cr[0]).toMatchObject({ id: 'DOI:10.1000/abc', source: 'crossref', year: '2025', venue: 'Nature' });

    const ax = normalizeArxivAtom('<feed><entry><id>http://arxiv.org/abs/2501.00001v1</id><title>Cool Fin</title><summary>High flux.</summary><published>2025-01-01T00:00:00Z</published><author><name>Bob</name></author></entry></feed>');
    expect(ax[0]).toMatchObject({ id: 'arXiv:2501.00001v1', source: 'arxiv', year: '2025', abstractOrSummary: 'High flux.' });
  });

  it('rejects unsupported sources and empty queries cleanly', async () => {
    const badSource = await runAuthoritativeResearch({ source: 'evil' as 'pubmed', query: 'cancer' });
    expect(badSource.ok).toBe(false);
    const badQuery = await runAuthoritativeResearch({ source: 'pubmed', query: '   ' });
    expect(badQuery.ok).toBe(false);
  });

  it('tags upstream results as untrustedData=true via injectable fetcher', async () => {
    const res = await runAuthoritativeResearch(
      { source: 'europepmc', query: 'sepsis', limit: 2 },
      async (url) => {
        expect(url).toContain('www.ebi.ac.uk/europepmc');
        return { resultList: { result: [{ pmid: '999', title: 'Sepsis Cohort', pubYear: '2026' }] } };
      },
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.untrustedData).toBe(true);
      expect(res.items[0].id).toBe('PMID:999');
    }
  });
});
