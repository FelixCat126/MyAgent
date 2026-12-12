import { describe, expect, it } from 'vitest';
import { migrateMatterState } from '../features/matters/migration';
import { normalizeRoutingPrivacyMode } from '../features/routing/privacyPolicy';

describe('migration resilience fuzzing', () => {
  it('normalizes malformed legacy matter repositories without discarding valid entries', () => {
    let seed = 42;
    const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 0x1_0000_0000; };
    for (let index = 0; index < 80; index += 1) {
      const input = {
        matters: [null, { id: `matter-${index}`, title: `案件 ${index}`, kind: random() > 0.5 ? 'case' : 'invalid', status: random() > 0.8 ? 'archived' : 'active', createdAt: random() > 0.5 ? index : 'bad' }, 'bad'],
        notes: [null, { id: `note-${index}`, matterId: `matter-${index}`, content: index % 2 ? '有效笔记' : 42 }],
        todos: [{ id: `todo-${index}`, matterId: `matter-${index}`, text: `待办 ${index}`, done: random() > 0.5 }],
        activeMatterId: index % 3 ? `matter-${index}` : 'missing',
      };
      expect(() => migrateMatterState(input)).not.toThrow();
      const state = migrateMatterState(input);
      expect(state.matters[0].id).toBe(`matter-${index}`);
      expect(Array.isArray(state.notes)).toBe(true);
      expect(Array.isArray(state.todos)).toBe(true);
    }
  });

  it('falls back to the compatible routing mode for unknown persisted values', () => {
    for (const value of [undefined, null, '', 'cloud', 42, {}, ['local-only']]) expect(normalizeRoutingPrivacyMode(value)).toBe('allow-cloud');
    expect(normalizeRoutingPrivacyMode('local-only')).toBe('local-only');
    expect(normalizeRoutingPrivacyMode('prefer-local')).toBe('prefer-local');
  });
});
