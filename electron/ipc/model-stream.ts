import { completionWasTruncated } from '../../src/utils/completionStatus';
import { ipcMain, WebContents } from 'electron';
import axios, { type AxiosError } from 'axios';
import { ModelConfig, Message } from '../../src/types';
import { mapModelCallError } from '../../src/utils/modelErrors';
import {
  buildAnthropicAuthHeaders,
  buildAnthropicThinkingParams,
  looksLikeMiniMaxChat,
  resolveAnthropicMessagesUrl,
  resolveChatApiMode,
} from '../../src/utils/chatApiMode';
import {
  errorIndicatesImageUnsupported,
  formatAnthropicMessages,
  formatOpenAIMultimodal,
  formatOpenAITextOnly,
  isZhipuEndpoint,
  messagesHaveImageFiles,
  resolveOpenAiCompatibleBaseUrl,
  buildThinkingParams,
} from './openai-adapters';
import {
  canFallbackAnthropicToOpenAi,
  thinkingFallbackCacheKey,
  withAnthropicThinkingFallback,
  withOpenAiCompatibleFallbacks,
} from './openai-chat-retry';
import { modelKeepAliveConfig } from '../utils/httpKeepAlive';
import { StreamingDeltaSplitter } from '../utils/streamChatCompletionDelta';
import { consumeSseLines } from '../utils/sseStreamCompletion';
import {
  MODEL_STREAM_FIRST_EVENT_TIMEOUT_MS,
  MODEL_STREAM_IDLE_TIMEOUT_MS,
  MODEL_STREAM_TIMEOUT_MS,
} from '../constants/timeouts';
import { canRetrySameModelOnce, evaluateFallbackPolicy } from '../../src/features/routing/fallbackPolicy';
import { rootLogger } from '../utils/logger';
import {
  beginModelExecution,
  executionErrorKind,
  finishModelExecution,
  markModelExecutionFirstContent,
} from '../utils/modelExecutionLedger';
import { PrivacyVault, shouldApplyPrivacyGateway } from '../utils/privacyGateway';

/** 键为 `${webContents.id}:${streamId}`；未带 streamId 的旧调用方共用 `legacy` 槽位，新流会顶替旧流 */
const abortByStream = new Map<string, AbortController>();
const abortSourceByController = new WeakMap<AbortController, string>();
const LEGACY_STREAM_ID = 'legacy';

/** 事件末尾附带 streamId，渲染端据此把同一窗口内的多条并行流分开 */
type StreamTarget = {
  wc: WebContents;
  streamId: string;
  onContent?: () => void;
  onReasoning?: () => void;
  transformContent?: (chunk: string) => string;
  transformReasoning?: (chunk: string) => string;
};

function sendDelta(out: StreamTarget, text: string) {
  if (!text) return;
  const emitted = out.transformContent ? out.transformContent(text) : text;
  if (!emitted) return;
  out.onContent?.();
  out.wc.send('model-stream-delta', emitted, out.streamId);
}

function sendThinkingDelta(out: StreamTarget, text: string) {
  if (!text) return;
  const emitted = out.transformReasoning ? out.transformReasoning(text) : text;
  if (!emitted) return;
  out.onReasoning?.();
  out.wc.send('model-stream-thinking-delta', emitted, out.streamId);
}

function sendEnd(out: StreamTarget) {
  out.wc.send('model-stream-end', out.streamId);
}

function sendErr(out: StreamTarget, message: string) {
  out.wc.send('model-stream-error', message, out.streamId);
}

/** 文档输出已报截断：渲染端随即结束订阅，主进程也须停止读流 */
class DocumentLimitReached extends Error {}

function reportDocumentLimit(out: StreamTarget, messages: Message[], raw: string) {
  if (!messages.some(m => m.role === 'system' && m.model === 'myagent-document-export')) return;
  let truncated = false;
  try {
    truncated = completionWasTruncated(JSON.parse(raw));
  } catch { /* Ignore non-JSON SSE markers. */ }
  if (!truncated) return;
  sendErr(out, '模型达到输出长度上限，正文尚未完整生成。已保留部分内容；请增加模型输出长度或分章节生成后重试。');
  throw new DocumentLimitReached();
}

