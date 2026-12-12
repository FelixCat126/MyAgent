import type { LegalIntakeResult, LegalReviewIssue, LegalReviewSummary } from '../legalIntake/types';
import { stableLegalReviewTextId } from '../legalIntake/reviewIdentity';
import { sha256Hex } from '../shared/sha256';
import { stableStringify } from '../shared/stable';
import type { LegalDeliveryRecord } from '../legalDelivery/types';
import type { FileInfo } from '../types';
import type { LegalAuthority } from '../legalPro/types';
import { selectLossScenario } from '../legalPro/calculation';
import { legalLossClaimErrors } from '../legalPro/lossClaim';

export function isLegalAuthorityVerified(authority: LegalAuthority): boolean {
  return authority.status === 'official-verified'
    && typeof authority.contentHash === 'string' && /^[a-f0-9]{64}$/.test(authority.contentHash)
    && Number.isSafeInteger(authority.checkedAt) && Number(authority.checkedAt) >= 0
    && authority.repealed !== true;
}

export interface PackTask {
  id: string;
  kind: string;
  status: string;
  updatedAt: number;
  workspaceId?: string;
  parentTaskId?: string;
  result?: unknown;
  checkpoint?: unknown;
}

export function legalIntakeResult(task?: PackTask): LegalIntakeResult | undefined {
  if (!task || !['legal-intake', 'legal-intake-revision'].includes(task.kind) || task.status !== 'completed' || !task.result) return undefined;
  const result = task.result as Partial<LegalIntakeResult>;
  return result.matter && result.pleading && Array.isArray(result.artifacts) ? result as LegalIntakeResult : undefined;
}

export function latestLegalIntake(tasks: readonly PackTask[]): PackTask | undefined {
  return tasks.filter((task) => legalIntakeResult(task)).sort((left, right) => {
    const revision = (legalIntakeResult(right)?.revision ?? 1) - (legalIntakeResult(left)?.revision ?? 1);
    return revision || right.updatedAt - left.updatedAt || (left.id < right.id ? -1 : left.id > right.id ? 1 : 0);
  })[0];
}

export function latestHearingTask(tasks: readonly PackTask[], sourceTask?: PackTask): PackTask | undefined {
  const sourceResult = legalIntakeResult(sourceTask);
  if (!sourceTask || !sourceResult) return undefined;
  return tasks.filter((task) => {
    if (task.kind !== 'legal-hearing' || task.status !== 'completed' || task.parentTaskId !== sourceTask.id) return false;
    const result = task.result as { sourceFingerprint?: string; files?: unknown } | undefined;
    return Boolean(result && result.sourceFingerprint === sourceResult.sourceFingerprint && Array.isArray(result.files));
  }).sort((left, right) => right.updatedAt - left.updatedAt || (left.id < right.id ? -1 : 1))[0];
}

export type LegalHomeReviewEntry = LegalReviewIssue;

function reviewIssue(
  result: LegalIntakeResult,
  input: Omit<LegalReviewIssue, 'fingerprint' | 'revision' | 'status' | 'message'> & { detail: string },
): LegalReviewIssue {
  const revision = Number.isSafeInteger(result.revision) && Number(result.revision) > 0 ? Number(result.revision) : 1;
  const fingerprint = sha256Hex(stableStringify({ id: input.id, code: input.code, title: input.title, detail: input.detail, severity: input.severity, resolution: input.resolution }));
  const current = (result.reviewDecisions ?? []).find((item) => item.revision === revision && item.itemId === input.id && item.fingerprint === fingerprint);
  return {
    ...input,
    fingerprint,
    revision,
    status: current?.decision === 'rejected' ? 'rejected' : current?.decision === 'reviewed' ? 'reviewed' : 'pending',
    message: input.detail,
  };
}

