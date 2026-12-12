import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushZustandFilePersist } from '../../utils/zustandFileStorage';
import type { EvidenceBundle } from '../evidenceGraph/types';
import type { LegalIntakeResult } from '../legalIntake/types';
import { VISUAL_REDLINE_DISCLAIMER } from '../redline/types';
import type { RedlineReport } from '../redline/types';
import type { RuntimeSnapshot, RuntimeTask } from '../runtime/api';
import { executeReviewAction, markReviewItemsRead } from './actions';
import { aggregateReviewItems } from './aggregate';
import { reviewAuditToMarkdown } from './audit';
import {
  REVIEW_AUDIT_STORAGE_KEY,
  useReviewAuditStore,
  verifyReviewAuditLog,
} from './auditStore';
import { REVIEW_CENTER_STORAGE_KEY, useReviewCenterStore } from './reviewStore';
import type { ReviewAuditEntry, ReviewAuditInput, ReviewCenterAPI } from './types';

function task(id: string, status: RuntimeTask['status'], kind: RuntimeTask['kind'] = 'agent'): RuntimeTask {
  return { id, title: `任务 ${id}`, kind, status, workspaceId: 'm1', steps: [], createdAt: 1, updatedAt: 1 };
}

function snapshot(tasks: RuntimeTask[]): RuntimeSnapshot {
  return { tasks, schedules: [], connections: [] };
}

function api(overrides: Partial<ReviewCenterAPI>): ReviewCenterAPI {
  return { ...window.electron, ...overrides } as unknown as ReviewCenterAPI;
}

function evidence(): EvidenceBundle {
  return {
    id: 'bundle-action',
    kind: 'investigation',
    matterId: 'm1',
    title: '证据',
    createdAt: 10,
    sources: [],
    claims: [],
    edges: [],
    coverage: [],
    conflicts: [],
    invalidCitations: [{ id: 'bad-action', bundleId: 'bundle-action', matterId: 'm1', claimText: '声明', reference: 'S404', reason: 'unknown-ref', detail: '无效' }],
    warnings: [],
  };
}

function legalItems() {
  const result: LegalIntakeResult = {
    matter: {
      id: 'legal-action-matter', title: '法律复核动作', causeOfAction: 'sale-contract', sources: [], parties: [], facts: [], amounts: [],
      contradictions: [
        { id: 'legal-reviewed', kind: 'party', severity: 'review', message: '主体名称待核对', sourceRefs: [] },
        { id: 'legal-rejected', kind: 'source', severity: 'error', message: '来源问题待核对', sourceRefs: [] },
      ],
      missingItems: [], warnings: [], issues: [], evidence: [], authorities: [], invoices: [], web: [],
    },
    pleading: { templateId: 'sale', templateName: '买卖合同', templateKind: 'official', causeOfAction: 'sale-contract', templateVersion: '1', fields: [], issues: [] },
    artifacts: [], summary: '法律动作测试',
  };
  const legalTask: RuntimeTask = { ...task('legal-action-task', 'completed', 'legal-intake'), result };
  return aggregateReviewItems({ runtime: snapshot([legalTask]) });
}

function redline(): RedlineReport {
  return {
    id: 'report-action',
    versions: [],
    comparisons: [],
    timeline: [],
    changes: [{
      id: 'change-action', sourceChangeId: 'source-action', comparisonId: 'comparison-action',
      fromVersionIndex: 0, toVersionIndex: 1, kind: 'clause', key: 'clause-1', label: '价款变化',
      changeType: 'modified', reverted: false,
    }],
    clauseSummaries: [],
    reversions: [],
    revertedChangeIds: [],
    summary: { totalChanges: 1, added: 0, deleted: 0, modified: 1, revertedChanges: 0, clauseChanges: 1, semanticChanges: 0, tableCellChanges: 0, fileChanges: 0, incompleteComparisons: 0 },
    visualOnly: true,
    disclaimer: VISUAL_REDLINE_DISCLAIMER,
  };
}

function auditInput(entry: ReviewAuditEntry): ReviewAuditInput {
  return {
    itemId: entry.itemId,
    itemTitle: entry.itemTitle,
    itemType: entry.itemType,
    matterId: entry.matterId,
    action: entry.action,
    actor: 'local-user',
    at: entry.at,
    reason: entry.reason,
    before: entry.before,
    after: entry.after,
    outcome: entry.outcome,
    ...(entry.error ? { error: entry.error } : {}),
  };
}

