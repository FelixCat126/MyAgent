import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { ProfessionalPackSourceService } from './sourceService';
import type { MutableCapabilityGrantStore } from './grants';
import type { ProfessionalPackRepositoryReader } from './types';

it('passes the authorized pack identity to the native file chooser', async () => {
  const directory = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-source-service-')));
  const sourcePath = path.join(directory, 'contract.txt');
  await fs.writeFile(sourcePath, 'TEST-ONLY contract', 'utf8');
  const chooseFiles = vi.fn(async () => ({ canceled: false, paths: [sourcePath] }));
  const release = {
    origin: { packId: 'lawyer-cn', version: '1.0.0', releaseDigest: 'a'.repeat(64) },
    manifest: { capabilities: [] },
  };
  const service = new ProfessionalPackSourceService({
    repository: { readUsableActive: async () => release } as unknown as ProfessionalPackRepositoryReader,
    checkEntitlement: async () => undefined,
    grants: { grant: vi.fn() } as unknown as MutableCapabilityGrantStore,
    chooseFiles,
  });
  try {
    const selected = await service.chooseSources({ packId: 'lawyer-cn', accept: ['txt'], multiple: false, controlId: 'left-image-source' });
    expect(chooseFiles).toHaveBeenCalledWith({ packId: 'lawyer-cn', accept: ['txt'], multiple: false, controlId: 'left-image-source' });
    expect(selected.files.map((file) => file.path)).toEqual([await fs.realpath(sourcePath)]);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

it('binds historical source selection to the exact origin instead of the active release', async () => {
  const directory = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-source-history-')));
  const sourcePath = path.join(directory, 'ledger.txt');
  await fs.writeFile(sourcePath, 'TEST-ONLY source', 'utf8');
  const historicalOrigin = { packId: 'finance-cn', version: '1.0.0', releaseDigest: 'a'.repeat(64), checkpointVersion: 1 };
  const historical = {
    origin: historicalOrigin,
    manifest: { capabilities: [{ id: 'source.read', apiVersion: '1.0.0', permission: 'files.read' }] },
  };
  const active = { origin: { ...historicalOrigin, version: '2.0.0', releaseDigest: 'b'.repeat(64) }, manifest: { capabilities: [] } };
  const readInstalledRelease = vi.fn(async () => historical);
  const readUsableActive = vi.fn(async () => active);
  const grant = vi.fn(async (input: { id: string }) => input);
  const chooseFiles = vi.fn(async () => ({ canceled: false, paths: [sourcePath] }));
  const service = new ProfessionalPackSourceService({
    repository: { readInstalledRelease, readUsableActive } as unknown as ProfessionalPackRepositoryReader,
    checkEntitlement: async () => undefined,
    grants: { grant } as unknown as MutableCapabilityGrantStore,
    chooseFiles,
    createGrantId: () => 'historical-source-grant',
  });
  try {
    const selected = await service.chooseSources({ packId: 'finance-cn', accept: ['txt'], multiple: false, expectedOrigin: historicalOrigin });
    expect(selected.grantIds).toEqual(['historical-source-grant']);
    expect(readInstalledRelease).toHaveBeenCalledWith(historicalOrigin);
    expect(readUsableActive).not.toHaveBeenCalled();
    expect(grant).toHaveBeenCalledWith(expect.objectContaining({ packId: 'finance-cn', releaseDigest: historicalOrigin.releaseDigest }));
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

it('does not open a source dialog or create grants when the historical origin is unavailable', async () => {
  const expectedOrigin = { packId: 'finance-cn', version: '1.0.0', releaseDigest: 'a'.repeat(64), checkpointVersion: 1 };
  const chooseFiles = vi.fn();
  const grant = vi.fn();
  const service = new ProfessionalPackSourceService({
    repository: { readInstalledRelease: async () => undefined, readUsableActive: vi.fn() } as unknown as ProfessionalPackRepositoryReader,
    checkEntitlement: async () => undefined,
    grants: { grant } as unknown as MutableCapabilityGrantStore,
    chooseFiles,
  });
  await expect(service.chooseSources({ packId: 'finance-cn', accept: ['txt'], multiple: false, expectedOrigin }))
    .rejects.toMatchObject({ code: 'ACTIVE_RELEASE_MISMATCH' });
  expect(chooseFiles).not.toHaveBeenCalled();
  expect(grant).not.toHaveBeenCalled();
});
