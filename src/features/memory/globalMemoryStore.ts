import { create } from 'zustand';
import { persist, type PersistStorage } from 'zustand/middleware';
import { zustandPersistJson } from '../../utils/zustandFileStorage';
import {
  globalMemoryScopeKey, globalMemorySessionKey, globalMemorySourceKey, isSensitiveGlobalMemoryText,
  type GlobalAutomaticMemory, type GlobalMemorySource, type GlobalMemoryStats,
} from './globalMemoryTypes';

const MAX_AUTOMATIC_MEMORIES = 120;
const GENERAL_SCOPE = globalMemoryScopeKey({});
type TopicRevision = { timestamp: number; sourceId: string };
interface PersistedGlobalMemory {
  enabled: boolean;
  excludedSessionIds: string[];
  forgottenSources: string[];
  automaticMemories: GlobalAutomaticMemory[];
  /** A deleted/forgotten correction must not revive an older superseded preference. */
  topicRevisions: Record<string, TopicRevision>;
}

export interface GlobalMemoryState extends PersistedGlobalMemory {
  stats: GlobalMemoryStats;
  setEnabled: (enabled: boolean) => void;
  setSessionExcluded: (sessionId: string, excluded: boolean) => void;
  forgetSource: (sessionId: string, messageId: string) => void;
  forgetSession: (sessionId: string) => void;
  clearAutomaticMemories: () => void;
  updateAutomaticMemories: (cards: readonly GlobalAutomaticMemory[]) => void;
  setStats: (stats: Partial<GlobalMemoryStats>) => void;
}

export const EMPTY_GLOBAL_MEMORY_STATS: GlobalMemoryStats = {
  sessions: 0, messages: 0, memories: 0, indexing: false, ready: false, lastIndexedAt: null,
};

export function isGlobalMemorySourceForgotten(
  state: Pick<GlobalMemoryState, 'forgottenSources' | 'excludedSessionIds'>,
  source: Pick<GlobalMemorySource, 'sessionId' | 'messageId'>,
): boolean {
  return state.excludedSessionIds.includes(source.sessionId)
    || state.forgottenSources.includes(globalMemorySessionKey(source.sessionId))
    || state.forgottenSources.includes(globalMemorySourceKey(source.sessionId, source.messageId));
}

function validCard(value: unknown): value is GlobalAutomaticMemory {
  if (!value || typeof value !== 'object') return false;
  const card = value as GlobalAutomaticMemory;
  return typeof card.id === 'string' && typeof card.content === 'string'
    && card.content.length > 0 && card.content.length <= 260 && !isSensitiveGlobalMemoryText(card.content)
    && (card.kind === 'preference' || card.kind === 'decision')
    && typeof card.topicKey === 'string' && typeof card.scopeKey === 'string'
    && typeof card.global === 'boolean' && !!card.source && card.source.role === 'user'
    && typeof card.source.sessionId === 'string' && typeof card.source.messageId === 'string'
    && typeof card.source.title === 'string' && !isSensitiveGlobalMemoryText(card.source.title)
    && Number.isFinite(card.source.timestamp);
}

const strings = (value: unknown): string[] => Array.isArray(value)
  ? [...new Set(value.filter((item): item is string => typeof item === 'string' && item.length > 0))] : [];

function normalizePersisted(value: unknown): PersistedGlobalMemory {
  const state = (value && typeof value === 'object' ? value : {}) as Partial<PersistedGlobalMemory>;
  const result: PersistedGlobalMemory = {
    enabled: state.enabled !== false,
    excludedSessionIds: strings(state.excludedSessionIds),
    forgottenSources: strings(state.forgottenSources),
    automaticMemories: [],
    topicRevisions: {},
  };
  if (state.topicRevisions && typeof state.topicRevisions === 'object') {
    for (const [key, revision] of Object.entries(state.topicRevisions)) {
      if (revision && Number.isFinite(revision.timestamp) && typeof revision.sourceId === 'string') {
        result.topicRevisions[key] = { timestamp: revision.timestamp, sourceId: revision.sourceId };
      }
    }
  }
  result.automaticMemories = (Array.isArray(state.automaticMemories) ? state.automaticMemories : [])
    .filter(validCard).filter(card => card.scopeKey === GENERAL_SCOPE && !card.source.projectId && !card.source.workspaceId)
    .filter(card => !isGlobalMemorySourceForgotten(result, card.source)).slice(0, MAX_AUTOMATIC_MEMORIES);
  return result;
}

const persistedCards = new WeakMap<GlobalAutomaticMemory[], GlobalAutomaticMemory[]>();
const persistedRevisions = new WeakMap<Record<string, TopicRevision>, Record<string, TopicRevision>>();
function persistentSelection(state: PersistedGlobalMemory): PersistedGlobalMemory {
  let automaticMemories = persistedCards.get(state.automaticMemories);
  if (!automaticMemories) {
    automaticMemories = state.automaticMemories.filter(card => card.scopeKey === GENERAL_SCOPE && !card.source.projectId && !card.source.workspaceId);
    persistedCards.set(state.automaticMemories, automaticMemories);
  }
  let topicRevisions = persistedRevisions.get(state.topicRevisions);
  if (!topicRevisions) {
    topicRevisions = Object.fromEntries(Object.entries(state.topicRevisions)
      .filter(([key]) => key.startsWith(`preference:${GENERAL_SCOPE}:`) || key.startsWith(`decision:${GENERAL_SCOPE}:`)));
    persistedRevisions.set(state.topicRevisions, topicRevisions);
  }
  return { enabled: state.enabled, excludedSessionIds: state.excludedSessionIds, forgottenSources: state.forgottenSources, automaticMemories, topicRevisions };
}

