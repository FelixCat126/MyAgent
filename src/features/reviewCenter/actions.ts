import type { RedlineReviewState } from '../redline/reviewStore';
import { useRedlineReviewStore } from '../redline/reviewStore';
import { useReviewAuditStore } from './auditStore';
import type { ReviewAuditState } from './auditStore';
import { useReviewCenterStore } from './reviewStore';
import type { ReviewCenterState } from './reviewStore';
import type {
  ReviewActionId,
  ReviewActionResult,
  ReviewAuditSnapshot,
  ReviewCenterAPI,
  ReviewItem,
} from './types';

export interface ReviewActionDependencies {
  api?: ReviewCenterAPI;
  now?: () => number;
  auditStore?: Pick<ReviewAuditState, 'appendAudit'>;
  decisionStore?: Pick<ReviewCenterState, 'markEvidenceReviewed' | 'markRead'>;
  redlineSetDecision?: RedlineReviewState['setDecision'];
}

function itemSnapshot(item: ReviewItem): ReviewAuditSnapshot {
  return {
    status: item.status,
    read: item.readAt !== undefined,
    ...(item.sourceDecision ? { sourceDecision: item.sourceDecision } : {}),
  };
}

function errorText(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}

const SENSITIVE_REVIEW_TITLE = '敏感职业包人工复核';
// ReviewAuditInput requires a non-empty reason; this fixed marker is not the human-entered reason.
const SENSITIVE_REVIEW_REASON = '真实理由已由 professionalPackReview 密封保存';
const SENSITIVE_REVIEW_FAILURE = '敏感职业包复核操作失败';

function isSensitiveProfessionalReview(item: ReviewItem): boolean {
  return item.source.kind === 'professional-pack' && item.source.task.sensitive === true;
}

function auditSnapshot(item: ReviewItem, snapshot: ReviewAuditSnapshot): ReviewAuditSnapshot {
  if (!isSensitiveProfessionalReview(item)) return snapshot;
  return {
    status: snapshot.status,
    read: snapshot.read,
    ...(snapshot.sourceDecision ? { sourceDecision: snapshot.sourceDecision } : {}),
  };
}

function requiredApi(dependencies: ReviewActionDependencies): ReviewCenterAPI {
  const api = dependencies.api ?? window.electron as unknown as ReviewCenterAPI;
  if (!api) throw new Error('Runtime API 不可用');
  return api;
}

async function performAction(
  item: ReviewItem,
  action: ReviewActionId,
  reason: string,
  now: number,
  dependencies: ReviewActionDependencies,
): Promise<ReviewAuditSnapshot> {
  const before = itemSnapshot(item);
  const decisionStore = dependencies.decisionStore ?? useReviewCenterStore.getState();

  if (action === 'mark-read') {
    const receipt = decisionStore.markRead(item.id, reason, now);
    return { ...before, read: true, detail: `阅读回执时间：${receipt.readAt}` };
  }

  if (item.source.kind === 'professional-pack') {
    if (action !== 'approve' && action !== 'reject') throw new Error('该职业包复核动作不受支持');
    const api = requiredApi(dependencies);
    const decision = action === 'approve' ? 'approve' : 'reject';
    const response = await api.professionalPackReview({
      taskId: item.source.task.id,
      reviewId: item.source.review.reviewId,
      reason,
      decision,
      reviewer: 'local-user',
    });
    if (!response.ok) throw new Error(response.error || '职业包复核决定保存失败');
    return {
      ...before,
      status: decision === 'approve' ? 'approved' : 'rejected',
      sourceDecision: decision === 'approve' ? 'approved' : 'rejected',
      detail: `已调用 professionalPackReview；已保存${decision === 'approve' ? '批准' : '驳回'}决定，来源和历史成果未修改`,
    };
  }

  if (item.source.kind === 'runtime' || item.source.kind === 'event-action') {
    const api = requiredApi(dependencies);
    const retry = action === 'retry' || action === 'approve';
    const cancel = action === 'cancel' || action === 'reject';
    if (!retry && !cancel) throw new Error('该 Runtime 动作不受支持');
    const task = retry
      ? await api.runtimeRetryTask(item.source.task.id)
      : await api.runtimeCancelTask(item.source.task.id);
    return {
      status: task.status,
      read: before.read,
      sourceDecision: task.status,
      detail: retry ? '已调用 runtimeRetryTask' : '已调用 runtimeCancelTask',
    };
  }

  if (item.source.kind === 'mcp') {
    const api = requiredApi(dependencies);
    if (action === 'reject' || action === 'cancel') {
      await api.runtimeCancelMcpCall(item.source.call.id);
      return {
        ...before,
        status: 'rejected',
        sourceDecision: 'rejected',
        detail: '已调用 runtimeCancelMcpCall；本次调用未获批准',
      };
    }
    if (action !== 'approve') throw new Error('该 MCP 动作不受支持');
    const result = await api.runtimeApproveMcpCall(item.source.call.id);
    const status = result.authorizationRequired
      ? 'pending'
      : result.rejected
        ? 'rejected'
        : result.error
          ? 'failed'
          : 'approved';
    return {
      ...before,
      status,
      sourceDecision: status,
      ...(result.error ? { detail: result.error } : { detail: '已调用 runtimeApproveMcpCall' }),
    };
  }

  if (item.source.kind === 'legal-intake') {
    if (action !== 'mark-reviewed' && action !== 'reject') throw new Error('该法律复核动作不受支持');
    const api = requiredApi(dependencies);
    if (typeof api.legalIntakeReview !== 'function') throw new Error('法律复核 API 不可用');
    const decision = action === 'mark-reviewed' ? 'reviewed' : 'rejected';
    const response = await api.legalIntakeReview({
      taskId: item.source.taskId,
      itemIds: [item.source.itemId],
      decision,
      reason,
    });
    if (!response.ok) throw new Error(response.error || '法律复核决定保存失败');
    return {
      ...before,
      status: decision,
      sourceDecision: decision,
      detail: `已调用 legalIntakeReview；法律来源已保存${decision === 'reviewed' ? '人工复核' : '人工驳回'}决定，原始材料及成果未修改`,
    };
  }

  if (item.source.kind === 'redline') {
    if (action !== 'accept' && action !== 'reject') throw new Error('该红线动作不受支持');
    const status = action === 'accept' ? 'accepted' : 'rejected';
    const setDecision = dependencies.redlineSetDecision ?? useRedlineReviewStore.getState().setDecision;
    setDecision(item.source.report.id, item.source.change.id, status, reason, now);
    return {
      ...before,
      status,
      sourceDecision: status,
      detail: '红线人工决定已持久化；原文档未修改',
    };
  }

  if (item.source.kind === 'evidence' && action === 'mark-reviewed') {
    const decision = decisionStore.markEvidenceReviewed(item.id, reason, now);
    return {
      ...before,
      status: 'reviewed',
      sourceDecision: 'reviewed',
      detail: `人工复核时间：${decision.reviewedAt}；证据源未修改`,
    };
  }

  throw new Error('该证据动作不受支持');
}

