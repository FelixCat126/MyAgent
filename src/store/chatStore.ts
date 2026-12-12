import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { ChatSession, Message } from '../types';
import { zustandPersistJson } from '../utils/zustandFileStorage';
import { PERSIST_KEYS } from '../utils/persistKeys';
import { newId } from '../utils/newId';
import { t } from '../i18n/ui';
import { useSettingStore } from './settingStore';
import { finishSessionTask } from '../features/runtime/taskBridge';
import { forgetReplyRun } from '../chat/imageTaskState';
import { saveComparisonAsBranches } from '../features/compare/branchPersistence';
import { recoverComparisonRun } from '../features/compare/recovery';
import type { ComparisonRun } from '../features/compare/types';
import {
  compressSessionPrefix,
  makeBusySetActions,
  mapSession,
  persistedSession,
  removeArchivedMessageIds,
  removeMessagesFromTree,
  updateArchivedMessage,
} from './chatStoreHelpers';

interface ChatStore {
  sessions: ChatSession[];
  currentSessionId: string | null;
  /** 正在等待模型回复的会话 id 集合（支持多会话并发转圈） */
  loadingSessionIds: Set<string>;
  /** 正在自动压缩上下文的会话集合 */
  compressingSessionIds: Set<string>;
  /**
   * 当前会话的激活叶镜像（与 sessions[current].activeLeafId 同步）。
   * 真实权威数据在 ChatSession.activeLeafId；本字段便于旧调用方/测试读取。
   */
  activeLeafId: string | null;

  // Actions
  createSession: (projectId?: string | null, workspaceId?: string | null) => string;
  assignSessionProject: (sessionId: string, projectId: string | null) => void;
  toggleMessageBookmark: (sessionId: string, messageId: string) => void;
  renameBranch: (sessionId: string, messageId: string, name: string) => void;
  switchSession: (sessionId: string) => void;
  deleteSession: (sessionId: string) => void;
  addMessage: (sessionId: string, message: Message) => void;
  /** 新增或替换一轮对比；running 也会持久化，恢复时统一转为 interrupted。 */
  upsertComparison: (sessionId: string, run: ComparisonRun) => void;
  /** 基于 store 中最新记录打补丁，避免异步 judge/保存互相覆盖元数据。 */
  updateComparison: (
    sessionId: string,
    runId: string,
    patch: Partial<ComparisonRun>
  ) => void;
  /** 将成功候选原子保存为同一 user 节点下的 assistant 分支；重复调用不重复插入。 */
  saveComparisonBranches: (sessionId: string, runId: string) => void;
  /**
   * 在某条消息处分叉出新的子消息：拷贝父消息的 `parentId` → 新 message parentId，
   * 把新 message id 加入父的 children 列表，并把 activeLeafId 切到新 id。
   * 用于"这里不好，重新生成"——原分支保留，新分支从这一刻展开。
   */
  forkFromMessage: (sessionId: string, parentId: string) => string;
  /** 切到分支上某个兄弟：把 activeLeafId 换成目标 messageId（前缀公共祖先保留） */
  switchBranch: (sessionId: string, messageId: string) => void;
  /**
   * 原子编辑重发：updateMessage + removeMessages 在同一 set() 调用内完成。
   * 替代业务模块的 `getState().updateMessage(); getState().removeMessages();` 模式，
   * 消除中间状态窗口。原有 addMessage / updateMessage / removeMessages 行为完全保留。
   */
  resubmitUserMessageAtomically: (
    sessionId: string,
    messageId: string,
    patch: Partial<Message>,
    staleIds: string[]
  ) => void;
  removeMessage: (sessionId: string, messageId: string) => void;
  removeMessages: (sessionId: string, messageIds: string[]) => void;
  updateMessage: (sessionId: string, messageId: string, patch: Partial<Message>) => void;
  appendToMessage: (sessionId: string, messageId: string, chunk: string) => void;
  appendReasoningToMessage: (sessionId: string, messageId: string, chunk: string) => void;
  setSessionWebOverride: (sessionId: string, mode: 'default' | 'on' | 'off') => void;
  setSessionRolePacks: (sessionId: string, rolePackIds: string[]) => void;
  patchSessionAgentFileScope: (
    sessionId: string,
    patch: { extraRoots?: string[] }
  ) => void;
  updateSessionTitle: (sessionId: string, title: string) => void;
  /** null = 清空全部；非 null = 加入加载集合（支持多会话并发） */
  setLoadingSession: (sessionId: string | null) => void;
  clearLoadingForSession: (sessionId: string) => void;
  /** 判断指定会话是否正在加载 */
  isLoadingSession: (sessionId: string) => boolean;
  /** null = 清空全部压缩态；非 null = 将该会话加入压缩集合 */
  setCompressingContext: (sessionId: string | null) => void;
  clearCompressingForSession: (sessionId: string) => void;
  isCompressingSession: (sessionId: string) => boolean;
  /**
   * 删除 keepFromIndex 之前的消息，并在保留段前插入摘要消息。
   * keepFromIndex 为压缩前的下标（相对于替换前的 messages）。
   */
  replaceMessagesPrefix: (
    sessionId: string,
    keepFromIndex: number,
    summaryMessage: Message
  ) => void;
  /**
   * 编辑重发专用：只改写 [0, beforeIndex) 前缀，保留 beforeIndex 及之后消息。
   * keepFromIndex 相对于 beforeIndex 之前的 head 切片。
   */
  replaceMessagesPrefixBeforeIndex: (
    sessionId: string,
    beforeIndex: number,
    keepFromIndex: number,
    summaryMessage: Message
  ) => void;
}

