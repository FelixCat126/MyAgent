/**
 * 模型路由规则引擎。
 *
 * 设计目标：纯函数 + 可序列化规则，存到 modelStore 持久化（不引入 LLM-as-router，
 * 那会抵消多模型成本优势）。
 *
 * 形态：每条规则是一条「匹配条件 + 命中模型 id」。规则按数组顺序求值，首条命中即胜出。
 * 条件类型：
 *  - kind: chat/image/code/summarize（4 选 1，可缺省视为全匹配）
 *  - messagesLenAtLeast: 当前会话消息数门槛
 *  - hasImages: 是否含图片附件
 *  - containsCode: 最近一条用户消息是否像代码（极简启发：包含反引号或常见关键字）
 *  - longContext: 消息数 × 平均长度超过阈值
 *
 * 落选 = 没规则命中 → caller 退回到 modelStore.activeModelId。
 */

import type { ModelConfig } from '../types/model';

export type RouteKind = 'chat' | 'image' | 'code' | 'summarize' | 'legal' | 'data';

export interface RouteContext {
  kind: RouteKind;
  messagesLen: number;
  hasImages: boolean;
  containsCode: boolean;
  /** 累计平均消息字符数（用于 longContext 启发） */
  averageMessageLen: number;
  /** 当前会话最近一次的角色（用于 summarize 推断） */
  lastRole: 'user' | 'assistant' | 'system';
}

export interface RoutingRule {
  id: string;
  description: string;
  enabled: boolean;
  /** 全部条件 AND 命中；缺省字段视为不限制 */
  match: Partial<{
    kind: RouteKind;
    messagesLenAtLeast: number;
    hasImages: boolean;
    containsCode: boolean;
    longContextAvgAtLeast: number;
  }>;
  /** 命中所用模型 id；落选时引擎继续下一条 */
  preferModelId: string;
}

/** 启发：判断最近一条用户消息是否像代码 */
export function detectContainsCode(messages: Array<{ role: string; content: string }>): boolean {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role !== 'user') continue;
    const c = m.content;
    if (c.length > 0) {
      if (c.includes('```')) return true;
      if (c.includes('function ') || c.includes('def ') || c.includes('class ')) return true;
      if (c.includes('=>') || c.includes(';') || c.includes('{}')) return true;
    }
    break;
  }
  return false;
}

/** 单条规则是否匹配给定 ctx */
export function matchesRule(rule: RoutingRule, ctx: RouteContext): boolean {
  if (!rule.enabled) return false;
  const m = rule.match;
  if (m.kind && m.kind !== ctx.kind) return false;
  if (typeof m.messagesLenAtLeast === 'number' && ctx.messagesLen < m.messagesLenAtLeast) return false;
  if (m.hasImages !== undefined && m.hasImages !== ctx.hasImages) return false;
  if (m.containsCode !== undefined && m.containsCode !== ctx.containsCode) return false;
  if (typeof m.longContextAvgAtLeast === 'number' && ctx.averageMessageLen < m.longContextAvgAtLeast)
    return false;
  return true;
}

/**
 * 命中即返：返回推荐 modelId；落选返 null（caller 用 activeModelId 兜底）。
 * 校验推荐 modelId 在 models 列表里存在，否则跳过该条（避免迁移/删除后误用）。
 */
export function pickModelId(
  rules: RoutingRule[],
  ctx: RouteContext,
  models: ModelConfig[]
): string | null {
  for (const r of rules) {
    if (!matchesRule(r, ctx)) continue;
    const exists = models.some((m) => m.id === r.preferModelId && m.isChatModel !== false);
    if (!exists) continue;
    return r.preferModelId;
  }
  return null;
}

/** 推断会话长上下文：消息数 × 平均长度 > 阈值 */
export function isLongContext(ctx: RouteContext, threshold = 1200): boolean {
  return ctx.messagesLen * ctx.averageMessageLen > threshold;
}

