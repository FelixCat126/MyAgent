import { fulfillDocumentArtifact, resolveOrCreateAssistantBubble } from './runModelReplyShared';
import { beginReplyRun, replyRunWasCancelled } from './imageTaskState';
import type { Message, ModelConfig } from '../types';
import { useChatStore } from '../store/chatStore';
import { useModelStore } from '../store/modelStore';
import { useWebSearchStore } from '../store/webSearchStore';
import { effectiveWebEnabled } from '../utils/chatModelPolicy';
import { enrichMessagesForModel } from '../utils/enrichMessagesForModel';
import { sanitizeMessagesForModel } from '../utils/sanitizeMessagesForModel';
import { looksLikeLocalImageFindRequest } from '@/agent/localFileIntent';
import { looksLikeWebBrowseRequest } from '@/agent/webBrowseIntent';
import { shouldEnterAgentReply } from '@/agent/shouldEnterAgentReply';
import { inferDocumentExportHint, previousDocumentBody, unsupportedDocumentRequest } from '../utils/documentExportIntent';
import {
  buildOutgoingChain,
  formatVectorRagHint,
  prependImageGenCapabilitySystem,
  type VectorRagSendHint,
  type KnowledgeSendContext,
} from './outgoingChain';
import { runAgentReplyPath } from './runAgentReplyPath';
import { runStreamReplyPath } from './runStreamReplyPath';
import { runSyncReplyPath } from './runSyncReplyPath';
import type { RunModelReplyUi } from './runModelReplyTypes';
import { resolveFallbackModels } from '../agent/resolveSendModel';
import { resolveContextSoftLimitChars } from '../utils/inferContextWindow';
import { getSessionMountedRolePackIds } from './rolePackContext';

export type { RunModelReplyUi } from './runModelReplyTypes';

