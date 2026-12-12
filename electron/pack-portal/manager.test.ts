// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { zipSync } from 'fflate';
import { canonicalJson } from '../../src/features/entitlement/canonical';
import type { PackCatalogItem, PackDownloadTicket, ProfessionalPackBundleManifest, ProfessionalPackEnvelope } from '../../src/features/packs/types';
import { TEST_RESEARCHER_ROLE_PACK as RESEARCHER_ROLE_PACK } from '../../src/features/rolePacks/testFixtures';
import type { RolePackManifest } from '../../src/features/rolePacks/types';
import { PackKeyring } from '../packs/signature';
import { ProfessionalPackRepository } from '../packs/repository';
import { PackPortalManager } from './manager';

const generated = generateKeyPairSync('ed25519', { privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
const keyring = new PackKeyring([{ keyId: 'portal-test', publicKey: generated.publicKey }]);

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
  transport: Uint8Array;
  content: Record<string, Buffer>;
}

function fixture(
  packId = 'portal-researcher',
  version = '1.0.0',
  mutate?: (manifest: ProfessionalPackBundleManifest) => void,
): Fixture {
  const rolePack = clone(RESEARCHER_ROLE_PACK) as RolePackManifest;
  rolePack.id = packId;
  rolePack.version = version;
  const content = {
    'runtime/index.js': Buffer.from(`function run(input) { return { marker: ${JSON.stringify(version)}, input }; }\n`),
    'templates/report.md': Buffer.from(`# Report ${version}\n`),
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
  mutate?.(manifest);
  const envelope: ProfessionalPackEnvelope = {
    manifest,
    signature: { algorithm: 'Ed25519', keyId: 'portal-test', value: sign(null, Buffer.from(canonicalJson(manifest)), generated.privateKey).toString('base64') },
  };
  const archive = zipSync(content);
  const transport = zipSync({
    'envelope.json': Buffer.from(JSON.stringify(envelope)),
    'pack.zip': archive,
  });
  return { manifest, envelope, archive, transport, content };
}

let root = '';
let repository: ProfessionalPackRepository;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-pack-portal-'));
  repository = new ProfessionalPackRepository({ root, keyring, hostVersion: '1.4.0' });
});

afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  await fs.rm(root, { recursive: true, force: true });
});

function harness() {
  let items: PackCatalogItem[] = [];
  const tickets = new Map<string, PackDownloadTicket>();
  const payloads = new Map<string, Uint8Array>();
  const catalogReader = vi.fn(async () => ({ generatedAt: '2026-11-02T00:00:00Z', packs: clone(items) }));
  const ticketReader = vi.fn(async (_packId: string, releaseId: string): Promise<PackDownloadTicket> => {
    const ticket = tickets.get(releaseId);
    if (!ticket) throw new Error(`No ticket for ${releaseId}`);
    return clone(ticket);
  });
  const fetchMock = vi.fn(async (input: string | URL | Request): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const payload = payloads.get(url);
    if (!payload) return new Response(null, { status: 404 });
    return new Response(new Uint8Array(payload), { status: 200 });
  });
  const assertEntitlementEnabled = vi.fn(async (_packId: string) => undefined);
  const manager = new PackPortalManager({
    repository,
    hostVersion: '1.4.0',
    allowedDownloadHosts: ['cdn.example.com'],
    now: () => Date.parse('2026-11-02T00:00:00Z'),
    catalogReader,
    ticketReader,
    assertEntitlementEnabled,
    fetchImpl: fetchMock as unknown as typeof fetch,
  });
  const offer = (
    value: Fixture,
    itemPatch: Partial<PackCatalogItem> = {},
    ticketPatch: Partial<PackDownloadTicket> = {},
  ): { item: PackCatalogItem; ticket: PackDownloadTicket } => {
    const item: PackCatalogItem = {
      packId: value.manifest.packId,
      name: value.manifest.rolePack.name,
      description: value.manifest.rolePack.description,
      publisherId: 'myagent-official',
      latest: clone(value.manifest),
      archiveSha256: sha256(value.transport),
      archiveBytes: value.transport.byteLength,
      publishedAt: '2026-11-02T00:00:00Z',
      ...itemPatch,
    };
    const ticket: PackDownloadTicket = {
      packId: value.manifest.packId,
      releaseId: value.manifest.releaseId,
      downloadUrl: `https://cdn.example.com/${value.manifest.releaseId}.myagentpack`,
      archiveSha256: item.archiveSha256,
      archiveBytes: item.archiveBytes,
      expiresAt: '2099-01-01T00:00:00Z',
      ...ticketPatch,
    };
    items = [...items.filter((existing) => existing.packId !== item.packId), item];
    tickets.set(ticket.releaseId, ticket);
    payloads.set(ticket.downloadUrl, value.transport);
    return { item, ticket };
  };
  return { manager, catalogReader, ticketReader, fetchMock, assertEntitlementEnabled, offer, payloads };
}

