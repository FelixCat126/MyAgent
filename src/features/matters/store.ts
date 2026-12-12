import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { newId } from '../../utils/newId';
import { zustandPersistJson } from '../../utils/zustandFileStorage';
import { migrateMatterState } from './migration';
import type {
  CreateMatterInput,
  Matter,
  MatterNote,
  MatterTodo,
  PersistedMatterState,
  UpdateMatterInput,
} from './types';

export const MATTER_STORAGE_KEY = 'matter-storage' as const;
export const MATTER_STORE_VERSION = 1;

export interface MatterStore extends PersistedMatterState {
  createMatter: (input: CreateMatterInput) => Matter;
  getMatter: (id: string) => Matter | undefined;
  updateMatter: (id: string, input: UpdateMatterInput) => Matter | undefined;
  archiveMatter: (id: string) => Matter | undefined;
  restoreMatter: (id: string) => Matter | undefined;
  selectMatter: (id: string | null) => boolean;
  addNote: (matterId: string, content: string) => MatterNote | undefined;
  updateNote: (id: string, content: string) => MatterNote | undefined;
  deleteNote: (id: string) => boolean;
  addTodo: (matterId: string, text: string) => MatterTodo | undefined;
  toggleTodo: (id: string, done?: boolean) => MatterTodo | undefined;
  deleteTodo: (id: string) => boolean;
}

function persistedState(state: MatterStore): PersistedMatterState {
  return {
    matters: state.matters,
    notes: state.notes,
    todos: state.todos,
    activeMatterId: state.activeMatterId,
  };
}

export const useMatterStore = create<MatterStore>()(
  persist(
    (set, get) => {
      const changeStatus = (id: string, status: Matter['status']): Matter | undefined => {
        const current = get().matters.find((matter) => matter.id === id);
        if (!current) return undefined;
        const updated: Matter = current.status === status
          ? current
          : { ...current, status, updatedAt: Date.now() };
        set((state) => ({
          matters: state.matters.map((matter) => matter.id === id ? updated : matter),
          activeMatterId: status === 'archived' && state.activeMatterId === id
            ? null
            : state.activeMatterId,
        }));
        return updated;
      };

      return {
        matters: [],
        notes: [],
        todos: [],
        activeMatterId: null,

        createMatter: (input) => {
          const title = input.title.trim();
          if (!title) throw new Error('事项名称不能为空');
          const now = Date.now();
          const matter: Matter = {
            id: newId(),
            title,
            kind: input.kind ?? 'case',
            description: input.description?.trim() ?? '',
            status: 'active',
            createdAt: now,
            updatedAt: now,
            ...(input.metadata ? { metadata: { ...input.metadata } } : {}),
          };
          set((state) => ({ matters: [...state.matters, matter] }));
          return matter;
        },

        getMatter: (id) => get().matters.find((matter) => matter.id === id),

        updateMatter: (id, input) => {
          const current = get().matters.find((matter) => matter.id === id);
          if (!current) return undefined;
          if (input.title !== undefined && !input.title.trim()) throw new Error('事项名称不能为空');
          const metadata = input.metadata === undefined && Object.prototype.hasOwnProperty.call(input, 'metadata')
            ? undefined
            : input.metadata ?? current.metadata;
          const updated: Matter = {
            ...current,
            title: input.title?.trim() ?? current.title,
            kind: input.kind ?? current.kind,
            description: input.description?.trim() ?? current.description,
            updatedAt: Date.now(),
            ...(metadata ? { metadata: { ...metadata } } : {}),
          };
          if (!metadata) delete updated.metadata;
          set((state) => ({
            matters: state.matters.map((matter) => matter.id === id ? updated : matter),
          }));
          return updated;
        },

        archiveMatter: (id) => changeStatus(id, 'archived'),
        restoreMatter: (id) => changeStatus(id, 'active'),

        selectMatter: (id) => {
          if (id === null) {
            set({ activeMatterId: null });
            return true;
          }
          const target = get().matters.find((matter) => matter.id === id);
          if (!target || target.status !== 'active') return false;
          set({ activeMatterId: id });
          return true;
        },

        addNote: (matterId, content) => {
          const body = content.trim();
          if (!body || !get().matters.some((matter) => matter.id === matterId)) return undefined;
          const now = Date.now();
          const note: MatterNote = { id: newId(), matterId, content: body, createdAt: now, updatedAt: now };
          set((state) => ({ notes: [...state.notes, note] }));
          return note;
        },

        updateNote: (id, content) => {
          const body = content.trim();
          const current = get().notes.find((note) => note.id === id);
          if (!current || !body) return undefined;
          const updated = { ...current, content: body, updatedAt: Date.now() };
          set((state) => ({ notes: state.notes.map((note) => note.id === id ? updated : note) }));
          return updated;
        },

        deleteNote: (id) => {
          if (!get().notes.some((note) => note.id === id)) return false;
          set((state) => ({ notes: state.notes.filter((note) => note.id !== id) }));
          return true;
        },

        addTodo: (matterId, text) => {
          const body = text.trim();
          if (!body || !get().matters.some((matter) => matter.id === matterId)) return undefined;
          const now = Date.now();
          const todo: MatterTodo = { id: newId(), matterId, text: body, done: false, createdAt: now, updatedAt: now };
          set((state) => ({ todos: [...state.todos, todo] }));
          return todo;
        },

        toggleTodo: (id, done) => {
          const current = get().todos.find((todo) => todo.id === id);
          if (!current) return undefined;
          const nextDone = done ?? !current.done;
          const now = Date.now();
          const updated: MatterTodo = {
            ...current,
            done: nextDone,
            updatedAt: now,
            ...(nextDone ? { completedAt: current.completedAt ?? now } : {}),
          };
          if (!nextDone) delete updated.completedAt;
          set((state) => ({ todos: state.todos.map((todo) => todo.id === id ? updated : todo) }));
          return updated;
        },

        deleteTodo: (id) => {
          if (!get().todos.some((todo) => todo.id === id)) return false;
          set((state) => ({ todos: state.todos.filter((todo) => todo.id !== id) }));
          return true;
        },
      };
    },
    {
      name: MATTER_STORAGE_KEY,
      version: MATTER_STORE_VERSION,
      storage: zustandPersistJson,
      partialize: persistedState,
      migrate: (persisted) => migrateMatterState(persisted),
      merge: (persisted, current) => ({ ...current, ...migrateMatterState(persisted) }),
    },
  ),
);
