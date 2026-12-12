import type { Message } from '../../types/message';
import type { ModelPricing, TokenUsage } from '../../types/usage';

export type ComparisonRunStatus = 'running' | 'completed' | 'interrupted';
export type ComparisonCandidateStatus = 'running' | 'success' | 'error' | 'interrupted';
export type ComparisonJudgeStatus = 'running' | 'completed' | 'error' | 'interrupted';

/** 对比所需的模型快照；执行器可通过闭包关联完整的私有模型配置。 */
export interface ComparisonCandidate {
  id: string;
  name: string;
  pricing?: ModelPricing;
}

/** 执行器返回值中的 usage 保留供应商原始结构，由统一用量工具归一化。 */
export interface ComparisonExecutionOutput {
  content: string;
  reasoning?: string;
  usage?: unknown;
}

export interface ComparisonExecutorContext<TMessages, TPayload> {
  candidate: ComparisonCandidate;
  messages: TMessages;
  payload: TPayload | undefined;
  /** 候选在输入数组中的位置，便于执行器关联额外上下文。 */
  index: number;
}

export type ComparisonExecutor<TMessages = readonly Message[], TPayload = unknown> = (
  context: ComparisonExecutorContext<TMessages, TPayload>
) => ComparisonExecutionOutput | PromiseLike<ComparisonExecutionOutput>;

export interface RunComparisonInput<TMessages = readonly Message[], TPayload = unknown> {
  /** 每次对比支持 2-4 个候选，id 必须非空且互不重复。 */
  candidates: readonly ComparisonCandidate[];
  messages: TMessages;
  payload?: TPayload;
  executor: ComparisonExecutor<TMessages, TPayload>;
  /** 可注入时钟以便测试；默认使用 Date.now。 */
  now?: () => number;
  /** UI/持久化层可预生成 id，便于把 running 记录与完成结果关联。 */
  id?: string;
  /** 未修改历史用户消息时记录其 id，保存分支会直接复用该节点。 */
  sourceUserMessageId?: string;
  /** 在模型调用前同步通知，便于立即持久化 running 状态。 */
  onStart?: (run: ComparisonRun<TMessages, TPayload>) => void;
}

export interface ComparisonCandidateResult {
  candidate: ComparisonCandidate;
  status: ComparisonCandidateStatus;
  content: string;
  reasoning?: string;
  error?: string;
  elapsedMs: number;
  usage?: TokenUsage;
  /** 估算费用，不代表供应商账单。 */
  estimatedCost?: number;
  currency?: string;
}

/** judge 的选择与人工选择互不覆盖，可同时保留不同结论。 */
export interface ComparisonJudgeResult {
  modelId: string;
  modelName: string;
  status: ComparisonJudgeStatus;
  content: string;
  bestCandidateId?: string;
  reasoning?: string;
  error?: string;
  /** key 为候选 id；仅在 judge 提供评分时记录。 */
  scores?: Record<string, number>;
  startedAt?: number;
  completedAt?: number;
  elapsedMs?: number;
  usage?: TokenUsage;
  estimatedCost?: number;
  currency?: string;
}

export interface ComparisonResult<TMessages = readonly Message[], TPayload = unknown> {
  startedAt: number;
  completedAt?: number;
  elapsedMs: number;
  messages: TMessages;
  payload?: TPayload;
  candidates: ComparisonCandidateResult[];
  manualBestCandidateId?: string;
  judge?: ComparisonJudgeResult;
}

export interface ComparisonRun<TMessages = readonly Message[], TPayload = unknown>
  extends ComparisonResult<TMessages, TPayload> {
  id: string;
  status: ComparisonRunStatus;
  taskKind?: 'chat' | 'code' | 'summarize';
  sourceUserMessageId?: string;
  /** 以下字段由分支持久化 action 写入，用于展示及幂等保存。 */
  savedUserMessageId?: string;
  savedAssistantMessageIds?: string[];
  savedAt?: number;
}
