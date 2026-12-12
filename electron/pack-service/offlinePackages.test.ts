// @vitest-environment node
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { loadProfessionalPackKeyring } from './localKeyring';
import { verifyProfessionalPackEnvelope } from '../packs/signature';
import { verifyProfessionalPackArchive } from '../packs/archive';
import { readPortalBundle } from '../pack-portal/bundle';

vi.mock('electron', () => ({ app: { getPath: () => '/tmp' }, BrowserWindow: class {}, ipcMain: { handle: vi.fn() } }));
vi.mock('../ipc/researchBrowser', () => ({ ResearchBrowserSession: class { async close() {} } }));
vi.mock('../ipc/evidenceRepository', () => ({ registerEvidenceArtifactNow: vi.fn() }));

import { PACK_CAPABILITY_ADAPTER_IDS } from '../pack-capability-adapters/index';
import { LEGAL_PACK_CAPABILITY_ADAPTER_IDS } from '../pack-capability-adapters/legal';

const EXPECTED = [
  'finance-cn', 'ip-cn', 'lawyer-cn', 'medical-research-cn',
];

describe('offline professional pack installers', () => {
  it('loads both development trust entries without replacing the old key', async () => {
    const keyring = await loadProfessionalPackKeyring(process.cwd());
    expect(keyring.has('myagent-community-development-2026')).toBe(true);
    expect(keyring.has('myagent-community-offline-2026')).toBe(true);
  });

  it.each(EXPECTED)('%s has a trusted signature and valid archive contents', async (packId) => {
    const catalog = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'release-packs', 'catalog.json'), 'utf8')) as {
      packs: Array<{ packId: string; archiveSha256: string; archiveBytes: number; latest: { version: string; releaseId: string } }>;
    };
    const entry = catalog.packs.find((candidate) => candidate.packId === packId);
    expect(entry).toBeDefined();
    const filePath = path.join(process.cwd(), 'release-packs', packId, `${entry!.latest.version}.myagentpack`);
    const bytes = fs.readFileSync(filePath);
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(entry!.archiveSha256);
    expect(bytes.length).toBe(entry!.archiveBytes);
    const { envelope, archive } = readPortalBundle(bytes);
    const keyring = await loadProfessionalPackKeyring(process.cwd());
    const verified = verifyProfessionalPackEnvelope(envelope, keyring, {
      hostVersion: '1.5.0',
      allowedCapabilityIds: [...PACK_CAPABILITY_ADAPTER_IDS, ...LEGAL_PACK_CAPABILITY_ADAPTER_IDS],
    });
    expect(verified.manifest.packId).toBe(packId);
    expect(verified.manifest.version).toBe(entry!.latest.version);
    expect(verified.manifest.releaseId).toBe(entry!.latest.releaseId);
    expect(['myagent-community-offline-2026', 'myagent-local-full-2026']).toContain(verified.envelope.signature.keyId);
    expect(verifyProfessionalPackArchive(verified.manifest, archive).files.length).toBeGreaterThan(0);
  });
});
