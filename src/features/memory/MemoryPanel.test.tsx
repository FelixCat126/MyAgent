import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryPanel } from './MemoryPanel';
import { useMemoryStore } from './store';
import { useGlobalMemoryStore } from './globalMemoryStore';
import { useChatStore } from '../../store/chatStore';
import { useSettingStore } from '../../store/settingStore';
import type { GlobalAutomaticMemory, GlobalMemoryHit } from './globalMemoryTypes';
import type { ChatSession } from '../../types';

const indexApi = vi.hoisted(() => ({ search: vi.fn(), syncSessions: vi.fn() }));
vi.mock('./globalMemoryIndex', () => ({ globalMemoryIndex: indexApi }));

const source = { sessionId: 'source-chat', messageId: 'source-message', title: '文档导出约定', timestamp: 1, role: 'user' as const };
const point: GlobalAutomaticMemory = { id: 'point', kind: 'preference', content: '法律文档优先导出 Word，并保留来源。', topicKey: 'export', scopeKey: 'global', global: true, source };
const hit: GlobalMemoryHit = { ...point, score: 1 };
const sourceSession: ChatSession = { id: source.sessionId, title: source.title, messages: [{ id: source.messageId, role: 'user', content: point.content, timestamp: 1, model: '' }], createdAt: 1, updatedAt: 1 };
const otherSession: ChatSession = { id: 'current-chat', title: '新对话', messages: [], createdAt: 2, updatedAt: 2 };

beforeEach(() => {
  vi.useRealTimers();
  indexApi.search.mockReset().mockReturnValue([]);
  indexApi.syncSessions.mockReset().mockResolvedValue(undefined);
  useSettingStore.setState({ locale: 'zh' });
  useMemoryStore.setState({ cards: [] });
  useGlobalMemoryStore.setState({
    enabled: true,
    excludedSessionIds: [],
    forgottenSources: [],
    automaticMemories: [point],
    stats: { sessions: 2, messages: 12, memories: 1, indexing: false, ready: true, lastIndexedAt: 1 },
  });
  useChatStore.setState({ sessions: [sourceSession, otherSession], currentSessionId: otherSession.id, loadingSessionIds: new Set(), compressingSessionIds: new Set() });
});

afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe('memory settings', () => {
  it('explains local indexing and selected-model sharing without starting an index or model call', () => {
    const callModel = vi.spyOn(window.electron, 'callModel');
    render(<MemoryPanel />);
    expect(screen.getByRole('switch', { name: '全局记忆' })).toBeChecked();
    expect(screen.getByText(/相关片段会交给你当前选择的模型/)).toBeInTheDocument();
    expect(screen.getByText('已索引 2 个对话')).toBeInTheDocument();
    expect(screen.getByText('12 条历史消息')).toBeInTheDocument();
    expect(screen.getByText('1 条自动要点')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('索引就绪');
    expect(indexApi.syncSessions).not.toHaveBeenCalled();
    expect(indexApi.search).not.toHaveBeenCalled();
    expect(callModel).not.toHaveBeenCalled();
  });

  it('keeps manual memory CRUD, sensitivity, toggles and expiry cleanup while global memory is off', () => {
    render(<MemoryPanel />);
    fireEvent.click(screen.getByRole('switch', { name: '全局记忆' }));
    expect(useGlobalMemoryStore.getState().enabled).toBe(false);
    expect(screen.getByRole('button', { name: '重新索引' })).toBeDisabled();
    fireEvent.change(screen.getByRole('textbox', { name: '记忆内容' }), { target: { value: '手工保存的偏好' } });
    fireEvent.click(screen.getByRole('checkbox', { name: '敏感内容（不自动注入）' }));
    fireEvent.click(screen.getByRole('button', { name: '保存记忆' }));
    expect(useMemoryStore.getState().cards[0]).toMatchObject({ content: '手工保存的偏好', sensitive: true, enabled: true });
    fireEvent.click(screen.getByRole('button', { name: '编辑' }));
    fireEvent.change(screen.getByRole('textbox', { name: '记忆内容' }), { target: { value: '更新的手工偏好' } });
    fireEvent.click(screen.getByRole('button', { name: '保存修改' }));
    fireEvent.click(screen.getByRole('checkbox', { name: '更新的手工偏好 enabled' }));
    expect(useMemoryStore.getState().cards[0]).toMatchObject({ content: '更新的手工偏好', enabled: false });
    fireEvent.click(screen.getByRole('button', { name: '删除记忆 更新的手工偏好' }));
    expect(useMemoryStore.getState().cards).toEqual([]);
    act(() => { useMemoryStore.getState().createMemory({ content: '已过期', kind: 'fact', source: 'user-explicit', sensitive: false, enabled: true, expiresAt: 1 }); });
    fireEvent.click(screen.getByRole('button', { name: '清理过期记忆' }));
    expect(useMemoryStore.getState().cards).toEqual([]);
    expect(indexApi.syncSessions).not.toHaveBeenCalled();
  });

  it('changes only the global switch, leaving manual memories and forgotten settings intact', () => {
    const card = useMemoryStore.getState().createMemory({ content: '保留手工记忆', kind: 'preference', source: 'user-explicit', sensitive: false, enabled: true });
    useGlobalMemoryStore.setState({ excludedSessionIds: ['old-source'], forgottenSources: ['forgotten-item'] });
    render(<MemoryPanel />);
    fireEvent.click(screen.getByRole('switch', { name: '全局记忆' }));
    fireEvent.click(screen.getByRole('switch', { name: '全局记忆' }));
    expect(useMemoryStore.getState().cards).toEqual([card]);
    expect(useGlobalMemoryStore.getState()).toMatchObject({ enabled: true, excludedSessionIds: ['old-source'], forgottenSources: ['forgotten-item'] });
  });

  it('updates the index only on request and preserves exclusions and forgotten sources', async () => {
    const busy = new Set([source.sessionId]);
    useChatStore.setState({ loadingSessionIds: busy });
    useGlobalMemoryStore.setState({ excludedSessionIds: ['excluded-chat'], forgottenSources: ['forgotten-item'] });
    render(<MemoryPanel />);
    fireEvent.click(screen.getByRole('button', { name: '重新索引' }));
    await waitFor(() => expect(indexApi.syncSessions).toHaveBeenCalledWith([sourceSession, otherSession], { busySessionIds: busy }));
    expect(await screen.findByText(/记忆索引已更新/)).toBeInTheDocument();
    expect(useGlobalMemoryStore.getState()).toMatchObject({ excludedSessionIds: ['excluded-chat'], forgottenSources: ['forgotten-item'] });
  });

  it('shows a retryable update failure and returns the control to its enabled state', async () => {
    indexApi.syncSessions.mockRejectedValue(new Error('fixture failure'));
    render(<MemoryPanel />);
    fireEvent.click(screen.getByRole('button', { name: '重新索引' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('暂时无法更新记忆索引');
    expect(screen.getByRole('button', { name: '重新索引' })).toBeEnabled();
  });

  it('previews relevant sources locally and switches to the source conversation', async () => {
    indexApi.search.mockReturnValue([hit]);
    const callModel = vi.spyOn(window.electron, 'callModel');
    render(<MemoryPanel />);
    fireEvent.change(screen.getByRole('searchbox', { name: '检索预览' }), { target: { value: '导出 Word' } });
    fireEvent.click(screen.getByRole('button', { name: '查找' }));
    const results = await screen.findByLabelText('检索结果');
    expect(within(results).getByText(point.content)).toBeInTheDocument();
    expect(indexApi.search).toHaveBeenCalledWith(expect.objectContaining({ query: '导出 Word', sessions: [sourceSession, otherSession], maxResults: 6 }));
    fireEvent.click(within(results).getByRole('button', { name: '查看来源对话' }));
    expect(useChatStore.getState().currentSessionId).toBe(source.sessionId);
    expect(screen.getByText(/已切换到来源对话/)).toBeInTheDocument();
    expect(callModel).not.toHaveBeenCalled();
  });

  it('forgets an automatic source and refreshes its preview without changing the conversation', async () => {
    indexApi.search.mockReturnValueOnce([hit]).mockReturnValue([]);
    const originalSessions = useChatStore.getState().sessions;
    render(<MemoryPanel />);
    fireEvent.change(screen.getByRole('searchbox', { name: '检索预览' }), { target: { value: '导出' } });
    fireEvent.click(screen.getByRole('button', { name: '查找' }));
    const results = await screen.findByLabelText('检索结果');
    fireEvent.click(within(results).getByRole('button', { name: '忘记此条' }));
    await waitFor(() => expect(useGlobalMemoryStore.getState().automaticMemories).toEqual([]));
    expect(useGlobalMemoryStore.getState().forgottenSources).toHaveLength(1);
    expect(within(results).queryByText(point.content)).toBeNull();
    expect(useChatStore.getState().sessions).toBe(originalSessions);
    fireEvent.click(screen.getByRole('button', { name: '重新索引' }));
    await screen.findByText(/记忆索引已更新/);
    expect(useGlobalMemoryStore.getState().forgottenSources).toHaveLength(1);
    expect(screen.queryByText(point.content)).toBeNull();
  });

  it('keeps manual memory controls available when preview fails and supports retrying the same query', async () => {
    indexApi.search.mockImplementationOnce(() => { throw new Error('fixture index failure'); }).mockReturnValue([hit]);
    render(<MemoryPanel />);
    fireEvent.change(screen.getByRole('searchbox', { name: '检索预览' }), { target: { value: '导出' } });
    fireEvent.click(screen.getByRole('button', { name: '查找' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('暂时无法检索记忆');
    expect(screen.getByRole('button', { name: '保存记忆' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: '查找' }));
    await waitFor(() => expect(within(screen.getByLabelText('检索结果')).getByText(point.content)).toBeInTheDocument());
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('coalesces streaming conversation updates instead of searching on every token', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    indexApi.search.mockReturnValue([hit]);
    render(<MemoryPanel />);
    fireEvent.change(screen.getByRole('searchbox', { name: '检索预览' }), { target: { value: '导出' } });
    fireEvent.click(screen.getByRole('button', { name: '查找' }));
    expect(indexApi.search).toHaveBeenCalledTimes(1);
    for (let index = 0; index < 5; index++) {
      act(() => useChatStore.setState((state) => ({ sessions: state.sessions.map((session) => session.id === otherSession.id ? { ...session, updatedAt: index + 3, messages: [{ id: 'streaming', role: 'assistant', content: `token ${index}`, timestamp: 3, model: 'fixture' }] } : session) })));
      if (index < 4) await act(async () => { await vi.advanceTimersByTimeAsync(50); });
    }
    expect(indexApi.search).toHaveBeenCalledTimes(1);
    expect(within(screen.getByLabelText('检索结果')).queryByText(point.content)).toBeNull();
    expect(screen.getByText('正在更新检索预览…')).toBeInTheDocument();
    await act(async () => { await vi.advanceTimersByTimeAsync(199); });
    expect(indexApi.search).toHaveBeenCalledTimes(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(indexApi.search).toHaveBeenCalledTimes(2);
    expect(within(screen.getByLabelText('检索结果')).getByText(point.content)).toBeInTheDocument();
  });

  it('excludes a whole source conversation and keeps its original chat', () => {
    render(<MemoryPanel />);
    fireEvent.click(screen.getByRole('button', { name: '排除来源对话' }));
    expect(useGlobalMemoryStore.getState().excludedSessionIds).toContain(source.sessionId);
    expect(screen.queryByText(point.content)).toBeNull();
    expect(screen.getByText('已排除 1 个来源对话')).toBeInTheDocument();
    expect(useChatStore.getState().sessions).toContain(sourceSession);
  });

  it('requires an explicit include action to undo a source exclusion and keeps individually forgotten sources', () => {
    useGlobalMemoryStore.setState({ excludedSessionIds: [source.sessionId], forgottenSources: ['already-forgotten'], automaticMemories: [] });
    render(<MemoryPanel />);
    fireEvent.click(screen.getByText('已排除 1 个来源对话'));
    fireEvent.click(screen.getByRole('button', { name: '重新纳入' }));
    expect(useGlobalMemoryStore.getState().excludedSessionIds).toEqual([]);
    expect(useGlobalMemoryStore.getState().forgottenSources).toEqual(['already-forgotten']);
    expect(useGlobalMemoryStore.getState().automaticMemories).toEqual([]);
    expect(indexApi.syncSessions).not.toHaveBeenCalled();
  });

  it('hides scoped cards, search excerpts and excluded-source titles from ordinary settings', async () => {
    const privateSource = { ...source, sessionId: 'private-chat', messageId: 'private-message', title: '受保护案件标题', projectId: 'private-case' };
    const privatePoint: GlobalAutomaticMemory = { ...point, id: 'private-point', content: '受保护案件的专属内容', scopeKey: '["private-case",""]', global: true, source: privateSource };
    const privateSession: ChatSession = { ...sourceSession, id: privateSource.sessionId, title: privateSource.title, projectId: privateSource.projectId, messages: [{ ...sourceSession.messages[0], id: privateSource.messageId, content: privatePoint.content }] };
    useChatStore.setState({ sessions: [sourceSession, otherSession, privateSession] });
    useGlobalMemoryStore.setState({ automaticMemories: [point, privatePoint], excludedSessionIds: [privateSession.id] });
    indexApi.search.mockReturnValue([{ ...privatePoint, score: 1 }]);
    render(<MemoryPanel />);
    expect(screen.queryByText(privatePoint.content)).toBeNull();
    expect(screen.queryByText(privateSource.title)).toBeNull();
    expect(screen.getByText('1 条自动要点')).toBeInTheDocument();
    fireEvent.change(screen.getByRole('searchbox', { name: '检索预览' }), { target: { value: '案件' } });
    fireEvent.click(screen.getByRole('button', { name: '查找' }));
    await waitFor(() => expect(indexApi.search).toHaveBeenCalled());
    expect(screen.queryByText(privatePoint.content)).toBeNull();
    expect(screen.queryByText(privateSource.title)).toBeNull();
    expect(indexApi.search).toHaveBeenCalledWith(expect.objectContaining({ sessionId: otherSession.id, projectId: undefined, workspaceId: undefined }));
  });

  it('shows the active scope and general preferences while keeping other scopes hidden', async () => {
    const sourceA = { ...source, sessionId: 'case-a-chat', messageId: 'a-message', title: '甲案件来源', projectId: 'case-a' };
    const sourceB = { ...source, sessionId: 'case-b-chat', messageId: 'b-message', title: '乙案件来源', workspaceId: 'case-b' };
    const memoryA: GlobalAutomaticMemory = { ...point, id: 'point-a', kind: 'decision', content: '甲案件的约定', scopeKey: '["case-a",""]', global: false, source: sourceA };
    const memoryB: GlobalAutomaticMemory = { ...point, id: 'point-b', kind: 'decision', content: '乙案件的约定', scopeKey: '["","case-b"]', global: false, source: sourceB };
    const sessionA: ChatSession = { ...sourceSession, id: sourceA.sessionId, title: sourceA.title, projectId: sourceA.projectId, messages: [{ ...sourceSession.messages[0], id: sourceA.messageId, content: memoryA.content }] };
    const sessionB: ChatSession = { ...sourceSession, id: sourceB.sessionId, title: sourceB.title, workspaceId: sourceB.workspaceId, messages: [{ ...sourceSession.messages[0], id: sourceB.messageId, content: memoryB.content }] };
    useChatStore.setState({ sessions: [sourceSession, sessionA, sessionB], currentSessionId: sessionA.id });
    useGlobalMemoryStore.setState({ automaticMemories: [point, memoryA, memoryB] });
    indexApi.search.mockReturnValue([hit, { ...memoryA, score: 2 }, { ...memoryB, score: 3 }]);
    render(<MemoryPanel />);
    expect(screen.getByText(point.content)).toBeInTheDocument();
    expect(screen.getByText(memoryA.content)).toBeInTheDocument();
    expect(screen.queryByText(memoryB.content)).toBeNull();
    expect(screen.queryByText(sourceB.title)).toBeNull();
    fireEvent.change(screen.getByRole('searchbox', { name: '检索预览' }), { target: { value: '约定' } });
    fireEvent.click(screen.getByRole('button', { name: '查找' }));
    const results = await screen.findByLabelText('检索结果');
    expect(within(results).getByText(memoryA.content)).toBeInTheDocument();
    expect(within(results).getByText(point.content)).toBeInTheDocument();
    expect(within(results).queryByText(memoryB.content)).toBeNull();
    expect(indexApi.search).toHaveBeenCalledWith(expect.objectContaining({ sessionId: sessionA.id, projectId: sourceA.projectId, workspaceId: undefined }));
  });

  it('immediately hides stale global cards when their live conversation moves into a protected scope', () => {
    render(<MemoryPanel />);
    expect(screen.getByText(point.content)).toBeInTheDocument();
    act(() => useChatStore.setState({ sessions: [{ ...sourceSession, projectId: 'protected-case' }, otherSession] }));
    expect(screen.queryByText(point.content)).toBeNull();
    expect(screen.queryByText(source.title)).toBeNull();
  });

  it('loads an archived original only on request and clears it when its scope is no longer available', () => {
    const original = { ...sourceSession.messages[0], content: `${point.content}\nORIGINAL_ARCHIVED_PROVENANCE` };
    const archived: ChatSession = { ...sourceSession, messages: [{ id: 'ctx-summary', role: 'assistant', model: 'context-compress', content: '【上下文摘要】较早内容已经压缩。', meta: { kind: 'context-summary' }, timestamp: 2 }], archivedMessages: [original] };
    useChatStore.setState({ sessions: [archived, otherSession] });
    render(<MemoryPanel />);
    expect(screen.queryByText(/ORIGINAL_ARCHIVED_PROVENANCE/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '查看原文' }));
    const preview = screen.getByRole('region', { name: '来源原文' });
    expect(preview).toHaveTextContent('ORIGINAL_ARCHIVED_PROVENANCE');
    expect(useChatStore.getState().sessions[0]).toBe(archived);
    act(() => useChatStore.setState({ sessions: [{ ...archived, workspaceId: 'protected-workspace' }, otherSession] }));
    expect(screen.queryByRole('region', { name: '来源原文' })).toBeNull();
    expect(screen.queryByText(/ORIGINAL_ARCHIVED_PROVENANCE/)).toBeNull();
  });

  it('reports an unavailable original without breaking the memory controls', () => {
    useChatStore.setState({ sessions: [{ ...sourceSession, messages: [] }, otherSession] });
    render(<MemoryPanel />);
    fireEvent.click(screen.getByRole('button', { name: '查看原文' }));
    expect(screen.getByText('来源原文已不可用。')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: '来源原文' })).toBeNull();
    expect(screen.getByRole('button', { name: '保存记忆' })).toBeEnabled();
  });

  it('presents the new controls and sharing explanation in English', () => {
    useSettingStore.setState({ locale: 'en' });
    render(<MemoryPanel />);
    expect(screen.getByRole('switch', { name: 'Global memory' })).toBeChecked();
    expect(screen.getByRole('button', { name: 'Reindex conversations' })).toBeInTheDocument();
    expect(screen.getByText(/Relevant excerpts are sent to your currently selected model/)).toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: 'Search preview' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Forget this source' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save memory' })).toBeInTheDocument();
  });
});
