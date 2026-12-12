import type { Message } from '../../types/message';

export function initialComparisonPrompt(draft: string, messages: readonly Message[]): string {
  if (draft.trim()) return draft;
  return [...messages].reverse().find(message => message.role === 'user')?.content ?? '';
}

export interface PrepareComparisonMessagesInput {
  prompt: string;
  /** 打开面板时的草稿和激活路径，保证一轮运行使用同一上下文快照。 */
  originDraft: string;
  originMessages: readonly Message[];
  id: string;
  now?: number;
}

export function prepareComparisonMessages(input: PrepareComparisonMessagesInput): {
  messages: Message[];
  sourceUserMessageId?: string;
} {
  let fallbackIndex = -1;
  if (!input.originDraft.trim()) {
    for (let index = input.originMessages.length - 1; index >= 0; index -= 1) {
      if (input.originMessages[index]?.role === 'user') {
        fallbackIndex = index;
        break;
      }
    }
  }
  const fallback = fallbackIndex >= 0 ? input.originMessages[fallbackIndex] : undefined;
  if (fallback && input.prompt === fallback.content) {
    return {
      messages: [...input.originMessages.slice(0, fallbackIndex), fallback],
      sourceUserMessageId: fallback.id,
    };
  }

  const history = fallback
    ? input.originMessages.slice(0, fallbackIndex)
    : [...input.originMessages];
  const parentId = fallback?.parentId ?? input.originMessages[input.originMessages.length - 1]?.id;
  const user: Message = {
    id: input.id,
    role: 'user',
    content: input.prompt,
    timestamp: input.now ?? Date.now(),
    model: '',
    ...(parentId ? { parentId } : {}),
    children: [],
  };
  return { messages: [...history, user] };
}
