import type { ChatSession, Message } from '../types';
import { getActiveMessages } from '../utils/branchTree';
import { getRetainedConversationMessages } from '../utils/conversationHistory';

/**
 * 内部 helper：定位单个 session 并对其应用 fn，未命中时保持原引用。
 * 不自动更新时间戳、不处理 unread 语义，由调用方决定。
 */
export function mapSession(
  sessions: ChatSession[],
  sessionId: string,
  fn: (session: ChatSession) => ChatSession
): ChatSession[] {
  return sessions.map((s) => (s.id === sessionId ? fn(s) : s));
}

const persistedSessions = new WeakMap<ChatSession, ChatSession>();
const persistedMessageArrays = new WeakMap<Message[], Message[]>();
const archivedMessageIndexes = new WeakMap<Message[], Map<string, number>>();

export function persistedMessages(messages: Message[]): Message[] {
  const cached = persistedMessageArrays.get(messages);
  if (cached) return cached;
  const next = messages.map(({ imageGenProgress: _skip, ...rest }) => rest);
  persistedMessageArrays.set(messages, next);
  return next;
}

/** Streaming a new reply must not repeatedly scan/copy a potentially large archive. */
export function updateArchivedMessage(
  archived: Message[] | undefined,
  messageId: string,
  update: (message: Message) => Message
): Message[] | undefined {
  if (!archived) return undefined;
  let indices = archivedMessageIndexes.get(archived);
  if (!indices) {
    indices = new Map(archived.map((message, index) => [message.id, index]));
    archivedMessageIndexes.set(archived, indices);
  }
  const index = indices.get(messageId);
  if (index === undefined) return archived;
  const next = archived.slice();
  next[index] = update(archived[index]);
  archivedMessageIndexes.set(next, indices);
  return next;
}

/** 去掉运行时生图进度；同一会话对象复用结果，持久化层据引用判断哪些会话需要重写 */
export function persistedSession(session: ChatSession): ChatSession {
  const cached = persistedSessions.get(session);
  if (cached) return cached;
  const next = {
    ...session,
    messages: persistedMessages(session.messages),
    ...(session.archivedMessages ? {
      archivedMessages: persistedMessages(session.archivedMessages),
    } : {}),
  };
  persistedSessions.set(session, next);
  return next;
}

type BusySetKey = 'loadingSessionIds' | 'compressingSessionIds';

/**
 * 忙态 Set 操作工厂：loading/compressing 两组 action 逻辑同构，仅字段名不同。
 * 注意：未读标记仅由 addMessage(assistant) 设置；remove 不打未读，
 * 避免失败/停止/上传中止时误亮「新」。
 */
export function makeBusySetActions<TState extends { loadingSessionIds: Set<string>; compressingSessionIds: Set<string> }>(
  key: BusySetKey,
  set: (fn: Partial<TState> | ((state: TState) => Partial<TState>)) => void,
  get: () => TState
) {
  return {
    /** null = 清空全部；非 null = 加入集合（支持多会话并发） */
    add(sessionId: string | null): void {
      if (sessionId === null) {
        set({ [key]: new Set() } as Partial<TState>);
        return;
      }
      set((state) => {
        if (state[key].has(sessionId)) return {};
        const next = new Set(state[key]);
        next.add(sessionId);
        return { [key]: next } as Partial<TState>;
      });
    },
    remove(sessionId: string): void {
      set((state) => {
        if (!state[key].has(sessionId)) return {};
        const next = new Set(state[key]);
        next.delete(sessionId);
        return { [key]: next } as Partial<TState>;
      });
    },
    has(sessionId: string): boolean {
      return get()[key].has(sessionId);
    },
  };
}

function replaceMessagesPrefixCore(
  messages: Message[],
  keepFromIndex: number,
  summaryMessage: Message,
  beforeIndex?: number
): Message[] {
  if (beforeIndex === undefined) {
    const idx = Math.max(0, Math.min(keepFromIndex, messages.length));
    const recent = messages.slice(idx);
    return [summaryMessage, ...recent];
  }
  const end = Math.max(0, Math.min(beforeIndex, messages.length));
  const head = messages.slice(0, end);
  const tail = messages.slice(end);
  const idx = Math.max(0, Math.min(keepFromIndex, head.length));
  const recentPrior = head.slice(idx);
  return [summaryMessage, ...recentPrior, ...tail];
}

/** Retain removed originals and the boundary's original parent before rewriting the visible tree. */
function archiveCompressedMessages(session: ChatSession, messages: Message[]): Message[] | undefined {
  const nextById = new Map(messages.map(message => [message.id, message]));
  const changedIds = new Set(session.messages.filter(message => {
    const next = nextById.get(message.id);
    return !next || next.parentId !== message.parentId;
  }).map(message => message.id));
  if (!changedIds.size) return session.archivedMessages;
  const retained = getRetainedConversationMessages(session);
  const retainedById = new Map(retained.map(message => [message.id, message]));
  const archived = new Map((session.archivedMessages ?? []).flatMap(message => {
    const latest = retainedById.get(message.id);
    return latest ? [[latest.id, latest] as const] : [];
  }));
  for (const message of retained) {
    if (changedIds.has(message.id)) archived.set(message.id, message);
  }
  return archived.size ? [...archived.values()] : session.archivedMessages ? [] : undefined;
}

