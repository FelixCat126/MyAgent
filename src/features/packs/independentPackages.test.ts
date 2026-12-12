// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { validateProfessionalPackBundleManifest } from './manifest';
import { validateWorkspaceDeclaration } from '../packWorkspace/validateWorkspaceDeclaration';
import type { ProfessionalPackBundleManifest } from './types';

vi.mock('electron', () => ({ app: { getPath: () => '/tmp' }, BrowserWindow: class {}, ipcMain: { handle: vi.fn() } }));
vi.mock('../../../electron/ipc/researchBrowser', () => ({ ResearchBrowserSession: class { async close() {} } }));
vi.mock('../../../electron/ipc/evidenceRepository', () => ({ registerEvidenceArtifactNow: vi.fn() }));

import { PACK_CAPABILITY_ADAPTER_IDS } from '../../../electron/pack-capability-adapters/index.ts';
import { LEGAL_PACK_CAPABILITY_ADAPTER_IDS } from '../../../electron/pack-capability-adapters/legal.ts';

const EXPECTED = [
  'finance-cn', 'ip-cn', 'lawyer-cn', 'medical-research-cn',
];
const SENSITIVE = new Set(['finance-cn']);
const root = path.join(process.cwd(), 'professional-packages');

function manifestPath(packId: string): string {
  const directory = path.join(root, packId);
  const pack = path.join(directory, 'pack.json');
  const manifest = path.join(directory, 'manifest.json');
  if (fs.existsSync(pack) === fs.existsSync(manifest)) throw new Error(`${packId} 必须且只能有一个 Manifest 文件`);
  return fs.existsSync(pack) ? pack : manifest;
}

describe('independent professional package host admission', () => {
  it.each(EXPECTED)('%s passes the current host contract, real file hashes and independent lockfile gate', (packId) => {
    const directory = path.join(root, packId);
    const manifest = JSON.parse(fs.readFileSync(manifestPath(packId), 'utf8')) as ProfessionalPackBundleManifest;
    const errors = validateProfessionalPackBundleManifest(manifest, {
      hostVersion: '1.4.5',
      hostApiVersion: '1.0.0',
      allowedCapabilityIds: [...PACK_CAPABILITY_ADAPTER_IDS, ...LEGAL_PACK_CAPABILITY_ADAPTER_IDS],
    });
    expect(errors).toEqual([]);
    expect(validateWorkspaceDeclaration(manifest.workspace)).toEqual([]);
    expect(fs.existsSync(path.join(directory, 'package-lock.json'))).toBe(true);
    for (const file of manifest.files) {
      const bytes = fs.readFileSync(path.join(directory, ...file.path.split('/')));
      expect(bytes.length, `${packId}:${file.path} size`).toBe(file.size);
      expect(createHash('sha256').update(bytes).digest('hex'), `${packId}:${file.path} hash`).toBe(file.sha256);
    }
    expect(manifest.privacy?.classification === 'sensitive').toBe(SENSITIVE.has(packId));
  });

  it.each(EXPECTED)('%s binds signed execution purpose, delivery scope and workspace actions', (packId) => {
    const manifest = JSON.parse(fs.readFileSync(manifestPath(packId), 'utf8')) as ProfessionalPackBundleManifest;
    const expectedSensitive: Record<string, string[]> = {
      'finance-cn': ['finance-deliver-sensitive', 'finance-journal-audit-deliver'],
      'lawyer-cn': ['post-decision.sensitive-detail'],
    };
    for (const execution of manifest.executions) {
      const expectedPurpose = execution.id.includes('preflight') ? 'preflight' : execution.operation === 'deliver' ? 'delivery' : 'business';
      expect(execution.purpose, `${packId}:${execution.id}.purpose`).toBe(expectedPurpose);
      if (execution.operation === 'deliver') expect(execution.deliveryScope, `${packId}:${execution.id}.deliveryScope`).toMatch(/^(ordinary|sensitive)$/);
      else expect(execution.deliveryScope, `${packId}:${execution.id} must not widen a business scope`).toBeUndefined();
    }
    expect(manifest.executions.filter((execution) => execution.deliveryScope === 'sensitive').map((execution) => execution.id))
      .toEqual(expectedSensitive[packId] ?? []);
    const deliveryCount = manifest.executions.filter((execution) => execution.operation === 'deliver').length;
    for (const action of manifest.workspace.actions) {
      const candidates = manifest.executions.filter((execution) => execution.operation === action.operation);
      const bound = action.executionId ? manifest.executions.find((execution) => execution.id === action.executionId) : undefined;
      if (action.executionId) expect(bound?.operation, `${packId}:${action.id}`).toBe(action.operation);
      if (action.operation === 'deliver' && deliveryCount > 1) expect(action.executionId, `${packId}:${action.id} requires an exact delivery binding`).toBeDefined();
      expect(candidates.length, `${packId}:${action.id} has a signed operation`).toBeGreaterThan(0);
    }
  });
});
