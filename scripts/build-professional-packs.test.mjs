import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { orchestrateProfessionalPacks, parseBatchPackArguments } from './build-professional-packs.mjs';

function signedFixture(packId) {
  const version = packId === 'lawyer-cn' ? '1.8.0' : '1.0.0';
  const releaseId = `${packId}-${version}-test`;
  return {
    packId,
    version,
    releaseId,
    outputPath: `/unused/${packId}.myagentpack`,
    catalogPath: `/unused/${packId}.catalog.json`,
    archiveSha256: 'a'.repeat(64),
    catalogItem: {
      packId,
      name: packId,
      description: `${packId} test fixture`,
      publisherId: 'myagent-official',
      latest: { packId, version, releaseId },
      archiveSha256: 'a'.repeat(64),
      archiveBytes: 10,
      publishedAt: '2026-01-01T00:00:00.000Z',
    },
  };
}

test('batch publishing requires explicit unique pack IDs', () => {
  assert.throws(() => parseBatchPackArguments([]), /Usage/);
  assert.throws(() => parseBatchPackArguments(['--all']), /不允许/);
  assert.throws(() => parseBatchPackArguments(['finance-cn', 'finance-cn']), /重复/);
  assert.deepEqual(parseBatchPackArguments(['--pack', 'finance-cn', 'ip-cn', '--overwrite']), {
    packIds: ['finance-cn', 'ip-cn'],
    overwrite: true,
  });
});

test('check/sign failures are isolated and the total catalog merges only actual successes', async (t) => {
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-batch-orchestration-'));
  t.after(() => fs.rm(temporary, { recursive: true, force: true }));
  const releaseRoot = path.join(temporary, 'release');
  await fs.mkdir(path.join(releaseRoot, 'finance-cn'), { recursive: true });
  const historicalArchive = path.join(releaseRoot, 'finance-cn', 'old.myagentpack');
  await fs.writeFile(historicalArchive, 'historical release bytes');
  const old = Object.fromEntries(['finance-cn', 'ip-cn', 'customs-trade-cn', 'lawyer-cn'].map((packId) => {
    const item = signedFixture(packId).catalogItem;
    return [packId, {
      ...item,
      description: `previous ${packId}`,
      latest: { ...item.latest, releaseId: `${packId}-previous` },
      publishedAt: '2025-12-01T00:00:00.000Z',
    }];
  }));
  await fs.writeFile(path.join(releaseRoot, 'catalog.json'), JSON.stringify({
    schemaVersion: 1,
    generatedAt: '2026-01-01T00:00:00.000Z',
    packs: Object.values(old),
  }));
  const checks = [];
  const signs = [];
  const summary = await orchestrateProfessionalPacks({
    packIds: ['finance-cn', 'ip-cn', 'lawyer-cn', 'bid-cn'],
    packagesRoot: path.join(temporary, 'sources'),
    releaseRoot,
    now: () => new Date('2026-01-02T00:00:00.000Z'),
    runCheck: async (directory, { packId }) => {
      checks.push(packId);
      assert.equal(directory, path.join(temporary, 'sources', packId));
      if (packId === 'finance-cn') throw new Error('synthetic check failure');
    },
    signPack: async (directory, { packId }) => {
      signs.push(packId);
      if (packId === 'lawyer-cn') throw new Error('synthetic signing failure');
      return signedFixture(packId);
    },
  });
  assert.equal(summary.ok, false);
  assert.deepEqual(checks, ['finance-cn', 'ip-cn', 'lawyer-cn', 'bid-cn']);
  assert.deepEqual(signs, ['ip-cn', 'lawyer-cn', 'bid-cn']);
  assert.deepEqual(summary.results.map((result) => [result.packId, result.check, result.sign]), [
    ['finance-cn', 'failed', 'skipped'],
    ['ip-cn', 'passed', 'signed'],
    ['lawyer-cn', 'passed', 'failed'],
    ['bid-cn', 'passed', 'signed'],
  ]);
  assert.equal(summary.catalog.schemaVersion, 1);
  assert.deepEqual(summary.catalog.packs.map((item) => item.packId), [
    'finance-cn', 'ip-cn', 'customs-trade-cn', 'lawyer-cn', 'bid-cn',
  ]);
  const byPackId = new Map(summary.catalog.packs.map((item) => [item.packId, item]));
  assert.deepEqual(byPackId.get('finance-cn'), old['finance-cn']);
  assert.deepEqual(byPackId.get('customs-trade-cn'), old['customs-trade-cn']);
  assert.deepEqual(byPackId.get('lawyer-cn'), old['lawyer-cn']);
  assert.deepEqual(byPackId.get('ip-cn'), signedFixture('ip-cn').catalogItem);
  assert.deepEqual(byPackId.get('bid-cn'), signedFixture('bid-cn').catalogItem);
  assert.equal(summary.catalog.generatedAt, '2026-01-02T00:00:00.000Z');
  const catalog = JSON.parse(await fs.readFile(summary.catalogPath, 'utf8'));
  assert.deepEqual(catalog, summary.catalog);
  assert.equal(await fs.readFile(historicalArchive, 'utf8'), 'historical release bytes');
  assert.deepEqual((await fs.readdir(releaseRoot)).filter((name) => /^\.catalog-.*\.tmp$/.test(name)), []);
});

test('an all-failure batch does not create or replace a catalog', async (t) => {
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-batch-failure-'));
  t.after(() => fs.rm(temporary, { recursive: true, force: true }));
  const releaseRoot = path.join(temporary, 'release');
  await fs.mkdir(releaseRoot, { recursive: true });
  const catalogPath = path.join(releaseRoot, 'catalog.json');
  await fs.writeFile(catalogPath, 'previous-good-catalog');
  const summary = await orchestrateProfessionalPacks({
    packIds: ['finance-cn'],
    packagesRoot: path.join(temporary, 'sources'),
    releaseRoot,
    runCheck: async () => { throw new Error('not ready'); },
    signPack: async () => { throw new Error('must not sign'); },
  });
  assert.equal(summary.ok, false);
  assert.equal(summary.catalogPath, undefined);
  assert.equal(await fs.readFile(catalogPath, 'utf8'), 'previous-good-catalog');
});
