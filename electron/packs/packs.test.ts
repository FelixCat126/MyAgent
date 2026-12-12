// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { zipSync } from 'fflate';
import { canonicalJson } from '../../src/features/entitlement/canonical';
import { TEST_RESEARCHER_ROLE_PACK as RESEARCHER_ROLE_PACK } from '../../src/features/rolePacks/testFixtures';
import type { RolePackManifest } from '../../src/features/rolePacks/types';
import { validateProfessionalPackEnvelope } from '../../src/features/packs/manifest';
import type { ProfessionalPackBundleManifest, ProfessionalPackEnvelope } from '../../src/features/packs/types';
import { verifyProfessionalPackArchive } from './archive';
import { PackKeyring, professionalPackReleaseDigest, verifyProfessionalPackEnvelope } from './signature';
import { ProfessionalPackRepository } from './repository';
import { ProfessionalPackCatalogService } from '../pack-service/catalogService';

const generated = generateKeyPairSync('ed25519', { privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
const signingKey = generated.privateKey;
const trustedKey = generated.publicKey;
const keyring = new PackKeyring([{ keyId: 'packs-test-2026', publicKey: trustedKey }]);

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function sha256(value: Uint8Array): string {
  return createHash('sha256').update(value).digest('hex');
}

interface Fixture {
  manifest: ProfessionalPackBundleManifest;
  envelope: ProfessionalPackEnvelope;
  archive: Uint8Array;
  content: Record<string, Buffer>;
}

function fixture(packId = 'signed-researcher', version = '1.0.0', marker = version): Fixture {
  const rolePack = clone(RESEARCHER_ROLE_PACK) as RolePackManifest;
  rolePack.id = packId;
  rolePack.version = version;
  const content: Record<string, Buffer> = {
    'runtime/index.js': Buffer.from(`function run(input) { return { marker: ${JSON.stringify(marker)}, input }; }\n`),
    'templates/report.md': Buffer.from(`# Report ${marker}\n`),
  };
  const manifest: ProfessionalPackBundleManifest = {
    schemaVersion: 1,
    packId,
    version,
    releaseId: `${packId}-${version}`,
    publisherId: 'myagent-official',
    minHostVersion: '1.0.0',
    hostApiVersion: '1.0.0',
    rolePack,
    runtime: { kind: 'quickjs', apiVersion: '1.0.0', entry: 'runtime/index.js', memoryBytes: 8 * 1024 * 1024, timeoutMs: 5000, maxOutputBytes: 1024 * 1024 },
    workspace: {
      schemaVersion: 1,
      views: [{ id: 'main', label: 'Research', controls: [{ kind: 'text', id: 'topic', label: 'Topic', path: 'topic', required: true }] }],
      actions: [{ id: 'run', label: 'Run', operation: 'run', viewId: 'main', requiresConfirmation: true }],
    },
    executions: [{
      id: 'research', operation: 'run', steps: [
        { id: 'engine', title: 'Draft', kind: 'engine', operation: 'run', input: { kind: 'reference', source: 'input', path: '$' }, outputKey: 'draft' },
        { id: 'research', title: 'Research', kind: 'capability', capabilityId: 'web-research', input: { kind: 'step', stepId: 'engine', path: '$.output' }, outputKey: 'evidence' },
        { id: 'review', title: 'Review', kind: 'review', input: { kind: 'step', stepId: 'research', path: '$.output' }, outputKey: 'reviewed', requiresReview: true },
      ],
    }],
    capabilities: [{ id: 'web-research', apiVersion: '1.0.0', permission: 'network.read', hosts: ['research.run'] }],
    files: Object.entries(content).map(([filePath, data]) => ({ path: filePath, size: data.length, sha256: sha256(data) })),
  };
  const signature = sign(null, Buffer.from(canonicalJson(manifest)), signingKey).toString('base64');
  return { manifest, envelope: { manifest, signature: { algorithm: 'Ed25519', keyId: 'packs-test-2026', value: signature } }, archive: zipSync(content), content };
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function rawZip(entries: Array<{ name: string; data?: Uint8Array; mode?: number }>): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const data = Buffer.from(entry.data ?? new Uint8Array());
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x800, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt32LE(crc32(data), 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    const localBytes = Buffer.concat([local, name, data]);
    locals.push(localBytes);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE((3 << 8) | 20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt32LE(crc32(data), 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(((entry.mode ?? 0o100600) << 16) >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    centrals.push(Buffer.concat([central, name]));
    offset += localBytes.length;
  }
  const centralBytes = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBytes.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralBytes, end]);
}

let root = '';

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-signed-packs-'));
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

describe('strict signed professional pack envelope', () => {
  it('verifies Ed25519 over canonical manifest and derives its SHA-256 release digest', () => {
    const value = fixture();
    expect(validateProfessionalPackEnvelope(value.envelope)).toEqual([]);
    const verified = verifyProfessionalPackEnvelope(value.envelope, keyring, { hostVersion: '1.4.0' });
    expect(verified.releaseDigest).toBe(createHash('sha256').update(canonicalJson(value.manifest)).digest('hex'));
    expect(verified.content.releaseDigest).toBe(professionalPackReleaseDigest(value.manifest));
    const reordered = clone(value.envelope);
    reordered.manifest = Object.fromEntries(Object.entries(reordered.manifest).reverse()) as unknown as ProfessionalPackBundleManifest;
    expect(verifyProfessionalPackEnvelope(reordered, keyring).releaseDigest).toBe(verified.releaseDigest);
  });

  it('rejects tampering, unknown keys, wrong keys, incompatible hosts and identity mismatches', () => {
    const value = fixture();
    const tampered = clone(value.envelope);
    tampered.manifest.rolePack.description = 'changed after signing';
    expect(() => verifyProfessionalPackEnvelope(tampered, keyring)).toThrow('signature');
    expect(() => verifyProfessionalPackEnvelope(value.envelope, new PackKeyring())).toThrow('Unknown');
    expect(validateProfessionalPackEnvelope({ ...clone(value.envelope), extra: true }).join(';')).toContain('not allowed');
    const mismatch = clone(value.envelope);
    mismatch.manifest.rolePack.version = '9.0.0';
    expect(validateProfessionalPackEnvelope(mismatch).join(';')).toContain('exactly match');
    const host = clone(value.envelope);
    host.manifest.hostApiVersion = '2.0.0' as never;
    expect(validateProfessionalPackEnvelope(host).join(';')).toContain('incompatible');
    expect(validateProfessionalPackEnvelope(value.envelope, { hostVersion: '0.9.0' }).join(';')).toContain('newer');
  });

  it('enforces permission/capability references and the declarative UI whitelist', () => {
    const value = fixture();
    const permission = clone(value.envelope);
    permission.manifest.capabilities[0].permission = 'files.read';
    expect(validateProfessionalPackEnvelope(permission).join(';')).toContain('not declared');
    const capability = clone(value.envelope);
    capability.manifest.executions[0].steps[1].capabilityId = 'missing';
    expect(validateProfessionalPackEnvelope(capability).join(';')).toContain('must reference');
    const ui = clone(value.envelope);
    (ui.manifest.workspace.views[0].controls[0] as unknown as Record<string, unknown>).kind = 'iframe';
    expect(validateProfessionalPackEnvelope(ui).join(';')).toContain('whitelist');
    const action = clone(value.envelope);
    action.manifest.workspace.actions[0].viewId = 'missing';
    expect(validateProfessionalPackEnvelope(action).join(';')).toContain('unknown view');
    const resultTable = clone(value.envelope);
    resultTable.manifest.workspace.views[0].controls.push({
      kind: 'result-table', id: 'result-rows', label: 'Read-only results', path: 'output.result.rows',
      columns: [{ key: 'result-name', label: 'Name', path: 'name' }],
    });
    expect(validateProfessionalPackEnvelope(resultTable)).toEqual([]);
    const resultTableControl = resultTable.manifest.workspace.views[0].controls[1];
    if (resultTableControl.kind !== 'result-table') throw new Error('result-table fixture missing');
    resultTableControl.columns[0].path = '__proto__.polluted';
    expect(validateProfessionalPackEnvelope(resultTable).join(';')).toContain('path is invalid');
  });

  it('accepts a strict sensitive privacy declaration and rejects weaker classifications', () => {
    const sensitive = clone(fixture().envelope);
    sensitive.manifest.privacy = { classification: 'sensitive' };
    expect(validateProfessionalPackEnvelope(sensitive)).toEqual([]);
    sensitive.manifest.privacy.classification = 'standard' as never;
    expect(validateProfessionalPackEnvelope(sensitive).join(';')).toContain('manifest.privacy');
    const extra = clone(fixture().envelope);
    extra.manifest.privacy = { classification: 'sensitive', redaction: false } as never;
    expect(validateProfessionalPackEnvelope(extra).join(';')).toContain('manifest.privacy');
  });

  it('validates signed execution purpose and ordinary/sensitive delivery scope semantics', () => {
    const preflight = clone(fixture().envelope);
    preflight.manifest.executions[0].purpose = 'preflight';
    expect(validateProfessionalPackEnvelope(preflight)).toEqual([]);

    const delivery = clone(fixture().envelope);
    delivery.manifest.executions[0].operation = 'deliver';
    delivery.manifest.executions[0].purpose = 'delivery';
    delivery.manifest.executions[0].deliveryScope = 'sensitive';
    delivery.manifest.workspace.actions[0].operation = 'deliver';
    expect(validateProfessionalPackEnvelope(delivery)).toEqual([]);

    for (const mutate of [
      (envelope: ProfessionalPackEnvelope) => { envelope.manifest.executions[0].purpose = 'preflight'; envelope.manifest.executions[0].operation = 'deliver'; },
      (envelope: ProfessionalPackEnvelope) => { envelope.manifest.executions[0].purpose = 'delivery'; },
      (envelope: ProfessionalPackEnvelope) => { envelope.manifest.executions[0].deliveryScope = 'ordinary'; },
      (envelope: ProfessionalPackEnvelope) => { envelope.manifest.executions[0].purpose = 'unknown' as never; },
    ]) {
      const invalid = clone(fixture().envelope);
      mutate(invalid);
      expect(validateProfessionalPackEnvelope(invalid)).not.toEqual([]);
    }
  });

  it('allows only literal/input/checkpoint/prior-step execution inputs, never expressions or HTML', () => {
    const expression = clone(fixture().envelope);
    expression.manifest.executions[0].steps[0].input = { kind: 'expression', value: 'process.exit(1)' } as never;
    expect(validateProfessionalPackEnvelope(expression).join(';')).toContain('arbitrary expressions');
    const forward = clone(fixture().envelope);
    forward.manifest.executions[0].steps[0].input = { kind: 'step', stepId: 'review', path: '$.output' };
    expect(validateProfessionalPackEnvelope(forward).join(';')).toContain('prior step');
    const html = clone(fixture().envelope);
    html.manifest.executions[0].steps[0].input = { kind: 'literal', value: '<img src=x onerror=alert(1)>' };
    expect(validateProfessionalPackEnvelope(html).join(';')).toContain('not HTML');
    const fn = clone(fixture().envelope);
    fn.manifest.executions[0].steps[0].input = { kind: 'literal', value: () => 1 };
    expect(validateProfessionalPackEnvelope(fn).join(';')).toContain('声明式 JSON');
  });

  it('enforces manifest size/depth limits and strict release identities', () => {
    const small = fixture();
    expect(validateProfessionalPackEnvelope(small.envelope, { limits: { maxManifestBytes: 64 } }).join(';')).toContain('size limit');
    const deep = clone(fixture().envelope);
    let literal: unknown = 'leaf';
    for (let index = 0; index < 30; index += 1) literal = { value: literal };
    deep.manifest.executions[0].steps[0].input = { kind: 'literal', value: literal };
    expect(validateProfessionalPackEnvelope(deep).join(';')).toContain('depth');
    for (const mutate of [
      (envelope: ProfessionalPackEnvelope) => { envelope.manifest.packId = '../escape'; },
      (envelope: ProfessionalPackEnvelope) => { envelope.manifest.releaseId = '../release'; },
      (envelope: ProfessionalPackEnvelope) => { envelope.manifest.version = '1.0'; },
      (envelope: ProfessionalPackEnvelope) => { envelope.manifest.publisherId = 'untrusted' as never; },
    ]) {
      const invalid = clone(fixture().envelope);
      mutate(invalid);
      expect(validateProfessionalPackEnvelope(invalid)).not.toEqual([]);
    }
  });
});

describe('professional pack ZIP confinement', () => {
  it('verifies each declared file and rejects tampering and undeclared entries', () => {
    const value = fixture();
    expect(verifyProfessionalPackArchive(value.manifest, value.archive).files).toHaveLength(2);
    const changedBytes = Buffer.from(value.content['templates/report.md']);
    changedBytes[0] = 0x21;
    const changed = { ...value.content, 'templates/report.md': changedBytes };
    expect(() => verifyProfessionalPackArchive(value.manifest, zipSync(changed))).toThrow('SHA-256');
    expect(() => verifyProfessionalPackArchive(value.manifest, zipSync({ ...value.content, 'extra.txt': Buffer.from('extra') }))).toThrow();
  });

  it.each(['../escape.txt', '/absolute.txt', 'C:\\\\windows.txt', 'folder//empty.txt', 'CON.txt', 'page.html', 'view.tsx', 'preload.js', 'native.dylib'])('rejects unsafe or forbidden path %s', (entryPath) => {
    const value = fixture();
    expect(() => verifyProfessionalPackArchive(value.manifest, zipSync({ ...value.content, [entryPath]: Buffer.from('bad') }))).toThrow();
  });

  it('rejects duplicates, case collisions, symbolic links and executable modes from central metadata', () => {
    const value = fixture();
    const duplicate = rawZip([
      { name: 'runtime/index.js', data: value.content['runtime/index.js'] },
      { name: 'runtime/index.js', data: value.content['runtime/index.js'] },
    ]);
    expect(() => verifyProfessionalPackArchive(value.manifest, duplicate)).toThrow('Duplicate');
    const collision = rawZip([
      { name: 'docs/A.md', data: Buffer.from('a') },
      { name: 'docs/a.md', data: Buffer.from('a') },
    ]);
    expect(() => verifyProfessionalPackArchive(value.manifest, collision)).toThrow('collision');
    const symlink = rawZip([
      { name: 'runtime/index.js', data: value.content['runtime/index.js'] },
      { name: 'templates/report.md', data: Buffer.from('/etc/passwd'), mode: 0o120777 },
    ]);
    expect(() => verifyProfessionalPackArchive(value.manifest, symlink)).toThrow('symbolic links');
    const executable = rawZip([
      { name: 'runtime/index.js', data: value.content['runtime/index.js'], mode: 0o100755 },
      { name: 'templates/report.md', data: value.content['templates/report.md'] },
    ]);
    expect(() => verifyProfessionalPackArchive(value.manifest, executable)).toThrow('Executable');
  });

  it('rejects native payloads and enforces file count/expanded-size limits before installation', () => {
    const native = fixture();
    native.content['templates/report.md'] = Buffer.from([0x7f, 0x45, 0x4c, 0x46, 1, 2]);
    native.manifest.files = Object.entries(native.content).map(([filePath, data]) => ({ path: filePath, size: data.length, sha256: sha256(data) }));
    expect(() => verifyProfessionalPackArchive(native.manifest, zipSync(native.content))).toThrow('Native');
    const value = fixture();
    expect(() => verifyProfessionalPackArchive(value.manifest, value.archive, { maxFiles: 1 })).toThrow('1-1');
    expect(() => verifyProfessionalPackArchive(value.manifest, value.archive, { maxTotalBytes: 4 })).toThrow('expanded size');
  });
});

describe('side-by-side professional pack repository', () => {
  it('publishes immutable generations, atomically switches, rolls back whole packs and persists state', async () => {
    const repository = new ProfessionalPackRepository({ root, keyring });
    const v1 = fixture('signed-researcher', '1.0.0', 'one');
    const v2 = fixture('signed-researcher', '2.0.0', 'two');
    const first = await repository.install(v1.envelope, v1.archive);
    const firstPath = path.join(root, 'signed-researcher', '1.0.0', first.active!.releaseDigest, 'templates/report.md');
    const before = await fs.readFile(firstPath);
    await repository.install(v2.envelope, v2.archive);
    expect((await repository.readActive('signed-researcher'))?.manifest.version).toBe('2.0.0');
    expect(await fs.readFile(firstPath)).toEqual(before);
    expect(await repository.listReleases('signed-researcher')).toHaveLength(2);
    await fs.writeFile(path.join(root, 'capability-grants.json'), '{"schemaVersion":1,"grants":[]}');
    await fs.writeFile(path.join(root, 'encrypted-drafts.json'), '{"schemaVersion":1,"drafts":[]}');
    expect((await repository.listStates()).map((state) => state.packId)).toEqual(['signed-researcher']);
    const rolledBack = await repository.rollback('signed-researcher', '1.0.0');
    expect(rolledBack.pinned).toBe(true);
    expect((await repository.readActive('signed-researcher'))?.files.find((file) => file.path === 'templates/report.md')?.data).toEqual(v1.content['templates/report.md']);

    const restarted = new ProfessionalPackRepository({ root, keyring });
    expect((await restarted.getState('signed-researcher')).pinned).toBe(true);
    expect((await restarted.readActive('signed-researcher'))?.manifest.version).toBe('1.0.0');
    const v3 = fixture('signed-researcher', '3.0.0', 'three');
    await expect(restarted.install(v3.envelope, v3.archive)).rejects.toThrow('pinned');
    expect((await restarted.getState('signed-researcher')).active?.version).toBe('1.0.0');
    await restarted.install(v3.envelope, v3.archive, { ignorePin: true });
    const pinnedUpgrade = await restarted.getState('signed-researcher');
    expect(pinnedUpgrade).toMatchObject({ status: 'installed', pinned: true, active: { version: '3.0.0' } });
  });

  it('projects an exact verified historical origin after upgrade and revocation without enabling execution', async () => {
    const repository = new ProfessionalPackRepository({ root, keyring });
    const catalog = new ProfessionalPackCatalogService(repository);
    const v1 = fixture('signed-researcher', '1.0.0', 'one');
    const v2 = fixture('signed-researcher', '2.0.0', 'two');
    const installed = await repository.install(v1.envelope, v1.archive);
    const historicalOrigin = installed.active!;
    await repository.install(v2.envelope, v2.archive);

    expect((await catalog.active('signed-researcher'))?.origin.version).toBe('2.0.0');
    expect(await catalog.details(historicalOrigin)).toEqual({ origin: historicalOrigin, manifest: v1.manifest });
    await expect(catalog.details({ ...historicalOrigin, releaseDigest: 'f'.repeat(64) })).rejects.toThrow();

    await repository.transitionState('signed-researcher', { status: 'revoked', error: '发布签名已撤回' });
    await expect(catalog.active('signed-researcher')).rejects.toThrow('已撤回');
    await expect(repository.readInstalledRelease(historicalOrigin)).rejects.toThrow('不能恢复任务');
    expect(await catalog.details(historicalOrigin)).toEqual({ origin: historicalOrigin, manifest: v1.manifest });
  });

  it('keeps failed installs per-pack and never changes the old active release', async () => {
    const repository = new ProfessionalPackRepository({ root, keyring });
    const v1 = fixture('signed-researcher', '1.0.0');
    await repository.install(v1.envelope, v1.archive);
    const activeBefore = (await repository.getState('signed-researcher')).active;
    const invalid = fixture('signed-researcher', '2.0.0');
    invalid.envelope.manifest.rolePack.description = 'tampered';
    const other = fixture('other-pack', '1.0.0');
    const [bad, good] = await Promise.allSettled([
      repository.install(invalid.envelope, invalid.archive),
      repository.install(other.envelope, other.archive),
    ]);
    expect(bad.status).toBe('rejected');
    expect(good.status).toBe('fulfilled');
    expect(await repository.getState('signed-researcher')).toMatchObject({ status: 'failed', active: activeBefore });
    expect(await repository.getState('other-pack')).toMatchObject({ status: 'installed', active: { version: '1.0.0' } });

    const v2 = fixture('signed-researcher', '2.0.0');
    await repository.install(v2.envelope, v2.archive, { activate: false });
    const release = (await repository.listReleases('signed-researcher')).find((item) => item.manifest.version === '2.0.0')!;
    await fs.writeFile(path.join(release.directory, 'runtime/index.js'), 'corrupt');
    await expect(repository.install(v2.envelope, v2.archive)).rejects.toThrow('verification');
    expect((await repository.getState('signed-researcher')).active).toEqual(activeBefore);
    expect((await repository.readActive('signed-researcher'))?.manifest.version).toBe('1.0.0');
  });

  it('revalidates active key files after restart and refuses immutable replacement', async () => {
    const repository = new ProfessionalPackRepository({ root, keyring });
    const value = fixture();
    const installed = await repository.install(value.envelope, value.archive);
    const origin = installed.active!;
    const runtimePath = path.join(root, value.manifest.packId, value.manifest.version, origin.releaseDigest, 'runtime/index.js');
    const original = await fs.readFile(runtimePath);
    const retry = await repository.install(value.envelope, value.archive);
    expect(retry.active).toEqual(origin);
    expect(await fs.readFile(runtimePath)).toEqual(original);
    await fs.writeFile(runtimePath, 'tampered after installation');
    await expect(repository.readActive(value.manifest.packId)).rejects.toThrow('SHA-256');
    await expect(repository.install(value.envelope, value.archive)).rejects.toThrow('SHA-256');
    expect((await repository.getState(value.manifest.packId)).active).toEqual(origin);
    await fs.writeFile(runtimePath, original);
    await fs.writeFile(path.join(root, value.manifest.packId, value.manifest.version, origin.releaseDigest, 'unexpected.txt'), 'extra');
    await expect(repository.readActive(value.manifest.packId)).rejects.toThrow();
  });
});
