import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RuntimeSnapshot, RuntimeTask } from '../runtime/api';
import type {
  IpDeliveryFile,
  IpDeliveryResult,
  IpReviewResult,
  IpReviewRunInput,
} from './api';
import { IP_CN_GENERATOR_VERSION } from './api';
import { buildPatentClaimChart } from './patentClaims';
import { runIpQa } from './qa';
import { IpReviewWorkspace } from './IpReviewWorkspace';

const EMPTY_SNAPSHOT: RuntimeSnapshot = { tasks: [], schedules: [], connections: [] };

function mockRuntime(tasks: RuntimeTask[] = [], onChanged?: (callback: (snapshot: RuntimeSnapshot) => void) => void): void {
  vi.spyOn(window.electron, 'runtimeGetState').mockResolvedValue({ ...EMPTY_SNAPSHOT, tasks });
  vi.spyOn(window.electron, 'onRuntimeChanged').mockImplementation((callback) => {
    onChanged?.(callback);
    return () => {};
  });
}

async function chooseSources(paths: string[]): Promise<void> {
  vi.spyOn(window.electron, 'redlineChoose').mockResolvedValue(paths);
  fireEvent.click(screen.getByRole('button', { name: '选择真实来源材料' }));
  for (let index = 1; index <= paths.length; index += 1) {
    expect(await screen.findByTestId(`ip-source-source-${index}`)).toBeInTheDocument();
  }
}

function fillPatentFields(): void {
  fireEvent.change(screen.getByLabelText('专利标识'), { target: { value: 'CN-TEST' } });
  fireEvent.change(screen.getByLabelText('权利要求编号 1'), { target: { value: '1' } });
  fireEvent.change(screen.getByLabelText('权利要求全文 1'), { target: { value: '一种装置；包括处理器。' } });
  fireEvent.change(screen.getByLabelText('权利要求来源 1'), { target: { value: 'source-1' } });
  fireEvent.change(screen.getByLabelText('对照材料文本 1'), { target: { value: '一种装置；包括处理器。' } });
  fireEvent.change(screen.getByLabelText('对照材料来源 1'), { target: { value: 'source-2' } });
  fireEvent.change(screen.getByLabelText('选择独立权利要求'), { target: { value: 'claim-1' } });
  fireEvent.click(screen.getByLabelText(/我确认所选独立权利要求/));
}

function reviewFixture(revision = 1): IpReviewResult {
  const engine = buildPatentClaimChart({
    patentId: 'CN-RESULT',
    claims: [{
      id: 'claim-result',
      patentId: 'CN-RESULT',
      claimNumber: '1',
      text: '一种装置；包括处理器。',
      kind: 'independent',
      source: { id: 'claim-source', quality: 'original', locator: '权利要求 1' },
      revision: 1,
      confirmation: { status: 'confirmed', subjectRevision: 1 },
    }],
    selectedClaimId: 'claim-result',
    materials: [{
      id: 'material-result',
      text: '一种装置；包括处理器。',
      source: { id: 'material-source', quality: 'ocr', ocr: true, locator: '第 1 页' },
      revision: 1,
    }],
  });
  const qa = runIpQa({ kind: 'patent', result: engine });
  return {
    schemaVersion: 1,
    generatorVersion: IP_CN_GENERATOR_VERSION,
    kind: 'patent',
    lineageId: 'lineage-1',
    revision,
    generationId: `generation-${revision}`,
    createdAt: 100,
    inputFingerprint: 'fingerprint',
    directory: '/frozen/review',
    input: engine,
    result: engine,
    qa,
    sources: [
      {
        sourceId: 'claim-source', name: 'claims.pdf', originalPath: '/original/claims.pdf', path: '/frozen/review/materials/claims.pdf',
        relativePath: 'materials/claims.pdf', mimeType: 'application/pdf', size: 10, sha256: 'a'.repeat(64), ocr: false, truncated: false, warnings: [],
      },
      {
        sourceId: 'material-source', name: 'comparison.pdf', originalPath: '/original/comparison.pdf', path: '/frozen/review/materials/comparison.pdf',
        relativePath: 'materials/comparison.pdf', mimeType: 'application/pdf', size: 20, sha256: 'b'.repeat(64), ocr: true, truncated: false,
        warnings: [{ code: 'ocr', message: '来源包含 OCR 文本，需对照原始材料复核。' }],
      },
    ],
    reviewJson: { name: 'review.json', path: '/frozen/review/review.json', type: 'application/json', size: 100, sha256: 'c'.repeat(64) },
  };
}

