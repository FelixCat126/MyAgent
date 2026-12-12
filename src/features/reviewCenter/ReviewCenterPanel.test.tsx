import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useEvidenceStore } from '../evidenceGraph/store';
import type { EvidenceBundle } from '../evidenceGraph/types';
import type { LegalIntakeResult } from '../legalIntake/types';
import { useMatterStore } from '../matters/store';
import type { Matter } from '../matters/types';
import { useRedlineReviewStore } from '../redline/reviewStore';
import { VISUAL_REDLINE_DISCLAIMER } from '../redline/types';
import type { RedlineReport } from '../redline/types';
import type { RuntimeSnapshot, RuntimeTask } from '../runtime/api';
import { ReviewCenterPanel } from './ReviewCenterPanel';
import { useReviewAuditStore } from './auditStore';
import { useReviewCenterStore } from './reviewStore';
import type { ReviewCenterAPI } from './types';

const matters: Matter[] = [
  { id: 'm1', title: '当前案件', kind: 'case', description: '', status: 'active', createdAt: 1, updatedAt: 1 },
  { id: 'm2', title: '另一案件', kind: 'case', description: '', status: 'active', createdAt: 1, updatedAt: 1 },
];

function task(id: string, status: RuntimeTask['status'], matterId: string, kind: RuntimeTask['kind'] = 'agent'): RuntimeTask {
  return { id, title: `任务 ${id}`, kind, status, workspaceId: matterId, steps: [], createdAt: 1, updatedAt: 1 };
}

function runtime(): RuntimeSnapshot {
  return {
    tasks: [
      task('task-ui', 'failed', 'm1'),
      task('task-other', 'failed', 'm2'),
      task('event-ui', 'awaiting_action', 'm1', 'event-action'),
    ],
    schedules: [],
    connections: [{ id: 'connection-ui', name: '合同外部服务', transport: 'http', enabled: true }],
    pendingMcpCalls: [{ id: 'call-ui', connectionId: 'connection-ui', tool: 'write_contract', args: { workspaceId: 'm1', path: '/tmp/contract.docx' }, expiresAt: 9999 }],
  };
}

function legalResult(): LegalIntakeResult {
  return {
    matter: {
      id: 'legal-ui-result', title: '当前案件材料', causeOfAction: 'sale-contract', sources: [], parties: [], facts: [], amounts: [],
      contradictions: [{ id: 'contradiction-ui', kind: 'amount', severity: 'error', message: '合同与票据金额需人工核对', sourceRefs: [] }],
      missingItems: [], warnings: [], issues: [], evidence: [], authorities: [], invoices: [], web: [],
    },
    pleading: { templateId: 'sale', templateName: '买卖合同', templateKind: 'official', causeOfAction: 'sale-contract', templateVersion: '1', fields: [], issues: [] },
    artifacts: [], summary: '面板法律复核测试',
  };
}

function redline(): RedlineReport {
  return {
    id: 'report-ui', versions: [], comparisons: [], timeline: [],
    changes: [{ id: 'change-ui', sourceChangeId: 'source-ui', comparisonId: 'comparison-ui', fromVersionIndex: 0, toVersionIndex: 1, kind: 'clause', key: 'price', label: '合同价款变化', changeType: 'modified', reverted: false }],
    clauseSummaries: [], reversions: [], revertedChangeIds: [],
    summary: { totalChanges: 1, added: 0, deleted: 0, modified: 1, revertedChanges: 0, clauseChanges: 1, semanticChanges: 0, tableCellChanges: 0, fileChanges: 0, incompleteComparisons: 0 },
    visualOnly: true, disclaimer: VISUAL_REDLINE_DISCLAIMER,
  };
}

