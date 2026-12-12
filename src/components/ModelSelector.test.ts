/** 厂家聚合逻辑（buildVendorEntries）：连接挂靠优先，独立模型 URL 推断兜底 */
import { describe, it, expect } from 'vitest';
import { buildVendorEntries } from '../components/ModelSelector';
import type { ModelConfig } from '../types';
import type { ServiceConnection } from '../store/connectionStore';

function mk(over: Partial<ModelConfig>): ModelConfig {
  return {
    id: Math.random().toString(36).slice(2),
    name: 'M',
    provider: 'custom',
    apiUrl: 'https://x',
    modelName: 'm',
    isLocal: false,
    maxTokens: 4096,
    ...over,
  } as ModelConfig;
}
const conn = (id: string, name: string, over: Partial<ServiceConnection> = {}): ServiceConnection => ({
  id, name, provider: 'custom', apiUrl: 'https://x', apiKey: '', chatApiMode: 'openai', updatedAt: 0, ...over,
});
const fb = (k: string) => (k === 'modelSelect.localGroup' ? '本地模型' : '其他服务');

describe('buildVendorEntries', () => {
  it('挂靠同一连接的多个模型聚合到同一厂家，且按挂靠优先', () => {
    const c = conn('kimi-1', 'Kimi');
    const models = [
      mk({ id: 'a', name: 'k3', connectionId: 'kimi-1' }),
      mk({ id: 'b', name: 'k3.1-pro', connectionId: 'kimi-1' }),
      mk({ id: 'c', name: 'GLM', apiUrl: 'https://open.bigmodel.cn/api/paas/v4', modelName: 'glm-5.3' }),
    ];
    const out = buildVendorEntries(models, [c], fb);
    const kimi = out.find((v) => v.label === 'Kimi');
    expect(kimi?.models.map((m) => m.name)).toEqual(['k3', 'k3.1-pro']);
    expect(out.find((v) => v.label === '智谱 AI')).toBeTruthy();
  });

  it('独立本地模型归本地组并排尾部', () => {
    const out = buildVendorEntries(
      [mk({ id: 'l', isLocal: true, provider: 'ollama', apiUrl: 'http://127.0.0.1:11434' }),
       mk({ id: 'z', apiUrl: 'https://api.minimax.cn/x' })],
      [], fb
    );
    expect(out[out.length - 1].label).toBe('本地模型');
    expect(out[0].label).toBe('MiniMax');
  });

  it('无法识别的独立模型归其他服务', () => {
    const out = buildVendorEntries([mk({ id: 'x', apiUrl: 'https://gw.internal/x' })], [], fb);
    expect(out).toHaveLength(1);
    expect(out[0].label).toBe('其他服务');
  });

  it('挂靠的连接被删除后回落其他服务（不丢模型）', () => {
    const out = buildVendorEntries([mk({ id: 'orphan', connectionId: 'gone' })], [], fb);
    expect(out).toHaveLength(1);
    expect(out[0].models).toHaveLength(1);
  });
});
