/** 供应商返回的 Token 用量；缺失时保持 undefined，不做字符数猜测。 */
export interface TokenUsage {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
}

/** 用户可选配置的价格快照，仅用于费用估算，不代表供应商账单。 */
export interface ModelPricing {
  currency: string;
  inputPerMillion?: number;
  outputPerMillion?: number;
  perImage?: number;
  perVideo?: number;
  perRequest?: number;
}

export interface ModelExecutionMetrics {
  startedAt: number;
  firstContentAt?: number;
  endedAt?: number;
  usage?: TokenUsage;
  estimatedCost?: number;
  currency?: string;
}

export type ModelExecutionStatus = 'running' | 'success' | 'failed' | 'cancelled' | 'unknown';

export interface ModelExecutionRecord {
  id: string;
  requestId: string;
  taskId?: string;
  parentTaskId?: string;
  kind: 'chat' | 'compare' | 'judge' | 'agent' | 'image' | 'video' | 'export';
  rolePackId?: string;
  modelId: string;
  modelName: string;
  status: ModelExecutionStatus;
  startedAt: number;
  firstContentAt?: number;
  endedAt?: number;
  usage?: TokenUsage;
  estimatedCost?: number;
  currency?: string;
  errorKind?: string;
  reservedCost?: number;
}
