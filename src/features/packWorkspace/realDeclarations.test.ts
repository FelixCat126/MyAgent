// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { validateWorkspaceDeclaration } from './validateWorkspaceDeclaration';

type Control = {
  kind: string;
  id: string;
  path: string;
  itemFields?: Control[];
};
type Action = { id: string; operation: 'run' | 'revise' | 'review' | 'deliver'; viewId: string; executionId?: string };
type Execution = { id: string; operation: Action['operation']; steps: Array<{ outputKey: string }> };
type Manifest = {
  packId: string;
  workspace: {
    views: Array<{ id: string; controls: Control[] }>;
    actions: Action[];
    chat?: { executionId: string; actionId: string };
  };
  executions: Execution[];
};

const PACK_IDS = [
  'finance-cn', 'ip-cn', 'lawyer-cn', 'medical-research-cn',
] as const;

// These are the business fields exercised by the real professional-pack tours. Protocol fields
// injected by the host (operation/requestId/revision) are checked separately from UI coverage.
const RUN_INPUT_CONTRACTS: Record<string, string[] | Record<string, string[]>> = {
  'finance-cn': ['requestId', 'sources', 'period'],
  'ip-cn': {
    'run-patent': [
      'requestId', 'engineRequest.schemaVersion', 'engineRequest.operation', 'engineRequest.kind',
      'engineRequest.input.patentId', 'engineRequest.input.claims', 'engineRequest.input.materials', 'sources',
    ],
    'run-trademark': [
      'requestId', 'engineRequest.schemaVersion', 'engineRequest.operation', 'engineRequest.kind',
      'engineRequest.input.left', 'engineRequest.input.right', 'sources',
    ],
    'run-work': [
      'requestId', 'engineRequest.schemaVersion', 'engineRequest.operation', 'engineRequest.kind',
      'engineRequest.input.events', 'sources',
    ],
  },
  'lawyer-cn': ['files', 'matterName', 'searchedAt'],
  'medical-research-cn': ['requestId', 'revision', 'research.studyTitle', 'sources'],
};

const DELIVERY_ARTIFACT_PATHS: Record<string, string[]> = {
  'finance-cn': ['output.published.artifacts'],
  'ip-cn': ['publication.artifacts'],
  'lawyer-cn': ['artifacts'],
  'medical-research-cn': ['output.published.artifacts'],
};

function readManifest(packId: string): Manifest {
  const manifestFile = packId === 'finance-cn' ? 'pack.json' : 'manifest.json';
  return JSON.parse(fs.readFileSync(path.join(process.cwd(), 'professional-packages', packId, manifestFile), 'utf8')) as Manifest;
}

function controls(manifest: Manifest): Control[] {
  const flatten = (items: Control[]): Control[] => items.flatMap((item) => [
    item,
    ...(item.kind === 'array' && item.itemFields ? flatten(item.itemFields) : []),
  ]);
  return flatten(manifest.workspace.views.flatMap((view) => view.controls));
}

function resolveExecution(manifest: Manifest, action: Action): Execution {
  const candidates = manifest.executions.filter((candidate) => candidate.operation === action.operation);
  const exact = candidates.find((candidate) => candidate.id === (action.executionId ?? action.id));
  if (exact) return exact;
  if (action.executionId) throw new Error(`${action.id} references missing ${action.executionId}`);
  if (candidates.length === 1) return candidates[0];
  throw new Error(`${action.id} has no unique ${action.operation} execution`);
}

function coversPath(items: Control[], requiredPath: string): boolean {
  return items.some((control) => control.path === requiredPath || control.path.startsWith(`${requiredPath}.`));
}

function isResultPath(value: string): boolean {
  const roots = [
    'output', 'latest', 'checkpoint', 'result', 'published', 'published-sensitive', 'publication',
    'analysis', 'plan', 'work', 'artifacts', 'artifactRequests', 'reviewEntries', 'warnings', 'qa',
  ];
  return roots.some((root) => value === root || value.startsWith(`${root}.`));
}

const manifests = PACK_IDS.map((packId) => readManifest(packId));

