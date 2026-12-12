import type { ModelConfig } from '../../types/model';
import type { WebSearchProvider } from '../../types/web-search';

export interface ResearchSearchConfig {
  provider: WebSearchProvider;
  apiKey?: string;
}

export interface WebResearchRequest {
  goal: string;
  seedUrls: string[];
  maxPages: number;
  search: ResearchSearchConfig;
  workspaceId?: string;
  model?: ModelConfig;
}

export interface ResearchCandidate {
  url: string;
  title: string;
  snippet: string;
  query?: string;
  depth: number;
  origin: 'seed' | 'search' | 'follow';
}

export interface WebResearchSource {
  ref: string;
  requestedUrl: string;
  url: string;
  title: string;
  text: string;
  excerpt: string;
  contentHash: string;
  capturedAt: number;
  screenshotPath: string;
  domPath: string;
  textPath: string;
  links: Array<{ text: string; url: string }>;
  depth: number;
  origin: ResearchCandidate['origin'];
  warnings: string[];
}

export interface WebResearchStep {
  id: string;
  kind: 'search' | 'open' | 'follow' | 'synthesize';
  title: string;
  status: 'completed' | 'failed';
  at: number;
  detail?: string;
  sourceRef?: string;
}

export interface WebResearchFinding {
  text: string;
  sourceRefs: string[];
}

export interface WebResearchReport {
  id: string;
  goal: string;
  workspaceId?: string;
  createdAt: number;
  summary: string;
  findings: WebResearchFinding[];
  sources: WebResearchSource[];
  steps: WebResearchStep[];
  warnings: string[];
  incomplete: boolean;
  synthesis: 'model' | 'evidence-only';
  modelName?: string;
}

export interface WebResearchRunResponse {
  ok: boolean;
  taskId?: string;
  error?: string;
}
