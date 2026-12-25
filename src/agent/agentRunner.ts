import { executeDurableToolBatch } from './tools/durableTools';
import { createAgentLoopGuard } from './loopGuard';
import { sessionTask, saveSessionCheckpoint } from '../features/runtime/taskBridge';
import { availableNativeTools, nativeCallToAgentCall, setMcpToolDescriptions } from './toolRegistry';
import { resolveSessionProjectContext } from '../features/personal/context';
import { refreshRuntimeContext } from '../utils/runtimeContext';
import type { Locale } from '../i18n/types';
import type { FileInfo, Message, ModelConfig } from '../types';
import {
  assertAgentNotCancelled,
  buildAgentExhaustedDisplay,
  buildUserTaskAnchor,
  listConnectedMcpToolDescriptions,
  runAutoImageSearch,
  runAutoSearch,
  toolResultMessage,
} from './agentRunnerHelpers';
import { useKnowledgeStore } from '../store/knowledgeStore';
import { useSettingStore } from '../store/settingStore';
import {
  executeWebBrowseIntent,
  executeWebPageDescribe,
  buildWebBrowseMissingUrlMessage,
  extractUrlFromUserText,
  isSimpleWebBrowseOnly,
  needsWebAgentWorkflow,
  parseWebBrowseIntent,
  resolveWebBrowseOpenUrl,
  userWantsWebFirstImage,
  userWantsWebPageDescription,
  looksLikeWebBrowseRequest,
} from './webBrowseIntent';
import {
  agentBrowserOpen,
  agentBrowserExtractFirstImage,
  materializeWebImageAttachment,
  BAIDU_FIRST_IMAGE_EXTRACT_SIG,
  acquireAgentBrowserLock,
  releaseAgentBrowserLock,
  isAgentCancelledError,
  AGENT_CANCELLED_CODE,
} from './browser/agentBrowserController';
import { useAgentBrowserStore } from '../store/agentBrowserStore';
import { buildAgentCapabilitySystem } from './systemPrompts';
import { detectCrossPackSynergy, formatCrossPackSynergyDirective } from './crossPackSynergy';
import { callModelAgentRound } from './callModelAgentRound';
import {
  answerDriftsFromUserTopic,
  answerLooksLikeCommentary,
  buildAgentChainMessages,
  buildEmptyLocalSearchFallbackDisplay,
  extractLocalSearchQuery,
  looksLikeLocalFileAgentRequest,
  looksLikeLocalImageFindRequest,
  modelDefersLocalFileWorkToUser,
  userRequestsExcerpt,
} from './localFileIntent';
import {
  extractAgentLocalToolCalls,
  stripAgentLocalToolArtifacts,
  toolCallSignature,
} from './parseAgentTools';
import type { AgentLocalToolContext } from './tools/localTools';

const MAX_AGENT_ROUNDS = 10;

export type AgentLoopResult = {
  handled: boolean;
  displayText?: string;
  reasoning?: string;
  exportFiles?: FileInfo[];
  privacyProtectedCount?: number;
};

export type RunAgentLoopArgs = {
  chatSessionId: string;
  chainMessages: Message[];
  model: ModelConfig;
  userText: string;
  locale: Locale;
  /** 已挂载职业包的精简指令与动态 QuickJS 执行契约（防止 skipContextInject 丢弃专业能力） */
  rolePackSystemPrompt?: string;
  /** 已挂载且已授权的职业包 ID 列表 */
  mountedPackIds?: readonly string[];
  /** 流式思维片段（模型 reasoning 通道；不含检索状态文案） */
  onThinkingDelta?: (chunk: string) => void;
  /** 模型开始输出 content 流（用于延迟展示思考 UI） */
  onContentDelta?: (chunk: string) => void;
  /** 最终自然语言回复就绪（供 ChatWindow 写入正文 + 驱动点阵 replying） */
  onReplyContent?: (text: string) => void;
  /** 用户点停止时返回 true，贯穿工具轮次 */
  shouldCancel?: () => boolean;
};

