import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../utils/zustandFileStorage', async () => {
  const { createJSONStorage } = await import('zustand/middleware');
  return {
    zustandPersistJson: createJSONStorage(() => localStorage),
    flushZustandFilePersist: async () => {},
  };
});

import { MATTER_STORAGE_KEY, MATTER_STORE_VERSION, useMatterStore } from './store';

const store = () => useMatterStore.getState();
const reset = () => useMatterStore.setState({ matters: [], notes: [], todos: [], activeMatterId: null });

beforeEach(() => {
  localStorage.removeItem(MATTER_STORAGE_KEY);
  reset();
});

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.removeItem(MATTER_STORAGE_KEY);
});

describe('matterStore CRUD and reversible archive', () => {
  it('creates, reads and updates a matter without allowing immutable fields to change', () => {
    vi.spyOn(Date, 'now').mockReturnValue(100);
    const created = store().createMatter({
      title: '  Alpha 项目 ',
      kind: 'project',
      description: ' 初始说明 ',
      metadata: { owner: 'A' },
    });
    expect(created).toMatchObject({
      title: 'Alpha 项目',
      kind: 'project',
      description: '初始说明',
      status: 'active',
      createdAt: 100,
      updatedAt: 100,
      metadata: { owner: 'A' },
    });
    expect(created.id).toEqual(expect.any(String));
    expect(store().getMatter(created.id)).toBe(created);

    vi.spyOn(Date, 'now').mockReturnValue(200);
    const updated = store().updateMatter(created.id, { title: '更名', kind: 'case', description: '' });
    expect(updated).toMatchObject({ title: '更名', kind: 'case', description: '', createdAt: 100, updatedAt: 200 });
    expect(store().updateMatter('missing', { title: 'none' })).toBeUndefined();
    expect(() => store().updateMatter(created.id, { title: ' ' })).toThrow('事项名称不能为空');
    expect(store().updateMatter(created.id, { metadata: undefined })?.metadata).toBeUndefined();
  });

  it('uses archive/restore instead of destructive deletion and protects activeMatterId', () => {
    const first = store().createMatter({ title: '案件 A' });
    const second = store().createMatter({ title: '项目 B', kind: 'project' });
    expect(store().selectMatter(first.id)).toBe(true);
    expect(store().activeMatterId).toBe(first.id);
    expect(store().archiveMatter(first.id)?.status).toBe('archived');
    expect(store().activeMatterId).toBeNull();
    expect(store().selectMatter(first.id)).toBe(false);
    expect(store().matters).toHaveLength(2);
    expect(store().restoreMatter(first.id)?.status).toBe('active');
    expect(store().selectMatter(first.id)).toBe(true);
    expect(store().selectMatter(second.id)).toBe(true);
    expect(store().selectMatter(null)).toBe(true);
    expect(store().activeMatterId).toBeNull();
    expect(store().archiveMatter('missing')).toBeUndefined();
  });

  it('persists notes and checkable todos, including updates and deletes', () => {
    const matter = store().createMatter({ title: '持久化事项' });
    vi.spyOn(Date, 'now').mockReturnValue(1000);
    const note = store().addNote(matter.id, ' 关键事实 ')!;
    const todo = store().addTodo(matter.id, ' 联系证人 ')!;
    expect(note.content).toBe('关键事实');
    expect(todo).toMatchObject({ text: '联系证人', done: false });
    expect(store().addNote('missing', 'orphan')).toBeUndefined();
    expect(store().addTodo(matter.id, ' ')).toBeUndefined();

    vi.spyOn(Date, 'now').mockReturnValue(2000);
    expect(store().updateNote(note.id, '已核对事实')?.updatedAt).toBe(2000);
    expect(store().toggleTodo(todo.id)).toMatchObject({ done: true, completedAt: 2000 });
    expect(store().toggleTodo(todo.id, false)).toMatchObject({ done: false });
    expect(store().todos[0].completedAt).toBeUndefined();
    expect(store().toggleTodo(todo.id, true)?.done).toBe(true);

    const saved = JSON.parse(localStorage.getItem(MATTER_STORAGE_KEY)!);
    expect(saved.version).toBe(MATTER_STORE_VERSION);
    expect(saved.state.notes[0].content).toBe('已核对事实');
    expect(saved.state.todos[0]).toMatchObject({ id: todo.id, done: true });
    expect(saved.state.addTodo).toBeUndefined();

    expect(store().deleteNote(note.id)).toBe(true);
    expect(store().deleteTodo(todo.id)).toBe(true);
    expect(store().deleteNote(note.id)).toBe(false);
    expect(store().deleteTodo(todo.id)).toBe(false);
  });
});

