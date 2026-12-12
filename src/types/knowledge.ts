export interface KnowledgeSource {
  ref: string;
  id: string;
  path: string;
  text: string;
  score?: number;
}

export interface KnowledgeCoverage {
  citedRefs: string[];
  invalidRefs: string[];
  uncovered: Array<{ start: number; end: number; text: string }>;
}

export interface MessageKnowledge extends KnowledgeCoverage {
  root: string;
  sources: KnowledgeSource[];
  retrievedCount: number;
  partial?: boolean;
}

/** 工作区向量索引使用的嵌入服务（与对话模型独立配置） */
export type EmbeddingProviderKey = 'off' | 'openai' | 'ollama';

export interface KnowledgeEmbedConfig {
  provider: Exclude<EmbeddingProviderKey, 'off'>;
  baseUrl: string;
  apiKey?: string;
  model: string;
  /** 火山 Doubao-embedding-vision：须走 /embeddings/multimodal；名称含 embedding-vision 且为方舟地址时自动为 true */
  volcMultimodal?: boolean;
}