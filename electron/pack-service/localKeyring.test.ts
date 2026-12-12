// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { generateKeyPairSync, sign } from 'node:crypto';
import { canonicalProfessionalPackManifest } from '../../src/features/packs/manifest';
import type { ProfessionalPackBundleManifest } from '../../src/features/packs/types';
import { loadProfessionalPackKeyring, MAX_PROFESSIONAL_PACK_KEYRING_BYTES } from './localKeyring';

const first = generateKeyPairSync('ed25519', { publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
const second = generateKeyPairSync('ed25519', { publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
let root = '';
let bundled = '';

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-local-keyring-'));
  bundled = path.join(root, 'resources', 'professional-pack-keys', 'community-development.json');
  for (const key of ['MYAGENT_PACK_PUBLIC_KEY', 'MYAGENT_PACK_PUBLIC_KEY_PATH', 'MYAGENT_PACK_KEY_ID']) vi.stubEnv(key, undefined);
});
afterEach(async () => { vi.unstubAllEnvs(); await fs.rm(root, { recursive: true, force: true }); });

async function config(keys: unknown[]): Promise<void> {
  await fs.mkdir(path.dirname(bundled), { recursive: true });
  await fs.writeFile(bundled, JSON.stringify({ schemaVersion: 1, keys }));
}

describe('local professional pack keyring', () => {
  it('loads the fixed bundled public signing key and verifies signatures', async () => {
    await config([{ keyId: 'community-dev', publicKey: first.publicKey }]);
    const keyring = await loadProfessionalPackKeyring(root);
    const manifest = { publisherId: 'myagent-official' } as ProfessionalPackBundleManifest;
    const signature = sign(null, Buffer.from(canonicalProfessionalPackManifest(manifest)), first.privateKey).toString('base64');
    expect(keyring.has('community-dev')).toBe(true);
    expect(keyring.verify(manifest, { algorithm: 'Ed25519', keyId: 'community-dev', value: signature })).toBe(true);
  });

  it('allows the default file to be absent and never scans neighboring JSON keys', async () => {
    await fs.mkdir(path.dirname(bundled), { recursive: true });
    await fs.writeFile(path.join(path.dirname(bundled), 'untrusted.json'), JSON.stringify({ schemaVersion: 1, keys: [{ keyId: 'stray-key', publicKey: first.publicKey }] }));
    const keyring = await loadProfessionalPackKeyring(root);
    expect(keyring.has('stray-key')).toBe(false);
  });

  it('preserves the explicit environment PEM and default key ID', async () => {
    vi.stubEnv('MYAGENT_PACK_PUBLIC_KEY', first.publicKey.replace(/\n/g, '\\n'));
    expect((await loadProfessionalPackKeyring(root)).has('myagent-pack-2026')).toBe(true);
  });

  it('loads an explicitly configured public key path before the inline environment value', async () => {
    const configured = path.join(root, 'environment.pem');
    await fs.writeFile(configured, first.publicKey);
    vi.stubEnv('MYAGENT_PACK_PUBLIC_KEY_PATH', configured);
    vi.stubEnv('MYAGENT_PACK_PUBLIC_KEY', 'this inline value must be ignored');
    vi.stubEnv('MYAGENT_PACK_KEY_ID', 'environment-key');
    expect((await loadProfessionalPackKeyring(root)).has('environment-key')).toBe(true);
  });

  it('never replaces a bundled trust entry with a conflicting environment key', async () => {
    await config([{ keyId: 'community-dev', publicKey: first.publicKey }]);
    vi.stubEnv('MYAGENT_PACK_KEY_ID', 'community-dev');
    vi.stubEnv('MYAGENT_PACK_PUBLIC_KEY', second.publicKey);
    await expect(loadProfessionalPackKeyring(root)).rejects.toThrow('不能覆盖已有公钥');
  });

  it('deduplicates an identical environment key without changing its trust entry', async () => {
    await config([{ keyId: 'community-dev', publicKey: first.publicKey }]);
    vi.stubEnv('MYAGENT_PACK_KEY_ID', 'community-dev');
    vi.stubEnv('MYAGENT_PACK_PUBLIC_KEY', first.publicKey.replace(/\n/g, '\\n'));
    expect((await loadProfessionalPackKeyring(root)).has('community-dev')).toBe(true);
  });

  it.each([
    { keyId: 'private-key', publicKey: first.privateKey },
    { keyId: 'extra-secret', publicKey: first.publicKey, privateKey: first.privateKey },
    { keyId: 'revoked', publicKey: first.publicKey, revoked: true },
    { keyId: 'foreign', publicKey: first.publicKey, publisherId: 'untrusted-publisher' },
  ])('rejects non-public or unsupported key entry $keyId', async entry => {
    await config([entry]);
    await expect(loadProfessionalPackKeyring(root)).rejects.toThrow();
  });

  it('rejects private PEM provided through the environment instead of deriving a public key', async () => {
    vi.stubEnv('MYAGENT_PACK_PUBLIC_KEY', first.privateKey);
    await expect(loadProfessionalPackKeyring(root)).rejects.toThrow('只接受公钥');
  });

  it('rejects malformed JSON and unknown top-level fields', async () => {
    await fs.mkdir(path.dirname(bundled), { recursive: true });
    await fs.writeFile(bundled, '{ broken');
    await expect(loadProfessionalPackKeyring(root)).rejects.toThrow('有效 JSON');
    await fs.writeFile(bundled, JSON.stringify({ schemaVersion: 1, keys: [], privateKey: first.privateKey }));
    await expect(loadProfessionalPackKeyring(root)).rejects.toThrow('格式无效');
  });

  it('rejects oversized bundled or explicit key files before reading their payloads', async () => {
    await fs.mkdir(path.dirname(bundled), { recursive: true });
    await fs.writeFile(bundled, Buffer.alloc(MAX_PROFESSIONAL_PACK_KEYRING_BYTES + 1));
    await expect(loadProfessionalPackKeyring(root)).rejects.toThrow('64 KiB');
    await fs.rm(bundled);
    const configured = path.join(root, 'oversized.pem');
    await fs.writeFile(configured, Buffer.alloc(MAX_PROFESSIONAL_PACK_KEYRING_BYTES + 1));
    vi.stubEnv('MYAGENT_PACK_PUBLIC_KEY_PATH', configured);
    await expect(loadProfessionalPackKeyring(root)).rejects.toThrow('64 KiB');
  });

  it('rejects directories and symlinked key files', async () => {
    await fs.mkdir(bundled, { recursive: true });
    await expect(loadProfessionalPackKeyring(root)).rejects.toThrow('普通文件');
    await fs.rm(bundled, { recursive: true });
    const target = path.join(root, 'target.json');
    await fs.writeFile(target, JSON.stringify({ schemaVersion: 1, keys: [] }));
    await fs.symlink(target, bundled);
    await expect(loadProfessionalPackKeyring(root)).rejects.toThrow();
  });
});
