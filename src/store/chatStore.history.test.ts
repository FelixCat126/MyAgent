import { beforeEach, describe, expect, it } from 'vitest';
import type { ChatSession, Message } from '../types';
import { useChatStore } from './chatStore';
import { getRetainedConversationMessages } from '../utils/conversationHistory';
import { getActiveMessages } from '../utils/branchTree';

const message = (id: string, content = id): Message => ({ id, role: id.startsWith('u') ? 'user' : 'assistant', content, timestamp: 1, model: 'test' });
const summary = (id = 'sum'): Message => ({ id, role: 'assistant', content: 'derived summary', timestamp: 10, model: 'test' });
const seed = (ids = ['u1', 'a1', 'u2', 'a2', 'u3', 'a3']): string => {
  const sid = useChatStore.getState().createSession();
  for (const id of ids) useChatStore.getState().addMessage(sid, message(id));
  return sid;
};
const session = (sid: string): ChatSession => useChatStore.getState().sessions.find(item => item.id === sid)!;
const history = (sid: string): Message[] => getRetainedConversationMessages(session(sid));
const sourceGraph = (messages: Message[]) => Object.fromEntries(messages.map(item => [item.id, { content: item.content, parentId: item.parentId }]));
const partialize = () => useChatStore.persist.getOptions().partialize!(useChatStore.getState()) as { sessions: ChatSession[] };

beforeEach(() => {
  useChatStore.setState({ sessions: [], currentSessionId: null, activeLeafId: null, loadingSessionIds: new Set(), compressingSessionIds: new Set() });
});

