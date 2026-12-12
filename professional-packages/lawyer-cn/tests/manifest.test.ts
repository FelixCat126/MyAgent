import { describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import rolePack from '../role-pack.json';
import manifest from '../manifest.json';
import history from '../history/releases.json';
import packageJson from '../package.json';
import { runRolePackTests } from '../src/rolePack/evaluator';
import type { RolePackManifest } from '../src/rolePack/types';

const read = (relative: string) => fileURLToPath(new URL(`../${relative}`, import.meta.url));

describe('independent lawyer-cn package manifest and history', () => {
  it('keeps current 2.0.0 plus twenty historical role-pack-only snapshots', () => {
    expect(manifest.version).toBe('2.0.0');
    expect(manifest.packId).toBe('lawyer-cn');
    expect(manifest.rolePack.version).toBe('2.0.0');
    expect(history.versions.map((item) => item.version)).toEqual(['1.0.0', '1.3.0', '1.4.0', '1.5.0', '1.6.0', '1.7.0', '1.8.0', '1.8.1', '1.8.2', '1.8.3', '1.8.4', '1.8.5', '1.8.6', '1.8.7', '1.9.0', '1.10.0', '1.11.0', '1.12.0', '1.12.1', '1.13.0', '2.0.0']);
    expect(history.versions.filter((item) => item.bundleBuilt)).toHaveLength(1);
    expect(history.versions.filter((item) => !item.bundleBuilt)).toHaveLength(20);
    expect(rolePack.tools.some((tool) => tool.id === 'legal-hearing')).toBe(true);
    expect(rolePack.tools.some((tool) => tool.id === 'legal-delivery')).toBe(true);
  });

  it('preserves historical feature boundaries without building legacy bundles', async () => {
    const snapshots = new Map<string, RolePackManifest>();
    for (const item of history.versions.filter((entry) => !entry.bundleBuilt)) {
      snapshots.set(item.version, JSON.parse(await fs.readFile(read(item.path), 'utf8')) as RolePackManifest);
    }
    expect(snapshots.get('1.0.0')?.tools.some((tool) => tool.id.startsWith('legal-pro-'))).toBe(false);
    expect(snapshots.get('1.0.0')?.permissions).not.toContain('network.read');
    expect(snapshots.get('1.3.0')?.tools.some((tool) => tool.id === 'legal-pro-drafting')).toBe(true);
    expect(snapshots.get('1.4.0')?.tools.some((tool) => tool.id === 'legal-intake')).toBe(true);
    expect(snapshots.get('1.5.0')?.tools.some((tool) => tool.id === 'legal-case-law')).toBe(true);
    expect(snapshots.get('1.6.0')?.tools.some((tool) => tool.id === 'legal-argument-matrix')).toBe(true);
    expect(snapshots.get('1.6.0')?.tools.some((tool) => tool.id === 'legal-delivery')).toBe(false);
    expect(snapshots.get('1.7.0')?.tools.some((tool) => tool.id === 'legal-delivery')).toBe(true);
    expect(snapshots.get('1.7.0')?.tools.some((tool) => tool.id === 'legal-hearing')).toBe(false);
    expect(snapshots.get('1.11.0')?.tools.some((tool) => tool.id === 'legal-contract-disposition')).toBe(false);
    expect(snapshots.get('1.12.0')?.tools.some((tool) => tool.id === 'legal-contract-disposition')).toBe(true);
    expect(rolePack.tools.some((tool) => tool.id === 'legal-contract-disposition')).toBe(true);
  });

  it('declares every payload hash and only the single QuickJS JavaScript entry', async () => {
    expect(manifest.runtime.entry).toBe('runtime/engine.js');
    expect(manifest.files.filter((file) => file.path.endsWith('.js')).map((file) => file.path)).toEqual(['runtime/engine.js']);
    expect(manifest.files.some((file) => file.path.endsWith('.ts') || file.path.endsWith('.tsx'))).toBe(false);
    for (const file of manifest.files) {
      const bytes = await fs.readFile(read(file.path));
      expect(file.size).toBe(bytes.length);
      expect(file.sha256).toBe(createHash('sha256').update(bytes).digest('hex'));
    }
    expect(packageJson.dependencies).toEqual({});
    expect(JSON.stringify(packageJson)).not.toContain('react');
  });

  it('has complete workspace references and host-only capability boundaries', () => {
    const viewIds = new Set(manifest.workspace.views.map((view) => view.id));
    expect(['materials', 'matter', 'review', 'artifacts', 'hearing'].every((id) => viewIds.has(id as never))).toBe(true);
    const capabilityIds = new Set(manifest.capabilities.map((item) => item.id));
    const actionIds = new Set(manifest.workspace.actions.map((action) => action.id));
    for (const action of manifest.workspace.actions) expect(viewIds.has(action.viewId)).toBe(true);
    for (const execution of manifest.executions) {
      for (const step of execution.steps) {
        if (step.kind === 'capability') expect(capabilityIds.has('capabilityId' in step ? step.capabilityId ?? '' : '')).toBe(true);
      }
    }
    expect(actionIds.has('intake-preflight')).toBe(true);
    expect(actionIds.has('intake.synthesize')).toBe(true);
    const preflightAction = manifest.workspace.actions.find((action) => action.id === 'intake-preflight');
    expect(preflightAction && 'executionId' in preflightAction ? preflightAction.executionId : undefined).toBe('intake-preflight');
    expect(manifest.executions.some((execution) => execution.id === 'intake-preflight')).toBe(true);
    expect(actionIds.has('delivery.run')).toBe(true);
    expect(actionIds.has('pleading.fill')).toBe(true);
    expect(manifest.workspace.actions.find((action) => action.id === 'pleading.fill')).toMatchObject({ executionId: 'pleading.fill', operation: 'deliver', viewId: 'pleading' });
    expect(manifest.executions.find((execution) => execution.id === 'pleading.fill')?.steps.map((step) => step.id)).toEqual([
      'entitlement', 'source-checkpoint', 'pleading.fill', 'lawyer-review', 'documents-render',
      'archive.create', 'publish-artifacts', 'pleading.record-publication', 'task-complete',
    ]);
    expect(manifest.executions.some((execution) => execution.id === 'case-law.refresh')).toBe(true);
    expect(manifest.executions.some((execution) => execution.id === 'delivery.run')).toBe(true);
    expect(manifest.capabilities.find((item) => item.id === 'semantic.diff')?.permission).toBe('files.read');
    const decisionControl = (manifest as any).workspace.views.flatMap((view: any) => view.controls).find((control: any) => control.path === 'decisions');
    expect(decisionControl?.kind).toBe('array');
    expect(decisionControl?.itemFields?.map((field: any) => field.path) ?? []).toEqual(expect.arrayContaining(['issueId', 'fingerprint', 'issueRevision', 'reviewer', 'reason', 'decidedAt', 'decision']));
    const deliveryMode = (manifest as any).workspace.views.flatMap((view: any) => view.controls).find((control: any) => control.id === 'delivery-mode');
    expect(deliveryMode).toMatchObject({ kind: 'select', path: 'mode', required: true });
    expect(deliveryMode.options.map((option: any) => option.value)).toEqual(['draft', 'final']);
    expect(manifest.workspace.actions.find((action) => action.id === 'intake.revise')?.viewId).toBe('revision');
    expect(manifest.workspace.actions.find((action) => action.id === 'review.apply')?.viewId).toBe('review');
    const controls = (manifest as any).workspace.views.flatMap((view: any) => view.controls);
    const pleadingOverrides = controls.find((control: any) => control.id === 'pleading-field-overrides');
    expect(pleadingOverrides).toMatchObject({ kind: 'array', path: 'fieldOverrides', minItems: 0, maxItems: 60 });
    expect(pleadingOverrides.itemFields.map((field: any) => field.path)).toEqual(['fieldId', 'value', 'reason', 'sourceRefs']);
    expect(controls.find((control: any) => control.id === 'revision-overrides')?.minItems).toBe(0);
    for (const id of ['material-loss-currency', 'material-loss-items', 'revision-loss-currency', 'revision-loss-items', 'revision-loss-withdrawal']) expect(controls.some((control: any) => control.id === id)).toBe(true);
    const evidenceControls = [
      ...controls.find((control: any) => control.id === 'loss-items').itemFields,
      ...controls.find((control: any) => control.id === 'material-loss-items').itemFields,
      ...controls.find((control: any) => control.id === 'revision-loss-items').itemFields,
    ].filter((field: any) => field.path === 'evidenceIds');
    expect(evidenceControls).toHaveLength(3);
    expect(rolePack.schemas['legal-loss-claim'].required).toEqual(['input', 'scenarioId', 'reason']);
    expect(rolePack.schemas['loss-assessment'].properties.items.items.properties.amount.type).toBe('string');
    expect(packageJson.version).toBe('2.0.0');
    const delivery = manifest.executions.find((execution) => execution.id === 'delivery.run');
    const publish = delivery?.steps.find((step) => step.id === 'delivery-publish') as any;
    expect(publish?.requiresReview).not.toBe(true);
    expect(delivery?.steps.map((step) => step.id)).toEqual(expect.arrayContaining(['delivery-preflight', 'delivery-prepare', 'delivery.plan', 'delivery-publish']));
    expect(delivery?.steps.findIndex((step) => step.id === 'delivery-preflight')).toBeLessThan(delivery?.steps.findIndex((step) => step.id === 'delivery-prepare') ?? -1);
    expect(delivery?.steps.findIndex((step) => step.id === 'lawyer-review')).toBeLessThan(delivery?.steps.findIndex((step) => step.id === 'delivery-publish') ?? -1);
    for (const id of ['contract-disposition', 'contract-disposition-revision', 'contract-disposition-review', 'contract-disposition-delivery']) expect(viewIds.has(id as never)).toBe(true);
    for (const id of ['contract-disposition.run', 'contract-disposition.revise', 'contract-disposition.review', 'contract-disposition.deliver']) {
      expect(actionIds.has(id)).toBe(true);
      expect(manifest.executions.some((execution) => execution.id === id)).toBe(true);
    }
    expect(rolePack.schemas['contract-disposition-result'].properties.coverage.const).toBe('current-structured-clauses-only');
    expect(rolePack.schemas['contract-disposition-change'].properties.operation.enum).toEqual(['accept', 'amend', 'remove', 'supplement', 'defer']);
    const contractDelivery = manifest.executions.find((execution) => execution.id === 'contract-disposition.deliver');
    expect(contractDelivery?.steps.map((step) => step.id)).toEqual(expect.arrayContaining(['contract-disposition.deliver', 'render-contract-disposition-document', 'render-contract-disposition-pdf', 'render-contract-disposition-workbook', 'create-contract-disposition-archive', 'publish-contract-disposition-artifacts', 'contract-disposition.record-publication']));
    expect(contractDelivery?.steps.findIndex((step) => step.id === 'contract-disposition.deliver')).toBeLessThan(contractDelivery?.steps.findIndex((step) => step.id === 'render-contract-disposition-document') ?? -1);
  });

  it('passes all eight migrated deterministic role-pack eval cases', () => {
    const result = runRolePackTests(rolePack as RolePackManifest, 1);
    expect(result).toMatchObject({ rolePackId: 'lawyer-cn', version: '2.0.0', passed: true, total: 8, passedCount: 8, testedAt: 1 });
  });
});
