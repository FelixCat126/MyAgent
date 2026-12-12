import { beforeEach, describe, expect, it } from 'vitest';
import { useChatStore } from '../../store/chatStore';
import { flushZustandFilePersist } from '../../utils/zustandFileStorage';

describe('workspace session compatibility', () => {
  beforeEach(() => { useChatStore.setState({ sessions: [], currentSessionId: null, activeLeafId: null }); });

  it('persists an explicit matter association without reusing legacy projectId', async () => {
    const id = useChatStore.getState().createSession(null, 'matter-a');
    const session = useChatStore.getState().sessions.find((item) => item.id === id);
    expect(session).toMatchObject({ workspaceId: 'matter-a' });
    expect(session?.projectId).toBeUndefined();
    await flushZustandFilePersist();
    expect(JSON.parse(localStorage.getItem('chat-storage')!).state.sessions[0].workspaceId).toBe('matter-a');
  });

  it('keeps legacy createSession calls free of new associations', () => {
    const id = useChatStore.getState().createSession('legacy-project');
    const session = useChatStore.getState().sessions.find((item) => item.id === id);
    expect(session?.projectId).toBeUndefined();
    expect(session).not.toHaveProperty('workspaceId');
  });
});
