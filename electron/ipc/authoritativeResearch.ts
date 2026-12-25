import { ipcMain } from 'electron';

export type AuthoritativeResearchSource = 'pubmed' | 'europepmc' | 'clinicaltrials' | 'openalex' | 'crossref' | 'arxiv';

export interface AuthoritativeResearchRequest {
  source: AuthoritativeResearchSource;
  query: string;
  limit?: number;
}

export interface AuthoritativeResearchItem {
  id: string;
  source: AuthoritativeResearchSource;
  title: string;
  authors?: string[];
  year?: string;
  venue?: string;
  url: string;
  abstractOrSummary: string;
}

export interface AuthoritativeResearchResponse {
  ok: true;
  source: AuthoritativeResearchSource;
  query: string;
  fetchedAt: string;
  untrustedData: true;
  items: AuthoritativeResearchItem[];
}

export interface AuthoritativeResearchError {
  ok: false;
  error: string;
}

export const ALLOWED_RESEARCH_HOSTS = new Set([
  'eutils.ncbi.nlm.nih.gov',
  'www.ebi.ac.uk',
  'clinicaltrials.gov',
  'api.openalex.org',
  'api.crossref.org',
  'export.arxiv.org',
]);

const REQUEST_TIMEOUT_MS = 10_000;
const MAX_RESPONSE_BYTES = 1_500_000;

function clampLimit(raw?: number): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 5;
  return Math.max(1, Math.min(10, Math.floor(raw)));
}

export function assertAllowedResearchUrl(rawUrl: string): URL {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:' || !ALLOWED_RESEARCH_HOSTS.has(parsed.hostname)) {
    throw new Error(`拒绝访问非白名单科研检索域名：${parsed.hostname}`);
  }
  return parsed;
}

export function reconstructOpenAlexAbstract(index: Record<string, number[]> | null | undefined): string {
  if (!index || typeof index !== 'object') return '';
  const pairs: Array<[number, string]> = [];
  for (const [word, positions] of Object.entries(index)) {
    if (!Array.isArray(positions)) continue;
    for (const pos of positions) {
      if (typeof pos === 'number' && pos >= 0 && pos < 10_000) pairs.push([pos, word]);
    }
  }
  pairs.sort((a, b) => a[0] - b[0]);
  return pairs.map((p) => p[1]).join(' ').slice(0, 1800);
}

