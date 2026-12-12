/**
 * 对话模型的「厂家分组」推断：apiUrl 域名优先 → provider 字段兜底 → 模型名特征。
 * 用于模型选择器的 optgroup 二级展示（厂家 → 模型）。
 *
 * 用户配置里 provider 多为 custom（无法区分），故以 URL 域名为主要依据；
 * 排列顺序即分组展示顺序（大厂在前，本地与其他在尾部）。
 */

import type { ModelConfig } from '../types';

export interface VendorGroup {
  /** 稳定排序键（分组顺序） */
  order: number;
  /** 分组显示名（专有名词；「本地/其他」由调用方走 i18n） */
  label: string;
  /** label 需要走 i18n 时的 key（groupKind=local/other 时设置） */
  labelKey?: 'modelSelect.localGroup' | 'modelSelect.otherGroup';
}

/** 返回 null 表示「其他服务」分组（由调用方决定 i18n label） */
const URL_RULES: Array<{ order: number; label: string; test: RegExp }> = [
  { order: 10, label: 'OpenAI', test: /api\.openai\.com/i },
  { order: 20, label: 'Anthropic', test: /anthropic\.com|claude/i },
  { order: 30, label: 'Google Gemini', test: /generativelanguage\.googleapis\.com|gemini/i },
  { order: 40, label: '智谱 AI', test: /bigmodel\.cn/i },
  { order: 41, label: '智谱 AI', test: /^glm-/i },
  { order: 50, label: 'MiniMax', test: /minimax/i },
  { order: 60, label: 'Kimi（月之暗面）', test: /moonshot|api\.kimi\.com|kimi\.com/i },
  { order: 65, label: '小米 MiMo', test: /xiaomimimo|mimo/i },
  { order: 70, label: '火山方舟（豆包）', test: /volces\.com|ark\.|doubao/i },
  { order: 80, label: '阿里云百炼', test: /dashscope\.aliyuncs\.com|aliyuncs/i },
  { order: 90, label: 'DeepSeek', test: /deepseek/i },
  { order: 100, label: 'Ollama', test: /127\.0\.0\.1:11434|localhost:11434/i },
];

const PROVIDER_LABELS: Record<string, { order: number; label: string }> = {
  openai: { order: 10, label: 'OpenAI' },
  claude: { order: 20, label: 'Anthropic' },
  anthropic: { order: 20, label: 'Anthropic' },
  gemini: { order: 30, label: 'Google Gemini' },
  zhipu: { order: 40, label: '智谱 AI' },
  minimax: { order: 50, label: 'MiniMax' },
  moonshot: { order: 60, label: 'Kimi（月之暗面）' },
  kimi: { order: 60, label: 'Kimi（月之暗面）' },
  mimo: { order: 65, label: '小米 MiMo' },
  xiaomi: { order: 65, label: '小米 MiMo' },
  'volc-seed': { order: 70, label: '火山方舟（豆包）' },
  volc: { order: 70, label: '火山方舟（豆包）' },
  dashscope: { order: 80, label: '阿里云百炼' },
  qwen: { order: 80, label: '阿里云百炼' },
  deepseek: { order: 90, label: 'DeepSeek' },
  ollama: { order: 100, label: 'Ollama' },
};

/**
 * 推断模型所属厂家分组。
 * - 本地（isLocal 或 ollama）→ labelKey=localGroup（调用方走 i18n 显示「本地模型」）
 * - 域名/provider/模型名均无法识别 → labelKey=otherGroup（「其他服务」）
 */
export function inferChatVendorGroup(model: ModelConfig): VendorGroup {
  if (model.isLocal || model.provider === 'ollama') {
    return { order: 100, label: 'Ollama', labelKey: 'modelSelect.localGroup' };
  }
  const url = String(model.apiUrl || '');
  const name = String(model.modelName || '');
  for (const rule of URL_RULES) {
    if (rule.test.test(url) || (rule.order === 41 && rule.test.test(name))) {
      return { order: rule.order, label: rule.label };
    }
  }
  const byProvider = PROVIDER_LABELS[String(model.provider || '').toLowerCase()];
  if (byProvider) return { order: byProvider.order, label: byProvider.label };
  return { order: 999, label: '', labelKey: 'modelSelect.otherGroup' };
}
