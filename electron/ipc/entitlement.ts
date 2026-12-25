import { app, ipcMain, shell } from 'electron';
import * as electronNamespace from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import { EntitlementService } from '../../src/features/entitlement/service';
import { HttpEntitlementClient, type EntitlementServiceClient } from '../../src/features/entitlement/client';
import { clearRegisteredPackEntitlementCodesForTests, featurePackId, packDisplayName, packEntitlementCode, registerPackEntitlementCodes } from '../../src/features/entitlement/packPolicy';
import type { EntitlementFeature, EntitlementSnapshot, LicensePublicKeyEntry, ProductLicenseDocument } from '../../src/features/entitlement/types';
import type { PackCatalogResponse, PackDownloadTicket } from '../../src/features/packs/types';
import {
  SecureAuthTokenStore,
  readEntitlementServerConfig,
  saveEntitlementServerConfig,
  validateEntitlementServiceUrl,
  type SafeStorageLike,
} from '../entitlement/tokenStore';
import { importRulepackOverlay } from './rulepackOverlayIpc';
import type { SignedRulepackOverlayEnvelope } from '../packs/rulepackOverlay';

let service: EntitlementService | undefined;
let client: EntitlementServiceClient | undefined;
let tokenStore: SecureAuthTokenStore | undefined;
let cachedAccessToken = '';
let cachedServiceUrl = '';
let initializationError = '';
let initializationPromise: Promise<void> | undefined;
let lastPortalUrl = '';

function resolveSafeStorage(): SafeStorageLike {
  try {
    const candidate = (electronNamespace as { safeStorage?: SafeStorageLike }).safeStorage;
    if (candidate) return candidate;
  } catch { /* test mocks that omit safeStorage fall back to unavailable */ }
  return {
    isEncryptionAvailable: () => false,
    encryptString: () => { throw new Error('safeStorage unavailable'); },
    decryptString: () => { throw new Error('safeStorage unavailable'); },
  };
}

function entitlementRoot(): string {
  return path.join(app.getPath('userData'), 'MyAgent', 'Entitlement');
}

function serverConfigPath(): string {
  return path.join(entitlementRoot(), 'server-config.json');
}

function parseConfiguredPublicKeys(primaryKey: string, keyId: string): LicensePublicKeyEntry[] {
  const out: LicensePublicKeyEntry[] = [];
  if (primaryKey.trim()) out.push({ keyId, publicKey: primaryKey.replace(/\\n/g, '\n') });
  const jsonEnv = process.env.MYAGENT_ENTITLEMENT_PUBLIC_KEYS_JSON;
  if (jsonEnv?.trim()) {
    const parsed = JSON.parse(jsonEnv) as unknown;
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (item && typeof item === 'object' && typeof (item as LicensePublicKeyEntry).keyId === 'string' && typeof (item as LicensePublicKeyEntry).publicKey === 'string') {
          out.push({ keyId: (item as LicensePublicKeyEntry).keyId, publicKey: (item as LicensePublicKeyEntry).publicKey.replace(/\\n/g, '\n') });
        }
      }
    }
  }
  return out;
}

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
      const publicKeys = parseConfiguredPublicKeys(publicKey, keyId);
      if (mode === 'subscription' && publicKeys.length === 0) throw new Error('订阅模式未配置许可证公钥');
      const root = entitlementRoot();
      service = new EntitlementService({
        mode,
        filePath: path.join(root, 'license.json'),
        devicePath: path.join(root, 'device.json'),
        publicKey: publicKey || 'community-mode',
        keyId,
        ...(publicKeys.length ? { publicKeys } : {}),
      });
      tokenStore = new SecureAuthTokenStore(path.join(root, 'auth-session.json'), resolveSafeStorage());
      const storedSession = await tokenStore.load();
      cachedAccessToken = process.env.MYAGENT_ENTITLEMENT_ACTIVATION_TOKEN || storedSession?.accessToken || '';
      const persistedConfig = await readEntitlementServerConfig(serverConfigPath());
      const rawUrl = process.env.MYAGENT_ENTITLEMENT_SERVICE_URL || persistedConfig?.serviceUrl || '';
      cachedServiceUrl = rawUrl ? validateEntitlementServiceUrl(rawUrl) : '';
      if (persistedConfig?.portalUrl) lastPortalUrl = persistedConfig.portalUrl;
      if (cachedServiceUrl && (process.env.MYAGENT_ENTITLEMENT_ACTIVATION_TOKEN || storedSession?.accessToken)) {
        client = new HttpEntitlementClient(cachedServiceUrl, () => cachedAccessToken);
      }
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