beforeEach(() => {
  vi.restoreAllMocks();
  useReviewCenterStore.setState({ evidenceDecisions: {}, readReceipts: {} });
  useReviewAuditStore.setState({ entries: Object.freeze([]) });
});

describe('review center actions', () => {
  it('uses runtimeRetryTask/runtimeCancelTask for runtime and event-action approvals with before/after audit', async () => {
    const sourceTask = task('runtime-action', 'awaiting_action');
    const retry = vi.fn(async (id: string) => ({ ...sourceTask, id, status: 'running' as const, updatedAt: 2 }));
    const cancel = vi.fn(async (id: string) => ({ ...sourceTask, id, status: 'cancelled' as const, updatedAt: 3 }));
    const runtimeApi = api({ runtimeRetryTask: retry, runtimeCancelTask: cancel });
    const [runtimeItem] = aggregateReviewItems({ runtime: snapshot([sourceTask]) });
    const result = await executeReviewAction(runtimeItem!, 'retry', '人工确认恢复', { api: runtimeApi, now: () => 100 });
    expect(retry).toHaveBeenCalledWith('runtime-action');
    expect(result.before).toMatchObject({ status: 'pending', sourceDecision: 'awaiting_action', read: false });
    expect(result.after).toMatchObject({ status: 'running', sourceDecision: 'running' });
    expect(result.audit).toMatchObject({ actor: 'local-user', at: 100, reason: '人工确认恢复', outcome: 'success' });

    const eventTask = task('event-action-1', 'awaiting_action', 'event-action');
    const [eventItem] = aggregateReviewItems({ runtime: snapshot([eventTask]) });
    await executeReviewAction(eventItem!, 'approve', '只批准此事件', { api: runtimeApi, now: () => 101 });
    await executeReviewAction(eventItem!, 'reject', '撤回本次批准', { api: runtimeApi, now: () => 102 });
    expect(retry).toHaveBeenCalledWith('event-action-1');
    expect(cancel).toHaveBeenCalledWith('event-action-1');
    expect(useReviewAuditStore.getState().entries).toHaveLength(3);
  });

  it('uses fingerprint-bound professionalPackReview for approve and reject without runtime retry', async () => {
    const sourceTask: RuntimeTask = {
      ...task('pack-review', 'awaiting_action', 'professional-pack'),
      origin: { packId: 'tax-cn', version: '1.0.0', releaseDigest: 'a'.repeat(64), checkpointVersion: 1 },
      checkpoint: {
        pendingReview: { reviewId: 'review-tax-1', stepId: 'delivery-review', fingerprint: 'b'.repeat(64) },
      },
    };
    const professionalPackReview = vi.fn(async () => ({ ok: true as const }));
    const retry = vi.fn();
    const runtimeApi = api({ professionalPackReview, runtimeRetryTask: retry });
    const [item] = aggregateReviewItems({ runtime: snapshot([sourceTask]) });
    expect(item).toMatchObject({ type: 'professional-pack', status: 'pending' });
    expect(item.actions.map((action) => action.id)).toEqual(['approve', 'reject', 'mark-read']);

    const approved = await executeReviewAction(item, 'approve', '已核对规则和计算轨迹', { api: runtimeApi, now: () => 105 });
    const rejected = await executeReviewAction(item, 'reject', '缺少有效来源，不能交付', { api: runtimeApi, now: () => 106 });
    expect(professionalPackReview.mock.calls).toEqual([
      [{ taskId: 'pack-review', reviewId: 'review-tax-1', reason: '已核对规则和计算轨迹', decision: 'approve', reviewer: 'local-user' }],
      [{ taskId: 'pack-review', reviewId: 'review-tax-1', reason: '缺少有效来源，不能交付', decision: 'reject', reviewer: 'local-user' }],
    ]);
    expect(approved.after.status).toBe('approved');
    expect(rejected.after.status).toBe('rejected');
    expect(retry).not.toHaveBeenCalled();
    expect(useReviewAuditStore.getState().entries).toMatchObject([
      { itemTitle: sourceTask.title, reason: '已核对规则和计算轨迹', outcome: 'success' },
      { itemTitle: sourceTask.title, reason: '缺少有效来源，不能交付', outcome: 'success' },
    ]);
  });

  it('keeps sensitive professional task titles, reasons and errors out of the general audit', async () => {
    const secretTitle = '张三的秘密薪酬复核任务';
    const approveReason = '身份证号 11010119900101001X 已人工核对';
    const rejectReason = '病历原文与银行账号需要驳回';
    const sourceError = '上游错误包含张三病历原文';
    const sourceTask: RuntimeTask = {
      ...task('sensitive-pack-review', 'awaiting_action', 'professional-pack'),
      title: secretTitle,
      sensitive: true,
      workspaceId: 'private-matter',
      origin: { packId: 'hr-payroll-cn', version: '1.0.0', releaseDigest: 'a'.repeat(64), checkpointVersion: 1 },
      checkpoint: { pendingReview: { reviewId: 'sensitive-review-id', stepId: 'delivery-review', fingerprint: 'b'.repeat(64) } },
    };
    const professionalPackReview = vi.fn()
      .mockResolvedValueOnce({ ok: true as const })
      .mockResolvedValueOnce({ ok: false as const, error: sourceError });
    const runtimeApi = api({ professionalPackReview });
    const [item] = aggregateReviewItems({ runtime: snapshot([sourceTask]) });

    await executeReviewAction(item!, 'approve', approveReason, { api: runtimeApi, now: () => 107 });
    await expect(executeReviewAction(item!, 'reject', rejectReason, { api: runtimeApi, now: () => 108 })).rejects.toThrow(sourceError);
    expect(professionalPackReview.mock.calls).toEqual([
      [{ taskId: 'sensitive-pack-review', reviewId: 'sensitive-review-id', reason: approveReason, decision: 'approve', reviewer: 'local-user' }],
      [{ taskId: 'sensitive-pack-review', reviewId: 'sensitive-review-id', reason: rejectReason, decision: 'reject', reviewer: 'local-user' }],
    ]);

    const entries = useReviewAuditStore.getState().entries;
    const serialized = JSON.stringify(entries);
    for (const secret of [secretTitle, approveReason, rejectReason, sourceError, 'private-matter']) expect(serialized).not.toContain(secret);
    expect(entries).toMatchObject([
      {
        itemTitle: '敏感职业包人工复核', matterId: null, action: 'approve', outcome: 'success',
        reason: '真实理由已由 professionalPackReview 密封保存', after: { status: 'approved', sourceDecision: 'approved' },
      },
      {
        itemTitle: '敏感职业包人工复核', matterId: null, action: 'reject', outcome: 'failure',
        reason: '真实理由已由 professionalPackReview 密封保存', error: '敏感职业包复核操作失败', after: { status: 'pending', sourceDecision: 'pending' },
      },
    ]);
    expect(entries[0]?.itemId).toContain('sensitive-pack-review');
    expect(entries[0]?.itemId).toContain('sensitive-review-id');
    expect(entries.every((entry) => entry.after.detail === undefined)).toBe(true);
  });

  it('uses single-call MCP approve/cancel APIs and never shares approval across calls', async () => {
    const approve = vi.fn(async () => ({ result: { ok: true } }));
    const cancel = vi.fn(async () => {});
    const runtimeApi = api({ runtimeApproveMcpCall: approve, runtimeCancelMcpCall: cancel });
    const runtime: RuntimeSnapshot = {
      ...snapshot([]),
      pendingMcpCalls: [
        { id: 'mcp-approve', connectionId: 'c1', tool: 'write', args: {}, expiresAt: 999 },
        { id: 'mcp-reject', connectionId: 'c1', tool: 'delete', args: {}, expiresAt: 999 },
      ],
    };
    const items = aggregateReviewItems({ runtime });
    const approved = await executeReviewAction(items.find((item) => item.id === 'mcp:mcp-approve')!, 'approve', '核对参数后批准', { api: runtimeApi, now: () => 110 });
    const rejected = await executeReviewAction(items.find((item) => item.id === 'mcp:mcp-reject')!, 'reject', '拒绝删除', { api: runtimeApi, now: () => 111 });
    expect(approve).toHaveBeenCalledExactlyOnceWith('mcp-approve');
    expect(cancel).toHaveBeenCalledExactlyOnceWith('mcp-reject');
    expect(approved.after.status).toBe('approved');
    expect(rejected.after.status).toBe('rejected');
  });

  it('persists redline decisions through setDecision without rewriting the document', async () => {
    const setDecision = vi.fn();
    const [item] = aggregateReviewItems({ redlineReports: [{ report: redline(), matterId: 'm1' }] });
    const result = await executeReviewAction(item!, 'accept', '人工比较新旧条款', { redlineSetDecision: setDecision, now: () => 120 });
    expect(setDecision).toHaveBeenCalledExactlyOnceWith('report-action', 'change-action', 'accepted', '人工比较新旧条款', 120);
    expect(result.after).toMatchObject({ status: 'accepted', detail: expect.stringContaining('原文档未修改') });
  });

  it('persists evidence human review independently and never mutates or resolves the evidence', async () => {
    const bundle = evidence();
    const original = JSON.stringify(bundle);
    const [item] = aggregateReviewItems({ evidenceBundles: [bundle] });
    const result = await executeReviewAction(item!, 'mark-reviewed', '已人工核对，引用仍需修复', { now: () => 130 });
    expect(result.after).toMatchObject({ status: 'reviewed', sourceDecision: 'reviewed' });
    expect(JSON.stringify(bundle)).toBe(original);
    expect(useReviewCenterStore.getState().evidenceDecisions[item!.id]).toMatchObject({
      status: 'reviewed', actor: 'local-user', reason: '已人工核对，引用仍需修复', reviewedAt: 130,
    });
    const [regenerated] = aggregateReviewItems({
      evidenceBundles: [bundle],
      evidenceDecisions: useReviewCenterStore.getState().evidenceDecisions,
    });
    expect(regenerated).toMatchObject({ status: 'reviewed', sourceDecision: 'reviewed' });
    expect(regenerated?.actions.some((action) => action.id === 'mark-reviewed')).toBe(false);

    await flushZustandFilePersist();
    expect(window.electron.persistGetSync(REVIEW_CENTER_STORAGE_KEY)).toContain(item!.id);
    expect(window.electron.persistGetSync(REVIEW_AUDIT_STORAGE_KEY)).toContain('local-user');
    await useReviewCenterStore.persist.rehydrate();
    expect(useReviewCenterStore.getState().evidenceDecisions[item!.id]?.reason).toBe('已人工核对，引用仍需修复');
  });

  it('persists legal reviewed/rejected decisions one item at a time through legalIntakeReview with audit', async () => {
    const legalReview = vi.fn(async () => ({ ok: true }));
    const retry = vi.fn();
    const runtimeApi = api({ legalIntakeReview: legalReview, runtimeRetryTask: retry });
    const items = legalItems();
    const reviewedItem = items.find((item) => item.source.id === 'legal-reviewed')!;
    const rejectedItem = items.find((item) => item.source.id === 'legal-rejected')!;

    const reviewed = await executeReviewAction(reviewedItem, 'mark-reviewed', '已对照合同核对主体', { api: runtimeApi, now: () => 125 });
    const rejected = await executeReviewAction(rejectedItem, 'reject', '该来源问题不适用于本案', { api: runtimeApi, now: () => 126 });
    expect(legalReview.mock.calls).toEqual([
      [{ taskId: 'legal-action-task', itemIds: ['legal-reviewed'], decision: 'reviewed', reason: '已对照合同核对主体' }],
      [{ taskId: 'legal-action-task', itemIds: ['legal-rejected'], decision: 'rejected', reason: '该来源问题不适用于本案' }],
    ]);
    expect(reviewed.after).toMatchObject({ status: 'reviewed', sourceDecision: 'reviewed' });
    expect(rejected.after).toMatchObject({ status: 'rejected', sourceDecision: 'rejected' });
    expect(retry).not.toHaveBeenCalled();
    expect(useReviewAuditStore.getState().entries).toHaveLength(2);
    expect(useReviewAuditStore.getState().entries.every((entry) => entry.outcome === 'success' && entry.actor === 'local-user')).toBe(true);

    await markReviewItemsRead(items, '只批量记录法律项已阅读', { api: runtimeApi, now: () => 127 });
    expect(legalReview).toHaveBeenCalledTimes(2);
    expect(useReviewCenterStore.getState().readReceipts[reviewedItem.id]).toMatchObject({ readAt: 127 });
    expect(useReviewCenterStore.getState().readReceipts[rejectedItem.id]).toMatchObject({ readAt: 127 });
  });

  it('requires a legal decision reason and audits a rejected IPC response without changing source status', async () => {
    const legalReview = vi.fn(async () => ({ ok: false, error: '法律任务版本已变化' }));
    const runtimeApi = api({ legalIntakeReview: legalReview });
    const [item] = legalItems();
    await expect(executeReviewAction(item!, 'mark-reviewed', '   ', { api: runtimeApi })).rejects.toThrow('请填写操作理由');
    expect(legalReview).not.toHaveBeenCalled();
    await expect(executeReviewAction(item!, 'reject', '尝试驳回但版本冲突', { api: runtimeApi, now: () => 128 })).rejects.toThrow('法律任务版本已变化');
    const [entry] = useReviewAuditStore.getState().entries;
    expect(entry).toMatchObject({ outcome: 'failure', error: '法律任务版本已变化', reason: '尝试驳回但版本冲突' });
    expect(entry.after.status).toBe(entry.before.status);
  });

  it('allows batch read receipts only and emits one audit record per item', async () => {
    const retry = vi.fn();
    const approve = vi.fn();
    const runtimeApi = api({ runtimeRetryTask: retry, runtimeApproveMcpCall: approve });
    const runtime: RuntimeSnapshot = {
      ...snapshot([task('read-1', 'failed'), task('read-2', 'interrupted')]),
      pendingMcpCalls: [{ id: 'read-mcp', connectionId: 'c1', tool: 'write', args: {}, expiresAt: 999 }],
    };
    const items = aggregateReviewItems({ runtime });
    const results = await markReviewItemsRead(items, '批量阅读，暂不处理', { api: runtimeApi, now: () => 140 });
    expect(results).toHaveLength(3);
    expect(retry).not.toHaveBeenCalled();
    expect(approve).not.toHaveBeenCalled();
    expect(Object.keys(useReviewCenterStore.getState().readReceipts)).toHaveLength(3);
    const entries = useReviewAuditStore.getState().entries;
    expect(entries).toHaveLength(3);
    expect(entries.every((entry) => entry.action === 'mark-read' && entry.before.status === entry.after.status && !entry.before.read && entry.after.read)).toBe(true);
  });

  it('audits failed actions with unchanged source state and a visible error', async () => {
    const sourceTask = task('failure-task', 'failed');
    const runtimeApi = api({ runtimeRetryTask: vi.fn(async () => { throw new Error('Runtime 不可用'); }) });
    const [item] = aggregateReviewItems({ runtime: snapshot([sourceTask]) });
    await expect(executeReviewAction(item!, 'retry', '尝试恢复失败任务', { api: runtimeApi, now: () => 150 })).rejects.toThrow('Runtime 不可用');
    const [entry] = useReviewAuditStore.getState().entries;
    expect(entry).toMatchObject({ outcome: 'failure', error: 'Runtime 不可用', actor: 'local-user', reason: '尝试恢复失败任务' });
    expect(entry?.after.status).toBe(entry?.before.status);
  });
});

