import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resolveSendModel } from './resolveSendModel';
import { useSettingStore } from '../store/settingStore';
import type { ModelConfig } from '../types';

const cloudModel: ModelConfig = {
  id: 'cloud-gpt',
  name: 'Cloud GPT',
  provider: 'openai',
  apiUrl: 'https://api.openai.com/v1',
  apiKey: 'sk-test',
  modelName: 'gpt-4o',
};

const localModel: ModelConfig = {
  id: 'local-ollama',
  name: 'Local Qwen',
  provider: 'ollama',
  apiUrl: 'http://127.0.0.1:11434/v1',
  apiKey: '',
  modelName: 'qwen2.5:14b',
  isLocal: true,
};

describe('resolveSendModel hybrid auto-routing', () => {
  beforeEach(() => {
    useSettingStore.setState({ hybridAutoRoutingEnabled: false });
  });

  afterEach(() => {
    useSettingStore.setState({ hybridAutoRoutingEnabled: false });
  });

  it('keeps active cloud model when hybridAutoRoutingEnabled is false', () => {
    const picked = resolveSendModel({
      models: [cloudModel, localModel],
      activeModel: cloudModel,
      routingRules: [],
      history: [],
      userText: '请核对这份借款合同的违约金和身份证号 110101199001011234',
      hasImages: false,
      privacyMode: 'allow-cloud',
      rolePackId: 'lawyer-cn',
    });
    expect(picked.id).toBe('cloud-gpt');
  });

  it('routes short general chat to local model when hybridAutoRoutingEnabled is true', () => {
    useSettingStore.setState({ hybridAutoRoutingEnabled: true });
    const picked = resolveSendModel({
      models: [cloudModel, localModel],
      activeModel: cloudModel,
      routingRules: [],
      history: [],
      userText: '帮我把这段会议纪要总结成三条要点',
      hasImages: false,
      privacyMode: 'allow-cloud',
    });
    expect(picked.id).toBe('local-ollama');
  });

  it('upgrades professional-pack turns to cloud flagship model when hybridAutoRoutingEnabled is true', () => {
    useSettingStore.setState({ hybridAutoRoutingEnabled: true });
    const picked = resolveSendModel({
      models: [cloudModel, localModel],
      activeModel: localModel,
      routingRules: [],
      history: [],
      userText: '请结合民法典分析这份借款合同的违约金与担保条款效力',
      hasImages: false,
      privacyMode: 'allow-cloud',
      rolePackId: 'lawyer-cn',
    });
    expect(picked.id).toBe('cloud-gpt');
  });
});
