import type { LegalIntakeResult } from '../legalIntake/types';
import { stableLegalReviewTextId } from '../legalIntake/reviewIdentity';
import type { LegalDeliveryRecord } from '../legalDelivery/types';
import type { RuntimeTask } from '../runtime/api';
import type { Matter, MatterTodo } from './types';
import type { ChatSession } from '../../types';
import { collectMatterArtifacts, filterMatterSessions, filterMatterTasks, isUnfinishedTask } from './selectors';

export interface LegalHomeReviewEntry {
  id: string;
  title: string;
  detail: string;
  severity: 'error' | 'review';
}

export interface MatterHomeSummary {
  matter: Matter;
  sessions: ChatSession[];
  tasks: RuntimeTask[];
  todos: MatterTodo[];
  latestIntake?: RuntimeTask;
  legalResult?: LegalIntakeResult;
  hearingTask?: RuntimeTask;
  hearingFiles: import('../../types/message').FileInfo[];
  reviewEntries: LegalHomeReviewEntry[];
  artifacts: ReturnType<typeof collectMatterArtifacts>;
  deliveries: LegalDeliveryRecord[];
  deliveryFreshness: 'none' | 'current' | 'stale';
  runningCount: number;
}

export function legalIntakeResult(task?: RuntimeTask): LegalIntakeResult | undefined {
  if (!task || !['legal-intake', 'legal-intake-revision'].includes(task.kind) || task.status !== 'completed' || !task.result) return undefined;
  const result = task.result as Partial<LegalIntakeResult>;
  return result.matter && result.pleading && Array.isArray(result.artifacts) ? result as LegalIntakeResult : undefined;
}

export function latestLegalIntake(tasks: readonly RuntimeTask[]): RuntimeTask | undefined {
  return tasks.filter((task) => legalIntakeResult(task)).sort((left, right) => {
    const revision = (legalIntakeResult(right)?.revision ?? 1) - (legalIntakeResult(left)?.revision ?? 1);
    return revision || right.updatedAt - left.updatedAt;
  })[0];
}

export function latestHearingTask(tasks: readonly RuntimeTask[], sourceTask?: RuntimeTask): RuntimeTask | undefined {
  const sourceResult = legalIntakeResult(sourceTask);
  if (!sourceTask || !sourceResult) return undefined;
  return tasks.filter((task) => {
    if (task.kind !== 'legal-hearing' || task.status !== 'completed' || task.parentTaskId !== sourceTask.id) return false;
    const result = task.result as { sourceFingerprint?: string; files?: unknown } | undefined;
    if (!result) return false;
    return result.sourceFingerprint === sourceResult.sourceFingerprint && Array.isArray(result.files);
  }).sort((left, right) => right.updatedAt - left.updatedAt)[0];
}

export function hearingFiles(task?: RuntimeTask): import('../../types/message').FileInfo[] {
  if (!task) return [];
  const files = (task.result as { files?: unknown } | undefined)?.files;
  return Array.isArray(files) ? files as import('../../types/message').FileInfo[] : [];
}

export function legalHomeReviewEntries(result?: LegalIntakeResult): LegalHomeReviewEntry[] {
  if (!result) return [];
  const decided = new Set((result.reviewDecisions ?? []).map((item) => item.itemId));
  const entries: LegalHomeReviewEntry[] = [
    ...result.matter.contradictions.map((item) => ({ id: item.id, title: '材料口径需要核对', detail: item.message, severity: item.severity })),
    ...result.matter.missingItems.map((item) => ({ id: `missing-${stableLegalReviewTextId(item)}`, title: '需要补充或确认', detail: item, severity: 'review' as const })),
    ...result.pleading.issues.map((item) => ({ id: `pleading-${item.fieldId ?? 'general'}-${item.code}-${stableLegalReviewTextId(item.message)}`, title: '起诉状 QA', detail: item.message, severity: item.severity })),
    ...(result.rejectedSources ?? []).map((item) => ({ id: item.id, title: `无法解析：${item.name}`, detail: item.error, severity: 'error' as const })),
    ...result.matter.sources.flatMap((source) => [
      ...(source.duplicateOf ? [{ id: source.id, title: `重复材料：${source.name}`, detail: '内容完全重复，未重复计入案件和交付。', severity: 'review' as const }] : []),
      ...(source.ocrPages ?? []).filter((page) => page.method === 'failed' || (page.confidence !== undefined && page.confidence < 60)).map((page) => ({ id: `${source.id}:page:${page.page}`, title: `${source.name} · 第 ${page.page} 页 OCR`, detail: page.error || page.warning || `识别置信度 ${page.confidence ?? '未知'}%`, severity: page.method === 'failed' ? 'error' as const : 'review' as const })),
    ]),
  ];
  return entries.filter((entry) => !decided.has(entry.id));
}

export function buildMatterHomeSummary(input: {
  matter: Matter;
  sessions: readonly ChatSession[];
  tasks: readonly RuntimeTask[];
  todos: readonly MatterTodo[];
}): MatterHomeSummary {
  const tasks = filterMatterTasks(input.tasks, input.matter.id);
  const sessions = filterMatterSessions(input.sessions, input.matter.id);
  const latestIntake = latestLegalIntake(tasks);
  const legalResult = legalIntakeResult(latestIntake);
  const hearingTask = latestHearingTask(tasks, latestIntake);
  const deliveries = legalResult?.deliveries ?? [];
  const latestDelivery = deliveries.at(-1);
  const hearingCurrent = !hearingTask || latestDelivery?.hearingTaskId === hearingTask.id;
  return {
    matter: input.matter,
    sessions,
    tasks,
    todos: input.todos.filter((todo) => todo.matterId === input.matter.id),
    latestIntake,
    legalResult,
    hearingTask,
    hearingFiles: hearingFiles(hearingTask),
    reviewEntries: legalHomeReviewEntries(legalResult),
    artifacts: collectMatterArtifacts(tasks),
    deliveries,
    deliveryFreshness: !latestDelivery ? 'none' : latestDelivery.sourceFingerprint === legalResult?.sourceFingerprint && hearingCurrent ? 'current' : 'stale',
    runningCount: tasks.filter(isUnfinishedTask).length,
  };
}