describe('append-only review audit', () => {
  it('freezes the append-only chain, detects edits, blocks silent append and exports complete Markdown', async () => {
    const sourceTask = task('audit-task', 'interrupted');
    const [item] = aggregateReviewItems({ runtime: snapshot([sourceTask]) });
    await executeReviewAction(item!, 'mark-read', '审计导出测试', { now: () => 160 });
    const entries = useReviewAuditStore.getState().entries;
    expect(Object.isFrozen(entries)).toBe(true);
    expect(Object.isFrozen(entries[0])).toBe(true);
    expect(useReviewAuditStore.getState()).not.toHaveProperty('clearAudit');
    expect(useReviewAuditStore.getState()).not.toHaveProperty('updateAudit');
    expect(verifyReviewAuditLog(entries)).toEqual({ ok: true });

    const markdown = reviewAuditToMarkdown(entries);
    expect(markdown).toContain('# 统一复核与审批中心审计日志');
    expect(markdown).toContain('local-user');
    expect(markdown).toContain('审计导出测试');
    expect(markdown).toContain('前状态');
    expect(markdown).toContain('后状态');
    expect(markdown).toContain('"read":false');

    const tampered = { ...entries[0]!, reason: '被静默改写' };
    useReviewAuditStore.setState({ entries: [tampered] });
    expect(verifyReviewAuditLog([tampered])).toMatchObject({ ok: false, index: 0 });
    expect(() => useReviewAuditStore.getState().appendAudit(auditInput(entries[0]!), 161)).toThrow('已停止追加');
    expect(reviewAuditToMarkdown([tampered])).toContain('完整性校验：失败');
  });
});
