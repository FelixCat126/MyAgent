// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateKeyPairSync, sign } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { licensePayload } from '../../src/features/entitlement/canonical';
import type { ProductLicenseDocument } from '../../src/features/entitlement/types';

const { privateKey, publicKey } = generateKeyPairSync('ed25519', { publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
const state = vi.hoisted(() => ({ fixture: '', handlers: new Map<string, (...args: any[]) => any>(), opened: [] as string[] }));
vi.mock('electron', () => ({ app: { getPath: () => state.fixture }, ipcMain: { handle: (channel: string, handler: (...args: any[]) => any) => state.handlers.set(channel, handler) }, shell: { openExternal: vi.fn(async (url: string) => { state.opened.push(url); }) } }));
import { assertEntitlementEnabled, entitlementCatalog, entitlementDeviceId, entitlementDownloadTicket, resetEntitlementServiceForTests } from './entitlement';
import { packEntitlementCodes } from '../../src/features/entitlement/packPolicy';

beforeEach(async () => {
  state.fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-entitlement-ipc-'));
  resetEntitlementServiceForTests();
  process.env.MYAGENT_ENTITLEMENT_MODE = 'subscription';
  process.env.MYAGENT_ENTITLEMENT_PUBLIC_KEY = publicKey;
  process.env.MYAGENT_ENTITLEMENT_SERVICE_URL = 'https://license.example.com';
  delete process.env.MYAGENT_ENTITLEMENT_PUBLIC_KEY_PATH;
  delete process.env.MYAGENT_ENTITLEMENT_ACTIVATION_TOKEN;
});
afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  for (const key of ['MYAGENT_ENTITLEMENT_MODE', 'MYAGENT_ENTITLEMENT_PUBLIC_KEY', 'MYAGENT_ENTITLEMENT_PUBLIC_KEY_PATH', 'MYAGENT_ENTITLEMENT_SERVICE_URL', 'MYAGENT_ENTITLEMENT_ACTIVATION_TOKEN']) delete process.env[key];
  resetEntitlementServiceForTests();
  await fs.rm(state.fixture, { recursive: true, force: true });
});

async function license(patch: Partial<ProductLicenseDocument> = {}): Promise<ProductLicenseDocument> {
  const document: ProductLicenseDocument = {
    schemaVersion: 1, licenseId: 'license-ipc', product: 'myagent', customerId: 'customer', deviceId: await entitlementDeviceId(),
    entitlements: [{ code: 'lawyer-cn', plan: 'monthly', status: 'active', validFrom: '2026-01-01', expiresAt: new Date(Date.now() + 400 * 86_400_000).toISOString().slice(0, 10), offlineGraceUntil: new Date(Date.now() + 407 * 86_400_000).toISOString().slice(0, 10), features: ['lawyer-cn', 'legal.intake', 'legal.pleading', 'legal.case-law', 'legal.pro'] }],
    issuedAt: '2026-01-01', serverTime: '2026-01-01', nonce: 'nonce', signature: { algorithm: 'Ed25519', keyId: 'myagent-license-2026', value: '' }, ...patch,
  };
  document.signature.value = sign(null, Buffer.from(licensePayload(document)), privateKey).toString('base64');
  return document;
}

const digest = 'b'.repeat(64);
const catalogResponse = {
  generatedAt: '2026-11-01T00:00:00Z',
  packs: [{
    packId: 'tax-review-cn', name: '税务复核', description: '独立职业包', publisherId: 'myagent-official',
    latest: {
      schemaVersion: 1, packId: 'tax-review-cn', version: '1.0.0', releaseId: 'release-tax-1', publisherId: 'myagent-official', minHostVersion: '1.4.0', hostApiVersion: '1.0.0',
      rolePack: { id: 'tax-review-cn' },
      runtime: { kind: 'quickjs', apiVersion: '1.0.0', entry: 'runtime.js', memoryBytes: 1024, timeoutMs: 1000, maxOutputBytes: 1024 },
      workspace: { schemaVersion: 1, views: [], actions: [] }, capabilities: [], files: [],
    },
    archiveSha256: digest, archiveBytes: 100, publishedAt: '2026-11-01T00:00:00Z',
  }],
};
const ticketResponse = { packId: 'tax-review-cn', releaseId: 'release-tax-1', downloadUrl: 'https://cdn.example.net/tax.myagentpack', archiveSha256: digest, archiveBytes: 100, expiresAt: '2026-11-02T00:00:00Z' };

