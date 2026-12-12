import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { zustandPersistJson } from '../../utils/zustandFileStorage';
import type { CaseFact } from './types';

interface FactTimelineState {
  factsByWorkspace: Record<string, CaseFact[]>;
  setFacts: (workspaceId: string, facts: CaseFact[]) => void;
  clearWorkspace: (workspaceId: string) => void;
}

export const useFactTimelineStore = create<FactTimelineState>()(persist((set) => ({
  factsByWorkspace: {},
  setFacts: (workspaceId, facts) => set((state) => ({
    factsByWorkspace: { ...state.factsByWorkspace, [workspaceId]: facts.slice(0, 500) },
  })),
  clearWorkspace: (workspaceId) => set((state) => {
    const next = { ...state.factsByWorkspace };
    delete next[workspaceId];
    return { factsByWorkspace: next };
  }),
}), {
  name: 'fact-timeline-storage',
  version: 1,
  storage: zustandPersistJson,
  partialize: (state) => ({ factsByWorkspace: state.factsByWorkspace }),
  merge: (persisted, current) => ({
    ...current,
    factsByWorkspace: (persisted as { factsByWorkspace?: Record<string, CaseFact[]> })?.factsByWorkspace && typeof (persisted as { factsByWorkspace?: Record<string, CaseFact[]> }).factsByWorkspace === 'object'
      ? (persisted as { factsByWorkspace: Record<string, CaseFact[]> }).factsByWorkspace
      : {},
  }),
}));
