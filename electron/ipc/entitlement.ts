import { app, ipcMain, shell } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import { EntitlementService } from '../../src/features/entitlement/service';
import { HttpEntitlementClient, type EntitlementServiceClient } from '../../src/features/entitlement/client';
import { clearRegisteredPackEntitlementCodesForTests, featurePackId, packDisplayName, packEntitlementCode, registerPackEntitlementCodes } from '../../src/features/entitlement/packPolicy';
import type { EntitlementFeature, EntitlementSnapshot, ProductLicenseDocument } from '../../src/features/entitlement/types';
import type { PackCatalogResponse, PackDownloadTicket } from '../../src/features/packs/types';

let service: EntitlementService | undefined;
let client: EntitlementServiceClient | undefined;
let initializationError = '';
let initializationPromise: Promise<void> | undefined;
let lastPortalUrl = '';

function initialize(): Promise<void> {
  if (initializationPromise) return initializationPromise;
  if (service || initializationError) return Promise.resolve();
  initializationPromise = (async () => {
    const mode = process.env.MYAGENT_ENTITLEMENT_MODE === 'subscription' ? 'subscription' : 'community';
    try {
      let publicKey = process.env.MYAGENT_ENTITLEMENT_PUBLIC_KEY ?? '';
      const publicKeyPath = process.env.MYAGENT_ENTITLEMENT_PUBLIC_KEY_PATH;
      if (publicKeyPath) publicKey = await fs.readFile(publicKeyPath, 'utf8');
      publicKey = publicKey.replace(/\\n/g, '\n');
      const keyId = process.env.MYAGENT_ENTITLEMENT_KEY_ID || 'myagent-license-2026';
      if (mode === 'subscription' && !publicKey.trim()) throw new Error('订阅模式未配置许可证公钥');
      const userData = app.getPath('userData');
      service = new EntitlementService({
        mode,
        filePath: path.join(userData, 'MyAgent', 'Entitlement', 'license.json'),
        devicePath: path.join(userData, 'MyAgent', 'Entitlement', 'device.json'),
        publicKey: publicKey || 'community-mode',
        keyId,
      });
      const serviceUrl = process.env.MYAGENT_ENTITLEMENT_SERVICE_URL;
      const token = process.env.MYAGENT_ENTITLEMENT_ACTIVATION_TOKEN;
      if (serviceUrl && token) client = new HttpEntitlementClient(serviceUrl, token);
    } catch (error) { initializationError = error instanceof Error ? error.message : String(error); }
  })();
  return initializationPromise;
}

function unavailable(code: EntitlementFeature): EntitlementSnapshot {
  return { mode: process.env.MYAGENT_ENTITLEMENT_MODE === 'subscription' ? 'subscription' : 'community', code, status: 'unavailable', active: code === 'base', message: initializationError || '授权服务不可用', lastValidatedAt: Date.now() };
}

export async function entitlementDeviceId(): Promise<string> {
  await initialize();
  return service!.currentDeviceId();
}

export async function entitlementLicenseId(): Promise<string> {
  await initialize();
  if (initializationError) throw new Error(initializationError);
  const stored = JSON.parse(await fs.readFile(path.join(app.getPath('userData'), 'MyAgent', 'Entitlement', 'license.json'), 'utf8')) as { licenseId?: string };
  if (!stored.licenseId) throw new Error('尚未激活许可证，不能申请职业包下载票据');
  return stored.licenseId;
}

export async function entitlementSnapshot(code: EntitlementFeature): Promise<EntitlementSnapshot> {
  await initialize();
  if (initializationError) return unavailable(code);
  return service!.snapshot(code);
}

export async function assertEntitlementEnabled(code: EntitlementFeature): Promise<void> {
  await initialize();
  if (initializationError && process.env.MYAGENT_ENTITLEMENT_MODE === 'subscription') {
    const error = new Error(`${packDisplayName(featurePackId(code))}未授权：${initializationError}`);
    (error as Error & { code?: string }).code = 'ENTITLEMENT_REQUIRED';
    throw error;
  }
  if (initializationError) return;
  await service!.assertEnabled(code);
}

export async function entitlementActivate(input: unknown, targetCode: EntitlementFeature = 'lawyer-cn'): Promise<EntitlementSnapshot> {
  await initialize();
  if (initializationError) return unavailable(targetCode);
  try {
    if (typeof input === 'string' && !input.trim().startsWith('{')) {
      if (!client) throw new Error('未配置在线激活服务，请导入服务器签发的许可证');
      const response = await client.activate(input.trim(), await service!.currentDeviceId());
      lastPortalUrl = response.portalUrl ?? '';
      return await service!.activate(response.license, targetCode);
    }
    const document = typeof input === 'string' ? JSON.parse(input) : input;
    return await service!.activate(document, targetCode);
  } catch (error) { return { ...unavailable(targetCode), status: 'invalid', message: error instanceof Error ? error.message : String(error) }; }
}

