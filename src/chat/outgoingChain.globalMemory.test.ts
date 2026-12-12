import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ChatSession, Message } from '../types';
import { useChatStore } from '../store/chatStore';
import { useWorkspaceStore } from '../store/workspaceStore';
import { useKnowledgeStore } from '../store/knowledgeStore';
import { useMemoryStore } from '../features/memory/store';
import { useGlobalMemoryStore } from '../features/memory/globalMemoryStore';
import { globalMemoryIndex } from '../features/memory/globalMemoryIndex';
import { buildOutgoingChain } from './outgoingChain';
import { buildAgentChainMessages } from '../agent/localFileIntent';

const web = { enabled: false, provider: 'duckduckgo' as const, apiKey: '' };
const query: Message = { id: 'query', role: 'user', content: 'Orion 项目之前采用什么存储方案，预算是多少？', model: 'fixture', timestamp: 100 };
const historical: ChatSession = {
  id: 'past', title: 'Orion 项目', createdAt: 1, updatedAt: 3,
  messages: [{ id: 'summary', role: 'assistant', content: '【上下文摘要】早期讨论', model: 'context-compress', timestamp: 3, meta: { kind: 'context-summary' } }],
  archivedMessages: [{ id: 'original', role: 'user', content: '我们决定 Orion 项目采用 SQLite，预算 12800 元。', model: 'fixture', timestamp: 1 }],
};
const current: ChatSession = { id: 'current', title: '新对话', createdAt: 100, updatedAt: 100, messages: [query] };

beforeEach(async () => {
  globalMemoryIndex.clear();
  useGlobalMemoryStore.setState({ enabled: true, excludedSessionIds: [], forgottenSources: [], automaticMemories: [], topicRevisions: {} });
  useMemoryStore.setState({ cards: [] });
  useWorkspaceStore.setState({ rootPath: '' });
  useKnowledgeStore.setState({ vectorRagEnabled: false });
  useChatStore.setState({ sessions: [current, historical], currentSessionId: 'current' });
  await globalMemoryIndex.syncSessions([current, historical]);
});
afterEach(() => globalMemoryIndex.clear());

describe('cross-conversation recall in the existing send pipeline', () => {
  it('recalls archived source text in a new conversation without changing its messages', async () => {
    const { chain } = await buildOutgoingChain([], query, web, { sessionId: 'current' });
    const memory = chain.find(message => message.model === 'myagent-global-memory');
    expect(memory?.content).toContain('SQLite');
    expect(memory?.content).toContain('12800');
    expect(memory?.content).toContain('past');
    expect(chain[chain.length - 1]).toBe(query);
    expect(useChatStore.getState().sessions[0].messages).toEqual([query]);
  });

  it('preserves context opt-out and lets Agent explicitly opt into background only', async () => {
    const skipped = await buildOutgoingChain([], query, web, { sessionId: 'current', skipContextInject: true });
    expect(skipped.chain).toEqual([query]);
    const agent = await buildOutgoingChain([], query, web, { sessionId: 'current', skipContextInject: true, allowGlobalMemory: true });
    expect(buildAgentChainMessages(agent.chain, query).some(message => message.model === 'myagent-global-memory')).toBe(true);
    expect(agent.chain.some(message => ['workspace', 'vector-rag', 'myagent-memory'].includes(message.model))).toBe(false);
  });

  it('honors disable, forgotten sources and deleted sessions before background refresh', async () => {
    useGlobalMemoryStore.getState().forgetSource('past', 'original');
    expect((await buildOutgoingChain([], query, web, { sessionId: 'current' })).chain).toEqual([query]);
    useGlobalMemoryStore.setState({ forgottenSources: [] });
    useChatStore.setState({ sessions: [current] });
    expect((await buildOutgoingChain([], query, web, { sessionId: 'current' })).chain).toEqual([query]);
    useGlobalMemoryStore.setState({ enabled: false });
    expect((await buildOutgoingChain([], query, web, { sessionId: 'current' })).chain).toEqual([query]);
  });

  it('does not retrieve another matter and never adds memory beyond the payload budget', async () => {
    const scoped = { ...current, workspaceId: 'another-matter' };
    useChatStore.setState({ sessions: [scoped, historical] });
    expect((await buildOutgoingChain([], query, web, { sessionId: 'current' })).chain).toEqual([query]);
    useChatStore.setState({ sessions: [current, historical] });
    const full = await buildOutgoingChain([], query, web, { sessionId: 'current', contextLimitChars: query.content.length + 100 });
    expect(full.chain).toEqual([query]);
  });
});
