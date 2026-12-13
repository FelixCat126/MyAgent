import type { Message, ModelConfig } from '../../src/types';

export type PrivacyEntityCategory =
  | 'idCard'
  | 'phone'
  | 'bankCard'
  | 'uscc'
  | 'email'
  | 'apiKey'
  | 'custom';

const CATEGORY_LABELS: Record<PrivacyEntityCategory, string> = {
  idCard: '身份证',
  phone: '手机',
  bankCard: '银行卡',
  uscc: '信用代码',
  email: '邮箱',
  apiKey: '密钥',
  custom: '敏感词',
};

export interface PrivacyVaultSummary {
  totalEntities: number;
  byCategory: Record<PrivacyEntityCategory, number>;
}

export interface StreamingRestorer {
  push(chunk: string): string;
  flush(): string;
}

const PLACEHOLDER_REGEX = /\[\[(身份证|手机|银行卡|信用代码|邮箱|密钥|敏感词)_\d+\]\]/g;
const MAX_PLACEHOLDER_PREFIX_LEN = 24;

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Determines whether the reversible local privacy gateway should intercept a model request.
 * Local models (e.g. Ollama) always bypass redaction so zero local precision is lost.
 */
export function shouldApplyPrivacyGateway(config: Pick<ModelConfig, 'provider' | 'isLocal'>, enabled?: boolean): boolean {
  if (!enabled) return false;
  if (config.isLocal || config.provider === 'ollama') return false;
  return true;
}

/**
 * Reversible, request-scoped local PII & secret redaction vault.
 * Replaces sensitive entities with deterministic placeholders before cloud transmission,
 * and restores them in-place (including across SSE stream chunk boundaries) on return.
 */
export class PrivacyVault {
  private readonly valueToPlaceholder = new Map<string, string>();
  private readonly placeholderToValue = new Map<string, string>();
  private readonly counters: Record<PrivacyEntityCategory, number> = {
    idCard: 0,
    phone: 0,
    bankCard: 0,
    uscc: 0,
    email: 0,
    apiKey: 0,
    custom: 0,
  };
  private readonly customTerms: string[];

  constructor(customTerms: readonly string[] = []) {
    const cleaned = customTerms
      .map((term) => term.trim())
      .filter((term) => term.length >= 2);
    // Longest-first avoids partial substitution when one custom term contains another.
    this.customTerms = [...new Set(cleaned)].sort((a, b) => b.length - a.length);
  }

  private register(category: PrivacyEntityCategory, rawValue: string): string {
    const existing = this.valueToPlaceholder.get(rawValue);
    if (existing) return existing;
    this.counters[category] += 1;
    const placeholder = `[[${CATEGORY_LABELS[category]}_${this.counters[category]}]]`;
    this.valueToPlaceholder.set(rawValue, placeholder);
    this.placeholderToValue.set(placeholder, rawValue);
    return placeholder;
  }

  redactText(input: string): string {
    if (!input) return input;
    let text = input;

    // 1. Custom user-defined sensitive terms (e.g. client company names, project codenames)
    for (const term of this.customTerms) {
      const re = new RegExp(escapeRegex(term), 'g');
      text = text.replace(re, (match) => this.register('custom', match));
    }

    // 2. API keys / tokens
    text = text.replace(
      /\b(?:sk-[A-Za-z0-9_-]{16,}|AIza[0-9A-Za-z_-]{20,}|ghp_[A-Za-z0-9]{20,})\b/g,
      (match) => this.register('apiKey', match),
    );

    // 3. PRC 18-digit Resident ID Card
    text = text.replace(
      /(?<!\d)[1-9]\d{5}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx](?!\d)/g,
      (match) => this.register('idCard', match),
    );

    // 4. PRC 18-char Unified Social Credit Code (USCC)
    text = text.replace(
      /(?<![0-9A-Za-z])[0-9A-HJ-NPQRTUWXY]{2}\d{6}[0-9A-HJ-NPQRTUWXY]{10}(?![0-9A-Za-z])/g,
      (match) => this.register('uscc', match),
    );

    // 5. Bank card numbers (16 to 19 digits)
    text = text.replace(
      /(?<!\d)(?:62|4\d|5[1-5])\d{14,17}(?!\d)/g,
      (match) => this.register('bankCard', match),
    );

    // 6. PRC 11-digit mobile phone numbers
    text = text.replace(
      /(?<!\d)1[3-9]\d{9}(?!\d)/g,
      (match) => this.register('phone', match),
    );

    // 7. Email addresses
    text = text.replace(
      /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
      (match) => this.register('email', match),
    );

    return text;
  }

  redactMessages(messages: readonly Message[]): Message[] {
    return messages.map((message) => {
      if (typeof message.content !== 'string' || !message.content) return message;
      const redacted = this.redactText(message.content);
      return redacted === message.content ? message : { ...message, content: redacted };
    });
  }

  restoreText(input: string): string {
    if (!input || this.placeholderToValue.size === 0) return input;
    return input.replace(PLACEHOLDER_REGEX, (token) => this.placeholderToValue.get(token) ?? token);
  }

  /**
   * Creates a stateful SSE chunk restorer that safely buffers partial `[[...` tails
   * split across network chunk boundaries without leaking raw placeholders.
   */
  createStreamingRestorer(): StreamingRestorer {
    let pending = '';
    return {
      push: (chunk: string): string => {
        if (!chunk) return '';
        if (this.placeholderToValue.size === 0) return chunk;
        const combined = pending + chunk;
        pending = '';
        const openIdx = combined.lastIndexOf('[[');
        if (openIdx !== -1) {
          const tail = combined.slice(openIdx);
          if (!tail.includes(']]') && tail.length <= MAX_PLACEHOLDER_PREFIX_LEN) {
            pending = tail;
            return this.restoreText(combined.slice(0, openIdx));
          }
        }
        // Also hold a single trailing '[' in case the next chunk starts with '['
        if (combined.endsWith('[')) {
          pending = '[';
          return this.restoreText(combined.slice(0, -1));
        }
        return this.restoreText(combined);
      },
      flush: (): string => {
        if (!pending) return '';
        const out = this.restoreText(pending);
        pending = '';
        return out;
      },
    };
  }

  summary(): PrivacyVaultSummary {
    const byCategory = { ...this.counters };
    const totalEntities = Object.values(byCategory).reduce((sum, count) => sum + count, 0);
    return { totalEntities, byCategory };
  }
}