function evidence(): EvidenceBundle {
  return {
    id: 'bundle-ui', kind: 'investigation', matterId: 'm1', title: '证据报告', createdAt: 10,
    sources: [], claims: [], edges: [], coverage: [], conflicts: [],
    invalidCitations: [{ id: 'bad-ui', bundleId: 'bundle-ui', matterId: 'm1', claimText: '待人工核对声明', reference: 'S404', reason: 'unknown-ref', detail: '引用来源不存在' }],
    warnings: [],
  };
}

function api(overrides: Partial<ReviewCenterAPI>): ReviewCenterAPI {
  return { ...window.electron, ...overrides } as unknown as ReviewCenterAPI;
}

beforeEach(() => {
  vi.restoreAllMocks();
  useMatterStore.setState({ matters, activeMatterId: 'm1' });
  useEvidenceStore.setState({ bundles: [], activeMatterId: undefined });
  useRedlineReviewStore.setState({ decisions: {} });
  useReviewCenterStore.setState({ evidenceDecisions: {}, readReceipts: {} });
  useReviewAuditStore.setState({ entries: Object.freeze([]) });
});

describe('ReviewCenterPanel', () => {
  it('filters real items, performs one MCP approval, restricts batch to read and exports audit Markdown', async () => {
    const approve = vi.fn(async () => ({ result: { ok: true } }));
    const retry = vi.fn();
    const runtimeApi = api({ runtimeApproveMcpCall: approve, runtimeRetryTask: retry });
    const save = vi.spyOn(window.electron, 'saveTextFile').mockResolvedValue({ ok: true, path: '/tmp/review-audit.md' });
    const bundle = evidence();
    const reports = [{ report: redline(), matterId: 'm1' }];
    render(<ReviewCenterPanel api={runtimeApi} runtimeSnapshot={runtime()} redlineReports={reports} evidenceBundles={[bundle]} />);

    expect(screen.getByText('任务 task-ui')).toBeInTheDocument();
    expect(screen.queryByText('任务 task-other')).not.toBeInTheDocument();
    expect(screen.getByText('合同价款变化')).toBeInTheDocument();
    expect(screen.getByText('待人工核对声明', { exact: false })).toBeInTheDocument();
    expect(screen.getAllByText(/明确后果：/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/来源：/).length).toBeGreaterThan(0);

    fireEvent.change(screen.getByLabelText('事项范围'), { target: { value: 'all' } });
    expect(screen.getByText('任务 task-other')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('事项范围'), { target: { value: 'current' } });
    fireEvent.change(screen.getByLabelText('类型筛选'), { target: { value: 'mcp' } });
    expect(screen.getByText('外部工具调用：write_contract')).toBeInTheDocument();
    expect(screen.queryByText('任务 task-ui')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('类型筛选'), { target: { value: 'all' } });
    fireEvent.change(screen.getByLabelText('严重度筛选'), { target: { value: 'critical' } });
    expect(screen.getByText('外部工具调用：write_contract')).toBeInTheDocument();
    expect(screen.queryByText('合同价款变化')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('严重度筛选'), { target: { value: 'all' } });

    fireEvent.change(screen.getByLabelText('操作理由 mcp:call-ui'), { target: { value: '已逐项核对路径和参数' } });
    fireEvent.click(screen.getByRole('button', { name: '批准并执行本次 MCP 调用 mcp:call-ui' }));
    await waitFor(() => expect(approve).toHaveBeenCalledExactlyOnceWith('call-ui'));
    expect(retry).not.toHaveBeenCalled();
    expect(useReviewAuditStore.getState().entries[0]).toMatchObject({ action: 'approve', actor: 'local-user', reason: '已逐项核对路径和参数' });

    fireEvent.click(screen.getByRole('button', { name: '选择当前未读' }));
    fireEvent.change(screen.getByLabelText('批量已阅读理由'), { target: { value: '仅确认已阅读，尚未处理' } });
    fireEvent.click(screen.getByRole('button', { name: /批量标记为已阅读 \(5\)/ }));
    await waitFor(() => expect(Object.keys(useReviewCenterStore.getState().readReceipts)).toHaveLength(5));
    expect(approve).toHaveBeenCalledTimes(1);
    expect(retry).not.toHaveBeenCalled();
    expect(useReviewAuditStore.getState().entries).toHaveLength(6);

    fireEvent.click(screen.getByRole('button', { name: '导出审计 Markdown' }));
    await waitFor(() => expect(save).toHaveBeenCalledOnce());
    expect(save.mock.calls[0][0]).toMatchObject({ defaultName: 'review-center-audit.md' });
    expect(save.mock.calls[0][0].content).toContain('已逐项核对路径和参数');
    expect(save.mock.calls[0][0].content).toContain('仅确认已阅读，尚未处理');
    expect(save.mock.calls[0][0].content).toContain('local-user');

    fireEvent.click(screen.getByRole('button', { name: /审计日志 \(6\)/ }));
    expect(screen.getByText(/仅追加存储/)).toBeInTheDocument();
    expect(screen.getAllByText(/前状态：/).length).toBeGreaterThan(0);
  });

  it('performs redline and evidence decisions item by item while preserving the source evidence', async () => {
    const bundle = evidence();
    const original = JSON.stringify(bundle);
    const reports = [{ report: redline(), matterId: 'm1' }];
    render(<ReviewCenterPanel runtimeSnapshot={{ tasks: [], schedules: [], connections: [] }} redlineReports={reports} evidenceBundles={[bundle]} />);

    fireEvent.change(screen.getByLabelText('类型筛选'), { target: { value: 'redline' } });
    fireEvent.change(screen.getByLabelText('操作理由 redline:report-ui:change-ui'), { target: { value: '已核对合同上下文' } });
    fireEvent.click(screen.getByRole('button', { name: '人工接受此变化 redline:report-ui:change-ui' }));
    await waitFor(() => expect(useRedlineReviewStore.getState().decisions['report-ui']?.['change-ui']).toMatchObject({ status: 'accepted', note: '已核对合同上下文' }));
    expect(screen.queryByText('合同价款变化')).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('类型筛选'), { target: { value: 'evidence-citation' } });
    fireEvent.change(screen.getByLabelText('操作理由 citation:bundle-ui:bad-ui'), { target: { value: '人工看过，仍需重新引用' } });
    fireEvent.click(screen.getByRole('button', { name: '标记人工已复核 citation:bundle-ui:bad-ui' }));
    await waitFor(() => expect(useReviewCenterStore.getState().evidenceDecisions['citation:bundle-ui:bad-ui']).toMatchObject({ status: 'reviewed', reason: '人工看过，仍需重新引用' }));
    expect(JSON.stringify(bundle)).toBe(original);
    expect(screen.queryByLabelText('操作理由 citation:bundle-ui:bad-ui')).not.toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('只看待办'));
    expect(screen.getByRole('heading', { name: '无效引用：S404', exact: true })).toBeInTheDocument();
    expect(screen.getByText('人工已复核')).toBeInTheDocument();
    expect(screen.getByText(/人工复核不会修复引用/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '标记人工已复核 citation:bundle-ui:bad-ui' })).not.toBeInTheDocument();
  });

  it('refreshes legal intake decisions after a single reviewed action and keeps them visible outside todo', async () => {
    const legalTask: RuntimeTask = { ...task('legal-ui', 'completed', 'm1', 'legal-intake'), result: legalResult() };
    let currentRuntime: RuntimeSnapshot = { tasks: [legalTask], schedules: [], connections: [] };
    const legalReview = vi.fn(async (request: { taskId: string; itemIds: string[]; decision: 'reviewed' | 'rejected'; reason: string }) => {
      const result = legalTask.result as LegalIntakeResult;
      const reviewedResult: LegalIntakeResult = {
        ...result,
        reviewDecisions: [{ itemId: request.itemIds[0]!, decision: request.decision, reason: request.reason, decidedAt: 300 }],
      };
      currentRuntime = { ...currentRuntime, tasks: [{ ...legalTask, result: reviewedResult }] };
      return { ok: true };
    });
    const getState = vi.fn(async () => currentRuntime);
    const runtimeApi = api({ legalIntakeReview: legalReview, runtimeGetState: getState, onRuntimeChanged: vi.fn(() => () => {}) });
    render(<ReviewCenterPanel api={runtimeApi} />);

    const title = await screen.findByRole('heading', { name: '法律材料矛盾：合同与票据金额需人工核对' });
    expect(title).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('操作理由 legal-intake:legal-ui:contradiction:contradiction-ui'), { target: { value: '已对照原始合同与票据' } });
    fireEvent.click(screen.getByRole('button', { name: '标记人工已复核 legal-intake:legal-ui:contradiction:contradiction-ui' }));
    await waitFor(() => expect(legalReview).toHaveBeenCalledExactlyOnceWith({
      taskId: 'legal-ui', itemIds: ['contradiction-ui'], decision: 'reviewed', reason: '已对照原始合同与票据',
    }));
    await waitFor(() => expect(screen.queryByRole('heading', { name: '法律材料矛盾：合同与票据金额需人工核对' })).not.toBeInTheDocument());
    expect(getState).toHaveBeenCalledTimes(2);
    expect(useReviewAuditStore.getState().entries[0]).toMatchObject({ action: 'mark-reviewed', outcome: 'success', reason: '已对照原始合同与票据' });

    fireEvent.click(screen.getByLabelText('只看待办'));
    expect(screen.getByRole('heading', { name: '法律材料矛盾：合同与票据金额需人工核对' })).toBeInTheDocument();
    expect(screen.getByText('人工已复核')).toBeInTheDocument();
    expect(screen.getAllByText('法律材料矛盾')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: /标记人工已复核 legal-intake:legal-ui/ })).not.toBeInTheDocument();
  });

  it('separates read-only business issues from the focused host review gate', async () => {
    const origin = { packId: 'finance-cn', version: '1.3.0', releaseDigest: 'a'.repeat(64), checkpointVersion: 1 };
    const gateTask: RuntimeTask = {
      ...task('gate-task', 'awaiting_action', 'm1', 'professional-pack'), origin,
      checkpoint: { pendingReview: { reviewId: 'review-gate', stepId: 'confirm', fingerprint: 'b'.repeat(64) } },
    };
    const businessTask: RuntimeTask = {
      ...task('business-task', 'completed', 'm1', 'professional-pack'), origin,
      result: {
        schemaVersion: 1, revision: 2,
        issues: [{ id: 'mapping', fingerprint: 'c'.repeat(64), revision: 2, resolution: 'revise', status: 'pending', severity: 'error', message: '来源映射必须修订', sourceRefs: [{ sourceId: 'invoice-source', path: '/tmp/invoice.xlsx', address: '发票!A2' }] }],
        result: {},
      },
    };
    const openFile = vi.spyOn(window.electron, 'openLocalFile').mockResolvedValue({ ok: true });
    const dispatch = vi.spyOn(window, 'dispatchEvent');
    render(<ReviewCenterPanel runtimeSnapshot={{ tasks: [gateTask, businessTask], schedules: [], connections: [] }} focusReview={{ taskId: 'gate-task', reviewId: 'review-gate' }} />);

    expect(await screen.findByText('来源映射必须修订')).toBeInTheDocument();
    expect(document.getElementById('review-item-professional-pack:gate-task:review-gate')).toHaveAttribute('data-focused', 'true');
    expect(screen.queryByRole('button', { name: /批准当前职业包复核结果 business-task/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'invoice-source' }));
    expect(openFile).toHaveBeenCalledExactlyOnceWith({ path: '/tmp/invoice.xlsx' });
    fireEvent.click(screen.getByRole('button', { name: '打开任务 mapping' }));
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({
      type: 'myagent-open-agent-tab',
      detail: { tab: 'signed-pack', packId: 'finance-cn', taskId: 'business-task' },
    }));
  });
});
