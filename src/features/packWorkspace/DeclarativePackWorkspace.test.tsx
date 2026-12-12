import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { PackWorkspaceDeclaration } from '../packs/types';
import { DeclarativePackWorkspace } from './DeclarativePackWorkspace';

const declaration: PackWorkspaceDeclaration = {
  schemaVersion: 1,
  views: [{
    id: 'intake',
    label: '职业任务',
    description: '填写信息后运行，历史成果始终可查看。',
    controls: [
      { kind: 'text', id: 'title', label: '案件标题', path: 'matter.title', required: true },
      { kind: 'textarea', id: 'facts', label: '事实摘要', path: 'matter.facts', placeholder: '填写事实' },
      { kind: 'number', id: 'amount', label: '主张金额', path: 'claim.amount' },
      { kind: 'checkbox', id: 'confirmed', label: '已核对事实', path: 'claim.confirmed' },
      { kind: 'date', id: 'due', label: '截止日期', path: 'claim.due' },
      {
        kind: 'select', id: 'matter-kind', label: '案件类型', path: 'claim.kind',
        options: [{ value: 'civil', label: '民事' }, { value: 'ip', label: '知识产权' }],
      },
      {
        kind: 'source-picker', id: 'evidence', label: '证据文件', path: 'sources', accept: ['pdf', 'docx'], multiple: true,
      },
      {
        kind: 'array', id: 'parties', label: '当事人', path: 'parties', minItems: 1, maxItems: 3,
        itemFields: [
          { kind: 'text', id: 'party-name', label: '当事人姓名', path: 'name' },
          {
            kind: 'array', id: 'contacts', label: '联系方式', path: 'contacts', minItems: 1, maxItems: 3,
            itemFields: [{ kind: 'text', id: 'contact-value', label: '联系方式内容', path: 'value' }],
          },
        ],
      },
      {
        kind: 'table', id: 'expenses', label: '支出明细', path: 'expenses',
        columns: [{ key: 'label', label: '项目', path: 'label' }, { key: 'amount', label: '金额', path: 'amount' }],
      },
      { kind: 'review-list', id: 'reviews', label: '复核问题', path: 'review.issues' },
      { kind: 'artifact-list', id: 'artifacts', label: '交付文件', path: 'delivery.artifacts' },
      { kind: 'qa', id: 'qa', label: '问答记录', path: 'review.qa' },
    ],
  }],
  actions: [{ id: 'run-intake', label: '运行职业包', operation: 'run', viewId: 'intake' }],
};

const initialInput = {
  matter: { title: '原始标题', facts: '原始事实' },
  claim: { amount: 12, confirmed: false, due: '2026-10-01', kind: 'civil' },
  sources: ['/tmp/old.pdf'],
  parties: [{ name: '甲方', contacts: [{ value: '原联系方式' }] }],
  expenses: [{ label: '租金', amount: '100' }],
};

