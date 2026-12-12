/**
 * 对话模型厂家预设 + 连接测试/模型列表拉取的端点规则。
 *
 * 与 imageProviderPresets 同模式：预设仅作快捷回填（apiUrl / chatApiMode / 建议模型名），
 * 用户只需贴 Key。shared 目录放置以供渲染端（设置表单）与主进程（测试/拉列表）共用。
 */

export type ChatProviderId =
  | 'openai'
  | 'anthropic'
  | 'gemini'
  | 'zhipu'
  | 'moonshot'
  | 'minimax'
  | 'volc-doubao'
  | 'dashscope'
  | 'deepseek'
  | 'ollama'
  | 'custom';

export interface ChatProviderPreset {
  id: ChatProviderId;
  /** i18n key：厂家显示名 */
  labelKey: string;
  /** i18n key：一行说明 */
  descKey: string;
  /** 是否需要 API Key */
  needsApiKey: boolean;
  /** 默认 apiUrl；选中时回填 */
  defaultApiUrl: string;
  /** 接口协议；custom 允许 auto（保存时走自动识别） */
  chatApiMode: 'openai' | 'anthropic' | 'auto';
  /** 建议的模型名（用户可改； Anthropic/Gemini 等协议特殊的给出典型值） */
  suggestedModel: string;
  /** i18n key：模型名占位符 */
  modelPhKey: string;
  /** 是否支持 GET /v1/models 拉取模型列表（决定 UI 是否显示「获取模型列表」） */
  supportsModelList: boolean;
  /** 连接测试用端点路径（相对 apiUrl base；openai 兼容 = /chat/completions） */
  testPath?: string;
}

export const CHAT_PROVIDER_PRESETS: ChatProviderPreset[] = [
  {
    id: 'minimax',
    labelKey: 'settings.form.chatPreset.minimax',
    descKey: 'settings.form.chatPreset.minimax.desc',
    needsApiKey: true,
    defaultApiUrl: 'https://api.minimaxi.com/v1',
    chatApiMode: 'openai',
    suggestedModel: 'MiniMax-M3',
    modelPhKey: 'settings.form.chatPreset.minimax.modelPh',
    supportsModelList: true,
  },
  {
    id: 'zhipu',
    labelKey: 'settings.form.chatPreset.zhipu',
    descKey: 'settings.form.chatPreset.zhipu.desc',
    needsApiKey: true,
    defaultApiUrl: 'https://open.bigmodel.cn/api/paas/v4',
    chatApiMode: 'openai',
    suggestedModel: 'glm-4-flash',
    modelPhKey: 'settings.form.chatPreset.zhipu.modelPh',
    supportsModelList: true,
  },
  {
    id: 'moonshot',
    labelKey: 'settings.form.chatPreset.moonshot',
    descKey: 'settings.form.chatPreset.moonshot.desc',
    needsApiKey: true,
    defaultApiUrl: 'https://api.moonshot.cn/v1',
    chatApiMode: 'openai',
    suggestedModel: 'moonshot-v1-8k',
    modelPhKey: 'settings.form.chatPreset.moonshot.modelPh',
    supportsModelList: true,
  },
  {
    id: 'volc-doubao',
    labelKey: 'settings.form.chatPreset.volc',
    descKey: 'settings.form.chatPreset.volc.desc',
    needsApiKey: true,
    defaultApiUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    chatApiMode: 'openai',
    suggestedModel: 'doubao-seed-1-6-250615',
    modelPhKey: 'settings.form.chatPreset.volc.modelPh',
    supportsModelList: true,
  },
  {
    id: 'dashscope',
    labelKey: 'settings.form.chatPreset.dashscope',
    descKey: 'settings.form.chatPreset.dashscope.desc',
    needsApiKey: true,
    defaultApiUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    chatApiMode: 'openai',
    suggestedModel: 'qwen-plus',
    modelPhKey: 'settings.form.chatPreset.dashscope.modelPh',
    supportsModelList: true,
  },
  {
    id: 'deepseek',
    labelKey: 'settings.form.chatPreset.deepseek',
    descKey: 'settings.form.chatPreset.deepseek.desc',
    needsApiKey: true,
    defaultApiUrl: 'https://api.deepseek.com/v1',
    chatApiMode: 'openai',
    suggestedModel: 'deepseek-chat',
    modelPhKey: 'settings.form.chatPreset.deepseek.modelPh',
    supportsModelList: true,
  },
  {
    id: 'openai',
    labelKey: 'settings.form.chatPreset.openai',
    descKey: 'settings.form.chatPreset.openai.desc',
    needsApiKey: true,
    defaultApiUrl: 'https://api.openai.com/v1',
    chatApiMode: 'openai',
    suggestedModel: 'gpt-4o',
    modelPhKey: 'settings.form.chatPreset.openai.modelPh',
    supportsModelList: true,
  },
  {
    id: 'anthropic',
    labelKey: 'settings.form.chatPreset.anthropic',
    descKey: 'settings.form.chatPreset.anthropic.desc',
    needsApiKey: true,
    defaultApiUrl: 'https://api.anthropic.com',
    chatApiMode: 'anthropic',
    suggestedModel: 'claude-sonnet-4-5',
    modelPhKey: 'settings.form.chatPreset.anthropic.modelPh',
    supportsModelList: false,
  },
  {
    id: 'gemini',
    labelKey: 'settings.form.chatPreset.gemini',
    descKey: 'settings.form.chatPreset.gemini.desc',
    needsApiKey: true,
    defaultApiUrl: 'https://generativelanguage.googleapis.com',
    chatApiMode: 'openai',
    suggestedModel: 'gemini-2.0-flash',
    modelPhKey: 'settings.form.chatPreset.gemini.modelPh',
    supportsModelList: true,
  },
  {
    id: 'ollama',
    labelKey: 'settings.form.chatPreset.ollama',
    descKey: 'settings.form.chatPreset.ollama.desc',
    needsApiKey: false,
    defaultApiUrl: 'http://127.0.0.1:11434',
    chatApiMode: 'openai',
    suggestedModel: '',
    modelPhKey: 'settings.form.chatPreset.ollama.modelPh',
    supportsModelList: true,
  },
  {
    id: 'custom',
    labelKey: 'settings.form.chatPreset.custom',
    descKey: 'settings.form.chatPreset.custom.desc',
    needsApiKey: true,
    defaultApiUrl: '',
    chatApiMode: 'auto',
    suggestedModel: '',
    modelPhKey: 'settings.form.chatPreset.custom.modelPh',
    supportsModelList: true,
  },
];