// Zustand calls persistence for stats updates too. Compare persistent field references
// so transient indexing progress does not generate another disk write.
let previousPersisted: PersistedGlobalMemory | undefined;
const storage: PersistStorage<PersistedGlobalMemory> = {
  getItem: name => (zustandPersistJson?.getItem(name) ?? null) as ReturnType<PersistStorage<PersistedGlobalMemory>['getItem']>,
  setItem: (name, value) => {
    const next = value.state;
    if (previousPersisted && (Object.keys(next) as Array<keyof PersistedGlobalMemory>)
      .every(key => previousPersisted![key] === next[key])) return;
    previousPersisted = next;
    return zustandPersistJson?.setItem(name, value);
  },
  removeItem: name => { previousPersisted = undefined; return zustandPersistJson?.removeItem(name); },
};

export const useGlobalMemoryStore = create<GlobalMemoryState>()(persist<GlobalMemoryState, [], [], PersistedGlobalMemory>((set, get) => ({
  ...normalizePersisted(null),
  stats: { ...EMPTY_GLOBAL_MEMORY_STATS },
  setEnabled: enabled => { if (get().enabled !== enabled) set({ enabled }); },
  setSessionExcluded: (sessionId, excluded) => {
    const state = get();
    if (state.excludedSessionIds.includes(sessionId) === excluded) return;
    set({ excludedSessionIds: excluded ? [...state.excludedSessionIds, sessionId] : state.excludedSessionIds.filter(id => id !== sessionId),
      automaticMemories: excluded ? state.automaticMemories.filter(card => card.source.sessionId !== sessionId) : state.automaticMemories });
  },
  forgetSource: (sessionId, messageId) => {
    const state = get();
    const key = globalMemorySourceKey(sessionId, messageId);
    if (state.forgottenSources.includes(key)) return;
    set({ forgottenSources: [...state.forgottenSources, key],
      automaticMemories: state.automaticMemories.filter(card => card.source.sessionId !== sessionId || card.source.messageId !== messageId) });
  },
  forgetSession: sessionId => {
    const state = get();
    const key = globalMemorySessionKey(sessionId);
    if (state.forgottenSources.includes(key)) return;
    set({ forgottenSources: [...state.forgottenSources, key], automaticMemories: state.automaticMemories.filter(card => card.source.sessionId !== sessionId) });
  },
  clearAutomaticMemories: () => {
    const state = get();
    if (!state.automaticMemories.length) return;
    set({ forgottenSources: [...new Set([...state.forgottenSources, ...state.automaticMemories.map(card => globalMemorySourceKey(card.source.sessionId, card.source.messageId))])], automaticMemories: [] });
  },
  updateAutomaticMemories: candidates => {
    const state = get();
    const revisions = { ...state.topicRevisions };
    const latest = new Map<string, GlobalAutomaticMemory>();
    for (const card of [...candidates].filter(validCard).sort((a, b) => b.source.timestamp - a.source.timestamp || b.id.localeCompare(a.id))) {
      const key = `${card.kind}:${card.scopeKey}:${card.topicKey}`;
      const sourceId = globalMemorySourceKey(card.source.sessionId, card.source.messageId);
      const previous = revisions[key];
      if (previous && previous.sourceId !== sourceId && previous.timestamp >= card.source.timestamp) continue;
      if (latest.has(key)) continue;
      // Track the correction before privacy/exclusion filtering; older conflicting
      // memories must not reappear merely because the newer source was forgotten.
      revisions[key] = { timestamp: card.source.timestamp, sourceId };
      if (!isGlobalMemorySourceForgotten(state, card.source)) latest.set(key, card);
    }
    const automaticMemories = [...latest.values()].slice(0, MAX_AUTOMATIC_MEMORIES);
    const changedCards = JSON.stringify(automaticMemories) !== JSON.stringify(state.automaticMemories);
    const changedRevisions = JSON.stringify(revisions) !== JSON.stringify(state.topicRevisions);
    if (changedCards || changedRevisions) set({
      automaticMemories: changedCards ? automaticMemories : state.automaticMemories,
      topicRevisions: changedRevisions ? revisions : state.topicRevisions,
    });
  },
  setStats: patch => {
    const previous = get().stats;
    if ((Object.keys(patch) as Array<keyof GlobalMemoryStats>).some(key => patch[key] !== previous[key])) set({ stats: { ...previous, ...patch } });
  },
}), {
  name: 'global-memory-storage', version: 1, storage,
  // Project/case text stays only in the existing authoritative chat repository.
  partialize: persistentSelection,
  migrate: persisted => normalizePersisted(persisted),
  merge: (persisted, current) => ({ ...current, ...normalizePersisted(persisted) }),
}));
