// @vitest-environment node
import { createServer, type Server } from 'node:http';
import { generateKeyPairSync, sign } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HttpEntitlementClient } from './client';
import { EntitlementService } from './service';
import { licensePayload } from './canonical';
import type { ProductLicenseDocument } from './types';
import { SecureAuthTokenStore, validateEntitlementServiceUrl } from '../../../electron/entitlement/tokenStore';
import { rulepackPayloadDigest, rulepackSigningMessage, verifySignedRulepackOverlay } from '../../../electron/packs/rulepackOverlay';

const keyV1 = generateKeyPairSync('ed25519', { publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
const keyV2 = generateKeyPairSync('ed25519', { publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
const digest = 'c'.repeat(64);

let server: Server;
let baseUrl = '';
let tmpDir = '';
let prevTestMode: string | undefined;
let lastIdempotencyKey = '';
let orderPaid = false;

function buildSignedOverlay() {
  const payload = { policyVersion: '2026.9-online', cit: { standardRate: '0.25' } };
  const unsigned = {
    schemaVersion: 1 as const,
    packId: 'finance-cn',
    ruleSetId: 'CN-TAX-POLICY-2026',
    policyVersion: '2026.9-online',
    effectiveFrom: '2026-01-01',
    effectiveTo: '2027-12-31',
    keyId: 'rule-key-v2',
    payloadSha256: rulepackPayloadDigest(payload),
    payload,
  };
  return { ...unsigned, signatureBase64: sign(null, rulepackSigningMessage(unsigned), keyV2.privateKey).toString('base64') };
}

beforeAll(async () => {
  prevTestMode = process.env.MYAGENT_TEST_MODE;
  process.env.MYAGENT_TEST_MODE = '1';
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-contract-'));
  server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const chunks: Buffer[] = [];
    for await (const ch of req) chunks.push(ch as Buffer);
    const bodyText = Buffer.concat(chunks).toString('utf8');
    const sendJson = (status: number, data: unknown, extraHeaders: Record<string, string> = {}) => {
      res.writeHead(status, { 'Content-Type': 'application/json', ...extraHeaders });
      res.end(JSON.stringify(data));
    };

    if (url.pathname === '/v1/auth/otp/send' && req.method === 'POST') return sendJson(200, { ok: true, retryAfterSeconds: 60 });
    if (url.pathname === '/v1/auth/otp/verify' && req.method === 'POST') {
      return sendJson(200, { accessToken: 'acc-1', refreshToken: 'ref-1', expiresAt: '2027-01-01T00:00:00Z', user: { userId: 'u1', email: 'a@example.com' } });
    }
    if (url.pathname === '/v1/plans' && req.method === 'GET') {
      return sendJson(200, { plans: [{ planCode: 'bundle-yearly', name: '四大职业包年付全家桶', packCodes: ['lawyer-cn', 'finance-cn', 'ip-cn', 'medical-research-cn'], billingCycle: 'yearly', priceCents: 199900, currency: 'CNY', seatLimit: 2 }] });
    }
    if (url.pathname === '/v1/orders' && req.method === 'POST') {
      lastIdempotencyKey = String(req.headers['idempotency-key'] ?? '');
      const body = JSON.parse(bodyText) as { planCode: string };
      return sendJson(200, { orderId: 'ord-100', planCode: body.planCode, status: 'pending', amountCents: 199900, currency: 'CNY', payUrl: 'https://pay.example.com/checkout/100', expiresAt: '2026-12-26T00:00:00Z' });
    }
    if (url.pathname === '/v1/orders/ord-100' && req.method === 'GET') {
      return sendJson(200, { orderId: 'ord-100', planCode: 'bundle-yearly', status: orderPaid ? 'paid' : 'pending', amountCents: 199900, currency: 'CNY' });
    }
    if (url.pathname === '/v1/devices' && req.method === 'GET') {
      return sendJson(200, { seatLimit: 2, devices: [{ deviceId: 'dev-1', platform: 'darwin', lastSeenAt: '2026-12-25T00:00:00Z', current: true }] });
    }
    if (url.pathname === '/v1/devices/dev-1/unbind' && req.method === 'POST') {
      return sendJson(200, { ok: true });
    }
    if (url.pathname === '/v1/packs/catalog' && req.method === 'GET') {
      if (req.headers['if-none-match'] === '"cat-v1"') {
        res.writeHead(304, { ETag: '"cat-v1"' });
        res.end();
        return;
      }
      return sendJson(200, {
        generatedAt: '2026-12-25T00:00:00Z',
        packs: [{
          packId: 'medical-research-cn', name: '医学研究包', description: '全栈生统', publisherId: 'myagent-official',
          latest: {
            schemaVersion: 1, packId: 'medical-research-cn', version: '2.0.0', releaseId: 'rel-med-2', publisherId: 'myagent-official',
            minHostVersion: '1.5.0', hostApiVersion: '1.0.0', rolePack: { id: 'medical-research-cn' },
            runtime: { kind: 'quickjs', apiVersion: '1.0.0', entry: 'dist/engine.js', memoryBytes: 1024, timeoutMs: 1000, maxOutputBytes: 1024 },
            workspace: { schemaVersion: 1, views: [], actions: [] }, capabilities: [], files: [{ path: 'dist/engine.js', size: 10, sha256: digest }],
          },
          archiveSha256: digest, archiveBytes: 60000, publishedAt: '2026-12-25T00:00:00Z',
        }],
      }, { ETag: '"cat-v1"' });
    }
    if (url.pathname === '/v1/rulepacks/catalog' && req.method === 'GET') {
      return sendJson(200, { items: [{ packId: 'finance-cn', ruleSetId: 'CN-TAX-POLICY-2026', policyVersion: '2026.9-online', effectiveFrom: '2026-01-01', effectiveTo: '2027-12-31', payloadSha256: buildSignedOverlay().payloadSha256, keyId: 'rule-key-v2' }] });
    }
    if (url.pathname === '/v1/rulepacks/finance-cn/CN-TAX-POLICY-2026/latest' && req.method === 'GET') {
      return sendJson(200, buildSignedOverlay());
    }
    return sendJson(404, { error: 'not found' });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('server failed');
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  if (prevTestMode === undefined) delete process.env.MYAGENT_TEST_MODE;
  else process.env.MYAGENT_TEST_MODE = prevTestMode;
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('OpenAPI v1 server-client integration contract', () => {
  it('completes OTP login -> safeStorage token persistence -> plans -> idempotent order -> poll paid -> devices', async () => {
    const mockStorage = {
      isEncryptionAvailable: () => true,
      encryptString: (s: string) => Buffer.from(`enc:${s}`, 'utf8'),
      decryptString: (b: Buffer) => b.toString('utf8').replace(/^enc:/, ''),
    };
    const tokenStore = new SecureAuthTokenStore(path.join(tmpDir, 'auth.json'), mockStorage);
    let currentToken = '';
    const client = new HttpEntitlementClient(baseUrl, () => currentToken);

    expect((await client.sendOtp('a@example.com', 'email')).ok).toBe(true);
    const session = await client.verifyOtp('a@example.com', '123456', 'dev-1');
    await tokenStore.save(session);
    const loaded = await tokenStore.load();
    expect(loaded?.accessToken).toBe('acc-1');
    currentToken = loaded!.accessToken;

    const plans = await client.fetchPlans();
    expect(plans[0].packCodes).toContain('medical-research-cn');

    const created = await client.createOrder({ planCode: 'bundle-yearly', provider: 'wechat', deviceId: 'dev-1' }, 'idem-123');
    expect(lastIdempotencyKey).toBe('idem-123');
    expect(created.status).toBe('pending');
    orderPaid = true;
    expect((await client.getOrder('ord-100')).status).toBe('paid');

    const devices = await client.listDevices();
    expect(devices.seatLimit).toBe(2);
    expect((await client.unbindDevice('dev-1')).ok).toBe(true);
  });

  it('refuses plaintext token storage when OS keychain is unavailable and rejects insecure URLs', async () => {
    const unavailable = {
      isEncryptionAvailable: () => false,
      encryptString: (s: string) => Buffer.from(s),
      decryptString: (b: Buffer) => b.toString(),
    };
    const tokenStore = new SecureAuthTokenStore(path.join(tmpDir, 'blocked.json'), unavailable);
    await expect(tokenStore.save({ accessToken: 'a', refreshToken: 'r', expiresAt: '2027-01-01T00:00:00Z' })).rejects.toThrow('密钥链不可用');
    expect(() => validateEntitlementServiceUrl('https://user:pass@api.example.com')).toThrow();
  });

  it('supports ETag 304 pack catalog polling and verified Ed25519 remote rulepack overlay fetch', async () => {
    const client = new HttpEntitlementClient(baseUrl, 'acc-1');
    const first = await client.catalogWithEtag('1.5.0', '1.0.0');
    expect(first.notModified).toBe(false);
    if (!first.notModified) {
      expect(first.etag).toBe('"cat-v1"');
      expect(first.catalog.packs[0].packId).toBe('medical-research-cn');
    }
    const second = await client.catalogWithEtag('1.5.0', '1.0.0', '"cat-v1"');
    expect(second.notModified).toBe(true);

    const ruleCatalog = await client.fetchRulepackCatalog();
    expect(ruleCatalog[0].policyVersion).toBe('2026.9-online');
    const env = await client.fetchRulepackLatest('finance-cn', 'CN-TAX-POLICY-2026');
    const verified = verifySignedRulepackOverlay(env as never, [{ keyId: 'rule-key-v2', publicKeyPem: keyV2.publicKey }]);
    expect(verified.ok).toBe(true);
  });

  it('verifies licenses across rotated Ed25519 keyIds via multi-key keyring', async () => {
    const svc = new EntitlementService({
      mode: 'subscription',
      filePath: path.join(tmpDir, 'license.json'),
      devicePath: path.join(tmpDir, 'device.json'),
      publicKeys: [
        { keyId: 'lic-v1', publicKey: keyV1.publicKey },
        { keyId: 'lic-v2', publicKey: keyV2.publicKey },
      ],
    });
    const deviceId = await svc.currentDeviceId();
    const makeDoc = (keyId: string, priv: string): ProductLicenseDocument => {
      const doc: ProductLicenseDocument = {
        schemaVersion: 1, licenseId: `l-${keyId}`, product: 'myagent', customerId: 'c1', deviceId,
        entitlements: [{ code: 'medical-research-cn', plan: 'yearly', status: 'active', validFrom: '2026-01-01T00:00:00Z', expiresAt: '2028-01-01T00:00:00Z', features: ['medical-research-cn'] }],
        issuedAt: '2026-01-01T00:00:00Z', serverTime: '2026-01-01T00:00:00Z', nonce: keyId,
        signature: { algorithm: 'Ed25519', keyId, value: '' },
      };
      doc.signature.value = sign(null, Buffer.from(licensePayload(doc)), priv).toString('base64');
      return doc;
    };
    expect((await svc.activate(makeDoc('lic-v1', keyV1.privateKey), 'medical-research-cn')).active).toBe(true);
    expect((await svc.activate(makeDoc('lic-v2', keyV2.privateKey), 'medical-research-cn')).active).toBe(true);
    await expect(svc.activate(makeDoc('lic-unknown', keyV2.privateKey), 'medical-research-cn')).rejects.toThrow('密钥标识');
  });
});
