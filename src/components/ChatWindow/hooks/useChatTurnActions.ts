import React from 'react';
import { commitUserMessageAndReply, tryClaimSessionSend } from '../../../chat/sendPipeline';
import { resubmitEditedUserMessage } from '../../../chat/resubmitEditedUserMessage';
import { createSessionTask } from '../../../features/runtime/taskBridge';
import { usePromptTemplateComposerStore, type PromptTemplateSendBinding } from '../../../features/templates/composer';
import type { Locale } from '../../../i18n/types';
import { useChatStore } from '../../../store/chatStore';
import { resolveModelConnection } from '../../../store/connectionStore';
import { showError, showWarning } from '../../../store/errorStore';
import type { ChatSession, FileInfo, Message, ModelConfig } from '../../../types';
import { getActiveMessages, getSiblingNav } from '../../../utils/branchTree';
import { effectiveWebEnabled } from '../../../utils/chatModelPolicy';
import { newRequestId, rendererLogger } from '../../../utils/logger';

/** 单个附件上限：超大文件一次性读入渲染进程并跨 IPC 复制，会卡死或撑爆内存 */
const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;

export interface UseChatTurnActionsArgs {
  currentSessionId: string | null;
  currentSession: ChatSession | undefined;
  allMessages: Message[];
  messages: Message[];
  models: ModelConfig[];
  input: string;
  setInput: React.Dispatch<React.SetStateAction<string>>;
  isSessionBusy: boolean;
  webSearchEnabled: boolean;
  uiLocale: Locale;
  attachments: File[];
  clearAttachments: () => void;
  clearDraft: (sessionId: string) => void;
  pickModelForTurn: (history: Message[], userText: string, hasImages: boolean) => ModelConfig | null;
  runModelReply: (sessionId: string, history: Message[], userMessage: Message, model: ModelConfig) => Promise<void>;
  forkFromMessage: (sessionId: string, parentId: string) => string;
  switchBranch: (sessionId: string, messageId: string) => void;
  clearLoadingForSession: (sessionId: string) => void;
  setEditingMessageId: React.Dispatch<React.SetStateAction<string | null>>;
  cancelVoiceReply: () => void;
  sendFromVoiceWakeRef: React.MutableRefObject<boolean>;
  voiceWakeLoopRef: React.MutableRefObject<boolean>;
  stickToBottomRef: React.MutableRefObject<boolean>;
  scrollContainerRef: React.RefObject<HTMLDivElement>;
  inputAreaRef: React.RefObject<HTMLTextAreaElement>;
  imeComposingRef: React.MutableRefObject<boolean>;
  t: (key: string, vars?: Record<string, string | number>) => string;
}