export async function entitlementRefresh(targetCode: EntitlementFeature = 'lawyer-cn'): Promise<EntitlementSnapshot> {
  await initialize();
  if (initializationError) return unavailable(targetCode);
  try {
    if (!client) throw new Error('未配置在线续费验证服务');
    const stored = JSON.parse(await fs.readFile(path.join(app.getPath('userData'), 'MyAgent', 'Entitlement', 'license.json'), 'utf8')) as ProductLicenseDocument;
    if (!stored.licenseId) throw new Error('尚未激活许可证');
    const response = await client.refresh(stored.licenseId, await service!.currentDeviceId());
    lastPortalUrl = response.portalUrl ?? '';
    const refreshed = await service!.verifyDocument(response.license);
    const previous = await service!.verifyDocument(stored);
    const refreshedCodes = new Set(refreshed.entitlements.map((item) => item.code));
    const omitted = previous.entitlements.map((item) => item.code).filter((code) => !refreshedCodes.has(code));
    if (omitted.length) throw new Error(`在线刷新未返回完整授权集合：${omitted.join('、')}`);
    return await service!.activate(refreshed, targetCode);
  } catch (error) { return { ...await entitlementSnapshot(targetCode), message: error instanceof Error ? error.message : String(error) }; }
}

/** Reusable by the professional-pack host; no renderer handler is required for catalog discovery. */
export async function entitlementCatalog(hostVersion: string, hostApi: string): Promise<PackCatalogResponse> {
  await initialize();
  if (initializationError) throw new Error(initializationError);
  if (!client) return { source: 'local', generatedAt: new Date().toISOString(), packs: [] };
  const catalog = await client.catalog(hostVersion, hostApi);
  registerPackEntitlementCodes(catalog.packs.map((item) => item.packId));
  return { ...catalog, source: 'remote' };
}

/** Reusable by the pack downloader. The server remains responsible for paid-access authorization. */
export async function entitlementDownloadTicket(packId: string, releaseId: string, licenseId: string, deviceId: string): Promise<PackDownloadTicket> {
  await initialize();
  if (initializationError) throw new Error(initializationError);
  if (!client) throw new Error('未配置职业包下载票据服务');
  return client.downloadTicket(packId, releaseId, licenseId, deviceId);
}

export async function entitlementPortal(): Promise<{ ok: boolean; url?: string; error?: string }> {
  const raw = lastPortalUrl || process.env.MYAGENT_ENTITLEMENT_PORTAL_URL || process.env.MYAGENT_ENTITLEMENT_SERVICE_URL;
  if (!raw) return { ok: false, error: '尚未配置订阅门户' };
  try {
    const url = new URL(raw);
    const serviceHost = process.env.MYAGENT_ENTITLEMENT_SERVICE_URL ? new URL(process.env.MYAGENT_ENTITLEMENT_SERVICE_URL).hostname : url.hostname;
    if (url.protocol !== 'https:' && process.env.MYAGENT_TEST_MODE !== '1') throw new Error('订阅门户必须使用 HTTPS');
    if (url.hostname !== serviceHost) throw new Error('订阅门户与授权服务域名不一致');
    await shell.openExternal(url.href);
    return { ok: true, url: url.href };
  } catch (error) { return { ok: false, error: error instanceof Error ? error.message : String(error) }; }
}

if (ipcMain?.handle) {
  ipcMain.handle('entitlement:get', async (_event, code: EntitlementFeature) => entitlementSnapshot(code));
  ipcMain.handle('entitlement:get-many', async (_event, codes: EntitlementFeature[]) => {
    await initialize();
    if (!Array.isArray(codes)) throw new Error('授权查询格式无效');
    if (initializationError) return codes.map((code) => unavailable(code));
    return service!.snapshotMany(codes);
  });
  ipcMain.handle('entitlement:device-id', async () => entitlementDeviceId());
  ipcMain.handle('entitlement:activate', async (_event, input: unknown, targetCode?: EntitlementFeature) => entitlementActivate(input, targetCode));
  ipcMain.handle('entitlement:refresh', async (_event, targetCode?: EntitlementFeature) => entitlementRefresh(targetCode));
  ipcMain.handle('entitlement:clear', async () => { await initialize(); await service!.clear(); return { ok: true as const }; });
  ipcMain.handle('entitlement:authorize-role-pack', async (_event, id: string) => {
    const snapshot = await entitlementSnapshot(packEntitlementCode(id));
    return { ok: snapshot.active, ...(snapshot.active ? {} : { error: snapshot.message }), snapshot };
  });
  ipcMain.handle('entitlement:portal', async () => entitlementPortal());
  ipcMain.handle('entitlement:mode', async () => {
    await initialize();
    return { mode: process.env.MYAGENT_ENTITLEMENT_MODE === 'subscription' ? 'subscription' : 'community', serviceConfigured: Boolean(client) };
  });
}

export function resetEntitlementServiceForTests(): void {
  service = undefined;
  client = undefined;
  initializationError = '';
  initializationPromise = undefined;
  lastPortalUrl = '';
  clearRegisteredPackEntitlementCodesForTests();
}
