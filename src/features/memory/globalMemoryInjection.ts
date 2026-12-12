import type { Message } from '../../types';
import { useChatStore } from '../../store/chatStore';
import { estimateSessionChars } from '../../utils/contextBudget';
import { PRODUCT_CONTEXT_SOFT_LIMIT_CHARS } from '../../utils/inferContextWindow';
import { globalMemoryIndex } from './globalMemoryIndex';
import { useGlobalMemoryStore } from './globalMemoryStore';

export const GLOBAL_MEMORY_MAX_CONTEXT_CHARS = 2400;

/** Recall is optional and bounded by space left after every existing context provider. */
export function injectGlobalMemory(
  messages: Message[],
  userMessage: Message,
  options: { sessionId?: string | null; contextLimitChars?: number } = {},
): Message[] {
  if (!useGlobalMemoryStore.getState().enabled) return messages;
  try {
    const chat = useChatStore.getState();
    const session = chat.sessions.find(item => item.id === options.sessionId);
    const softLimit = options.contextLimitChars ?? PRODUCT_CONTEXT_SOFT_LIMIT_CHARS;
    const maxChars = Math.min(GLOBAL_MEMORY_MAX_CONTEXT_CHARS, Math.floor(softLimit - estimateSessionChars(messages) - 256));
    if (!Number.isFinite(maxChars) || maxChars < 400) return messages;
    const content = globalMemoryIndex.buildContext({
      query: userMessage.content,
      sessionId: options.sessionId ?? undefined,
      projectId: session?.projectId ?? undefined,
      workspaceId: session?.workspaceId ?? undefined,
      sessions: chat.sessions,
      maxChars,
      maxResults: 5,
    });
    if (!content.trim()) return messages;
    return [{
      id: `global-memory-${Date.now()}`,
      role: 'system',
      content: content.slice(0, maxChars),
      timestamp: Date.now(),
      model: 'myagent-global-memory',
    }, ...messages];
  } catch {
    return messages;
  }
}
