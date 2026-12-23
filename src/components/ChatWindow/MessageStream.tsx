import React, { useMemo } from 'react';
import MessageItem from '../MessageItem';
import { ThinkingIndicator } from '../MessageItem/AssistantReasoningCollapsible';
import AgentBrowserPanel from '../AgentBrowserPanel';
import { FiLoader, FiMessageSquare } from 'react-icons/fi';
import { useI18n } from '../../hooks/useI18n';
import type { ConversationImageGalleryItem } from '../../utils/conversationImageGallery';
import type { Message } from '../../types';
import { getSiblingNav } from '../../utils/branchTree';

export interface MessageStreamProps {
  scrollContainerRef: React.RefObject<HTMLDivElement>;
  messages: Message[];
  /** 全量消息树（含非激活分支），用于兄弟导航 */
  allMessages: Message[];
  isStreaming: boolean;
  streamingTargetAssistantId: string | null;
  selectionMode: boolean;
  selectedMessageIds: Set<string>;
  onToggleSelect: (messageId: string) => void;
  onStartSelect: (messageId?: string) => void;
  onEdit: (message: Message) => void;
  onRegenerate?: (message: Message) => void;
  onSwitchSibling?: (messageId: string, direction: -1 | 1) => void;
  editingMessageId: string | null;
  onSubmitEdit: (message: Message, next: string) => void;
  onCancelEdit: () => void;
  branchPrevLabel: string;
  branchNextLabel: string;
  regenerateLabel: string;
  imageGenProgress: { current: number; total: number; messageId: string } | null;
  /** 由 ChatWindow 统一构建（曾在此二次构建 + 二次索引查找） */
  conversationGallery: ConversationImageGalleryItem[];
  onOpenConversationGallery: (messageId: string, fileIndex: number) => void;
  showTypingDots: boolean;
  /** C1: 搜索定位高亮的消息 id（2.4s 后自动清除） */
  locateMessageId?: string | null;
  isCompressingCurrent: boolean;
  footerH: number;
  attachmentStripH: number;
  attachmentsLength: number;
  emptyLabel: string;
  newConversationDividerLabel: string;
  compressingLabel: string;
}