function reviewTask(revision = 1): RuntimeTask {
  return {
    id: 'review-1', title: `专利核查 · v${revision}`, kind: 'ip-review', status: 'completed', workspaceId: 'matter-1',
    steps: [], result: reviewFixture(revision), createdAt: 100, updatedAt: 101,
  };
}

function deliveryFile(name: string): IpDeliveryFile {
  return { name, path: `/frozen/delivery/${name}`, type: 'application/octet-stream', size: 100, sha256: 'd'.repeat(64) };
}

function deliveryFixture(review: IpReviewResult): IpDeliveryResult {
  return {
    manifest: {
      schemaVersion: 1,
      generatorVersion: IP_CN_GENERATOR_VERSION,
      kind: 'patent',
      generationId: 'delivery-generation',
      reviewTaskId: 'review-1',
      lineageId: review.lineageId,
      revision: review.revision,
      createdAt: 200,
      sourceFingerprint: 'source-fingerprint',
      artifacts: [],
      sources: review.sources,
      warnings: review.qa.warnings,
      issues: review.qa.issues,
      disclaimer: '仅交付确定性来源核查成果，不构成侵权、无效、近似、混淆或权属结论。',
    },
    record: {
      generationId: 'delivery-generation', reviewTaskId: 'review-1', lineageId: review.lineageId, revision: review.revision,
      createdAt: 200, directory: '/frozen/delivery', manifestPath: '/frozen/delivery/manifest.json',
      docx: deliveryFile('chart.docx'), pdf: deliveryFile('chart.pdf'), json: deliveryFile('chart.json'), archive: deliveryFile('chart.zip'), artifactCount: 6,
    },
  };
}

function deliveryTask(review: IpReviewResult): RuntimeTask {
  return {
    id: 'delivery-1', title: '知识产权交付', kind: 'ip-delivery', status: 'completed', workspaceId: 'matter-1', parentTaskId: 'review-1',
    steps: [], result: deliveryFixture(review), createdAt: 200, updatedAt: 201,
  };
}