/** 长文/推理模型可能持续输出超过 5 分钟；总时长放宽，卡死由空闲超时兜底 */
const STREAM_MAX_DURATION_MS = Math.max(MODEL_STREAM_TIMEOUT_MS, 15 * 60_000);

/** 首包之后若连续无数据，主动销毁流，让 consumeSseLines 以超时错误结束 */
function watchStreamIdle(stream: { on: (ev: 'data', fn: () => void) => void; destroy?: (err?: Error) => void }): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  const arm = () => {
    if (stopped) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      const error = new Error('MODEL_STREAM_IDLE_TIMEOUT') as Error & { code?: string };
      error.code = 'ETIMEDOUT';
      stream.destroy?.(error);
    }, MODEL_STREAM_IDLE_TIMEOUT_MS);
  };
  stream.on('data', arm);
  arm();
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
  };
}

/** 通用 Anthropic Messages 流式（Claude / MiniMax / 兼容网关） */
async function streamAnthropicMessages(opts: {
  wc: StreamTarget;
  ac: AbortController;
  config: ModelConfig;
  temperature: number | undefined;
  messages: Message[];
}): Promise<{ usage?: unknown; truncated?: boolean; finishReason?: string }> {
  const { wc, ac, config, temperature, messages } = opts;
  const { apiUrl, apiKey, modelName, maxTokens, provider } = config;
  const url = resolveAnthropicMessagesUrl(apiUrl);
  const isMiniMax = looksLikeMiniMaxChat(apiUrl, modelName);
  const { system, messages: anthropicMessages } = formatAnthropicMessages(messages, {
    includeAssistantThinking: isMiniMax,
  });
  const headers = buildAnthropicAuthHeaders({ apiKey, provider, apiUrl });
  const thinking = buildAnthropicThinkingParams({
    apiUrl,
    modelName,
    provider,
    maxTokens,
  });

  const postStream = (thinkingParams: { thinking?: Record<string, unknown> }) => {
    const body: Record<string, unknown> = {
      model: modelName,
      max_tokens: Math.max(1, maxTokens || 4096),
      stream: true,
      ...thinkingParams,
      messages: anthropicMessages,
      ...(system ? { system } : {}),
      ...(temperature !== undefined ? { temperature } : {}),
    };
    return axios.post(url, body, {
      ...modelKeepAliveConfig,
      headers,
      responseType: 'stream',
      timeout: MODEL_STREAM_IDLE_TIMEOUT_MS,
      signal: ac.signal,
      validateStatus: (s) => s >= 200 && s < 300,
    });
  };

  const response = await withAnthropicThinkingFallback({
    thinkingParams: thinking,
    cacheKey: thinkingFallbackCacheKey(apiUrl, modelName),
    request: postStream,
    onFallback: () => {
      if (process.env.MYAGENT_DEBUG) {
        console.warn('[model-stream] Anthropic 思考参数被拒绝，已改为标准 Messages 请求重试', {
          modelName,
        });
      }
    },
  });

  const stream = response.data as NodeJS.ReadableStream & {
    on: (ev: 'data' | 'end' | 'error', fn: (x?: string | Buffer | Error) => void) => void;
  };

  let usage: unknown;
  let truncated = false;
  let finishReason: string | undefined;
  const handleSseLine = (line: string) => {
    const trimmed = line.replace(/\r$/, '').trim();
    if (!trimmed.startsWith('data:')) return;
    const raw = trimmed.slice(5).trim();
    if (!raw || raw === '[DONE]') return;
    let j: {
      type?: string;
      delta?: { type?: string; thinking?: string; text?: string; stop_reason?: string };
      content_block?: { type?: string; text?: string; thinking?: string };
      usage?: unknown;
      message?: { usage?: unknown; stop_reason?: string };
    };
    try {
      j = JSON.parse(raw) as typeof j;
    } catch {
      return;
    }
    reportDocumentLimit(wc, messages, raw);
    if (j.usage) usage = j.usage;
    if (j.message?.usage) usage = j.message.usage;
    if (completionWasTruncated(j)) truncated = true;
    const stopReason = j.delta?.stop_reason ?? j.message?.stop_reason;
    if (typeof stopReason === 'string' && stopReason) finishReason = stopReason;
    if (j.type === 'content_block_start' && j.content_block) {
      if (j.content_block.type === 'text' && typeof j.content_block.text === 'string' && j.content_block.text) {
        sendDelta(wc, j.content_block.text);
      } else if (j.content_block.type === 'thinking' && typeof j.content_block.thinking === 'string' && j.content_block.thinking) {
        sendThinkingDelta(wc, j.content_block.thinking);
      }
      return;
    }
    if (j.type !== 'content_block_delta' || !j.delta) return;
    const dt = j.delta.type;
    if (dt === 'thinking_delta' && typeof j.delta.thinking === 'string' && j.delta.thinking) {
      sendThinkingDelta(wc, j.delta.thinking);
    } else if ((dt === 'text_delta' || dt === 'text') && typeof j.delta.text === 'string' && j.delta.text) {
      sendDelta(wc, j.delta.text);
    }
  };

  const stopIdleWatch = watchStreamIdle(stream);
  try {
    await consumeSseLines(stream, handleSseLine, {
      firstEventTimeoutMs: MODEL_STREAM_FIRST_EVENT_TIMEOUT_MS,
      maxDurationMs: STREAM_MAX_DURATION_MS,
    });
  } finally {
    stopIdleWatch();
  }
  return { usage, ...(truncated ? { truncated: true } : {}), ...(finishReason ? { finishReason } : {}) };
}

