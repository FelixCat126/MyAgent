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

  it('ignores and prunes stale historical releases signed by a rotated key without breaking listReleases or active 2.0.0', async () => {
    const keyring = await loadProfessionalPackKeyring(process.cwd());
    const repository = new ProfessionalPackRepository({
      root,
      keyring,
      hostVersion: '1.5.0',
      hostApiVersion: '1.0.0',
      allowedCapabilityIds: [...PACK_CAPABILITY_ADAPTER_IDS, ...LEGAL_PACK_CAPABILITY_ADAPTER_IDS],
    });
    const bundledDir = path.join(process.cwd(), 'resources', 'bundled-packs');
    await seedBundledProfessionalPacks(repository, bundledDir);

    // Simulate a legacy 1.12.0 release directory left over from an older rotated keypair sharing the same keyId
    const active20 = (await repository.readActive('finance-cn'))!;
    const staleDigest = 'c9ed7c8e45da91b328e97b0e662c6181936a5411a882be52db64e3fb50e5fc01';
    const staleDir = path.join(root, 'finance-cn', '1.12.0', staleDigest);
    await fs.mkdir(staleDir, { recursive: true });
    const invalidEnvelope = {
      ...active20.envelope,
      manifest: {
        ...active20.manifest,
        version: '1.12.0',
        rolePack: { ...active20.manifest.rolePack, version: '1.12.0' },
      },
      // Signature no longer matches 1.12.0 manifest (rotated key / mismatched signature)
    };
    await fs.writeFile(path.join(staleDir, 'envelope.json'), JSON.stringify(invalidEnvelope));
    await fs.writeFile(path.join(staleDir, 'ready.json'), JSON.stringify({
      schemaVersion: 1,
      releaseId: active20.manifest.releaseId,
      origin: { packId: 'finance-cn', version: '1.12.0', releaseDigest: staleDigest, checkpointVersion: 1 },
    }));

    // Even before pruning, listReleases must skip the unverifiable inactive historical release rather than throwing
    const listedBeforePrune = await repository.listReleases('finance-cn');
    expect(listedBeforePrune.map((r) => r.manifest.version)).toEqual(['2.0.0']);

    // Startup seeding prunes the unverifiable inactive historical directory automatically
    await seedBundledProfessionalPacks(repository, bundledDir);
    await expect(fs.stat(path.join(root, 'finance-cn', '1.12.0'))).rejects.toThrow();
    expect((await repository.readActive('finance-cn'))?.manifest.version).toBe('2.0.0');
  });
});