/** Explicit removals affect both storage views; clearing visible chat also clears its archive. */
export function removeArchivedMessageIds(session: ChatSession, ids: Set<string>): Message[] | undefined {
  if (!session.archivedMessages) return undefined;
  if (session.messages.length && session.messages.every(message => ids.has(message.id))) return [];
  const archiveIds = new Set(session.archivedMessages.map(message => message.id));
  const history = getRetainedConversationMessages(session);
  const byId = new Map(history.map(message => [message.id, message]));
  const remaining = history.filter(message => !ids.has(message.id)).map(message => {
    let parentId = message.parentId;
    if (parentId && ids.has(parentId)) archiveIds.add(message.id);
    const seen = new Set([message.id]);
    while (parentId && ids.has(parentId) && !seen.has(parentId)) {
      seen.add(parentId);
      parentId = byId.get(parentId)?.parentId;
    }
    const next = { ...message, parentId };
    if (!parentId || seen.has(parentId)) delete next.parentId;
    return next;
  });
  return getRetainedConversationMessages({ messages: remaining })
    .filter(message => archiveIds.has(message.id));
}

/**
 * 分支树上的压缩：下标相对于当前激活路径；被替换前缀及从中分叉的旧分支一并删除，
 * 摘要接为首条保留消息的父节点，保证摘要留在激活路径上。无 parentId 的线性数据沿用下标替换。
 */
export function compressSessionPrefix(
  session: ChatSession,
  keepFromIndex: number,
  summaryMessage: Message,
  beforeIndex?: number
): ChatSession {
  const summary: Message = { ...summaryMessage, meta: { ...summaryMessage.meta, kind: 'context-summary' } };
  if (!session.messages.some((m) => m.parentId)) {
    const messages = replaceMessagesPrefixCore(session.messages, keepFromIndex, summary, beforeIndex);
    const archivedMessages = archiveCompressedMessages(session, messages);
    return { ...session, messages, ...(archivedMessages ? { archivedMessages } : {}) };
  }
  const path = getActiveMessages(session.messages, session.activeLeafId);
  const end = beforeIndex === undefined ? path.length : Math.max(0, Math.min(beforeIndex, path.length));
  const idx = Math.max(0, Math.min(keepFromIndex, end));
  const removed = new Set(path.slice(0, idx).map((m) => m.id));
  const firstKept = path[idx];
  const byId = new Map(session.messages.map((m) => [m.id, m]));
  const dropped = (m: Message): boolean => {
    const seen = new Set<string>();
    let cur: Message | undefined = m;
    while (cur && !seen.has(cur.id)) {
      if (firstKept && cur.id === firstKept.id) return false;
      if (removed.has(cur.id)) return true;
      seen.add(cur.id);
      cur = cur.parentId ? byId.get(cur.parentId) : undefined;
    }
    return false;
  };
  const kept = session.messages.filter((m) => !dropped(m));
  const keptIds = new Set(kept.map((m) => m.id));
  const messages = kept.map((m) => {
    if (firstKept && m.id === firstKept.id) return { ...m, parentId: summary.id };
    if (m.children?.some((c) => !keptIds.has(c))) return { ...m, children: m.children.filter((c) => keptIds.has(c)) };
    return m;
  });
  const { parentId: _summaryParent, ...summaryRest } = summary;
  const summaryNode: Message = { ...summaryRest, children: firstKept ? [firstKept.id] : [] };
  const nextMessages = [summaryNode, ...messages];
  const archivedMessages = archiveCompressedMessages(session, nextMessages);
  const leaf = session.activeLeafId;
  return {
    ...session,
    messages: nextMessages,
    ...(archivedMessages ? { archivedMessages } : {}),
    activeLeafId: leaf && keptIds.has(leaf) ? leaf : firstKept ? path[path.length - 1]!.id : summaryNode.id,
  };
}

/** 删除消息并修补分支树：子消息改挂最近的存活祖先，悬空的激活叶回退到最近存活祖先 */
export function removeMessagesFromTree(session: ChatSession, ids: Set<string>): ChatSession {
  const byId = new Map(session.messages.map((m) => [m.id, m]));
  const liveAncestor = (id: string | undefined): string | undefined => {
    const seen = new Set<string>();
    let cur = id;
    while (cur && ids.has(cur) && !seen.has(cur)) {
      seen.add(cur);
      cur = byId.get(cur)?.parentId;
    }
    return cur && !ids.has(cur) ? cur : undefined;
  };
  const liveChildren = (childIds: string[] | undefined, seen: Set<string>): string[] =>
    (childIds ?? []).flatMap((c) => {
      if (!ids.has(c)) return [c];
      if (seen.has(c)) return [];
      seen.add(c);
      return liveChildren(byId.get(c)?.children, seen);
    });
  const messages = session.messages
    .filter((m) => !ids.has(m.id))
    .map((m) => {
      const reparent = Boolean(m.parentId && ids.has(m.parentId));
      const rechild = Boolean(m.children?.some((c) => ids.has(c)));
      if (!reparent && !rechild) return m;
      const next: Message = { ...m };
      if (rechild) next.children = liveChildren(m.children, new Set());
      if (reparent) {
        const parentId = liveAncestor(m.parentId);
        if (parentId) next.parentId = parentId;
        else delete next.parentId;
      }
      return next;
    });
  const leaf = session.activeLeafId;
  const activeLeafId =
    leaf && ids.has(leaf) ? liveAncestor(leaf) ?? messages[messages.length - 1]?.id ?? null : leaf;
  const archivedMessages = removeArchivedMessageIds(session, ids);
  return { ...session, updatedAt: Date.now(), messages, activeLeafId, ...(archivedMessages ? { archivedMessages } : {}) };
}
