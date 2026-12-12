import { describe, expect, it } from 'vitest';
import type { ModelConfig } from '../../types/model';
import { privacyCandidates } from './privacyPolicy';
import { resolveFallbackModels, resolveSendModel } from '../../agent/resolveSendModel';

const model = (id: string, isLocal: boolean): ModelConfig => ({ id, name: id, provider: isLocal ? 'ollama' : 'openai', apiUrl: isLocal ? 'http://127.0.0.1:11434' : 'https://cloud.test', modelName: id, isLocal, maxTokens: 100, fallbackModelIds: [] });
const cloud = model('cloud', false);
const local = model('local', true);
const history = [{ id: 'u', role: 'user' as const, content: 'hello', timestamp: 1, model: '' }];

describe('routing privacy policy', () => {
  it('orders local models first in prefer-local mode and excludes cloud in local-only mode', () => {
    expect(privacyCandidates([cloud, local], 'prefer-local').map((item) => item.id)).toEqual(['local', 'cloud']);
    expect(privacyCandidates([cloud, local], 'local-only').map((item) => item.id)).toEqual(['local']);
    const selected = resolveSendModel({ models: [cloud, local], activeModel: cloud, routingRules: [], history, userText: 'hello', hasImages: false, privacyMode: 'prefer-local' });
    expect(selected.id).toBe('local');
  });

  it('never falls back to cloud in local-only mode', () => {
    expect(() => resolveSendModel({ models: [cloud], activeModel: cloud, routingRules: [], history, userText: 'secret', hasImages: false, privacyMode: 'local-only' })).toThrow(/仅本地模型/);
    const active = { ...cloud, fallbackModelIds: ['cloud-2'] };
    const cloud2 = { ...model('cloud-2', false), fallbackModelIds: [] };
    expect(resolveFallbackModels({ models: [active, cloud2, local], activeModel: active, hasImages: false, privacyMode: 'local-only' })).toEqual([]);
  });

  it('uses an available local model instead of the active cloud model in local-only mode', () => {
    const selected = resolveSendModel({ models: [cloud, local], activeModel: cloud, routingRules: [], history, userText: 'secret', hasImages: false, privacyMode: 'local-only' });
    expect(selected.id).toBe('local');
  });
});
