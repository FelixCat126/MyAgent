/** chatProviderPresets：厂家预设 + URL 推断 + 端点归一 */
import { describe, it, expect } from 'vitest';
import {
  CHAT_PROVIDER_PRESETS,
  getChatProviderPreset,
  inferChatProviderFromUrl,
  modelListUrl,
  chatTestUrl,
  normalizeChatBaseUrl,
} from './chatProviderPresets';

describe('CHAT_PROVIDER_PRESETS', () => {
  it('每个预设字段完整（label/desc/modelPh 键成对出现）', () => {
    for (const p of CHAT_PROVIDER_PRESETS) {
      expect(p.labelKey, p.id).toMatch(/^settings\.form\.chatPreset\./);
      expect(p.descKey, p.id).toMatch(/^settings\.form\.chatPreset\./);
      expect(p.modelPhKey, p.id).toMatch(/^settings\.form\.chatPreset\./);
      expect(typeof p.defaultApiUrl, p.id).toBe('string');
      expect(['openai', 'anthropic', 'auto']).toContain(p.chatApiMode);
    }
  });

  it('id 唯一', () => {
    expect(new Set(CHAT_PROVIDER_PRESETS.map((p) => p.id)).size).toBe(CHAT_PROVIDER_PRESETS.length);
  });

  it('本地 ollama 不需要 Key；云端都需要', () => {
    expect(getChatProviderPreset('ollama')?.needsApiKey).toBe(false);
    for (const p of CHAT_PROVIDER_PRESETS) {
      if (p.id !== 'ollama') expect(p.needsApiKey, p.id).toBe(true);
    }
  });

  it('anthropic 不支持 /v1/models 拉列表', () => {
    expect(getChatProviderPreset('anthropic')?.supportsModelList).toBe(false);
  });
});

describe('getChatProviderPreset', () => {
  it('命中/未命中', () => {
    expect(getChatProviderPreset('minimax')?.defaultApiUrl).toContain('minimaxi.com');
    expect(getChatProviderPreset('nope')).toBeUndefined();
    expect(getChatProviderPreset(undefined)).toBeUndefined();
  });
});

describe('inferChatProviderFromUrl', () => {
  it('URL 域名 → 预设', () => {
    expect(inferChatProviderFromUrl('https://api.minimaxi.com/v1')?.id).toBe('minimax');
    expect(inferChatProviderFromUrl('https://open.bigmodel.cn/api/paas/v4')?.id).toBe('zhipu');
    expect(inferChatProviderFromUrl('https://api.moonshot.cn/v1')?.id).toBe('moonshot');
    expect(inferChatProviderFromUrl('https://ark.cn-beijing.volces.com/api/v3')?.id).toBe('volc-doubao');
    expect(inferChatProviderFromUrl('https://api.deepseek.com/v1')?.id).toBe('deepseek');
    expect(inferChatProviderFromUrl('http://127.0.0.1:11434')?.id).toBe('ollama');
  });

  it('未知地址返回 undefined', () => {
    expect(inferChatProviderFromUrl('https://gw.internal/x')).toBeUndefined();
    expect(inferChatProviderFromUrl('')).toBeUndefined();
  });
});

describe('端点归一', () => {
  it('normalizeChatBaseUrl 去尾斜杠', () => {
    expect(normalizeChatBaseUrl('https://x/v1/')).toBe('https://x/v1');
  });
  it('modelListUrl：以 /v1 结尾追加 /models，否则补 /v1/models', () => {
    expect(modelListUrl('https://x/v1')).toBe('https://x/v1/models');
    expect(modelListUrl('https://x')).toBe('https://x/v1/models');
  });
  it('chatTestUrl：同规则追加 /chat/completions', () => {
    expect(chatTestUrl('https://x/v1')).toBe('https://x/v1/chat/completions');
    expect(chatTestUrl('https://x')).toBe('https://x/v1/chat/completions');
  });
});
