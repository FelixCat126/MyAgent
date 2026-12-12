import type { MessageKnowledge } from '../../types';
import type { KnowledgeSendContext } from '../../chat/outgoingChain';
import { analyzeKnowledgeAnswer } from './citations';

/** 回答收尾时统一附加引文覆盖；失败或取消只保留部分结果，不生成“未支持”结论。 */
export function buildMessageKnowledge(
  context: KnowledgeSendContext | undefined,
  content: string,
  partial = false
): MessageKnowledge | undefined {
  if (!context?.sources.length) return undefined;
  const coverage = analyzeKnowledgeAnswer(content, context.sources, { partial });
  return { ...context, ...coverage, ...(partial ? { partial: true } : {}) };
}