/** All issues for the current revision, including immutable current decisions. */
export function legalCurrentReviewIssues(result: LegalIntakeResult): LegalReviewIssue[] {
  const issue = (input: Parameters<typeof reviewIssue>[1]) => reviewIssue(result, input);
  return [
    ...result.matter.contradictions.map((item) => issue({ id: item.id, code: `contradiction-${item.kind}`, title: '材料口径需要核对', detail: item.message, severity: item.severity, resolution: item.severity === 'error' ? 'revise' : 'review' })),
    ...result.matter.missingItems.map((item) => issue({ id: `missing-${stableLegalReviewTextId(item)}`, code: 'missing-item', title: '需要补充或确认', detail: item, severity: 'review', resolution: 'revise' })),
    ...result.pleading.issues.map((item) => issue({ id: `pleading-${item.fieldId ?? 'general'}-${item.code}-${stableLegalReviewTextId(item.message)}`, code: `pleading-${item.code}`, title: '起诉状 QA', detail: item.message, severity: item.severity, resolution: item.severity === 'error' ? 'revise' : 'review' })),
    ...legalLossClaimErrors(result.matter).map((message) => issue({ id: `loss-invalid-${stableLegalReviewTextId(message)}`, code: 'loss-claim-invalid', title: '损失清单必须修订', detail: message, severity: 'error', resolution: 'revise' })),
    ...(result.matter.lossClaim ? [issue({
      id: 'loss-claim-current-review', code: 'loss-claim-current-review', title: '律师复核当前损失清单与情景',
      detail: `清单指纹 ${sha256Hex(stableStringify(result.matter.lossClaim))}；采用 ${result.matter.lossClaim.scenarioId}；暂计 ${selectLossScenario(result.matter.loss, result.matter.lossClaim.scenarioId)?.total ?? '待确认'} ${result.matter.loss?.currency ?? result.matter.lossClaim.input.currency}；理由：${result.matter.lossClaim.reason}。仅为用户主张及材料支持暂计，不代表法院支持或已递交。`,
      severity: 'review', resolution: 'review',
    })] : []),
    ...(result.matter.authorities ?? []).filter((authority) => !isLegalAuthorityVerified(authority)).map((authority) => issue({
      id: `authority-${authority.id}`, code: `authority-${authority.status}`, title: '法律依据未完成官方精确核验',
      detail: `${authority.law} ${authority.article}：${authority.status}${authority.error ? `；${authority.error}` : ''}`,
      severity: 'error', resolution: 'revise',
    })),
    ...(result.rejectedSources ?? []).map((item) => issue({ id: item.id, code: 'rejected-source', title: `无法解析：${item.name}`, detail: item.error, severity: 'error', resolution: 'revise' })),
    ...result.matter.sources.flatMap((source) => [
      ...(source.duplicateOf ? [issue({ id: source.id, code: 'duplicate-source', title: `重复材料：${source.name}`, detail: '内容完全重复，未重复计入案件和交付。', severity: 'review', resolution: 'review' })] : []),
      ...(source.ocrPages ?? []).filter((page) => page.method === 'failed' || (page.confidence !== undefined && page.confidence < 60)).map((page) => issue({
        id: `${source.id}:page:${page.page}`, code: 'ocr-review', title: `${source.name} · 第 ${page.page} 页 OCR`,
        detail: page.error || page.warning || `识别置信度 ${page.confidence ?? '未知'}%`, severity: page.method === 'failed' ? 'error' : 'review', resolution: page.method === 'failed' ? 'revise' : 'review',
      })),
    ]),
  ];
}

export function legalReviewSummary(result: LegalIntakeResult, issues = legalCurrentReviewIssues(result)): LegalReviewSummary {
  const revision = Number.isSafeInteger(result.revision) && Number(result.revision) > 0 ? Number(result.revision) : 1;
  const pendingCount = issues.filter((issue) => issue.resolution === 'review' && issue.status === 'pending').length;
  const rejectedCount = issues.filter((issue) => issue.status === 'rejected').length;
  const reviseRequiredCount = issues.filter((issue) => issue.resolution === 'revise').length;
  return {
    revision,
    total: issues.length,
    pendingCount,
    reviewedCount: issues.filter((issue) => issue.status === 'reviewed').length,
    rejectedCount,
    reviseRequiredCount,
    readyForFinalDelivery: pendingCount === 0 && rejectedCount === 0 && reviseRequiredCount === 0,
  };
}

export function legalHomeReviewEntries(result?: LegalIntakeResult): LegalHomeReviewEntry[] {
  if (!result) return [];
  const issues = result.issues?.length || result.reviewSummary ? (result.issues ?? []) : legalCurrentReviewIssues(result);
  const revision = Number.isSafeInteger(result.revision) && Number(result.revision) > 0 ? Number(result.revision) : 1;
  return issues.filter((entry) => entry.revision === revision && entry.status === 'pending');
}

export function lawyerMatterWorkspaceData(input: { matterId: string; tasks: readonly PackTask[] }) {
  const tasks = input.tasks.filter((task) => task.workspaceId === input.matterId || (task.checkpoint as { workspaceId?: unknown } | undefined)?.workspaceId === input.matterId);
  const latestIntake = latestLegalIntake(tasks);
  const legalResult = legalIntakeResult(latestIntake);
  const hearingTask = latestHearingTask(tasks, latestIntake);
  const hearingFiles = hearingTask ? ((hearingTask.result as { files?: FileInfo[] }).files ?? []) : [];
  const deliveries: LegalDeliveryRecord[] = legalResult?.deliveries ?? [];
  const latestDelivery = deliveries[deliveries.length - 1];
  const hearingCurrent = !hearingTask || latestDelivery?.hearingTaskId === hearingTask.id;
  return {
    matterId: input.matterId,
    latestIntake,
    legalResult,
    hearingTask,
    hearingFiles,
    reviewEntries: legalHomeReviewEntries(legalResult),
    deliveries,
    deliveryFreshness: !latestDelivery ? 'none' : latestDelivery.sourceFingerprint === legalResult?.sourceFingerprint && hearingCurrent ? 'current' : 'stale',
    runningCount: tasks.filter((task) => ['queued', 'running', 'awaiting_action', 'interrupted'].includes(task.status)).length,
  };
}