describe('real professional workspace declarations', () => {
  for (const manifest of manifests) {
    describe(manifest.packId, () => {
      it('uses the host declarative UI whitelist and uniquely resolves every action', () => {
        expect(validateWorkspaceDeclaration(manifest.workspace)).toEqual([]);
        expect(new Set(manifest.workspace.actions.map((action) => action.id)).size).toBe(manifest.workspace.actions.length);
        for (const action of manifest.workspace.actions) {
          expect(manifest.workspace.views.some((view) => view.id === action.viewId)).toBe(true);
          expect(resolveExecution(manifest, action).operation).toBe(action.operation);
        }
        if (manifest.workspace.chat) {
          const action = manifest.workspace.actions.find((candidate) => candidate.id === manifest.workspace.chat!.actionId);
          expect(action).toBeDefined();
          expect(manifest.executions.some((execution) => execution.id === manifest.workspace.chat!.executionId)).toBe(true);
          expect(resolveExecution(manifest, action!).id).toBe(manifest.workspace.chat.executionId);
        }
      });

      it('declares the real tour run inputs and an authorized source entry', () => {
        const contract = RUN_INPUT_CONTRACTS[manifest.packId];
        const byAction = Array.isArray(contract) ? { [manifest.workspace.chat?.actionId ?? '']: contract } : contract;
        const rootControls = manifest.workspace.views.flatMap((view) => view.controls);
        for (const [actionId, requiredPaths] of Object.entries(byAction)) {
          const action = manifest.workspace.actions.find((candidate) => candidate.id === actionId && candidate.operation === 'run')
            ?? manifest.workspace.actions.find((candidate) => candidate.operation === 'run');
          expect(action, `missing run action for ${actionId || manifest.packId}`).toBeDefined();
          for (const requiredPath of requiredPaths) {
            expect(coversPath(rootControls, requiredPath), `${action!.id} must declare ${requiredPath}`).toBe(true);
          }
          expect(resolveExecution(manifest, action!).operation).toBe('run');
        }
        expect(controls(manifest).some((control) => control.kind === 'source-picker')).toBe(true);
      });

      it('binds every result-shaped value to a read-only result control', () => {
        const writableResults = controls(manifest).filter((control) => isResultPath(control.path)
          && !['result-table', 'review-list', 'artifact-list', 'qa'].includes(control.kind));
        expect(writableResults.map((control) => `${control.id}:${control.kind}:${control.path}`)).toEqual([]);
      });

      it('exposes real generated or published delivery artifacts from declared executions', () => {
        const artifactControls = controls(manifest).filter((control) => control.kind === 'artifact-list');
        const outputKeys = new Set(manifest.executions.flatMap((execution) => execution.steps.map((step) => step.outputKey)));
        for (const artifactPath of DELIVERY_ARTIFACT_PATHS[manifest.packId]) {
          expect(artifactControls.some((control) => control.path === artifactPath), `missing ${artifactPath}`).toBe(true);
          const outputPath = artifactPath.startsWith('output.') ? artifactPath.slice('output.'.length) : artifactPath;
          const outputKey = outputPath.split('.')[0];
          expect(outputKeys.has(outputKey), `${artifactPath} must point to a real execution output`).toBe(true);
        }
      });
    });
  }

  it('keeps ip-cn engine, review and result paths on the actual execution shapes', () => {
    const manifest = manifests.find((candidate) => candidate.packId === 'ip-cn')!;
    const allControls = controls(manifest);
    expect(allControls.some((control) => control.path === 'decisions' && control.kind === 'json')).toBe(true);
    expect(allControls.some((control) => control.path === 'expectedRevision')).toBe(true);
    expect(allControls.filter((control) => control.path.startsWith('latest.')).map((control) => control.id)).toEqual([]);
    expect(allControls.filter((control) => /^(?:patent|trademark|work)\./.test(control.path)).map((control) => control.id)).toEqual([]);
  });

  it('keeps finance-cn period, review, publication and multi-source declarations aligned', () => {
    const manifest = manifests.find((candidate) => candidate.packId === 'finance-cn')!;
    const picker = controls(manifest).find((control) => control.kind === 'source-picker')!;
    expect(picker).toMatchObject({ path: 'sourceFiles', multiple: true });
    expect(coversPath(manifest.workspace.views.flatMap((view) => view.controls), 'period')).toBe(true);
    expect(coversPath(manifest.workspace.views.flatMap((view) => view.controls), 'openingEvidence')).toBe(true);
    const decisions = controls(manifest).find((control) => control.path === 'decisions')!;
    expect(decisions.itemFields?.map((field) => field.path)).toEqual(expect.arrayContaining([
      'issueId', 'fingerprint', 'issueRevision', 'decidedAt', 'decision', 'reviewer', 'reason',
    ]));
    const delivery = resolveExecution(manifest, manifest.workspace.actions.find((action) => action.id === 'deliver-results')!);
    expect(delivery.steps.map((step) => step.outputKey)).toEqual(expect.arrayContaining(['prepared', 'published', 'recorded']));
  });
});