async function streamOpenAiCompatible(opts: {
  wc: StreamTarget;
  ac: AbortController;
  config: ModelConfig;
  temperature: number | undefined;
  messages: Message[];
}): Promise<{ usage?: unknown; truncated?: boolean; finishReason?: string }> {
  const { wc, ac, config, temperature, messages } = opts;
  const { provider, apiUrl, apiKey, modelName, maxTokens } = config;
  const apiBase = resolveOpenAiCompatibleBaseUrl(apiUrl, provider);

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  let formattedMultimodal = formatOpenAIMultimodal(messages) as Array<{
    role: string;
    content: unknown;
  }>;
  const formattedText = formatOpenAITextOnly(messages) as Array<{
    role: string;
    content: unknown;
  }>;
  const thinkingParams = buildThinkingParams({ apiUrl, modelName, stream: true });

  const doStream = async (
    msgs: Array<{ role: string; content: unknown }>,
    withThinking = true
  ) => {
    const body: Record<string, unknown> = {
      model: modelName,
      messages: msgs,
      max_tokens: maxTokens,
      stream: true,
      ...(provider === 'openai' ? { stream_options: { include_usage: true } } : {}),
      ...(temperature !== undefined ? { temperature } : {}),
      ...(withThinking ? thinkingParams : {}),
    };
    return axios.post(`${apiBase}/chat/completions`, body, {
      ...modelKeepAliveConfig,
      headers,
      responseType: 'stream',
      timeout: MODEL_STREAM_IDLE_TIMEOUT_MS,
      signal: ac.signal,
      validateStatus: (s) => s >= 200 && s < 300,
    });
  };

  const response = await withOpenAiCompatibleFallbacks({
    messages,
    messagesHaveImages: messagesHaveImageFiles(messages),
    errorIndicatesImageUnsupported,
    cacheKey: thinkingFallbackCacheKey(apiUrl, modelName),
    request: (mode, withThinking) =>
      doStream(mode === 'multimodal' ? formattedMultimodal : formattedText, withThinking),
    onImageFallback: () => {
      formattedMultimodal = formattedText;
    },
    onThinkingFallback: () => {
      if (process.env.MYAGENT_DEBUG) {
        console.warn('[model-stream] 思考参数 400，降级为无思考参数重试', { modelName });
      }
    },
  });

  const stream = response.data as NodeJS.ReadableStream & {
    on: (ev: 'data' | 'end' | 'error', fn: (x?: string | Buffer | Error) => void) => void;
  };

  const splitter = new StreamingDeltaSplitter();
  let usage: unknown;
  let truncated = false;
  let finishReason: string | undefined;
  const stopIdleWatch = watchStreamIdle(stream);
  try {
    await consumeSseLines(stream, (line) => {
      const trimmed = line.trim();
      const { content, reasoning } = splitter.feed(trimmed);
      sendDelta(wc, content);
      sendThinkingDelta(wc, reasoning);
      if (trimmed.startsWith('data:')) {
        const raw = trimmed.slice(5).trim();
        reportDocumentLimit(wc, messages, raw);
        try {
          const parsed = JSON.parse(raw) as { usage?: unknown; choices?: Array<{ finish_reason?: unknown }> };
          if (parsed.usage) usage = parsed.usage;
          if (completionWasTruncated(parsed)) truncated = true;
          const reason = parsed.choices?.[0]?.finish_reason;
          if (typeof reason === 'string' && reason) finishReason = reason;
        } catch { /* [DONE] and non-JSON keepalive lines have no usage. */ }
      }
    }, { firstEventTimeoutMs: MODEL_STREAM_FIRST_EVENT_TIMEOUT_MS, maxDurationMs: STREAM_MAX_DURATION_MS });
  } finally {
    stopIdleWatch();
  }
  splitter.flush();
  return { usage, ...(truncated ? { truncated: true } : {}), ...(finishReason ? { finishReason } : {}) };
}