export async function syncRemoteRulepackOverlays(): Promise<{ ok: boolean; synced: string[]; skipped: string[]; error?: string }> {
  await initialize();
  if (initializationError) return { ok: false, synced: [], skipped: [], error: initializationError };
  if (!client?.fetchRulepackCatalog || !client?.fetchRulepackLatest) {
    return { ok: true, synced: [], skipped: [] };
  }
  const synced: string[] = [];
  const skipped: string[] = [];
  try {
    const items = await client.fetchRulepackCatalog();
    for (const item of items) {
      try {
        const envelope = await client.fetchRulepackLatest(item.packId, item.ruleSetId);
        const imported = await importRulepackOverlay(envelope as unknown as SignedRulepackOverlayEnvelope);
        if (imported.ok) synced.push(`${item.packId}:${imported.policyVersion}`);
        else skipped.push(`${item.packId}:${imported.error}`);
      } catch (error) {
        skipped.push(`${item.packId}:${error instanceof Error ? error.message : String(error)}`);
      }
    }
    return { ok: true, synced, skipped };
  } catch (error) {
    return { ok: false, synced, skipped, error: error instanceof Error ? error.message : String(error) };
  }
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
  ipcMain.handle('entitlement:server-config-set', async (_event, arg: { serviceUrl: string; portalUrl?: string }) => {
    await initialize();
    const saved = await saveEntitlementServerConfig(serverConfigPath(), arg);
    cachedServiceUrl = saved.serviceUrl;
    if (saved.portalUrl) lastPortalUrl = saved.portalUrl;
    client = cachedServiceUrl ? new HttpEntitlementClient(cachedServiceUrl, () => cachedAccessToken) : undefined;
    return { ok: true as const, serviceUrl: saved.serviceUrl };
  });
  ipcMain.handle('entitlement:auth-send-otp', async (_event, arg: { destination: string; channel: 'email' | 'sms' }) => {
    await initialize();
    if (!cachedServiceUrl) throw new Error('尚未配置授权服务地址');
    const authClient = client ?? new HttpEntitlementClient(cachedServiceUrl, () => cachedAccessToken);
    if (!authClient.sendOtp) throw new Error('当前客户端不支持 OTP 登录');
    return authClient.sendOtp(arg.destination, arg.channel);
  });
  ipcMain.handle('entitlement:auth-verify-otp', async (_event, arg: { destination: string; code: string }) => {
    await initialize();
    if (!cachedServiceUrl) throw new Error('尚未配置授权服务地址');
    const authClient = client ?? new HttpEntitlementClient(cachedServiceUrl, () => cachedAccessToken);
    if (!authClient.verifyOtp) throw new Error('当前客户端不支持 OTP 登录');
    const session = await authClient.verifyOtp(arg.destination, arg.code, await service!.currentDeviceId(), {
      platform: process.platform,
      appVersion: app.getVersion?.(),
    });
    await tokenStore?.save(session);
    cachedAccessToken = session.accessToken;
    client = new HttpEntitlementClient(cachedServiceUrl, () => cachedAccessToken);
    return { ok: true as const, user: session.user, expiresAt: session.expiresAt };
  });
  ipcMain.handle('entitlement:auth-logout', async () => {
    await initialize();
    await tokenStore?.clear();
    cachedAccessToken = '';
    if (!process.env.MYAGENT_ENTITLEMENT_ACTIVATION_TOKEN) client = undefined;
    return { ok: true as const };
  });
  ipcMain.handle('entitlement:plans', async () => {
    await initialize();
    if (!cachedServiceUrl) return [];
    const planClient = client ?? new HttpEntitlementClient(cachedServiceUrl, () => cachedAccessToken);
    return planClient.fetchPlans ? planClient.fetchPlans() : [];
  });
  ipcMain.handle('entitlement:order-create', async (_event, arg: { planCode: string; provider: 'wechat' | 'alipay' | 'stripe'; idempotencyKey: string }) => {
    await initialize();
    if (!client?.createOrder) throw new Error('请先登录授权服务账号');
    return client.createOrder({ planCode: arg.planCode, provider: arg.provider, deviceId: await service!.currentDeviceId() }, arg.idempotencyKey);
  });
  ipcMain.handle('entitlement:order-get', async (_event, orderId: string) => {
    await initialize();
    if (!client?.getOrder) throw new Error('请先登录授权服务账号');
    return client.getOrder(orderId);
  });
  ipcMain.handle('entitlement:devices-list', async () => {
    await initialize();
    if (!client?.listDevices) throw new Error('请先登录授权服务账号');
    return client.listDevices();
  });
  ipcMain.handle('entitlement:device-unbind', async (_event, deviceId: string) => {
    await initialize();
    if (!client?.unbindDevice) throw new Error('请先登录授权服务账号');
    return client.unbindDevice(deviceId);
  });
  ipcMain.handle('rulepack-overlays:sync', async () => syncRemoteRulepackOverlays());
}

export function resetEntitlementServiceForTests(): void {
  service = undefined;
  client = undefined;
  tokenStore = undefined;
  cachedAccessToken = '';
  cachedServiceUrl = '';
  initializationError = '';
  initializationPromise = undefined;
  lastPortalUrl = '';
  clearRegisteredPackEntitlementCodesForTests();
}