export interface HybridRouteDecision {
  modelId: string;
  tier: 'local-fast' | 'cloud-flagship' | 'budget-downgrade' | 'default';
  reason: string;
}

export interface HybridRouteInput {
  ctx: RouteContext;
  models: readonly ModelConfig[];
  activeModelId: string | null;
  rolePackId?: string;
  /** Ratio of current monthly spend to budget (e.g. 0.92 means 92% spent). */
  monthlyBudgetRatio?: number;
}

/**
 * Complexity-tiered hybrid router:
 * - Simple summarize / short general chat -> prefers configured local Ollama model (zero cost, zero data egress).
 * - Professional domain packs / code / images / long context -> prefers flagship cloud model.
 * - Budget >= 90% spent -> automatically downgrades to local or lower-priced model when available.
 */
export function pickHybridModelId(input: HybridRouteInput): HybridRouteDecision | null {
  const chatModels = input.models.filter((m) => m.isChatModel !== false);
  if (!chatModels.length) return null;
  const localModel = chatModels.find((m) => m.isLocal || m.provider === 'ollama');
  const cloudModels = chatModels.filter((m) => !m.isLocal && m.provider !== 'ollama');

  if (typeof input.monthlyBudgetRatio === 'number' && input.monthlyBudgetRatio >= 0.9) {
    if (localModel) {
      return { modelId: localModel.id, tier: 'budget-downgrade', reason: '月度预算接近上限，已自动切换至本地零成本模型' };
    }
    const cheapestCloud = [...cloudModels].sort((a, b) =>
      ((a.pricing?.inputPerMillion ?? Number.POSITIVE_INFINITY) + (a.pricing?.outputPerMillion ?? Number.POSITIVE_INFINITY))
      - ((b.pricing?.inputPerMillion ?? Number.POSITIVE_INFINITY) + (b.pricing?.outputPerMillion ?? Number.POSITIVE_INFINITY)),
    )[0];
    if (cheapestCloud && cheapestCloud.id !== input.activeModelId) {
      return { modelId: cheapestCloud.id, tier: 'budget-downgrade', reason: '月度预算接近上限，已自动降级至低成本备用模型' };
    }
  }

  const isComplexProfessional = Boolean(input.rolePackId)
    || input.ctx.containsCode
    || input.ctx.hasImages
    || input.ctx.kind === 'legal'
    || input.ctx.kind === 'data'
    || isLongContext(input.ctx, 1600);

  if (!isComplexProfessional && localModel && (input.ctx.kind === 'summarize' || (input.ctx.messagesLen <= 6 && input.ctx.averageMessageLen <= 400))) {
    return { modelId: localModel.id, tier: 'local-fast', reason: '轻量摘要/常规对话自动路由至本地模型（零成本、零外泄）' };
  }

  if (isComplexProfessional && cloudModels.length > 0) {
    const activeIsCloud = cloudModels.some((m) => m.id === input.activeModelId);
    const chosen = activeIsCloud ? cloudModels.find((m) => m.id === input.activeModelId)! : cloudModels[0];
    return { modelId: chosen.id, tier: 'cloud-flagship', reason: '专业职业包或复杂推理任务路由至旗舰云端模型' };
  }

  return null;
}

/** 内置三条规则：长上下文→便宜模型；含代码→代码模型；含图片→vision 模型 */
export const BUILTIN_ROUTING_RULES: RoutingRule[] = [
  {
    id: 'builtin:long-context-cheap',
    description: '长上下文/多轮对话使用便宜模型',
    enabled: true,
    match: { kind: 'chat', messagesLenAtLeast: 20, longContextAvgAtLeast: 1200 },
    preferModelId: '',
  },
  {
    id: 'builtin:code-task',
    description: '用户消息含代码/技术内容走代码模型',
    enabled: true,
    match: { kind: 'code', containsCode: true },
    preferModelId: '',
  },
  {
    id: 'builtin:image-task',
    description: '含图片附件走视觉模型',
    enabled: true,
    match: { kind: 'chat', hasImages: true },
    preferModelId: '',
  },
];
