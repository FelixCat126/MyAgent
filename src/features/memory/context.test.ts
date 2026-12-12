import { beforeEach, describe, expect, it } from 'vitest';
import { buildMemorySystemText, selectMemoriesForContext } from './context';
import { useMemoryStore } from './store';
import type { MemoryCard } from './types';

const card = (patch: Partial<MemoryCard>): MemoryCard => ({ id: 'a', kind: 'preference', content: '保留来源', source: 'user-explicit', createdAt: 1, sensitive: false, enabled: true, ...patch });

beforeEach(() => useMemoryStore.setState({ cards: [] }));

describe('memory context', () => {
  it('excludes sensitive, expired and disabled memories and labels inferred content', () => {
    const selected = selectMemoriesForContext([
      card({ id: 'sensitive', sensitive: true }),
      card({ id: 'expired', expiresAt: 1 }),
      card({ id: 'disabled', enabled: false }),
      card({ id: 'inferred', source: 'model-inferred' }),
    ], 100);
    expect(selected.map((item) => item.id)).toEqual(['inferred']);
    const text = buildMemorySystemText([card({ id: 'secret', content: 'secret', sensitive: true })]);
    expect(text).toBe('');
    expect(buildMemorySystemText([card({ id: 'inferred', source: 'model-inferred' })])).toContain('模型临时推测');
  });

  it('supports CRUD, toggle and expiry cleanup', () => {
    const created = useMemoryStore.getState().createMemory(card({}));
    useMemoryStore.getState().toggleMemory(created.id);
    expect(useMemoryStore.getState().cards[0].enabled).toBe(false);
    useMemoryStore.getState().updateMemory(created.id, { expiresAt: 1 });
    useMemoryStore.getState().removeExpired();
    expect(useMemoryStore.getState().cards).toEqual([]);
  });
});
