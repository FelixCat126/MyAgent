// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { HttpEntitlementClient } from './client';

const digest = 'a'.repeat(64);

function catalogPayload() {
  return {
    generatedAt: '2026-11-01T00:00:00Z',
    packs: [{
      packId: 'tax-review-cn', name: '税务复核', description: '独立职业包', publisherId: 'myagent-official',
      latest: {
        schemaVersion: 1, packId: 'tax-review-cn', version: '1.0.0', releaseId: 'release-tax-1', publisherId: 'myagent-official', minHostVersion: '1.4.0', hostApiVersion: '1.0.0',
        rolePack: { id: 'tax-review-cn' },
        runtime: { kind: 'quickjs', apiVersion: '1.0.0', entry: 'runtime.js', memoryBytes: 1024, timeoutMs: 1000, maxOutputBytes: 1024 },
        workspace: { schemaVersion: 1, views: [], actions: [] }, capabilities: [], files: [{ path: 'runtime.js', size: 10, sha256: digest }],
      },
      archiveSha256: digest, archiveBytes: 100, publishedAt: '2026-11-01T00:00:00Z',
    }],
  };
}

function ticketPayload() {
  return { packId: 'tax-review-cn', releaseId: 'release-tax-1', downloadUrl: 'https://cdn.example.net/packs/tax.myagentpack', archiveSha256: digest, archiveBytes: 100, expiresAt: '2026-11-02T00:00:00Z' };
}

describe('HTTP entitlement client', () => {
  it('sends only activation data and validates signed responses and portal host', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ license: { schemaVersion: 1 }, portalUrl: 'https://license.example.com/portal' }), { status: 200 }));
    const client = new HttpEntitlementClient('https://license.example.com', 'token', fetchMock as typeof fetch);
    await client.activate('activation-key', 'device-1');
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toContain('/v1/licenses/activate');
    const body = JSON.parse(String(init?.body));
    expect(body).toEqual({ licenseKey: 'activation-key', deviceId: 'device-1', product: 'myagent' });
    expect(body).not.toHaveProperty('matter');
    const untrusted = new HttpEntitlementClient('https://license.example.com', 'token', vi.fn(async () => new Response(JSON.stringify({ license: {}, portalUrl: 'https://evil.example.net/portal' }), { status: 200 })) as typeof fetch);
    await expect(untrusted.refresh('license-1', 'device-1')).rejects.toThrow('门户');
  });

  it('fails closed on service errors and oversized responses', async () => {
    const client = new HttpEntitlementClient('https://license.example.com', 'token', vi.fn(async () => new Response('x'.repeat(65_537), { status: 200 })) as typeof fetch);
    await expect(client.refresh('license-1', 'device-1')).rejects.toThrow('64 KB');
  });

  it('gets a host-compatible catalog and posts an exact download-ticket request', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(catalogPayload()), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ticket: ticketPayload() }), { status: 200 }));
    const client = new HttpEntitlementClient('https://license.example.com', 'token', fetchMock as typeof fetch);
    const catalog = await client.catalog('1.4.0', '1.0.0');
    expect(catalog.packs[0].packId).toBe('tax-review-cn');
    const [catalogUrl, catalogInit] = fetchMock.mock.calls[0];
    expect(String(catalogUrl)).toContain('/v1/packs/catalog?');
    expect(new URL(String(catalogUrl)).searchParams.get('hostVersion')).toBe('1.4.0');
    expect(new URL(String(catalogUrl)).searchParams.get('hostApi')).toBe('1.0.0');
    expect(catalogInit?.method).toBe('GET');
    expect(catalogInit?.body).toBeUndefined();
    const ticket = await client.downloadTicket('tax-review-cn', 'release-tax-1', 'license-1', 'device-1');
    expect(ticket.downloadUrl).toContain('https://cdn.example.net/');
    const [ticketUrl, ticketInit] = fetchMock.mock.calls[1];
    expect(String(ticketUrl)).toContain('/v1/packs/download-ticket');
    expect(ticketInit?.method).toBe('POST');
    expect(JSON.parse(String(ticketInit?.body))).toEqual({ packId: 'tax-review-cn', releaseId: 'release-tax-1', licenseId: 'license-1', deviceId: 'device-1' });
  });

  it('accepts a bounded professional catalog larger than the license response limit', async () => {
    const payload = catalogPayload();
    payload.packs[0].description = 'x'.repeat(70_000);
    const client = new HttpEntitlementClient('https://license.example.com', 'token', vi.fn(async () => new Response(JSON.stringify(payload), { status: 200 })) as typeof fetch);
    const catalog = await client.catalog('1.4.0', '1.0.0');
    expect(catalog.packs[0].description).toHaveLength(70_000);
  });

  it('rejects malformed catalogs, ticket substitution, insecure downloads and non-object JSON', async () => {
    const malformed = catalogPayload();
    malformed.packs[0].latest.packId = 'another-pack';
    const badCatalog = new HttpEntitlementClient('https://license.example.com', 'token', vi.fn(async () => new Response(JSON.stringify(malformed), { status: 200 })) as typeof fetch);
    await expect(badCatalog.catalog('1.4.0', '1.0.0')).rejects.toThrow('manifest');
    const insecure = new HttpEntitlementClient('https://license.example.com', 'token', vi.fn(async () => new Response(JSON.stringify({ ...ticketPayload(), downloadUrl: 'http://cdn.example.net/pack' }), { status: 200 })) as typeof fetch);
    await expect(insecure.downloadTicket('tax-review-cn', 'release-tax-1', 'license-1', 'device-1')).rejects.toThrow('HTTPS');
    const substituted = new HttpEntitlementClient('https://license.example.com', 'token', vi.fn(async () => new Response(JSON.stringify({ ...ticketPayload(), releaseId: 'release-other' }), { status: 200 })) as typeof fetch);
    await expect(substituted.downloadTicket('tax-review-cn', 'release-tax-1', 'license-1', 'device-1')).rejects.toThrow('不一致');
    const nonObject = new HttpEntitlementClient('https://license.example.com', 'token', vi.fn(async () => new Response('[]', { status: 200 })) as typeof fetch);
    await expect(nonObject.catalog('1.4.0', '1.0.0')).rejects.toThrow('对象');
  });
});
