import type { RuntimeTask, TaskStatus } from '../runtime/api';
import { professionalPackResultEnvelope } from '../packs/resultEnvelope';
import {
  professionalPackPublicationReceipts,
  type ProfessionalPackPublicationReceiptProjection,
  type ProfessionalPackTaskArtifact,
} from '../packs/taskProjection';
import type { PackWorkspaceOperation } from './types';

const TASK_METADATA_PREFIX = 'myagent:professional-pack-task:v1:';
const OPERATIONS = new Set<PackWorkspaceOperation>(['run', 'revise', 'review', 'deliver']);

export interface ProfessionalPackSourceRef {
  sourceId?: string;
  path?: string;
  sheet?: string;
  cell?: string;
  address?: string;
  field?: string;
  page?: number;
  line?: number;
  excerpt?: string;
  url?: string;
  locator?: string;
}

export interface ProfessionalPackPublicIssue {
  id: string;
  fingerprint?: string;
  revision?: number;
  status?: string;
  resolution?: string;
  message: string;
  code?: string;
  severity?: 'info' | 'warning' | 'error';
  sourceRefs: ProfessionalPackSourceRef[];
}

export interface ProfessionalPackTimelineNode {
  task: RuntimeTask;
  taskId: string;
  operation?: PackWorkspaceOperation;
  executionId?: string;
  preflight: boolean;
  revision: number;
  status: TaskStatus;
}

export interface ProfessionalPackIssueComparison {
  issueId: string;
  change: 'added' | 'removed' | 'changed' | 'unchanged';
  before?: ProfessionalPackPublicIssue;
  after?: ProfessionalPackPublicIssue;
}

export interface ProfessionalPackArtifactVersion {
  generationId: string;
  revision?: number;
  artifact: ProfessionalPackTaskArtifact;
}

export interface ProfessionalPackArtifactComparison {
  key: string;
  change: 'added' | 'removed' | 'changed' | 'unchanged';
  before?: ProfessionalPackArtifactVersion;
  after?: ProfessionalPackArtifactVersion;
}

