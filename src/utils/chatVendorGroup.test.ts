import { describe, it, expect } from 'vitest';
import { inferChatVendorGroup } from './chatVendorGroup';
import type { ModelConfig } from '../types';

function mk(over: Partial<ModelConfig>): ModelConfig {
  return {
    id: 'm',
    name: 'M',
    provider: 'custom',
    apiUrl: 'https://x',
    modelName: 'm',
    isLocal: false,
    maxTokens: 4096,
    ...over,
  };
}

describe('inferChatVendorGroup', () => {
  it('URL 域名识别各厂家', () => {
    expect(inferChatVendorGroup(mk({ apiUrl: 'https://api.minimaxi.com/anthropic/v1/messages' })).label).toBe('MiniMax');
    expect(inferChatVendorGroup(mk({ apiUrl: 'https://open.bigmodel.cn/api/paas/v4' })).label).toBe('智谱 AI');
    expect(inferChatVendorGroup(mk({ apiUrl: 'https://api.moonshot.cn/v1' })).label).toBe('Kimi（月之暗面）');
    expect(inferChatVendorGroup(mk({ apiUrl: 'https://ark.cn-beijing.volces.com/api/v3' })).label).toBe('火山方舟（豆包）');
    expect(inferChatVendorGroup(mk({ apiUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1' })).label).toBe('阿里云百炼');
    expect(inferChatVendorGroup(mk({ apiUrl: 'https://api.openai.com/v1' })).label).toBe('OpenAI');
    expect(inferChatVendorGroup(mk({ apiUrl: 'https://api.deepseek.com/v1' })).label).toBe('DeepSeek');
  });

  it('模型名 GLM- 前缀兜底识别智谱', () => {
    expect(inferChatVendorGroup(mk({ apiUrl: 'https://proxy.example.com/v1', modelName: 'glm-4-flash' })).label).toBe('智谱 AI');
  });

  it('本地模型走 localGroup', () => {
    expect(inferChatVendorGroup(mk({ provider: 'ollama', apiUrl: 'http://127.0.0.1:11434' })).labelKey).toBe('modelSelect.localGroup');
    expect(inferChatVendorGroup(mk({ isLocal: true })).labelKey).toBe('modelSelect.localGroup');
  });

  it('provider 字段兜底（URL 无法识别时）', () => {
    expect(inferChatVendorGroup(mk({ apiUrl: 'https://gw.internal/x', provider: 'moonshot' })).label).toBe('Kimi（月之暗面）');
  });

  it('完全无法识别 → otherGroup', () => {
    const g = inferChatVendorGroup(mk({ apiUrl: 'https://gw.internal/x', provider: 'custom', modelName: 'm3' }));
    expect(g.labelKey).toBe('modelSelect.otherGroup');
    expect(g.order).toBe(999);
  });

  it('Kimi 官方新域名与小米 MiMo 域名', () => {
    expect(inferChatVendorGroup(mk({ apiUrl: 'https://api.kimi.com/coding/v1' })).label).toBe('Kimi（月之暗面）');
    expect(inferChatVendorGroup(mk({ apiUrl: 'https://api.xiaomimimo.com/anthropic' })).label).toBe('小米 MiMo');
    expect(inferChatVendorGroup(mk({ apiUrl: 'https://x.io/x', provider: 'mimo' })).label).toBe('小米 MiMo');
  });
});
