import type { ChatSession } from '../../types/session';

export interface GlobalMemorySource {
  sessionId: string;
  messageId: string;
  title: string;
  timestamp: number;
  role: 'user' | 'assistant';
  projectId?: string | null;
  workspaceId?: string | null;
}

export interface GlobalAutomaticMemory {
  id: string;
  kind: 'preference' | 'decision';
  content: string;
  topicKey: string;
  scopeKey: string;
  global: boolean;
  source: GlobalMemorySource;
}

export interface GlobalMemoryHit {
  id: string;
  kind: 'history' | GlobalAutomaticMemory['kind'];
  content: string;
  score: number;
  source: GlobalMemorySource;
}

export interface GlobalMemoryStats {
  sessions: number;
  messages: number;
  memories: number;
  indexing: boolean;
  ready: boolean;
  lastIndexedAt: number | null;
}

export interface GlobalMemorySearchOptions {
  query: string;
  sessionId?: string;
  projectId?: string | null;
  workspaceId?: string | null;
  maxChars?: number;
  maxResults?: number;
  /** Candidate-only validation against the latest authoritative source snapshot. */
  sessions?: readonly ChatSession[];
}

export function globalMemoryScopeKey(value: { projectId?: string | null; workspaceId?: string | null }): string {
  return JSON.stringify([value.projectId || '', value.workspaceId || '']);
}

export function globalMemorySourceKey(sessionId: string, messageId: string): string {
  return `message:${encodeURIComponent(sessionId)}:${encodeURIComponent(messageId)}`;
}

export function globalMemorySessionKey(sessionId: string): string {
  return `session:${encodeURIComponent(sessionId)}`;
}

/** Conservative credential/identity guard, used for both derivation and retrieval. */
export function isSensitiveGlobalMemoryText(text: string): boolean {
  return /(?:密码|口令|私钥|密钥|令牌|证件号|身份证|护照号码|卡号|社保号|password|passphrase|private[\s_-]*key|api[\s_-]*key|access[\s_-]*(?:key|token)|refresh[\s_-]*token)/i.test(text)
    || /(?:api[\s_-]*key|access[\s_-]*(?:key|token)|refresh[\s_-]*token|secret|密钥|令牌|token|authorization)\s*[=:：]|\bBearer\s+\S+/i.test(text)
    || /\b(?:sk-[A-Za-z0-9_-]{12,}|AKIA[A-Z0-9]{16}|eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)\b/.test(text)
    || /-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(text)
    || /\b(?:token|secret)\s+(?:is\s+)?[A-Za-z0-9_+/-]{12,}/i.test(text)
    || /(?:^|\D)\d{17}[\dXx](?:\D|$)/.test(text)
    || /(?:^|\D)1[3-9]\d{9}(?:\D|$)/.test(text)
    || /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/.test(text);
}
