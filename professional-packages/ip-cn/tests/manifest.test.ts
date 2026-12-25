import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createIpCnManifest } from '../manifest';
import type { PackExecutionDeclaration, PackUiControl, ProfessionalPackBundleManifest } from '../pack-contract';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(await readFile(path.join(root, 'manifest.json'), 'utf8')) as ProfessionalPackBundleManifest;

function controls(): PackUiControl[] {
  const output: PackUiControl[] = [];
  const visit = (items: PackUiControl[]): void => {
    for (const item of items) {
      output.push(item);
      if (item.kind === 'array') visit(item.itemFields);
    }
  };
  visit(manifest.workspace.views.flatMap((view) => view.controls));
  return output;
}

function executionSteps(executions: PackExecutionDeclaration[]) {
  return executions.flatMap((execution) => execution.steps);
}

async function sourceFiles(directory: string): Promise<string[]> {
  const output: string[] = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (['node_modules', 'dist', 'runtime'].includes(entry.name)) continue;
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) output.push(...await sourceFiles(absolute));
    else if (/\.(?:ts|mts|cts|mjs)$/.test(entry.name)) output.push(absolute);
  }
  return output;
}

describe('ProfessionalPackBundleManifest source artifact', () => {
  it('uses host API 1.0.0 and a matching typed role pack and runtime entry', () => {
    expect(manifest).toMatchObject({
      schemaVersion: 1, packId: 'ip-cn', version: '2.0.0', publisherId: 'myagent-official', hostApiVersion: '1.0.0',
      rolePack: { id: 'ip-cn', version: '2.0.0', apiVersion: '1.0.0' },
      runtime: { kind: 'quickjs', apiVersion: '1.0.0', entry: 'runtime/engine.js' },
      workspace: { schemaVersion: 1 },
    });
    expect(createIpCnManifest(manifest.files)).toEqual(manifest);
    expect(manifest.runtime.memoryBytes).toBeLessThanOrEqual(64 * 1024 * 1024);
    expect(manifest.runtime.timeoutMs).toBeLessThanOrEqual(30_000);
    expect(manifest.runtime.maxOutputBytes).toBeLessThanOrEqual(8 * 1024 * 1024);
  });

  it('declares all three workflows plus sources, results, review, manual locations and artifacts', () => {
    expect(manifest.rolePack.workflows.map((workflow) => workflow.id)).toEqual([
      'patent-source-workflow', 'trademark-source-workflow', 'work-source-workflow', 'ip-delivery-workflow',
    ]);
    expect(manifest.workspace.views.map((view) => view.id)).toEqual([
      'sources', 'patent', 'patent-procedure', 'trademark', 'work', 'preflight-results', 'results', 'review', 'manual-locations',
      'response-delivery', 'subsequent-notice', 'ip-filing-draft', 'artifacts',
    ]);
    expect(new Set(manifest.workspace.actions.map((action) => action.operation))).toEqual(new Set(['run', 'revise', 'review', 'deliver']));
    const ids = controls().map((control) => control.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const control of controls()) {
      expect(control.path).toMatch(/^[a-zA-Z_$][a-zA-Z0-9_$-]*(?:\.[a-zA-Z_$][a-zA-Z0-9_$-]*|\[\d+\])*$/);
      expect(control.path).not.toMatch(/__proto__|prototype|constructor/);
    }
  });

  it('wires generic host capabilities and keeps pure computation/document models in engine steps', () => {
    const capabilityIds = new Set(manifest.capabilities.map((capability) => capability.id));
    expect(capabilityIds).toEqual(new Set([
      'host.material.freeze', 'host.image.metadata', 'host.document.render', 'host.archive.create', 'host.output.publish',
    ]));
    const rolePermissions = new Set(manifest.rolePack.permissions);
    for (const capability of manifest.capabilities) {
      expect(rolePermissions.has(capability.permission)).toBe(true);
      expect(capability.apiVersion).toBe('1.0.0');
    }
    const steps = executionSteps(manifest.executions);
    for (const step of steps) {
      if (step.kind === 'capability') expect(capabilityIds.has(step.capabilityId!)).toBe(true);
      if (step.kind === 'engine') expect(step.capabilityId).toBeUndefined();
      if (step.kind === 'review') expect(step.requiresReview).toBe(true);
    }
    const delivery = manifest.executions.find((execution) => execution.operation === 'deliver')!;
    expect(delivery.steps.map((step) => step.kind)).toEqual(['engine', 'review', 'capability', 'capability', 'capability', 'engine']);
    expect(delivery.steps.map((step) => step.outputKey)).toEqual(['document', 'approved', 'rendered', 'archive', 'publication', 'recorded']);
    expect(delivery.steps[2].input).toEqual({ kind: 'step', stepId: 'deliver-human-review', path: 'input.documentModel' });
    expect(delivery.steps.find((step) => step.id === 'deliver-publish')?.requiresReview).not.toBe(true);
    expect(manifest.executions.filter((execution) => execution.purpose === 'business' && (execution.operation === 'run' || execution.operation === 'revise'))).toHaveLength(14);
    expect(manifest.executions.filter((execution) => execution.purpose === 'preflight')).toHaveLength(1);
  });

  it('binds the trademark preflight and every run action explicitly without creating delivery state', () => {
    const preflight = manifest.executions.find((execution) => execution.id === 'ip-cn-trademark-preflight')!;
    expect(preflight).toMatchObject({ operation: 'run', purpose: 'preflight' });
    expect(preflight.steps.map((step) => step.kind)).toEqual(['capability', 'capability', 'engine']);
    expect(preflight.steps.map((step) => step.capabilityId)).toEqual(['host.material.freeze', 'host.image.metadata', undefined]);
    expect(preflight.steps[2]).toMatchObject({ id: 'ip-cn-trademark-preflight', operation: 'run' });
    expect(preflight.steps[2].input).toEqual({ kind: 'step', stepId: 'preflight-image-metadata', path: '$' });
    expect(preflight.steps.some((step) => step.outputKey === 'publication' || step.kind === 'review')).toBe(false);

    for (const action of manifest.workspace.actions.filter((candidate) => candidate.operation === 'run')) {
      expect(action.executionId).toBeDefined();
      expect(manifest.executions.some((execution) => execution.id === action.executionId && execution.operation === 'run')).toBe(true);
    }
    expect(manifest.workspace.actions.find((action) => action.id === 'preflight-trademark')?.executionId).toBe('ip-cn-trademark-preflight');
    expect(manifest.workspace.actions.find((action) => action.id === 'run-patent')?.executionId).toBe('ip-cn-run');
    expect(manifest.workspace.actions.find((action) => action.id === 'run-trademark')?.executionId).toBe('ip-cn-run');
    expect(manifest.workspace.actions.find((action) => action.id === 'run-work')?.executionId).toBe('ip-cn-run');
    expect(manifest.workspace.actions.find((action) => action.id === 'record-response-delivery')).toMatchObject({ operation: 'review', executionId: 'ip-cn-review' });
    expect(manifest.workspace.actions.find((action) => action.id === 'register-subsequent-notice')).toMatchObject({ operation: 'revise', executionId: 'ip-cn-revise' });
  });

  it('ships closed preflight, exact response evidence and pure workbook schemas', () => {
    const schemas = manifest.rolePack.schemas as Record<string, any>;
    const preflight = schemas['ip-trademark-preflight-result'];
    expect(schemas['ip-trademark-preflight-request'].properties.action.enum).toEqual(['ip-cn-trademark-preflight']);
    expect(schemas['ip-trademark-preflight-request'].properties.frozenMaterials.minItems).toBe(2);
    expect(manifest.rolePack.intents.find((intent) => intent.id === 'trademark-material-preflight')?.inputSchemaRef).toBe('ip-trademark-preflight-request');
    expect(preflight.additionalProperties).toBe(false);
    expect(preflight.required).toEqual(expect.arrayContaining(['currentStep', 'preflightOnly', 'kind', 'revision', 'text', 'goods', 'images', 'issues', 'warnings', 'sourceQuality', 'counts', 'boundary']));
    for (const forbidden of ['input', 'result', 'leftOriginal', 'rightOriginal', 'leftNormalized', 'rightNormalized', 'report', 'checkpoint', 'delivery', 'publication', 'uri', 'path']) {
      expect(preflight.properties).not.toHaveProperty(forbidden);
    }
    expect(schemas['ip-patent-response-delivery'].required).toEqual(expect.arrayContaining([
      'responseFingerprint', 'contentRevision', 'generationId', 'adoptedAmendmentVersionId', 'evidenceSource', 'receiptReference', 'closesDeadlineIds',
    ]));
    expect(schemas['ip-patent-response-delivery'].properties).not.toHaveProperty('artifacts');
    expect(schemas['ip-response-binding'].required).toEqual(['responseFingerprint', 'contentRevision', 'generationId', 'adoptedAmendmentVersionId']);
    expect(schemas['ip-workbook'].properties.artifactStage.enum).toEqual(['plan-only-no-file-created']);
    expect(schemas['ip-review-result'].properties.generatorVersion.enum).toEqual(['ip-cn-professional-pack-1.7.0']);
    expect(schemas['ip-document-model'].properties.responseBinding).toBeDefined();
  });

  it('carries the same verified frozen-material envelope through run, revise and repeated review', () => {
    const stepId = 'material-image-metadata';
    for (const operation of ['run', 'revise'] as const) {
      const execution = manifest.executions.find((candidate) => candidate.id === `ip-cn-${operation}`)!;
      const metadata = execution.steps.find((step) => step.id === stepId)!;
      expect(metadata).toMatchObject({ kind: 'capability', capabilityId: 'host.image.metadata', outputKey: 'enriched' });
      expect(metadata.input).toEqual({ kind: 'step', stepId: `${operation}-freeze-materials`, path: '$' });
      expect(execution.steps.at(-1)?.input).toEqual({ kind: 'step', stepId, path: 'engineRequest' });
    }
    const review = manifest.executions.find((candidate) => candidate.operation === 'review')!;
    expect(review.steps.map((step) => step.id)).toEqual([stepId, 'review-pure-engine']);
    expect(review.steps[0]).toMatchObject({ kind: 'capability', capabilityId: 'host.image.metadata', outputKey: 'materials' });
    expect(review.steps[0].input).toEqual({
      kind: 'reference', source: 'checkpoint', path: `inheritedStepOutputs.${stepId}.output`,
    });
  });

  it('contains real SHA-256/size descriptors for the shipped runtime and documentation', async () => {
    expect(manifest.files.map((file) => file.path)).toEqual(['runtime/engine.js', 'README.md', 'docs/host-contract.md', 'resources/ip-standards-2026.json']);
    for (const file of manifest.files) {
      const bytes = await readFile(path.join(root, ...file.path.split('/')));
      expect(file.size).toBe(bytes.length);
      expect(file.sha256).toBe(createHash('sha256').update(bytes).digest('hex'));
      expect(file.sha256).toMatch(/^[a-f0-9]{64}$/);
    }
    const runtime = await readFile(path.join(root, 'runtime', 'engine.js'), 'utf8');
    expect(runtime).toContain('globalThis.run = run');
    expect(runtime).not.toContain('node:fs');
    expect(runtime).not.toContain('require("electron")');
  });

  it('has no import that escapes this package or pulls application/Electron modules', async () => {
    const files = await sourceFiles(root);
    expect(files.length).toBeGreaterThan(10);
    for (const file of files) {
      const code = await readFile(file, 'utf8');
      const imports = [...code.matchAll(/(?:from\s*|import\s*\(\s*)['"]([^'"]+)['"]/g)].map((match) => match[1]);
      for (const specifier of imports) {
        expect(specifier).not.toMatch(/^(?:@\/|electron(?:$|\/))/);
        const isPureRuntime = file === path.join(root, 'engine.ts') || file.startsWith(path.join(root, 'src', 'engine') + path.sep);
        if (isPureRuntime) expect(specifier).not.toMatch(/^(?:node:|docx$|pdf-lib$|react$)/);
        if (specifier.startsWith('.')) expect(path.resolve(path.dirname(file), specifier).startsWith(`${root}${path.sep}`)).toBe(true);
        else expect(specifier).not.toMatch(/(?:^|\/)src\/features|src\/electron|professional-packages\/ip-cn\/\.\./);
      }
    }
  });

  it('keeps the no-automatic-legal-conclusion boundary in instructions, workspace and reports', async () => {
    const legalBoundary = `${manifest.rolePack.instructions.system}${manifest.rolePack.instructions.guidelines.join('')}`;
    for (const term of ['侵权', '无效', '近似', '混淆', '权属']) expect(legalBoundary).toContain(term);
    expect(manifest.workspace.views.find((view) => view.id === 'results')?.description).toContain('不是法律评价');
    expect(manifest.rolePack.templates[0].body).toContain('不构成法律意见');
    const engine = await readFile(path.join(root, 'engine.ts'), 'utf8');
    expect(engine).not.toMatch(/from ['"](?:docx|pdf-lib|node:)/);
  });
});