describe('entitlement IPC', () => {
  it('returns a local catalog in community mode without calling an online service', async () => {
    process.env.MYAGENT_ENTITLEMENT_MODE = 'community';
    delete process.env.MYAGENT_ENTITLEMENT_PUBLIC_KEY;
    delete process.env.MYAGENT_ENTITLEMENT_SERVICE_URL;
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const catalog = await entitlementCatalog('1.4.0', '1.0.0');
    expect(catalog).toMatchObject({ source: 'local', packs: [] });
    expect(new Date(catalog.generatedAt).toISOString()).toBe(catalog.generatedAt);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await state.handlers.get('entitlement:mode')!()).toEqual({ mode: 'community', serviceConfigured: false });
  });

  it('returns a local catalog with a valid subscription public key and no online service', async () => {
    delete process.env.MYAGENT_ENTITLEMENT_SERVICE_URL;
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect(await entitlementCatalog('1.4.0', '1.0.0')).toMatchObject({ source: 'local', packs: [] });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await state.handlers.get('entitlement:mode')!()).toEqual({ mode: 'subscription', serviceConfigured: false });
    expect(await state.handlers.get('entitlement:get')!({}, 'lawyer-cn')).toMatchObject({ active: false, status: 'missing' });
    expect(await state.handlers.get('entitlement:get')!({}, 'base')).toMatchObject({ active: true });
  });

  it('preserves an initialization failure instead of treating it as an unconfigured local catalog', async () => {
    delete process.env.MYAGENT_ENTITLEMENT_PUBLIC_KEY;
    delete process.env.MYAGENT_ENTITLEMENT_SERVICE_URL;
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(entitlementCatalog('1.4.0', '1.0.0')).rejects.toThrow('订阅模式未配置许可证公钥');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('preserves configured catalog network and HTTP failures instead of returning an empty local catalog', async () => {
    process.env.MYAGENT_ENTITLEMENT_ACTIVATION_TOKEN = 'fixture-token';
    const fetchMock = vi.fn()
      .mockRejectedValueOnce(new Error('catalog offline'))
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: 'catalog maintenance' }), { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(catalogResponse), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(entitlementCatalog('1.4.0', '1.0.0')).rejects.toThrow('catalog offline');
    await expect(entitlementCatalog('1.4.0', '1.0.0')).rejects.toThrow('catalog maintenance');
    expect(await entitlementCatalog('1.4.0', '1.0.0')).toMatchObject({ source: 'remote', packs: catalogResponse.packs });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('shares concurrent initialization and reports configured mode after a public-key file loads', async () => {
    const keyFile = path.join(state.fixture, 'public-key.pem');
    await fs.writeFile(keyFile, publicKey);
    process.env.MYAGENT_ENTITLEMENT_PUBLIC_KEY_PATH = keyFile;
    process.env.MYAGENT_ENTITLEMENT_ACTIVATION_TOKEN = 'fixture-token';
    const read = vi.spyOn(fs, 'readFile');
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(catalogResponse), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const [mode, catalog, deviceId] = await Promise.all([
      state.handlers.get('entitlement:mode')!(),
      entitlementCatalog('1.4.0', '1.0.0'),
      entitlementDeviceId(),
    ]);
    expect(mode).toEqual({ mode: 'subscription', serviceConfigured: true });
    expect(catalog.source).toBe('remote');
    expect(deviceId).toMatch(/^[a-f0-9-]{16,64}$/i);
    expect(read.mock.calls.filter(([file]) => file === keyFile)).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('activates a signed license and authorizes role mounting', async () => {
    const activated = await state.handlers.get('entitlement:activate')!({}, await license());
    expect(activated.active).toBe(true);
    const authorized = await state.handlers.get('entitlement:authorize-role-pack')!({}, 'lawyer-cn');
    expect(authorized.ok).toBe(true);
    await state.handlers.get('entitlement:portal')!();
    expect(state.opened).toEqual(['https://license.example.com/']);
  });

  it('returns the requested pack when importing a multi-pack license', async () => {
    const base = (await license()).entitlements[0];
    const document = await license({ entitlements: [
      base,
      { ...base, code: 'finance-cn', status: 'expired', features: ['finance-cn'] },
      { ...base, code: 'ip-cn', features: ['ip-cn'] },
    ] });
    const finance = await state.handlers.get('entitlement:activate')!({}, document, 'finance-cn');
    const ip = await state.handlers.get('entitlement:activate')!({}, document, 'ip-cn');
    expect(finance).toMatchObject({ code: 'finance-cn', status: 'expired', active: false });
    expect(ip).toMatchObject({ code: 'ip-cn', status: 'active', active: true });
    const snapshots = await state.handlers.get('entitlement:get-many')!({}, ['lawyer-cn', 'finance-cn', 'ip-cn']);
    expect(snapshots.map((item: { active: boolean }) => item.active)).toEqual([true, false, true]);
  });

  it('exposes reusable catalog and ticket functions and registers catalog codes without new handlers', async () => {
    process.env.MYAGENT_ENTITLEMENT_ACTIVATION_TOKEN = 'token';
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ ...catalogResponse, source: 'local' }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(ticketResponse), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const catalog = await entitlementCatalog('1.4.0', '1.0.0');
    expect(catalog.packs[0].packId).toBe('tax-review-cn');
    expect(catalog.source).toBe('remote');
    expect(packEntitlementCodes()).toContain('tax-review-cn');
    expect((await entitlementDownloadTicket('tax-review-cn', 'release-tax-1', 'license-ipc', 'device-1')).downloadUrl).toContain('cdn.example.net');
    expect(state.handlers.has('entitlement:catalog')).toBe(false);
    expect(state.handlers.has('entitlement:download-ticket')).toBe(false);
  });

  it('refreshes the complete signed set, records online time and preserves it on later failures', async () => {
    const startedAt = Date.parse('2026-10-15T00:00:00Z');
    vi.useFakeTimers().setSystemTime(startedAt);
    process.env.MYAGENT_ENTITLEMENT_ACTIVATION_TOKEN = 'token';
    const lawyer = (await license()).entitlements[0];
    const initial = await license({ entitlements: [
      lawyer,
      { ...lawyer, code: 'finance-cn', status: 'expired', features: ['finance-cn'] },
      { ...lawyer, code: 'ip-cn', features: ['ip-cn'] },
    ] });
    await state.handlers.get('entitlement:activate')!({}, initial);
    const refreshedAt = startedAt + 60_000;
    vi.setSystemTime(refreshedAt);
    const renewed = await license({ licenseId: 'license-ipc-2', entitlements: initial.entitlements.map((item) => item.code === 'finance-cn' ? { ...item, status: 'active' as const } : item) });
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ license: renewed }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    resetEntitlementServiceForTests();
    const finance = await state.handlers.get('entitlement:refresh')!({}, 'finance-cn');
    expect(finance).toMatchObject({ active: true, status: 'active', lastOnlineValidatedAt: refreshedAt });
    const snapshots = await state.handlers.get('entitlement:get-many')!({}, ['lawyer-cn', 'finance-cn', 'ip-cn']);
    expect(snapshots.every((item: { active: boolean }) => item.active)).toBe(true);
    const failedAt = refreshedAt + 60_000;
    vi.setSystemTime(failedAt);
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    const failed = await state.handlers.get('entitlement:refresh')!({}, 'finance-cn');
    expect(failed.message).toBe('offline');
    expect(failed.lastValidatedAt).toBe(failedAt);
    expect(failed.lastOnlineValidatedAt).toBe(refreshedAt);
  });

  it('rejects an incomplete online refresh instead of erasing other pack entitlements', async () => {
    process.env.MYAGENT_ENTITLEMENT_ACTIVATION_TOKEN = 'token';
    const lawyer = (await license()).entitlements[0];
    const initial = await license({ entitlements: [lawyer, { ...lawyer, code: 'finance-cn', features: ['finance-cn'] }] });
    await state.handlers.get('entitlement:activate')!({}, initial);
    const lawyerOnly = await license({ licenseId: 'license-ipc-2', entitlements: [lawyer] });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ license: lawyerOnly }), { status: 200 })));
    resetEntitlementServiceForTests();
    const result = await state.handlers.get('entitlement:refresh')!({}, 'lawyer-cn');
    expect(result.message).toContain('完整授权集合');
    expect((await state.handlers.get('entitlement:get')!({}, 'finance-cn')).active).toBe(true);
  });

  it('fails closed for an expired license and clears only the local license', async () => {
    const expired = await license({ entitlements: [{ code: 'lawyer-cn', plan: 'monthly', status: 'expired', validFrom: '2026-01-01', expiresAt: '2026-02-01', offlineGraceUntil: '2026-02-07', features: ['lawyer-cn'] }] });
    const activated = await state.handlers.get('entitlement:activate')!({}, expired);
    expect(activated.active).toBe(false);
    await expect(assertEntitlementEnabled('legal.intake')).rejects.toMatchObject({ code: 'ENTITLEMENT_REQUIRED' });
    await state.handlers.get('entitlement:clear')!();
    const snapshot = await state.handlers.get('entitlement:get')!({}, 'lawyer-cn');
    expect(snapshot.status).toBe('missing');
    expect((await state.handlers.get('entitlement:get')!({}, 'base')).active).toBe(true);
  });
});