/**
 * Executes exactly one source action and appends exactly one audit record for the
 * completed attempt. There is deliberately no batch approval/write counterpart.
 */
export async function executeReviewAction(
  item: ReviewItem,
  action: ReviewActionId,
  reason: string,
  dependencies: ReviewActionDependencies = {},
): Promise<ReviewActionResult> {
  if (!item.actions.some((candidate) => candidate.id === action)) {
    throw new Error('当前复核项不允许此操作，请刷新后重试');
  }
  if (!reason.trim()) throw new Error('请填写操作理由');
  const now = (dependencies.now ?? Date.now)();
  const before = itemSnapshot(item);
  const sensitive = isSensitiveProfessionalReview(item);
  const auditStore = dependencies.auditStore ?? useReviewAuditStore.getState();
  try {
    const after = await performAction(item, action, reason.trim(), now, dependencies);
    const audit = auditStore.appendAudit({
      itemId: item.id,
      itemTitle: sensitive ? SENSITIVE_REVIEW_TITLE : item.title,
      itemType: item.type,
      matterId: sensitive ? null : item.matter.id,
      action,
      actor: 'local-user',
      at: now,
      reason: sensitive ? SENSITIVE_REVIEW_REASON : reason.trim(),
      before: auditSnapshot(item, before),
      after: auditSnapshot(item, after),
      outcome: 'success',
    }, now);
    return { itemId: item.id, action, before, after, audit };
  } catch (reasonValue) {
    const message = errorText(reasonValue);
    try {
      auditStore.appendAudit({
        itemId: item.id,
        itemTitle: sensitive ? SENSITIVE_REVIEW_TITLE : item.title,
        itemType: item.type,
        matterId: sensitive ? null : item.matter.id,
        action,
        actor: 'local-user',
        at: now,
        reason: sensitive ? SENSITIVE_REVIEW_REASON : reason.trim(),
        before: auditSnapshot(item, before),
        after: auditSnapshot(item, sensitive
          ? before
          : { ...before, detail: `操作失败：${message}` }),
        outcome: 'failure',
        error: sensitive ? SENSITIVE_REVIEW_FAILURE : message,
      }, now);
    } catch (auditReason) {
      throw new Error(`${message}；审计追加失败：${errorText(auditReason)}`);
    }
    throw reasonValue;
  }
}

/** Batch operations are restricted to read receipts, one audited item at a time. */
export async function markReviewItemsRead(
  items: readonly ReviewItem[],
  reason: string,
  dependencies: ReviewActionDependencies = {},
): Promise<ReviewActionResult[]> {
  if (!reason.trim()) throw new Error('请填写批量已阅读的理由');
  const results: ReviewActionResult[] = [];
  for (const item of items) {
    if (!item.actions.some((candidate) => candidate.id === 'mark-read')) continue;
    results.push(await executeReviewAction(item, 'mark-read', reason, dependencies));
  }
  return results;
}