describe('IpReviewWorkspace', () => {
  beforeEach(() => {
    mockRuntime();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('启动专利核查，明确选择独立权利要求并绑定真实对照来源', async () => {
    const run = vi.spyOn(window.electron, 'ipReviewRun').mockResolvedValue({ ok: true, taskId: 'patent-task' });
    render(<IpReviewWorkspace active workspaceId="matter-1" />);
    await chooseSources(['/materials/claims.docx', '/materials/comparison.pdf']);
    fillPatentFields();
    const start = screen.getByRole('button', { name: '启动结构化核查' });
    await waitFor(() => expect(start).toBeEnabled());
    fireEvent.click(start);

    await waitFor(() => expect(run).toHaveBeenCalledTimes(1));
    const request = run.mock.calls[0][0] as Extract<IpReviewRunInput, { kind: 'patent' }>;
    expect(request).toMatchObject({ kind: 'patent', workspaceId: 'matter-1' });
    expect(request.sources.map((source) => [source.sourceId, source.path])).toEqual([
      ['source-1', '/materials/claims.docx'], ['source-2', '/materials/comparison.pdf'],
    ]);
    expect(request.input.selectedClaimId).toBe('claim-1');
    expect(request.input.claims[0]).toMatchObject({
      kind: 'independent',
      text: '一种装置；包括处理器。',
      source: { id: 'source-1' },
      confirmation: { status: 'confirmed', subjectRevision: 1 },
    });
    expect(request.input.materials[0]).toMatchObject({ text: '一种装置；包括处理器。', source: { id: 'source-2' } });
  });

  it('启动商标材料核查，提交文字、商品、分类版本和真实图片绑定', async () => {
    const run = vi.spyOn(window.electron, 'ipReviewRun').mockResolvedValue({ ok: true, taskId: 'trademark-task' });
    render(<IpReviewWorkspace active />);
    fireEvent.click(screen.getByRole('tab', { name: '商标材料' }));
    await chooseSources(['/materials/left.png', '/materials/right.jpg', '/materials/registry.pdf']);

    for (const [side, text, image] of [['左侧商标', '星河', 'source-1'], ['右侧商标', '星河', 'source-2']] as const) {
      fireEvent.change(screen.getByLabelText(`${side}文字`), { target: { value: text } });
      fireEvent.change(screen.getByLabelText(`${side}文字来源`), { target: { value: 'source-3' } });
      fireEvent.change(screen.getByLabelText(`${side}真实 PNG/JPEG 图样`), { target: { value: image } });
      fireEvent.change(screen.getByLabelText(`${side}商品描述 1`), { target: { value: '计算机软件' } });
      fireEvent.change(screen.getByLabelText(`${side}类别 1`), { target: { value: '9' } });
      fireEvent.change(screen.getByLabelText(`${side}分类版本 1`), { target: { value: 'NCL-12-2026' } });
      fireEvent.change(screen.getByLabelText(`${side}商品来源 1`), { target: { value: 'source-3' } });
    }
    const start = screen.getByRole('button', { name: '启动结构化核查' });
    await waitFor(() => expect(start).toBeEnabled());
    fireEvent.click(start);

    await waitFor(() => expect(run).toHaveBeenCalledTimes(1));
    const request = run.mock.calls[0][0] as Extract<IpReviewRunInput, { kind: 'trademark' }>;
    expect(request.input.left).toMatchObject({ text: '星河', goods: [{ description: '计算机软件', classNumber: 9, classificationVersion: 'NCL-12-2026' }] });
    expect(request.input.left.image).toMatchObject({ mimeType: 'image/png', source: { id: 'source-1' } });
    expect(request.input.right.image).toMatchObject({ mimeType: 'image/jpeg', source: { id: 'source-2' } });
    expect(request.sources.map((source) => source.sourceId)).toEqual(['source-3', 'source-1', 'source-2']);
  });

  it('启动作品时间线核查，保留人工事件类型和时间原文且不补全其他时间', async () => {
    const run = vi.spyOn(window.electron, 'ipReviewRun').mockResolvedValue({ ok: true, taskId: 'work-task' });
    render(<IpReviewWorkspace active />);
    fireEvent.click(screen.getByRole('tab', { name: '作品时间线' }));
    await chooseSources(['/materials/work-record.pdf']);
    fireEvent.change(screen.getByLabelText('作品标识'), { target: { value: 'work-1' } });
    fireEvent.change(screen.getByLabelText('作品事件类型 1'), { target: { value: 'creation-claim' } });
    fireEvent.change(screen.getByLabelText('发生时间原文 1'), { target: { value: '2024-03' } });
    fireEvent.change(screen.getByLabelText('作品事件来源 1'), { target: { value: 'source-1' } });
    const start = screen.getByRole('button', { name: '启动结构化核查' });
    await waitFor(() => expect(start).toBeEnabled());
    fireEvent.click(start);

    await waitFor(() => expect(run).toHaveBeenCalledTimes(1));
    const request = run.mock.calls[0][0] as Extract<IpReviewRunInput, { kind: 'work' }>;
    expect(request.input.events[0]).toMatchObject({
      workId: 'work-1', kind: 'creation-claim', occurredAt: '2024-03', sources: [{ id: 'source-1' }],
    });
    expect(request.input.events[0]).not.toHaveProperty('capturedAt');
    expect(request.input.events[0]).not.toHaveProperty('recordedAt');
  });

  it('从 runtime 展示定位、来源 QA 和交付结果，并创建交付及打开四类文件', async () => {
    const review = reviewFixture();
    const completedReview = reviewTask();
    let publish: ((snapshot: RuntimeSnapshot) => void) | undefined;
    mockRuntime([completedReview], (callback) => { publish = callback; });
    const deliver = vi.spyOn(window.electron, 'ipDeliveryRun').mockResolvedValue({ ok: true, taskId: 'delivery-1' });
    const open = vi.spyOn(window.electron, 'openLocalFile').mockResolvedValue({ ok: true });
    render(<IpReviewWorkspace active workspaceId="matter-1" />);

    expect(await screen.findByTestId('ip-review-result')).toBeInTheDocument();
    expect(screen.getAllByTestId('ip-patent-row-located')).toHaveLength(2);
    expect(screen.getAllByTestId('ip-patent-row-located')[0]).toHaveTextContent('已定位');
    expect(screen.getAllByTestId('ip-patent-row-located')[0]).toHaveTextContent('待人工复核');
    expect(screen.getByLabelText('来源 QA 与人工复核')).toHaveTextContent('来源包含 OCR 文本');
    expect(screen.getByTestId('ip-frozen-source-material-source')).toHaveTextContent('material-source');
    fireEvent.click(screen.getByRole('button', { name: '生成交付文件' }));
    await waitFor(() => expect(deliver).toHaveBeenCalledWith({ taskId: 'review-1' }));

    act(() => publish?.({ ...EMPTY_SNAPSHOT, tasks: [completedReview, deliveryTask(review)] }));
    for (const [name, file] of [['打开 DOCX', 'chart.docx'], ['打开 PDF', 'chart.pdf'], ['打开 JSON', 'chart.json'], ['打开完整归档', 'chart.zip']] as const) {
      fireEvent.click(await screen.findByRole('button', { name }));
      expect(open).toHaveBeenLastCalledWith({ path: `/frozen/delivery/${file}` });
    }
  });

  it('以当前表单创建修订并携带所选结果的 expectedRevision', async () => {
    mockRuntime([reviewTask(2)]);
    const revise = vi.spyOn(window.electron, 'ipReviewRevise').mockResolvedValue({ ok: true, taskId: 'review-3' });
    render(<IpReviewWorkspace active workspaceId="matter-1" />);
    expect(await screen.findByTestId('ip-review-result')).toBeInTheDocument();
    await chooseSources(['/materials/claims-v3.txt', '/materials/comparison-v3.txt']);
    fillPatentFields();
    const button = screen.getByRole('button', { name: '基于当前表单创建修订' });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);

    await waitFor(() => expect(revise).toHaveBeenCalledTimes(1));
    const request = revise.mock.calls[0][0];
    expect(request.taskId).toBe('review-1');
    expect(request.expectedRevision).toBe(2);
    expect(request.input).toMatchObject({ kind: 'patent', input: { patentId: 'CN-TEST', selectedClaimId: 'claim-1' } });
  });

  it('将明确确认的人工定位作为新 revision 提交，并保留真实来源和修订号', async () => {
    mockRuntime([reviewTask()]);
    const revise = vi.spyOn(window.electron, 'ipReviewRevise').mockResolvedValue({ ok: true, taskId: 'review-manual-2' });
    render(<IpReviewWorkspace active workspaceId="matter-1" />);
    expect(await screen.findByTestId('ip-review-result')).toBeInTheDocument();
    const locateButtons = await screen.findAllByRole('button', { name: /人工定位 claim-result:element:/ });
    fireEvent.click(locateButtons[0]);
    fireEvent.change(screen.getByLabelText('人工定位对照材料'), { target: { value: 'material-result' } });
    fireEvent.change(screen.getByLabelText('人工定位摘录'), { target: { value: '一种装置' } });
    fireEvent.change(screen.getByLabelText('人工定位 locator'), { target: { value: '第 1 页第 2 段' } });
    fireEvent.change(screen.getByLabelText('人工定位理由'), { target: { value: '已逐字对照材料原文' } });
    fireEvent.click(screen.getByLabelText(/我确认该摘录与材料原文一致/));
    fireEvent.click(screen.getByRole('button', { name: '确认人工定位并创建 v2 修订' }));

    await waitFor(() => expect(revise).toHaveBeenCalledTimes(1));
    const request = revise.mock.calls[0][0];
    expect(request.taskId).toBe('review-1');
    expect(request.expectedRevision).toBe(1);
    const input = request.input as Extract<IpReviewRunInput, { kind: 'patent' }>;
    expect(input.sources.map((source) => source.sourceId)).toEqual(['claim-source', 'material-source']);
    expect(input.input.manualLocations).toEqual([expect.objectContaining({
      elementId: 'claim-result:element:0',
      materialId: 'material-result',
      claimRevision: 1,
      materialRevision: 1,
      excerpt: '一种装置',
      source: expect.objectContaining({ id: 'material-source', locator: '第 1 页第 2 段' }),
      confirmation: expect.objectContaining({
        status: 'confirmed', subjectRevision: 1, note: '已逐字对照材料原文',
      }),
    })]);
  });

  it('欠费时禁用新核查、修订和交付，但历史结果与文件仍可打开', async () => {
    mockRuntime([reviewTask()]);
    vi.spyOn(window.electron, 'entitlementGet').mockResolvedValue({
      mode: 'subscription', code: 'ip-cn', status: 'expired', active: false, message: '订阅已过期', lastValidatedAt: 1,
    });
    const run = vi.spyOn(window.electron, 'ipReviewRun');
    const open = vi.spyOn(window.electron, 'openLocalFile').mockResolvedValue({ ok: true });
    render(<IpReviewWorkspace active workspaceId="matter-1" />);

    expect(await screen.findByTestId('ip-review-result')).toBeInTheDocument();
    expect(await screen.findByText(/欠费或未激活：订阅已过期/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '启动结构化核查' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '基于当前表单创建修订' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '生成交付文件' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '启动结构化核查' }));
    expect(run).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '打开核查 JSON' }));
    expect(open).toHaveBeenCalledWith({ path: '/frozen/review/review.json' });
  });

  it('active=false 时禁止新任务但不隐藏历史', async () => {
    mockRuntime([reviewTask()]);
    render(<IpReviewWorkspace active={false} workspaceId="matter-1" />);
    expect(await screen.findByTestId('ip-review-result')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '启动结构化核查' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '生成交付文件' })).toBeDisabled();
  });
});