export const useChatStore = create<ChatStore>()(
  persist(
    (set, get) => {
      const loadingBusy = makeBusySetActions('loadingSessionIds', set, get);
      const compressingBusy = makeBusySetActions('compressingSessionIds', set, get);
      return {
      sessions: [],
      currentSessionId: null,
      loadingSessionIds: new Set<string>(),
      compressingSessionIds: new Set<string>(),
      activeLeafId: null,

      createSession: (_legacyProjectId, workspaceId) => {
        const locale = useSettingStore.getState().locale;
        const newSession: ChatSession = {
          id: newId(),
          title: t(locale, 'session.newTitle'),
          messages: [],
          createdAt: Date.now(),
          updatedAt: Date.now(),
          activeLeafId: null,
          ...(workspaceId ? { workspaceId } : {}),
        };
        
        set((state: ChatStore) => ({
          sessions: [newSession, ...state.sessions],
          currentSessionId: newSession.id,
          activeLeafId: null,
        }));

        return newSession.id;
      },

      assignSessionProject: (sessionId, projectId) => {
        if (get().isLoadingSession(sessionId) || get().isCompressingSession(sessionId)) throw new Error('conversation-busy');
        // Compatibility API can detach a legacy record, but cannot create a new project association.
        if (projectId) return;
        set((state) => ({ sessions: mapSession(state.sessions, sessionId, (session) => ({ ...session, projectId, updatedAt: Date.now() })) }));
      },

      toggleMessageBookmark: (sessionId, messageId) => set((state) => ({
        sessions: mapSession(state.sessions, sessionId, (session) => {
          if (!session.messages.some((m) => m.id === messageId)) return session;
          const previous = session.bookmarkedMessageIds ?? [];
          return { ...session, bookmarkedMessageIds: previous.includes(messageId) ? previous.filter((id) => id !== messageId) : [...previous, messageId] };
        }),
      })),

      renameBranch: (sessionId, messageId, name) => {
        const label = name.trim().slice(0, 80);
        set((state) => ({ sessions: mapSession(state.sessions, sessionId, (session) => {
          if (!session.messages.some((m) => m.id === messageId)) return session;
          const branchNames = { ...session.branchNames };
          if (label) branchNames[messageId] = label;
          else delete branchNames[messageId];
          return { ...session, branchNames };
        }) }));
      },

      switchSession: (sessionId: string) => {
        set((state: ChatStore) => {
          const target = state.sessions.find((s) => s.id === sessionId);
          const leaf =
            target?.activeLeafId ??
            (target?.messages?.length ? target.messages[target.messages.length - 1]!.id : null);
          return {
            currentSessionId: sessionId,
            activeLeafId: leaf ?? null,
            sessions: state.sessions.map((s: ChatSession) =>
              s.id === sessionId && s.unreadAssistantReply
                ? { ...s, unreadAssistantReply: false }
                : s
            ),
          };
        });
      },

      deleteSession: (sessionId: string) => {
        forgetReplyRun(sessionId);
        set((state: ChatStore) => {
          const newSessions = state.sessions.filter((s: ChatSession) => s.id !== sessionId);
          const nextLoading = new Set(state.loadingSessionIds);
          nextLoading.delete(sessionId);
          const nextCompressing = new Set(state.compressingSessionIds);
          nextCompressing.delete(sessionId);
          const nextCurrent =
            state.currentSessionId === sessionId
              ? newSessions.length > 0
                ? newSessions[0]!.id
                : null
              : state.currentSessionId;
          const nextSess = nextCurrent
            ? newSessions.find((s) => s.id === nextCurrent)
            : null;
          const nextLeaf =
            nextSess?.activeLeafId ??
            (nextSess?.messages?.length
              ? nextSess.messages[nextSess.messages.length - 1]!.id
              : null);
          return {
            sessions: newSessions,
            currentSessionId: nextCurrent,
            activeLeafId: nextLeaf ?? null,
            loadingSessionIds: nextLoading,
            compressingSessionIds: nextCompressing,
          };
        });
      },

      upsertComparison: (sessionId, run) => {
        set((state) => ({
          sessions: mapSession(state.sessions, sessionId, (session) => ({
            ...session,
            comparisons: [run, ...(session.comparisons ?? []).filter(item => item.id !== run.id)],
            updatedAt: Date.now(),
          })),
        }));
      },

      updateComparison: (sessionId, runId, patch) => {
        set((state) => ({
          sessions: mapSession(state.sessions, sessionId, (session) => {
            if (!session.comparisons?.some(run => run.id === runId)) return session;
            return {
              ...session,
              comparisons: session.comparisons.map(run =>
                run.id === runId ? { ...run, ...patch } : run
              ),
              updatedAt: Date.now(),
            };
          }),
        }));
      },

      saveComparisonBranches: (sessionId, runId) => {
        set((state) => {
          let nextStoreLeaf = state.activeLeafId;
          const sessions = mapSession(state.sessions, sessionId, (session) => {
            const run = session.comparisons?.find(item => item.id === runId);
            if (!run) return session;
            const next = saveComparisonAsBranches(session, run);
            if (sessionId === state.currentSessionId) nextStoreLeaf = next.activeLeafId ?? null;
            return next;
          });
          return { sessions, activeLeafId: nextStoreLeaf };
        });
      },

      addMessage: (sessionId: string, message: Message) => {
        /** 默认主线续接：parent 取该会话自己的 activeLeafId（非全局），父 children 推入新 id。 */
        set((state: ChatStore) => {
          let nextStoreLeaf = state.activeLeafId;
          const sessions = state.sessions.map((session: ChatSession) => {
            if (session.id !== sessionId) return session;
            const sessionLeaf =
              (session.activeLeafId && session.messages.some((m) => m.id === session.activeLeafId)
                ? session.activeLeafId
                : null) ??
              (session.messages.length
                ? session.messages[session.messages.length - 1]!.id
                : null);
            const parentId = message.parentId ?? sessionLeaf;
            const enriched: Message = {
              ...message,
              ...(parentId && !message.parentId ? { parentId } : {}),
              children: message.children ?? [],
            };
            const withParentChildren: Message[] = parentId
              ? session.messages.map((m) =>
                  m.id === parentId
                    ? { ...m, children: [...(m.children ?? []), enriched.id] }
                    : m
                )
              : session.messages;
            if (sessionId === state.currentSessionId) nextStoreLeaf = enriched.id;
            return {
              ...session,
              messages: [...withParentChildren, enriched],
              activeLeafId: enriched.id,
              updatedAt: Date.now(),
              ...(message.role === 'assistant'
                ? {
                    unreadAssistantReply: sessionId !== state.currentSessionId,
                  }
                : {}),
            };
          });
          return { sessions, activeLeafId: nextStoreLeaf };
        });
      },

      /**
       * 编辑重发原子操作：先 updateMessage 改写源消息，再 removeMessages 删除尾部。
       *
       * 业务模块之前手动 getState() 多次操作有 race window（本 action 解决）：
       * - 单 set() 调用，store 订阅者只看到一次变化
       * - 避免"已 update 未 remove"的中间状态
       *
       * 不改变 updateMessage / removeMessages 单独 action 的行为；仅作组合便捷入口。
       */
      resubmitUserMessageAtomically: (
        sessionId: string,
        messageId: string,
        patch: Partial<Message>,
        staleIds: string[]
      ) => {
        const stale = new Set(staleIds);
        set((state: ChatStore) => {
          let nextStoreLeaf = state.activeLeafId;
          const sessions = mapSession(state.sessions, sessionId, (session) => {
            const messages = session.messages
              .map((m) => {
                if (m.id === messageId) {
                  return { ...m, ...patch, children: [] as string[] };
                }
                if (m.children?.some((c) => stale.has(c))) {
                  return { ...m, children: (m.children ?? []).filter((c) => !stale.has(c)) };
                }
                return m;
              })
              .filter((m) => !stale.has(m.id));
            const archivedMessages = removeArchivedMessageIds(session, stale)?.map(message =>
              message.id === messageId ? { ...message, ...patch } : message
            );
            if (sessionId === state.currentSessionId) nextStoreLeaf = messageId;
            return {
              ...session,
              updatedAt: Date.now(),
              messages,
              ...(archivedMessages ? { archivedMessages } : {}),
              activeLeafId: messageId,
            };
          });
          return { sessions, activeLeafId: nextStoreLeaf };
        });
      },

      removeMessage: (sessionId: string, messageId: string) => {
        get().removeMessages(sessionId, [messageId]);
      },

      removeMessages: (sessionId: string, messageIds: string[]) => {
        const idSet = new Set(messageIds);
        if (idSet.size === 0) return;
        set((state: ChatStore) => {
          let nextStoreLeaf = state.activeLeafId;
          const sessions = mapSession(state.sessions, sessionId, (session) => {
            const next = removeMessagesFromTree(session, idSet);
            if (sessionId === state.currentSessionId) nextStoreLeaf = next.activeLeafId ?? null;
            return next;
          });
          return { sessions, activeLeafId: nextStoreLeaf };
        });
      },

      updateMessage: (sessionId: string, messageId: string, patch: Partial<Message>) => {
        set((state: ChatStore) => ({
          sessions: mapSession(state.sessions, sessionId, (session) => ({
            ...session,
            updatedAt: Date.now(),
            messages: session.messages.map((m) =>
              m.id === messageId ? { ...m, ...patch } : m
            ),
            ...(session.archivedMessages ? {
              archivedMessages: updateArchivedMessage(session.archivedMessages, messageId, message => ({ ...message, ...patch })),
            } : {}),
          })),
        }));
      },

      appendToMessage: (sessionId: string, messageId: string, chunk: string) => {
        set((state: ChatStore) => ({
          sessions: mapSession(state.sessions, sessionId, (session) => ({
            ...session,
            updatedAt: Date.now(),
            messages: session.messages.map((m) =>
              m.id === messageId ? { ...m, content: m.content + chunk } : m
            ),
            ...(session.archivedMessages ? {
              archivedMessages: updateArchivedMessage(session.archivedMessages, messageId, message => ({ ...message, content: message.content + chunk })),
            } : {}),
          })),
        }));
      },

      appendReasoningToMessage: (sessionId: string, messageId: string, chunk: string) => {
        if (!chunk) return;
        set((state: ChatStore) => ({
          sessions: mapSession(state.sessions, sessionId, (session) => ({
            ...session,
            updatedAt: Date.now(),
            messages: session.messages.map((m) =>
              m.id === messageId
                ? { ...m, reasoning: `${m.reasoning ?? ''}${chunk}` }
                : m
            ),
            ...(session.archivedMessages ? {
              archivedMessages: updateArchivedMessage(session.archivedMessages, messageId, message => ({ ...message, reasoning: `${message.reasoning ?? ''}${chunk}` })),
            } : {}),
          })),
        }));
      },

      setSessionRolePacks: (sessionId, rolePackIds) => {
        if (get().isLoadingSession(sessionId) || get().isCompressingSession(sessionId)) throw new Error('conversation-busy');
        set((state) => ({
          sessions: mapSession(state.sessions, sessionId, (session) => ({ ...session, rolePackIds: [...new Set(rolePackIds)], updatedAt: Date.now() })),
        }));
      },

      setSessionWebOverride: (sessionId: string, mode: 'default' | 'on' | 'off') => {
        set((state: ChatStore) => ({
          sessions: mapSession(state.sessions, sessionId, (s) => ({
            ...s,
            webSearchOverride: mode,
          })),
        }));
      },

      patchSessionAgentFileScope: (sessionId, patch) => {
        set((state: ChatStore) => ({
          sessions: state.sessions.map((session: ChatSession) => {
            if (session.id !== sessionId) return session;
            const prev = session.agentFileScope?.extraRoots ?? [];
            const nextExtra = patch.extraRoots ?? prev;
            return {
              ...session,
              updatedAt: Date.now(),
              agentFileScope: { extraRoots: [...new Set(nextExtra.map((x) => x.trim()).filter(Boolean))] },
            };
          }),
        }));
      },

      updateSessionTitle: (sessionId: string, title: string) => {
        set((state: ChatStore) => ({
          sessions: mapSession(state.sessions, sessionId, (session) => ({
            ...session,
            title,
          })),
        }));
      },

      /**
       * 在某条消息处分叉：生成新空消息（空 content + 空 timestamp 用 newId 标识），
       * parentId = 给定父，父 children 推入新 id，activeLeafId 切到新 id。
       * 上层（流式路径）拿到 childId 后会通过 updateMessage 写入实际内容。
       * @returns 新创建的 child message id
       */
      forkFromMessage: (sessionId: string, parentId: string) => {
        const childId = newId();
        set((state: ChatStore) => {
          const session = state.sessions.find((s) => s.id === sessionId);
          if (!session) return {};
          const parent = session.messages.find((m) => m.id === parentId);
          if (!parent) return {};
          void parent;
          return {
            sessions: state.sessions.map((s) => {
              if (s.id !== sessionId) return s;
              const newMessage: Message = {
                id: childId,
                role: 'assistant',
                content: '',
                timestamp: Date.now(),
                model: '',
                parentId,
                children: [],
              };
              const withParentChildren = s.messages.map((m) =>
                m.id === parentId
                  ? { ...m, children: [...(m.children ?? []), childId] }
                  : m
              );
              return {
                ...s,
                messages: [...withParentChildren, newMessage],
                activeLeafId: childId,
                updatedAt: Date.now(),
              };
            }),
            activeLeafId:
              sessionId === state.currentSessionId ? childId : state.activeLeafId,
          };
        });
        return childId;
      },

      /**
       * 切到分支上某个兄弟 messageId：更新会话叶；若为目标会话则同步 store 叶。
       * 若目标不是叶，尽量沿其 children[0] 链走到最深叶，便于切换后看到完整路径。
       */
      switchBranch: (sessionId: string, messageId: string) => {
        set((state: ChatStore) => {
          const session = state.sessions.find((s) => s.id === sessionId);
          if (!session) return {};
          const exists = session.messages.some((m) => m.id === messageId);
          if (!exists) return {};
          const byId = new Map(session.messages.map((m) => [m.id, m]));
          let leaf = messageId;
          const seen = new Set<string>();
          while (!seen.has(leaf)) {
            seen.add(leaf);
            const node = byId.get(leaf);
            const kids = node?.children ?? [];
            if (kids.length === 0) break;
            leaf = kids[kids.length - 1]!;
          }
          return {
            sessions: state.sessions.map((s) =>
              s.id === sessionId ? { ...s, activeLeafId: leaf } : s
            ),
            activeLeafId:
              sessionId === state.currentSessionId ? leaf : state.activeLeafId,
          };
        });
      },

      setLoadingSession: loadingBusy.add,

      clearLoadingForSession: (sessionId) => {
        loadingBusy.remove(sessionId);
        void finishSessionTask(sessionId);
      },

      isLoadingSession: loadingBusy.has,

      setCompressingContext: compressingBusy.add,

      clearCompressingForSession: compressingBusy.remove,

      isCompressingSession: compressingBusy.has,

      replaceMessagesPrefix: (sessionId, keepFromIndex, summaryMessage) => {
        get().replaceMessagesPrefixBeforeIndex(sessionId, Number.POSITIVE_INFINITY, keepFromIndex, summaryMessage);
      },

      replaceMessagesPrefixBeforeIndex: (sessionId, beforeIndex, keepFromIndex, summaryMessage) => {
        set((state: ChatStore) => {
          let nextStoreLeaf = state.activeLeafId;
          const sessions = mapSession(state.sessions, sessionId, (session) => {
            const next = compressSessionPrefix(
              session,
              keepFromIndex,
              summaryMessage,
              Number.isFinite(beforeIndex) ? beforeIndex : undefined
            );
            if (sessionId === state.currentSessionId) nextStoreLeaf = next.activeLeafId ?? null;
            return { ...next, updatedAt: Date.now() };
          });
          return { sessions, activeLeafId: nextStoreLeaf };
        });
      },
      };
    },
    {
      name: PERSIST_KEYS.chat,
      storage: zustandPersistJson,
      version: 4,
      partialize: (state) => ({
        sessions: state.sessions.map(persistedSession),
        currentSessionId: state.currentSessionId,
        activeLeafId: state.activeLeafId,
        /** loading / compressing 为运行时忙态，故意不落盘，避免异常退出后重启一直转圈 */
      }),
      merge: (persistedState, currentState) => {
        const p = (persistedState ?? {}) as Record<string, unknown>;
        const { loadingSessionIds: _l, compressingSessionIds: _c, loadingSessionId: _ls, compressingSessionId: _cs, ...rest } = p;
        const sessions = Array.isArray(rest.sessions)
          ? (rest.sessions as ChatSession[]).map(session => ({
              ...session,
              comparisons: session.comparisons?.map(run => recoverComparisonRun(run)),
            }))
          : currentState.sessions;
        return {
          ...currentState,
          ...rest,
          sessions,
          loadingSessionIds: new Set<string>(),
          compressingSessionIds: new Set<string>(),
        };
      },
      migrate: (state, fromVersion) => {
        if (!state || typeof state !== 'object') return state;
        const s = state as Record<string, unknown>;
        /** v1 → v2: 清除已删除的派生字段 */
        if (fromVersion < 2) {
          delete s.loadingSessionId;
          delete s.compressingSessionId;
        }
        /** v2 → v3: 忙态不再持久化 */
        if (fromVersion < 3) {
          delete s.loadingSessionIds;
          delete s.compressingSessionIds;
          delete s.loadingSessionId;
          delete s.compressingSessionId;
        }
        /** v3 → v4: 分支树上线 —— 填 parentId/children，并给每个会话写 activeLeafId */
        if (fromVersion < 4) {
          const sessions = Array.isArray(s.sessions)
            ? (s.sessions as Array<{
                id: string;
                messages?: unknown[];
                activeLeafId?: string | null;
              }>)
            : [];
          for (const sess of sessions) {
            if (!Array.isArray(sess.messages)) continue;
            let prev: string | null = null;
            const mapped = sess.messages.map((raw: unknown) => {
              const m = raw as { id?: string };
              const id = typeof m?.id === 'string' ? m.id : '';
              if (!id) return raw as Record<string, unknown>;
              const enriched: Record<string, unknown> = {
                ...(raw as Record<string, unknown>),
                children: [] as string[],
              };
              if (prev) enriched.parentId = prev;
              prev = id;
              return enriched;
            });
            for (const raw of mapped) {
              const m = raw as { id?: string; parentId?: string; children?: string[] };
              if (!m?.id || !m.parentId) continue;
              const parent = mapped.find((x) => (x as { id?: string }).id === m.parentId) as
                | { children?: string[] }
                | undefined;
              if (parent) {
                parent.children = [...(parent.children ?? []), m.id];
              }
            }
            sess.messages = mapped;
            if (sess.messages.length > 0) {
              const last = sess.messages[sess.messages.length - 1] as { id?: string };
              if (typeof last?.id === 'string') sess.activeLeafId = last.id;
            } else {
              sess.activeLeafId = null;
            }
          }
          const cur = typeof s.currentSessionId === 'string' ? s.currentSessionId : null;
          const curSess = cur ? sessions.find((x) => x.id === cur) : null;
          s.activeLeafId = curSess?.activeLeafId ?? null;
        }
        return state;
      },
    }
  )
);
