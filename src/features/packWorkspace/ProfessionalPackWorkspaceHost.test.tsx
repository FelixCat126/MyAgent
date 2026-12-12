import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProfessionalPackActiveDetails } from '../packs/api';
import type { ProfessionalPackBundleManifest, ProfessionalPackOrigin } from '../packs/types';
import { TEST_RESEARCHER_ROLE_PACK as RESEARCHER_ROLE_PACK } from '../rolePacks/testFixtures';
import type { RuntimeSnapshot, RuntimeTask } from '../runtime/api';
import { ProfessionalPackWorkspaceHost } from './ProfessionalPackWorkspaceHost';

const METADATA_PREFIX = 'myagent:professional-pack-task:v1:';
const origin: ProfessionalPackOrigin = {
  packId: 'math-pack', version: '1.0.0', releaseDigest: 'a'.repeat(64), checkpointVersion: 1,
};

const workspace: ProfessionalPackBundleManifest['workspace'] = {
  schemaVersion: 1,
  views: [{
    id: 'main', label: '任务',
    controls: [
      { kind: 'text', id: 'title', label: '任务标题', path: 'title' },
      { kind: 'textarea', id: 'review-reason', label: '复核理由', path: 'review.reason' },
      { kind: 'text', id: 'request-id', label: '请求 ID', path: 'requestId', required: true },
      { kind: 'text', id: 'lineage-id', label: 'Lineage ID', path: 'lineageId', required: true },
      { kind: 'number', id: 'schema-version', label: '协议 schemaVersion', path: 'schemaVersion', required: true },
      { kind: 'number', id: 'expected-revision', label: 'expectedRevision', path: 'expectedRevision', required: true },
      { kind: 'number', id: 'changed-at', label: '修订时间戳', path: 'changedAt', required: true },
      { kind: 'number', id: 'decided-at', label: '复核时间戳', path: 'review.decidedAt', required: true },
      { kind: 'text', id: 'generation-id', label: 'generationId', path: 'generationId', required: true },
      { kind: 'array', id: 'sensitive-materials', label: '敏感材料', path: 'sensitiveExport.materialIds', minItems: 0, itemFields: [{ kind: 'text', id: 'sensitive-material-id', label: '材料 ID', path: '$' }] },
      { kind: 'number', id: 'engine-schema', label: '引擎 schemaVersion', path: 'engineRequest.schemaVersion', required: true },
      { kind: 'text', id: 'engine-operation', label: '引擎 operation', path: 'engineRequest.operation', required: true },
      { kind: 'number', id: 'engine-revision', label: '引擎 expectedRevision', path: 'engineRequest.expectedRevision', required: true },
      { kind: 'json', id: 'audit-json', label: '审计 JSON', path: 'audit' },
      { kind: 'source-picker', id: 'source-files', label: '来源文件', path: 'sourceFiles', accept: ['xlsx'], multiple: true },
    ],
  },
  {
    id: 'source-revision-view', label: '来源修订',
    controls: [
      { kind: 'array', id: 'source-revisions', label: '来源修订', path: 'sourceRevisions', minItems: 0, itemFields: [
        { kind: 'select', id: 'source-revision-operation', label: '操作', path: 'operation', options: [{ value: 'add', label: '新增' }, { value: 'replace', label: '替换' }] },
        { kind: 'text', id: 'source-revision-id', label: '来源 ID', path: 'sourceId' },
        { kind: 'text', id: 'source-revision-sha', label: '新 SHA', path: 'newSha256' },
        { kind: 'textarea', id: 'source-revision-reason', label: '理由', path: 'reason' },
        { kind: 'text', id: 'source-revision-reviewer', label: '复核人', path: 'reviewer' },
        { kind: 'text', id: 'source-revision-reviewed-at', label: '时间', path: 'reviewedAt' },
      ] },
    ],
  }],
  actions: [
    { id: 'run-task', label: '运行任务', operation: 'run', viewId: 'main' },
    { id: 'review-task', label: '提交复核', operation: 'review', viewId: 'main' },
    { id: 'revise-task', label: '创建修订', operation: 'revise', viewId: 'main' },
    { id: 'revise-audit', executionId: 'audit-assurance-cn-revise', label: '纯快照修订', operation: 'revise', viewId: 'main' },
    { id: 'revise-audit-sources', executionId: 'audit-assurance-cn-revise-sources', label: '来源修订', operation: 'revise', viewId: 'source-revision-view' },
    { id: 'deliver-task', label: '交付任务', operation: 'deliver', viewId: 'main' },
  ],
};

const manifest: ProfessionalPackBundleManifest = {
  schemaVersion: 1,
  packId: origin.packId,
  version: origin.version,
  releaseId: 'math-pack-1.0.0',
  publisherId: 'myagent-official',
  minHostVersion: '1.0.0',
  hostApiVersion: '1.0.0',
  rolePack: { ...RESEARCHER_ROLE_PACK, id: origin.packId, version: origin.version, name: '数学职业包' },
  runtime: { kind: 'quickjs', apiVersion: '1.0.0', entry: 'runtime/index.js', memoryBytes: 1024, timeoutMs: 100, maxOutputBytes: 1024 },
  workspace,
  executions: [
    { id: 'run-task', operation: 'run', steps: [] },
    { id: 'review-task', operation: 'review', steps: [] },
    { id: 'revise-task', operation: 'revise', steps: [] },
    { id: 'audit-assurance-cn-revise', operation: 'revise', steps: [] },
    { id: 'audit-assurance-cn-revise-sources', operation: 'revise', steps: [] },
    { id: 'deliver-task', operation: 'deliver', steps: [] },
  ],
  capabilities: [],
  files: [],
};
const details: ProfessionalPackActiveDetails = { origin, manifest };

function professionalTask(input: {
  id: string;
  updatedAt: number;
  parentTaskId?: string;
  requestId: string;
  operation: 'run' | 'revise';
  revision: number;
  grantIds: string[];
  input?: Record<string, unknown>;
}): RuntimeTask {
  return {
    id: input.id,
    title: input.id,
    kind: 'professional-pack',
    status: 'completed',
    origin,
    ...(input.parentTaskId ? { parentTaskId: input.parentTaskId } : {}),
    prompt: `${METADATA_PREFIX}${JSON.stringify({
      input: {
        requestId: input.requestId,
        operation: input.operation,
        revision: input.revision,
        ...input.input,
      },
      grantIds: input.grantIds,
    })}`,
    result: { schemaVersion: 1, executionId: 'run-task', origin, outputs: { result: { result: { revision: input.revision } } } },
    steps: [],
    createdAt: input.updatedAt,
    updatedAt: input.updatedAt,
  };
}