export function useChatTurnActions({
  currentSessionId,
  currentSession,
  allMessages,
  messages,
  models,
  input,
  setInput,
  isSessionBusy,
  webSearchEnabled,
  uiLocale,
  attachments,
  clearAttachments,
  clearDraft,
  pickModelForTurn,
  runModelReply,
  forkFromMessage,
  switchBranch,
  clearLoadingForSession,
  setEditingMessageId,
  cancelVoiceReply,
  sendFromVoiceWakeRef,
  voiceWakeLoopRef,
  stickToBottomRef,
  scrollContainerRef,
  inputAreaRef,
  imeComposingRef,
  t,
}: UseChatTurnActionsArgs) {
  const handleRegenerate = async (assistantMessage: Message) => {
    if (!currentSessionId || !currentSession || isSessionBusy) return;
    if (assistantMessage.role !== 'assistant') return;
    const parentId = assistantMessage.parentId;
    if (!parentId) return;
    const parent = allMessages.find((m) => m.id === parentId);
    if (!parent || parent.role !== 'user') return;

    const pathBefore = getActiveMessages(allMessages, parentId);
    const history = pathBefore.filter((m) => m.id !== parentId);
    const model = pickModelForTurn(
      history,
      parent.content,
      Boolean(parent.files?.some((f) => f.type?.startsWith('image/')))
    );
    if (!model) {
      showWarning('chat.configureModel');
      return;
    }
    if (!tryClaimSessionSend(currentSessionId)) {
      showWarning('chat.anotherConversationBusy');
      return;
    }

    const requestId = newRequestId();
    rendererLogger.info('chat.regenerate.begin', {
      requestId,
      sessionId: currentSessionId,
      parentId,
      modelId: model.id,
    });

    const sessionId = currentSessionId;
    let forkId: string | null = null;
    try {
      forkId = forkFromMessage(sessionId, parentId);
      stickToBottomRef.current = true;
      await createSessionTask(sessionId, parent, { occurrenceId: requestId });
      if (!useChatStore.getState().isLoadingSession(sessionId)) return;
      await runModelReply(sessionId, history, parent, model);
    } catch (e) {
      clearLoadingForSession(sessionId);
      const detail = e instanceof Error ? e.message : String(e);
      showError('chat.sendFailed', { detail });
    } finally {
      /** 未能开始回复时不留下预置的空白气泡 */
      const chat = useChatStore.getState();
      const fork = forkId ? chat.sessions.find((s) => s.id === sessionId)?.messages.find((m) => m.id === forkId) : undefined;
      if (fork && !chat.isLoadingSession(sessionId) && !fork.content.trim() && !(fork.reasoning ?? '').trim() && !fork.files?.length) {
        chat.removeMessage(sessionId, fork.id);
      }
    }
  };

  const handleSwitchSibling = (messageId: string, direction: -1 | 1) => {
    if (!currentSessionId) return;
    const nav = getSiblingNav(allMessages, messageId);
    if (nav.total <= 1) return;
    const idx = nav.index - 1;
    const next = nav.siblingIds[idx + direction];
    if (!next) return;
    switchBranch(currentSessionId, next);
  };

  const handleSend = async (templateBinding?: PromptTemplateSendBinding) => {
    if ((!input.trim() && attachments.length === 0) || !currentSessionId) return;

    cancelVoiceReply();
    if (!sendFromVoiceWakeRef.current) {
      voiceWakeLoopRef.current = false;
    }
    sendFromVoiceWakeRef.current = false;

    /** 全程固定会话 id，避免压缩异步期间切会话写串 */
    const sendSessionId = currentSessionId;
    const draftText = input.trim();
    const draftFiles = [...attachments];
    if (!tryClaimSessionSend(sendSessionId)) {
      showWarning('chat.anotherConversationBusy');
      return;
    }

    const uploadedFiles: FileInfo[] = [];

    try {
      if (draftFiles.length > 0) {
        let uploadFailed = 0;
        for (const file of draftFiles) {
          if (file.size > MAX_UPLOAD_BYTES) {
            console.warn('附件超过大小上限，已跳过', file.name, file.size);
            uploadFailed += 1;
            continue;
          }
          try {
            const buffer = await file.arrayBuffer();
            const info = await window.electron.uploadFile({
              name: file.name,
              buffer: new Uint8Array(buffer) as unknown as number[],
              type: file.type,
              size: file.size,
            });
            uploadedFiles.push(info);
          } catch (e) {
            console.error('上传附件失败', e);
            uploadFailed += 1;
          }
        }
        if (uploadedFiles.length === 0) {
          showError('chat.attachmentsUploadFailed');
          clearLoadingForSession(sendSessionId);
          return;
        }
        if (uploadFailed > 0) {
          showWarning('chat.attachmentsUploadPartial', { count: uploadFailed });
        }
      }

      const att = t('chat.attachment');
      const textContent = draftText || (uploadedFiles.length > 0 ? att : '');
      const hasImages = uploadedFiles.some((f) => f.type?.startsWith('image/'));
      const boundModel = templateBinding?.modelId ? models.find((model) => model.id === templateBinding.modelId && model.isChatModel !== false) : undefined;
      if (templateBinding?.modelId && !boundModel) {
        showError('common.operationFailed', { detail: uiLocale === 'en' ? 'The template-bound model no longer exists.' : '模板绑定的模型已不存在，请重新选择。' });
        clearLoadingForSession(sendSessionId);
        return;
      }
      const activeModel = boundModel ? resolveModelConnection(boundModel) : pickModelForTurn(messages, textContent, hasImages);
      if (!activeModel) {
        showWarning('chat.configureModel');
        clearLoadingForSession(sendSessionId);
        return;
      }

      const requestId = newRequestId();
      rendererLogger.info('chat.send.begin', {
        requestId,
        sessionId: sendSessionId,
        modelId: activeModel.id,
        messageCount: messages.length,
        hasImages,
      });

      stickToBottomRef.current = true;
      const webOn = currentSession
        ? effectiveWebEnabled(currentSession, webSearchEnabled)
        : webSearchEnabled;

      clearDraft(sendSessionId);
      usePromptTemplateComposerStore.getState().setBinding(sendSessionId, null);
      if (useChatStore.getState().currentSessionId === sendSessionId) {
        setInput('');
        clearAttachments();
        requestAnimationFrame(() => inputAreaRef.current?.focus());
      }

      await commitUserMessageAndReply({
        sessionId: sendSessionId,
        textContent,
        files: uploadedFiles.length > 0 ? uploadedFiles : undefined,
        model: activeModel,
        templateBinding,
        locale: uiLocale === 'en' ? 'en' : 'zh',
        summaryTitle: t('chat.contextSummaryTitle'),
        webEnabled: webOn,
        attachmentTitle: t('chat.attachmentTitle'),
        newSessionTitle: t('session.newTitle'),
        runModelReply,
        onDidCompress: () => {
          requestAnimationFrame(() => {
            const el = scrollContainerRef.current;
            if (el) el.scrollTop = el.scrollHeight;
          });
        },
      });
    } catch (e) {
      clearLoadingForSession(sendSessionId);
      console.error('[handleSend]', e);
      const detail = e instanceof Error ? e.message : String(e);
      showError('chat.sendFailed', { detail });
    }
  };

  const handleSubmitEditedMessage = async (sourceMessage: Message, nextContent: string) => {
    const textContent = nextContent.trim();
    if (!textContent || !currentSessionId) return;

    const sendSessionId = currentSessionId;
    if (messages.findIndex((m) => m.id === sourceMessage.id) < 0) return;

    const pathIdx = messages.findIndex((m) => m.id === sourceMessage.id);
    const history = pathIdx >= 0 ? messages.slice(0, pathIdx) : [];
    const activeModel = pickModelForTurn(
      history,
      textContent,
      Boolean(sourceMessage.files?.some((f) => f.type?.startsWith('image/')))
    );
    if (!activeModel) {
      showWarning('chat.configureModel');
      return;
    }

    const webOn = currentSession
      ? effectiveWebEnabled(currentSession, webSearchEnabled)
      : webSearchEnabled;

    try {
      stickToBottomRef.current = true;
      const result = await resubmitEditedUserMessage({
        sessionId: sendSessionId,
        messageId: sourceMessage.id,
        textContent,
        model: activeModel,
        locale: uiLocale === 'en' ? 'en' : 'zh',
        summaryTitle: t('chat.contextSummaryTitle'),
        webEnabled: webOn,
        runModelReply,
        onCommitted: () => setEditingMessageId(null),
      });
      if (!result.ok) {
        if (result.reason === 'busy') showWarning('chat.anotherConversationBusy');
        return;
      }
    } catch (e) {
      clearLoadingForSession(sendSessionId);
      console.error('[handleSubmitEditedMessage]', e);
      const detail = e instanceof Error ? e.message : String(e);
      showError('chat.sendFailed', { detail });
    }
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== 'Enter') return;
    if (e.shiftKey) return;
    const native = e.nativeEvent;
    if (native.isComposing || imeComposingRef.current) return;
    if ((native as KeyboardEvent).keyCode === 229) return;
    e.preventDefault();
    void handleSend();
  };

  return {
    handleRegenerate,
    handleSwitchSibling,
    handleSend,
    handleSubmitEditedMessage,
    handleInputKeyDown,
  };
}
