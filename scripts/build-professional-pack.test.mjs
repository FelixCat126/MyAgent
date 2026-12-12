import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateKeyPairSync } from 'node:crypto';
import {
  PROFESSIONAL_PACKAGES_ROOT,
  REPO_ROOT,
  discoverProfessionalPackSources,
  loadPackBuildContracts,
  packManifestValidationOptions,
  readProfessionalPackManifest,
  resolveProfessionalPackDirectory,
  validateProfessionalPackSource,
  writeProfessionalPackRelease,
  buildProfessionalPack,
} from './build-professional-pack.mjs';

test('signs an independent release and verifies it with the exported public key', async () => {
  const fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-pack-signing-'));
  try {
    const keys = generateKeyPairSync('ed25519', { privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
    const privateKeyPath = path.join(fixture, 'private.pem');
    await fs.writeFile(privateKeyPath, keys.privateKey, { mode: 0o600 });
    const signed = await buildProfessionalPack({ packDirectory: path.join(PROFESSIONAL_PACKAGES_ROOT, 'lawyer-cn'), privateKeyPath, keyId: 'signing-regression', releaseRoot: path.join(fixture, 'releases') });
    const contracts = await loadPackBuildContracts();
    const bundle = contracts.readPortalBundle(await fs.readFile(signed.outputPath));
    const verified = contracts.verifyProfessionalPackEnvelope(bundle.envelope, new contracts.PackKeyring([{ keyId: 'signing-regression', publicKey: keys.publicKey }]), await packManifestValidationOptions());
    assert.equal(verified.manifest.packId, 'lawyer-cn');
    assert.ok(contracts.verifyProfessionalPackArchive(verified.manifest, bundle.archive).files.length);
  } finally { await fs.rm(fixture, { recursive: true, force: true }); }
});

const existing = [
  'audit-assurance-cn', 'bid-cn', 'compliance-cn', 'construction-cost-cn', 'customs-trade-cn', 'finance-cn',
  'forensic-accounting-cn', 'hr-payroll-cn', 'insurance-claims-cn', 'ip-cn', 'lawyer-cn', 'tax-cn',
];

test('source discovery auto-detects pack.json/manifest.json and versions', async () => {
  const discovered = new Map((await discoverProfessionalPackSources()).map((source) => [source.packId, source]));
  for (const packId of existing) {
    assert.ok(discovered.has(packId));
    assert.equal(discovered.get(packId).fileName, packId === 'finance-cn' ? 'pack.json' : 'manifest.json');
    assert.equal(discovered.get(packId).manifest.packId, packId);
    assert.ok(discovered.get(packId).manifest.version);
  }
  assert.equal(await resolveProfessionalPackDirectory('finance-cn'), path.join(PROFESSIONAL_PACKAGES_ROOT, 'finance-cn'));
  assert.equal(REPO_ROOT, path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'));
});

test('all independent sources pass the actual host validators and hashes', async () => {
  for (const packId of existing) {
    const prepared = await validateProfessionalPackSource(path.join(PROFESSIONAL_PACKAGES_ROOT, packId));
    assert.equal(prepared.manifest.packId, packId);
    assert.equal(Object.keys(prepared.entries).length, prepared.manifest.files.length);
  }
});

test('full host validation rejects Host API, unknown capabilities and unsafe paths', async () => {
  const { manifest } = await readProfessionalPackManifest(path.join(PROFESSIONAL_PACKAGES_ROOT, 'finance-cn'));
  const contracts = await loadPackBuildContracts();
  const options = await packManifestValidationOptions();
  const wrongHost = structuredClone(manifest);
  wrongHost.hostApiVersion = '2.0.0';
  assert.throws(() => contracts.assertProfessionalPackBundleManifest(wrongHost, options), /hostApiVersion|incompatible/);
  const unknownCapability = structuredClone(manifest);
  unknownCapability.capabilities[0].id = 'not.registered';
  assert.throws(() => contracts.assertProfessionalPackBundleManifest(unknownCapability, options), /not registered|must reference/);
  const unsafePath = structuredClone(manifest);
  unsafePath.files[0].path = '../escape.js';
  assert.throws(() => contracts.assertProfessionalPackBundleManifest(unsafePath, options), /path|Path/);
});

test('packId must match the source directory before any file is signed', async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-pack-identity-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const { manifest } = await readProfessionalPackManifest(path.join(PROFESSIONAL_PACKAGES_ROOT, 'finance-cn'));
  await fs.writeFile(path.join(directory, 'pack.json'), JSON.stringify(manifest));
  await assert.rejects(validateProfessionalPackSource(directory), /packId 必须与目录名一致/);
});

test('same-version release files are never overwritten by default', async (t) => {
  const outputDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-release-write-'));
  t.after(() => fs.rm(outputDirectory, { recursive: true, force: true }));
  const input = {
    outputDirectory,
    version: '1.0.0',
    archive: Buffer.from('first-signed-archive'),
    catalogItem: { packId: 'finance-cn', version: '1.0.0' },
  };
  const written = await writeProfessionalPackRelease(input);
  await assert.rejects(writeProfessionalPackRelease({ ...input, archive: Buffer.from('replacement') }), /默认拒绝覆盖/);
  assert.equal(await fs.readFile(written.archivePath, 'utf8'), 'first-signed-archive');
  const overwritten = await writeProfessionalPackRelease({ ...input, archive: Buffer.from('explicit-replacement'), overwrite: true });
  assert.equal(await fs.readFile(overwritten.archivePath, 'utf8'), 'explicit-replacement');
});

test('explicit pack selection rejects traversal and invalid identifiers', async () => {
  await assert.rejects(resolveProfessionalPackDirectory('../finance-cn'), /ID 无效/);
  await assert.rejects(resolveProfessionalPackDirectory('/tmp/finance-cn'), /ID 无效/);
});
