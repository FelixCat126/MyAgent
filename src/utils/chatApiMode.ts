/**
 * 对话接口协议：OpenAI Chat Completions vs Anthropic Messages。
 * 多数厂商走 OpenAI；需要独立 thinking 块（如 MiniMax）或官方 Claude 走 Anthropic。
 */

export type ChatApiModePreference = 'auto' | 'openai' | 'anthropic';
export type ResolvedChatApiMode = 'openai' | 'anthropic';

export function looksLikeMiniMaxChat(apiUrl: string, modelName: string): boolean {
  const u = String(apiUrl ?? '').toLowerCase();
  const m = String(modelName ?? '').toLowerCase().replace(/\s+/g, '');
  return (
    /\bapi\.minimaxi?\.(io|com|chat)\b/.test(u) ||
    u.includes('minimax') ||
    m.includes('minimax') ||
    /^minimax-m[23]/.test(m)
  );
}

function endpointPath(apiUrl: string): string {
  try {
    return new URL(String(apiUrl ?? '').trim()).pathname.replace(/\/+$/, '').toLowerCase();
  } catch {
    return String(apiUrl ?? '').trim().split(/[?#]/, 1)[0]!.replace(/\/+$/, '').toLowerCase();
  }
}

/** 解析最终走哪条对话协议（显式选择优先于自动推断） */
export function resolveChatApiMode(input: {
  chatApiMode?: ChatApiModePreference | null;
  provider?: string;
  apiUrl?: string;
  modelName?: string;
}): ResolvedChatApiMode {
  const pref = input.chatApiMode ?? 'auto';
  if (pref === 'openai' || pref === 'anthropic') return pref;

  /** 完整接口地址比厂商名称更明确，双协议厂商可直接粘贴任一路径。 */
  const path = endpointPath(input.apiUrl ?? '');
  if (/\/messages$/.test(path)) return 'anthropic';
  if (/\/chat\/completions$/.test(path)) return 'openai';

  if (input.provider === 'claude') return 'anthropic';

  const url = String(input.apiUrl ?? '');
  if (/\/anthropic(\/|$)/i.test(url) || /\banthropic\.com\b/i.test(url)) {
    return 'anthropic';
  }
  if (looksLikeMiniMaxChat(url, input.modelName ?? '')) return 'anthropic';
  return 'openai';
}

/**
 * 将用户填写的 API 地址规范为 Anthropic Messages URL。
 * - MiniMax：`…/anthropic/v1/messages`
 * - 官方 Claude / 多数兼容：`…/v1/messages`
 * - 已是 `/messages` 则原样规范化
 */
export function resolveAnthropicMessagesUrl(apiUrl: string): string {
  const raw = String(apiUrl ?? '').trim();
  if (!raw) return 'https://api.anthropic.com/v1/messages';
  try {
    const u = new URL(raw);
    let host = u.host;
    let path = u.pathname.replace(/\/+$/, '') || '';
    const suffix = u.search;

    if (/minimax/i.test(host) || looksLikeMiniMaxChat(raw, '')) {
      if (/^api\.minimax\.chat$/i.test(u.hostname)) host = 'api.minimax.io';
      if (!/minimax/i.test(host)) {
        host = /minimaxi\.com/i.test(raw) ? 'api.minimaxi.com' : 'api.minimax.io';
      }
      return `${u.protocol}//${host}/anthropic/v1/messages${suffix}`;
    }

    if (/\/messages$/i.test(path)) {
      return `${u.protocol}//${host}${path}${suffix}`;
    }
    if (/\/anthropic$/i.test(path)) {
      return `${u.protocol}//${host}${path}/v1/messages${suffix}`;
    }
    if (/\/anthropic\/v1$/i.test(path)) {
      return `${u.protocol}//${host}${path}/messages${suffix}`;
    }
    if (/\/chat\/completions$/i.test(path)) {
      path = path.replace(/\/chat\/completions$/i, '');
    }
    if (/\/v1$/i.test(path)) {
      return `${u.protocol}//${host}${path}/messages${suffix}`;
    }
    if (!path || path === '/') {
      return `${u.protocol}//${host}/v1/messages${suffix}`;
    }
    return `${u.protocol}//${host}${path}/v1/messages${suffix}`;
  } catch {
    /** 地址错误时保留原值让请求明确失败，避免把第三方密钥误发给默认外部服务。 */
    return raw;
  }
}

/** Anthropic 鉴权：官方 Claude 用 x-api-key；MiniMax 用 Bearer；通用网关同时兼容两种头。 */
export function buildAnthropicAuthHeaders(opts: {
  apiKey?: string;
  provider?: string;
  apiUrl?: string;
}): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'anthropic-version': '2023-06-01',
  };
  const key = String(opts.apiKey ?? '').trim();
  if (!key) return headers;

  const useXApiKey =
    opts.provider === 'claude' ||
    (/\banthropic\.com\b/i.test(String(opts.apiUrl ?? '')) &&
      !looksLikeMiniMaxChat(opts.apiUrl ?? '', ''));

  if (useXApiKey) {
    headers['x-api-key'] = key;
  } else if (looksLikeMiniMaxChat(opts.apiUrl ?? '', '')) {
    headers.Authorization = `Bearer ${key}`;
  } else {
    headers.Authorization = `Bearer ${key}`;
    headers['x-api-key'] = key;
  }
  return headers;
}

/** Anthropic 请求体中的 thinking 字段 */
export function buildAnthropicThinkingParams(opts: {
  apiUrl?: string;
  modelName?: string;
  provider?: string;
  maxTokens?: number;
}): { thinking?: Record<string, unknown> } {
  if (looksLikeMiniMaxChat(opts.apiUrl ?? '', opts.modelName ?? '')) {
    return { thinking: { type: 'adaptive' } };
  }
  const isClaudeOfficial =
    opts.provider === 'claude' || /\banthropic\.com\b/i.test(String(opts.apiUrl ?? ''));
  if (isClaudeOfficial) {
    const max = opts.maxTokens ?? 4096;
    // Budget too small to fit both thinking and a visible answer -> skip forced thinking.
    if (max < 2048) return {};
    return {
      thinking: {
        type: 'enabled',
        // Reserve at least 50% of max_tokens for the final answer so thinking never starves content.
        budget_tokens: Math.min(Math.floor(max * 0.5), 16000),
      },
    };
  }
  /** 通用 Messages 网关未必实现扩展思考字段，默认不传以保证兼容。 */
  return {};
}

export function parseAnthropicContentBlocks(data: unknown): {
  content: string;
  reasoning?: string;
  usage?: unknown;
} {
  const root = data as {
    type?: string;
    error?: unknown;
    content?: Array<{ type?: string; text?: string; thinking?: string }>;
    usage?: unknown;
  };
  if (root?.type === 'error') {
    throw new Error(
      typeof root.error === 'string' ? root.error : JSON.stringify(root.error ?? root)
    );
  }
  const blocks = Array.isArray(root?.content) ? root.content : [];
  const reasoning = blocks
    .filter((b) => b.type === 'thinking' && typeof b.thinking === 'string')
    .map((b) => b.thinking as string)
    .join('\n');
  const content = blocks
    .filter((b) => b.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text as string)
    .join('\n');
  return {
    content: content || '',
    ...(reasoning.trim() ? { reasoning } : {}),
    usage: root?.usage,
  };
}