function registerModelStreamIpc() {
  ipcMain.on(
    'model-stream-start',
    (
      event,
      payload: {
        messages: Message[];
        config: ModelConfig;
        locale?: 'zh' | 'en';
        temperature?: number;
        streamId?: string;
        requestId?: string;
        taskId?: string;
        kind?: 'chat' | 'compare' | 'judge' | 'agent';
        fallbackModels?: ModelConfig[];
      }
    ) => {
      const { messages, config, locale: loc, temperature: tRaw } = payload;
      const locale = loc === 'en' ? 'en' : 'zh';
      const temperature =
        typeof tRaw === 'number' && Number.isFinite(tRaw)
          ? Math.max(0, Math.min(2, tRaw))
          : undefined;
      const sender = event.sender;
      const streamId =
        typeof payload.streamId === 'string' && payload.streamId && payload.streamId.length <= 160
          ? payload.streamId
          : LEGACY_STREAM_ID;
      const wc: StreamTarget = { wc: sender, streamId };
      const sid = `${typeof sender.id === 'number' ? sender.id : 0}:${streamId}`;
      const prev = abortByStream.get(sid);
      if (prev) {
        abortSourceByController.set(prev, 'superseded');
        rootLogger.info('model.stream.abort', { streamId, source: 'superseded' });
        prev.abort();
      }
      const ac = new AbortController();
      abortByStream.set(sid, ac);

      void (async () => {
        const candidates = [config, ...(payload.fallbackModels ?? [])];
        const allowSameModelRetry = (payload.kind ?? 'chat') === 'chat';
        let fallbackFromModelId: string | undefined;
        try {
          for (let index = 0; index < candidates.length; index += 1) {
            const candidate = candidates[index];
            let sameModelRetried = false;
            for (;;) {
              let executionId: string | undefined;
              let contentEmitted = false;
              let reasoningEmitted = false;
              const usePrivacy = shouldApplyPrivacyGateway(candidate, (payload as { privacyRedaction?: boolean }).privacyRedaction);
              const vault = usePrivacy ? new PrivacyVault((payload as { privacyCustomTerms?: string[] }).privacyCustomTerms) : undefined;
              const outboundMessages = vault ? vault.redactMessages(messages) : messages;
              const contentRestorer = vault?.createStreamingRestorer();
              const reasoningRestorer = vault?.createStreamingRestorer();
              const attemptWc: StreamTarget = {
                wc: sender,
                streamId,
                onContent: () => {
                  contentEmitted = true;
                  if (executionId) markModelExecutionFirstContent(executionId);
                },
                onReasoning: () => { reasoningEmitted = true; },
                ...(contentRestorer ? { transformContent: (chunk: string) => contentRestorer.push(chunk) } : {}),
                ...(reasoningRestorer ? { transformReasoning: (chunk: string) => reasoningRestorer.push(chunk) } : {}),
              };
              try {
                executionId = await beginModelExecution(candidate, {
                  requestId: payload.requestId ?? streamId,
                  taskId: payload.taskId,
                  kind: payload.kind ?? 'chat',
                  rolePackId: (payload as { rolePackId?: string }).rolePackId,
                  budget: candidate.budget,
                });
                const privacyProtectedCount = vault ? vault.summary().totalEntities : 0;
                sender.send('model-stream-meta', {
                  streamId,
                  requestId: payload.requestId,
                  executionId,
                  modelId: candidate.id,
                  modelName: candidate.name,
                  ...(fallbackFromModelId ? { fallbackFromModelId } : {}),
                  ...(privacyProtectedCount > 0 ? { privacyProtectedCount } : {}),
                });
                const { provider } = candidate;
                const isZhipu = isZhipuEndpoint(candidate.apiUrl, candidate.modelName);
                const apiMode = resolveChatApiMode(candidate);
                let result: { usage?: unknown; truncated?: boolean; finishReason?: string } = {};

                if (provider === 'claude' || apiMode === 'anthropic') {
                  try {
                    result = await streamAnthropicMessages({ wc: attemptWc, ac, config: candidate, temperature, messages: outboundMessages });
                  } catch (anthropicErr: unknown) {
                    const status = (anthropicErr as AxiosError)?.response?.status;
                    if (anthropicErr instanceof DocumentLimitReached || !canFallbackAnthropicToOpenAi(candidate)) throw anthropicErr;
                    if (process.env.MYAGENT_DEBUG) {
                      console.warn('[model-stream] Anthropic 失败，回退 OpenAI 兼容', {
                        status,
                        messagePrefix: anthropicErr instanceof Error ? anthropicErr.message.slice(0, 200) : String(anthropicErr).slice(0, 200),
                      });
                    }
                    result = await streamOpenAiCompatible({ wc: attemptWc, ac, config: candidate, temperature, messages: outboundMessages });
                  }
                } else {
                  if (provider !== 'openai' && provider !== 'custom' && provider !== 'ollama' && !isZhipu) {
                    throw new Error(provider === 'gemini'
                      ? 'Gemini 暂不支持流式输出，请关闭「流式输出」后重试，或改用 OpenAI 兼容 / Ollama / 智谱。'
                      : '当前提供商不支持流式输出，请使用 OpenAI/兼容 或 Ollama，或关闭流式。');
                  }
                  result = await streamOpenAiCompatible({ wc: attemptWc, ac, config: candidate, temperature, messages: outboundMessages });
                }
                if (reasoningRestorer) {
                  const flushedReasoning = reasoningRestorer.flush();
                  if (flushedReasoning) {
                    reasoningEmitted = true;
                    sender.send('model-stream-thinking-delta', flushedReasoning, streamId);
                  }
                }
                if (contentRestorer) {
                  const flushedContent = contentRestorer.flush();
                  if (flushedContent) {
                    contentEmitted = true;
                    if (executionId) markModelExecutionFirstContent(executionId);
                    sender.send('model-stream-delta', flushedContent, streamId);
                  }
                }
                const emptyResponse = !contentEmitted;
                if (emptyResponse && reasoningEmitted) {
                  rootLogger.warn('model.stream.empty_after_reasoning', {
                    modelId: candidate.id,
                    modelName: candidate.modelName,
                    provider: candidate.provider,
                    apiMode,
                    maxTokens: candidate.maxTokens,
                    truncated: Boolean(result.truncated),
                    finishReason: result.finishReason,
                    usage: result.usage,
                  });
                }
                const retry = allowSameModelRetry && canRetrySameModelOnce({
                  error: { code: emptyResponse ? 'EMPTY_RESPONSE' : undefined },
                  emptyResponse,
                  truncated: Boolean(result.truncated),
                  content: contentEmitted ? 'emitted' : '',
                  reasoning: reasoningEmitted ? 'emitted' : '',
                  toolExecuted: false,
                  alreadyRetried: sameModelRetried,
                });
                await finishModelExecution(executionId, {
                  status: contentEmitted ? 'success' : 'failed',
                  usage: result.usage,
                  ...(contentEmitted ? {} : { errorKind: result.truncated ? 'TRUNCATED' : 'EMPTY_RESPONSE' }),
                });
                if (retry) {
                  sameModelRetried = true;
                  rootLogger.info('model.stream.retry', { modelId: candidate.id, streamId, executionId, errorKind: 'EMPTY_RESPONSE' });
                  await new Promise<void>((resolve) => setTimeout(resolve, 500));
                  if (ac.signal.aborted) {
                    sendEnd(wc);
                    return;
                  }
                  continue;
                }
                if (emptyResponse && reasoningEmitted && result.truncated) {
                  const currentLimit =
                    typeof candidate.maxTokens === 'number' && candidate.maxTokens > 0
                      ? candidate.maxTokens
                      : undefined;
                  const suggested = currentLimit && currentLimit >= 8192 ? currentLimit * 2 : 16384;
                  sendErr(
                    wc,
                    locale === 'en'
                      ? `The model exhausted max_tokens${currentLimit ? ` (current: ${currentLimit})` : ''} during reasoning before producing an answer. Increase "Maximum output tokens" for this model in Settings (e.g. ${suggested}) and retry.`
                      : `模型思考过程已耗尽最大输出长度（max_tokens${currentLimit ? `，当前为 ${currentLimit}` : ''}），未能继续输出正文。请在「设置 → 模型」中调大该模型的「最大输出长度（token）」（建议设为 ${suggested}）后重试。`,
                  );
                }
                sendEnd(wc);
                return;
              } catch (e) {
                const ax = e as AxiosError;
                const cancelled = ax?.name === 'CanceledError' || ac.signal.aborted;
                if (executionId) {
                  await finishModelExecution(executionId, {
                    status: cancelled ? 'cancelled' : /TIMEOUT|TIMEDOUT|ECONNRESET|EPIPE|ECONNABORTED/i.test(executionErrorKind(e)) ? 'unknown' : 'failed',
                    errorKind: executionErrorKind(e),
                  });
                }
                if (cancelled) {
                  rootLogger.info('model.stream.cancelled', {
                    modelId: candidate.id, streamId, executionId,
                    source: abortSourceByController.get(ac) ?? 'unspecified',
                    errorKind: executionErrorKind(e),
                  });
                }
                if (e instanceof DocumentLimitReached || cancelled) {
                  sendEnd(wc);
                  return;
                }
                if (allowSameModelRetry && canRetrySameModelOnce({
                  error: e,
                  content: contentEmitted ? 'emitted' : '',
                  reasoning: reasoningEmitted ? 'emitted' : '',
                  toolExecuted: false,
                  alreadyRetried: sameModelRetried,
                })) {
                  sameModelRetried = true;
                  rootLogger.info('model.stream.retry', { modelId: candidate.id, streamId, executionId, errorKind: executionErrorKind(e) });
                  await new Promise<void>((resolve) => setTimeout(resolve, 500));
                  if (ac.signal.aborted) {
                    sendEnd(wc);
                    return;
                  }
                  continue;
                }
                const decision = evaluateFallbackPolicy({
                  error: e,
                  hasRemainingCandidates: index < candidates.length - 1,
                  content: contentEmitted ? 'emitted' : '',
                  reasoning: reasoningEmitted ? 'emitted' : '',
                  toolExecuted: false,
                  requestUploaded: true,
                });
                if (decision.allowed) {
                  fallbackFromModelId ??= config.id;
                  break;
                }
                sendErr(wc, mapModelCallError(e, locale));
                sendEnd(wc);
                return;
              }
            }
          }
        } finally {
          if (abortByStream.get(sid) === ac) abortByStream.delete(sid);
        }
      })();
    }
  );

  /** 带 streamId 只中止该流；不带则中止本窗口全部流（窗口卸载、旧调用方） */
  ipcMain.on('model-stream-abort', (event, streamId?: unknown, reason?: unknown) => {
    const prefix = `${event.sender.id}:`;
    const source = typeof reason === 'string' && ['user-stop', 'session-pruned', 'chat-unmount'].includes(reason) ? reason : 'unspecified';
    const abort = (controller: AbortController, id: string) => {
      abortSourceByController.set(controller, source);
      rootLogger.info('model.stream.abort', { streamId: id, source });
      controller.abort();
    };
    if (typeof streamId === 'string' && streamId) {
      const key = prefix + streamId;
      const controller = abortByStream.get(key);
      if (controller) abort(controller, streamId);
      return;
    }
    for (const [key, controller] of abortByStream) {
      if (key.startsWith(prefix)) abort(controller, key.slice(prefix.length));
    }
  });
}

registerModelStreamIpc();
