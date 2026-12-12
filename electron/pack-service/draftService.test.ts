// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { ProfessionalPackDraftKey } from '../../src/features/packs/api';

const cryptoState = vi.hoisted(() => ({ available: true, backend: 'keychain' }));
const originalPlatform = process.platform;
vi.mock('electron', () => ({
  app: { isReady: () => true },
  safeStorage: {
    isEncryptionAvailable: () => cryptoState.available,
    getSelectedStorageBackend: () => cryptoState.backend,
    encryptString: (plain: string) => Buffer.from(plain, 'utf8').toString('base64'),
    decryptString: (base64: string) => Buffer.from(base64, 'base64').toString('utf8'),
  },
}));

import { ProfessionalPackDraftService } from './draftService';

let fixture = '';
const origin = { packId: 'math-pack', version: '1.0.0', releaseDigest: 'a'.repeat(64), checkpointVersion: 1 };
const key: ProfessionalPackDraftKey = { packId: 'math-pack', origin, workspaceId: 'workspace-1', taskScope: 'new', viewId: 'main' };
const payload = {
  input: { title: 'DRAFT-NAME-SECRET', source: '/private/SECRET-contract.xlsx', grantIds: ['grant-secret'] },
  jsonDrafts: { 'audit-json': '{"incomplete":' },
};

beforeEach(async () => {
  fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-draft-service-'));
  cryptoState.available = true;
  cryptoState.backend = 'keychain';
});
afterEach(async () => {
  Object.defineProperty(process, 'platform', { value: originalPlatform, configurable: true });
  await fs.rm(fixture, { recursive: true, force: true });
});

function service(validateContext = vi.fn(async () => undefined)) {
  return { service: new ProfessionalPackDraftService(path.join(fixture, 'drafts.json'), { validateContext }), validateContext };
}

describe('ProfessionalPackDraftService encrypted atomic storage', () => {
  it('round-trips encrypted input and raw JSON without plaintext identities or paths', async () => {
    const { service: drafts, validateContext } = service();
    const saved = await drafts.saveDraft({ ...key, payload });
    expect(saved.updatedAt).toBeGreaterThan(0);
    const raw = await fs.readFile(path.join(fixture, 'drafts.json'), 'utf8');
    expect(raw).not.toContain('DRAFT-NAME-SECRET');
    expect(raw).not.toContain('SECRET-contract.xlsx');
    expect(raw).not.toContain('grant-secret');
    expect(raw).not.toContain('math-pack');
    expect(JSON.parse(raw)).toMatchObject({ schemaVersion: 1, encryption: 'safeStorage' });
    expect((await fs.stat(path.join(fixture, 'drafts.json'))).mode & 0o777).toBe(0o600);

    const restored = await drafts.get(key);
    expect(restored).toMatchObject({ key, payload });
    expect(restored?.payload.jsonDrafts['audit-json']).toBe('{"incomplete":');
    expect(validateContext).toHaveBeenCalledWith(key, { requireEntitlement: false });
    expect(validateContext).toHaveBeenCalledWith(key, { requireEntitlement: true });
    await drafts.clear(key);
    expect(await drafts.get(key)).toBeUndefined();
  });

  it('fails closed without strong encryption and never writes plaintext', async () => {
    const { service: drafts } = service();
    Object.defineProperty(process, 'platform', { value: 'linux', configurable: true });
    cryptoState.backend = 'basic_text';
    await expect(drafts.saveDraft({ ...key, payload })).rejects.toThrow('未保存职业包草稿');
    await expect(fs.stat(path.join(fixture, 'drafts.json'))).rejects.toMatchObject({ code: 'ENOENT' });
    cryptoState.available = false;
    await expect(drafts.saveDraft({ ...key, payload })).rejects.toThrow('未保存职业包草稿');
    await expect(fs.stat(path.join(fixture, 'drafts.json'))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('preserves the previous ciphertext after corruption or a failing save', async () => {
    const { service: drafts } = service();
    const target = path.join(fixture, 'drafts.json');
    await fs.writeFile(target, '{corrupted', 'utf8');
    const before = await fs.readFile(target);
    await expect(drafts.get(key)).rejects.toThrow();
    await expect(drafts.saveDraft({ ...key, payload })).rejects.toThrow();
    expect(await fs.readFile(target)).toEqual(before);
  });

  it('rejects invalid contexts and oversized payloads before replacing existing data', async () => {
    const { service: drafts, validateContext } = service(vi.fn(async () => { throw new Error('wrong parent/workspace'); }));
    await expect(drafts.saveDraft({ ...key, payload })).rejects.toThrow('wrong parent/workspace');
    await expect(fs.stat(path.join(fixture, 'drafts.json'))).rejects.toMatchObject({ code: 'ENOENT' });
    expect(validateContext).toHaveBeenCalledWith(key, { requireEntitlement: false });

    const valid = service();
    const oversized = { ...payload, jsonDrafts: { 'audit-json': 'x'.repeat(600 * 1024) } };
    await expect(valid.service.saveDraft({ ...key, payload: oversized })).rejects.toThrow('超过单份大小限制');
  });

  it('isolates drafts by full origin, workspace, task and view', async () => {
    const { service: drafts } = service();
    await drafts.saveDraft({ ...key, payload });
    expect(await drafts.get({ ...key, taskScope: 'other-task' })).toBeUndefined();
    expect(await drafts.get({ ...key, workspaceId: 'workspace-2' })).toBeUndefined();
    expect(await drafts.get({ ...key, viewId: 'other-view' })).toBeUndefined();
    expect(await drafts.get({ ...key, origin: { ...origin, releaseDigest: 'b'.repeat(64) } })).toBeUndefined();
    expect(await drafts.get(key)).toMatchObject({ payload });
  });
});