describe('PackPortalManager secure download', () => {
  it('reads public catalogs, deduplicates per-pack installs, and verifies a real signed download', async () => {
    const h = harness();
    const value = fixture();
    h.offer(value);
    await h.manager.catalog();
    expect(h.assertEntitlementEnabled).not.toHaveBeenCalled();

    let releaseDownload!: () => void;
    const gate = new Promise<void>((resolve) => { releaseDownload = resolve; });
    h.fetchMock.mockImplementationOnce(async () => {
      await gate;
      return new Response(new Uint8Array(value.transport), { status: 200 });
    });
    const first = h.manager.install(value.manifest.packId, value.manifest.releaseId);
    const duplicate = h.manager.install(value.manifest.packId, value.manifest.releaseId);
    await vi.waitFor(() => expect(h.fetchMock).toHaveBeenCalledTimes(1));
    releaseDownload();
    const [installed, same] = await Promise.all([first, duplicate]);
    expect(installed).toEqual(same);
    expect(installed).toMatchObject({ status: 'installed', active: { packId: value.manifest.packId, version: '1.0.0' }, progress: 100 });
    expect(h.assertEntitlementEnabled).toHaveBeenCalledWith(value.manifest.packId);
    expect(h.assertEntitlementEnabled.mock.invocationCallOrder[0]).toBeLessThan(h.ticketReader.mock.invocationCallOrder[0]);
    expect(h.ticketReader).toHaveBeenCalledTimes(1);
    expect(h.fetchMock).toHaveBeenCalledTimes(1);
    expect((await repository.readActive(value.manifest.packId))?.manifest.releaseId).toBe(value.manifest.releaseId);
    expect(h.fetchMock).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ redirect: 'error' }));
  });

  it('rejects a bad streaming SHA without changing the active release', async () => {
    const h = harness();
    const first = fixture();
    h.offer(first);
    await h.manager.install(first.manifest.packId);
    const second = fixture(first.manifest.packId, '2.0.0');
    const offered = h.offer(second);
    const tampered = Buffer.from(second.transport);
    tampered[0] ^= 1;
    h.payloads.set(offered.ticket.downloadUrl, tampered);
    await expect(h.manager.update(first.manifest.packId)).rejects.toThrow('SHA-256');
    expect(await repository.getState(first.manifest.packId)).toMatchObject({ status: 'failed', active: { version: '1.0.0' } });
    expect((await repository.readActive(first.manifest.packId))?.manifest.version).toBe('1.0.0');
  });

  it('rejects an unauthorized CDN and all redirects before consuming a payload', async () => {
    const h = harness();
    const foreign = fixture('foreign-cdn');
    h.offer(foreign, {}, { downloadUrl: 'https://evil.example.net/pack.myagentpack' });
    await expect(h.manager.install(foreign.manifest.packId)).rejects.toThrow('not allowed');
    expect(h.fetchMock).not.toHaveBeenCalled();

    const redirected = fixture('redirected-cdn');
    h.offer(redirected);
    h.fetchMock.mockResolvedValueOnce(new Response(null, { status: 302 }));
    await expect(h.manager.install(redirected.manifest.packId)).rejects.toThrow('redirects');
    expect((await repository.readActive(redirected.manifest.packId))).toBeUndefined();
  });

  it('fails closed for unpaid entitlement before catalog, ticket, or CDN access', async () => {
    const h = harness();
    const value = fixture();
    h.offer(value);
    const denied = Object.assign(new Error('subscription payment required'), { code: 'ENTITLEMENT_REQUIRED' });
    h.assertEntitlementEnabled.mockRejectedValueOnce(denied);
    await expect(h.manager.install(value.manifest.packId)).rejects.toMatchObject({ code: 'ENTITLEMENT_REQUIRED' });
    expect(h.catalogReader).not.toHaveBeenCalled();
    expect(h.ticketReader).not.toHaveBeenCalled();
    expect(h.fetchMock).not.toHaveBeenCalled();
    expect((await repository.readActive(value.manifest.packId))).toBeUndefined();
  });
});