describe('compression preserves original history independently of the visible path', () => {
  it('preserves complete originals and branch parents without expanding the compressed request path', () => {
    const sid = seed();
    const before = sourceGraph(history(sid));
    useChatStore.getState().replaceMessagesPrefix(sid, 2, summary());
    expect(session(sid).messages.map(item => item.id)).toEqual(['sum', 'u2', 'a2', 'u3', 'a3']);
    expect(getActiveMessages(session(sid).messages, session(sid).activeLeafId).map(item => item.id)).toEqual(['sum', 'u2', 'a2', 'u3', 'a3']);
    expect(sourceGraph(history(sid))).toEqual(before);
    expect(session(sid).archivedMessages?.map(item => item.id)).toEqual(['u1', 'a1', 'u2']);
    expect(session(sid).messages[0].meta?.kind).toBe('context-summary');
  });

  it('retains original replies on an old branch that existing compression removes from the visible tree', () => {
    const sid = seed(['u1', 'a1']);
    const fork = useChatStore.getState().forkFromMessage(sid, 'u1');
    useChatStore.getState().updateMessage(sid, fork, { content: 'alternative answer' });
    for (const id of ['u2', 'a2', 'u3', 'a3']) useChatStore.getState().addMessage(sid, message(id));
    const before = sourceGraph(history(sid));
    useChatStore.getState().replaceMessagesPrefix(sid, 2, summary());
    expect(session(sid).messages.some(item => item.id === 'a1')).toBe(false);
    expect(sourceGraph(history(sid))).toEqual(before);
    expect(history(sid).find(item => item.id === 'u1')?.children).toEqual(expect.arrayContaining(['a1', fork]));
  });

  it('keeps original messages once across repeated compression and never archives old summaries', () => {
    const sid = seed();
    useChatStore.getState().replaceMessagesPrefix(sid, 2, summary('sum1'));
    useChatStore.getState().updateMessage(sid, 'u2', { content: 'corrected fact' });
    const before = sourceGraph(history(sid));
    useChatStore.getState().replaceMessagesPrefix(sid, 3, summary('sum2'));
    expect(sourceGraph(history(sid))).toEqual(before);
    const ids = session(sid).archivedMessages!.map(item => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).not.toContain('sum1');
    expect(ids).not.toContain('sum2');
    expect(history(sid).find(item => item.id === 'u2')?.content).toBe('corrected fact');
  });

  it.each<Partial<Message>>([{ content: '' }, { content: 'failed output', meta: { taskError: 'request failed' } }])('never revives an invalid live boundary over its old archived snapshot (%j)', patch => {
    const sid = seed();
    useChatStore.getState().replaceMessagesPrefix(sid, 2, summary('sum1'));
    const current = session(sid);
    // A restored snapshot may contain a newer live version and an older archived boundary.
    useChatStore.setState({ sessions: [{ ...current, messages: current.messages.map(item => item.id === 'u2' ? { ...item, ...patch } : item) }] });
    useChatStore.getState().replaceMessagesPrefix(sid, 3, summary('sum2'));
    expect(session(sid).archivedMessages?.some(item => item.id === 'u2')).toBe(false);
    expect(history(sid).some(item => item.id === 'u2')).toBe(false);
  });

  it('preserves legacy linear messages and keeps edit-resend tails unchanged', () => {
    const legacy: ChatSession = { id: 'legacy', title: 'legacy', messages: ['u1', 'a1', 'u2', 'a2'].map(id => message(id)), createdAt: 1, updatedAt: 1 };
    useChatStore.setState({ sessions: [legacy], currentSessionId: legacy.id });
    useChatStore.getState().replaceMessagesPrefixBeforeIndex(legacy.id, 2, 1, summary());
    expect(session(legacy.id).messages.map(item => item.id)).toEqual(['sum', 'a1', 'u2', 'a2']);
    expect(new Set(history(legacy.id).map(item => item.id))).toEqual(new Set(['u1', 'a1', 'u2', 'a2']));
  });

  it('stores the archive in persisted sessions and retains it on JSON restore without migration', () => {
    const sid = seed();
    useChatStore.getState().replaceMessagesPrefix(sid, 2, summary());
    const saved = JSON.parse(JSON.stringify(partialize())) as { sessions: ChatSession[] };
    expect(saved.sessions[0].archivedMessages?.length).toBeGreaterThan(0);
    useChatStore.setState({ sessions: saved.sessions });
    expect(history(sid).map(item => item.id)).toEqual(['u1', 'a1', 'u2', 'a2', 'u3', 'a3']);
    expect(history(sid).find(item => item.id === 'u2')?.parentId).toBe('a1');
  });

  it('keeps archive references stable while streaming a new reply', () => {
    const sid = seed();
    useChatStore.getState().replaceMessagesPrefix(sid, 2, summary());
    const archive = session(sid).archivedMessages;
    const persistedArchive = partialize().sessions[0].archivedMessages;
    useChatStore.getState().appendToMessage(sid, 'a3', ' streaming');
    useChatStore.getState().appendReasoningToMessage(sid, 'a3', ' reasoning');
    expect(session(sid).archivedMessages).toBe(archive);
    expect(partialize().sessions[0].archivedMessages).toBe(persistedArchive);
  });

  it('removes explicit deleted originals from archives and repairs the retained parent links', () => {
    const sid = seed();
    useChatStore.getState().replaceMessagesPrefix(sid, 2, summary());
    useChatStore.getState().removeMessage(sid, 'a1');
    expect(history(sid).some(item => item.id === 'a1')).toBe(false);
    expect(history(sid).find(item => item.id === 'u2')?.parentId).toBe('u1');
    useChatStore.getState().removeMessage(sid, 'u2');
    expect(history(sid).some(item => item.id === 'u2')).toBe(false);
    expect(history(sid).find(item => item.id === 'a2')?.parentId).toBe('u1');
    expect(session(sid).archivedMessages?.some(item => ['a1', 'u2'].includes(item.id))).toBe(false);
  });

  it('clears archived originals when all visible messages are removed', () => {
    const sid = seed();
    useChatStore.getState().replaceMessagesPrefix(sid, 2, summary());
    useChatStore.getState().removeMessages(sid, session(sid).messages.map(item => item.id));
    expect(session(sid).messages).toEqual([]);
    expect(session(sid).archivedMessages).toEqual([]);
    expect(history(sid)).toEqual([]);
  });

  it('keeps source edits and stale-id removals atomic across live and archived copies', () => {
    const sid = seed();
    useChatStore.getState().replaceMessagesPrefix(sid, 2, summary());
    useChatStore.getState().resubmitUserMessageAtomically(sid, 'u2', { content: 'edited question' }, ['a1', 'a2', 'u3', 'a3']);
    expect(history(sid).find(item => item.id === 'u2')?.content).toBe('edited question');
    expect(history(sid).some(item => ['a1', 'a2', 'u3', 'a3'].includes(item.id))).toBe(false);
    expect(session(sid).messages.map(item => item.id)).toEqual(['sum', 'u2']);
  });

  it('deletes the archive with its session, restores a snapshot, and isolates edits to cloned sessions', () => {
    const sid = seed();
    useChatStore.getState().replaceMessagesPrefix(sid, 2, summary());
    const snapshot = session(sid);
    useChatStore.getState().deleteSession(sid);
    expect(useChatStore.getState().sessions).toEqual([]);
    useChatStore.setState({ sessions: [snapshot], currentSessionId: sid });
    expect(history(sid)).toHaveLength(6);
    const clone = { ...snapshot, id: 'clone' };
    useChatStore.setState({ sessions: [clone, snapshot] });
    useChatStore.getState().removeMessage('clone', 'u1');
    expect(history('clone').some(item => item.id === 'u1')).toBe(false);
    expect(history(sid).some(item => item.id === 'u1')).toBe(true);
  });
});
