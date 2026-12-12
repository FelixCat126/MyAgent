import { newId } from '../../utils/newId';
import type {
  Matter,
  MatterNote,
  MatterTodo,
  PersistedMatterState,
} from './types';

type UnknownRecord = Record<string, unknown>;

function record(value: unknown): UnknownRecord | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as UnknownRecord
    : undefined;
}

function collection(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  const object = record(value);
  return object ? Object.values(object) : [];
}

function text(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value.trim() : fallback;
}

function timestamp(value: unknown): number | undefined {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0 ? value : undefined;
  }
  if (typeof value !== 'string' || !value.trim()) return undefined;
  const numeric = Number(value);
  if (Number.isFinite(numeric) && numeric >= 0) return numeric;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

function ownText(recordValue: UnknownRecord, key: string): string | undefined {
  const value = text(recordValue[key]);
  return value || undefined;
}

function normalizeMetadata(value: unknown): Matter['metadata'] {
  const metadata = record(value);
  return metadata ? { ...metadata } : undefined;
}

function normalizeMatter(value: unknown, now: number): Matter | undefined {
  const raw = record(value);
  if (!raw) return undefined;
  const createdAt = timestamp(raw.createdAt) ?? timestamp(raw.created) ?? now;
  const title = ownText(raw, 'title') ?? ownText(raw, 'name') ?? '未命名事项';
  const metadata = normalizeMetadata(raw.metadata);
  return {
    id: ownText(raw, 'id') ?? newId(),
    title,
    kind: raw.kind === 'project' || raw.type === 'project' ? 'project' : 'case',
    description: typeof raw.description === 'string' ? raw.description.trim() : '',
    status: raw.status === 'archived' || raw.archived === true ? 'archived' : 'active',
    createdAt,
    updatedAt: timestamp(raw.updatedAt) ?? createdAt,
    ...(metadata ? { metadata } : {}),
  };
}

function normalizeNote(
  value: unknown,
  fallbackMatterId: string | undefined,
  now: number,
): MatterNote | undefined {
  const raw = typeof value === 'string' ? { content: value } : record(value);
  if (!raw) return undefined;
  const matterId = ownText(raw, 'matterId') ?? ownText(raw, 'workspaceId') ?? fallbackMatterId;
  const content = ownText(raw, 'content') ?? ownText(raw, 'text') ?? ownText(raw, 'body');
  if (!matterId || !content) return undefined;
  const createdAt = timestamp(raw.createdAt) ?? now;
  return {
    id: ownText(raw, 'id') ?? newId(),
    matterId,
    content,
    createdAt,
    updatedAt: timestamp(raw.updatedAt) ?? createdAt,
  };
}

function normalizeTodo(
  value: unknown,
  fallbackMatterId: string | undefined,
  now: number,
): MatterTodo | undefined {
  const raw = typeof value === 'string' ? { text: value } : record(value);
  if (!raw) return undefined;
  const matterId = ownText(raw, 'matterId') ?? ownText(raw, 'workspaceId') ?? fallbackMatterId;
  const todoText = ownText(raw, 'text') ?? ownText(raw, 'content') ?? ownText(raw, 'title');
  if (!matterId || !todoText) return undefined;
  const createdAt = timestamp(raw.createdAt) ?? now;
  const updatedAt = timestamp(raw.updatedAt) ?? createdAt;
  const done = raw.done === true || raw.completed === true || raw.status === 'completed';
  return {
    id: ownText(raw, 'id') ?? newId(),
    matterId,
    text: todoText,
    done,
    createdAt,
    updatedAt,
    ...(done ? { completedAt: timestamp(raw.completedAt) ?? updatedAt } : {}),
  };
}

function appendUnique<T extends { id: string }>(target: T[], seen: Set<string>, value: T | undefined): void {
  if (!value || seen.has(value.id)) return;
  seen.add(value.id);
  target.push(value);
}

/**
 * Normalizes every persisted field instead of trusting a version number. This also
 * handles unversioned prototypes, object-map collections and partially damaged data.
 */
export function migrateMatterState(persisted: unknown): PersistedMatterState {
  const outer = record(persisted);
  const state = record(outer?.state) ?? outer ?? {};
  const now = Date.now();
  const matters: Matter[] = [];
  const matterIds = new Set<string>();
  const embeddedNotes: Array<{ value: unknown; matterId: string }> = [];
  const embeddedTodos: Array<{ value: unknown; matterId: string }> = [];

  for (const value of collection(state.matters ?? state.items)) {
    const matter = normalizeMatter(value, now);
    if (!matter || matterIds.has(matter.id)) continue;
    matterIds.add(matter.id);
    matters.push(matter);
    const raw = record(value);
    for (const note of collection(raw?.notes)) embeddedNotes.push({ value: note, matterId: matter.id });
    for (const todo of collection(raw?.todos)) embeddedTodos.push({ value: todo, matterId: matter.id });
  }

  const notes: MatterNote[] = [];
  const noteIds = new Set<string>();
  for (const value of collection(state.notes ?? state.matterNotes)) {
    appendUnique(notes, noteIds, normalizeNote(value, undefined, now));
  }
  for (const { value, matterId } of embeddedNotes) {
    appendUnique(notes, noteIds, normalizeNote(value, matterId, now));
  }

  const todos: MatterTodo[] = [];
  const todoIds = new Set<string>();
  for (const value of collection(state.todos ?? state.matterTodos)) {
    appendUnique(todos, todoIds, normalizeTodo(value, undefined, now));
  }
  for (const { value, matterId } of embeddedTodos) {
    appendUnique(todos, todoIds, normalizeTodo(value, matterId, now));
  }

  const requestedActive = ownText(state, 'activeMatterId') ?? ownText(state, 'activeId');
  const activeMatterId = matters.some((matter) => matter.id === requestedActive && matter.status === 'active')
    ? requestedActive!
    : null;

  return {
    matters,
    notes: notes.filter((note) => matterIds.has(note.matterId)),
    todos: todos.filter((todo) => matterIds.has(todo.matterId)),
    activeMatterId,
  };
}
