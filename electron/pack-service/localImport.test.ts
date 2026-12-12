// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { zipSync } from 'fflate';
import { canonicalJson } from '../../src/features/entitlement/canonical';
import { clearRegisteredPackEntitlementCodesForTests, packEntitlementCodes } from '../../src/features/entitlement/packPolicy';
import type { ProfessionalPackBundleManifest, ProfessionalPackEnvelope } from '../../src/features/packs/types';
import type { RolePackManifest } from '../../src/features/rolePacks/types';
import { PackKeyring, ProfessionalPackRepository } from '../packs';
import { ProfessionalPackLocalImportService, readLocalPackFile, type LocalPackImportProposal } from './localImport';

const keys = generateKeyPairSync('ed25519', { privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
const keyring = new PackKeyring([{ keyId: 'local-import-test', publicKey: keys.publicKey }]);
let fixture = '';
let repository: ProfessionalPackRepository;

function signedPack(version = '1.0.0', expanded = false) {
  const data = Buffer.from(`globalThis.run = () => ({version:${JSON.stringify(version)}});`);
  const rolePack: RolePackManifest = {
    id: 'local-fixture', version, apiVersion: '1.0.0', name: '签名测试职业包', description: '只用于独立测试的职业能力。',
    instructions: { system: '仅处理测试数据。', guidelines: ['保留用户确认。'] },
    intents: [{ id: 'run', name: '测试', description: '执行测试输入', inputSchemaRef: 'input' }],
    schemas: { input: { type: 'object', properties: {} } }, workflows: [], tools: [],
    capabilities: [{ id: 'guidance', name: '指导', description: '测试规则', kind: 'prompt', ref: 'instructions' }],
    permissions: expanded ? ['files.read', 'network.read'] : ['files.read'], templates: [],
    checks: [{ id: 'shape', name: '结构', description: '验证测试输入结构', kind: 'json-schema', schemaRef: 'input' }],
    evalCases: [{ id: 'object', name: '对象输入', checkId: 'shape', input: {}, expected: { passed: true } }],
  };
  const manifest: ProfessionalPackBundleManifest = {
    schemaVersion: 1, packId: rolePack.id, version, releaseId: `fixture-${version}`, publisherId: 'myagent-official',
    minHostVersion: '1.0.0', hostApiVersion: '1.0.0', rolePack,
    runtime: { kind: 'quickjs', apiVersion: '1.0.0', entry: 'runtime.js', memoryBytes: 8 * 1024 * 1024, timeoutMs: 1000, maxOutputBytes: 1024 },
    workspace: { schemaVersion: 1, views: [{ id: 'main', label: '输入', controls: [] }], actions: [{ id: 'run', label: '执行', operation: 'run', viewId: 'main' }] },
    executions: [{ id: 'run', operation: 'run', steps: [{ id: 'engine', title: '执行', kind: 'engine', operation: 'run', input: { kind: 'reference', source: 'input', path: '$' }, outputKey: 'result' }] }],
    capabilities: expanded ? [{ id: 'fixture.network', apiVersion: '1.0.0', permission: 'network.read', hosts: ['example.invalid'] }] : [],
    files: [{ path: 'runtime.js', size: data.length, sha256: createHash('sha256').update(data).digest('hex') }],
  };
  const envelope: ProfessionalPackEnvelope = { manifest, signature: { algorithm: 'Ed25519', keyId: 'local-import-test', value: sign(null, Buffer.from(canonicalJson(manifest)), keys.privateKey).toString('base64') } };
  const archive = zipSync({ 'runtime.js': data });
  const transport = zipSync({ 'envelope.json': Buffer.from(JSON.stringify(envelope)), 'pack.zip': archive });
  return { data, manifest, envelope, archive, transport };
}

beforeEach(async () => {
  fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-local-pack-'));
  repository = new ProfessionalPackRepository({ root: path.join(fixture, 'repository'), keyring, hostVersion: '1.4.0' });
  clearRegisteredPackEntitlementCodesForTests();
});
afterEach(async () => { vi.restoreAllMocks(); clearRegisteredPackEntitlementCodesForTests(); await fs.rm(fixture, { recursive: true, force: true }); });

async function harness(value = signedPack()) {
  const filePath = path.join(fixture, `${value.manifest.version}.myagentpack`);
  await fs.writeFile(filePath, value.transport);
  const choose = vi.fn(async () => ({ canceled: false, filePath }));
  const confirm = vi.fn(async (_proposal: LocalPackImportProposal) => true);
  const checkEntitlement = vi.fn(async (packId: string) => { expect(packEntitlementCodes()).toContain(packId); });
  const service = new ProfessionalPackLocalImportService({ repository, keyring, validationOptions: { hostVersion: '1.4.0' }, chooseFile: choose, confirm, checkEntitlement });
  return { filePath, choose, confirm, checkEntitlement, service, value };
}

describe('local signed professional-pack import', () => {
  it('verifies, authorizes, confirms exact identity/permissions and installs a real immutable release', async () => {
    const h = await harness();
    const result = await h.service.importLocal();
    expect(result).toMatchObject({ ok: true, state: { packId: 'local-fixture', status: 'installed', active: { version: '1.0.0' } } });
    expect(h.confirm).toHaveBeenCalledWith(expect.objectContaining({ packId: 'local-fixture', name: '签名测试职业包', version: '1.0.0', signingKeyId: 'local-import-test', permissions: ['files.read'] }));
    expect(h.checkEntitlement).toHaveBeenCalledTimes(2);
    expect((await repository.readUsableActive('local-fixture'))?.files[0].data).toEqual(h.value.data);
  });

  it('cancels file selection without authorization, confirmation or repository writes', async () => {
    const h = await harness();
    h.choose.mockResolvedValueOnce({ canceled: true, filePath: '' });
    expect(await h.service.importLocal()).toEqual({ ok: true, canceled: true });
    expect(h.checkEntitlement).not.toHaveBeenCalled(); expect(h.confirm).not.toHaveBeenCalled();
    await expect(fs.stat(repository.root)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('cancels permissions confirmation without writing install state', async () => {
    const h = await harness(); h.confirm.mockResolvedValueOnce(false);
    expect(await h.service.importLocal()).toEqual({ ok: true, canceled: true });
    await expect(fs.stat(repository.root)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('rejects a bad signature before registering identity, checking entitlement or creating state', async () => {
    const value = signedPack(); value.envelope.signature.value = Buffer.alloc(64).toString('base64');
    value.transport = zipSync({ 'envelope.json': Buffer.from(JSON.stringify(value.envelope)), 'pack.zip': value.archive });
    const h = await harness(value);
    await expect(h.service.importLocal()).rejects.toThrow('signature');
    expect(packEntitlementCodes()).not.toContain('local-fixture');
    expect(h.checkEntitlement).not.toHaveBeenCalled(); expect(h.confirm).not.toHaveBeenCalled();
    await expect(fs.stat(repository.root)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('rejects a validly signed envelope with corrupted archive files before confirmation or writes', async () => {
    const value = signedPack();
    value.transport = zipSync({ 'envelope.json': Buffer.from(JSON.stringify(value.envelope)), 'pack.zip': zipSync({ 'runtime.js': Buffer.from('tampered code') }) });
    const h = await harness(value);
    await expect(h.service.importLocal()).rejects.toThrow(/size|SHA-256/);
    expect(h.confirm).not.toHaveBeenCalled();
    await expect(fs.stat(repository.root)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('rejects unauthorized installation without writing any repository state', async () => {
    const h = await harness(); h.checkEntitlement.mockRejectedValueOnce(Object.assign(new Error('未授权'), { code: 'ENTITLEMENT_REQUIRED' }));
    await expect(h.service.importLocal()).rejects.toMatchObject({ code: 'ENTITLEMENT_REQUIRED' });
    expect(h.confirm).not.toHaveBeenCalled();
    await expect(fs.stat(repository.root)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('rechecks entitlement after confirmation and refuses a license which became unavailable', async () => {
    const h = await harness();
    h.checkEntitlement.mockResolvedValueOnce(undefined).mockRejectedValueOnce(Object.assign(new Error('授权已失效'), { code: 'ENTITLEMENT_REQUIRED' }));
    await expect(h.service.importLocal()).rejects.toMatchObject({ code: 'ENTITLEMENT_REQUIRED' });
    expect(h.confirm).toHaveBeenCalledTimes(1);
    await expect(fs.stat(repository.root)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('bounds file size before parsing or authorization', async () => {
    const filePath = path.join(fixture, 'large.myagentpack'); await fs.writeFile(filePath, Buffer.alloc(1025));
    await expect(readLocalPackFile(filePath, 1024)).rejects.toThrow('大小限制');
    const h = await harness(); h.choose.mockResolvedValueOnce({ canceled: false, filePath });
    const service = new ProfessionalPackLocalImportService({ repository, keyring, validationOptions: {}, maxBytes: 1024, chooseFile: h.choose, confirm: h.confirm, checkEntitlement: h.checkEntitlement });
    await expect(service.importLocal()).rejects.toThrow('大小限制');
    expect(h.checkEntitlement).not.toHaveBeenCalled();
  });

  it('refuses symlinks, directories and unrelated file extensions', async () => {
    const h = await harness();
    const link = path.join(fixture, 'linked.myagentpack'); await fs.symlink(h.filePath, link);
    await expect(readLocalPackFile(link)).rejects.toMatchObject({ code: 'ELOOP' });
    const directory = path.join(fixture, 'folder.myagentpack'); await fs.mkdir(directory);
    await expect(readLocalPackFile(directory)).rejects.toThrow('普通文件');
    await expect(readLocalPackFile(path.join(fixture, 'input.zip'))).rejects.toThrow('.myagentpack');
  });

  it('installs only the verified in-memory bytes if the selected path changes during confirmation', async () => {
    const h = await harness();
    h.confirm.mockImplementationOnce(async () => { await fs.writeFile(h.filePath, 'replaced after verification'); return true; });
    expect(await h.service.importLocal()).toMatchObject({ ok: true, state: { status: 'installed' } });
    expect((await repository.readActive('local-fixture'))?.files[0].data).toEqual(h.value.data);
  });

  it('requires confirmation of expanded permissions and keeps the old active release when canceled', async () => {
    const first = signedPack(); await repository.install(first.envelope, first.archive);
    const h = await harness(signedPack('2.0.0', true)); h.confirm.mockResolvedValueOnce(false);
    expect(await h.service.importLocal()).toEqual({ ok: true, canceled: true });
    expect(h.confirm).toHaveBeenCalledWith(expect.objectContaining({ currentVersion: '1.0.0', permissions: ['files.read', 'network.read'], hosts: ['example.invalid'], expansion: { expanded: true, permissions: ['network.read'], capabilities: ['fixture.network'], hosts: ['fixture.network:example.invalid'] } }));
    expect(await repository.getState('local-fixture')).toMatchObject({ status: 'installed', active: { version: '1.0.0' } });
  });

  it.each(['pinned', 'downgrade', 'revoked', 'disabled'])('preserves %s installation policy without an override', async policy => {
    const first = signedPack('2.0.0'); await repository.install(first.envelope, first.archive);
    if (policy === 'pinned') await repository.setPinned('local-fixture', true);
    if (policy === 'revoked' || policy === 'disabled') await repository.transitionState('local-fixture', { status: policy });
    const h = await harness(signedPack(policy === 'downgrade' ? '1.0.0' : '3.0.0'));
    const before = await repository.getState('local-fixture');
    await expect(h.service.importLocal()).rejects.toThrow();
    expect(h.confirm).not.toHaveBeenCalled();
    expect(await repository.getState('local-fixture')).toEqual(before);
  });

  it('refuses pin changes made while confirmation was open', async () => {
    const first = signedPack(); await repository.install(first.envelope, first.archive);
    const h = await harness(signedPack('2.0.0'));
    h.confirm.mockImplementationOnce(async () => { await repository.setPinned('local-fixture', true); return true; });
    await expect(h.service.importLocal()).rejects.toThrow('锁定');
    expect(await repository.getState('local-fixture')).toMatchObject({ pinned: true, status: 'installed', active: { version: '1.0.0' } });
  });

  it('coalesces concurrent requests into one file selection and install', async () => {
    const h = await harness(); const install = vi.spyOn(repository, 'install');
    const first = h.service.importLocal(); const second = h.service.importLocal();
    expect(first).toBe(second); await Promise.all([first, second]);
    expect(h.choose).toHaveBeenCalledTimes(1); expect(h.confirm).toHaveBeenCalledTimes(1); expect(install).toHaveBeenCalledTimes(1);
  });
});
