// @vitest-environment node
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProfessionalPackRepository } from '../packs';
import { loadProfessionalPackKeyring } from './localKeyring';

vi.mock('electron', () => ({
  app: {
    getPath: () => '/tmp',
    getAppPath: () => process.cwd(),
    getVersion: () => '1.5.0',
  },
  BrowserWindow: { getAllWindows: () => [] },
  dialog: {},
  ipcMain: { handle: vi.fn(), on: vi.fn() },
  shell: {},
}));
vi.mock('../ipc/researchBrowser', () => ({ ResearchBrowserSession: class { async close() {} } }));
vi.mock('../ipc/evidenceRepository', () => ({ registerEvidenceArtifactNow: vi.fn() }));

import { PACK_CAPABILITY_ADAPTER_IDS } from '../pack-capability-adapters/index';
import { LEGAL_PACK_CAPABILITY_ADAPTER_IDS } from '../pack-capability-adapters/legal';
import { seedBundledProfessionalPacks } from '../professionalPackHost';

let root = '';
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-bundled-seed-'));
});
afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

describe('bundled full-edition professional pack auto-seeding', () => {
  it('pre-installs and activates all 4 bundled packs on startup and skips re-install when already active', async () => {
    const keyring = await loadProfessionalPackKeyring(process.cwd());
    const repository = new ProfessionalPackRepository({
      root,
      keyring,
      hostVersion: '1.5.0',
      hostApiVersion: '1.0.0',
      allowedCapabilityIds: [...PACK_CAPABILITY_ADAPTER_IDS, ...LEGAL_PACK_CAPABILITY_ADAPTER_IDS],
    });
    const bundledDir = path.join(process.cwd(), 'resources', 'bundled-packs');
    const seeded = await seedBundledProfessionalPacks(repository, bundledDir);
    expect(seeded).toEqual(['finance-cn', 'ip-cn', 'lawyer-cn', 'medical-research-cn']);

    const states = await repository.listStates();
    expect(states.map((s) => s.packId).sort()).toEqual(['finance-cn', 'ip-cn', 'lawyer-cn', 'medical-research-cn']);
    for (const state of states) {
      expect(state.status).toBe('installed');
      expect(state.active).toBeDefined();
    }

    // Idempotent second startup
    const second = await seedBundledProfessionalPacks(repository, bundledDir);
    expect(second).toEqual(['finance-cn', 'ip-cn', 'lawyer-cn', 'medical-research-cn']);
  });
});
