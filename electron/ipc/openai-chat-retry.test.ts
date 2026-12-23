// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearThinkingUnsupportedCache,
  thinkingFallbackCacheKey,
  withAnthropicThinkingFallback,
  withOpenAiCompatibleFallbacks,
} from './openai-chat-retry';

describe('thinking fallback negative cache', () => {
  beforeEach(() => {
    clearThinkingUnsupportedCache();
  });

  it('remembers OpenAI 400 thinking rejections so subsequent turns skip the wasted round-trip', async () => {
    const cacheKey = thinkingFallbackCacheKey('https://example.com/v1/', 'my-model');
    const request = vi.fn(async (_mode: 'multimodal' | 'text', withThinking: boolean) => {
      if (withThinking) throw { response: { status: 400 } };
      return 'ok';
    });

    await expect(
      withOpenAiCompatibleFallbacks({
        messages: [],
        messagesHaveImages: false,
        errorIndicatesImageUnsupported: () => false,
        cacheKey,
        request,
      }),
    ).resolves.toBe('ok');
    expect(request).toHaveBeenCalledTimes(2);

    request.mockClear();
    await expect(
      withOpenAiCompatibleFallbacks({
        messages: [],
        messagesHaveImages: false,
        errorIndicatesImageUnsupported: () => false,
        cacheKey,
        request,
      }),
    ).resolves.toBe('ok');
    // Second turn skips the doomed thinking request completely (single round-trip!).
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith('multimodal', false);
  });

  it('remembers Anthropic 400 thinking rejections across turns', async () => {
    const cacheKey = thinkingFallbackCacheKey('https://gw.example.com/anthropic/v1', 'claude-compat');
    const request = vi.fn(async (thinkingParams: { thinking?: Record<string, unknown> }) => {
      if (thinkingParams.thinking) throw { response: { status: 422 } };
      return 'ok';
    });

    await withAnthropicThinkingFallback({
      thinkingParams: { thinking: { type: 'enabled', budget_tokens: 1024 } },
      cacheKey,
      request,
    });
    expect(request).toHaveBeenCalledTimes(2);

    request.mockClear();
    await withAnthropicThinkingFallback({
      thinkingParams: { thinking: { type: 'enabled', budget_tokens: 1024 } },
      cacheKey,
      request,
    });
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith({});
  });
});