async function fetchTextSafe(urlStr: string, accept = 'application/json'): Promise<string> {
  const url = assertAllowedResearchUrl(urlStr);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(url.toString(), {
      method: 'GET',
      signal: controller.signal,
      headers: { Accept: accept, 'User-Agent': 'MyAgent/1.5.0 (authoritative-research)' },
    });
    if (!res.ok) throw new Error(`上游科研接口返回 HTTP ${res.status}`);
    const text = await res.text();
    if (text.length > MAX_RESPONSE_BYTES) throw new Error('上游科研响应体积超过安全上限');
    return text;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchJsonSafe(urlStr: string): Promise<unknown> {
  return JSON.parse(await fetchTextSafe(urlStr, 'application/json'));
}

export function normalizeCrossref(data: unknown): AuthoritativeResearchItem[] {
  const items = (data as { message?: { items?: Array<Record<string, any>> } })?.message?.items ?? [];
  return items.map((w) => {
    const doi = typeof w.DOI === 'string' ? w.DOI : '';
    const title = Array.isArray(w.title) ? String(w.title[0] ?? '').trim() : String(w.title ?? '').trim();
    const authors = Array.isArray(w.author)
      ? w.author.map((a: any) => [a?.given, a?.family].filter(Boolean).join(' ').trim()).filter(Boolean).slice(0, 6)
      : undefined;
    const yearParts = w.issued?.['date-parts']?.[0] ?? w.created?.['date-parts']?.[0];
    const year = Array.isArray(yearParts) && yearParts[0] ? String(yearParts[0]) : undefined;
    const venue = Array.isArray(w['container-title']) ? String(w['container-title'][0] ?? '') : undefined;
    const abs = typeof w.abstract === 'string' ? w.abstract.replace(/<[^>]+>/g, '').trim() : '';
    return {
      id: doi ? `DOI:${doi}` : 'crossref-unknown',
      source: 'crossref' as const,
      title,
      authors,
      year,
      venue: venue || undefined,
      url: doi ? `https://doi.org/${doi}` : 'https://www.crossref.org/',
      abstractOrSummary: abs.slice(0, 1800) || (venue ? `发表于 ${venue}` : title),
    };
  }).filter((i) => i.title);
}

export function normalizeArxivAtom(xml: string): AuthoritativeResearchItem[] {
  const entries = String(xml ?? '').match(/<entry>[\s\S]*?<\/entry>/gi) ?? [];
  const pick = (block: string, tag: string) => {
    const m = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
    return m ? m[1].replace(/\s+/g, ' ').replace(/<[^>]+>/g, '').trim() : '';
  };
  return entries.map((entry) => {
    const rawId = pick(entry, 'id');
    const arxivId = rawId.replace(/^https?:\/\/arxiv\.org\/abs\//i, '').trim();
    const authorMatches = entry.match(/<name>([\s\S]*?)<\/name>/gi) ?? [];
    const authors = authorMatches.map((m) => m.replace(/<[^>]+>/g, '').trim()).filter(Boolean).slice(0, 6);
    const published = pick(entry, 'published');
    return {
      id: arxivId ? `arXiv:${arxivId}` : rawId || 'arxiv-unknown',
      source: 'arxiv' as const,
      title: pick(entry, 'title'),
      authors: authors.length ? authors : undefined,
      year: published ? published.slice(0, 4) : undefined,
      venue: 'arXiv Preprint',
      url: rawId || 'https://arxiv.org/',
      abstractOrSummary: pick(entry, 'summary').slice(0, 1800),
    };
  }).filter((i) => i.title);
}

export function normalizeEuropePmc(data: unknown): AuthoritativeResearchItem[] {
  const list = (data as { resultList?: { result?: Array<Record<string, unknown>> } })?.resultList?.result ?? [];
  return list.map((r) => {
    const pmid = String(r.pmid ?? '');
    const doi = String(r.doi ?? '');
    const id = pmid ? `PMID:${pmid}` : doi ? `DOI:${doi}` : String(r.id ?? 'unknown');
    const url = pmid
      ? `https://pubmed.ncbi.nlm.nih.gov/${pmid}/`
      : doi ? `https://doi.org/${doi}` : 'https://europepmc.org/';
    return {
      id,
      source: 'europepmc' as const,
      title: String(r.title ?? '').trim(),
      authors: typeof r.authorString === 'string' ? r.authorString.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 6) : undefined,
      year: r.pubYear ? String(r.pubYear) : undefined,
      venue: r.journalTitle ? String(r.journalTitle) : undefined,
      url,
      abstractOrSummary: String(r.abstractText ?? '').replace(/<[^>]+>/g, '').slice(0, 1800),
    };
  }).filter((i) => i.title);
}

export function normalizeClinicalTrials(data: unknown): AuthoritativeResearchItem[] {
  const studies = (data as { studies?: Array<{ protocolSection?: Record<string, any> }> })?.studies ?? [];
  return studies.map((s) => {
    const proto = s.protocolSection ?? {};
    const nct = String(proto.identificationModule?.nctId ?? '');
    const title = String(proto.identificationModule?.briefTitle ?? proto.identificationModule?.officialTitle ?? '').trim();
    const status = String(proto.statusModule?.overallStatus ?? '');
    const summary = String(proto.descriptionModule?.briefSummary ?? '');
    const conditions = Array.isArray(proto.conditionsModule?.conditions) ? proto.conditionsModule.conditions.join(', ') : '';
    return {
      id: nct || 'NCT-unknown',
      source: 'clinicaltrials' as const,
      title,
      year: String(proto.statusModule?.startDateStruct?.date ?? '').slice(0, 4) || undefined,
      venue: status ? `ClinicalTrials.gov (${status})` : 'ClinicalTrials.gov',
      url: nct ? `https://clinicaltrials.gov/study/${nct}` : 'https://clinicaltrials.gov/',
      abstractOrSummary: `${conditions ? `适应症：${conditions}。` : ''}${summary}`.slice(0, 1800),
    };
  }).filter((i) => i.title);
}

export function normalizeOpenAlex(data: unknown): AuthoritativeResearchItem[] {
  const works = (data as { results?: Array<Record<string, any>> })?.results ?? [];
  return works.map((w) => {
    const doi = typeof w.doi === 'string' ? w.doi : '';
    const id = doi || String(w.id ?? 'openalex-unknown');
    return {
      id,
      source: 'openalex' as const,
      title: String(w.display_name ?? w.title ?? '').trim(),
      authors: Array.isArray(w.authorships)
        ? w.authorships.map((a: any) => String(a?.author?.display_name ?? '')).filter(Boolean).slice(0, 6)
        : undefined,
      year: w.publication_year ? String(w.publication_year) : undefined,
      venue: w.primary_location?.source?.display_name ? String(w.primary_location.source.display_name) : undefined,
      url: doi || String(w.id ?? 'https://openalex.org/'),
      abstractOrSummary: reconstructOpenAlexAbstract(w.abstract_inverted_index),
    };
  }).filter((i) => i.title);
}

export async function runAuthoritativeResearch(
  request: AuthoritativeResearchRequest,
  fetcher: (url: string) => Promise<unknown> = fetchJsonSafe,
): Promise<AuthoritativeResearchResponse | AuthoritativeResearchError> {
  const query = String(request?.query ?? '').trim();
  if (!query || query.length > 400) return { ok: false, error: '检索关键词不能为空且不得超过 400 字符' };
  const limit = clampLimit(request?.limit);
  const source = request?.source;
  if (!['pubmed', 'europepmc', 'clinicaltrials', 'openalex', 'crossref', 'arxiv'].includes(source)) {
    return { ok: false, error: `不支持的权威检索来源：${String(source)}` };
  }
  try {
    let items: AuthoritativeResearchItem[] = [];
    if (source === 'europepmc') {
      const url = `https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(query)}&format=json&resultType=core&pageSize=${limit}`;
      items = normalizeEuropePmc(await fetcher(url));
    } else if (source === 'clinicaltrials') {
      const url = `https://clinicaltrials.gov/api/v2/studies?query.term=${encodeURIComponent(query)}&pageSize=${limit}`;
      items = normalizeClinicalTrials(await fetcher(url));
    } else if (source === 'openalex') {
      const url = `https://api.openalex.org/works?search=${encodeURIComponent(query)}&per-page=${limit}&sort=relevance_score:desc`;
      items = normalizeOpenAlex(await fetcher(url));
    } else if (source === 'crossref') {
      const url = `https://api.crossref.org/works?query=${encodeURIComponent(query)}&rows=${limit}`;
      items = normalizeCrossref(await fetcher(url));
    } else if (source === 'arxiv') {
      const url = `https://export.arxiv.org/api/query?search_query=all:${encodeURIComponent(query)}&start=0&max_results=${limit}`;
      const xml = fetcher === fetchJsonSafe ? await fetchTextSafe(url, 'application/atom+xml') : String(await fetcher(url));
      items = normalizeArxivAtom(xml);
    } else {
      const searchUrl = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&retmode=json&retmax=${limit}&term=${encodeURIComponent(query)}`;
      const searchData = await fetcher(searchUrl) as { esearchresult?: { idlist?: string[] } };
      const ids = (searchData?.esearchresult?.idlist ?? []).filter((id) => /^\d+$/.test(id)).slice(0, limit);
      if (ids.length) {
        const sumUrl = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&retmode=json&id=${ids.join(',')}`;
        const sumData = await fetcher(sumUrl) as { result?: Record<string, Record<string, any>> };
        const result = sumData?.result ?? {};
        items = ids.map((id) => {
          const rec = result[id] ?? {};
          return {
            id: `PMID:${id}`,
            source: 'pubmed' as const,
            title: String(rec.title ?? '').trim(),
            authors: Array.isArray(rec.authors) ? rec.authors.map((a: any) => String(a?.name ?? '')).filter(Boolean).slice(0, 6) : undefined,
            year: typeof rec.pubdate === 'string' ? rec.pubdate.slice(0, 4) : undefined,
            venue: rec.fulljournalname ? String(rec.fulljournalname) : rec.source ? String(rec.source) : undefined,
            url: `https://pubmed.ncbi.nlm.nih.gov/${id}/`,
            abstractOrSummary: String(rec.sorttitle ?? rec.title ?? '').trim(),
          };
        }).filter((i) => i.title);
      }
    }
    return {
      ok: true,
      source,
      query,
      fetchedAt: new Date().toISOString(),
      untrustedData: true,
      items,
    };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

export function registerAuthoritativeResearchIpc(): void {
  ipcMain.handle('authoritative-research-search', async (_event, payload: AuthoritativeResearchRequest) => {
    return runAuthoritativeResearch(payload);
  });
}
