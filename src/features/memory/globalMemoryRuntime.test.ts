import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fixture = vi.hoisted(() => ({
  chat: { sessions: [] as unknown[], loadingSessionIds: new Set<string>(), compressingSessionIds: new Set<string>() },
  settings: { enabled: true, excludedSessionIds: [] as string[], forgottenSources: [] as string[] },
  chatListener: undefined as undefined | ((next: unknown, previous: unknown) => void),
  settingsListener: undefined as undefined | ((next: unknown, previous: unknown) => void),
  sync: vi.fn(async () => {}), clear: vi.fn(), removeChat: vi.fn(), removeSettings: vi.fn(),
}));
vi.mock('../../store/chatStore', () => ({ useChatStore: {
  getState: () => fixture.chat,
  subscribe: (callback: typeof fixture.chatListener) => { fixture.chatListener = callback; return fixture.removeChat; },
} }));
vi.mock('./globalMemoryStore', () => ({ useGlobalMemoryStore: {
  getState: () => fixture.settings,
  subscribe: (callback: typeof fixture.settingsListener) => { fixture.settingsListener = callback; return fixture.removeSettings; },
} }));
vi.mock('./globalMemoryIndex', () => ({ globalMemoryIndex: { syncSessions: fixture.sync, clear: fixture.clear } }));

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  vi.useFakeTimers();
  fixture.chat = { sessions: [], loadingSessionIds: new Set(), compressingSessionIds: new Set() };
  fixture.settings = { enabled: true, excludedSessionIds: [], forgottenSources: [] };
  fixture.sync.mockResolvedValue(undefined);
});
afterEach(() => vi.useRealTimers());

describe('global memory lifecycle', () => {
  it('coalesces streaming updates and passes busy sessions without polling', async () => {
    const { startGlobalMemoryRuntime } = await import('./globalMemoryRuntime');
    const stop = startGlobalMemoryRuntime();
    for (let i = 0; i < 100; i++) {
      const before = fixture.chat;
      fixture.chat = { ...before, sessions: [{ id: 'stream', token: i }], loadingSessionIds: new Set(['stream']) };
      fixture.chatListener!(fixture.chat, before);
    }
    expect(fixture.sync).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(250);
    expect(fixture.sync).toHaveBeenCalledOnce();
    expect(fixture.sync).toHaveBeenCalledWith(fixture.chat.sessions, { busySessionIds: new Set(['stream']) });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fixture.sync).toHaveBeenCalledOnce();
    stop();
  });

  it('stops queued work on disable and shares one subscription across mounts', async () => {
    const { startGlobalMemoryRuntime } = await import('./globalMemoryRuntime');
    const stop = startGlobalMemoryRuntime();
    const second = startGlobalMemoryRuntime();
    const before = fixture.settings;
    fixture.settings = { ...before, enabled: false };
    fixture.settingsListener!(fixture.settings, before);
    await vi.advanceTimersByTimeAsync(1000);
    expect(fixture.sync).not.toHaveBeenCalled();
    stop();
    expect(fixture.removeChat).not.toHaveBeenCalled();
    second();
    expect(fixture.removeChat).toHaveBeenCalledOnce();
    expect(fixture.removeSettings).toHaveBeenCalledOnce();
    second();
    expect(fixture.removeChat).toHaveBeenCalledOnce();
  });

  it('does not retry failed work or create a feedback loop from index statistics', async () => {
    fixture.sync.mockRejectedValueOnce(new Error('index unavailable'));
    const { startGlobalMemoryRuntime } = await import('./globalMemoryRuntime');
    const stop = startGlobalMemoryRuntime();
    await vi.advanceTimersByTimeAsync(250);
    const previous = fixture.settings;
    fixture.settings = { ...previous };
    fixture.settingsListener!(fixture.settings, previous);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fixture.sync).toHaveBeenCalledOnce();
    stop();
  });
});