export interface ProfessionalPackComparison {
  issues: ProfessionalPackIssueComparison[];
  artifacts: ProfessionalPackArtifactComparison[];
  afterHasPublications: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function positiveRevision(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

function taskMetadata(task: RuntimeTask | undefined): Record<string, unknown> | undefined {
  if (!task?.prompt?.startsWith(TASK_METADATA_PREFIX)) return undefined;
  try {
    const parsed: unknown = JSON.parse(task.prompt.slice(TASK_METADATA_PREFIX.length));
    return isRecord(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

export function professionalPackTaskExecution(task: RuntimeTask | undefined): {
  operation?: PackWorkspaceOperation;
  executionId?: string;
  preflight: boolean;
} {
  const metadata = taskMetadata(task);
  const operation = OPERATIONS.has(metadata?.operation as PackWorkspaceOperation)
    ? metadata?.operation as PackWorkspaceOperation : undefined;
  const result = task?.result;
  const resultExecutionId = isRecord(result) && typeof result.executionId === 'string' ? result.executionId : undefined;
  const executionId = text(metadata?.executionId) ?? resultExecutionId;
  const envelope = professionalPackResultEnvelope(task?.result);
  const preflight = envelope?.currentStep === 'preflight'
    || Boolean(executionId && /(?:^|[.-])preflight(?:$|[.-])/i.test(executionId));
  return { operation, executionId, preflight };
}

export function professionalPackOperationUnavailableReason(
  task: RuntimeTask | undefined,
  operation: PackWorkspaceOperation,
): string | undefined {
  if (operation === 'run') return undefined;
  const label = operation === 'review' ? '复核' : operation === 'revise' ? '修订' : '交付';
  if (!task) return `${label}需要先选择一个当前任务作为 parentTaskId`;
  if (professionalPackTaskExecution(task).preflight) return '受理预检不是完整业务结果，必须先启动完整运行，不能直接复核、修订或交付';
  if (task.status !== 'completed') return `只有已完成任务可以创建${label}；当前状态为 ${task.status}，请走原复核或恢复路径`;
  if (operation === 'deliver' && task.result === undefined) return '当前任务没有可公开读取的完整业务结果，不能创建交付';
  return undefined;
}

function nestedRevision(value: unknown, depth = 0): number | undefined {
  if (!isRecord(value) || depth > 4) return undefined;
  const direct = positiveRevision(value.revision);
  if (direct !== undefined) return direct;
  for (const key of ['result', 'output', 'calculation', 'engine', 'state']) {
    const nested = nestedRevision(value[key], depth + 1);
    if (nested !== undefined) return nested;
  }
  return undefined;
}

/** Public result and narrow protocol metadata only; sealed checkpoints are never inspected. */
export function professionalPackPublicRevision(task: RuntimeTask | undefined): number {
  const envelope = professionalPackResultEnvelope(task?.result);
  const explicit = positiveRevision(envelope?.revision) ?? nestedRevision(envelope?.result);
  if (explicit !== undefined) return explicit;
  if (isRecord(task?.result) && isRecord(task.result.outputs)) {
    for (const output of Object.values(task.result.outputs).reverse()) {
      const revision = nestedRevision(output);
      if (revision !== undefined) return revision;
    }
  }
  const input = taskMetadata(task)?.input;
  return isRecord(input) ? positiveRevision(input.revision) ?? 0 : 0;
}

function sourceRef(value: unknown): ProfessionalPackSourceRef | undefined {
  if (!isRecord(value)) return undefined;
  const result: ProfessionalPackSourceRef = {};
  for (const key of ['sourceId', 'path', 'sheet', 'cell', 'address', 'field', 'excerpt', 'url', 'locator'] as const) {
    const item = text(value[key]);
    if (item) result[key] = item;
  }
  for (const key of ['page', 'line'] as const) {
    const item = value[key];
    if (typeof item === 'number' && Number.isSafeInteger(item) && item >= 0) result[key] = item;
  }
  return Object.keys(result).length ? result : undefined;
}

function publicIssue(value: unknown, taskRevision: number): ProfessionalPackPublicIssue | undefined {
  if (!isRecord(value)) return undefined;
  const id = text(value.id) ?? text(value.issueId);
  if (!id) return undefined;
  const severity = value.severity === 'info' || value.severity === 'warning' || value.severity === 'error'
    ? value.severity : undefined;
  const sourceRefs = Array.isArray(value.sourceRefs)
    ? value.sourceRefs.map(sourceRef).filter((item): item is ProfessionalPackSourceRef => Boolean(item)) : [];
  const revision = positiveRevision(value.revision) ?? (taskRevision > 0 ? taskRevision : undefined);
  return {
    id,
    ...(text(value.fingerprint) ? { fingerprint: text(value.fingerprint) } : {}),
    ...(revision !== undefined ? { revision } : {}),
    ...(text(value.status) ? { status: text(value.status) } : {}),
    ...(text(value.resolution) ? { resolution: text(value.resolution) } : {}),
    message: text(value.message) ?? text(value.detail) ?? text(value.title) ?? text(value.code) ?? id,
    ...(text(value.code) ? { code: text(value.code) } : {}),
    ...(severity ? { severity } : {}),
    sourceRefs,
  };
}

function rawPublicIssues(task: RuntimeTask | undefined): unknown[] {
  const direct = task?.result;
  if (isRecord(direct) && direct.schemaVersion === 1 && Object.prototype.hasOwnProperty.call(direct, 'result')) {
    if (Array.isArray(direct.issues)) return direct.issues;
    if (isRecord(direct.result) && Array.isArray(direct.result.issues)) return direct.result.issues;
  }
  const envelope = professionalPackResultEnvelope(direct);
  if (envelope) {
    if (Array.isArray(envelope.issues)) return envelope.issues;
    if (isRecord(envelope.result) && Array.isArray(envelope.result.issues)) return envelope.result.issues;
  }
  if (!isRecord(direct) || !isRecord(direct.outputs)) return [];
  for (const output of Object.values(direct.outputs).reverse()) {
    if (!isRecord(output)) continue;
    if (Array.isArray(output.issues)) return output.issues;
    const result = isRecord(output.result) ? output.result : undefined;
    if (result && Array.isArray(result.issues)) return result.issues;
  }
  return [];
}

export function professionalPackPublicIssues(task: RuntimeTask | undefined): ProfessionalPackPublicIssue[] {
  if (!task) return [];
  const revision = professionalPackPublicRevision(task);
  const issues = new Map<string, ProfessionalPackPublicIssue>();
  for (const raw of rawPublicIssues(task)) {
    const issue = publicIssue(raw, revision);
    if (!issue) continue;
    const key = `${issue.id}|${issue.fingerprint ?? ''}|${issue.revision ?? 0}`;
    if (!issues.has(key)) issues.set(key, issue);
  }
  return [...issues.values()];
}

export function professionalPackTimeline(
  selectedTask: RuntimeTask | undefined,
  tasks: readonly RuntimeTask[],
): ProfessionalPackTimelineNode[] {
  if (!selectedTask) return [];
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const lineage: RuntimeTask[] = [];
  const visited = new Set<string>();
  let current: RuntimeTask | undefined = selectedTask;
  while (current && !visited.has(current.id)) {
    visited.add(current.id);
    lineage.unshift(current);
    current = current.parentTaskId ? byId.get(current.parentTaskId) : undefined;
  }
  return lineage.map((task) => {
    const execution = professionalPackTaskExecution(task);
    return {
      task,
      taskId: task.id,
      ...execution,
      revision: professionalPackPublicRevision(task),
      status: task.status,
    };
  });
}

export function professionalPackPublicPublications(task: RuntimeTask | undefined): ProfessionalPackPublicationReceiptProjection[] {
  return task ? professionalPackPublicationReceipts(task) : [];
}

function issueChanged(before: ProfessionalPackPublicIssue, after: ProfessionalPackPublicIssue): boolean {
  return before.fingerprint !== after.fingerprint || before.status !== after.status
    || before.resolution !== after.resolution || before.message !== after.message
    || before.severity !== after.severity;
}

function compareIssues(before: RuntimeTask | undefined, after: RuntimeTask | undefined): ProfessionalPackIssueComparison[] {
  const beforeIssues = new Map(professionalPackPublicIssues(before).map((issue) => [issue.id, issue]));
  const afterIssues = new Map(professionalPackPublicIssues(after).map((issue) => [issue.id, issue]));
  const ids = [...new Set([...beforeIssues.keys(), ...afterIssues.keys()])].sort();
  return ids.map((issueId) => {
    const previous = beforeIssues.get(issueId);
    const current = afterIssues.get(issueId);
    const change = !previous ? 'added' : !current ? 'removed' : issueChanged(previous, current) ? 'changed' : 'unchanged';
    return { issueId, change, ...(previous ? { before: previous } : {}), ...(current ? { after: current } : {}) };
  });
}

function artifactVersions(task: RuntimeTask | undefined): Map<string, ProfessionalPackArtifactVersion> {
  const versions = new Map<string, ProfessionalPackArtifactVersion>();
  for (const receipt of professionalPackPublicPublications(task)) {
    for (const artifact of receipt.artifacts) {
      const key = `${artifact.kind ?? 'other'}|${artifact.name}`;
      versions.set(key, { generationId: receipt.generationId, ...(receipt.revision !== undefined ? { revision: receipt.revision } : {}), artifact });
    }
  }
  return versions;
}

function compareArtifacts(before: RuntimeTask | undefined, after: RuntimeTask | undefined): ProfessionalPackArtifactComparison[] {
  // A review/revise node without a new receipt is not evidence that immutable files were deleted.
  if (!professionalPackPublicPublications(after).length) return [];
  const previous = artifactVersions(before);
  const current = artifactVersions(after);
  const keys = [...new Set([...previous.keys(), ...current.keys()])].sort();
  return keys.map((key) => {
    const beforeVersion = previous.get(key);
    const afterVersion = current.get(key);
    const change = !beforeVersion ? 'added' : !afterVersion ? 'removed'
      : beforeVersion.artifact.sha256 !== afterVersion.artifact.sha256 ? 'changed' : 'unchanged';
    return { key, change, ...(beforeVersion ? { before: beforeVersion } : {}), ...(afterVersion ? { after: afterVersion } : {}) };
  });
}

export function compareProfessionalPackTasks(
  before: RuntimeTask | undefined,
  after: RuntimeTask | undefined,
): ProfessionalPackComparison {
  return {
    issues: compareIssues(before, after),
    artifacts: compareArtifacts(before, after),
    afterHasPublications: professionalPackPublicPublications(after).length > 0,
  };
}
