import type { Message, ModelConfig } from '../../src/types';

/**
 * Remembers endpoints/models that rejected vendor-specific thinking params with 400/422,
 * so subsequent turns skip the doomed round-trip instead of paying double latency every message.
 */
const unsupportedThinkingEndpoints = new Set<string>();

export function thinkingFallbackCacheKey(apiUrl: string, modelName: string): string {
  return `${String(apiUrl ?? '').trim().replace(/\/+$/, '').toLowerCase()}|${String(modelName ?? '').trim().toLowerCase()}`;
}

export function isThinkingUnsupportedFor(cacheKey?: string): boolean {
  return Boolean(cacheKey && unsupportedThinkingEndpoints.has(cacheKey));
}

export function rememberThinkingUnsupported(cacheKey?: string): void {
  if (!cacheKey) return;
  if (unsupportedThinkingEndpoints.size > 256) unsupportedThinkingEndpoints.clear();
  unsupportedThinkingEndpoints.add(cacheKey);
}

/** 测试辅助：清空思考参数负缓存 */
export function clearThinkingUnsupportedCache(): void {
  unsupportedThinkingEndpoints.clear();
}

/** Anthropic 失败时是否允许回退 OpenAI 兼容（仅 auto 推断，显式 anthropic/claude 不可回退） */
export function canFallbackAnthropicToOpenAi(config: ModelConfig): boolean {
  return config.provider !== 'claude' && (config.chatApiMode ?? 'auto') === 'auto';
}

export function isHttpBadRequest(e: unknown): boolean {
  const ax = e as { response?: { status?: number } };
  return ax?.response?.status === 400 || ax?.response?.status === 422;
}

/** A 协议兼容端点若不接受扩展思考参数，去掉该可选字段重试一次并记住该端点。 */
export async function withAnthropicThinkingFallback<T>(opts: {
  thinkingParams: { thinking?: Record<string, unknown> };
  request: (thinkingParams: { thinking?: Record<string, unknown> }) => Promise<T>;
  cacheKey?: string;
  onFallback?: (err: unknown) => void;
}): Promise<T> {
  const { thinkingParams, request, cacheKey, onFallback } = opts;
  if (!thinkingParams.thinking || isThinkingUnsupportedFor(cacheKey)) {
    return request({});
  }
  try {
    return await request(thinkingParams);
  } catch (err: unknown) {
    if (!isHttpBadRequest(err)) throw err;
    rememberThinkingUnsupported(cacheKey);
    onFallback?.(err);
    return request({});
  }
}

/**
 * OpenAI 兼容请求的统一降级：先带思考参数（除非已记忆该端点拒绝思考参数）；
 * 图片不被支持则改纯文本；400/422 则去掉思考参数并记住该端点。
 */
export async function withOpenAiCompatibleFallbacks<T>(opts: {
  messages: Message[];
  messagesHaveImages: boolean;
  errorIndicatesImageUnsupported: (e: unknown) => boolean;
  request: (mode: 'multimodal' | 'text', withThinking: boolean) => Promise<T>;
  cacheKey?: string;
  onImageFallback?: (err: unknown) => void;
  onThinkingFallback?: (err: unknown) => void;
}): Promise<T> {
  const {
    messagesHaveImages,
    errorIndicatesImageUnsupported,
    request,
    cacheKey,
    onImageFallback,
    onThinkingFallback,
  } = opts;
  const initialWithThinking = !isThinkingUnsupportedFor(cacheKey);

  try {
    return await request('multimodal', initialWithThinking);
  } catch (firstErr: unknown) {
    if (messagesHaveImages && errorIndicatesImageUnsupported(firstErr)) {
      onImageFallback?.(firstErr);
      try {
        return await request('text', initialWithThinking);
      } catch (secondErr: unknown) {
        if (initialWithThinking && isHttpBadRequest(secondErr)) {
          rememberThinkingUnsupported(cacheKey);
          onThinkingFallback?.(secondErr);
          return await request('text', false);
        }
        throw secondErr;
      }
    }
    if (initialWithThinking && isHttpBadRequest(firstErr)) {
      try {
        rememberThinkingUnsupported(cacheKey);
        onThinkingFallback?.(firstErr);
        return await request('multimodal', false);
      } catch (lastErr: unknown) {
        /** 优先抛出最近一次失败，避免掩盖真实降级错误 */
        throw lastErr instanceof Error ? lastErr : firstErr;
      }
    }
    throw firstErr;
  }
}
