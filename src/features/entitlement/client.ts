import type { PackCatalogResponse, PackDownloadTicket } from '../packs/types';
import { isSafeEntitlementCode } from './packPolicy';
import type {
  AuthSessionTokens,
  RegisteredDevice,
  RulepackCatalogItem,
  SubscriptionOrder,
  SubscriptionPlanOffer,
} from './types';

const MAX_RESPONSE_BYTES = 65_536;
const MAX_RULEPACK_RESPONSE_BYTES = 1_048_576;
const MAX_CATALOG_RESPONSE_BYTES = 8 * 1024 * 1024;
const MAX_CATALOG_PACKS = 64;
const SHA256 = /^[a-f0-9]{64}$/i;
const SAFE_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

type JsonObject = Record<string, unknown>;

function isRecord(value: unknown): value is JsonObject {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function requiredString(value: JsonObject, field: string): string {
  const item = value[field];
  if (typeof item !== 'string' || !item.trim()) throw new Error(`授权服务响应字段 ${field} 无效`);
  return item;
}

function requiredDate(value: JsonObject, field: string): string {
  const item = requiredString(value, field);
  if (!Number.isFinite(Date.parse(item))) throw new Error(`授权服务响应字段 ${field} 不是有效时间`);
  return item;
}

function requiredBytes(value: JsonObject, field: string): number {
  const item = value[field];
  if (typeof item !== 'number' || !Number.isSafeInteger(item) || item <= 0) throw new Error(`授权服务响应字段 ${field} 无效`);
  return item;
}

function validateBundleManifest(value: unknown, packId: string): void {
  if (!isRecord(value)) throw new Error('职业包目录 latest 结构无效');
  if (value.schemaVersion !== 1 || value.packId !== packId || value.publisherId !== 'myagent-official' || value.hostApiVersion !== '1.0.0') throw new Error(`职业包 ${packId} 的目录 manifest 无效`);
  for (const field of ['version', 'releaseId', 'minHostVersion']) requiredString(value, field);
  if (!isRecord(value.rolePack) || value.rolePack.id !== packId) throw new Error(`职业包 ${packId} 的 rolePack 无效`);
  if (!isRecord(value.runtime) || value.runtime.kind !== 'quickjs' || value.runtime.apiVersion !== '1.0.0') throw new Error(`职业包 ${packId} 的 runtime 无效`);
  requiredString(value.runtime, 'entry');
  for (const field of ['memoryBytes', 'timeoutMs', 'maxOutputBytes']) requiredBytes(value.runtime, field);
  if (!isRecord(value.workspace) || value.workspace.schemaVersion !== 1 || !Array.isArray(value.workspace.views) || !Array.isArray(value.workspace.actions)) throw new Error(`职业包 ${packId} 的 workspace 无效`);
  if (!Array.isArray(value.capabilities) || !Array.isArray(value.files)) throw new Error(`职业包 ${packId} 的声明列表无效`);
  for (const capability of value.capabilities) {
    if (!isRecord(capability)) throw new Error(`职业包 ${packId} 的 capability 无效`);
    requiredString(capability, 'id');
    requiredString(capability, 'permission');
    if (capability.apiVersion !== '1.0.0' || (capability.hosts !== undefined && (!Array.isArray(capability.hosts) || capability.hosts.some((host) => typeof host !== 'string' || !host.trim())))) throw new Error(`职业包 ${packId} 的 capability 无效`);
  }
  for (const file of value.files) {
    if (!isRecord(file)) throw new Error(`职业包 ${packId} 的文件清单无效`);
    requiredString(file, 'path');
    const size = file.size;
    if (typeof size !== 'number' || !Number.isSafeInteger(size) || size < 0 || typeof file.sha256 !== 'string' || !SHA256.test(file.sha256)) throw new Error(`职业包 ${packId} 的文件清单无效`);
  }
}

function validateCatalog(value: JsonObject): PackCatalogResponse {
  requiredDate(value, 'generatedAt');
  if (!Array.isArray(value.packs) || value.packs.length > MAX_CATALOG_PACKS) throw new Error('职业包目录 packs 结构无效或超过数量限制');
  const packIds = new Set<string>();
  for (const item of value.packs) {
    if (!isRecord(item)) throw new Error('职业包目录条目结构无效');
    const packId = requiredString(item, 'packId');
    if (!isSafeEntitlementCode(packId) || packId === 'base' || packIds.has(packId)) throw new Error('职业包目录 packId 无效或重复');
    packIds.add(packId);
    requiredString(item, 'name');
    requiredString(item, 'description');
    if (item.publisherId !== 'myagent-official') throw new Error(`职业包 ${packId} 的发布者无效`);
    validateBundleManifest(item.latest, packId);
    if (typeof item.archiveSha256 !== 'string' || !SHA256.test(item.archiveSha256)) throw new Error(`职业包 ${packId} 的归档摘要无效`);
    requiredBytes(item, 'archiveBytes');
    requiredDate(item, 'publishedAt');
    if (item.revoked !== undefined && typeof item.revoked !== 'boolean') throw new Error(`职业包 ${packId} 的撤销标记无效`);
    if (item.minimumSafeVersion !== undefined) requiredString(item, 'minimumSafeVersion');
  }
  return value as unknown as PackCatalogResponse;
}

function validateDownloadUrl(value: string): void {
  let url: URL;
  try { url = new URL(value); } catch { throw new Error('职业包下载地址无效'); }
  // CDN hosts are intentionally not fixed here; the pack host applies its own allowlist before downloading.
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('职业包下载地址必须使用不带凭据的 HTTPS');
}

export interface EntitlementServiceClient {
  activate(licenseKey: string, deviceId: string): Promise<{ license: unknown; portalUrl?: string }>;
  refresh(licenseId: string, deviceId: string): Promise<{ license: unknown; portalUrl?: string }>;
  catalog(hostVersion: string, hostApi: string): Promise<PackCatalogResponse>;
  catalogWithEtag?(hostVersion: string, hostApi: string, ifNoneMatch?: string, channel?: 'stable' | 'beta'): Promise<
    { notModified: true; etag?: string } | { notModified: false; catalog: PackCatalogResponse; etag?: string }
  >;
  downloadTicket(packId: string, releaseId: string, licenseId: string, deviceId: string): Promise<PackDownloadTicket>;
  sendOtp?(destination: string, channel: 'email' | 'sms'): Promise<{ ok: boolean; retryAfterSeconds: number }>;
  verifyOtp?(destination: string, code: string, deviceId: string, meta?: { platform?: string; appVersion?: string }): Promise<AuthSessionTokens>;
  refreshSession?(refreshToken: string, deviceId: string): Promise<AuthSessionTokens>;
  fetchPlans?(): Promise<SubscriptionPlanOffer[]>;
  createOrder?(input: { planCode: string; provider: 'wechat' | 'alipay' | 'stripe'; deviceId: string }, idempotencyKey: string): Promise<SubscriptionOrder>;
  getOrder?(orderId: string): Promise<SubscriptionOrder>;
  listDevices?(): Promise<{ seatLimit: number; devices: RegisteredDevice[] }>;
  unbindDevice?(deviceId: string): Promise<{ ok: boolean }>;
  fetchRulepackCatalog?(): Promise<RulepackCatalogItem[]>;
  fetchRulepackLatest?(packId: string, ruleSetId: string): Promise<Record<string, unknown>>;
}

export class HttpEntitlementClient implements EntitlementServiceClient {
  private readonly tokenProvider: () => string;
  constructor(private readonly baseUrl: string, token: string | (() => string), private readonly fetchImpl: typeof fetch = fetch) {
    const url = new URL(baseUrl);
    if ((url.protocol !== 'https:' && process.env.MYAGENT_TEST_MODE !== '1') || url.username || url.password || url.search || url.hash) throw new Error('授权服务必须使用不带凭据的 HTTPS 基础地址');
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.tokenProvider = typeof token === 'function' ? token : () => token;
  }

  private async readResponseText(response: Response, maxBytes = MAX_RESPONSE_BYTES): Promise<string> {
    const limitLabel = `${Math.round(maxBytes / 1024)} KB`;
    const contentLength = response.headers.get('content-length');
    if (contentLength !== null && /^\d+$/.test(contentLength) && Number(contentLength) > maxBytes) throw new Error(`授权服务响应超过 ${limitLabel}`);
    if (!response.body) {
      const buffer = await response.arrayBuffer();
      if (buffer.byteLength > maxBytes) throw new Error(`授权服务响应超过 ${limitLabel}`);
      return new TextDecoder().decode(buffer);
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let bytes = 0;
    let text = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new Error(`授权服务响应超过 ${limitLabel}`);
      }
      text += decoder.decode(value, { stream: true });
    }
    return text + decoder.decode();
  }

  private async requestRaw(
    path: string,
    options: {
      method: 'GET' | 'POST';
      query?: Record<string, string>;
      body?: Record<string, unknown>;
      headers?: Record<string, string>;
      maxResponseBytes?: number;
      allowNotModified?: boolean;
      skipAuth?: boolean;
    },
  ): Promise<{ status: number; etag?: string; payload: JsonObject | null }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    try {
      const url = new URL(`${this.baseUrl}${path}`);
      for (const [key, value] of Object.entries(options.query ?? {})) url.searchParams.set(key, value);
      const authToken = options.skipAuth ? '' : this.tokenProvider();
      const response = await this.fetchImpl(url.href, {
        method: options.method,
        signal: controller.signal,
        redirect: 'error',
        headers: {
          ...(options.body ? { 'Content-Type': 'application/json' } : {}),
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          Accept: 'application/json',
          ...(options.headers ?? {}),
        },
        ...(options.body ? { body: JSON.stringify(options.body) } : {}),
      });
      const etag = response.headers.get('etag') ?? undefined;
      if (options.allowNotModified && response.status === 304) {
        return { status: 304, ...(etag ? { etag } : {}), payload: null };
      }
      const text = await this.readResponseText(response, options.maxResponseBytes);
      let payload: unknown;
      try { payload = JSON.parse(text); } catch { throw new Error('授权服务未返回有效 JSON'); }
      if (!isRecord(payload)) throw new Error('授权服务 JSON 顶层必须是对象');
      if (!response.ok) throw new Error(typeof payload.error === 'string' && payload.error ? payload.error : `授权服务返回 HTTP ${response.status}`);
      return { status: response.status, ...(etag ? { etag } : {}), payload };
    } finally { clearTimeout(timer); }
  }

  private async request(path: string, options: { method: 'GET' | 'POST'; query?: Record<string, string>; body?: Record<string, unknown>; headers?: Record<string, string>; maxResponseBytes?: number; skipAuth?: boolean }): Promise<JsonObject> {
    const res = await this.requestRaw(path, options);
    return res.payload!;
  }

  private validatePortalUrl(value: unknown): string | undefined {
    if (value === undefined) return undefined;
    if (typeof value !== 'string' || !value) throw new Error('授权门户地址无效');
    let portal: URL;
    try { portal = new URL(value); } catch { throw new Error('授权门户地址无效'); }
    const service = new URL(this.baseUrl);
    if (portal.protocol !== 'https:' || portal.hostname !== service.hostname || portal.username || portal.password) throw new Error('授权门户地址不受信任');
    return value;
  }

  private async licensePost(path: string, body: Record<string, string>): Promise<{ license: unknown; portalUrl?: string }> {
    const payload = await this.request(path, { method: 'POST', body });
    if (!payload.license) throw new Error('授权服务未返回签名许可证');
    const portalUrl = this.validatePortalUrl(payload.portalUrl);
    return { license: payload.license, ...(portalUrl ? { portalUrl } : {}) };
  }

  activate(licenseKey: string, deviceId: string): Promise<{ license: unknown; portalUrl?: string }> {
    return this.licensePost('/v1/licenses/activate', { licenseKey, deviceId, product: 'myagent' });
  }

  refresh(licenseId: string, deviceId: string): Promise<{ license: unknown; portalUrl?: string }> {
    return this.licensePost('/v1/licenses/refresh', { licenseId, deviceId, product: 'myagent' });
  }

  async catalog(hostVersion: string, hostApi: string): Promise<PackCatalogResponse> {
    if (!hostVersion.trim() || !hostApi.trim() || hostVersion.length > 128 || hostApi.length > 128) throw new Error('宿主版本参数无效');
    const payload = await this.request('/v1/packs/catalog', { method: 'GET', query: { hostVersion, hostApi }, maxResponseBytes: MAX_CATALOG_RESPONSE_BYTES });
    return validateCatalog(payload);
  }

  async catalogWithEtag(
    hostVersion: string,
    hostApi: string,
    ifNoneMatch?: string,
    channel: 'stable' | 'beta' = 'stable',
  ): Promise<{ notModified: true; etag?: string } | { notModified: false; catalog: PackCatalogResponse; etag?: string }> {
    if (!hostVersion.trim() || !hostApi.trim() || hostVersion.length > 128 || hostApi.length > 128) throw new Error('宿主版本参数无效');
    const res = await this.requestRaw('/v1/packs/catalog', {
      method: 'GET',
      query: { hostVersion, hostApi, channel },
      headers: ifNoneMatch ? { 'If-None-Match': ifNoneMatch } : undefined,
      maxResponseBytes: MAX_CATALOG_RESPONSE_BYTES,
      allowNotModified: true,
    });
    if (res.status === 304) return { notModified: true, ...(res.etag ? { etag: res.etag } : {}) };
    return { notModified: false, catalog: validateCatalog(res.payload!), ...(res.etag ? { etag: res.etag } : {}) };
  }

  async sendOtp(destination: string, channel: 'email' | 'sms'): Promise<{ ok: boolean; retryAfterSeconds: number }> {
    const payload = await this.request('/v1/auth/otp/send', {
      method: 'POST',
      body: { destination: destination.trim(), channel },
      skipAuth: true,
    });
    return { ok: Boolean(payload.ok), retryAfterSeconds: Number(payload.retryAfterSeconds ?? 60) };
  }

  async verifyOtp(destination: string, code: string, deviceId: string, meta?: { platform?: string; appVersion?: string }): Promise<AuthSessionTokens> {
    const payload = await this.request('/v1/auth/otp/verify', {
      method: 'POST',
      body: { destination: destination.trim(), code: code.trim(), deviceId, product: 'myagent', ...(meta ?? {}) },
      skipAuth: true,
    });
    return {
      accessToken: requiredString(payload, 'accessToken'),
      refreshToken: requiredString(payload, 'refreshToken'),
      expiresAt: requiredDate(payload, 'expiresAt'),
      ...(isRecord(payload.user) ? { user: payload.user as AuthSessionTokens['user'] } : {}),
    };
  }

  async refreshSession(refreshToken: string, deviceId: string): Promise<AuthSessionTokens> {
    const payload = await this.request('/v1/auth/token/refresh', {
      method: 'POST',
      body: { refreshToken, deviceId },
      skipAuth: true,
    });
    return {
      accessToken: requiredString(payload, 'accessToken'),
      refreshToken: requiredString(payload, 'refreshToken'),
      expiresAt: requiredDate(payload, 'expiresAt'),
      ...(isRecord(payload.user) ? { user: payload.user as AuthSessionTokens['user'] } : {}),
    };
  }

  async fetchPlans(): Promise<SubscriptionPlanOffer[]> {
    const payload = await this.request('/v1/plans', { method: 'GET', skipAuth: true });
    if (!Array.isArray(payload.plans)) throw new Error('套餐列表响应格式无效');
    return payload.plans as SubscriptionPlanOffer[];
  }

  async createOrder(
    input: { planCode: string; provider: 'wechat' | 'alipay' | 'stripe'; deviceId: string },
    idempotencyKey: string,
  ): Promise<SubscriptionOrder> {
    if (!idempotencyKey.trim() || idempotencyKey.length > 128) throw new Error('缺少有效的 Idempotency-Key');
    const payload = await this.request('/v1/orders', {
      method: 'POST',
      headers: { 'Idempotency-Key': idempotencyKey },
      body: input,
    });
    if (typeof payload.payUrl === 'string' && payload.payUrl) validateDownloadUrl(payload.payUrl);
    return {
      orderId: requiredString(payload, 'orderId'),
      planCode: requiredString(payload, 'planCode'),
      status: requiredString(payload, 'status') as SubscriptionOrder['status'],
      amountCents: requiredBytes(payload, 'amountCents'),
      currency: requiredString(payload, 'currency'),
      ...(typeof payload.payUrl === 'string' ? { payUrl: payload.payUrl } : {}),
      ...(typeof payload.qrCode === 'string' ? { qrCode: payload.qrCode } : {}),
      ...(typeof payload.expiresAt === 'string' ? { expiresAt: payload.expiresAt } : {}),
    };
  }

  async getOrder(orderId: string): Promise<SubscriptionOrder> {
    if (!SAFE_SEGMENT.test(orderId)) throw new Error('订单 ID 无效');
    const payload = await this.request(`/v1/orders/${encodeURIComponent(orderId)}`, { method: 'GET' });
    return {
      orderId: requiredString(payload, 'orderId'),
      planCode: requiredString(payload, 'planCode'),
      status: requiredString(payload, 'status') as SubscriptionOrder['status'],
      amountCents: requiredBytes(payload, 'amountCents'),
      currency: requiredString(payload, 'currency'),
      ...(typeof payload.payUrl === 'string' ? { payUrl: payload.payUrl } : {}),
      ...(typeof payload.qrCode === 'string' ? { qrCode: payload.qrCode } : {}),
      ...(typeof payload.expiresAt === 'string' ? { expiresAt: payload.expiresAt } : {}),
    };
  }

  async listDevices(): Promise<{ seatLimit: number; devices: RegisteredDevice[] }> {
    const payload = await this.request('/v1/devices', { method: 'GET' });
    if (!Array.isArray(payload.devices)) throw new Error('设备列表响应格式无效');
    return { seatLimit: requiredBytes(payload, 'seatLimit'), devices: payload.devices as RegisteredDevice[] };
  }

  async unbindDevice(deviceId: string): Promise<{ ok: boolean }> {
    if (!SAFE_SEGMENT.test(deviceId)) throw new Error('设备 ID 无效');
    const payload = await this.request(`/v1/devices/${encodeURIComponent(deviceId)}/unbind`, { method: 'POST' });
    return { ok: Boolean(payload.ok) };
  }

  async fetchRulepackCatalog(): Promise<RulepackCatalogItem[]> {
    const payload = await this.request('/v1/rulepacks/catalog', { method: 'GET', maxResponseBytes: MAX_RULEPACK_RESPONSE_BYTES });
    if (!Array.isArray(payload.items)) throw new Error('微规则包目录响应格式无效');
    return payload.items as RulepackCatalogItem[];
  }

  async fetchRulepackLatest(packId: string, ruleSetId: string): Promise<Record<string, unknown>> {
    if (!isSafeEntitlementCode(packId) || !SAFE_SEGMENT.test(ruleSetId)) throw new Error('微规则包标识无效');
    return this.request(`/v1/rulepacks/${encodeURIComponent(packId)}/${encodeURIComponent(ruleSetId)}/latest`, {
      method: 'GET',
      maxResponseBytes: MAX_RULEPACK_RESPONSE_BYTES,
    });
  }

  async downloadTicket(packId: string, releaseId: string, licenseId: string, deviceId: string): Promise<PackDownloadTicket> {
    if (!isSafeEntitlementCode(packId) || packId === 'base') throw new Error('职业包 packId 无效');
    for (const [field, value] of Object.entries({ releaseId, licenseId, deviceId })) if (!value.trim() || value.length > 256) throw new Error(`${field} 参数无效`);
    const payload = await this.request('/v1/packs/download-ticket', { method: 'POST', body: { packId, releaseId, licenseId, deviceId } });
    const ticket = payload.ticket === undefined ? payload : payload.ticket;
    if (!isRecord(ticket)) throw new Error('下载票据结构无效');
    if (ticket.packId !== packId || ticket.releaseId !== releaseId) throw new Error('下载票据与请求的职业包或发布版本不一致');
    requiredString(ticket, 'downloadUrl');
    validateDownloadUrl(ticket.downloadUrl as string);
    if (typeof ticket.archiveSha256 !== 'string' || !SHA256.test(ticket.archiveSha256)) throw new Error('下载票据归档摘要无效');
    requiredBytes(ticket, 'archiveBytes');
    requiredDate(ticket, 'expiresAt');
    return ticket as unknown as PackDownloadTicket;
  }
}