describe('PackPortalManager update policy', () => {
  it('marks revoked installed packs without replacing or downloading over their active release', async () => {
    const h = harness();
    const first = fixture();
    h.offer(first);
    await h.manager.install(first.manifest.packId);
    const second = fixture(first.manifest.packId, '2.0.0');
    h.offer(second, { revoked: true });
    expect(await h.manager.checkUpdates()).toEqual([expect.objectContaining({ packId: first.manifest.packId, status: 'revoked' })]);
    await expect(h.manager.update(first.manifest.packId)).rejects.toThrow('revoked');
    expect(await repository.getState(first.manifest.packId)).toMatchObject({ status: 'revoked', active: { version: '1.0.0' } });
    expect(h.ticketReader).toHaveBeenCalledTimes(1);
    expect((await repository.readActive(first.manifest.packId))?.manifest.version).toBe('1.0.0');

    const activeDirectory = (await repository.readActive(first.manifest.packId))!.directory;
    await fs.rm(activeDirectory, { recursive: true, force: true });
    h.catalogReader.mockClear();
    expect(await h.manager.checkUpdates()).toEqual([expect.objectContaining({ packId: first.manifest.packId, status: 'revoked' })]);
    expect(h.catalogReader).not.toHaveBeenCalled();
    expect(await repository.getState(first.manifest.packId)).toMatchObject({ status: 'revoked', active: { version: '1.0.0' } });
  });

  it('keeps disabled packs latched when their active directory is missing', async () => {
    const h = harness();
    const value = fixture('disabled-pack');
    h.offer(value);
    await h.manager.install(value.manifest.packId);
    const activeDirectory = (await repository.readActive(value.manifest.packId))!.directory;
    await repository.transitionState(value.manifest.packId, { status: 'disabled', error: 'Disabled by operator' });
    await fs.rm(activeDirectory, { recursive: true, force: true });
    h.catalogReader.mockClear();

    expect(await h.manager.checkUpdates()).toEqual([expect.objectContaining({ packId: value.manifest.packId, status: 'disabled' })]);
    expect(h.catalogReader).not.toHaveBeenCalled();
    await expect(h.manager.update(value.manifest.packId)).rejects.toThrow('disabled');
    expect(await repository.getState(value.manifest.packId)).toMatchObject({ status: 'disabled', error: 'Disabled by operator' });
  });

  it('does not update pinned packs, while minimumSafeVersion forces a safe security update', async () => {
    const h = harness();
    const first = fixture();
    h.offer(first);
    await h.manager.install(first.manifest.packId);
    await repository.setPinned(first.manifest.packId, true);
    const second = fixture(first.manifest.packId, '2.0.0');
    h.offer(second);
    expect(await h.manager.checkUpdates()).toMatchObject([{ status: 'installed', pinned: true, available: { version: '2.0.0' } }]);
    expect(await h.manager.update(first.manifest.packId)).toMatchObject({ status: 'installed', active: { version: '1.0.0' } });
    expect(h.ticketReader).toHaveBeenCalledTimes(1);

    h.offer(second, { minimumSafeVersion: '2.0.0' });
    expect(await h.manager.update(first.manifest.packId)).toMatchObject({ status: 'installed', pinned: true, active: { version: '2.0.0' } });
    expect(h.ticketReader).toHaveBeenCalledTimes(2);
    expect(await repository.listReleases(first.manifest.packId)).toHaveLength(2);
  });

  it('holds permission/capability/host expansion until exact explicit approval and retains old releases', async () => {
    const h = harness();
    const first = fixture();
    h.offer(first);
    await h.manager.install(first.manifest.packId);
    const second = fixture(first.manifest.packId, '2.0.0', (manifest) => {
      if (!manifest.rolePack.permissions.includes('files.write')) manifest.rolePack.permissions.push('files.write');
      manifest.capabilities[0].hosts = [...manifest.capabilities[0].hosts!, 'expanded.run'];
      manifest.capabilities.push({ id: 'expanded-files', apiVersion: '1.0.0', permission: 'files.write' });
    });
    h.offer(second);
    await expect(h.manager.approveExpandedUpdate(first.manifest.packId)).rejects.toThrow('No expanded update');
    expect(await h.manager.checkUpdates()).toMatchObject([{ status: 'awaiting-permission', available: { version: '2.0.0' } }]);
    expect(await h.manager.update(first.manifest.packId)).toMatchObject({ status: 'awaiting-permission', active: { version: '1.0.0' } });
    expect(h.ticketReader).toHaveBeenCalledTimes(1);
    expect((await repository.readActive(first.manifest.packId))?.manifest.version).toBe('1.0.0');

    expect(await h.manager.approveExpandedUpdate(first.manifest.packId, second.manifest.releaseId)).toMatchObject({ status: 'installed', active: { version: '2.0.0' } });
    expect(h.ticketReader).toHaveBeenCalledTimes(2);
    const releases = await repository.listReleases(first.manifest.packId);
    expect(releases.map((release) => release.manifest.version).sort()).toEqual(['1.0.0', '2.0.0']);
  });

  it('isolates one pack download failure from other installed packs', async () => {
    const h = harness();
    const good1 = fixture('portal-good', '1.0.0');
    const bad1 = fixture('portal-bad', '1.0.0');
    h.offer(good1);
    h.offer(bad1);
    await h.manager.install(good1.manifest.packId);
    await h.manager.install(bad1.manifest.packId);
    const good2 = fixture('portal-good', '2.0.0');
    const bad2 = fixture('portal-bad', '2.0.0');
    h.offer(good2);
    const badOffer = h.offer(bad2);
    const invalid = Buffer.from(bad2.transport);
    invalid[invalid.length - 1] ^= 1;
    h.payloads.set(badOffer.ticket.downloadUrl, invalid);

    const states = await h.manager.runAutoUpdate();
    expect(states.find((state) => state.packId === 'portal-good')).toMatchObject({ status: 'installed', active: { version: '2.0.0' } });
    expect(states.find((state) => state.packId === 'portal-bad')).toMatchObject({ status: 'failed', active: { version: '1.0.0' } });
    expect((await repository.readActive('portal-good'))?.manifest.version).toBe('2.0.0');
    expect((await repository.readActive('portal-bad'))?.manifest.version).toBe('1.0.0');
  });

  it('starts and stops isolated automatic update cycles', async () => {
    const h = harness();
    const first = fixture('auto-pack', '1.0.0');
    h.offer(first);
    await h.manager.install(first.manifest.packId);
    h.offer(fixture('auto-pack', '2.0.0'));
    h.manager.startAutoUpdate(20);
    try {
      await vi.waitFor(async () => {
        expect((await repository.readActive('auto-pack'))?.manifest.version).toBe('2.0.0');
      }, { timeout: 2_000, interval: 10 });
      // Let any already scheduled check settle before asserting that stop is effective.
      await new Promise((resolve) => setTimeout(resolve, 40));
    } finally {
      await h.manager.stop();
    }
    const calls = h.catalogReader.mock.calls.length;
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(h.catalogReader).toHaveBeenCalledTimes(calls);
  });
});
