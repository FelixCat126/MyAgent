import type { ChatSession } from '../../types';
import type { RuntimeTask } from '../runtime/api';
import type { WebResearchReport, WebResearchSource } from '../research/types';
import type { Matter, MatterNote, MatterTodo } from './types';

export type MatterSession = ChatSession & { workspaceId?: unknown };
export type MatterTask = RuntimeTask & { workspaceId?: unknown };

type UnknownRecord = Record<string, unknown>;

function record(value: unknown): UnknownRecord | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as UnknownRecord
    : undefined;
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

export function filterMatterSessions<T extends ChatSession>(
  sessions: readonly T[],
  matterId: string,
): T[] {
  return sessions.filter((session) => (session as MatterSession).workspaceId === matterId);
}

export function filterMatterTasks<T extends RuntimeTask>(
  tasks: readonly T[],
  matterId: string,
): T[] {
  return tasks.filter((task) => {
    const direct = (task as MatterTask).workspaceId;
    const checkpoint = record(task.checkpoint)?.workspaceId;
    return direct === matterId || checkpoint === matterId;
  });
}

export function isUnfinishedTask(task: RuntimeTask): boolean {
  return task.status === 'queued'
    || task.status === 'running'
    || task.status === 'awaiting_action'
    || task.status === 'interrupted';
}

export interface MatterFileArtifact {
  taskId: string;
  taskTitle: string;
  taskUpdatedAt: number;
  path: string;
  name: string;
}

function fileName(path: string): string {
  return path.split(/[\\/]/).pop() || '文件';
}

function artifactEntries(value: unknown): Array<{ path: string; name: string }> {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (nonEmptyString(entry)) return [{ path: entry, name: fileName(entry) }];
    const item = record(entry);
    if (!item) return [];
    const path = item.path ?? item.localPath;
    if (!nonEmptyString(path)) return [];
    return [{
      path,
      name: nonEmptyString(item.name) ? item.name : fileName(path),
    }];
  });
}

/** Reads both current and legacy runtime output collections without trusting result shape. */
export function taskFileArtifacts(task: RuntimeTask): MatterFileArtifact[] {
  const result = record(task.result);
  if (!result) return [];
  const files = [
    ...artifactEntries(result.files),
    ...artifactEntries(result.artifacts),
    ...artifactEntries(typeof result.localPath === 'string' ? [result.localPath] : []),
  ];
  const seen = new Set<string>();
  return files.flatMap((file) => {
    if (seen.has(file.path)) return [];
    seen.add(file.path);
    return [{
      taskId: task.id,
      taskTitle: task.title,
      taskUpdatedAt: task.updatedAt,
      ...file,
    }];
  });
}

export function collectMatterArtifacts(tasks: readonly RuntimeTask[]): MatterFileArtifact[] {
  const seen = new Set<string>();
  return tasks.flatMap(taskFileArtifacts).filter((artifact) => {
    if (seen.has(artifact.path)) return false;
    seen.add(artifact.path);
    return true;
  });
}

function isResearchSource(value: unknown): value is WebResearchSource {
  const source = record(value);
  if (!source) return false;
  return nonEmptyString(source.ref)
    && nonEmptyString(source.title)
    && nonEmptyString(source.url)
    && typeof source.excerpt === 'string'
    && nonEmptyString(source.domPath)
    && nonEmptyString(source.screenshotPath)
    && nonEmptyString(source.textPath);
}

export function isWebResearchReport(value: unknown): value is WebResearchReport {
  const report = record(value);
  if (!report) return false;
  return nonEmptyString(report.id)
    && typeof report.goal === 'string'
    && typeof report.summary === 'string'
    && typeof report.createdAt === 'number'
    && Array.isArray(report.sources)
    && report.sources.every(isResearchSource)
    && Array.isArray(report.findings)
    && Array.isArray(report.steps)
    && Array.isArray(report.warnings);
}

export interface MatterResearchReport {
  task: RuntimeTask;
  report: WebResearchReport;
}

export function collectResearchReports(tasks: readonly RuntimeTask[]): MatterResearchReport[] {
  return tasks.flatMap((task) => isWebResearchReport(task.result) ? [{ task, report: task.result }] : []);
}

export type MatterTimelineKind = 'matter' | 'session' | 'task' | 'note' | 'todo' | 'source' | 'file';

export interface MatterTimelineEntry {
  id: string;
  at: number;
  kind: MatterTimelineKind;
  title: string;
  detail?: string;
  sessionId?: string;
  path?: string;
}

export function buildMatterTimeline(input: {
  matter: Matter;
  sessions: readonly ChatSession[];
  tasks: readonly RuntimeTask[];
  notes: readonly MatterNote[];
  todos: readonly MatterTodo[];
}): MatterTimelineEntry[] {
  const { matter, sessions, tasks, notes, todos } = input;
  const entries: MatterTimelineEntry[] = [{
    id: `matter-${matter.id}`,
    at: matter.createdAt,
    kind: 'matter',
    title: `创建${matter.kind === 'case' ? '案件' : '项目'}：${matter.title}`,
  }];
  for (const session of sessions) entries.push({
    id: `session-${session.id}`,
    at: session.updatedAt,
    kind: 'session',
    title: session.title || '未命名会话',
    detail: `${session.messages?.length ?? 0} 条消息`,
    sessionId: session.id,
  });
  for (const task of tasks) entries.push({
    id: `task-${task.id}`,
    at: task.updatedAt,
    kind: 'task',
    title: task.title,
    detail: task.status,
  });
  for (const note of notes) entries.push({
    id: `note-${note.id}-${note.updatedAt}`,
    at: note.updatedAt,
    kind: 'note',
    title: '事项笔记',
    detail: note.content,
  });
  for (const todo of todos) entries.push({
    id: `todo-${todo.id}-${todo.updatedAt}`,
    at: todo.updatedAt,
    kind: 'todo',
    title: todo.done ? '完成待办' : '更新待办',
    detail: todo.text,
  });
  for (const { task, report } of collectResearchReports(tasks)) {
    for (const source of report.sources) entries.push({
      id: `source-${task.id}-${source.ref}`,
      at: typeof source.capturedAt === 'number' ? source.capturedAt : report.createdAt,
      kind: 'source',
      title: source.title,
      detail: source.url,
      path: source.textPath,
    });
  }
  for (const artifact of collectMatterArtifacts(tasks)) entries.push({
    id: `file-${artifact.taskId}-${artifact.path}`,
    at: artifact.taskUpdatedAt,
    kind: 'file',
    title: artifact.name,
    detail: artifact.path,
    path: artifact.path,
  });
  return entries.sort((a, b) => b.at - a.at || a.id.localeCompare(b.id));
}
