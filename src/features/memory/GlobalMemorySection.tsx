import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FiExternalLink, FiRefreshCw, FiSearch } from 'react-icons/fi';
import { useChatStore } from '../../store/chatStore';
import type { ChatSession } from '../../types';
import { getRetainedConversationMessages } from '../../utils/conversationHistory';
import { globalMemoryIndex } from './globalMemoryIndex';
import { isGlobalMemorySourceForgotten, useGlobalMemoryStore } from './globalMemoryStore';
import { globalMemoryScopeKey, type GlobalMemoryHit } from './globalMemoryTypes';

const buttonClass = 'rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs text-stone-700 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-600 dark:text-slate-200';

export const GlobalMemorySection: React.FC<{ zh: boolean }> = ({ zh }) => {
  const { enabled, excludedSessionIds, forgottenSources, automaticMemories, stats, setEnabled, setSessionExcluded, forgetSource } = useGlobalMemoryStore();
  const sessions = useChatStore((state) => state.sessions);
  const currentSessionId = useChatStore((state) => state.currentSessionId);
  const switchSession = useChatStore((state) => state.switchSession);
  const sessionById = useMemo(() => new Map(sessions.map((session) => [session.id, session])), [sessions]);
  const currentSession = currentSessionId ? sessionById.get(currentSessionId) : undefined;
  const currentScope = globalMemoryScopeKey(currentSession ?? {});
  const generalScope = globalMemoryScopeKey({});
  const [query, setQuery] = useState('');
  const [searchedQuery, setSearchedQuery] = useState('');
  const [searchAttempt, setSearchAttempt] = useState(0);
  const [searching, setSearching] = useState(false);
  const [hits, setHits] = useState<GlobalMemoryHit[]>([]);
  const [shownMemories, setShownMemories] = useState(12);
  const [updating, setUpdating] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [sourcePreview, setSourcePreview] = useState<{ source: GlobalMemoryHit['source']; session: ChatSession; content: string; truncated: boolean } | null>(null);
  const previousSearchInputs = useRef<unknown[]>([]);

  useEffect(() => { setSourcePreview(null); }, [currentScope]);

  useEffect(() => {
    const inputs = [enabled, searchedQuery, searchAttempt, currentSession?.id, currentSession?.projectId, currentSession?.workspaceId, automaticMemories, excludedSessionIds, forgottenSources, stats.lastIndexedAt, zh];
    const immediate = inputs.some((value, index) => value !== previousSearchInputs.current[index]);
    previousSearchInputs.current = inputs;
    if (!enabled || !searchedQuery) {
      setHits([]);
      setSearching(false);
      return;
    }
    const search = () => {
      try {
        const latest = useChatStore.getState();
        const selected = latest.sessions.find((session) => session.id === latest.currentSessionId);
        setHits(globalMemoryIndex.search({ query: searchedQuery, sessions: latest.sessions, sessionId: selected?.id, projectId: selected?.projectId, workspaceId: selected?.workspaceId, maxResults: 6, maxChars: 6000 }));
      } catch {
        setHits([]);
        setError(zh ? '暂时无法检索记忆，请重试。' : 'Could not search memories. Please try again.');
      } finally {
        setSearching(false);
      }
    };
    if (immediate) {
      search();
      return;
    }
    // Streaming changes session objects on every token. Hide stale excerpts now,
    // then coalesce preview work until the conversation has been idle briefly.
    setHits([]);
    setSearching(true);
    const timer = setTimeout(search, 200);
    return () => clearTimeout(timer);
  }, [enabled, searchedQuery, searchAttempt, sessions, currentSession?.id, currentSession?.projectId, currentSession?.workspaceId, automaticMemories, excludedSessionIds, forgottenSources, stats.lastIndexedAt, zh]);

  const refresh = async () => {
    if (!enabled || updating || stats.indexing) return;
    setUpdating(true);
    setNotice('');
    setError('');
    try {
      const chat = useChatStore.getState();
      await globalMemoryIndex.syncSessions(chat.sessions, { busySessionIds: new Set([...chat.loadingSessionIds, ...chat.compressingSessionIds]) });
      if (!useGlobalMemoryStore.getState().enabled) return;
      setNotice(zh ? '记忆索引已更新，已忘记的内容和排除的来源不会恢复。' : 'Memory index updated. Forgotten content and excluded conversations stay excluded.');
      if (searchedQuery) {
        const latest = useChatStore.getState();
        const selected = latest.sessions.find((session) => session.id === latest.currentSessionId);
        setHits(globalMemoryIndex.search({ query: searchedQuery, sessions: latest.sessions, sessionId: selected?.id, projectId: selected?.projectId, workspaceId: selected?.workspaceId, maxResults: 6, maxChars: 6000 }));
      }
    } catch {
      setError(zh ? '暂时无法更新记忆索引，请稍后重试。' : 'Could not update the memory index. Please try again.');
    } finally {
      setUpdating(false);
    }
  };

  const openSource = (sessionId: string) => {
    if (!sessions.some((session) => session.id === sessionId)) {
      setNotice(zh ? '来源对话已不可用。' : 'The source conversation is no longer available.');
      return;
    }
    switchSession(sessionId);
    setNotice(zh ? '已切换到来源对话，关闭设置即可查看。' : 'Source conversation selected. Close settings to view it.');
  };

  const forget = (sessionId: string, messageId: string) => {
    forgetSource(sessionId, messageId);
    setSourcePreview(null);
    setNotice(zh ? '已忘记此条来源；重新索引不会恢复它，原对话仍保留。' : 'This source has been forgotten and will stay excluded after indexing. The original conversation is kept.');
  };

  const exclude = (sessionId: string) => {
    setSessionExcluded(sessionId, true);
    setSourcePreview(null);
    setNotice(zh ? '已将该来源对话排除在全局记忆之外，原对话仍保留。' : 'This conversation is excluded from global memory. The original conversation is kept.');
  };

  const previewOriginal = (source: GlobalMemoryHit['source']) => {
    const session = sessionById.get(source.sessionId);
    const original = session && getRetainedConversationMessages(session).find((message) => message.id === source.messageId);
    if (!session || !original) {
      setSourcePreview(null);
      setNotice(zh ? '来源原文已不可用。' : 'The original source message is no longer available.');
      return;
    }
    setSourcePreview({ source, session, content: original.content.slice(0, 50_000), truncated: original.content.length > 50_000 });
    setNotice('');
  };

  const sourceActions = (source: GlobalMemoryHit['source']) => (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <button type="button" className={buttonClass} onClick={() => openSource(source.sessionId)}><FiExternalLink className="mr-1 inline" aria-hidden="true" />{zh ? '查看来源对话' : 'Open source conversation'}</button>
      <button type="button" className={buttonClass} onClick={() => previewOriginal(source)}>{zh ? '查看原文' : 'View original message'}</button>
      <button type="button" className={buttonClass} onClick={() => forget(source.sessionId, source.messageId)}>{zh ? '忘记此条' : 'Forget this source'}</button>
      <button type="button" className={buttonClass} onClick={() => exclude(source.sessionId)}>{zh ? '排除来源对话' : 'Exclude source conversation'}</button>
    </div>
  );

  const status = !enabled ? (zh ? '已关闭' : 'Off') : stats.indexing || updating ? (zh ? '正在更新索引…' : 'Updating index…') : stats.ready ? (zh ? '索引就绪' : 'Index ready') : (zh ? '等待建立索引' : 'Waiting for indexing');
  // Source scope is checked against the live conversation as well as its stored
  // metadata, so stale cards cannot expose a conversation moved to another case.
  const sourceScope = (source: GlobalMemoryHit['source']): string | null => {
    const session = sessionById.get(source.sessionId);
    const scope = globalMemoryScopeKey(source);
    return session && globalMemoryScopeKey(session) === scope ? scope : null;
  };
  const visibleMemories = automaticMemories.filter((memory) => {
    if (isGlobalMemorySourceForgotten({ excludedSessionIds, forgottenSources }, memory.source)) return false;
    const scope = sourceScope(memory.source);
    return scope !== null && (scope === currentScope || scope === generalScope && memory.kind === 'preference' && memory.global);
  });
  const visibleHits = hits.filter((hit) => {
    const scope = sourceScope(hit.source);
    return scope !== null && !isGlobalMemorySourceForgotten({ excludedSessionIds, forgottenSources }, hit.source)
      && (scope === currentScope || scope === generalScope && hit.kind === 'preference' && visibleMemories.some((memory) => memory.id === hit.id && memory.global));
  });
  const visibleExcludedSessions = excludedSessionIds.flatMap((id) => {
    const session = sessionById.get(id);
    return session && globalMemoryScopeKey(session) === currentScope ? [session] : [];
  });
  const visiblePreview = sourcePreview && sessionById.get(sourcePreview.source.sessionId) === sourcePreview.session
    && !isGlobalMemorySourceForgotten({ excludedSessionIds, forgottenSources }, sourcePreview.source)
    && (sourceScope(sourcePreview.source) === currentScope
      || sourceScope(sourcePreview.source) === generalScope && visibleMemories.some((memory) => memory.kind === 'preference' && memory.global && memory.source.sessionId === sourcePreview.source.sessionId && memory.source.messageId === sourcePreview.source.messageId))
    ? sourcePreview : null;

  return (
    <section aria-labelledby="global-memory-heading" className="space-y-3 rounded-xl border border-stone-200 p-3 dark:border-slate-700" data-testid="global-memory-section">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 id="global-memory-heading" className="text-sm font-medium">{zh ? '全局记忆' : 'Global memory'}</h3>
          <p className="mt-1 text-xs leading-relaxed text-stone-500 dark:text-slate-400">{zh ? '在本机索引历史对话和自动整理要点，帮助新对话延续之前的背景。回答时，相关片段会交给你当前选择的模型。' : 'Indexes past conversations and organizes key points on this device so new conversations can retain context. Relevant excerpts are sent to your currently selected model when it answers.'}</p>
        </div>
        <label className="flex shrink-0 items-center gap-2 text-xs">
          <input type="checkbox" role="switch" aria-label={zh ? '全局记忆' : 'Global memory'} checked={enabled} onChange={(event) => { setEnabled(event.target.checked); setNotice(''); setError(''); }} />
          {enabled ? (zh ? '开启' : 'On') : (zh ? '关闭' : 'Off')}
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-stone-600 dark:text-slate-300">
        <span role="status">{status}</span>
        <span>{zh ? `已索引 ${stats.sessions} 个对话` : `${stats.sessions} conversations indexed`}</span>
        <span>{zh ? `${stats.messages} 条历史消息` : `${stats.messages} historical messages`}</span>
        <span>{zh ? `${visibleMemories.length} 条自动要点` : `${visibleMemories.length} automatic key points`}</span>
        {stats.lastIndexedAt ? <span>{zh ? '最近更新：' : 'Last updated: '}{new Date(stats.lastIndexedAt).toLocaleString(zh ? 'zh-CN' : 'en-US')}</span> : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={buttonClass} disabled={!enabled || updating || stats.indexing} onClick={() => { void refresh(); }}><FiRefreshCw className="mr-1 inline" aria-hidden="true" />{zh ? '重新索引' : 'Reindex conversations'}</button>
        <p className="text-xs text-stone-500 dark:text-slate-400">{zh ? '关闭后停止使用全局记忆，手工保存的记忆仍按原设置生效。' : 'Turning this off stops global memory. Manually saved memories continue to follow their own settings.'}</p>
      </div>

      <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); setSearchedQuery(query.trim()); setSearchAttempt((attempt) => attempt + 1); setNotice(''); setError(''); }}>
        <label htmlFor="memory-search" className="block text-xs font-medium">{zh ? '检索预览' : 'Search preview'}</label>
        <div className="flex items-center gap-2">
          <input id="memory-search" type="search" disabled={!enabled} className="min-w-0 flex-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-900" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={zh ? '输入主题，查看可能用到的历史记忆' : 'Enter a topic to preview relevant memories'} />
          <button type="submit" className={buttonClass} disabled={!enabled || !query.trim()}><FiSearch className="mr-1 inline" aria-hidden="true" />{zh ? '查找' : 'Search'}</button>
        </div>
        <p className="text-xs text-stone-500 dark:text-slate-400">{zh ? '预览仅在本机查找当前范围内的记忆和通用偏好，不会调用模型。' : 'Preview searches locally within the current context and general preferences, without calling a model.'}</p>
      </form>
      {enabled && searchedQuery ? <div className="space-y-2" aria-label={zh ? '检索结果' : 'Search results'}>
        {visibleHits.length ? visibleHits.map((hit) => <article key={hit.id} className="rounded-lg bg-stone-50 p-3 dark:bg-slate-800/60">
          <p className="break-words whitespace-pre-wrap text-xs leading-relaxed">{hit.content}</p>
          <p className="mt-2 break-words text-[11px] text-stone-500 dark:text-slate-400">{zh ? '来源：' : 'Source: '}{hit.source.title || (zh ? '未命名对话' : 'Untitled conversation')} · {new Date(hit.source.timestamp).toLocaleDateString(zh ? 'zh-CN' : 'en-US')}</p>
          {sourceActions(hit.source)}
        </article>) : <p className="text-xs text-stone-500 dark:text-slate-400">{searching ? (zh ? '正在更新检索预览…' : 'Updating search preview…') : (zh ? '未找到相关记忆。可以换个主题或更新索引。' : 'No matching memories. Try another topic or update the index.')}</p>}
      </div> : null}

      <div className="space-y-2">
        <h4 className="text-xs font-medium">{zh ? '自动整理的要点' : 'Automatic key points'}</h4>
        <p className="text-xs text-stone-500 dark:text-slate-400">{zh ? '历史要点只作背景，可逐条忘记或排除整个来源对话。重新索引不会恢复已忘记的内容。' : 'Past key points provide background. Forget individual sources or exclude a whole conversation. Reindexing does not restore forgotten content.'}</p>
        {visibleMemories.length ? visibleMemories.slice(0, shownMemories).map((memory) => <article key={memory.id} className="rounded-lg border border-stone-200 p-3 dark:border-slate-700">
          <p className="mb-1 text-[10px] text-stone-500 dark:text-slate-400">{memory.kind === 'preference' ? (zh ? '偏好' : 'Preference') : (zh ? '决定与约定' : 'Decision')} · {memory.source.title || (zh ? '未命名对话' : 'Untitled conversation')}</p>
          <p className="break-words whitespace-pre-wrap text-xs leading-relaxed">{memory.content}</p>
          {sourceActions(memory.source)}
        </article>) : <p className="text-xs text-stone-500 dark:text-slate-400">{zh ? '尚无自动要点；可继续对话，或更新现有对话的索引。' : 'No automatic key points yet. Continue a conversation or update the index of existing conversations.'}</p>}
        {visibleMemories.length > shownMemories ? <button type="button" className={buttonClass} onClick={() => setShownMemories((count) => count + 12)}>{zh ? '查看更多要点' : 'Show more key points'}</button> : null}
      </div>

      {visiblePreview ? <section aria-label={zh ? '来源原文' : 'Original source message'} className="space-y-2 rounded-lg border border-stone-300 bg-stone-50 p-3 dark:border-slate-600 dark:bg-slate-800/60">
        <div className="flex items-center justify-between gap-2"><h4 className="text-xs font-medium">{zh ? '来源原文' : 'Original source message'} · {visiblePreview.source.title}</h4><button type="button" className={`${buttonClass} shrink-0`} onClick={() => setSourcePreview(null)}>{zh ? '收起原文' : 'Close original message'}</button></div>
        <pre className="max-h-64 overflow-y-auto whitespace-pre-wrap break-words font-sans text-xs leading-relaxed">{visiblePreview.content}</pre>
        {visiblePreview.truncated ? <p className="text-xs text-stone-500 dark:text-slate-400">{zh ? '原文较长，此处显示前 50,000 个字符。' : 'This long message is limited to the first 50,000 characters here.'}</p> : null}
      </section> : null}

      {visibleExcludedSessions.length ? <details className="text-xs text-stone-500 dark:text-slate-400"><summary className="cursor-pointer">{zh ? `已排除 ${visibleExcludedSessions.length} 个来源对话` : `${visibleExcludedSessions.length} source conversations excluded`}</summary><ul className="mt-2 space-y-2">{visibleExcludedSessions.map((session) => <li key={session.id} className="flex items-center justify-between gap-2"><span className="break-words">{session.title}</span><button type="button" className={`${buttonClass} shrink-0`} onClick={() => { setSessionExcluded(session.id, false); setNotice(zh ? '已重新纳入该对话，单独忘记的条目仍保持忘记。' : 'This conversation is included again. Individually forgotten sources stay forgotten.'); }}>{zh ? '重新纳入' : 'Include again'}</button></li>)}</ul></details> : null}
      <p className="text-xs text-stone-600 dark:text-slate-300" aria-live="polite">{notice}</p>
      {error ? <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">{error}</p> : null}
    </section>
  );
};
