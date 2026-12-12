import type { RuntimeTask } from '../runtime/api';
import type { ProfessionalPackOrigin } from '../packs/types';
import {
  professionalPackPublicIssues,
  professionalPackPublicRevision,
  type ProfessionalPackPublicIssue,
} from '../packWorkspace/professionalPackTaskProjection';

export type ProfessionalBusinessIssueGroupKey = 'revise' | 'high' | 'medium' | 'low' | 'unknown';

export interface ProfessionalBusinessIssue {
  id: string;
  taskId: string;
  packId: string;
  matterId?: string;
  origin?: ProfessionalPackOrigin;
  revision: number;
  issue: ProfessionalPackPublicIssue;
  current: boolean;
  pending: boolean;
  updatedAt: number;
}

export interface ProfessionalBusinessIssueGroup {
  key: ProfessionalBusinessIssueGroupKey;
  label: string;
  issues: ProfessionalBusinessIssue[];
}

const GROUP_LABELS: Record<ProfessionalBusinessIssueGroupKey, string> = {
  revise: '必须修订',
  high: '高风险',
  medium: '中风险',
  low: '低风险',
  unknown: '未提供严重度',
};

function isResolved(status: string | undefined): boolean {
  return ['reviewed', 'confirmed', 'rejected', 'closed', 'resolved'].includes(status ?? '');
}

function rootTaskId(task: RuntimeTask, byId: ReadonlyMap<string, RuntimeTask>): string {
  const visited = new Set<string>();
  let current = task;
  while (current.parentTaskId && !visited.has(current.id)) {
    visited.add(current.id);
    const parent = byId.get(current.parentTaskId);
    if (!parent) break;
    current = parent;
  }
  return current.id;
}

/** Public result issues only. Host pendingReview gates deliberately stay on the existing approval path. */
export function collectProfessionalBusinessIssues(tasks: readonly RuntimeTask[]): ProfessionalBusinessIssue[] {
  const professionalTasks = tasks.filter((task) => task.kind === 'professional-pack' && task.status === 'completed');
  const byId = new Map(tasks.filter((task) => task.kind === 'professional-pack').map((task) => [task.id, task]));
  const latestByLineageRevision = new Map<string, { revision: number; updatedAt: number; taskId: string }>();
  for (const task of professionalTasks) {
    const root = rootTaskId(task, byId);
    const revision = professionalPackPublicRevision(task);
    const key = `${root}|${revision}`;
    const current = latestByLineageRevision.get(key);
    if (!current || task.updatedAt >= current.updatedAt) latestByLineageRevision.set(key, { revision, updatedAt: task.updatedAt, taskId: task.id });
  }
  const latestRevisionByRoot = new Map<string, number>();
  for (const [key, value] of latestByLineageRevision) {
    const [root] = key.split('|');
    latestRevisionByRoot.set(root, Math.max(latestRevisionByRoot.get(root) ?? 0, value.revision));
  }

  const issues = new Map<string, ProfessionalBusinessIssue>();
  for (const task of professionalTasks) {
    const root = rootTaskId(task, byId);
    const revision = professionalPackPublicRevision(task);
    const latest = latestByLineageRevision.get(`${root}|${revision}`);
    const currentRevision = latestRevisionByRoot.get(root) === revision;
    for (const issue of professionalPackPublicIssues(task)) {
      const issueRevision = issue.revision ?? revision;
      const current = currentRevision && latest?.taskId === task.id && issueRevision === revision;
      const pending = current && (!isResolved(issue.status) || (issue.resolution === 'revise' && issue.status !== 'rejected'));
      const id = [root, issueRevision, issue.id, issue.fingerprint ?? ''].join('|');
      const candidate: ProfessionalBusinessIssue = {
        id,
        taskId: task.id,
        packId: task.origin?.packId ?? 'unknown',
        ...(task.workspaceId ?? task.projectId ? { matterId: task.workspaceId ?? task.projectId } : {}),
        ...(task.origin ? { origin: task.origin } : {}),
        revision: issueRevision,
        issue,
        current,
        pending,
        updatedAt: task.updatedAt,
      };
      const existing = issues.get(id);
      if (!existing || candidate.updatedAt >= existing.updatedAt) issues.set(id, candidate);
    }
  }
  return [...issues.values()].sort((left, right) => Number(right.pending) - Number(left.pending)
    || Number(right.current) - Number(left.current) || right.updatedAt - left.updatedAt || left.id.localeCompare(right.id));
}

export function groupProfessionalBusinessIssues(issues: readonly ProfessionalBusinessIssue[]): ProfessionalBusinessIssueGroup[] {
  const groups = new Map<ProfessionalBusinessIssueGroupKey, ProfessionalBusinessIssue[]>();
  for (const item of issues) {
    const key = item.issue.resolution === 'revise' ? 'revise'
      : item.issue.severity === 'error' ? 'high'
        : item.issue.severity === 'warning' ? 'medium'
          : item.issue.severity === 'info' ? 'low' : 'unknown';
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return (Object.keys(GROUP_LABELS) as ProfessionalBusinessIssueGroupKey[])
    .filter((key) => groups.has(key))
    .map((key) => ({ key, label: GROUP_LABELS[key], issues: groups.get(key)! }));
}