export async function runModelReply(
  ui: RunModelReplyUi,
  sendSessionId: string,
  historyBeforeUser: Message[],
  userMessage: Message,
  activeModel: ModelConfig
): Promise<void> {
  const runId = beginReplyRun(sendSessionId, userMessage.id);
  ui.imageGenCancelledRef.current = false;
  ui.streamCancelledByUserRef.current = false;
  const session = useChatStore.getState().sessions.find((s) => s.id === sendSessionId);
  const webState = useWebSearchStore.getState();
  const webOn = effectiveWebEnabled(session, webState.enabled);
  ui.setVectorRagStatus(null);

  let chain: Message[];
  let ragHint: VectorRagSendHint;
  let knowledge: KnowledgeSendContext | undefined;
  const exportHint = inferDocumentExportHint(userMessage.content);
  const templateBinding = userMessage.meta?.promptTemplate;
  if (unsupportedDocumentRequest(userMessage.content)) {
    resolveOrCreateAssistantBubble(ui, sendSessionId, `${Date.now()}-unsupported-format`, { modelName: activeModel.name, content: ui.t('document.unsupported') });
    ui.clearLoadingForSession(sendSessionId);
    return;
  }
  const previousBody = previousDocumentBody(userMessage.content, historyBeforeUser);
  if (exportHint && previousBody && !userMessage.files?.length) {
    const assistantId = resolveOrCreateAssistantBubble(ui, sendSessionId, `${Date.now()}-convert`, { modelName: activeModel.name, exportHint: { ...exportHint, status: 'generating' } });
    try { await fulfillDocumentArtifact({ ui, sendSessionId, assistantId, shouldCancel: () => replyRunWasCancelled(sendSessionId, runId), rawText: previousBody, userText: userMessage.content, exportHint }); }
    finally { if (!replyRunWasCancelled(sendSessionId, runId)) ui.clearLoadingForSession(sendSessionId); }
    return;
  }
  const isLocalImageFind = looksLikeLocalImageFindRequest(userMessage.content);
  const isWebBrowseTask = looksLikeWebBrowseRequest(userMessage.content);
  const hasMountedRolePack = getSessionMountedRolePackIds(sendSessionId).length > 0;
  const agentGate = shouldEnterAgentReply({
    userText: userMessage.content,
    exportDocument: Boolean(exportHint?.document),
    hasDataAttachments: [...historyBeforeUser,userMessage].filter(message=>message.role==='user').some(message=>message.files?.some(file=>/\.(xlsx|csv|tsv)$/i.test(file.name))),
    hasMountedRolePack,
  });
  /** 本机/网页 Agent 任务均跳过向量注入，避免无关 RAG 干扰工具链 */
  const skipContextInject = agentGate.enter;
  /** 链路构建失败的统一收尾：插入错误气泡 + 清 loading（id 后缀区分两个阶段） */
  const failWith = (idSuffix: string, e: unknown): void => {
    if (replyRunWasCancelled(sendSessionId, runId)) return;
    console.error(e);
    const detail = e instanceof Error ? e.message : String(e);
    /** 重新生成预置的空气泡直接复用，避免空白气泡下再挂一个错误气泡 */
    const assistantId = resolveOrCreateAssistantBubble(ui, sendSessionId, `${Date.now()}-${idSuffix}`, {
      modelName: activeModel.name,
      content: ui.t('chat.buildFailed') + detail,
    });
    ui.updateMessage(sendSessionId, assistantId, { meta: { taskError: detail } });
    ui.clearLoadingForSession(sendSessionId);
  };
  try {
    const built = await buildOutgoingChain(
      historyBeforeUser,
      userMessage,
      {
        enabled: webOn,
        provider: webState.provider,
        apiKey: webState.apiKey,
      },
      {
        skipContextInject,
        allowGlobalMemory: true,
        contextLimitChars: resolveContextSoftLimitChars(activeModel),
        sessionId: sendSessionId,
        knowledgeMode: templateBinding?.knowledgeMode,
        knowledgeRootPath: templateBinding?.knowledgeRootPath,
      }
    );
    chain = isLocalImageFind || isWebBrowseTask
      ? built.chain
      : prependImageGenCapabilitySystem(built.chain, ui.locale, useModelStore.getState().getEffectiveImageGenModel());
    ragHint = built.ragHint;
    knowledge = built.knowledge;
  } catch (e) {
    failWith('err', e);
    return;
  }

  let chainForModel: Message[];
  try {
    chainForModel = await enrichMessagesForModel(chain, ui.locale);
    if (templateBinding?.outputFormat === 'json' || templateBinding?.outputFormat === 'text') {
      chainForModel = [{
        id: `template-output-${Date.now()}`,
        role: 'system',
        content: templateBinding.outputFormat === 'json'
          ? '请只输出一个语法合法的 JSON 值，不要使用 Markdown 代码围栏，不要在 JSON 前后添加解释。除非用户明确要求，不要把多个顶层值拼成数组。'
          : '请使用纯文本回答，不使用 Markdown 标记、代码围栏或 HTML 标签。',
        timestamp: Date.now(),
        model: 'myagent-prompt-template',
      }, ...chainForModel];
    }
    if (exportHint?.document) {
      chainForModel = [
        {
          id: `doc-export-sys-${Date.now()}`,
          role: 'system',
          content:
            `用户要求生成 ${exportHint.formats?.join('、')} 文件。应用负责创建真实附件，你只需输出完整 Markdown 正文，不能伪造下载链接或声称文件已经生成。使用明确的标题、简洁的章节、规范列表和表格，不要把全文包进代码围栏。Excel/CSV 必须输出有列名的 Markdown 管道表格，CSV 只能有一张表；不要用代码代替表格。保留用户要求的数据、单位和文件名，不要编造事实。仅要求转换格式时必须完整保留原文，不得总结、删节或另写一篇。不要添加聊天式前后缀。`,
          timestamp: Date.now(),
          model: 'myagent-document-export',
        },
        ...chainForModel,
      ];
    }
  } catch (e) {
    failWith('err2', e);
    return;
  }

  if (replyRunWasCancelled(sendSessionId, runId)) return;
  ui.setVectorRagStatus(formatVectorRagHint(ragHint, ui.t));

  const plainMessages = JSON.parse(JSON.stringify(sanitizeMessagesForModel(chainForModel))) as Message[];
  const plainModel = JSON.parse(JSON.stringify(activeModel)) as ModelConfig;
  const hasImages = [...historyBeforeUser, userMessage].some((message) =>
    message.files?.some((file) => file.type.startsWith('image/'))
  );
  const fallbackModels = resolveFallbackModels({
    models: useModelStore.getState().models,
    activeModel,
    hasImages,
    privacyMode: useModelStore.getState().routingPrivacyMode,
  });
  const plainFallbackModels = JSON.parse(JSON.stringify(fallbackModels)) as ModelConfig[];

  if (
    await runAgentReplyPath({
      ui,
      sendSessionId,
      historyBeforeUser,
      userMessage,
      activeModel,
      chainForModel,
      exportHint,
      isLocalImageFind,
      isWebBrowseTask,
      runId,
    })
  ) {
    return;
  }
  if (replyRunWasCancelled(sendSessionId, runId)) return;

  if (
    runStreamReplyPath({
      ui,
      sendSessionId,
      historyBeforeUser,
      userMessage,
      activeModel,
      plainMessages,
      plainModel,
      fallbackModels: plainFallbackModels,
      knowledge,
      exportHint,
      runId,
    })
  ) {
    return;
  }

  await runSyncReplyPath({
    ui,
    sendSessionId,
    historyBeforeUser,
    userMessage,
    activeModel,
    plainMessages,
    plainModel,
    fallbackModels: plainFallbackModels,
    knowledge,
    exportHint,
    runId,
  });
}