describe('matter persistence migration', () => {
  it('migrates unversioned records, embedded notes/todos and damaged fields safely', () => {
    const migrated = useMatterStore.persist.getOptions().migrate!({
      matters: [
        {
          id: 'legacy',
          name: '旧案件',
          type: 'case',
          createdAt: '2024-01-01T00:00:00.000Z',
          notes: [{ id: 'embedded-note', text: '旧笔记' }],
          todos: [{ id: 'embedded-todo', content: '旧待办', completed: true }],
        },
        { id: 'damaged', title: 42, kind: 'invalid', status: 'invalid', createdAt: -10, updatedAt: 'bad', metadata: [] },
        null,
      ],
      notes: [
        { id: 'top-note', matterId: 'legacy', content: '独立笔记', createdAt: '100' },
        { id: 'orphan', matterId: 'gone', content: '孤立笔记' },
        'bad',
      ],
      todos: [{ id: 'bad-todo', matterId: 'legacy', done: 'yes' }],
      activeMatterId: 'gone',
    }, 0) as ReturnType<typeof import('./migration').migrateMatterState>;

    expect(migrated.matters).toHaveLength(2);
    expect(migrated.matters[0]).toMatchObject({ id: 'legacy', title: '旧案件', kind: 'case', status: 'active' });
    expect(migrated.matters[1]).toMatchObject({ id: 'damaged', title: '未命名事项', kind: 'case', status: 'active' });
    expect(migrated.matters[1].metadata).toBeUndefined();
    expect(migrated.notes.map((note) => note.id)).toEqual(['top-note', 'embedded-note']);
    expect(migrated.todos).toHaveLength(1);
    expect(migrated.todos[0]).toMatchObject({ id: 'embedded-todo', matterId: 'legacy', done: true });
    expect(migrated.activeMatterId).toBeNull();
  });

  it('normalizes current-version merges and tolerates corrupt outer values', () => {
    const options = useMatterStore.persist.getOptions();
    expect(options.migrate!(undefined, 0)).toEqual({ matters: [], notes: [], todos: [], activeMatterId: null });
    expect(options.merge!(null, store())).toMatchObject({ matters: [], notes: [], todos: [], activeMatterId: null });
    const merged = options.merge!({ matters: [{ id: 'a', title: 'A' }], activeMatterId: 'a' }, store());
    expect(merged.activeMatterId).toBe('a');
    expect(merged.createMatter).toBe(store().createMatter);
    const partialize = options.partialize!(store()) as Record<string, unknown>;
    expect(Object.keys(partialize)).toEqual(['matters', 'notes', 'todos', 'activeMatterId']);
  });

  it('rehydrates old data through the real persist pipeline and remains editable', async () => {
    localStorage.setItem(MATTER_STORAGE_KEY, JSON.stringify({
      version: 0,
      state: {
        matters: [{ id: 'old', name: '水合案件', notes: ['保留的笔记'] }],
        activeMatterId: 'old',
      },
    }));
    await useMatterStore.persist.rehydrate();
    expect(store().activeMatterId).toBe('old');
    expect(store().notes[0]).toMatchObject({ matterId: 'old', content: '保留的笔记' });
    expect(store().updateMatter('old', { title: '水合后编辑' })?.title).toBe('水合后编辑');
    expect(store().addTodo('old', '继续处理')?.matterId).toBe('old');
  });
});
