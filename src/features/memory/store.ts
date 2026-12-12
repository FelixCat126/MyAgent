import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { zustandPersistJson } from '../../utils/zustandFileStorage';
import { newId } from '../../utils/newId';
import type { MemoryCard, MemoryKind, MemorySource } from './types';

export type MemoryInput = Omit<MemoryCard, 'id' | 'createdAt'> & { createdAt?: number };

interface MemoryState {
  cards: MemoryCard[];
  createMemory: (input: MemoryInput) => MemoryCard;
  updateMemory: (id: string, patch: Partial<Omit<MemoryCard, 'id' | 'createdAt'>>) => void;
  deleteMemory: (id: string) => void;
  toggleMemory: (id: string) => void;
  removeExpired: () => void;
}

function normalizeCard(value: unknown, now = Date.now()): MemoryCard | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.content !== 'string' || !raw.content.trim()) return null;
  const kind: MemoryKind = ['preference', 'project', 'instruction', 'fact'].includes(String(raw.kind)) ? raw.kind as MemoryKind : 'preference';
  const source: MemorySource = raw.source === 'model-inferred' ? 'model-inferred' : 'user-explicit';
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : newId(),
    kind,
    content: raw.content,
    source,
    createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : now,
    expiresAt: typeof raw.expiresAt === 'number' ? raw.expiresAt : undefined,
    sensitive: raw.sensitive === true,
    enabled: raw.enabled !== false,
  };
}

export const useMemoryStore = create<MemoryState>()(persist((set) => ({
  cards: [],
  createMemory: (input) => {
    const card = normalizeCard({ ...input, id: newId(), createdAt: input.createdAt ?? Date.now() })!;
    set((state) => ({ cards: [card, ...state.cards] }));
    return card;
  },
  updateMemory: (id, patch) => set((state) => ({
    cards: state.cards.map((card) => card.id === id ? normalizeCard({ ...card, ...patch, id: card.id, createdAt: card.createdAt })! : card),
  })),
  deleteMemory: (id) => set((state) => ({ cards: state.cards.filter((card) => card.id !== id) })),
  toggleMemory: (id) => set((state) => ({ cards: state.cards.map((card) => card.id === id ? { ...card, enabled: !card.enabled } : card) })),
  removeExpired: () => set((state) => ({ cards: state.cards.filter((card) => !card.expiresAt || card.expiresAt > Date.now()) })),
}), {
  name: 'memory-storage',
  version: 1,
  storage: zustandPersistJson,
  partialize: (state) => ({ cards: state.cards }),
  migrate: (persisted) => ({ cards: Array.isArray((persisted as { cards?: unknown })?.cards) ? (persisted as { cards: unknown[] }).cards.map((card) => normalizeCard(card)).filter((card): card is MemoryCard => Boolean(card)) : [] }),
  merge: (persisted, current) => ({
    ...current,
    cards: Array.isArray((persisted as { cards?: unknown })?.cards) ? (persisted as { cards: unknown[] }).cards.map((card) => normalizeCard(card)).filter((card): card is MemoryCard => Boolean(card)) : [],
  }),
}));
