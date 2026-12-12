import type { ResearchCandidate, WebResearchRequest, WebResearchSource, WebResearchStep } from './types';
import { buildResearchQueries, normalizeResearchUrl } from './report';

export interface ResearchTaskCheckpoint {
  version: 1;
  request: WebResearchRequest;
  queries: string[];
  searched: boolean;
  queue: ResearchCandidate[];
  seenUrls: string[];
  cursor: number;
  sources: WebResearchSource[];
  steps: WebResearchStep[];
  warnings: string[];
}

export function createResearchCheckpoint(request: WebResearchRequest): ResearchTaskCheckpoint {
  const queue: ResearchCandidate[] = [];
  const seenUrls: string[] = [];
  for (const raw of request.seedUrls.slice(0, 6)) {
    const url = normalizeResearchUrl(String(raw));
    if (seenUrls.includes(url)) continue;
    seenUrls.push(url);
    queue.push({ url, title: url, snippet: '', depth: 0, origin: 'seed' });
  }
  return {
    version: 1,
    request: { ...request, seedUrls: seenUrls },
    queries: buildResearchQueries(request.goal),
    searched: false,
    queue,
    seenUrls,
    cursor: 0,
    sources: [],
    steps: [],
    warnings: [],
  };
}
