import { describe, expect, it } from 'vitest';
import type { Message } from '../types';
import { getRetainedConversationMessages } from './conversationHistory';

const message = (id: string, role: Message['role'] = 'user', content = id, extra: Partial<Message> = {}): Message => ({
  id, role, content, timestamp: 1, model: 'test', ...extra,
});

describe('retained conversation source history', () => {
  it('prefers current text while recovering the original pre-summary parent and branch links', () => {
    const root = message('u1', 'user', 'original question', { children: ['a1', 'a2'] });
    const original = message('a1', 'assistant', 'old text', { parentId: 'u1' });
    const alternate = message('a2', 'assistant', 'alternate answer', { parentId: 'u1' });
    const summary = message('summary', 'assistant', 'derived summary', { meta: { kind: 'context-summary' } });
    const live = message('a1', 'assistant', 'edited text', { parentId: 'summary' });
    const before = JSON.stringify([root, original, alternate, summary, live]);
    const result = getRetainedConversationMessages({ archivedMessages: [root, original, alternate], messages: [summary, live] });
    expect(result.map(item => item.id)).toEqual(['u1', 'a1', 'a2']);
    expect(result.find(item => item.id === 'a1')).toMatchObject({ content: 'edited text', parentId: 'u1' });
    expect(result.find(item => item.id === 'u1')?.children).toEqual(['a1', 'a2']);
    expect(JSON.stringify([root, original, alternate, summary, live])).toBe(before);
  });

  it('never resurrects an archived successful version over a cleared or failed live version', () => {
    const archived = [message('a1', 'assistant', 'old fact'), message('a2', 'assistant', 'another old fact')];
    expect(getRetainedConversationMessages({
      archivedMessages: archived,
      messages: [message('a1', 'assistant', ''), message('a2', 'assistant', 'request failed', { meta: { taskError: 'EIO' } })],
    })).toEqual([]);
  });

  it('excludes summaries, injected rules and unsuccessful outputs but retains original user instructions', () => {
    const originals = [
      message('user', 'user', '请记住“（已停止生成）”是提示文字'),
      message('system', 'system', '用户自己保存的系统要求'),
      message('attachment', 'user', '', { files: [{ name: 'notes.pdf', path: '/fixture/notes.pdf', size: 10, type: 'application/pdf' }] }),
    ];
    const generated: Message[] = [
      message('summary', 'assistant', 'summary', { meta: { kind: 'context-summary' } }),
      message('legacy-summary', 'assistant', '【上下文摘要】\nsummary'),
      message('memory-1', 'system', 'injected memory', { model: 'myagent-memory' }),
      message('wsctx-1', 'system', 'injected workspace', { model: 'workspace' }),
      message('vecctx-1', 'system', 'retrieved snippet', { model: 'vector-rag' }),
      message('role-pack-1', 'system', 'role instructions', { model: 'role-pack:lawyer-cn' }),
      message('failed', 'assistant', 'request failed', { meta: { taskError: 'failed' } }),
      message('cancelled', 'assistant', 'partial response\n\n（已停止生成）'),
      message('stopped', 'assistant', '(Generation stopped)'),
      message('artifact', 'assistant', 'unfinished file', { exportHint: { status: 'failed' } }),
      message('pack', 'assistant', 'interrupted task', { meta: { professionalPack: { packId: 'lawyer-cn', taskId: 't', status: 'interrupted' } } }),
      message('bubble', 'assistant', ''),
    ];
    expect(getRetainedConversationMessages({ messages: [...originals, ...generated] }).map(item => item.id)).toEqual(originals.map(item => item.id));
  });

  it('bridges excluded transient parents without manufacturing a single path across branches', () => {
    const result = getRetainedConversationMessages({ messages: [
      message('user', 'user', 'question'),
      message('wsctx-1', 'system', 'temporary', { model: 'workspace', parentId: 'user' }),
      message('a1', 'assistant', 'first', { parentId: 'wsctx-1' }),
      message('a2', 'assistant', 'second', { parentId: 'user' }),
    ] });
    expect(result.find(item => item.id === 'user')?.children).toEqual(['a1', 'a2']);
    expect(result.find(item => item.id === 'a1')?.parentId).toBe('user');
    expect(result.find(item => item.id === 'a2')?.parentId).toBe('user');
  });

  it('accepts legacy sessions without archives and ignores malformed optional archive entries', () => {
    const live = message('current');
    expect(getRetainedConversationMessages({ messages: [live] }).map(item => item.id)).toEqual(['current']);
    expect(getRetainedConversationMessages({ messages: [live], archivedMessages: [null, { id: 'bad' }] as unknown as Message[] }).map(item => item.id)).toEqual(['current']);
  });
});