export function getChatProviderPreset(id: string | undefined | null): ChatProviderPreset | undefined {
  if (!id) return undefined;
  return CHAT_PROVIDER_PRESETS.find((p) => p.id === id);
}

/**
 * 从 apiUrl 推断厂家预设（用户手填地址时的「已识别：X」提示；识别不出返回 undefined）。
 */
export function inferChatProviderFromUrl(apiUrl: string): ChatProviderPreset | undefined {
  const u = String(apiUrl || '').toLowerCase();
  if (!u) return undefined;
  const rules: Array<[ChatProviderId, RegExp]> = [
    ['minimax', /minimax/i],
    ['zhipu', /bigmodel\.cn/i],
    ['moonshot', /moonshot/i],
    ['volc-doubao', /volces\.com|\bark\./i],
    ['dashscope', /dashscope|aliyuncs/i],
    ['deepseek', /deepseek/i],
    ['openai', /api\.openai\.com/i],
    ['anthropic', /anthropic\.com/i],
    ['gemini', /generativelanguage\.googleapis\.com/i],
    ['ollama', /127\.0\.0\.1:11434|localhost:11434/i],
  ];
  for (const [id, re] of rules) {
    if (re.test(u)) return getChatProviderPreset(id);
  }
  return undefined;
}

/**
 * 连接测试/拉取模型列表共用的 base URL 归一：
 * - 去尾部斜杠
 * - ollama 补 /v1（与 openAiCompatBase 同规则，此处复制最简逻辑避免渲染端引主进程依赖）
 */
export function normalizeChatBaseUrl(apiUrl: string): string {
  const trimmed = String(apiUrl || '').trim().replace(/\/+$/, '');
  return trimmed;
}

/** 拉取模型列表端点（openai 兼容 GET /models） */
export function modelListUrl(apiUrl: string): string {
  const base = normalizeChatBaseUrl(apiUrl);
  if (/\/v1$/i.test(base)) return `${base}/models`;
  return `${base}/v1/models`;
}

/** 连接测试端点（openai 兼容 POST /chat/completions） */
export function chatTestUrl(apiUrl: string): string {
  const base = normalizeChatBaseUrl(apiUrl);
  if (/\/v1$/i.test(base)) return `${base}/chat/completions`;
  return `${base}/v1/chat/completions`;
}
