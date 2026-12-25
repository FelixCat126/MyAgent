import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { FINANCE_CN_EXECUTIONS } from '../executions';
import { FINANCE_CN_PACK_MANIFEST, FINANCE_CN_ROLE_PACK } from '../manifest';
import { FINANCE_CN_WORKSPACE } from '../workspace';

const root = path.dirname(fileURLToPath(new URL('../package.json', import.meta.url)));

function workspaceView(id: string) {
  const view = FINANCE_CN_WORKSPACE.views.find((candidate) => candidate.id === id);
  if (!view) throw new Error(`Missing workspace view: ${id}`);
  return view;
}

describe('finance-cn professional bundle manifest', () => {
  it('uses the copied role definition and declares all required workspace areas', () => {
    expect(FINANCE_CN_PACK_MANIFEST.packId).toBe('finance-cn');
    expect(FINANCE_CN_PACK_MANIFEST.rolePack).toEqual(FINANCE_CN_ROLE_PACK);
    expect(FINANCE_CN_ROLE_PACK.id).toBe(FINANCE_CN_PACK_MANIFEST.packId);
    expect(FINANCE_CN_ROLE_PACK.version).toBe(FINANCE_CN_PACK_MANIFEST.version);
    expect(FINANCE_CN_PACK_MANIFEST.workspace.views.map((view) => view.id)).toEqual([
      'source-configuration', 'opening-carryforward', 'accounting-close', 'reconciliation-results', 'human-review', 'manual-revision',
      'source-revision', 'pending-resolution', 'sensitive-delivery', 'financial-workbench', 'journal-audit', 'journal-audit-delivery', 'delivery-history',
    ]);
    expect(FINANCE_CN_PACK_MANIFEST.workspace.actions.map((action) => action.operation)).toEqual(['run', 'run', 'run', 'review', 'revise', 'revise', 'revise', 'revise', 'deliver', 'deliver', 'run', 'deliver']);
    expect(FINANCE_CN_PACK_MANIFEST.workspace.actions.map((action) => action.id)).toEqual([
      'finance-preflight-action', 'run-financial-workbench', 'run-reconciliation', 'submit-review', 'create-revision', 'create-close-revision',
      'create-pending-revision', 'create-source-revision', 'deliver-results', 'deliver-sensitive-results', 'audit-journal-entries', 'deliver-journal-audit',
    ]);
    expect(FINANCE_CN_PACK_MANIFEST.workspace.actions.find((action) => action.id === 'finance-preflight-action')?.executionId).toBe('finance-preflight');
    expect(FINANCE_CN_PACK_MANIFEST.workspace.actions.find((action) => action.id === 'run-reconciliation')?.executionId).toBe('finance-run');
    for (const id of ['create-revision', 'create-close-revision', 'create-pending-revision']) {
      expect(FINANCE_CN_PACK_MANIFEST.workspace.actions.find((action) => action.id === id)?.executionId).toBe('finance-revise');
    }
    expect(FINANCE_CN_PACK_MANIFEST.workspace.actions.find((action) => action.id === 'create-source-revision')?.executionId)
      .toBe('finance-revise-sources');
  });

  it('writes workspace and executions from their typed declarations without changing execution IDs', () => {
    expect(FINANCE_CN_PACK_MANIFEST.workspace).toEqual(FINANCE_CN_WORKSPACE);
    expect(FINANCE_CN_PACK_MANIFEST.executions).toEqual(FINANCE_CN_EXECUTIONS);
    expect(FINANCE_CN_PACK_MANIFEST.executions.map((execution) => execution.id)).toEqual([
      'finance-preflight-identify-sources', 'finance-preflight', 'finance-workbench-preflight', 'finance-run', 'finance-revise', 'finance-revise-sources', 'finance-review', 'finance-deliver', 'finance-deliver-sensitive',
      'finance-journal-audit', 'finance-journal-audit-deliver',
      'finance-tax-preflight', 'finance-tax-run', 'finance-tax-revise', 'finance-tax-review', 'finance-tax-deliver',
      'finance-tax-cit-adjustment', 'finance-tax-vat-calc', 'finance-tax-iit-optimize', 'finance-tax-golden-radar', 'finance-cfo-advisory', 'finance-workbench-direct',
      'finance-consolidation', 'finance-tax-filing-map', 'finance-variance-bridge',
      'finance-deferred-tax-etr', 'finance-benford-audit', 'finance-cashflow-mus',
    ]);
  });

  it('uses multi-file selection and row-level workbook reuse for structured sources', () => {
    expect(FINANCE_CN_PACK_MANIFEST.workspace.sourceDiscovery).toEqual({
      executionId: 'finance-preflight-identify-sources', sourceControlId: 'source-files', targetPath: 'sources',
    });
    expect(FINANCE_CN_PACK_MANIFEST.capabilities).toContainEqual({
      id: 'workbook.discover', apiVersion: '1.0.0', permission: 'files.read',
    });
    expect(FINANCE_CN_EXECUTIONS[0]).toMatchObject({
      id: 'finance-preflight-identify-sources', operation: 'run', purpose: 'preflight',
      steps: [
        { id: 'discover-workbooks', kind: 'capability', capabilityId: 'workbook.discover' },
        { id: 'identify-sources', kind: 'engine', operation: 'run' },
      ],
    });
    const view = workspaceView('source-configuration');
    expect(view.controls.filter((control) => control.kind === 'source-picker')).toEqual([{
      kind: 'source-picker',
      id: 'source-files',
      label: 'XLSX/CSV 来源文件',
      path: 'sourceFiles',
      accept: ['xlsx', 'csv'],
      multiple: true,
    }]);
    expect(view.controls).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'text', path: 'period.id', required: true }),
      expect.objectContaining({ kind: 'date', path: 'period.start', required: true }),
      expect.objectContaining({ kind: 'date', path: 'period.end', required: true }),
    ]));
    const sources = view.controls.find((control) => control.kind === 'array' && control.path === 'sources');
    if (!sources || sources.kind !== 'array') throw new Error('Missing structured sources array');
    expect(sources.itemFields).toContainEqual({
      kind: 'source-picker',
      id: 'source-path',
      label: '授权来源文件（同一工作簿可用于多张表）',
      path: 'path',
      accept: ['xlsx', 'csv'],
      multiple: false,
    });
    expect(sources.itemFields.map((control) => control.path)).toEqual(expect.arrayContaining([
      'path', 'id', 'kind', 'sheet', 'range', 'mapping.columns.amount', 'mapping.columns.item', 'mapping.columns.code', 'mapping.direction',
    ]));
    const sourceKind = sources.itemFields.find((control) => control.path === 'kind');
    if (!sourceKind || sourceKind.kind !== 'select') throw new Error('Missing source kind selector');
    expect(sourceKind.options.map((option) => option.value)).toEqual(expect.arrayContaining([
      'prior-period-income', 'prior-period-cash-flow',
    ]));
    expect(JSON.stringify(view).match(/"kind":"source-picker"/g)).toHaveLength(2);
  });

  it('declares opening carryforward evidence and items without claiming external verification', () => {
    const view = workspaceView('opening-carryforward');
    expect(view.controls.map((control) => ({ kind: control.kind, path: control.path }))).toEqual([
      { kind: 'json', path: 'openingEvidence' },
      { kind: 'json', path: 'openingItems' },
    ]);
    expect(view.controls[0]?.label).toContain('上期期末');
    expect(view.controls[1]?.label).toContain('期初未决');
    expect(view.description).toContain('closingItems');
    expect(view.description).toContain('不自动验真');
  });

  it('declares period projections, current review results, publications and explicit delivery mode', () => {
    const view = workspaceView('reconciliation-results');
    const readOnlyControls = [
      ['result-period', 'qa', 'output.result.reconciliation.period'],
      ['result-period-conservation', 'qa', 'output.result.reconciliation.periodConservation'],
      ['result-balances', 'result-table', 'output.result.reconciliation.balances'],
      ['result-closing-items', 'result-table', 'output.result.reconciliation.closingItems'],
      ['result-deferred-items', 'result-table', 'output.result.reconciliation.deferredItems'],
      ['result-current-issues', 'review-list', 'output.result.issues'],
      ['result-review-summary', 'qa', 'output.result.reviewSummary'],
      ['result-publications', 'artifact-list', 'output.result.publications'],
    ];
    for (const [id, kind, path] of readOnlyControls) {
      expect(view.controls.find((control) => control.id === id)).toMatchObject({ kind, path });
    }
    const deliveryMode = view.controls.find((control) => control.id === 'delivery-mode');
    expect(deliveryMode).toEqual({
      kind: 'select',
      id: 'delivery-mode',
      label: '交付模式（默认空白，请选择）',
      path: 'delivery.mode',
      required: true,
      options: [
        { value: 'draft', label: '草稿（保留未决状态）' },
        { value: 'final', label: '最终交付（由引擎执行完整门禁）' },
      ],
    });
    expect(deliveryMode).not.toHaveProperty('default');
    expect(view.description).toContain('final 门禁由引擎执行');
  });

  it('uses current decisions for review and keeps reviewer in decision history', () => {
    const view = workspaceView('human-review');
    expect(view.controls.find((control) => control.id === 'review-list')).toMatchObject({
      kind: 'review-list', path: 'output.result.issues',
    });
    const decisions = view.controls.find((control) => control.kind === 'array' && control.path === 'decisions');
    if (!decisions || decisions.kind !== 'array') throw new Error('Missing current review decisions');
    expect(decisions.minItems).toBe(1);
    expect(decisions.itemFields.map((control) => control.path)).toEqual([
      'issueId', 'fingerprint', 'issueRevision', 'decidedAt', 'decision', 'reviewer', 'reason',
    ]);
    expect(decisions.itemFields.every((control) => 'required' in control && control.required === true)).toBe(true);
    const decision = decisions.itemFields.find((control) => control.path === 'decision');
    expect(decision).toMatchObject({
      kind: 'select',
      required: true,
      options: [{ value: 'reviewed' }, { value: 'rejected' }],
    });
    expect(JSON.stringify(view)).not.toContain('review.exceptionIds');
    expect(view.controls.some((control) => control.path.startsWith('review.'))).toBe(false);
    const history = view.controls.find((control) => control.id === 'review-history');
    if (!history || history.kind !== 'result-table') throw new Error('Missing review history table');
    expect(history.path).toBe('output.result.reviewDecisions');
    expect(history.columns.map((column) => column.path)).toContain('reviewer');
  });

  it('keeps allocation and amount revisions and adds structured mapping overrides', () => {
    const view = workspaceView('manual-revision');
    expect(view.controls.map((control) => control.path)).toEqual(expect.arrayContaining([
      'manualAllocations', 'amountOverrides', 'mappingOverrides',
    ]));
    const mappings = view.controls.find((control) => control.kind === 'array' && control.path === 'mappingOverrides');
    if (!mappings || mappings.kind !== 'array') throw new Error('Missing mapping overrides');
    expect(mappings.itemFields).toEqual([
      expect.objectContaining({ kind: 'text', path: 'sourceId', required: true }),
      expect.objectContaining({ kind: 'json', path: 'mapping', required: true }),
      expect.objectContaining({ kind: 'textarea', path: 'reason', required: true }),
    ]);
  });

  it('declares an unambiguous dedicated host-read source-revision execution and narrow amount kinds', () => {
    const view = workspaceView('source-revision');
    expect(view.controls.map((control) => control.path)).toEqual(['requestId', 'revision', 'sources', 'sourceRevisions']);
    const descriptors = view.controls.find((control) => control.kind === 'array' && control.path === 'sources');
    const revisions = view.controls.find((control) => control.kind === 'array' && control.path === 'sourceRevisions');
    if (!descriptors || descriptors.kind !== 'array' || !revisions || revisions.kind !== 'array') throw new Error('Missing source revision controls');
    expect(descriptors.itemFields.map((control) => control.path)).toEqual(['path', 'id', 'kind', 'sheet', 'range', 'hasHeader', 'mapping']);
    expect(revisions.itemFields.map((control) => control.path)).toEqual([
      'operation', 'sourceId', 'expectedPreviousSha256', 'newSha256', 'reason', 'reviewer', 'reviewedAt',
    ]);
    const execution = FINANCE_CN_EXECUTIONS.find((candidate) => candidate.id === 'finance-revise-sources');
    expect(execution?.steps.map((step) => [step.kind, step.capabilityId ?? step.operation])).toEqual([
      ['capability', 'source.read'], ['capability', 'table.preview'], ['engine', 'revise'],
    ]);
    expect(execution?.steps[2]?.input).toEqual({ kind: 'step', stepId: 'preview-source-revisions', path: '$' });

    const manual = workspaceView('manual-revision');
    const amounts = manual.controls.find((control) => control.kind === 'array' && control.path === 'amountOverrides');
    if (!amounts || amounts.kind !== 'array') throw new Error('Missing amount overrides');
    const kind = amounts.itemFields.find((control) => control.path === 'kind');
    expect(kind).toMatchObject({ options: [{ value: 'invoice' }, { value: 'bank' }, { value: 'ledger' }] });
    expect(JSON.stringify(kind)).not.toMatch(/accounts|opening-balances|vouchers/);
  });

  it('reviews decisions and preserves record-publication after real artifact publishing', () => {
    const review = FINANCE_CN_EXECUTIONS.find((execution) => execution.id === 'finance-review');
    expect(review?.steps.find((step) => step.id === 'confirm-review')?.input).toEqual({
      kind: 'reference', source: 'input', path: 'decisions',
    });
    const delivery = FINANCE_CN_EXECUTIONS.find((execution) => execution.id === 'finance-deliver');
    expect(delivery?.steps.map((step) => step.id)).toEqual([
      'confirm-delivery-scope', 'read-delivery-rule-resource', 'prepare-delivery', 'render-document', 'render-pdf', 'render-workbook',
      'create-archive', 'publish-artifacts', 'record-publication',
    ]);
    expect(delivery?.steps[delivery.steps.length - 1]).toEqual({
      id: 'record-publication',
      title: '将真实发布回执写入历史成果，不以计划冒充文件',
      kind: 'engine',
      operation: 'deliver',
      input: { kind: 'step', stepId: 'publish-artifacts', path: '$' },
      outputKey: 'recorded',
    });
  });

  it('uses only generic source/table/resource/document/workbook/archive/publish execution capabilities', () => {
    expect(FINANCE_CN_PACK_MANIFEST.capabilities.map((capability) => capability.id)).toEqual([
      'source.read', 'table.preview', 'workbook.discover', 'pack.resource.read', 'document.create', 'workbook.create', 'archive.create', 'publish.artifacts',
    ]);
    const capabilitySteps = FINANCE_CN_PACK_MANIFEST.executions.flatMap((execution) => execution.steps)
      .filter((step) => step.kind === 'capability');
    expect(capabilitySteps.every((step) => FINANCE_CN_PACK_MANIFEST.capabilities.some((capability) => capability.id === step.capabilityId))).toBe(true);
    expect(JSON.stringify(FINANCE_CN_PACK_MANIFEST.executions)).not.toMatch(/financeReconciliation|financeDelivery|IPC|ipcMain|window\.electron/);
    expect(FINANCE_CN_PACK_MANIFEST.executions.map((execution) => execution.operation)).toEqual([
      'run', 'run', 'run', 'run', 'revise', 'revise', 'review', 'deliver', 'deliver', 'run', 'deliver',
      'run', 'run', 'revise', 'review', 'deliver',
      'run', 'run', 'run', 'run', 'run', 'run',
      'run', 'run', 'run', 'run', 'run', 'run',
    ]);
  });

  it('describes the actual built runtime bytes and SHA-256', async () => {
    expect(FINANCE_CN_PACK_MANIFEST.files.map((descriptor) => descriptor.path)).toEqual([
      FINANCE_CN_PACK_MANIFEST.runtime.entry, 'rules/structural-close-policy.json', 'rules/tax-policy-2026.json',
    ]);
    for (const descriptor of FINANCE_CN_PACK_MANIFEST.files) {
      const bytes = await fs.readFile(path.join(root, descriptor.path));
      expect(descriptor.size).toBe(bytes.byteLength);
      expect(descriptor.sha256).toBe(createHash('sha256').update(bytes).digest('hex'));
    }
  });
});