export const MessageStream: React.FC<MessageStreamProps> = (p) => {
  const { t, locale } = useI18n();
  const lastTurnTimestamp = p.messages[p.messages.length - 1]?.timestamp;
  /** 新对话分隔线：同一会话内，若最后两条消息间隔超过阈值，在间隔处显示一条"以下为新对话内容"。 */
  const newConversationDividerIndex = useMemo(() => {
    const GAP_MS = 15 * 60 * 1000;
    if (p.messages.length < 2) return -1;
    for (let i = p.messages.length - 1; i >= 1; i--) {
      const prev = p.messages[i - 1];
      const curr = p.messages[i];
      if (
        typeof prev?.timestamp === 'number' &&
        typeof curr?.timestamp === 'number' &&
        curr.timestamp - prev.timestamp >= GAP_MS
      ) {
        return i;
      }
    }
    return -1;
  }, [p.messages]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        ref={p.scrollContainerRef}
        data-gesture-scroll-target="chat"
        className="min-h-0 flex-1 overflow-y-auto px-8 py-4 space-y-4"
        style={{
          paddingBottom: `calc(${p.footerH + (p.attachmentsLength > 0 ? p.attachmentStripH : 0)}px + env(safe-area-inset-bottom, 0px))`,
        }}
      >
        {p.messages.length === 0 && (
          <div className="flex items-center justify-center h-64 text-stone-400 dark:text-slate-500">
            <p className="text-lg">{p.emptyLabel}</p>
          </div>
        )}

        {p.messages.map((message, index) => {
          const reasoningTrim = (message.reasoning ?? '').trim();
          const located = p.locateMessageId === message.id;
          const hideEmptyStreamBubble =
            p.isStreaming &&
            message.role === 'assistant' &&
            message.id === p.streamingTargetAssistantId &&
            !(message.content ?? '').trim().length &&
            !reasoningTrim.length;
          if (hideEmptyStreamBubble) return <React.Fragment key={message.id} />;
          return (
            <React.Fragment key={message.id}>
              {index === newConversationDividerIndex && (
                <div
                  className="flex items-center gap-3 py-1"
                  role="separator"
                  aria-label={p.newConversationDividerLabel}
                >
                  <div className="h-px flex-1 bg-stone-300/60 dark:bg-slate-600/50" />
                  <span className="text-[10px] font-medium text-stone-400 dark:text-slate-500 whitespace-nowrap">
                    {p.newConversationDividerLabel}
                  </span>
                  <div className="h-px flex-1 bg-stone-300/60 dark:bg-slate-600/50" />
                </div>
              )}
              <div
                data-message-id={message.id}
                className={located ? 'rounded-xl ring-2 ring-primary-400/70 ring-offset-2 ring-offset-transparent transition-shadow duration-500' : undefined}
              >
              <MessageItem
                key={message.id}
                message={message}
                onEdit={message.role === 'user' ? p.onEdit : undefined}
                onRegenerate={
                  message.role === 'assistant' && !p.isStreaming ? p.onRegenerate : undefined
                }
                branchNav={(() => {
                  const nav = getSiblingNav(p.allMessages, message.id);
                  if (nav.total <= 1) return null;
                  return {
                    index: nav.index,
                    total: nav.total,
                    onPrev: () => p.onSwitchSibling?.(message.id, -1),
                    onNext: () => p.onSwitchSibling?.(message.id, 1),
                    prevLabel: p.branchPrevLabel,
                    nextLabel: p.branchNextLabel,
                  };
                })()}
                regenerateLabel={p.regenerateLabel}
                editing={p.editingMessageId === message.id}
                onSubmitEdit={p.onSubmitEdit}
                onCancelEdit={p.onCancelEdit}
                selectionMode={p.selectionMode}
                selected={p.selectedMessageIds.has(message.id)}
                onToggleSelect={p.onToggleSelect}
                onStartSelect={p.onStartSelect}
                conversationStreaming={p.isStreaming}
                streamingAssistantId={p.streamingTargetAssistantId}
                replyStartedAt={
                  message.role === 'assistant' && index > 0 && p.messages[index - 1]?.role === 'user'
                    ? p.messages[index - 1].timestamp
                    : message.timestamp
                }
                showInlineStreamPlaceholder={
                  !!p.isStreaming &&
                  message.role === 'assistant' &&
                  message.id === p.streamingTargetAssistantId &&
                  !(message.content ?? '').trim().length &&
                  !!(message.reasoning ?? '').trim().length
                }
                conversationGallery={p.conversationGallery}
                onOpenConversationGallery={p.onOpenConversationGallery}
                imageGenProgress={
                  p.imageGenProgress && p.imageGenProgress.messageId === message.id
                    ? { current: p.imageGenProgress.current, total: p.imageGenProgress.total }
                    : message.imageGenProgress
                }
              />
              </div>
            </React.Fragment>
          );
        })}

        {p.showTypingDots && (
          <div className="flex justify-start mb-4" data-testid="stream-thinking-placeholder">
            <div className="flex max-w-[80%] flex-row">
              <div className="mr-3 mt-0.5 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-indigo-500 to-purple-600 text-white shadow-sm">
                <FiMessageSquare size={16} />
              </div>
              <div className="rounded-2xl rounded-tl-sm border border-stone-300/45 bg-stone-100 px-5 py-3.5 text-stone-800 shadow-sm leading-relaxed dark:border-white/5 dark:bg-slate-800 dark:text-slate-100">
                <ThinkingIndicator
                  label={t('chat.reasoningStreaming')}
                  startedAt={lastTurnTimestamp}
                  locale={locale}
                  elapsedText={(time) => t('chat.thinkingElapsed', { time })}
                />
              </div>
            </div>
          </div>
        )}

        {p.isCompressingCurrent ? (
          <div
            className="flex items-center gap-3 py-2"
            role="status"
            aria-live="polite"
            aria-label={p.compressingLabel}
          >
            <div className="h-px flex-1 bg-stone-300/60 dark:bg-slate-600/50" />
            <span className="inline-flex items-center gap-1.5 text-[10px] font-medium text-stone-500 dark:text-slate-400 whitespace-nowrap">
              <FiLoader size={12} className="animate-spin shrink-0 opacity-80" aria-hidden />
              {p.compressingLabel}
            </span>
            <div className="h-px flex-1 bg-stone-300/60 dark:bg-slate-600/50" />
          </div>
        ) : null}

        <div />
      </div>
      <AgentBrowserPanel />
    </div>
  );
};