export async function runAgentLoop(args: RunAgentLoopArgs): Promise<AgentLoopResult> {
  const browserEnabled = useSettingStore.getState().agentBrowserEnabled;
  const localEnabled = useSettingStore.getState().agentLocalToolsEnabled;
  let browserLocked = false;
  let browserLockToken = 0;

  const cancelledResult = (): AgentLoopResult => {
    const msg =
      args.locale === 'en' ? '(Generation stopped)' : '（已停止生成）';
    args.onReplyContent?.(msg);
    return { handled: true, displayText: msg };
  };

  try {
    assertAgentNotCancelled(args.shouldCancel);

  if (userWantsWebPageDescription(args.userText)) {
    if (!browserEnabled) {
      const msg =
        args.locale === 'en'
          ? 'Enable “In-chat browser” in Settings → Agent to open and describe web pages inside the app.'
          : '请先在设置 → Agent 中开启「对话内嵌浏览」，才能打开并介绍网页。';
      args.onReplyContent?.(msg);
      return { handled: true, displayText: msg };
    }
    const lock = acquireAgentBrowserLock(args.chatSessionId);
    if (!lock.ok) {
      args.onReplyContent?.(lock.error);
      return { handled: true, displayText: lock.error };
    }
    browserLocked = true;
    browserLockToken = lock.token;
    const url = extractUrlFromUserText(args.userText);
    if (!url) {
      const msg = buildWebBrowseMissingUrlMessage(args.locale);
      args.onReplyContent?.(msg);
      return { handled: true, displayText: msg };
    }
    assertAgentNotCancelled(args.shouldCancel);
    const described = await executeWebPageDescribe(
      url,
      args.userText,
      args.model,
      args.locale,
      {
        onThinkingDelta: args.onThinkingDelta,
        onContentDelta: args.onContentDelta,
        onReplyContent: args.onReplyContent,
        shouldCancel: args.shouldCancel,
      }
    );
    if (described.ok) {
      args.onReplyContent?.(described.message);
      return {
        handled: true,
        displayText: described.message,
        reasoning: described.reasoning,
      };
    }
    if (described.error === AGENT_CANCELLED_CODE || args.shouldCancel?.()) {
      return cancelledResult();
    }
    args.onReplyContent?.(described.error);
    return { handled: true, displayText: described.error };
  }

  const webIntent = parseWebBrowseIntent(args.userText);
  if (webIntent && isSimpleWebBrowseOnly(args.userText, webIntent)) {
    if (!browserEnabled) {
      const msg =
        args.locale === 'en'
          ? 'Enable “In-chat browser” in Settings → Agent to open web pages inside the app.'
          : '请先在设置 → Agent 中开启「对话内嵌浏览」。';
      args.onReplyContent?.(msg);
      return { handled: true, displayText: msg };
    }
    const lock = acquireAgentBrowserLock(args.chatSessionId);
    if (!lock.ok) {
      args.onReplyContent?.(lock.error);
      return { handled: true, displayText: lock.error };
    }
    browserLocked = true;
    browserLockToken = lock.token;
    assertAgentNotCancelled(args.shouldCancel);
    const webOut = await executeWebBrowseIntent(webIntent, args.locale, args.userText, {
      shouldCancel: args.shouldCancel,
    });
    if (webOut.ok) {
      args.onReplyContent?.(webOut.message);
      return { handled: true, displayText: webOut.message };
    }
    if (webOut.error === AGENT_CANCELLED_CODE || args.shouldCancel?.()) {
      return cancelledResult();
    }
    args.onReplyContent?.(webOut.error);
    return { handled: true, displayText: webOut.error };
  }

  const needsBrowser =
    browserEnabled &&
    (looksLikeWebBrowseRequest(args.userText) || needsWebAgentWorkflow(args.userText));
  if (needsBrowser) {
    const lock = acquireAgentBrowserLock(args.chatSessionId);
    if (!lock.ok) {
      args.onReplyContent?.(lock.error);
      return { handled: true, displayText: lock.error };
    }
    browserLocked = true;
    browserLockToken = lock.token;
  }

  const workspaceRoot = resolveSessionProjectContext(args.chatSessionId).rootPath.trim();
  const deniedPaths = useSettingStore.getState().agentDeniedPaths;
  const attachmentPaths=args.chainMessages.filter(m=>m.role==='user').flatMap(m=>(m.files||[]).map(file=>file.path)).filter(Boolean);
  const toolCtx: AgentLocalToolContext = {
    deniedPaths,
    workspaceRoot,
    attachmentPaths,
    shouldCancel: args.shouldCancel,
    sessionId: args.chatSessionId,
    acquireBrowserLock: () => {
      if (browserLocked) return null;
      const lock = acquireAgentBrowserLock(args.chatSessionId);
      if (!lock.ok) return lock.error;
      browserLocked = true;
      browserLockToken = lock.token;
      return null;
    },
  };
  const embed = useKnowledgeStore.getState().getEmbedConfigForIpc();
  const agentSystem: Message = {
    id: `agent-sys-${Date.now()}`,
    role: 'system',
    content: buildAgentCapabilitySystem(args.locale, workspaceRoot, '~', {
      localEnabled,
      browserEnabled,
    }) + '\n确定性数据计算必须调用 data_calculate，使用真实Excel/CSV来源路径，禁止心算或编造汇总。原生工具不可用时使用 JSON {myagent_tool:"data_calculate",path,sheet,range,steps:[{op:"group",by:["分组列"],aggregates:[{column:"数值列",function:"sum",as:"汇总"}]}],chart:{type:"bar",x:"分组列",y:"汇总"}}；支持filter/select/dedupe/group/yoy，不要对同一内容重复计算。',
    timestamp: Date.now(),
    model: 'agent-capability',
  };

  const synergyPlan = args.mountedPackIds?.length
    ? detectCrossPackSynergy(args.userText, args.mountedPackIds)
    : null;
  let messages: Message[] = [
    agentSystem,
    ...(args.rolePackSystemPrompt?.trim()
      ? [{
          id: `agent-role-pack-${Date.now()}`,
          role: 'system' as const,
          content: args.rolePackSystemPrompt.trim(),
          timestamp: Date.now(),
          model: args.mountedPackIds?.length ? `role-pack:${args.mountedPackIds.join(',')}` : 'role-pack',
        }]
      : []),
    ...(synergyPlan
      ? [{
          id: `agent-synergy-${Date.now()}`,
          role: 'system' as const,
          content: formatCrossPackSynergyDirective(synergyPlan),
          timestamp: Date.now(),
          model: `synergy:${synergyPlan.id}`,
        }]
      : []),
    buildUserTaskAnchor(args.userText, args.locale),
    ...buildAgentChainMessages(args.chainMessages, {
      id: `agent-user-${Date.now()}`,
      role: 'user',
      content: args.userText,
      timestamp: Date.now(),
      model: args.model.name,
    }),
  ];

  const saved=sessionTask(args.chatSessionId)?.checkpoint?.agentState as {messages?:Message[];executed?:Array<[string,string]>;exportFiles?:FileInfo[];attachFiles?:FileInfo[]}|undefined;
  if(saved?.messages?.length)messages=refreshRuntimeContext(saved.messages,messages);
  const executedTools = new Map<string, string>(saved?.executed||[]);
  let duplicateOnlyRounds = 0;
  let collectedExportFiles: FileInfo[] = saved?.exportFiles||[];
  let collectedAttachFiles: FileInfo[] = saved?.attachFiles||[];
  let lastReasoning = '';
  let autoSearchDone = false;
  let autoSearchEmpty = false;
  let autoSearchQuery = '';
  let didReadSource = false;
  let webWrapNudged = false;
  /** 从检查点恢复时预取结果已在 messages 中，不再重复执行与追加 */
  const restored = Boolean(saved?.messages?.length);

  if (!restored && webIntent && needsWebAgentWorkflow(args.userText) && browserEnabled) {
    const openUrl = resolveWebBrowseOpenUrl(webIntent, args.userText);
    const opened = await agentBrowserOpen(openUrl, {
      revealPanel: true,
      shouldCancel: args.shouldCancel,
    });
    useAgentBrowserStore.getState().reveal();
    if (!opened.ok) {
      if (opened.error === AGENT_CANCELLED_CODE || args.shouldCancel?.()) {
        return cancelledResult();
      }
      const failMsg =
        args.locale === 'en'
          ? `Could not open the page: ${opened.error}`
          : `无法打开网页：${opened.error}`;
      args.onReplyContent?.(failMsg);
      return { handled: true, displayText: failMsg };
    }

    const prefetchBody = `已在对话区下方打开：${opened.title || openUrl}\nURL：${openUrl}`;
    executedTools.set(
      toolCallSignature({ tool: 'web_open', url: openUrl, raw: '' }),
      prefetchBody
    );

    let imagePrefetchNote = '';
    if (userWantsWebFirstImage(args.userText)) {
      const extracted = await agentBrowserExtractFirstImage({ shouldCancel: args.shouldCancel });
      if (!extracted.ok && (extracted.error === AGENT_CANCELLED_CODE || args.shouldCancel?.())) {
        return cancelledResult();
      }
      if (extracted.ok) {
        const extractBody = `已提取第一张图片：${extracted.url}\n来源页：${extracted.pageUrl || openUrl}`;
        executedTools.set(BAIDU_FIRST_IMAGE_EXTRACT_SIG, extractBody);
        const baseName =
          webIntent.kind === 'baidu_search' || webIntent.kind === 'google_search'
            ? webIntent.query
            : 'web-image';
        const saved = await materializeWebImageAttachment({
          imageUrl: extracted.url,
          pageUrl: extracted.pageUrl || openUrl,
          fileName: `${baseName}-1`,
          shouldCancel: args.shouldCancel,
        });
        if (!saved.ok && (saved.error === AGENT_CANCELLED_CODE || args.shouldCancel?.())) {
          return cancelledResult();
        }
        if (saved.ok) {
          collectedAttachFiles.push(saved.file);
          didReadSource = true;
          imagePrefetchNote =
            args.locale === 'en'
              ? `\n\n[System extracted the first image]\n${extracted.url}\nImage is attached to the reply. Tell the user briefly; do NOT claim no images were found. Do NOT call web_eval/web_open again for the same image.`
              : `\n\n【系统已自动提取第一张图片并加入附件】\n${extracted.url}\n请用一句话告知用户（图片在下方面板与附件中）；禁止再说「未找到图片」；禁止再次 web_eval/web_open 取同一张图。`;
        } else {
          imagePrefetchNote =
            args.locale === 'en'
              ? `\n\n[System extracted image URL but failed to save locally: ${saved.error}]\nURL: ${extracted.url}`
              : `\n\n【系统已提取图片 URL，但落盘失败】${saved.error}\nURL：${extracted.url}`;
        }
      } else {
        imagePrefetchNote =
          args.locale === 'en'
            ? `\n\n[System could not auto-extract an image: ${extracted.error}]`
            : `\n\n【系统未能自动提取图片】${extracted.error}`;
      }
    }

    messages = [
      ...messages,
      {
        id: `agent-web-prefetch-${Date.now()}`,
        role: 'system',
        content:
          (args.locale === 'en'
            ? `[System already web_opened — panel visible below; do NOT open the same URL again]\nURL: ${openUrl}\n\nUse web_read/web_eval only if still needed, then answer in plain language. Task: ${args.userText}`
            : `【系统已 web_open，下方面板已显示；禁止再次打开同一 URL】\n${openUrl}\n\n仅在必要时 web_read/web_eval，然后必须用自然语言完成：${args.userText}`) +
          imagePrefetchNote,
        timestamp: Date.now(),
        model: 'agent-web-prefetch',
      },
    ];
  }

  if (restored) {
    autoSearchDone = true;
  } else if (looksLikeLocalImageFindRequest(args.userText) && !looksLikeWebBrowseRequest(args.userText)) {
    /* 本机工具关闭时不做预取 */
    if (localEnabled) {
      const imgPrefetch = await runAutoImageSearch(args.userText, toolCtx, args.locale);
      if (imgPrefetch) {
        messages = [...messages, imgPrefetch.message];
        collectedAttachFiles = imgPrefetch.files;
        autoSearchDone = true;
        autoSearchEmpty = imgPrefetch.empty;
        autoSearchQuery = extractLocalSearchQuery(args.userText);
      }
    }
  } else if (!looksLikeWebBrowseRequest(args.userText) && localEnabled) {
    const prefetch = await runAutoSearch(args.userText, toolCtx, embed, args.locale);
    if (prefetch) {
      messages = [...messages, prefetch.message];
      autoSearchDone = true;
      autoSearchEmpty = prefetch.empty;
      autoSearchQuery = extractLocalSearchQuery(args.userText);
    }
  }

  if(typeof window.electron.runtimeGetState==='function'){
    const descriptions=await listConnectedMcpToolDescriptions(args.shouldCancel).catch((error)=>{if(isAgentCancelledError(error))throw error;console.warn('[Agent MCP tools]',error instanceof Error?error.message:String(error));return [] as string[];});
    setMcpToolDescriptions(descriptions.join('\n'));
    if(descriptions.length)messages.unshift({id:'mcp-tools',role:'system',content:'可用外部工具：\n'+descriptions.join('\n')+'\n使用 mcp_call 原生工具，或输出 {myagent_tool:"mcp_call",connectionId,name,args}。数据计算用 {myagent_tool:"data_calculate",path,sheet,steps,chart}。工具声明并不授权写入，应用会请求单次批准。',timestamp:Date.now(),model:'agent-capability'});
  }
  const loopGuard = createAgentLoopGuard();
  let maxPrivacyProtectedCount = 0;
  for (let round = 0; round < MAX_AGENT_ROUNDS; round++) {
    assertAgentNotCancelled(args.shouldCancel);
    const response = await callModelAgentRound(messages, args.model, args.locale, {
      onThinkingDelta: args.onThinkingDelta,
      shouldCancel: args.shouldCancel,
      tools: availableNativeTools(),
    });
    if (response.privacyProtectedCount && response.privacyProtectedCount > maxPrivacyProtectedCount) {
      maxPrivacyProtectedCount = response.privacyProtectedCount;
    }
    const content = String(response.content ?? '').trim();
    const reasoningIn = response.reasoning?.trim() ?? '';
    if (reasoningIn) {
      lastReasoning = lastReasoning ? `${lastReasoning}\n\n${reasoningIn}` : reasoningIn;
    }

    let toolCalls;
    try { toolCalls = response.toolCalls?.length ? response.toolCalls.map(nativeCallToAgentCall) : extractAgentLocalToolCalls(content); }
    catch(error) {
      if(!response.toolCalls?.length)throw error;
      const text=error instanceof Error?error.message:String(error);
      messages=[...messages,{id:`agent-invalid-${round}`,role:'assistant',content,nativeToolCalls:response.toolCalls,nativeAssistantBlocks:response.assistantBlocks,timestamp:Date.now(),model:args.model.name},{id:`agent-invalid-result-${round}`,role:'system',content:`工具参数无效：${text}。请修正参数再试。`,nativeToolResults:response.toolCalls.map(call=>({id:call.id,content:text,isError:true})),timestamp:Date.now(),model:'agent-tool'}];
      continue;
    }
    if (!toolCalls.length) {
      const isWebTask = looksLikeWebBrowseRequest(args.userText);
      const shouldRetryWithSearch =
        !isWebTask &&
        looksLikeLocalFileAgentRequest(args.userText) &&
        !looksLikeLocalImageFindRequest(args.userText) &&
        (modelDefersLocalFileWorkToUser(content, args.userText) || !autoSearchDone) &&
        round < MAX_AGENT_ROUNDS - 1;

      if (shouldRetryWithSearch) {
        const nextMessages: Message[] = [...messages];
        if (content) {
          nextMessages.push({
            id: `agent-asst-${Date.now()}-${round}`,
            role: 'assistant',
            content,
            ...(reasoningIn ? { reasoning: reasoningIn } : {}),
            timestamp: Date.now(),
            model: args.model.name,
          });
        }
        if (!autoSearchDone) {
          const autoMsg = await runAutoSearch(args.userText, toolCtx, embed, args.locale);
          if (autoMsg) {
            nextMessages.push(autoMsg.message);
            autoSearchDone = true;
            autoSearchEmpty = autoMsg.empty;
            autoSearchQuery = extractLocalSearchQuery(args.userText);
          }
        }
        nextMessages.push({
          id: `agent-nudge-${Date.now()}`,
          role: 'system',
          content:
            args.locale === 'en'
              ? 'Use the search results above. Do not ask the user for document names. Summarize or call local_read if needed.'
              : '请基于上方检索结果直接回答；若需读正文可输出 local_read JSON，勿再向用户索要文档名。',
          timestamp: Date.now(),
          model: 'agent-nudge',
        });
        messages = nextMessages;
        continue;
      }

      let displayText = stripAgentLocalToolArtifacts(content);
      const isExcerptTask = userRequestsExcerpt(args.userText);
      /** 摘录场景下用户要的就是原文片段，对回答是否复述主题词不再苛求；只要求曾经 local_read 过 */
      const drifted = !isExcerptTask && answerDriftsFromUserTopic(displayText, args.userText);
      const excerptWithoutRead = isExcerptTask && !didReadSource;
      /** 摘录已经读过原文，但回答夹带评价/建议/总结——越权点评，需纠正 */
      const excerptCommentary =
        isExcerptTask && didReadSource && answerLooksLikeCommentary(displayText);

      if ((drifted || excerptWithoutRead || excerptCommentary) && round < MAX_AGENT_ROUNDS - 1) {
        const nextMessages: Message[] = [...messages];
        if (content) {
          nextMessages.push({
            id: `agent-asst-drift-${Date.now()}-${round}`,
            role: 'assistant',
            content,
            ...(reasoningIn ? { reasoning: reasoningIn } : {}),
            timestamp: Date.now(),
            model: args.model.name,
          });
        }
        let nudgeContent: string;
        if (args.locale === 'en') {
          if (excerptCommentary) {
            nudgeContent =
              'STOP commentary. The user asked for ONE original sentence from the file. ' +
              'Output ONLY that raw sentence — no evaluation, no suggestion, no improvement, no summary, no preface, no quotes.';
          } else if (drifted) {
            nudgeContent =
              'Your answer drifted from the user topic. Ignore unrelated chat history. Use local_read on a matching file, then excerpt ≤30 chars from that file only.';
          } else {
            nudgeContent =
              'User asked for an excerpt but you have not called local_read yet. Output local_read JSON first.';
          }
        } else {
          if (excerptCommentary) {
            nudgeContent =
              '禁止评论。用户只要求"从文章里挑一句原文"，请只输出那一句原文，**不要**评价、建议、改进、总结、解释、加引号、加前缀。整条回答应是一句原文，不超过用户指定的字数。';
          } else if (drifted) {
            nudgeContent =
              '回答偏离用户主题，勿续写会话中的无关内容。请对检索命中的文件 local_read，再摘录不超过 30 字的原文。';
          } else {
            nudgeContent = '用户要求摘录，但你尚未 local_read 读文件。请先输出 local_read JSON 读取文件正文。';
          }
        }
        nextMessages.push({
          id: `agent-drift-nudge-${Date.now()}`,
          role: 'system',
          content: nudgeContent,
          timestamp: Date.now(),
          model: 'agent-drift-nudge',
        });
        messages = nextMessages;
        continue;
      }

      if (
        (!isWebTask &&
          autoSearchDone &&
          autoSearchEmpty &&
          !didReadSource &&
          looksLikeLocalFileAgentRequest(args.userText)) ||
        drifted ||
        excerptWithoutRead
      ) {
        displayText = buildEmptyLocalSearchFallbackDisplay(
          autoSearchQuery || extractLocalSearchQuery(args.userText),
          args.locale
        );
      }
      if (displayText) args.onReplyContent?.(displayText);
      const allFiles = [...collectedExportFiles, ...collectedAttachFiles];
      return {
        handled: true,
        displayText: displayText || content,
        reasoning: lastReasoning || undefined,
        exportFiles: allFiles.length ? allFiles : undefined,
        ...(maxPrivacyProtectedCount > 0 ? { privacyProtectedCount: maxPrivacyProtectedCount } : {}),
      };
    }

    const assistantMsg: Message = {
      ...(response.toolCalls?.length ? { nativeToolCalls: response.toolCalls, nativeAssistantBlocks: response.assistantBlocks } : {}),
      id: `agent-asst-${Date.now()}-${round}`,
      role: 'assistant',
      content,
      ...(reasoningIn ? { reasoning: reasoningIn } : {}),
      timestamp: Date.now(),
      model: args.model.name,
    };
    messages = [...messages, assistantMsg];

    assertAgentNotCancelled(args.shouldCancel);
    const guardBlocks = toolCalls
      .map((t) => ({ tool: t.tool, decision: loopGuard.checkBeforeCall(t.tool, toolCallSignature(t)) }))
      .filter((x) => !x.decision.allowed);
    if (guardBlocks.length > 0 && guardBlocks.some((b) => b.decision.reason === 'circuit-open' || b.decision.reason === 'oscillation-loop')) {
      const guidance = guardBlocks.map((b) => b.decision.guidance).filter(Boolean).join('\n');
      messages = [
        ...messages,
        {
          id: `agent-loop-guard-${Date.now()}-${round}`,
          role: 'system',
          content: guidance || '检测到工具调用异常循环或连续失败，已熔断，请直接基于现有信息作答。',
          timestamp: Date.now(),
          model: 'agent-capability',
        },
      ];
      continue;
    }
    const { resultText, exportFiles, attachFiles, skippedDuplicate, outcomes } =
      await executeDurableToolBatch(args.chatSessionId,toolCalls,toolCtx,embed,executedTools);
    toolCalls.forEach((t, idx) => {
      loopGuard.recordOutcome(t.tool, toolCallSignature(t), !outcomes?.[idx]?.isError);
    });
    assertAgentNotCancelled(args.shouldCancel);
    if (toolCalls.some((t) => t.tool === 'local_read' || t.tool === 'web_read')) {
      didReadSource = true;
    }
    if (
      toolCalls.some(
        (t) =>
          t.tool === 'web_eval' &&
          (toolCallSignature(t) === BAIDU_FIRST_IMAGE_EXTRACT_SIG ||
            /data-imgurl|first.?image|imgitem|naturalWidth/i.test(t.js))
      )
    ) {
      didReadSource = true;
    }
    collectedExportFiles = [...collectedExportFiles, ...exportFiles];
    collectedAttachFiles = [...collectedAttachFiles, ...attachFiles];
    const resultMessage = toolResultMessage(toolCalls.map((t) => t.tool).join(','), resultText);
    if (response.toolCalls?.length) resultMessage.nativeToolResults = response.toolCalls.map((call, index) => {
      const outcome = outcomes?.[index];
      return outcome
        ? { id: call.id, content: outcome.text, ...(outcome.isError ? { isError: true } : {}) }
        : { id: call.id, content: args.locale === 'en' ? 'Not executed: the operation was stopped.' : '未执行：操作已停止。', isError: true };
    });
    messages = [...messages, resultMessage];
    await saveSessionCheckpoint(args.chatSessionId,{agentState:{messages,executed:[...executedTools.entries()],exportFiles:collectedExportFiles,attachFiles:collectedAttachFiles}});

    if (skippedDuplicate > 0 && skippedDuplicate === toolCalls.length) {
      duplicateOnlyRounds += 1;
      messages = [
        ...messages,
        {
          id: `agent-dup-nudge-${Date.now()}-${round}`,
          role: 'system',
          content:
            args.locale === 'en'
              ? 'You repeated identical tool calls; nothing new was executed. Answer the user in plain language now — no more tool JSON.'
              : '你重复调用了相同工具，未产生新结果。请立即用自然语言回答用户，禁止再输出工具 JSON。',
          timestamp: Date.now(),
          model: 'agent-dup-nudge',
        },
      ];
      if (duplicateOnlyRounds >= 2) {
        const displayText = buildAgentExhaustedDisplay(executedTools, args.locale);
        args.onReplyContent?.(displayText);
        const allFiles = [...collectedExportFiles, ...collectedAttachFiles];
        return {
          handled: true,
          displayText,
          reasoning: lastReasoning || undefined,
          exportFiles: allFiles.length ? allFiles : undefined,
          ...(maxPrivacyProtectedCount > 0 ? { privacyProtectedCount: maxPrivacyProtectedCount } : {}),
        };
      }
      continue;
    }
    duplicateOnlyRounds = 0;

    if (didReadSource && needsWebAgentWorkflow(args.userText) && !webWrapNudged) {
      webWrapNudged = true;
      messages = [
        ...messages,
        {
          id: `agent-web-wrap-${Date.now()}`,
          role: 'system',
          content:
            args.locale === 'en'
              ? 'Page content is already in tool results above. Output your final answer to the user in plain language only (no tool JSON).'
              : '页面内容已在上方工具结果中。请仅用自然语言输出给用户的最终回答（不要工具 JSON）。',
          timestamp: Date.now(),
          model: 'agent-web-wrap',
        },
      ];
    }
  }

  const allFiles = [...collectedExportFiles, ...collectedAttachFiles];
  const displayText = buildAgentExhaustedDisplay(executedTools, args.locale);
  args.onReplyContent?.(displayText);
  return {
    handled: true,
    displayText,
    reasoning: lastReasoning || undefined,
    exportFiles: allFiles.length ? allFiles : undefined,
    ...(maxPrivacyProtectedCount > 0 ? { privacyProtectedCount: maxPrivacyProtectedCount } : {}),
  };
  } catch (e) {
    if (isAgentCancelledError(e)) return cancelledResult();
    throw e;
  } finally {
    if (browserLocked) releaseAgentBrowserLock(args.chatSessionId, browserLockToken);
  }
}
