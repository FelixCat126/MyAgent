// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { generateKeyPairSync, sign } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { EntitlementService, type EntitlementServiceOptions } from './service';
import { licensePayload } from './canonical';
import type { ProductLicenseDocument } from './types';

const { privateKey, publicKey } = generateKeyPairSync('ed25519', { publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
let fixture = '';
let now = Date.parse('2026-10-15T00:00:00Z');
let options: EntitlementServiceOptions;

beforeEach(async () => {
  fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-entitlement-'));
  now = Date.parse('2026-10-15T00:00:00Z');
  options = { mode: 'subscription', filePath: path.join(fixture, 'license.json'), devicePath: path.join(fixture, 'device.json'), publicKey, keyId: 'myagent-license-2026', now: () => now };
});
afterEach(async () => { await fs.rm(fixture, { recursive: true, force: true }); });

async function licenseDocument(service: EntitlementService, patch: Partial<ProductLicenseDocument> = {}): Promise<ProductLicenseDocument> {
  const document: ProductLicenseDocument = {
    schemaVersion: 1, licenseId: 'license-1', product: 'myagent', customerId: 'customer-1', deviceId: await service.currentDeviceId(),
    entitlements: [{ code: 'lawyer-cn', plan: 'yearly', status: 'active', validFrom: '2026-01-01T00:00:00Z', expiresAt: '2026-12-31T23:59:59Z', offlineGraceUntil: '2027-01-07T23:59:59Z', features: ['lawyer-cn', 'legal.intake', 'legal.pleading', 'legal.case-law', 'legal.pro'] }],
    issuedAt: '2026-01-01T00:00:00Z', serverTime: '2026-01-01T00:00:00Z', nonce: 'nonce-1',
    signature: { algorithm: 'Ed25519', keyId: 'myagent-license-2026', value: '' },
    ...patch,
  };
  document.signature.value = sign(null, Buffer.from(licensePayload(document)), privateKey).toString('base64');
  return document;
}

describe('signed entitlement service', () => {
  it('activates a valid license and authorizes every declared legal feature', async () => {
    const service = new EntitlementService(options);
    const snapshot = await service.activate(await licenseDocument(service));
    expect(snapshot).toMatchObject({ status: 'active', active: true, plan: 'yearly' });
    for (const feature of ['lawyer-cn', 'legal.intake', 'legal.pleading', 'legal.case-law', 'legal.pro'] as const) await expect(service.assertEnabled(feature)).resolves.toBeUndefined();
  });

  it('rejects tampering and licenses issued to another device', async () => {
    const service = new EntitlementService(options);
    const valid = await licenseDocument(service);
    const tampered = { ...valid, entitlements: valid.entitlements.map((item) => ({ ...item, plan: 'perpetual' as const })) };
    await expect(service.activate(tampered)).rejects.toThrow('签名');
    await expect(service.activate({ ...valid, deviceId: 'another-device' })).rejects.toThrow('当前设备');
  });

  it('enforces grace, expiration, revocation and renewal without deleting general access', async () => {
    const service = new EntitlementService(options);
    const valid = await licenseDocument(service);
    await service.activate(valid);
    now = Date.parse('2027-01-02T00:00:00Z');
    expect((await service.snapshot('lawyer-cn')).status).toBe('grace');
    now = Date.parse('2027-01-08T00:00:00Z');
    expect((await service.snapshot('lawyer-cn')).active).toBe(false);
    expect((await service.snapshot('base')).active).toBe(true);
    const renewed = await licenseDocument(service, { licenseId: 'license-2', entitlements: [{ ...valid.entitlements[0], expiresAt: '2027-12-31T23:59:59Z', offlineGraceUntil: '2028-01-07T23:59:59Z' }] });
    await service.activate(renewed);
    expect((await service.snapshot('lawyer-cn')).active).toBe(true);
    await service.activate(await licenseDocument(service, { entitlements: [{ ...valid.entitlements[0], status: 'revoked' }] }));
    expect((await service.snapshot('lawyer-cn')).status).toBe('revoked');
  });

  it('keeps lawyer, finance and IP subscriptions independent in one signed license', async () => {
    const service = new EntitlementService(options);
    const base = (await licenseDocument(service)).entitlements[0];
    const mixed = await licenseDocument(service, { entitlements: [
      base,
      { ...base, code: 'finance-cn', plan: 'monthly', status: 'expired', features: ['finance-cn'] },
      { ...base, code: 'ip-cn', plan: 'perpetual', features: ['ip-cn'] },
    ] });
    expect((await service.activate(mixed, 'finance-cn')).status).toBe('expired');
    const snapshots = await service.snapshotMany(['lawyer-cn', 'finance-cn', 'ip-cn']);
    expect(snapshots.map((snapshot) => snapshot.status)).toEqual(['active', 'expired', 'active']);
    await expect(service.assertEnabled('legal.intake')).resolves.toBeUndefined();
    await expect(service.assertEnabled('finance-cn')).rejects.toMatchObject({ code: 'ENTITLEMENT_REQUIRED' });
    await expect(service.assertEnabled('ip-cn')).resolves.toBeUndefined();
    const renewed = await licenseDocument(service, { licenseId: 'license-2', entitlements: mixed.entitlements.map((item) => item.code === 'finance-cn' ? { ...item, status: 'active' as const } : item) });
    await service.activate(renewed, 'finance-cn');
    expect((await service.snapshotMany(['lawyer-cn', 'finance-cn', 'ip-cn'])).every((snapshot) => snapshot.active)).toBe(true);
  });

  it('authorizes a previously unknown pack and its signed feature mapping without falling back to base', async () => {
    const service = new EntitlementService(options);
    const lawyer = (await licenseDocument(service)).entitlements[0];
    const dynamic = { ...lawyer, code: 'tax-review-cn', features: ['tax-review-cn', 'tax.reconcile'] };
    const document = await licenseDocument(service, { entitlements: [lawyer, dynamic] });
    expect((await service.activate(document, 'tax-review-cn')).active).toBe(true);
    await expect(service.assertEnabled('tax.reconcile')).resolves.toBeUndefined();
    expect((await service.snapshot('tax.reconcile')).plan).toBe('yearly');
    expect((await service.snapshot('never-issued-cn')).status).toBe('missing');
    expect((await service.snapshot('researcher')).active).toBe(true);
    const expired = await licenseDocument(service, { entitlements: [{ ...dynamic, status: 'expired' as const }] });
    await service.activate(expired, 'tax.reconcile');
    expect((await service.snapshot('tax.reconcile')).status).toBe('expired');
  });

  it('fails closed for ambiguous feature ownership and unsafe dynamic codes', async () => {
    const service = new EntitlementService(options);
    const base = (await licenseDocument(service)).entitlements[0];
    const document = await licenseDocument(service, { entitlements: [
      { ...base, code: 'pack-one', features: ['shared.review'] },
      { ...base, code: 'pack-two', features: ['shared.review'] },
    ] });
    await service.activate(document, 'pack-one');
    expect((await service.snapshot('shared.review')).status).toBe('invalid');
    const unsafe = await licenseDocument(service, { entitlements: [{ ...base, code: '../base', features: ['../base'] }] });
    await expect(service.activate(unsafe)).rejects.toThrow('code');
  });

  it('persists real activation time without turning later offline reads into online validation', async () => {
    const service = new EntitlementService(options);
    expect((await service.snapshot('lawyer-cn')).lastOnlineValidatedAt).toBeUndefined();
    const activatedAt = now;
    await service.activate(await licenseDocument(service));
    now += 60_000;
    const offline = await service.snapshot('lawyer-cn');
    expect(offline.lastValidatedAt).toBe(now);
    expect(offline.lastOnlineValidatedAt).toBe(activatedAt);
    const restarted = new EntitlementService(options);
    now += 60_000;
    const afterRestart = await restarted.snapshot('lawyer-cn');
    expect(afterRestart.lastValidatedAt).toBe(now);
    expect(afterRestart.lastOnlineValidatedAt).toBe(activatedAt);
    expect(afterRestart.lastOnlineValidatedAt).not.toBe(afterRestart.lastValidatedAt);
    await restarted.clear();
    expect((await restarted.snapshot('lawyer-cn')).lastOnlineValidatedAt).toBeUndefined();
  });

  it('fails closed for missing licenses in subscription mode but never in community mode', async () => {
    const service = new EntitlementService(options);
    expect((await service.snapshot('lawyer-cn')).status).toBe('missing');
    expect((await service.snapshot('base')).active).toBe(true);
    const community = new EntitlementService({ ...options, mode: 'community' });
    expect((await community.snapshot('lawyer-cn')).active).toBe(true);
    await expect(service.assertEnabled('legal.intake')).rejects.toMatchObject({ code: 'ENTITLEMENT_REQUIRED' });
    await service.clear();
    await expect(fs.stat(options.filePath)).rejects.toMatchObject({ code: 'ENOENT' });
  });
});
