import { describe, expect, it } from 'vitest';
import type { EvidenceBundle } from '../evidenceGraph/types';
import type { LegalIntakeResult, LegalSourceDocument } from '../legalIntake/types';
import type { Matter } from '../matters/types';
import { VISUAL_REDLINE_DISCLAIMER } from '../redline/types';
import type { RedlineChange, RedlineReport } from '../redline/types';
import type { RuntimeSnapshot, RuntimeTask } from '../runtime/api';
import { aggregateReviewItems, filterReviewItems } from './aggregate';
import type { AggregateReviewItemsInput } from './types';

function task(id: string, status: RuntimeTask['status'], matterId: string, createdAt: number, kind: RuntimeTask['kind'] = 'agent'): RuntimeTask {
  return {
    id,
    title: `任务 ${id}`,
    kind,
    status,
    workspaceId: matterId,
    steps: [],
    createdAt,
    updatedAt: createdAt,
    ...(status === 'failed' ? { error: '真实失败原因' } : {}),
  };
}

function legalDocument(id: string, name: string): LegalSourceDocument {
  return {
    id,
    name,
    kind: 'other-document',
    path: `/tmp/${name}`,
    mime: 'application/pdf',
    size: 100,
    sha256: `sha-${id}`,
    text: `${name} 的合同金额与签署日期原摘录`,
    extractionKind: 'pdf-pages',
    truncated: false,
    warnings: [],
  };
}

function legalResult(): LegalIntakeResult {
  const original = legalDocument('doc-original', '合同原件.pdf');
  const scanned = {
    ...legalDocument('doc-scan', '扫描证据.pdf'),
    ocrPages: [
      { page: 1, method: 'ocr' as const, confidence: 96 },
      { page: 2, method: 'ocr' as const, confidence: 42, warning: '识别置信度较低' },
      { page: 3, method: 'failed' as const, error: '无法识别该页' },
    ],
  };
  const duplicate = { ...legalDocument('doc-duplicate', '合同复印件.pdf'), sha256: original.sha256, duplicateOf: original.id };
  const sourceRef = { documentId: original.id, path: original.path, locator: '第 1 页第 3 段', excerpt: '合同金额为 5000 元' };
  return {
    matter: {
      id: 'legal-matter-result',
      title: '材料整理结果',
      causeOfAction: 'sale-contract',
      sources: [original, scanned, duplicate],
      parties: [],
      facts: [],
      amounts: [],
      contradictions: [{ id: 'contradiction-1', kind: 'amount', severity: 'error', message: '合同与票据金额不一致', sourceRefs: [sourceRef] }],
      missingItems: ['实际付款凭证待补充'],
      warnings: [],
      issues: [],
      evidence: [],
      authorities: [],
      invoices: [],
      web: [],
    },
    pleading: {
      templateId: 'sale', templateName: '买卖合同', templateKind: 'official', causeOfAction: 'sale-contract', templateVersion: '1',
      fields: [{ id: 'claimant-name', label: '原告名称', value: '【待补充】', status: 'missing', sourceRefs: [sourceRef], required: true, section: 'parties' }],
      issues: [{ code: 'missing-required', message: '原告名称尚未填写', severity: 'error', fieldId: 'claimant-name' }],
    },
    rejectedSources: [{ id: 'rejected-1', name: '损坏材料.pdf', path: '/tmp/损坏材料.pdf', error: '文件已损坏', rejectedAt: 12 }],
    artifacts: [],
    summary: '测试法律受理结果',
  };
}

function completedLegalTask(id: string, matterId: string, result: LegalIntakeResult, kind: RuntimeTask['kind'] = 'legal-intake'): RuntimeTask {
  return { ...task(id, 'completed', matterId, 100, kind), result };
}

function change(id: string, label: string): RedlineChange {
  return {
    id,
    sourceChangeId: `source-${id}`,
    comparisonId: 'comparison-1',
    fromVersionIndex: 0,
    toVersionIndex: 1,
    kind: 'clause',
    key: id,
    label,
    changeType: 'modified',
    reverted: false,
    left: { value: '旧值', anchor: { path: '/tmp/v1.md', line: 1, side: 'left' } },
    right: { value: '新值', anchor: { path: '/tmp/v2.md', line: 1, side: 'right' } },
  };
}

