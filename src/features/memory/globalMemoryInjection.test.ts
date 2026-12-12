import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Message } from '../../types';
import { useChatStore } from '../../store/chatStore';
import { useGlobalMemoryStore } from './globalMemoryStore';
import { injectGlobalMemory } from './globalMemoryInjection';

const mocks = vi.hoisted(() => ({ buildContext: vi.fn() }));
vi.mock('./globalMemoryIndex', () => ({ globalMemoryIndex: mocks }));
const user: Message = { id: 'new-user', role: 'user', content: '之前决定用什么方案？', model: 'fixture', timestamp: 2 };

beforeEach(() => {
  mocks.buildContext.mockReset().mockReturnValue('历史背景：项目使用本机索引。');
  useGlobalMemoryStore.setState({ enabled: true });
  useChatStore.setState({ sessions: [{ id: 'current', title: '当前', messages: [user], createdAt: 1, updatedAt: 2, workspaceId: 'matter-1' }] });
});

describe('global memory sending boundary', () => {
  it('adds only transient, source-validated background without changing stored messages', () => {
    const original = [user];
    const result = injectGlobalMemory(original, user, { sessionId: 'current', contextLimitChars: 8000 });
    expect(original).toEqual([user]);
    expect(result.map(message => message.model)).toEqual(['myagent-global-memory', 'fixture']);
    expect(useChatStore.getState().sessions[0].messages).toEqual([user]);
    expect(mocks.buildContext).toHaveBeenCalledWith(expect.objectContaining({
      query: user.content, workspaceId: 'matter-1', sessions: useChatStore.getState().sessions,
    }));
  });

  it('returns the original chain on disable, missing results or a retrieval failure', () => {
    const chain = [user];
    useGlobalMemoryStore.setState({ enabled: false });
    expect(injectGlobalMemory(chain, user)).toBe(chain);
    expect(mocks.buildContext).not.toHaveBeenCalled();
    useGlobalMemoryStore.setState({ enabled: true });
    mocks.buildContext.mockReturnValue('');
    expect(injectGlobalMemory(chain, user)).toBe(chain);
    mocks.buildContext.mockImplementation(() => { throw new Error('index failed'); });
    expect(injectGlobalMemory(chain, user)).toBe(chain);
  });

  it('caps recall within the existing payload budget and omits it when no space remains', () => {
    const chain = [{ ...user, content: 'x'.repeat(700) }];
    mocks.buildContext.mockReturnValue('x'.repeat(10_000));
    expect(injectGlobalMemory(chain, user, { contextLimitChars: 1000 })).toBe(chain);
    const result = injectGlobalMemory(chain, user, { contextLimitChars: 1500 });
    expect(result[0].content.length).toBeLessThanOrEqual(1500 - 700 - 256);
    expect(injectGlobalMemory(chain, user, { contextLimitChars: Number.NaN })).toBe(chain);
  });
});