const rootTask = professionalTask({
  id: 'root-task', updatedAt: 1, requestId: 'request-root', operation: 'run', revision: 1, grantIds: ['grant-root'],
  input: { title: '继承标题', sources: [{ id: 'source-1', path: '/tmp/source.xlsx' }], audit: { risks: [{ id: 'inherited-full-snapshot' }] } },
});
const childTask = professionalTask({
  id: 'child-task', updatedAt: 2, parentTaskId: rootTask.id, requestId: 'request-revision-2', operation: 'revise', revision: 2, grantIds: ['grant-child'],
  input: { review: { reason: '' }, carryForward: { reviewer: '上一代再确认人员', records: [{ kind: 'completion', id: 'previous-only' }] }, sourceRevisions: [{ operation: 'replace', sourceId: 'source-1', newSha256: 'a'.repeat(64), reason: '已完成的历史来源修订', reviewer: '旧复核人', reviewedAt: '2026-01-01T00:00:00Z' }] },
});
const populatedSnapshot: RuntimeSnapshot = { tasks: [rootTask, childTask], schedules: [], connections: [] };
const emptySnapshot: RuntimeSnapshot = { tasks: [], schedules: [], connections: [] };

describe('ProfessionalPackWorkspaceHost', () => {
  beforeEach(() => {
    vi.spyOn(window.electron, 'professionalPackActive').mockResolvedValue(details);
    vi.spyOn(window.electron, 'professionalPackDetails').mockResolvedValue(details);
    vi.spyOn(window.electron, 'professionalPackRun').mockResolvedValue({ ok: true, taskId: 'new-task' });
    vi.spyOn(window.electron, 'runtimeGetState').mockResolvedValue(populatedSnapshot);
    vi.spyOn(window.electron, 'onRuntimeChanged').mockReturnValue(() => {});
    vi.spyOn(globalThis.crypto, 'randomUUID').mockReturnValue('00000000-0000-4000-8000-000000000001');
  });

  it('sets parentTaskId and inherits lineage grants/input for review, revise and deliver', async () => {
    const run = vi.mocked(window.electron.professionalPackRun);
    render(<ProfessionalPackWorkspaceHost packId={origin.packId} active workspaceId="workspace-1" />);

    expect(await screen.findByDisplayValue('继承标题')).toBeInTheDocument();
    expect(window.electron.professionalPackActive).toHaveBeenCalledTimes(1);
    for (const label of ['请求 ID', 'Lineage ID', '协议 schemaVersion', 'expectedRevision', '修订时间戳', '复核时间戳', 'generationId', '引擎 schemaVersion', '引擎 operation', '引擎 expectedRevision']) {
      expect(screen.queryByLabelText(label)).not.toBeInTheDocument();
    }
    fireEvent.change(screen.getByLabelText('复核理由'), { target: { value: '人工确认当前结果' } });

    fireEvent.click(screen.getByRole('button', { name: '提交复核' }));
    await waitFor(() => expect(run).toHaveBeenCalledTimes(1));
    expect(run.mock.calls[0][0]).toMatchObject({
      packId: origin.packId,
      executionId: 'review-task',
      actionId: 'review-task',
      operation: 'review',
      parentTaskId: childTask.id,
      workspaceId: 'workspace-1',
      grantIds: ['grant-root', 'grant-child'],
      input: {
        requestId: 'request-revision-2', operation: 'review', revision: 2,
        lineageId: rootTask.id, schemaVersion: 1, expectedRevision: 2,
        title: '继承标题', sources: [{ id: 'source-1', path: '/tmp/source.xlsx' }],
        review: { reason: '人工确认当前结果', decidedAt: expect.any(Number) },
      },
    });
    expect(run.mock.calls[0][0].input).not.toHaveProperty('sourceRevisions');

    fireEvent.click(screen.getByRole('button', { name: '创建修订' }));
    await waitFor(() => expect(screen.getByRole('button', { name: '创建修订' })).toBeEnabled());
    await waitFor(() => expect(run).toHaveBeenCalledTimes(2));
    expect(run.mock.calls[1][0]).toMatchObject({
      executionId: 'revise-task', operation: 'revise', parentTaskId: childTask.id,
      grantIds: ['grant-root', 'grant-child'],
      input: {
        requestId: 'req-aaaaaaaa-aaaa-eaaa-iaaa-aaaaaaaaaaab', operation: 'revise', revision: 3,
        lineageId: rootTask.id, schemaVersion: 1, expectedRevision: 2, changedAt: expect.any(Number),
        engineRequest: { schemaVersion: 1, operation: 'revise', expectedRevision: 2 },
        title: '继承标题', sources: [{ id: 'source-1', path: '/tmp/source.xlsx' }],
      },
    });

    fireEvent.click(screen.getByRole('button', { name: '交付任务' }));
    await waitFor(() => expect(screen.getByRole('button', { name: '交付任务' })).toBeEnabled());
    await waitFor(() => expect(run).toHaveBeenCalledTimes(3));
    expect(run.mock.calls[2][0]).toMatchObject({
      executionId: 'deliver-task', operation: 'deliver', parentTaskId: childTask.id,
      grantIds: ['grant-root', 'grant-child'],
      input: {
        requestId: 'request-revision-2', operation: 'deliver', revision: 2,
        lineageId: rootTask.id, schemaVersion: 1, expectedRevision: 2,
        generationId: 'gen-aaaaaaaa-aaaa-eaaa-iaaa-aaaaaaaaaaab',
        delivery: { generationId: 'gen-aaaaaaaa-aaaa-eaaa-iaaa-aaaaaaaaaaab' },
      },
    });
    expect(run.mock.calls[2][0].input.sensitiveExport).toBeUndefined();
  });

  it('drops an inherited full audit snapshot only for the dedicated source-revision action', async () => {
    const run = vi.mocked(window.electron.professionalPackRun);
    render(<ProfessionalPackWorkspaceHost packId={origin.packId} active workspaceId="workspace-1" />);
    fireEvent.click(await screen.findByRole('tab', { name: '来源修订' }));
    fireEvent.click(screen.getByRole('button', { name: '来源修订' }));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    const request = run.mock.calls[0][0];
    expect(request).toMatchObject({ executionId: 'audit-assurance-cn-revise-sources', operation: 'revise', parentTaskId: childTask.id });
    expect(request.input).not.toHaveProperty('audit');
    expect(request.input).toHaveProperty('sourceRevisions');
    expect(request.input).toMatchObject({ title: '继承标题', sources: [{ id: 'source-1', path: '/tmp/source.xlsx' }] });
    expect(request.input.carryForward).toMatchObject({ reviewer: '上一代再确认人员' });
  });

  it('clears revision-scoped carryForward when starting a new lineage', async () => {
    const run = vi.mocked(window.electron.professionalPackRun);
    render(<ProfessionalPackWorkspaceHost packId={origin.packId} active workspaceId="workspace-1" />);
    fireEvent.click(await screen.findByRole('button', { name: '运行任务' }));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    expect(run.mock.calls[0][0].input).not.toHaveProperty('carryForward');
  });

  it('keeps the parent selected until a newly created task enters the runtime snapshot', async () => {
    const newTask = professionalTask({
      id: 'new-task', updatedAt: 3, parentTaskId: childTask.id,
      requestId: 'request-revision-3', operation: 'revise', revision: 3, grantIds: ['grant-new'],
    });
    let publishSnapshot!: (value: RuntimeSnapshot) => void;
    const refreshed = new Promise<RuntimeSnapshot>((resolve) => { publishSnapshot = resolve; });
    vi.mocked(window.electron.runtimeGetState)
      .mockResolvedValueOnce(populatedSnapshot)
      .mockReturnValueOnce(refreshed);
    const run = vi.mocked(window.electron.professionalPackRun);
    render(<ProfessionalPackWorkspaceHost packId={origin.packId} active />);
    const history = await screen.findByLabelText('职业包历史任务');
    await waitFor(() => expect(history).toHaveValue(childTask.id));

    fireEvent.click(screen.getByRole('button', { name: '创建修订' }));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    expect(history).toHaveValue(childTask.id);
    expect(screen.queryByText(/指定任务不存在/)).not.toBeInTheDocument();

    await act(async () => {
      publishSnapshot({ tasks: [newTask, childTask, rootTask], schedules: [], connections: [] });
      await refreshed;
    });
    await waitFor(() => expect(history).toHaveValue(newTask.id));
  });

  it('creates a new run without asking for protocol identifiers', async () => {
    vi.mocked(window.electron.runtimeGetState).mockResolvedValue(emptySnapshot);
    const run = vi.mocked(window.electron.professionalPackRun);
    render(<ProfessionalPackWorkspaceHost packId={origin.packId} active />);

    fireEvent.click(await screen.findByRole('button', { name: '运行任务' }));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    expect(run.mock.calls[0][0].input).toMatchObject({
      requestId: 'req-aaaaaaaa-aaaa-eaaa-iaaa-aaaaaaaaaaab',
      lineageId: 'lineage-req-aaaaaaaa-aaaa-eaaa-iaaa-aaaaaaaaaaab',
      schemaVersion: 1, operation: 'run', revision: 1,
      engineRequest: { schemaVersion: 1, operation: 'run' },
    });
    expect(screen.queryByLabelText('请求 ID')).not.toBeInTheDocument();
    expect(screen.queryByText(/请先完善输入/)).not.toBeInTheDocument();
  });

  it('keeps business drafts but does not carry review or delivery operations into a new run', async () => {
    const reviewedTask = professionalTask({
      id: 'reviewed-task', updatedAt: 9, requestId: 'request-reviewed', operation: 'revise', revision: 4, grantIds: ['grant-reviewed'],
      input: {
        title: '保留业务标题',
        review: { reason: '上一轮复核', filingReview: { decision: 'ready' } },
        decisions: [{ issueId: 'OLD-1' }],
        delivery: { generationId: 'old-generation', mode: 'final' },
        generationId: 'old-generation',
        correction: { reason: '上一轮更正' },
        continuation: { previousFilingFingerprint: 'old-fingerprint' },
        revisionReason: '上一轮修订',
        changedAt: 123,
        finalFreeze: { freezeId: 'old-freeze' },
        submissionReceipts: [{ receiptId: 'old-receipt' }],
        clarifications: [{ questionId: 'old-question' }],
        priceApprovals: [{ currentRevision: 4 }],
        packageReviews: [{ currentRevision: 4 }],
      },
    });
    vi.mocked(window.electron.runtimeGetState).mockResolvedValue({ tasks: [reviewedTask], schedules: [], connections: [] });
    const run = vi.mocked(window.electron.professionalPackRun);
    render(<ProfessionalPackWorkspaceHost packId={origin.packId} active />);

    fireEvent.click(await screen.findByRole('button', { name: '运行任务' }));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    const input = run.mock.calls[0][0].input;
    expect(input).toMatchObject({ title: '保留业务标题', operation: 'run', revision: 1 });
    for (const key of ['review', 'decisions', 'delivery', 'generationId', 'correction', 'continuation', 'revisionReason', 'changedAt', 'finalFreeze', 'submissionReceipts', 'clarifications', 'priceApprovals', 'packageReviews']) {
      expect(input).not.toHaveProperty(key);
    }
  });

  it('keeps the selected task manifest, action, execution and origin when the active pack has updated', async () => {
    const historicalWorkspace: ProfessionalPackBundleManifest['workspace'] = {
      ...workspace,
      views: [{
        ...workspace.views[0],
        controls: workspace.views[0].controls.map((control) => control.id === 'title' ? { ...control, label: '旧版任务标题' } : control),
      }],
      actions: workspace.actions.filter((action) => action.viewId === workspace.views[0].id).map((action) => action.id === 'review-task'
        ? { ...action, id: 'review-v1', label: '提交旧版复核' } : action),
    };
    const historicalDetails: ProfessionalPackActiveDetails = {
      origin,
      manifest: {
        ...manifest,
        rolePack: { ...manifest.rolePack, name: '数学职业包旧版' },
        workspace: historicalWorkspace,
        executions: [...manifest.executions.filter((execution) => execution.id !== 'review-task'), { id: 'review-v1', operation: 'review', steps: [] }],
      },
    };
    const updatedOrigin: ProfessionalPackOrigin = { ...origin, version: '2.0.0', releaseDigest: 'b'.repeat(64) };
    const updatedManifest: ProfessionalPackBundleManifest = {
      ...manifest,
      version: updatedOrigin.version,
      rolePack: { ...manifest.rolePack, version: updatedOrigin.version, name: '数学职业包新版' },
      workspace: {
        ...workspace,
        views: [{
          ...workspace.views[0],
          controls: workspace.views[0].controls.map((control) => control.id === 'title' ? { ...control, label: '新版任务标题' } : control),
        }],
        actions: workspace.actions.filter((action) => action.viewId === workspace.views[0].id).map((action) => action.id === 'review-task'
          ? { ...action, id: 'review-v2', label: '提交新版复核' } : action),
      },
      executions: [...manifest.executions.filter((execution) => execution.id !== 'review-task'), { id: 'review-v2', operation: 'review', steps: [] }],
    };
    vi.mocked(window.electron.professionalPackActive).mockResolvedValue({ origin: updatedOrigin, manifest: updatedManifest });
    vi.mocked(window.electron.professionalPackDetails).mockResolvedValue(historicalDetails);
    const run = vi.mocked(window.electron.professionalPackRun);
    render(<ProfessionalPackWorkspaceHost packId={origin.packId} active initialTaskId={childTask.id} />);

    fireEvent.click(await screen.findByRole('button', { name: '提交旧版复核' }));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    expect(screen.getByLabelText('旧版任务标题')).toBeInTheDocument();
    expect(screen.queryByLabelText('新版任务标题')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '提交新版复核' })).not.toBeInTheDocument();
    expect(screen.getByText(/当前结果 v1\.0\.0/)).toBeInTheDocument();
    expect(window.electron.professionalPackDetails).toHaveBeenCalledWith(origin);
    expect(run.mock.calls[0][0]).toMatchObject({
      parentTaskId: childTask.id,
      executionId: 'review-v1',
      actionId: 'review-v1',
      expectedOrigin: origin,
    });
  });

  it('opens the exact requested task and derives workspace and revision from its saved state', async () => {
    const checkpointTask: RuntimeTask = {
      ...rootTask,
      id: 'checkpoint-task',
      workspaceId: 'workspace-parent',
      checkpoint: { revision: 7 },
      result: undefined,
    };
    vi.mocked(window.electron.runtimeGetState).mockResolvedValue({ tasks: [childTask, checkpointTask], schedules: [], connections: [] });
    const run = vi.mocked(window.electron.professionalPackRun);
    render(<ProfessionalPackWorkspaceHost packId={origin.packId} active initialTaskId="checkpoint-task" workspaceId="other-workspace" />);
    const history = await screen.findByLabelText('职业包历史任务');
    await waitFor(() => expect(history).toHaveValue('checkpoint-task'));
    expect(history).not.toHaveValue('child-task');
    fireEvent.click(await screen.findByRole('button', { name: '创建修订' }));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    expect(run.mock.calls[0][0]).toMatchObject({
      parentTaskId: 'checkpoint-task',
      workspaceId: 'workspace-parent',
      expectedOrigin: origin,
      input: { operation: 'revise', revision: 8 },
    });
  });

  it('does not silently replace a missing requested task with a new or different task', async () => {
    const run = vi.mocked(window.electron.professionalPackRun);
    render(<ProfessionalPackWorkspaceHost packId={origin.packId} active initialTaskId="missing-task" />);

    expect(await screen.findByText(/指定任务不存在/)).toBeInTheDocument();
    const history = screen.getByLabelText('职业包历史任务');
    expect(history).toHaveValue('missing-task');
    expect(history).not.toHaveValue(childTask.id);
    expect(screen.queryByDisplayValue('继承标题')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '运行任务' })).not.toBeInTheDocument();
    expect(window.electron.professionalPackDetails).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
  });

  it('opens exact historical declarations read-only when the active release is unavailable', async () => {
    vi.mocked(window.electron.professionalPackActive).mockRejectedValue(new Error('职业包已撤回'));
    const run = vi.mocked(window.electron.professionalPackRun);
    render(<ProfessionalPackWorkspaceHost packId={origin.packId} active={false} initialTaskId={childTask.id} />);

    expect(await screen.findByDisplayValue('继承标题')).toBeDisabled();
    expect(screen.getByRole('button', { name: '提交复核' })).toBeDisabled();
    expect(screen.queryByText('职业包读取失败')).not.toBeInTheDocument();
    expect(window.electron.professionalPackDetails).toHaveBeenCalledWith(origin);
    expect(run).not.toHaveBeenCalled();
  });

  it('derives review issue identifiers while requiring human decisions and reasons', async () => {
    const reviewWorkspace: ProfessionalPackBundleManifest['workspace'] = {
      schemaVersion: 1,
      views: [{
        id: 'main', label: '人工复核', controls: [{
          kind: 'array', id: 'decisions', label: '复核决定', path: 'decisions', minItems: 1,
          itemFields: [
            { kind: 'text', id: 'issue-id', label: 'issueId', path: 'issueId', required: true },
            { kind: 'text', id: 'fingerprint', label: 'fingerprint', path: 'fingerprint', required: true },
            { kind: 'number', id: 'issue-revision', label: 'issueRevision', path: 'issueRevision', required: true },
            { kind: 'text', id: 'decision-time', label: '复核时间', path: 'decidedAt', required: true },
            { kind: 'select', id: 'decision', label: '决定', path: 'decision', required: true, options: [{ value: 'confirmed', label: '已核对' }, { value: 'rejected', label: '拒绝' }] },
            { kind: 'text', id: 'reviewer', label: '复核人', path: 'reviewer', required: true },
            { kind: 'textarea', id: 'reason', label: '复核理由', path: 'reason', required: true },
          ],
        }],
      }],
      actions: [{ id: 'review-task', label: '提交复核', operation: 'review', viewId: 'main' }],
    };
    const issueTask: RuntimeTask = {
      ...childTask,
      checkpoint: { revision: 99 },
      result: {
        ...childTask.result,
        outputs: {
          stale: { result: { revision: 1, issues: [{ id: 'STALE', fingerprint: 'stale', status: 'pending' }] } },
          calculated: { output: {
            schemaVersion: 1,
            revision: 2,
            issues: [
              { id: 'REVISE-ONLY', fingerprint: 'revise-only', status: 'pending', resolution: 'revise' },
              { id: 'ISSUE-1', fingerprint: 'fingerprint-1', status: 'pending' },
              { id: 'ISSUE-2', fingerprint: 'fingerprint-2', status: 'pending' },
              { id: 'ISSUE-2', fingerprint: 'fingerprint-2', status: 'pending' },
            ],
            result: { revision: 1, issues: [{ id: 'NESTED-STALE', fingerprint: 'nested-stale', status: 'pending' }] },
          } },
        },
      },
    };
    vi.mocked(window.electron.professionalPackDetails).mockResolvedValue({ origin, manifest: { ...manifest, workspace: reviewWorkspace } });
    vi.mocked(window.electron.runtimeGetState).mockResolvedValue({ tasks: [rootTask, issueTask], schedules: [], connections: [] });
    const run = vi.mocked(window.electron.professionalPackRun);
    render(<ProfessionalPackWorkspaceHost packId={origin.packId} active />);

    const decisions = await screen.findAllByLabelText('决定');
    expect(decisions).toHaveLength(2);
    for (const label of ['issueId', 'fingerprint', 'issueRevision', '复核时间']) {
      expect(screen.queryByLabelText(label)).not.toBeInTheDocument();
    }
    decisions.forEach((decision) => fireEvent.change(decision, { target: { value: 'confirmed' } }));
    screen.getAllByLabelText('复核人').forEach((field) => fireEvent.change(field, { target: { value: '人工复核员' } }));
    screen.getAllByLabelText('复核理由').forEach((field) => fireEvent.change(field, { target: { value: '人工核对当前材料' } }));
    fireEvent.click(screen.getByRole('button', { name: '提交复核' }));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    expect(run.mock.calls[0][0].input.decisions).toEqual([
      { issueId: 'ISSUE-1', fingerprint: 'fingerprint-1', issueRevision: 2, decidedAt: expect.any(String), decision: 'confirmed', reviewer: '人工复核员', reason: '人工核对当前材料' },
      { issueId: 'ISSUE-2', fingerprint: 'fingerprint-2', issueRevision: 2, decidedAt: expect.any(String), decision: 'confirmed', reviewer: '人工复核员', reason: '人工核对当前材料' },
    ]);
  });

  it('fills source metadata from the explicit host file selection', async () => {
    const sourceWorkspace: ProfessionalPackBundleManifest['workspace'] = {
      schemaVersion: 1,
      views: [{
        id: 'main', label: '来源任务', controls: [
          { kind: 'source-picker', id: 'materials', label: '材料文件', path: 'materialFiles', accept: ['txt'], multiple: true },
          {
            kind: 'array', id: 'sources', label: '来源清单', path: 'sources', minItems: 1,
            itemFields: [
              { kind: 'text', id: 'source-id', label: '来源 ID', path: 'sourceId', required: true },
              { kind: 'text', id: 'source-path', label: '来源路径', path: 'path', required: true },
              { kind: 'text', id: 'source-name', label: '来源名称', path: 'name' },
              { kind: 'text', id: 'source-mime', label: 'MIME', path: 'mimeType' },
              { kind: 'select', id: 'source-quality', label: '来源质量', path: 'quality', options: [{ value: 'unknown', label: '未确认' }, { value: 'original', label: '原件' }] },
            ],
          },
        ],
      }],
      actions: [{ id: 'run-task', label: '运行来源任务', operation: 'run', viewId: 'main' }],
    };
    vi.mocked(window.electron.professionalPackActive).mockResolvedValue({
      origin, manifest: { ...manifest, workspace: sourceWorkspace },
    });
    vi.mocked(window.electron.runtimeGetState).mockResolvedValue(emptySnapshot);
    const file = { path: '/tmp/source.txt', name: 'source.txt', type: 'text/plain', size: 12 };
    vi.spyOn(window.electron, 'professionalPackChooseSources').mockResolvedValue({ files: [file], grantIds: ['source-grant'] });
    const run = vi.mocked(window.electron.professionalPackRun);
    render(<ProfessionalPackWorkspaceHost packId={origin.packId} active />);

    fireEvent.click(await screen.findByRole('button', { name: '选择材料文件' }));
    expect(await screen.findByDisplayValue('/tmp/source.txt')).toBeInTheDocument();
    expect(screen.getByDisplayValue('SOURCE-1')).toBeInTheDocument();
    expect(screen.getByLabelText('来源质量')).toHaveValue('unknown');
    expect(window.electron.professionalPackChooseSources).toHaveBeenCalledWith({ packId: origin.packId, accept: ['txt'], multiple: true, controlId: 'materials', expectedOrigin: origin });
    fireEvent.click(screen.getByRole('button', { name: '运行来源任务' }));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    expect(run.mock.calls[0][0]).toMatchObject({
      grantIds: ['source-grant'],
      input: { materialFiles: [file], sources: [{ sourceId: 'SOURCE-1', path: file.path, name: file.name, mimeType: file.type, quality: 'unknown' }] },
    });
  });

  it('maps multiple selected table files without mixing non-table sources', async () => {
    const sourceWorkspace: ProfessionalPackBundleManifest['workspace'] = {
      schemaVersion: 1,
      views: [{
        id: 'main', label: '表格来源', controls: [
          { kind: 'source-picker', id: 'materials', label: '表格文件', path: 'sourceFiles', accept: ['xlsx', 'csv'], multiple: true },
          {
            kind: 'array', id: 'sources', label: '来源清单', path: 'sources', minItems: 0,
            itemFields: [
              { kind: 'text', id: 'source-id', label: '来源 ID', path: 'id', required: true },
              { kind: 'text', id: 'source-sheet', label: 'Sheet', path: 'sheet', required: true },
              { kind: 'text', id: 'source-range', label: '范围', path: 'range', required: true },
              { kind: 'checkbox', id: 'source-official', label: '官方来源', path: 'official', required: true },
            ],
          },
        ],
      }],
      actions: [{ id: 'run-task', label: '运行来源任务', operation: 'run', viewId: 'main' }],
    };
    vi.mocked(window.electron.professionalPackActive).mockResolvedValue({ origin, manifest: { ...manifest, workspace: sourceWorkspace } });
    vi.mocked(window.electron.runtimeGetState).mockResolvedValue(emptySnapshot);
    const files = [
      { path: '/tmp/invoice.xlsx', name: 'invoice.xlsx', type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', size: 12 },
      { path: '/tmp/bank.csv', name: 'bank.csv', type: 'text/csv', size: 8 },
      { path: '/tmp/notes.txt', name: 'notes.txt', type: 'text/plain', size: 4 },
    ];
    vi.spyOn(window.electron, 'professionalPackChooseSources').mockResolvedValue({ files, grantIds: ['table-grant'] });
    const run = vi.mocked(window.electron.professionalPackRun);
    render(<ProfessionalPackWorkspaceHost packId={origin.packId} active />);
    fireEvent.click(await screen.findByRole('button', { name: '选择表格文件' }));
    await screen.findByText('/tmp/invoice.xlsx');
    await screen.findByText('/tmp/bank.csv');
    expect(document.querySelector('section[data-control-id="sources"]')?.textContent).not.toContain('/tmp/notes.txt');
    screen.getAllByLabelText('Sheet').forEach((field) => fireEvent.change(field, { target: { value: '台账' } }));
    screen.getAllByLabelText('范围').forEach((field) => fireEvent.change(field, { target: { value: 'A1:B2' } }));
    fireEvent.click(screen.getByRole('button', { name: '运行来源任务' }));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    expect(run.mock.calls[0][0].input.sources).toEqual([
      { id: 'SOURCE-1', path: '/tmp/invoice.xlsx', sheet: '台账', range: 'A1:B2', official: false },
      { id: 'SOURCE-2', path: '/tmp/bank.csv', sheet: '台账', range: 'A1:B2', official: false },
    ]);
  });

  it('orchestrates signed workbook discovery and confirms proposals into the ordinary source draft', async () => {
    const discoveryWorkspace: ProfessionalPackBundleManifest['workspace'] = {
      schemaVersion: 1,
      sourceDiscovery: { executionId: 'finance-preflight-identify-sources', sourceControlId: 'source-files', targetPath: 'sources' },
      views: [{
        id: 'main', label: '批量来源', controls: [
          { kind: 'source-picker', id: 'source-files', label: 'XLSX/CSV 来源文件', path: 'sourceFiles', accept: ['xlsx', 'csv'], multiple: true },
          {
            kind: 'array', id: 'sources', label: '来源清单', path: 'sources', minItems: 0,
            itemFields: [
              { kind: 'text', id: 'source-id', label: '来源 ID', path: 'id', required: true },
              { kind: 'select', id: 'source-kind', label: '来源类型', path: 'kind', required: true, options: [{ value: 'accounts', label: '会计科目表' }, { value: 'bank', label: '银行流水' }] },
              { kind: 'text', id: 'source-path', label: '来源路径', path: 'path', required: true },
              { kind: 'text', id: 'source-sheet', label: 'Sheet', path: 'sheet', required: true },
              { kind: 'text', id: 'source-range', label: '范围', path: 'range', required: true },
              { kind: 'checkbox', id: 'source-header', label: '首行为表头', path: 'hasHeader', required: true },
              { kind: 'json', id: 'source-mapping', label: '列映射', path: 'mapping', required: true },
            ],
          },
        ],
      }],
      actions: [{ id: 'run-task', label: '运行任务', operation: 'run', viewId: 'main' }],
    };
    vi.mocked(window.electron.professionalPackActive).mockResolvedValue({
      origin,
      manifest: {
        ...manifest,
        workspace: discoveryWorkspace,
        executions: [...manifest.executions, {
          id: 'finance-preflight-identify-sources', operation: 'run', purpose: 'preflight',
          steps: [
            { id: 'discover-workbooks', title: '发现', kind: 'capability', capabilityId: 'workbook.discover', input: { kind: 'reference', source: 'input', path: '$' }, outputKey: 'discovered' },
            { id: 'identify-sources', title: '识别', kind: 'engine', operation: 'run', input: { kind: 'step', stepId: 'discover-workbooks', path: '$' }, outputKey: 'identified' },
          ],
        }],
      },
    });
    vi.mocked(window.electron.runtimeGetState).mockResolvedValue(emptySnapshot);
    const file = { path: '/tmp/close.xlsx', name: 'close.xlsx', type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', size: 42 };
    vi.mocked(window.electron.professionalPackChooseSources).mockResolvedValue({ files: [file], grantIds: ['discovery-grant'] });
    const discover = vi.spyOn(window.electron, 'professionalPackDiscoverWorkbooks').mockResolvedValue({
      requestId: 'discovery-one', boundary: '未验真草稿建议', warnings: ['未验真草稿建议'],
      candidates: [
        {
          candidateId: 'DISCOVERY-1-1', sourceId: 'SOURCE-1-1', fileId: 'SOURCE-FILE-1', path: file.path, fileName: file.name,
          discoverySize: 42, discoverySha256: 'b'.repeat(64), sheet: '科目', range: 'A1:E2', hasHeader: true, headerRow: 1,
          headers: ['科目编码', '科目名称', '科目类别', '余额方向', '辅助核算'], kind: 'accounts', confidence: 1,
          mapping: { columns: { accountCode: 'A', accountName: 'B', accountCategory: 'C', normalDirection: 'D', auxiliary: 'E' } },
          missingFields: [], reason: '命中必需字段', verification: 'unverified', requiresConfirmation: true,
        },
      ],
      rejectedSources: [{
        rejectionId: 'REJECTION-1-2', code: 'unrecognized', fileId: 'SOURCE-FILE-1', path: file.path, fileName: file.name,
        discoverySize: 42, discoverySha256: 'b'.repeat(64), sheet: '说明', range: 'A1:A1', kind: null,
        missingFields: [], reason: '未匹配',
      }],
    });
    const run = vi.mocked(window.electron.professionalPackRun);
    render(<ProfessionalPackWorkspaceHost packId={origin.packId} active />);

    fireEvent.click(await screen.findByRole('button', { name: '选择XLSX/CSV 来源文件' }));
    expect(await screen.findByText('/tmp/close.xlsx')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '识别已选工作簿' }));
    expect(await screen.findByText('命中必需字段')).toBeInTheDocument();
    expect(discover).toHaveBeenCalledWith({ packId: origin.packId, executionId: 'finance-preflight-identify-sources', files: [file], grantIds: ['discovery-grant'], expectedOrigin: origin });
    expect(screen.getByLabelText('采用 close.xlsx / 科目')).toBeChecked();
    expect(screen.queryByLabelText('采用 close.xlsx / 说明')).not.toBeInTheDocument();
    expect(screen.getByText('已排除，不会回填')).toBeInTheDocument();
    expect(screen.getByText('未匹配')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('DISCOVERY-1-1 来源 ID'), { target: { value: 'accounts-source' } });
    fireEvent.click(screen.getByRole('button', { name: '确认并回填 1 条来源草稿' }));
    expect(await screen.findByText(/已把 1 条未验真建议回填/)).toBeInTheDocument();
    expect(document.querySelector('[data-control-id="source-id"]')).toHaveValue('accounts-source');
    expect(screen.getByLabelText('Sheet')).toHaveValue('科目');
    expect(screen.getByLabelText('范围')).toHaveValue('A1:E2');

    fireEvent.click(screen.getByRole('button', { name: '运行任务' }));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    expect(run.mock.calls[0][0]).toMatchObject({
      grantIds: ['discovery-grant'],
      input: {
        sources: [{
          id: 'accounts-source', kind: 'accounts', path: file.path, sheet: '科目', range: 'A1:E2', hasHeader: true,
          mapping: { columns: { accountCode: 'A', accountName: 'B', accountCategory: 'C', normalDirection: 'D', auxiliary: 'E' } },
          discoverySha256: 'b'.repeat(64), discoverySize: 42,
        }],
      },
    });
  });

  it('reuses the same request and generation identifiers after an IPC response is lost', async () => {
    vi.mocked(globalThis.crypto.randomUUID)
      .mockReturnValueOnce('00000000-0000-4000-8000-000000000011')
      .mockReturnValueOnce('00000000-0000-4000-8000-000000000012')
      .mockReturnValueOnce('00000000-0000-4000-8000-000000000013')
      .mockReturnValueOnce('00000000-0000-4000-8000-000000000014');
    const run = vi.mocked(window.electron.professionalPackRun);
    run.mockRejectedValueOnce(new Error('主进程已接收任务，但 IPC 响应丢失'));
    run.mockResolvedValueOnce({ ok: true, taskId: 'delivery-existing' });
    render(<ProfessionalPackWorkspaceHost packId={origin.packId} active />);

    fireEvent.click(await screen.findByRole('button', { name: '交付任务' }));
    expect(await screen.findByText(/IPC 响应丢失/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '交付任务' }));
    await waitFor(() => expect(run).toHaveBeenCalledTimes(2));
    const first = run.mock.calls[0][0];
    const second = run.mock.calls[1][0];
    expect(second.requestId).toBe(first.requestId);
    expect(second.input).toEqual(first.input);
    expect((second.input as { delivery: { generationId: string } }).delivery.generationId).toBe((first.input as { delivery: { generationId: string } }).delivery.generationId);
  });

  it('injects searchedAt for signed runs and blocks delivery from a preflight task', async () => {
    const searchedManifest: ProfessionalPackBundleManifest = {
      ...manifest,
      workspace: {
        ...workspace,
        views: workspace.views.map((view) => ({
          ...view,
          controls: [...view.controls, { kind: 'number', id: 'searched-at', label: '检索时间', path: 'searchedAt', required: true }],
        })),
      },
    };
    vi.mocked(window.electron.professionalPackActive).mockResolvedValue({ origin, manifest: searchedManifest });
    vi.mocked(window.electron.runtimeGetState).mockResolvedValue(emptySnapshot);
    const run = vi.mocked(window.electron.professionalPackRun);
    const first = render(<ProfessionalPackWorkspaceHost packId={origin.packId} active />);
    expect(screen.queryByLabelText('检索时间')).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: '运行任务' }));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    expect(run.mock.calls[0][0].input.searchedAt).toEqual(expect.any(Number));

    const preflightTask: RuntimeTask = {
      ...rootTask,
      id: 'preflight-task',
      prompt: `${METADATA_PREFIX}${JSON.stringify({ operation: 'run', executionId: 'finance-preflight', input: { requestId: 'preflight-source', revision: 1 } })}`,
      result: { schemaVersion: 1, currentStep: 'preflight', revision: 1, issues: [], result: { preflightOnly: true } },
    };
    vi.mocked(window.electron.runtimeGetState).mockResolvedValue({ tasks: [preflightTask], schedules: [], connections: [] });
    run.mockClear();
    first.unmount();
    render(<ProfessionalPackWorkspaceHost packId={origin.packId} active />);
    expect(await screen.findByText(/当前是受理预检，不是完整业务结果/)).toBeInTheDocument();
    const deliver = screen.getByRole('button', { name: '交付任务' });
    expect(deliver).toBeDisabled();
    expect(deliver).toHaveAttribute('title', expect.stringContaining('受理预检不是完整业务结果'));
    fireEvent.click(deliver);
    expect(run).not.toHaveBeenCalled();
  });

  it('disables review without a selected task and does not call the main process', async () => {
    vi.mocked(window.electron.runtimeGetState).mockResolvedValue(emptySnapshot);
    const run = vi.mocked(window.electron.professionalPackRun);
    render(<ProfessionalPackWorkspaceHost packId={origin.packId} active />);

    const review = await screen.findByRole('button', { name: '提交复核' });
    expect(review).toBeDisabled();
    expect(review).toHaveAttribute('title', expect.stringContaining('复核需要先选择一个当前任务作为 parentTaskId'));
    fireEvent.click(review);
    expect(run).not.toHaveBeenCalled();
  });

  it('restores encrypted input and raw JSON, requires source reauthorization and clears only the accepted scope', async () => {
    const key = { packId: origin.packId, origin, workspaceId: 'workspace-1', taskScope: childTask.id, viewId: 'main' };
    vi.spyOn(window.electron, 'professionalPackDraftGet').mockResolvedValue({
      key,
      payload: {
        input: { title: '恢复标题', audit: { risks: [] }, review: { reason: '恢复理由' }, sourceFiles: [{ path: '/tmp/revised.xlsx' }] },
        jsonDrafts: { audit: '{"incomplete":' },
      },
      updatedAt: 1,
    });
    const clear = vi.spyOn(window.electron, 'professionalPackDraftClear').mockResolvedValue({ ok: true });
    const save = vi.spyOn(window.electron, 'professionalPackDraftSave').mockResolvedValue({ ok: true, updatedAt: 2 });
    const run = vi.mocked(window.electron.professionalPackRun);
    render(<ProfessionalPackWorkspaceHost packId={origin.packId} active workspaceId="workspace-1" />);

    expect(await screen.findByDisplayValue('恢复标题')).toBeInTheDocument();
    expect(screen.getByLabelText('审计 JSON')).toHaveValue('{"incomplete":');
    expect(screen.getByText(/新选择的来源需重新选择授权/)).toBeInTheDocument();
    expect(window.electron.professionalPackDraftGet).toHaveBeenCalledWith(key);
    expect(run).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: '提交复核' }));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    expect(clear).toHaveBeenCalledWith(key);
    save.mockClear();
    fireEvent.click(screen.getByRole('tab', { name: '来源修订' }));
    expect(save).not.toHaveBeenCalled();
  });

  it('keeps current whole-task edits when switching views instead of restoring stale per-view snapshots', async () => {
    const drafts = new Map<string, { input: Record<string, unknown>; jsonDrafts: Record<string, string> }>([
      ['child-task:main', { input: { title: '主视图旧草稿', audit: { risks: [] } }, jsonDrafts: {} }],
      ['child-task:source-revision-view', { input: { title: '来源视图旧草稿', sourceRevisions: [{ sourceId: 'OLD-SOURCE' }] }, jsonDrafts: {} }],
    ]);
    vi.spyOn(window.electron, 'professionalPackDraftGet').mockImplementation(async (key) => {
      const payload = drafts.get(`${key.taskScope}:${key.viewId}`);
      return payload ? { key, payload: structuredClone(payload), updatedAt: 1 } : undefined;
    });
    vi.spyOn(window.electron, 'professionalPackDraftSave').mockImplementation(async (request) => {
      drafts.set(`${request.taskScope}:${request.viewId}`, structuredClone(request.payload));
      return { ok: true, updatedAt: 2 };
    });
    render(<ProfessionalPackWorkspaceHost packId={origin.packId} active workspaceId="workspace-1" />);
    expect(await screen.findByDisplayValue('主视图旧草稿')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('任务标题'), { target: { value: '当前完整编辑' } });

    fireEvent.click(screen.getByRole('tab', { name: '来源修订' }));
    const sourceId = await screen.findByLabelText('来源 ID');
    expect(sourceId).toHaveValue('OLD-SOURCE');
    fireEvent.change(sourceId, { target: { value: 'CURRENT-SOURCE' } });

    fireEvent.click(screen.getByRole('tab', { name: '任务' }));
    expect(await screen.findByLabelText('任务标题')).toHaveValue('当前完整编辑');
    fireEvent.click(screen.getByRole('tab', { name: '来源修订' }));
    expect(await screen.findByLabelText('来源 ID')).toHaveValue('CURRENT-SOURCE');
    expect(drafts.get('child-task:main')?.input.title).toBe('当前完整编辑');
    expect(drafts.get('child-task:source-revision-view')?.input.sourceRevisions).toEqual([{ sourceId: 'CURRENT-SOURCE' }]);
  });

  it('flushes edits on unmount and keeps the draft after an action failure', async () => {
    const save = vi.spyOn(window.electron, 'professionalPackDraftSave').mockResolvedValue({ ok: true, updatedAt: 2 });
    const clear = vi.spyOn(window.electron, 'professionalPackDraftClear').mockResolvedValue({ ok: true });
    const run = vi.mocked(window.electron.professionalPackRun);
    const mounted = render(<ProfessionalPackWorkspaceHost packId={origin.packId} active workspaceId="workspace-1" />);
    fireEvent.change(await screen.findByLabelText('任务标题'), { target: { value: '卸载前未提交标题' } });
    mounted.unmount();
    expect(save).toHaveBeenCalledWith(expect.objectContaining({
      taskScope: childTask.id,
      viewId: 'main',
      payload: expect.objectContaining({ input: expect.objectContaining({ title: '卸载前未提交标题' }) }),
    }));
    expect(clear).not.toHaveBeenCalled();

    run.mockResolvedValue({ ok: false, error: '模拟启动失败' });
    render(<ProfessionalPackWorkspaceHost packId={origin.packId} active workspaceId="workspace-1" />);
    fireEvent.change(await screen.findByLabelText('任务标题'), { target: { value: '失败后仍保留' } });
    fireEvent.click(screen.getByRole('button', { name: '提交复核' }));
    expect(await screen.findByText(/模拟启动失败/)).toBeInTheDocument();
    expect(clear).not.toHaveBeenCalled();
  });

  it('does not reuse a restored draft when the selected task scope changes', async () => {
    vi.spyOn(window.electron, 'professionalPackDraftGet').mockImplementation(async (key) => key.taskScope === childTask.id ? {
      key,
      payload: { input: { title: '只属于当前任务的标题', audit: { risks: [] } }, jsonDrafts: {} },
      updatedAt: 1,
    } : undefined);
    const run = vi.mocked(window.electron.professionalPackRun);
    render(<ProfessionalPackWorkspaceHost packId={origin.packId} active workspaceId="workspace-1" />);
    expect(await screen.findByDisplayValue('只属于当前任务的标题')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('职业包历史任务'), { target: { value: rootTask.id } });
    expect(await screen.findByDisplayValue('继承标题')).toBeInTheDocument();
    expect(screen.queryByDisplayValue('只属于当前任务的标题')).not.toBeInTheDocument();
    expect(run).not.toHaveBeenCalled();
  });

  it('keeps pure structured revision sources out while preserving source-revision inputs for the dedicated action', async () => {
    const run = vi.mocked(window.electron.professionalPackRun);
    render(<ProfessionalPackWorkspaceHost packId={origin.packId} active workspaceId="workspace-1" />);
    fireEvent.click(await screen.findByRole('button', { name: '纯快照修订' }));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    expect(run.mock.calls[0][0].input).not.toHaveProperty('sources');
    expect(run.mock.calls[0][0].input).toHaveProperty('audit');
    expect(run.mock.calls[0][0].input).not.toHaveProperty('sourceRevisions');
  });
});
