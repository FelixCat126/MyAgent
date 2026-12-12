import type { ChatSession, Message } from '../types';
import { isGeneratedRuntimeContext } from './runtimeContext';

type RetainedSession = Pick<ChatSession, 'messages' | 'archivedMessages'>;

function isMessage(value: unknown): value is Message {
  if (!value || typeof value !== 'object') return false;
  const message = value as Message;
  return typeof message.id === 'string' && typeof message.content === 'string'
    && ['user', 'assistant', 'system'].includes(message.role);
}

function isSummary(message: Message): boolean {
  return message.meta?.kind === 'context-summary'
    || (message.role === 'assistant' && (
      message.id.startsWith('ctx-summary-')
      || message.model === 'context-compress'
      || /^(?:【上下文摘要】|\[Context summary\])/.test(message.content)
    ));
}

/** Only original, completed conversation content can become a memory source. */
export function isRetainedConversationMessage(message: Message): boolean {
  if (isSummary(message) || isGeneratedRuntimeContext(message)) return false;
  if (message.role === 'system' && (
    ['myagent-memory', 'myagent-capabilities', 'myagent-prompt-template', 'myagent-document-export', 'web-search'].includes(message.model)
    || message.model.startsWith('role-pack:')
  )) return false;
  if (message.meta?.taskError || message.exportHint?.status === 'failed' || message.imageGenProgress) return false;
  if (message.role === 'assistant') {
    const status = message.meta?.professionalPack?.status;
    if (status && ['failed', 'cancelled', 'interrupted', 'running'].includes(status)) return false;
    if (/(?:^|\n)\s*(?:（已停止生成）|\(Generation stopped\))\s*$/i.test(message.content)) return false;
  }
  return Boolean(message.content.trim() || message.files?.length);
}

/**
 * Original history for indexing, never the model request or visible chat list.
 * Live text wins over an archived boundary snapshot; its pre-compression parent
 * is restored only when the live message was reparented to a generated summary.
 * Parent/children links distinguish alternative branches instead of concatenating
 * all replies as if they were one accepted conversation.
 */
export function getRetainedConversationMessages(session: RetainedSession): Message[] {
  const archived = Array.isArray(session.archivedMessages) ? session.archivedMessages : [];
  const all = [...archived, ...session.messages].filter(isMessage);
  const originals = new Map<string, Message>();
  const rawById = new Map(all.map(message => [message.id, message]));
  const summaryIds = new Set(all.filter(isSummary).map(message => message.id));
  for (const message of all) {
    if (!isRetainedConversationMessage(message)) {
      // A failed/cleared live version must not expose an older archived version.
      originals.delete(message.id);
      continue;
    }
    const previous = originals.get(message.id);
    if (previous && message.parentId && summaryIds.has(message.parentId)) {
      const next = { ...message, parentId: previous.parentId };
      if (!previous.parentId) delete next.parentId;
      originals.set(message.id, next);
    } else originals.set(message.id, message);
  }
  const messages = [...originals.values()].map(message => {
    let parentId = message.parentId;
    const seen = new Set([message.id]);
    while (parentId && !originals.has(parentId) && !seen.has(parentId)) {
      seen.add(parentId);
      parentId = rawById.get(parentId)?.parentId;
    }
    const next = { ...message, children: [] as string[] };
    if (parentId && !seen.has(parentId)) next.parentId = parentId;
    else delete next.parentId;
    return next;
  });
  const byId = new Map(messages.map(message => [message.id, message]));
  for (const message of messages) {
    if (message.parentId) byId.get(message.parentId)?.children?.push(message.id);
  }
  return messages.sort((a, b) => a.timestamp - b.timestamp);
}
