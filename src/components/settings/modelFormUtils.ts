import type { ModelConfig } from '../../types';
import type { ImageProviderId } from '../../../electron/shared/imageProviderPresets';

export type EditingFormData = {
  name: string;
  connectionId?: string;
  isChatModel?: boolean;
  contextWindowTokens?: number;
  contextWindowTokensText?: string;
  imageKeySource?: 'connection' | 'independent';
  promptLanguage?: 'auto' | 'en';
  imageQuality?: 'auto' | 'low' | 'medium' | 'high';
  provider: ModelConfig['provider'];
  apiUrl: string;
  apiKey: string;
  modelName: string;
  chatApiMode: NonNullable<ModelConfig['chatApiMode']>;
  isLocal: boolean;
  maxTokens: number;
  maxTokensText?: string;
  pricingCurrency: string;
  inputPrice: string;
  outputPrice: string;
  perImagePrice: string;
  perVideoPrice: string;
  monthlyBudget: string;
  hardBudget: boolean;
  fallbackModelIds: string[];
  isImageGenerator: boolean;
  imageGenType: string;
  imageGenCommand: string;
  imageGenEndpoint: string;
  imageGenEnv: string;
  imageGenHttpFormat: 'auto' | 'sdwebui' | 'ollama' | 'openai_images' | 'raw';
  imageGenCliArgLines: string;
  imageGenProvider: ImageProviderId | '';
  imageGenApiKey: string;
  imageGenModel: string;
};

export const defaultFormData: EditingFormData = {
  name: '',
  isChatModel: true,
  imageKeySource: 'independent',
  imageQuality: 'auto',
  provider: 'openai',
  apiUrl: 'https://api.openai.com/v1',
  apiKey: '',
  modelName: '',
  chatApiMode: 'auto',
  isLocal: false,
  maxTokens: 16384,
  maxTokensText: '16384',
  contextWindowTokensText: '',
  pricingCurrency: 'CNY',
  inputPrice: '',
  outputPrice: '',
  perImagePrice: '',
  perVideoPrice: '',
  monthlyBudget: '',
  hardBudget: false,
  fallbackModelIds: [],
  isImageGenerator: false,
  imageGenType: 'http',
  imageGenCommand: '',
  imageGenEndpoint: '',
  imageGenEnv: '',
  imageGenHttpFormat: 'auto',
  imageGenCliArgLines: '',
  imageGenProvider: '',
  imageGenApiKey: '',
  imageGenModel: '',
};

export function parseEnvMap(text: string): Record<string, string> {
  const envMap: Record<string, string> = {};
  const envLines = text.trim().split('\n');
  for (const line of envLines) {
    const eq = line.indexOf('=');
    if (eq > 0) {
      const k = line.slice(0, eq).trim();
      const v = line.slice(eq + 1).trim();
      if (k) envMap[k] = v;
    }
  }
  return envMap;
}

export function optionalNonNegative(value: string): number | undefined {
  if (!value.trim()) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

export function validateImageGeneratorForm(form: EditingFormData, envMap: Record<string, string>): string | null {
  if (!form.isImageGenerator) return null;
  if (form.imageGenType === 'cli') {
    if (!form.imageGenCommand.trim()) return '启用生图工具后，CLI 命令不能为空。';
    return null;
  }
  if (form.imageGenType === 'http') {
    if (!form.imageGenEndpoint.trim()) return '启用 HTTP 生图后，接口地址不能为空。';
    if (!/^https?:\/\//i.test(form.imageGenEndpoint.trim())) {
      return '启用 HTTP 生图后，接口地址必须以 http:// 或 https:// 开头。';
    }
    if (
      form.imageGenHttpFormat === 'ollama' &&
      !form.imageGenModel.trim() &&
      !envMap.OLLAMA_MODEL &&
      !envMap.MODEL &&
      !envMap.MODEL_ID
    ) {
      return 'Ollama HTTP 生图必须在环境变量里填写 OLLAMA_MODEL=你的模型标签。';
    }
    return null;
  }
  return '生图工具类型无效。';
}
