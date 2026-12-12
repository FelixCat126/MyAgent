import type { RuntimeTask } from './api';

export type SubmissionState = 'not-submitted' | 'submitting' | 'unknown' | 'completed';

export function isTerminalTaskStatus(status: RuntimeTask['status']): boolean {
  return ['completed', 'failed', 'cancelled', 'interrupted'].includes(status);
}

export function taskSubmissionState(task: RuntimeTask): SubmissionState {
  const checkpoint = task.checkpoint as { submissionState?: unknown; submissionStarted?: unknown } | undefined;
  if (checkpoint?.submissionState === 'unknown') return 'unknown';
  if (checkpoint?.submissionStarted === true) return 'unknown';
  if (checkpoint?.submissionState === 'submitting') return 'submitting';
  if (checkpoint?.submissionState === 'completed' || task.status === 'completed') return 'completed';
  return 'not-submitted';
}

/** 只有终态且提交结果明确的任务可自动续跑；结果不确定的付费提交必须人工核对。 */
export function canRetryTask(task: RuntimeTask): boolean {
  return isTerminalTaskStatus(task.status) && task.status !== 'completed' && taskSubmissionState(task) !== 'unknown';
}

export function collectTaskAndDescendants(tasks: readonly RuntimeTask[], rootId: string): RuntimeTask[] {
  const byParent = new Map<string, RuntimeTask[]>();
  for (const task of tasks) {
    if (!task.parentTaskId) continue;
    const siblings = byParent.get(task.parentTaskId) ?? [];
    siblings.push(task);
    byParent.set(task.parentTaskId, siblings);
  }
  const output: RuntimeTask[] = [];
  const visited = new Set<string>();
  const visit = (id: string) => {
    if (visited.has(id)) return;
    visited.add(id);
    const task = tasks.find((item) => item.id === id);
    if (task) output.push(task);
    for (const child of byParent.get(id) ?? []) visit(child.id);
  };
  visit(rootId);
  return output;
}

export function aggregateTaskCosts(tasks: readonly RuntimeTask[]): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const task of tasks) {
    const result = task.result as { estimatedCost?: unknown; currency?: unknown } | undefined;
    if (typeof result?.estimatedCost !== 'number' || !Number.isFinite(result.estimatedCost)) continue;
    const currency = typeof result.currency === 'string' && result.currency ? result.currency : 'UNKNOWN';
    totals[currency] = (totals[currency] ?? 0) + result.estimatedCost;
  }
  return totals;
}

export interface TaskArtifact {
  path: string;
  name: string;
  size?: number;
  type?: string;
}

/**
 * Extract file references from the single host-owned runtime result.
 * Only completed tasks have formal artifacts; in particular, proposed files in
 * checkpoint.pendingReview must never be presented as delivered output.
 */
export function taskArtifacts(task: RuntimeTask): TaskArtifact[] {
  if (task.status !== 'completed' || task.result === undefined || task.result === null) return [];
  const files = new Map<string, TaskArtifact>();
  const visited = new WeakSet<object>();
  let nodes = 0;

  const add = (path: string, value: Record<string, unknown>): void => {
    if (!path) return;
    const name = typeof value.name === 'string' && value.name
      ? value.name
      : path.split(/[\\/]/).pop() || 'File';
    const size = typeof value.size === 'number' && Number.isFinite(value.size) && value.size >= 0
      ? value.size
      : undefined;
    const type = typeof value.type === 'string' && value.type
      ? value.type
      : typeof value.mimeType === 'string' && value.mimeType ? value.mimeType : undefined;
    files.set(path, {
      path,
      name,
      ...(size !== undefined ? { size } : {}),
      ...(type !== undefined ? { type } : {}),
    });
  };

  const visit = (value: unknown, depth: number): void => {
    if (++nodes > 4000 || depth > 16 || !value || typeof value !== 'object') return;
    if (visited.has(value)) return;
    visited.add(value);
    if (Array.isArray(value)) {
      value.forEach((item) => visit(item, depth + 1));
      return;
    }
    const item = value as Record<string, unknown>;
    if (typeof item.path === 'string') add(item.path, item);
    if (typeof item.localPath === 'string') add(item.localPath, item);
    for (const [key, child] of Object.entries(item)) {
      // A pending review is a proposal, even if malformed data puts it inside a completed result.
      if (key !== 'pendingReview') visit(child, depth + 1);
    }
  };

  visit(task.result, 0);
  return [...files.values()];
}
