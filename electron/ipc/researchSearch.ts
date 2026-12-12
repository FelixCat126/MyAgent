import axios from 'axios';
import { normalizeResearchUrl } from '../../src/features/research/report';
import type { ResearchCandidate, ResearchSearchConfig } from '../../src/features/research/types';

const USER_AGENT = 'MyAgent/1.4 (Electron; web research)';

function decodeHtml(value: string): string {
  const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'" };
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity: string) => {
    if (entity.startsWith('#x')) return String.fromCodePoint(Number.parseInt(entity.slice(2), 16));
    if (entity.startsWith('#')) return String.fromCodePoint(Number.parseInt(entity.slice(1), 10));
    return entities[entity.toLowerCase()] ?? match;
  });
}

function textOfHtml(value: string): string {
  return decodeHtml(value.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function resultUrl(raw: string): string | null {
  try {
    const decoded = decodeHtml(raw);
    const redirect = new URL(decoded, 'https://duckduckgo.com/');
    const target = redirect.searchParams.get('uddg');
    return normalizeResearchUrl(target || decoded);
  } catch { return null; }
}

export function parseDuckDuckGoResults(html: string): ResearchCandidate[] {
  const results: ResearchCandidate[] = [];
  const seen = new Set<string>();
  const anchor = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;
  while ((match = anchor.exec(html)) && results.length < 12) {
    const href = /\bhref\s*=\s*["']([^"']+)["']/i.exec(match[1])?.[1];
    if (!href) continue;
    const url = resultUrl(href);
    if (!url || seen.has(url) || /(^|\.)duckduckgo\.com$/i.test(new URL(url).hostname)) continue;
    const title = textOfHtml(match[2]);
    if (!title || /^(next|下一页|feedback|images|videos|news)/i.test(title)) continue;
    seen.add(url);
    const tail = html.slice(match.index + match[0].length, match.index + match[0].length + 1800);
    const snippet = textOfHtml(/<(?:td|div)[^>]*(?:result-snippet|result__snippet)[^>]*>([\s\S]*?)<\/(?:td|div)>/i.exec(tail)?.[1] ?? '');
    results.push({ url, title: title.slice(0, 300), snippet: snippet.slice(0, 1000), depth: 0, origin: 'search' });
  }
  return results;
}

async function duckDuckGo(query: string): Promise<ResearchCandidate[]> {
  const { data: html } = await axios.get<string>('https://lite.duckduckgo.com/lite/', {
    params: { q: query.slice(0, 500) }, timeout: 22_000, responseType: 'text', maxRedirects: 5,
    headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,application/xhtml+xml' },
  });
  const parsed = parseDuckDuckGoResults(html);
  if (parsed.length) return parsed;
  const { data } = await axios.get<unknown>('https://api.duckduckgo.com/', {
    params: { q: query.slice(0, 500), format: 'json', no_html: 1, skip_disambig: 1, no_redirect: 1 },
    timeout: 20_000, headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
  });
  const value = data as { AbstractText?: unknown; AbstractURL?: unknown; RelatedTopics?: unknown; Results?: unknown };
  const candidates: ResearchCandidate[] = [];
  const append = (title: unknown, url: unknown, snippet: unknown) => {
    if (typeof url !== 'string' || typeof title !== 'string') return;
    try {
      const normalized = normalizeResearchUrl(url);
      if (candidates.some((item) => item.url === normalized)) return;
      candidates.push({ url: normalized, title, snippet: typeof snippet === 'string' ? snippet : '', depth: 0, origin: 'search' });
    } catch { /* Ignore malformed search results. */ }
  };
  append(value.AbstractURL ? 'DuckDuckGo abstract' : '', value.AbstractURL, value.AbstractText);
  const rows = [...(Array.isArray(value.Results) ? value.Results : []), ...(Array.isArray(value.RelatedTopics) ? value.RelatedTopics : [])];
  for (const row of rows.slice(0, 12)) {
    if (!row || typeof row !== 'object') continue;
    const item = row as Record<string, unknown>;
    if (Array.isArray(item.Topics)) {
      for (const nested of item.Topics.slice(0, 6)) {
        if (nested && typeof nested === 'object') {
          const topic = nested as Record<string, unknown>;
          append(topic.Text, topic.FirstURL, topic.Text);
        }
      }
    } else append(item.Text, item.FirstURL, item.Text);
  }
  return candidates;
}

async function tavily(query: string, apiKey: string): Promise<ResearchCandidate[]> {
  if (!apiKey) throw new Error('Tavily 研究检索需要 API Key');
  const { data } = await axios.post<{ results?: Array<{ title?: string; url?: string; content?: string }> }>('https://api.tavily.com/search', {
    api_key: apiKey, query, search_depth: 'advanced', max_results: 10, include_answer: false,
  }, { timeout: 30_000, headers: { 'User-Agent': USER_AGENT } });
  return (data.results ?? []).flatMap((item) => {
    try { return [{ url: normalizeResearchUrl(String(item.url)), title: String(item.title || item.url), snippet: String(item.content || ''), depth: 0, origin: 'search' as const }]; }
    catch { return []; }
  });
}

async function brave(query: string, apiKey: string): Promise<ResearchCandidate[]> {
  if (!apiKey) throw new Error('Brave 研究检索需要 API Key');
  const { data } = await axios.get<{ web?: { results?: Array<{ title?: string; url?: string; description?: string }> } }>('https://api.search.brave.com/res/v1/web/search', {
    params: { q: query, count: 10, text_decorations: 0, extra_snippets: 1 }, timeout: 25_000,
    headers: { 'X-Subscription-Token': apiKey, 'User-Agent': USER_AGENT, Accept: 'application/json' },
  });
  return (data.web?.results ?? []).flatMap((item) => {
    try { return [{ url: normalizeResearchUrl(String(item.url)), title: String(item.title || item.url), snippet: String(item.description || ''), depth: 0, origin: 'search' as const }]; }
    catch { return []; }
  });
}

export async function searchResearchWeb(query: string, config: ResearchSearchConfig): Promise<ResearchCandidate[]> {
  if (config.provider === 'tavily') return tavily(query, config.apiKey?.trim() || '');
  if (config.provider === 'brave') return brave(query, config.apiKey?.trim() || '');
  return duckDuckGo(query);
}
