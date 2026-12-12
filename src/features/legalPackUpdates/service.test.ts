// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateKeyPairSync, sign, createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { LegalPackUpdateService } from './service';
import { legalPackResourcePath } from './resource';
import { canonicalJson } from '../entitlement/canonical';
import { TEST_RESEARCHER_ROLE_PACK } from '../rolePacks/testFixtures';
import type { LegalPackBundle } from './types';

const { privateKey, publicKey } = generateKeyPairSync('ed25519', { publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
let fixture = '';
beforeEach(async () => { fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-pack-update-')); });
afterEach(async () => { await fs.rm(fixture, { recursive: true, force: true }); });

function bundle(version = '1.6.1'): LegalPackBundle {
  const resource = Buffer.from('updated-template');
  const document = {
    schemaVersion: 1 as const, packId: 'lawyer-cn' as const, version, apiVersion: '1.0.0',
    manifest: { ...TEST_RESEARCHER_ROLE_PACK, id: 'lawyer-cn', name: '中国执业律师', version },
    resources: [{ path: 'legal-forms/sale-contract/complaint-template.docx', sha256: createHash('sha256').update(resource).digest('hex'), contentBase64: resource.toString('base64') }],
    signature: { algorithm: 'Ed25519' as const, keyId: 'myagent-license-2026', value: '' },
  };
  const { signature, ...payload } = document;
  document.signature.value = sign(null, Buffer.from(canonicalJson(payload)), privateKey).toString('base64');
  return document;
}

describe('signed lawyer pack updates', () => {
  it('installs a signed bundle and activates its resources atomically', async () => {
    const installManifest = vi.fn(async () => undefined);
    const service = new LegalPackUpdateService({ root: fixture, publicKey, keyId: 'myagent-license-2026', installManifest, currentVersion: async () => '1.6.0' });
    const result = await service.apply(bundle());
    expect(result).toEqual({ version: '1.6.1', updated: true });
    expect(installManifest).toHaveBeenCalledWith(expect.objectContaining({ version: '1.6.1' }), true);
    const resource = await legalPackResourcePath(fixture, 'legal-forms/sale-contract/complaint-template.docx');
    expect(await fs.readFile(resource!, 'utf8')).toBe('updated-template');
  });

  it('rejects tampering and path traversal without changing the active version', async () => {
    const installManifest = vi.fn(async () => undefined);
    const service = new LegalPackUpdateService({ root: fixture, publicKey, keyId: 'myagent-license-2026', installManifest, currentVersion: async () => '1.6.0' });
    const invalid = bundle();
    invalid.resources[0].contentBase64 = Buffer.from('tampered').toString('base64');
    await expect(service.apply(invalid)).rejects.toThrow('哈希');
    const traversal = bundle();
    traversal.resources[0].path = '../outside';
    await expect(service.apply(traversal)).rejects.toThrow('资源路径');
    expect(installManifest).not.toHaveBeenCalled();
    expect(await legalPackResourcePath(fixture, 'legal-forms/sale-contract/complaint-template.docx')).toBeUndefined();
  });

  it('does not reinstall an older or identical version', async () => {
    const installManifest = vi.fn(async () => undefined);
    const service = new LegalPackUpdateService({ root: fixture, publicKey, keyId: 'myagent-license-2026', installManifest, currentVersion: async () => '1.6.1' });
    expect(await service.apply(bundle('1.6.0'))).toEqual({ version: '1.6.1', updated: false });
    expect(installManifest).not.toHaveBeenCalled();
  });
});