const result = {
  review: {
    issues: [{ severity: 'warning', message: '需复核合同' }],
    qa: [{ question: '证据是否完整？', answer: '仍需补充原件' }],
  },
  delivery: {
      artifacts: [{ name: '起诉状.docx', path: '/tmp/起诉状.docx', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', size: 128, sha256: 'a'.repeat(64) }],
  },
};

describe('DeclarativePackWorkspace', () => {
  it('renders and edits normal form controls and invokes only host source/action callbacks', async () => {
    const onAction = vi.fn();
    const onChooseSources = vi.fn().mockResolvedValue(['/tmp/新证据.pdf']);
    render(<DeclarativePackWorkspace
      declaration={declaration}
      active
      initialInput={initialInput}
      result={result}
      onAction={onAction}
      onChooseSources={onChooseSources}
    />);

    fireEvent.change(screen.getByLabelText('案件标题'), { target: { value: '设备采购纠纷' } });
    fireEvent.change(screen.getByLabelText('事实摘要'), { target: { value: '更新后的事实' } });
    fireEvent.change(screen.getByLabelText('主张金额'), { target: { value: '88.5' } });
    fireEvent.click(screen.getByLabelText('已核对事实'));
    fireEvent.change(screen.getByLabelText('截止日期'), { target: { value: '2026-11-02' } });
    fireEvent.change(screen.getByLabelText('案件类型'), { target: { value: 'ip' } });
    fireEvent.click(screen.getByRole('button', { name: '添加支出明细行' }));
    fireEvent.change(screen.getByLabelText('支出明细 项目 2'), { target: { value: '鉴定费' } });

    fireEvent.click(screen.getByRole('button', { name: '选择证据文件' }));
    await screen.findByText('/tmp/新证据.pdf');
    expect(onChooseSources).toHaveBeenCalledWith(expect.objectContaining({ id: 'evidence' }), ['/tmp/old.pdf'], expect.any(Object));
    expect(document.querySelector('input[type="file"]')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '运行职业包' }));
    await waitFor(() => expect(onAction).toHaveBeenCalledTimes(1));
    expect(onAction.mock.calls[0][0]).toBe('run');
    expect(onAction.mock.calls[0][2]).toBe('run-intake');
    expect(onAction.mock.calls[0][1]).toMatchObject({
      matter: { title: '设备采购纠纷', facts: '更新后的事实' },
      claim: { amount: 88.5, confirmed: true, due: '2026-11-02', kind: 'ip' },
      sources: ['/tmp/新证据.pdf'],
      expenses: [{ label: '租金', amount: '100' }, { label: '鉴定费', amount: '' }],
    });
  });

  it('refreshes pristine drafts from new task output without overwriting user edits', async () => {
    const refreshingDeclaration: PackWorkspaceDeclaration = {
      schemaVersion: 1,
      views: [{ id: 'main', label: '主视图', controls: [{ kind: 'text', id: 'title', label: '标题', path: 'title' }] }],
      actions: [],
    };
    const { rerender } = render(<DeclarativePackWorkspace declaration={refreshingDeclaration} active initialInput={{ title: '旧自动值' }} onAction={vi.fn()} />);
    expect(screen.getByDisplayValue('旧自动值')).toBeInTheDocument();
    rerender(<DeclarativePackWorkspace declaration={refreshingDeclaration} active initialInput={{ title: '新自动值' }} onAction={vi.fn()} />);
    expect(await screen.findByDisplayValue('新自动值')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('标题'), { target: { value: '用户编辑值' } });
    rerender(<DeclarativePackWorkspace declaration={refreshingDeclaration} active initialInput={{ title: '后台新结果' }} onAction={vi.fn()} />);
    expect(screen.getByDisplayValue('用户编辑值')).toBeInTheDocument();
  });

  it('applies host-derived source records without replacing the picker control value', async () => {
    const sourceDeclaration: PackWorkspaceDeclaration = {
      schemaVersion: 1,
      views: [{
        id: 'sources', label: '来源', controls: [
          { kind: 'source-picker', id: 'picker', label: '材料文件', path: 'selectedFiles', accept: ['txt'], multiple: true },
          { kind: 'array', id: 'source-list', label: '来源清单', path: 'sources', minItems: 1, itemFields: [{ kind: 'text', id: 'source-path', label: '来源路径', path: 'path', required: true }] },
        ],
      }],
      actions: [{ id: 'run-sources', label: '运行来源任务', operation: 'run', viewId: 'sources' }],
    };
    const file = { path: '/tmp/source.txt', name: 'source.txt', type: 'text/plain', size: 1 };
    const onAction = vi.fn();
    render(<DeclarativePackWorkspace
      declaration={sourceDeclaration}
      active
      onAction={onAction}
      onChooseSources={vi.fn().mockResolvedValue({ selection: [file], sourceRecords: [{ path: file.path }] })}
    />);
    fireEvent.click(screen.getByRole('button', { name: '选择材料文件' }));
    await screen.findByDisplayValue('/tmp/source.txt');
    fireEvent.click(screen.getByRole('button', { name: '运行来源任务' }));
    await waitFor(() => expect(onAction).toHaveBeenCalledWith('run', { selectedFiles: [file], sources: [{ path: file.path }] }, 'run-sources'));
  });

  it('keeps delivery parameters scoped to the current action view', async () => {
    const scopedDeclaration: PackWorkspaceDeclaration = {
      schemaVersion: 1,
      views: [
        {
          id: 'ordinary', label: '普通交付', controls: [
            { kind: 'select', id: 'ordinary-mode', label: '普通模式', path: 'delivery.mode', options: [{ value: 'draft', label: '草稿' }] },
            { kind: 'select', id: 'ordinary-scope', label: '普通范围', path: 'delivery.scope', options: [{ value: 'redacted-summary', label: '脱敏' }, { value: 'sensitive-detail', label: '敏感' }] },
          ],
        },
        {
          id: 'sensitive', label: '敏感交付', controls: [
            { kind: 'select', id: 'sensitive-mode', label: '敏感模式', path: 'delivery.mode', options: [{ value: 'draft', label: '草稿' }] },
            { kind: 'select', id: 'sensitive-scope', label: '敏感范围', path: 'delivery.scope', options: [{ value: 'redacted-summary', label: '脱敏' }, { value: 'sensitive-detail', label: '敏感' }] },
            { kind: 'checkbox', id: 'detail-granted', label: '授权明细', path: 'delivery.sensitiveAuthorization.detailGranted' },
            { kind: 'checkbox', id: 'scope-granted', label: '授权范围', path: 'delivery.sensitiveAuthorization.scopeGranted' },
          ],
        },
      ],
      actions: [
        { id: 'deliver-ordinary', label: '生成普通成果', operation: 'deliver', viewId: 'ordinary' },
        { id: 'deliver-sensitive', label: '生成敏感成果', operation: 'deliver', viewId: 'sensitive' },
      ],
    };
    const onAction = vi.fn();
    render(<DeclarativePackWorkspace
      declaration={scopedDeclaration}
      active
      initialInput={{ delivery: { mode: 'draft', scope: 'redacted-summary', sensitiveAuthorization: { detailGranted: true, scopeGranted: true } } }}
      onAction={onAction}
    />);
    fireEvent.click(screen.getByRole('button', { name: '生成普通成果' }));
    await waitFor(() => expect(onAction).toHaveBeenCalledWith('deliver', {
      delivery: { mode: 'draft', scope: 'redacted-summary' },
    }, 'deliver-ordinary'));

    fireEvent.click(screen.getByRole('tab', { name: '敏感交付' }));
    fireEvent.change(screen.getByLabelText('敏感范围'), { target: { value: 'sensitive-detail' } });
    fireEvent.click(screen.getByRole('button', { name: '生成敏感成果' }));
    await waitFor(() => expect(onAction).toHaveBeenCalledWith('deliver', {
      delivery: { mode: 'draft', scope: 'sensitive-detail', sensitiveAuthorization: { detailGranted: true, scopeGranted: true } },
    }, 'deliver-sensitive'));
  });

  it('supports nested array add, edit and remove with immutable action input', async () => {
    const onAction = vi.fn();
    render(<DeclarativePackWorkspace
      declaration={declaration}
      active
      initialInput={initialInput}
      onAction={onAction}
      onChooseSources={vi.fn()}
    />);

    fireEvent.click(screen.getByRole('button', { name: '添加联系方式' }));
    const contacts = screen.getAllByLabelText('联系方式内容');
    fireEvent.change(contacts[1], { target: { value: '新联系方式' } });
    fireEvent.click(screen.getByRole('button', { name: '删除联系方式 1' }));
    fireEvent.click(screen.getByRole('button', { name: '添加当事人' }));
    fireEvent.change(screen.getAllByLabelText('当事人姓名')[1], { target: { value: '乙方' } });
    fireEvent.click(screen.getByRole('button', { name: '运行职业包' }));

    await waitFor(() => expect(onAction).toHaveBeenCalledTimes(1));
    expect(onAction.mock.calls[0][1].parties).toEqual([
      { name: '甲方', contacts: [{ value: '新联系方式' }] },
      { name: '乙方', contacts: [{}] },
    ]);
    expect(initialInput.parties[0].contacts).toEqual([{ value: '原联系方式' }]);
  });

  it('initializes a required unchecked checkbox as a real false value', async () => {
    const checkboxDeclaration: PackWorkspaceDeclaration = {
      schemaVersion: 1,
      views: [{ id: 'consent', label: '明确选择', controls: [
        { kind: 'checkbox', id: 'synthetic', label: '仅用于测试', path: 'synthetic', required: true },
        { kind: 'array', id: 'tags', label: '可选标签', path: 'tags', minItems: 0, itemFields: [{ kind: 'text', id: 'tag', label: '标签', path: '$' }] },
      ] }],
      actions: [{ id: 'run-consent', label: '运行选择', operation: 'run', viewId: 'consent' }],
    };
    const onAction = vi.fn();
    render(<DeclarativePackWorkspace declaration={checkboxDeclaration} active onAction={onAction} />);
    expect(screen.getByLabelText('仅用于测试')).not.toBeChecked();
    expect(screen.getByText('暂无条目')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '运行选择' }));
    await waitFor(() => expect(onAction).toHaveBeenCalledWith('run', { synthetic: false, tags: [] }, 'run-consent'));
  });

  it('preserves required scalar entries in nested arrays while pruning optional blanks', async () => {
    const nestedDeclaration: PackWorkspaceDeclaration = {
      schemaVersion: 1,
      views: [{
        id: 'activities', label: '活动', controls: [{
          kind: 'array', id: 'activities', label: '处理活动', path: 'activities', minItems: 1,
          itemFields: [
            { kind: 'text', id: 'activity-id', label: '活动 ID', path: 'id', required: true },
            { kind: 'text', id: 'optional-period', label: '可选期限', path: 'retention.period' },
            { kind: 'select', id: 'general-status', label: '同意状态', path: 'consent.general.status', required: true, options: [{ value: 'obtained', label: '已取得' }] },
            { kind: 'array', id: 'general-evidence', label: '同意证据', path: 'consent.general.evidenceIds', minItems: 0, itemFields: [{ kind: 'text', id: 'evidence-id', label: '证据 ID', path: '$', required: true }] },
          ],
        }],
      }],
      actions: [{ id: 'run-activities', label: '运行活动', operation: 'run', viewId: 'activities' }],
    };
    const onAction = vi.fn();
    render(<DeclarativePackWorkspace
      declaration={nestedDeclaration}
      active
      initialInput={{ activities: [{ id: 'ACT-1', retention: { period: '' }, consent: { general: { status: 'obtained', evidenceIds: ['EV-1'] } } }] }}
      onAction={onAction}
    />);
    act(() => {
      fireEvent.change(screen.getByLabelText('证据 ID'), { target: { value: 'EV-2' } });
      fireEvent.change(screen.getByLabelText('活动 ID'), { target: { value: 'ACT-2' } });
    });
    fireEvent.click(screen.getByRole('button', { name: '运行活动' }));
    await waitFor(() => expect(onAction).toHaveBeenCalledWith('run', {
      activities: [{ id: 'ACT-2', consent: { general: { status: 'obtained', evidenceIds: ['EV-2'] } } }],
    }, 'run-activities'));
  });

  it('edits structured JSON on blur and blocks invalid drafts instead of executing stale input', async () => {
    const jsonDeclaration: PackWorkspaceDeclaration = {
      schemaVersion: 1,
      views: [{ id: 'json', label: '结构化输入', controls: [{ kind: 'json', id: 'payroll-json', label: '结构化薪酬', path: 'payroll', required: true }] }],
      actions: [{ id: 'run-json', label: '运行 JSON 任务', operation: 'run', viewId: 'json' }],
    };
    const onAction = vi.fn();
    render(<DeclarativePackWorkspace declaration={jsonDeclaration} active initialInput={{ payroll: { amount: '1' } }} onAction={onAction} />);
    const editor = screen.getByLabelText('结构化薪酬');
    expect(editor).toHaveProperty('value', '{\n  "amount": "1"\n}');
    fireEvent.change(editor, { target: { value: '{"amount":"2","rows":[true]}' } });
    fireEvent.blur(editor);
    fireEvent.click(screen.getByRole('button', { name: '运行 JSON 任务' }));
    await waitFor(() => expect(onAction).toHaveBeenCalledTimes(1));
    expect(onAction.mock.calls[0][1]).toEqual({ payroll: { amount: '2', rows: [true] } });
    await waitFor(() => expect(screen.getByRole('button', { name: '运行 JSON 任务' })).toBeEnabled());

    fireEvent.change(editor, { target: { value: '{broken' } });
    fireEvent.blur(editor);
    expect(screen.getByText('结构化薪酬必须是完整有效的 JSON')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '运行 JSON 任务' }));
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(screen.getByText('请先修正 JSON 输入：结构化薪酬必须是完整有效的 JSON')).toBeInTheDocument();

    fireEvent.change(editor, { target: { value: '' } });
    fireEvent.blur(editor);
    expect(screen.getByText('结构化薪酬不能为空')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '运行 JSON 任务' }));
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it('keeps JSON errors isolated by absolute array row path until each invalid row is fixed', async () => {
    const rowsDeclaration: PackWorkspaceDeclaration = {
      schemaVersion: 1,
      views: [{ id: 'rows', label: '逐行映射', controls: [{
        kind: 'array', id: 'mapping-rows', label: '映射行', path: 'rows', minItems: 2, maxItems: 2,
        itemFields: [{ kind: 'json', id: 'shared-mapping-id', label: '映射', path: 'mapping', required: true }],
      }] }],
      actions: [{ id: 'run-rows', label: '执行逐行映射', operation: 'run', viewId: 'rows' }],
    };
    const onAction = vi.fn();
    render(<DeclarativePackWorkspace
      declaration={rowsDeclaration}
      active
      initialInput={{ rows: [{ mapping: { amount: '1' } }, { mapping: { amount: '2' } }] }}
      onAction={onAction}
    />);
    let editors = screen.getAllByLabelText('映射');
    fireEvent.change(editors[0], { target: { value: '{broken-first' } });
    fireEvent.blur(editors[0]);
    fireEvent.change(editors[1], { target: { value: '{broken-second' } });
    fireEvent.blur(editors[1]);
    const errorIds = editors.map((editor) => editor.getAttribute('aria-describedby'));
    expect(errorIds[0]).toBeTruthy();
    expect(new Set(errorIds).size).toBe(2);

    fireEvent.change(editors[1], { target: { value: '{"amount":"22"}' } });
    fireEvent.blur(editors[1]);
    editors = screen.getAllByLabelText('映射');
    expect(editors[0]).toHaveAttribute('aria-invalid', 'true');
    expect(editors[1]).toHaveAttribute('aria-invalid', 'false');
    fireEvent.click(screen.getByRole('button', { name: '执行逐行映射' }));
    expect(onAction).not.toHaveBeenCalled();
    expect(screen.getByText('请先修正 JSON 输入：映射必须是完整有效的 JSON')).toBeInTheDocument();

    fireEvent.change(editors[0], { target: { value: '{"amount":"11"}' } });
    fireEvent.blur(editors[0]);
    fireEvent.click(screen.getByRole('button', { name: '执行逐行映射' }));
    await waitFor(() => expect(onAction).toHaveBeenCalledWith('run', {
      rows: [{ mapping: { amount: '11' } }, { mapping: { amount: '22' } }],
    }, 'run-rows'));
  });

  it('does not let a required JSON control in another view block the current action', async () => {
    const views: PackWorkspaceDeclaration = {
      schemaVersion: 1,
      views: [
        { id: 'run', label: '新业务', controls: [{ kind: 'text', id: 'run-title', label: '业务标题', path: 'title', required: true }] },
        { id: 'review', label: '人工复核', controls: [{ kind: 'json', id: 'review-json', label: '复核决定', path: 'decisions', required: true }] },
      ],
      actions: [
        { id: 'run-action', label: '启动新业务', operation: 'run', viewId: 'run' },
        { id: 'review-action', label: '提交复核', operation: 'review', viewId: 'review' },
      ],
    };
    const onAction = vi.fn();
    render(<DeclarativePackWorkspace declaration={views} active initialInput={{ title: '完整业务输入' }} onAction={onAction} />);
    fireEvent.click(screen.getByRole('tab', { name: '人工复核' }));
    expect(screen.getByText('复核决定不能为空')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: '新业务' }));
    fireEvent.click(screen.getByRole('button', { name: '启动新业务' }));
    await waitFor(() => expect(onAction).toHaveBeenCalledWith('run', { title: '完整业务输入' }, 'run-action'));
    expect(screen.queryByText(/请先修正 JSON 输入/)).not.toBeInTheDocument();
  });

  it('keeps history and delivered artifacts visible while all writes are disabled when inactive', () => {
    const onAction = vi.fn();
    const onChooseSources = vi.fn();
    render(<DeclarativePackWorkspace
      declaration={declaration}
      active={false}
      initialInput={initialInput}
      result={result}
      onAction={onAction}
      onChooseSources={onChooseSources}
    />);

    expect(screen.getByText('历史只读')).toBeInTheDocument();
    expect(screen.getByLabelText('案件标题')).toBeDisabled();
    expect(screen.getByRole('button', { name: '选择证据文件' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '添加当事人' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '添加支出明细行' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '运行职业包' })).toBeDisabled();
    expect(screen.getByText('需复核合同')).toBeInTheDocument();
    expect(screen.getByText('证据是否完整？')).toBeInTheDocument();
    expect(screen.getAllByText('/tmp/起诉状.docx').length).toBeGreaterThan(0);
    expect(screen.getByText('宿主已生成文件 · 可查看')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '运行职业包' }));
    fireEvent.click(screen.getByRole('button', { name: '选择证据文件' }));
    expect(onAction).not.toHaveBeenCalled();
    expect(onChooseSources).not.toHaveBeenCalled();
  });

  it('unwraps host artifact envelopes and never presents them as ungenerated plans', () => {
    const artifactDeclaration: PackWorkspaceDeclaration = {
      schemaVersion: 1,
      views: [{
        id: 'artifacts', label: '真实文件',
        controls: [{ kind: 'artifact-list', id: 'artifact', label: '真实文件', path: 'output.document' }],
      }],
      actions: [],
    };
    render(<DeclarativePackWorkspace
      declaration={artifactDeclaration}
      active
      result={{ outputs: { document: { artifact: { path: '/tmp/财管底稿.docx', name: '财管底稿.docx', kind: 'explanation', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', size: 1, sha256: 'a'.repeat(64) } } } }}
      onAction={vi.fn()}
    />);
    expect(screen.getByText('宿主已生成文件 · 可查看')).toBeInTheDocument();
    expect(screen.queryByText('待生成计划 · 尚未交付')).not.toBeInTheDocument();
  });

  it('renders result-table and result collections from task.result.outputs without reading input', async () => {
    const outputDeclaration: PackWorkspaceDeclaration = {
      schemaVersion: 1,
      views: [{
        id: 'results', label: '实际任务结果',
        controls: [
          {
            kind: 'result-table', id: 'result-rows', label: '只读结果行', path: 'output.result.rows',
            columns: [{ key: 'name', label: '名称', path: 'name' }, { key: 'amount', label: '金额', path: 'amount' }],
          },
          {
            kind: 'result-table', id: 'explicit-output-rows', label: '指定输出键结果', path: 'completed.result.directRows',
            columns: [{ key: 'name', label: '直接名称', path: 'name' }],
          },
          { kind: 'review-list', id: 'output-reviews', label: '输出复核', path: 'review.issues' },
          { kind: 'artifact-list', id: 'planned-artifacts', label: '待生成计划', path: 'artifactRequests' },
          { kind: 'artifact-list', id: 'generated-artifacts', label: '宿主生成文件', path: 'result.artifacts' },
          { kind: 'artifact-list', id: 'published-artifacts', label: '发布回执文件', path: 'output.published.artifacts' },
          { kind: 'artifact-list', id: 'nested-publication-artifacts', label: '嵌套发布历史文件', path: 'recorded.publication.artifacts' },
          { kind: 'artifact-list', id: 'archive-delivery-history', label: '律师交付历史', path: 'result.deliveries' },
        ],
      }],
      actions: [],
    };
    const onOpenArtifact = vi.fn();
    render(<DeclarativePackWorkspace
      declaration={outputDeclaration}
      active
      initialInput={{
        output: { result: { rows: [{ name: '不应读取的输入行', amount: 0 }] } },
        review: { issues: ['不应读取的输入复核'] },
        artifactRequests: [{ name: '输入计划.docx' }],
      }}
      result={{
        schemaVersion: 1,
        executionId: 'run-results',
        input: { review: { issues: ['task.input 也不能读取'] } },
        outputs: {
          completed: {
            result: {
              rows: [{ name: '实际输出行', amount: 88.5 }],
              directRows: [{ name: '指定输出键行' }],
              artifacts: [{ name: '已生成.pdf', path: '/tmp/generated.pdf', type: 'application/pdf', size: 12 }],
              deliveries: [{
                published: true,
                archive: { name: '律师历史交付.zip', path: '/tmp/legal-delivery.zip', type: 'application/zip', size: 66, sha256: 'c'.repeat(64) },
              }],
            },
            review: { issues: ['实际输出复核'] },
            artifactRequests: [{ name: '仅计划.docx', path: '/tmp/not-delivered.docx', format: 'docx', status: 'HOST_REQUIRED' }],
          },
          published: {
            published: true,
            generationId: 'generation-1',
            artifacts: [{ name: '已发布.zip', path: '/tmp/published.zip', type: 'application/zip', size: 64, sha256: 'a'.repeat(64) }],
          },
          recorded: {
            publication: {
              published: true,
              generationId: 'generation-1',
              artifacts: [{ name: '嵌套已发布.zip', path: '/tmp/nested-published.zip', type: 'application/zip', size: 65, sha256: 'b'.repeat(64) }],
            },
          },
        },
      }}
      onAction={vi.fn()}
      onOpenArtifact={onOpenArtifact}
    />);

    expect(screen.getByRole('table', { name: '只读结果行' })).toBeInTheDocument();
    expect(screen.getByText('实际输出行')).toBeInTheDocument();
    expect(screen.getByText('指定输出键行')).toBeInTheDocument();
    expect(screen.getByText('88.5')).toBeInTheDocument();
    expect(screen.getByText('实际输出复核')).toBeInTheDocument();
    expect(screen.queryByText('不应读取的输入行')).toBeNull();
    expect(screen.queryByText('不应读取的输入复核')).toBeNull();
    expect(screen.queryByText('task.input 也不能读取')).toBeNull();
    expect(screen.queryByRole('button', { name: '添加只读结果行行' })).toBeNull();
    expect(screen.queryByRole('textbox', { name: /只读结果行/ })).toBeNull();

    expect(screen.getAllByText('仅计划.docx').length).toBeGreaterThan(0);
    expect(screen.getByText('待生成计划 · 尚未交付')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '打开文件 · 仅计划.docx' })).toBeNull();
    expect(screen.getByText('宿主已生成文件 · 可查看')).toBeInTheDocument();
    expect(screen.getAllByText('已交付文件 · 发布回执已确认')).toHaveLength(3);

    fireEvent.click(screen.getByRole('button', { name: '打开文件 · 已发布.zip' }));
    await waitFor(() => expect(onOpenArtifact).toHaveBeenCalledWith('/tmp/published.zip'));
    fireEvent.click(screen.getByRole('button', { name: '打开文件 · 嵌套已发布.zip' }));
    await waitFor(() => expect(onOpenArtifact).toHaveBeenCalledWith('/tmp/nested-published.zip'));
    fireEvent.click(screen.getByRole('button', { name: '打开文件 · 律师历史交付.zip' }));
    await waitFor(() => expect(onOpenArtifact).toHaveBeenCalledWith('/tmp/legal-delivery.zip'));
  });

  it('blocks an illegal schema instead of rendering actions or executing event functions', () => {
    const eventFunction = vi.fn();
    const invalid = {
      ...declaration,
      views: [{
        ...declaration.views[0],
        controls: [{
          kind: 'text', id: 'unsafe', label: '<script>alert(1)</script>', path: 'safe.title', onClick: eventFunction,
        }],
      }],
    } as unknown as PackWorkspaceDeclaration;
    const onAction = vi.fn();
    render(<DeclarativePackWorkspace declaration={invalid} active initialInput={{}} onAction={onAction} />);

    expect(screen.getByTestId('pack-workspace-invalid')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '运行职业包' })).toBeNull();
    expect(eventFunction).not.toHaveBeenCalled();
    expect(onAction).not.toHaveBeenCalled();
  });

  it('passes each declared operation and action ID to onAction', async () => {
    const onAction = vi.fn();
    const operations = ['run', 'revise', 'review', 'deliver'] as const;
    const actionDeclaration: PackWorkspaceDeclaration = {
      ...declaration,
      actions: operations.map((operation) => ({ id: `${operation}-task`, label: `${operation}操作`, operation, viewId: 'intake' })),
    };
    render(<DeclarativePackWorkspace declaration={actionDeclaration} active initialInput={initialInput} onAction={onAction} />);

    for (const [index, operation] of operations.entries()) {
      fireEvent.click(screen.getByRole('button', { name: `${operation}操作` }));
      await waitFor(() => expect(onAction).toHaveBeenCalledTimes(index + 1));
      expect(onAction.mock.calls[index][0]).toBe(operation);
      expect(onAction.mock.calls[index][2]).toBe(`${operation}-task`);
    }
  });

  it('validates required values and minItems before execution while accepting a required false checkbox and zero', async () => {
    const requiredDeclaration: PackWorkspaceDeclaration = {
      schemaVersion: 1,
      views: [{
        id: 'required', label: '必填验证',
        controls: [
          { kind: 'text', id: 'required-text', label: '必填文本', path: 'text', required: true },
          { kind: 'number', id: 'required-number', label: '必填数字', path: 'count', required: true },
          {
            kind: 'select', id: 'required-select', label: '必填选择', path: 'mode', required: true,
            options: [{ value: 'a', label: '方案 A' }],
          },
          { kind: 'checkbox', id: 'required-checkbox', label: '布尔确认', path: 'confirmed', required: true },
          {
            kind: 'array', id: 'required-array', label: '标识列表', path: 'ids', minItems: 1,
            itemFields: [{ kind: 'text', id: 'root-item', label: '标识内容', path: '$', required: true }],
          },
        ],
      }],
      actions: [{ id: 'run-required', label: '执行必填任务', operation: 'run', viewId: 'required' }],
    };
    const onAction = vi.fn();
    render(<DeclarativePackWorkspace
      declaration={requiredDeclaration}
      active
      initialInput={{ text: ' ', count: '', mode: '', confirmed: false, ids: [] }}
      onAction={onAction}
    />);

    fireEvent.click(screen.getByRole('button', { name: '执行必填任务' }));
    expect(onAction).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('必填文本不能为空');

    fireEvent.change(screen.getByLabelText('必填文本'), { target: { value: '已填写' } });
    fireEvent.change(screen.getByLabelText('必填数字'), { target: { value: '0' } });
    fireEvent.change(screen.getByLabelText('必填选择'), { target: { value: 'a' } });
    fireEvent.click(screen.getByRole('button', { name: '执行必填任务' }));
    expect(onAction).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('标识列表至少需要 1 项');

    fireEvent.change(screen.getByLabelText('标识内容'), { target: { value: 'ID-1' } });
    fireEvent.click(screen.getByRole('button', { name: '执行必填任务' }));

    await waitFor(() => expect(onAction).toHaveBeenCalledOnce());
    expect(onAction.mock.calls[0][1]).toEqual({
      text: '已填写', count: 0, mode: 'a', confirmed: false, ids: ['ID-1'],
    });
  });

  it('supports roving keyboard tabs with complete tab and panel associations', () => {
    const tabbedDeclaration: PackWorkspaceDeclaration = {
      schemaVersion: 1,
      views: [
        { id: 'one', label: '视图一', controls: [{ kind: 'text', id: 'one-value', label: '第一值', path: 'one' }] },
        { id: 'two', label: '视图二', controls: [{ kind: 'text', id: 'two-value', label: '第二值', path: 'two' }] },
        { id: 'three', label: '视图三', controls: [{ kind: 'text', id: 'three-value', label: '第三值', path: 'three' }] },
      ],
      actions: [],
    };
    render(<DeclarativePackWorkspace declaration={tabbedDeclaration} active onAction={vi.fn()} />);
    const first = screen.getByRole('tab', { name: '视图一' });
    const second = screen.getByRole('tab', { name: '视图二' });
    const third = screen.getByRole('tab', { name: '视图三' });
    expect(first).toHaveAttribute('tabindex', '0');
    expect(second).toHaveAttribute('tabindex', '-1');
    expect(third).toHaveAttribute('tabindex', '-1');
    let panel = screen.getByRole('tabpanel', { name: '视图一' });
    expect(first.getAttribute('aria-controls')).toBe(panel.id);
    expect(panel.getAttribute('aria-labelledby')).toBe(first.id);

    fireEvent.keyDown(first, { key: 'ArrowRight' });
    expect(second).toHaveFocus();
    expect(second).toHaveAttribute('aria-selected', 'true');
    expect(first).toHaveAttribute('tabindex', '-1');
    expect(second).toHaveAttribute('tabindex', '0');
    panel = screen.getByRole('tabpanel', { name: '视图二' });
    expect(second.getAttribute('aria-controls')).toBe(panel.id);
    expect(panel.getAttribute('aria-labelledby')).toBe(second.id);

    fireEvent.keyDown(second, { key: 'End' });
    expect(third).toHaveFocus();
    expect(third).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(third, { key: 'ArrowRight' });
    expect(first).toHaveFocus();
    expect(first).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(first, { key: 'ArrowLeft' });
    expect(third).toHaveFocus();
    fireEvent.keyDown(third, { key: 'Home' });
    expect(first).toHaveFocus();
    expect(first).toHaveAttribute('aria-selected', 'true');
  });

  it('checks the whole form without starting a task and honors host-only view navigation', async () => {
    const onAction = vi.fn();
    const formDeclaration: PackWorkspaceDeclaration = {
      schemaVersion: 1,
      views: [
        { id: 'first', label: '受理输入', controls: [
          { kind: 'text', id: 'required-name', label: '案件名称', path: 'name', required: true },
          { kind: 'number', id: 'required-revision', label: '修订号', path: 'revision', required: true },
        ] },
        { id: 'second', label: '复核视图', controls: [] },
      ],
      actions: [{ id: 'run-form', label: '启动完整任务', operation: 'run', viewId: 'first' }],
    };
    render(<DeclarativePackWorkspace declaration={formDeclaration} active initialInput={{ name: '', revision: '' }} onAction={onAction} />);
    fireEvent.click(screen.getByRole('button', { name: '检查表单' }));
    expect(onAction).not.toHaveBeenCalled();
    expect(screen.getByTestId('pack-form-preflight')).toHaveTextContent('案件名称不能为空');
    expect(screen.getByTestId('pack-form-preflight')).toHaveTextContent('修订号不能为空');

    fireEvent.change(screen.getByLabelText('案件名称'), { target: { value: '设备争议' } });
    fireEvent.change(screen.getByLabelText('修订号'), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: '检查表单' }));
    expect(screen.getByTestId('pack-form-preflight')).toHaveTextContent('表单声明检查通过');
    expect(onAction).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '启动完整任务' }));
    await waitFor(() => expect(onAction).toHaveBeenCalledOnce());

    render(<DeclarativePackWorkspace declaration={formDeclaration} active requestedViewId="second" onAction={onAction} />);
    expect(screen.getByRole('tabpanel', { name: '复核视图' })).toBeInTheDocument();
    expect(onAction).toHaveBeenCalledOnce();
  });

  it('rejects restored top-level and nested arrays above maxItems without truncating them', async () => {
    const limitedDeclaration: PackWorkspaceDeclaration = {
      schemaVersion: 1,
      views: [{ id: 'limited', label: '受限数组', controls: [{
        kind: 'array', id: 'limited-groups', label: '分组', path: 'groups', maxItems: 1,
        itemFields: [{
          kind: 'array', id: 'limited-members', label: '成员', path: 'members', maxItems: 1,
          itemFields: [{ kind: 'text', id: 'member-name', label: '姓名', path: 'name' }],
        }],
      }] }],
      actions: [{ id: 'run-limited', label: '执行受限任务', operation: 'run', viewId: 'limited' }],
    };
    const onAction = vi.fn();
    render(<DeclarativePackWorkspace
      declaration={limitedDeclaration}
      active
      initialInput={{ groups: [
        { members: [{ name: '甲' }, { name: '乙' }] },
        { members: [{ name: '丙' }] },
      ] }}
      onAction={onAction}
    />);
    expect(screen.getAllByLabelText('姓名')).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: '检查表单' }));
    const preflight = screen.getByTestId('pack-form-preflight');
    expect(preflight).toHaveTextContent('分组最多允许 1 项，当前 2 项');
    expect(preflight).toHaveTextContent('分组 1 / 成员最多允许 1 项，当前 2 项');
    expect(onAction).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: '执行受限任务' }));
    expect(onAction).not.toHaveBeenCalled();
    expect(screen.getByText('请先完善输入：分组最多允许 1 项，当前 2 项 等 2 项')).toBeInTheDocument();
  });

  it('keeps scalar $ array items as scalars when adding and editing entries', async () => {
    const scalarDeclaration: PackWorkspaceDeclaration = {
      schemaVersion: 1,
      views: [{
        id: 'scalar', label: '标量数组',
        controls: [{
          kind: 'array', id: 'scalar-array', label: '标量列表', path: 'values', minItems: 1,
          itemFields: [{ kind: 'text', id: 'scalar-value', label: '标量值', path: '$', required: true }],
        }],
      }],
      actions: [{ id: 'run-scalar', label: '执行标量任务', operation: 'run', viewId: 'scalar' }],
    };
    const onAction = vi.fn();
    render(<DeclarativePackWorkspace declaration={scalarDeclaration} active initialInput={{ values: ['旧值'] }} onAction={onAction} />);

    expect(screen.getByLabelText('标量值')).toHaveValue('旧值');
    fireEvent.click(screen.getByRole('button', { name: '添加标量列表' }));
    fireEvent.change(screen.getAllByLabelText('标量值')[1], { target: { value: '新值' } });
    fireEvent.click(screen.getByRole('button', { name: '执行标量任务' }));

    await waitFor(() => expect(onAction).toHaveBeenCalledOnce());
    expect(onAction.mock.calls[0][1]).toEqual({ values: ['旧值', '新值'] });
    expect(onAction.mock.calls[0][1].values[0]).not.toHaveProperty('$');
  });

  it('reads legacy latest and controlled checkpoint result fields as read-only values with distinct empty states', async () => {
    const legacyDeclaration: PackWorkspaceDeclaration = {
      schemaVersion: 1,
      views: [{
        id: 'legacy-results', label: '旧声明结果',
        controls: [
          { kind: 'text', id: 'ordinary-title', label: '普通标题', path: 'title' },
          {
            kind: 'table', id: 'legacy-rows', label: '旧声明结果行', path: 'latest.result.rows',
            columns: [{ key: 'name', label: '名称', path: 'name' }],
          },
          { kind: 'text', id: 'legacy-report', label: '旧声明报告', path: 'latest.report.content' },
          {
            kind: 'table', id: 'checkpoint-plans', label: '受控交付计划', path: 'checkpoint.deliveryPreparations',
            columns: [{ key: 'generation', label: '批次', path: 'generationId' }],
          },
          { kind: 'artifact-list', id: 'checkpoint-files', label: '受控历史成果', path: 'checkpoint.publications' },
          { kind: 'review-list', id: 'empty-result', label: '真实空结果', path: 'output.result.empty' },
          { kind: 'review-list', id: 'not-applicable-result', label: '不适用结果', path: 'output.result.notApplicable' },
          { kind: 'review-list', id: 'not-generated-result', label: '未生成结果', path: 'output.result.notGenerated' },
        ],
      }],
      actions: [{ id: 'run-legacy', label: '执行旧声明任务', operation: 'run', viewId: 'legacy-results' }],
    };
    const onAction = vi.fn();
    render(<DeclarativePackWorkspace
      declaration={legacyDeclaration}
      active
      initialInput={{ title: '普通输入' }}
      result={{
        outputs: {
          review: {
            result: { rows: [{ name: '真实旧声明行' }], empty: [], notApplicable: null },
            report: { content: '真实旧声明报告' },
          },
          reconciled: {
            result: {
              deliveryPreparations: [{ generationId: 'GEN-CONTROLLED-1' }],
              publications: [{ name: '历史成果.zip', path: '/tmp/history.zip', type: 'application/zip', size: 64 }],
            },
          },
        },
      }}
      onAction={onAction}
    />);

    expect(screen.getByText('真实旧声明行')).toBeInTheDocument();
    expect(screen.getByText('真实旧声明报告')).toBeInTheDocument();
    expect(screen.getByText('GEN-CONTROLLED-1')).toBeInTheDocument();
    expect(screen.getAllByText('历史成果.zip').length).toBeGreaterThan(0);
    expect(screen.queryByRole('textbox', { name: '旧声明报告' })).toBeNull();
    expect(screen.queryByRole('button', { name: '添加旧声明结果行行' })).toBeNull();
    expect(screen.queryByRole('button', { name: '添加受控交付计划行' })).toBeNull();

    const section = (label: string) => screen.getByText(label, { selector: 'h4' }).closest('section');
    expect(section('真实空结果')).toHaveAttribute('data-result-state', 'empty');
    expect(section('真实空结果')).toHaveTextContent('结果为空');
    expect(section('不适用结果')).toHaveAttribute('data-result-state', 'not-applicable');
    expect(section('不适用结果')).toHaveTextContent('不适用');
    expect(section('未生成结果')).toHaveAttribute('data-result-state', 'not-generated');
    expect(section('未生成结果')).toHaveTextContent('尚未生成');

    fireEvent.click(screen.getByRole('button', { name: '执行旧声明任务' }));
    await waitFor(() => expect(onAction).toHaveBeenCalledOnce());
    expect(onAction.mock.calls[0][1]).toEqual({ title: '普通输入' });
  });

  it('prefers the explicit result envelope and never exposes nested checkpoints', () => {
    const envelopeDeclaration: PackWorkspaceDeclaration = {
      schemaVersion: 1,
      views: [{
        id: 'envelope-results', label: '显式结果',
        controls: [
          {
            kind: 'result-table', id: 'envelope-rows', label: '当前结果行', path: 'output.result.rows',
            columns: [{ key: 'name', label: '名称', path: 'name' }],
          },
          { kind: 'review-list', id: 'envelope-issues', label: '当前复核', path: 'output.issues' },
          { kind: 'qa', id: 'legacy-only', label: '当前缺失字段', path: 'output.result.legacyOnly' },
          { kind: 'artifact-list', id: 'envelope-publications', label: '当前发布成果', path: 'checkpoint.publications' },
          { kind: 'qa', id: 'nested-checkpoint', label: '嵌套检查点', path: 'output.result.checkpoint.secret' },
        ],
      }],
      actions: [],
    };
    render(<DeclarativePackWorkspace
      declaration={envelopeDeclaration}
      active
      initialInput={{}}
      result={{ outputs: {
        older: { result: { rows: [{ name: '旧结果行' }], issues: ['旧复核事项'], legacyOnly: '旧字段不得回退' } },
        current: { output: {
          schemaVersion: 1,
          revision: 7,
          issues: ['当前复核事项'],
          publications: [{
            published: true, externalSubmission: false, generationId: 'gen-current', lineageId: 'lineage-current', revision: 7,
            artifacts: [{ name: '当前成果.zip', path: '/tmp/current.zip', type: 'application/zip', size: 64, sha256: 'a'.repeat(64) }],
          }],
          result: {
            rows: [{ name: '显式当前行' }],
            issues: ['不应覆盖顶层的旧嵌套事项'],
            publications: [],
            checkpoint: { secret: '嵌套敏感内容不得读取' },
          },
        } },
      } }}
      onAction={vi.fn()}
    />);

    expect(screen.getByText('显式当前行')).toBeInTheDocument();
    expect(screen.getByText('当前复核事项')).toBeInTheDocument();
    expect(screen.getAllByText('当前成果.zip').length).toBeGreaterThan(0);
    expect(screen.getByText('已交付文件 · 发布回执已确认')).toBeInTheDocument();
    expect(screen.queryByText('旧结果行')).toBeNull();
    expect(screen.queryByText('旧复核事项')).toBeNull();
    expect(screen.queryByText('旧字段不得回退')).toBeNull();
    expect(screen.getByText('当前缺失字段').closest('section')).toHaveAttribute('data-result-state', 'not-generated');
    expect(screen.queryByText('不应覆盖顶层的旧嵌套事项')).toBeNull();
    expect(screen.queryByText(/嵌套敏感内容/)).toBeNull();
    expect(screen.getByText('嵌套检查点').closest('section')).toHaveAttribute('data-result-state', 'not-generated');
  });

  it('honors an explicit preflight output key before its nested public envelope', () => {
    const preflightDeclaration: PackWorkspaceDeclaration = {
      schemaVersion: 1,
      views: [{
        id: 'preflight-results', label: '预检结果',
        controls: [
          { kind: 'qa', id: 'preflight-summary', label: '预检摘要', path: 'output.preflight.result.reviewSummary' },
          { kind: 'qa', id: 'preflight-notice', label: '预检边界', path: 'output.preflight.preflightNotice' },
        ],
      }],
      actions: [],
    };
    render(<DeclarativePackWorkspace
      declaration={preflightDeclaration}
      active
      initialInput={{}}
      result={{ outputs: { preflight: {
        schemaVersion: 1, currentStep: 'preflight', preflightNotice: '预检边界说明',
        result: { reviewSummary: { pendingCount: 2 }, preflightOnly: true },
      } } }}
      onAction={vi.fn()}
    />);
    expect(screen.getByText('预检摘要').closest('section')).toHaveTextContent('pendingCount');
    expect(screen.getByText('预检摘要').closest('section')).toHaveTextContent('2');
    expect(screen.getByText('预检边界说明')).toBeInTheDocument();
    expect(screen.queryByText('尚未生成')).toBeNull();
  });

  it('does not dump a sensitive checkpoint in the generic result details', () => {
    const inputOnlyDeclaration: PackWorkspaceDeclaration = {
      schemaVersion: 1,
      views: [{ id: 'input-only', label: '仅输入', controls: [{ kind: 'text', id: 'input-title', label: '输入标题', path: 'title' }] }],
      actions: [],
    };
    render(<DeclarativePackWorkspace
      declaration={inputOnlyDeclaration}
      active
      initialInput={{}}
      result={{
        outputs: { public: { summary: '可公开摘要', checkpoint: { secret: '嵌套敏感检查点' } } },
        checkpoint: { secret: '完整敏感检查点' },
      }}
      onAction={vi.fn()}
    />);

    expect(screen.getByTestId('pack-workspace-result')).toHaveTextContent('可公开摘要');
    expect(screen.getByTestId('pack-workspace-result')).not.toHaveTextContent('敏感检查点');
  });
});