function report(): RedlineReport {
  return {
    id: 'report-1',
    versions: [],
    comparisons: [],
    timeline: [],
    changes: [change('change-pending', '待审红线'), change('change-accepted', '已接受红线')],
    clauseSummaries: [],
    reversions: [],
    revertedChangeIds: [],
    summary: {
      totalChanges: 2,
      added: 0,
      deleted: 0,
      modified: 2,
      revertedChanges: 0,
      clauseChanges: 2,
      semanticChanges: 0,
      tableCellChanges: 0,
      fileChanges: 0,
      incompleteComparisons: 0,
    },
    visualOnly: true,
    disclaimer: VISUAL_REDLINE_DISCLAIMER,
  };
}

function evidence(): EvidenceBundle {
  return {
    id: 'bundle-1',
    kind: 'investigation',
    matterId: 'm1',
    title: '证据报告',
    createdAt: 50,
    sources: [],
    claims: [],
    edges: [],
    coverage: [{ id: 'gap-1', bundleId: 'bundle-1', matterId: 'm1', status: 'missing', subject: '缺少财务覆盖', reason: '未检查账目', claimIds: [] }],
    conflicts: [{ id: 'conflict-1', bundleId: 'bundle-1', matterId: 'm1', kind: 'contradiction', description: '两份材料矛盾', claimIds: [], sourceIds: [] }],
    invalidCitations: [{ id: 'bad-1', bundleId: 'bundle-1', matterId: 'm1', claimText: '无来源声明', reference: 'S99', reason: 'unknown-ref', detail: '来源不存在' }],
    warnings: [],
  };
}

const matters: Matter[] = [
  { id: 'm1', title: '事项一', kind: 'case', description: '', status: 'active', createdAt: 1, updatedAt: 1 },
  { id: 'm2', title: '事项二', kind: 'project', description: '', status: 'active', createdAt: 1, updatedAt: 1 },
];

function input(): AggregateReviewItemsInput {
  const runtime: RuntimeSnapshot = {
    tasks: [
      task('task-awaiting', 'awaiting_action', 'm1', 10),
      task('task-failed', 'failed', 'm2', 20),
      task('task-interrupted', 'interrupted', 'm1', 30),
      task('task-completed', 'completed', 'm1', 35),
      task('event-1', 'awaiting_action', 'm1', 40, 'event-action'),
    ],
    schedules: [],
    connections: [{ id: 'connection-1', name: '外部服务', transport: 'http', enabled: true }],
    pendingMcpCalls: [{ id: 'call-1', connectionId: 'connection-1', tool: 'write_file', args: { workspaceId: 'm1', path: '/tmp/result.txt' }, expiresAt: 9999 }],
  };
  return {
    runtime,
    redlineReports: [{ report: report(), matterId: 'm1' }],
    redlineDecisions: {
      'report-1': {
        'change-accepted': { status: 'accepted', note: '已人工接受', updatedAt: 60 },
      },
    },
    evidenceBundles: [evidence()],
    evidenceDecisions: {
      'citation:bundle-1:bad-1': { status: 'reviewed', actor: 'local-user', reason: '人工看过，仍需修复', reviewedAt: 70 },
    },
    readReceipts: {
      'runtime:task-awaiting': { actor: 'local-user', reason: '已经阅读', readAt: 80 },
    },
    matters,
  };
}

