import { beforeEach, describe, expect, it } from 'vitest';
import { buildOutgoingChain } from './outgoingChain';
import { useMemoryStore } from '../features/memory/store';
import { useKnowledgeStore } from '../store/knowledgeStore';
import { useWorkspaceStore } from '../store/workspaceStore';
import { useChatStore } from '../store/chatStore';
import type { Message } from '../types';

const user: Message = { id: 'u1', role: 'user', content: '你好', model: '', timestamp: 1 };

beforeEach(() => {
  useKnowledgeStore.setState({ vectorRagEnabled: false });
  useWorkspaceStore.setState({ rootPath: '' });
  useChatStore.setState({ sessions: [], currentSessionId: null });
  useMemoryStore.setState({ cards: [
    { id: 'safe', kind: 'preference', content: '保留来源', source: 'user-explicit', createdAt: 1, sensitive: false, enabled: true },
    { id: 'secret', kind: 'fact', content: 'secret-value', source: 'user-explicit', createdAt: 1, sensitive: true, enabled: true },
  ] });
});

describe('outgoing memory injection', () => {
  it('injects only eligible memory and skips it for agent tasks', async () => {
    const result = await buildOutgoingChain([], user, { enabled: false, provider: 'duckduckgo', apiKey: '' });
    expect(result.chain[0].model).toBe('myagent-memory');
    expect(result.chain[0].content).toContain('保留来源');
    expect(result.chain[0].content).not.toContain('secret-value');
    const skipped = await buildOutgoingChain([], user, { enabled: false, provider: 'duckduckgo', apiKey: '' }, { skipContextInject: true });
    expect(skipped.chain.some((message) => message.model === 'myagent-memory')).toBe(false);
  });
});