describe('review center aggregation', () => {
  it('aggregates every real source, excludes non-reviewable sources and preserves explicit consequences', () => {
    const items = aggregateReviewItems(input());
    expect(items).toHaveLength(9);
    expect(items.map((item) => item.id)).not.toContain('runtime:task-completed');
    expect(items.map((item) => item.id)).not.toContain('redline:report-1:change-accepted');
    expect(items.map((item) => item.type).sort()).toEqual([
      'evidence-citation',
      'evidence-conflict',
      'evidence-coverage',
      'event-action',
      'mcp',
      'redline',
      'runtime',
      'runtime',
      'runtime',
    ].sort());

    const runtime = items.find((item) => item.id === 'runtime:task-failed');
    expect(runtime).toMatchObject({ severity: 'high', status: 'failed', sourceDecision: 'failed' });
    expect(runtime?.actions.map((action) => action.id)).toEqual(['retry', 'cancel', 'mark-read']);
    expect(runtime?.detail).toContain('真实失败原因');
    expect(runtime?.consequence).toContain('重试');

    const event = items.find((item) => item.id === 'event-action:event-1');
    expect(event?.actions.map((action) => action.id)).toEqual(['approve', 'reject', 'mark-read']);
    expect(event?.source.label).toContain('事件动作');

    const mcp = items.find((item) => item.id === 'mcp:call-1');
    expect(mcp).toMatchObject({ severity: 'critical', createdAt: 0, matter: { id: 'm1', title: '事项一' } });
    expect(mcp?.consequence).toContain('真实执行');
    expect(mcp?.source.label).toContain('外部服务');

    const citation = items.find((item) => item.id === 'citation:bundle-1:bad-1');
    expect(citation).toMatchObject({ status: 'reviewed', sourceDecision: 'reviewed' });
    expect(citation?.actions.map((action) => action.id)).toEqual(['mark-read']);
    expect(citation?.consequence).toContain('不会修复引用');
  });

  it('derives stable legal-intake and revision items across matters with PDF OCR, duplicates and revise sources', () => {
    const firstResult = legalResult();
    const revisionResult = legalResult();
    const runtime: RuntimeSnapshot = {
      tasks: [
        completedLegalTask('legal-a', 'm1', firstResult),
        completedLegalTask('legal-b-revision', 'm2', revisionResult, 'legal-intake-revision'),
        { ...completedLegalTask('legal-running', 'm1', legalResult()), status: 'running' },
        completedLegalTask('ordinary-agent', 'm1', legalResult(), 'agent'),
      ],
      schedules: [],
      connections: [],
    };
    const aggregate = () => aggregateReviewItems({ runtime, matters });
    const items = aggregate();
    expect(items).toHaveLength(14);
    expect(aggregate().map((item) => item.id)).toEqual(items.map((item) => item.id));

    const current = filterReviewItems(items, { matterId: 'm1', pendingOnly: false });
    expect(current.map((item) => item.type).sort()).toEqual([
      'legal-contradiction', 'legal-duplicate', 'legal-missing-item', 'legal-ocr', 'legal-ocr', 'legal-pleading-issue', 'legal-rejected-source',
    ].sort());
    expect(current.every((item) => item.matter.id === 'm1' && item.matter.title === '事项一')).toBe(true);
    expect(filterReviewItems(items, { matterId: 'm2', pendingOnly: false }).every((item) => item.matter.title === '事项二')).toBe(true);

    const contradiction = current.find((item) => item.type === 'legal-contradiction');
    const otherContradiction = items.find((item) => item.type === 'legal-contradiction' && item.matter.id === 'm2');
    expect(contradiction?.id).toBe('legal-intake:legal-a:contradiction:contradiction-1');
    expect(otherContradiction?.id).toBe('legal-intake:legal-b-revision:contradiction:contradiction-1');
    expect(contradiction?.source).toMatchObject({ kind: 'legal-intake', taskId: 'legal-a', itemId: 'contradiction-1' });
    expect(contradiction?.source.kind === 'legal-intake' && contradiction.source.sourceRefs?.[0].excerpt).toBe('合同金额为 5000 元');
    expect(contradiction?.source.kind === 'legal-intake' && contradiction.source.document?.id).toBe('doc-original');

    const ocr = current.filter((item) => item.type === 'legal-ocr');
    expect(ocr.map((item) => item.source.id).sort()).toEqual(['doc-scan:page:2', 'doc-scan:page:3']);
    expect(ocr.every((item) => item.source.kind === 'legal-intake' && item.source.document?.mime === 'application/pdf')).toBe(true);
    expect(ocr.find((item) => item.source.id.endsWith(':3'))).toMatchObject({ severity: 'high', detail: expect.stringContaining('无法识别该页') });

    const duplicate = current.find((item) => item.type === 'legal-duplicate');
    expect(duplicate?.source.kind === 'legal-intake' && duplicate.source.sourceRefs?.map((ref) => ref.documentId)).toEqual(['doc-duplicate', 'doc-original']);
    const pleading = current.find((item) => item.type === 'legal-pleading-issue');
    expect(pleading?.source.kind === 'legal-intake' && pleading.source.field?.id).toBe('claimant-name');
    expect(current.find((item) => item.type === 'legal-rejected-source')).toMatchObject({ status: 'pending', detail: expect.stringContaining('文件已损坏') });
  });

  it('applies legal review decisions without conflating read receipts and supports legacy results', () => {
    const result = legalResult();
    const task = completedLegalTask('legal-decisions', 'm1', result);
    const initial = aggregateReviewItems({ runtime: { tasks: [task], schedules: [], connections: [] } });
    const contradiction = initial.find((item) => item.type === 'legal-contradiction')!;
    const failedOcr = initial.find((item) => item.source.id === 'doc-scan:page:3')!;
    const missing = initial.find((item) => item.type === 'legal-missing-item')!;
    result.reviewDecisions = [
      { itemId: contradiction.source.id, decision: 'reviewed', reason: '已核对金额', decidedAt: 200 },
      { itemId: failedOcr.id, decision: 'rejected', reason: '误报，已核对原页', decidedAt: 201 },
    ];
    const reviewed = aggregateReviewItems({
      runtime: { tasks: [task], schedules: [], connections: [] },
      readReceipts: { [missing.id]: { actor: 'local-user', reason: '仅阅读', readAt: 202 } },
    });
    expect(reviewed.find((item) => item.id === contradiction.id)).toMatchObject({ status: 'reviewed', sourceDecision: 'reviewed' });
    expect(reviewed.find((item) => item.id === failedOcr.id)).toMatchObject({ status: 'rejected', sourceDecision: 'rejected' });
    expect(reviewed.find((item) => item.id === contradiction.id)?.actions.map((action) => action.id)).toEqual(['mark-read']);
    const pending = filterReviewItems(reviewed, { pendingOnly: true });
    expect(pending.map((item) => item.id)).not.toContain(contradiction.id);
    expect(pending.map((item) => item.id)).not.toContain(failedOcr.id);
    expect(pending.find((item) => item.id === missing.id)).toMatchObject({ status: 'pending', readAt: 202 });

    const legacy = legalResult();
    delete legacy.rejectedSources;
    delete legacy.reviewDecisions;
    legacy.matter.sources = [legacy.matter.sources[0]!];
    const legacyItems = aggregateReviewItems({ runtime: { tasks: [completedLegalTask('legacy-legal', 'm1', legacy)], schedules: [], connections: [] } });
    expect(legacyItems.map((item) => item.type).sort()).toEqual(['legal-contradiction', 'legal-missing-item', 'legal-pleading-issue'].sort());
    expect(legacyItems.every((item) => item.status === 'pending' && item.actions.some((action) => action.id === 'mark-reviewed'))).toBe(true);
  });
  it('does not expose runtime retry or cancel for a terminal professional delivery rejection', () => {
    const rejected: RuntimeTask = {
      id: 'delivery-rejected', title: '税务交付', kind: 'professional-pack', status: 'failed',
      origin: { packId: 'tax-cn', version: '1.2.0', releaseDigest: 'a'.repeat(64), checkpointVersion: 1 },
      error: '人工驳回交付，未生成或发布本次交付成果',
      checkpoint: { terminalDeliveryRejection: { reviewId: 'review-1', stepId: 'confirm-delivery' } },
      steps: [], createdAt: 1, updatedAt: 2,
    };
    const items = aggregateReviewItems({ runtime: { tasks: [rejected], schedules: [], connections: [] } });
    expect(items).toHaveLength(1);
    expect(items[0].actions.map((action) => action.id)).toEqual(['mark-read']);
    expect(items[0].consequence).toContain('不能普通重试');
  });
});
