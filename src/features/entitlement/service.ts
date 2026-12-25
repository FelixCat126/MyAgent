import { createPublicKey, verify as verifySignature, type KeyObject } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { licensePayload, assertIsoDate } from './canonical';
import { assertSafeEntitlementCode, featurePackId, isSafeEntitlementCode, packDisplayName, registerPackEntitlementCodes } from './packPolicy';
import type { EntitlementFeature, EntitlementMode, EntitlementSnapshot, LicenseEntitlement, ProductLicenseDocument } from './types';

export interface EntitlementServiceOptions {
  mode: EntitlementMode;
  filePath: string;
  devicePath: string;
  publicKey?: string | KeyObject;
  keyId?: string;
  /** Supports zero-downtime key rotation; takes precedence alongside publicKey/keyId. */
  publicKeys?: ReadonlyArray<{ keyId: string; publicKey: string | KeyObject }>;
  now?: () => number;
}

interface OnlineValidationMetadata {
  schemaVersion: 1;
  licenseId: string;
  validatedAt: number;
}

export class EntitlementService {
  private deviceIdPromise?: Promise<string>;
  private onlineValidation?: OnlineValidationMetadata;
  constructor(private readonly options: EntitlementServiceOptions) {}
  private now(): number { return this.options.now?.() ?? Date.now(); }
  private get onlineValidationPath(): string { return `${this.options.filePath}.online-validation.json`; }

  private async deviceId(): Promise<string> {
    if (!this.deviceIdPromise) this.deviceIdPromise = (async () => {
      try {
        const stored = JSON.parse(await fs.readFile(this.options.devicePath, 'utf8')) as { id?: string };
        if (stored.id && /^[a-f0-9-]{16,64}$/i.test(stored.id)) return stored.id;
      } catch { /* Create a new installation identifier. */ }
      const id = randomUUID();
      await fs.mkdir(path.dirname(this.options.devicePath), { recursive: true });
      await fs.writeFile(this.options.devicePath, JSON.stringify({ id }), { mode: 0o600 });
      return id;
    })();
    return this.deviceIdPromise;
  }

  async currentDeviceId(): Promise<string> { return this.deviceId(); }

  async verifyDocument(input: unknown): Promise<ProductLicenseDocument> {
    const document = input as ProductLicenseDocument;
    if (!document || document.schemaVersion !== 1 || document.product !== 'myagent') throw new Error('许可证结构或产品无效');
    for (const field of ['licenseId', 'customerId', 'deviceId', 'issuedAt', 'serverTime', 'nonce'] as const) if (typeof document[field] !== 'string' || !document[field].trim()) throw new Error(`许可证字段 ${field} 无效`);
    if (document.deviceId !== await this.deviceId()) throw new Error('许可证不属于当前设备');
    assertIsoDate(document.issuedAt, 'issuedAt');
    assertIsoDate(document.serverTime, 'serverTime');
    if (this.now() + 300_000 < Date.parse(document.serverTime)) throw new Error('本机时间早于授权服务器时间，无法验证许可证');
    if (!Array.isArray(document.entitlements) || !document.entitlements.length) throw new Error('许可证不包含任何授权');
    const codes = new Set<string>();
    for (const entitlement of document.entitlements) {
      if (!entitlement || typeof entitlement !== 'object' || !isSafeEntitlementCode(entitlement.code) || !['monthly', 'yearly', 'perpetual', 'trial'].includes(entitlement.plan) || !['active', 'expired', 'revoked'].includes(entitlement.status)) throw new Error('授权 code、计划或状态无效');
      if (codes.has(entitlement.code)) throw new Error(`许可证包含重复授权：${entitlement.code}`);
      codes.add(entitlement.code);
      assertIsoDate(entitlement.validFrom, 'validFrom');
      assertIsoDate(entitlement.expiresAt, 'expiresAt', true);
      assertIsoDate(entitlement.offlineGraceUntil, 'offlineGraceUntil', true);
      if (!Array.isArray(entitlement.features) || !entitlement.features.length || entitlement.features.some((feature) => !isSafeEntitlementCode(feature))) throw new Error('授权能力列表为空或包含无效 code');
    }
    if (document.signature?.algorithm !== 'Ed25519' || !document.signature.keyId || !document.signature.value) {
      throw new Error('许可证签名算法或密钥标识无效');
    }
    const keyring = new Map<string, string | KeyObject>();
    for (const entry of this.options.publicKeys ?? []) {
      if (entry.keyId && entry.publicKey) keyring.set(entry.keyId, entry.publicKey);
    }
    if (this.options.keyId && this.options.publicKey) {
      keyring.set(this.options.keyId, this.options.publicKey);
    }
    const selectedKey = keyring.get(document.signature.keyId);
    if (!selectedKey) throw new Error('许可证签名算法或密钥标识无效');
    const publicKey = typeof selectedKey === 'string' ? createPublicKey(selectedKey) : selectedKey;
    const signatureBytes = Buffer.from(document.signature.value, 'base64');
    if (signatureBytes.length !== 64 || signatureBytes.toString('base64') !== document.signature.value) {
      throw new Error('许可证签名校验失败');
    }
    const valid = verifySignature(null, Buffer.from(licensePayload(document)), publicKey, signatureBytes);
    if (!valid) throw new Error('许可证签名校验失败');
    return document;
  }

  private async readDocument(): Promise<ProductLicenseDocument | undefined> {
    try { return await this.verifyDocument(JSON.parse(await fs.readFile(this.options.filePath, 'utf8'))); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined; throw error; }
  }

  private async writeJsonAtomically(filePath: string, value: unknown): Promise<void> {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    const temporary = `${filePath}.${randomUUID()}.tmp`;
    try {
      await fs.writeFile(temporary, JSON.stringify(value, null, 2), { mode: 0o600 });
      await fs.rename(temporary, filePath);
    } finally { await fs.rm(temporary, { force: true }).catch(() => undefined); }
  }

  private async recordOnlineValidation(document: ProductLicenseDocument): Promise<void> {
    const metadata: OnlineValidationMetadata = { schemaVersion: 1, licenseId: document.licenseId, validatedAt: this.now() };
    if (!Number.isFinite(metadata.validatedAt) || metadata.validatedAt < 0) throw new Error('在线验证时间无效');
    await this.writeJsonAtomically(this.onlineValidationPath, metadata);
    this.onlineValidation = metadata;
  }

  async activate(input: unknown, targetCode: EntitlementFeature = 'lawyer-cn'): Promise<EntitlementSnapshot> {
    assertSafeEntitlementCode(targetCode);
    const document = await this.verifyDocument(input);
    await this.writeJsonAtomically(this.options.filePath, document);
    await this.recordOnlineValidation(document);
    registerPackEntitlementCodes(document.entitlements.map((item) => item.code));
    return this.snapshot(targetCode);
  }

  async clear(): Promise<void> {
    this.onlineValidation = undefined;
    await Promise.all([
      fs.rm(this.options.filePath, { force: true }),
      fs.rm(this.onlineValidationPath, { force: true }),
    ]);
  }

  private async lastOnlineValidatedAt(document: ProductLicenseDocument | undefined): Promise<number | undefined> {
    if (!document) return this.options.mode === 'community' ? this.onlineValidation?.validatedAt : undefined;
    if (this.onlineValidation?.licenseId === document.licenseId) return this.onlineValidation.validatedAt;
    try {
      const stored = JSON.parse(await fs.readFile(this.onlineValidationPath, 'utf8')) as Partial<OnlineValidationMetadata>;
      if (stored.schemaVersion !== 1 || stored.licenseId !== document.licenseId || typeof stored.validatedAt !== 'number' || !Number.isFinite(stored.validatedAt) || stored.validatedAt < 0) return undefined;
      this.onlineValidation = stored as OnlineValidationMetadata;
      return stored.validatedAt;
    } catch { return undefined; }
  }

  private ownedEntitlement(code: EntitlementFeature, document: ProductLicenseDocument): { entitlement?: LicenseEntitlement; ambiguous: boolean } {
    // legal.* is a legacy feature namespace, not a way to create a new pack with the same name.
    if (code.startsWith('legal.')) {
      const lawyer = document.entitlements.find((item) => item.code === 'lawyer-cn');
      return { entitlement: lawyer?.features.includes(code) ? lawyer : undefined, ambiguous: false };
    }
    const direct = document.entitlements.find((item) => item.code === code);
    if (direct) return { entitlement: direct, ambiguous: false };
    const owners = document.entitlements.filter((item) => item.code !== 'base' && item.features.includes(code));
    return { entitlement: owners.length === 1 ? owners[0] : undefined, ambiguous: owners.length > 1 };
  }

  private fromDocument(code: EntitlementFeature, document: ProductLicenseDocument | undefined, lastValidatedAt: number, lastOnlineValidatedAt?: number): EntitlementSnapshot {
    const packId = featurePackId(code);
    const name = packDisplayName(packId);
    const online = lastOnlineValidatedAt === undefined ? {} : { lastOnlineValidatedAt };
    if (this.options.mode === 'community') return { mode: 'community', code, status: 'community', active: true, message: `社区模式：当前${name}可用`, lastValidatedAt, ...online };
    if (code === 'base' || packId === 'base') return { mode: 'subscription', code, status: 'active', active: true, message: '通用基础能力可用', lastValidatedAt, ...online };
    if (!document) return { mode: 'subscription', code, status: 'missing', active: false, message: `${name}尚未激活有效订阅`, lastValidatedAt, ...online };
    const owned = this.ownedEntitlement(code, document);
    if (owned.ambiguous) return { mode: 'subscription', code, status: 'invalid', active: false, message: `${name}能力在许可证中的归属不明确`, lastValidatedAt, ...online };
    const entitlement = owned.entitlement;
    if (!entitlement) return { mode: 'subscription', code, status: 'missing', active: false, message: `当前许可证不包含此${name}能力`, lastValidatedAt, ...online };
    const base = { mode: 'subscription' as const, code, plan: entitlement.plan, expiresAt: entitlement.expiresAt, offlineGraceUntil: entitlement.offlineGraceUntil, lastValidatedAt, ...online };
    if (entitlement.status === 'revoked') return { ...base, status: 'revoked', active: false, message: `${name}授权已被撤销` };
    if (entitlement.status === 'expired') return { ...base, status: 'expired', active: false, message: `${name}订阅已到期` };
    const now = this.now();
    if (Date.parse(entitlement.validFrom) > now) return { ...base, status: 'invalid', active: false, message: `${name}授权尚未生效` };
    if (entitlement.expiresAt && now > Date.parse(entitlement.expiresAt) && (!entitlement.offlineGraceUntil || now > Date.parse(entitlement.offlineGraceUntil))) return { ...base, status: 'expired', active: false, message: `${name}订阅及离线宽限期已结束` };
    if (entitlement.expiresAt && now > Date.parse(entitlement.expiresAt)) return { ...base, status: 'grace', active: true, message: `${name}已到期，当前处于离线宽限期` };
    if (entitlement.expiresAt && Date.parse(entitlement.expiresAt) - now <= 30 * 86_400_000) return { ...base, status: 'expiring-soon', active: true, message: `${name}订阅即将到期` };
    return { ...base, status: 'active', active: true, message: `${name}订阅有效` };
  }

  async snapshot(code: EntitlementFeature): Promise<EntitlementSnapshot> {
    return (await this.snapshotMany([code]))[0];
  }

  async snapshotMany(codes: EntitlementFeature[]): Promise<EntitlementSnapshot[]> {
    for (const code of codes) assertSafeEntitlementCode(code);
    const lastValidatedAt = this.now();
    let document: ProductLicenseDocument | undefined;
    if (this.options.mode === 'subscription' && codes.some((code) => featurePackId(code) !== 'base')) {
      try { document = await this.readDocument(); }
      catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return codes.map((code) => featurePackId(code) === 'base'
          ? this.fromDocument(code, undefined, lastValidatedAt)
          : { mode: 'subscription' as const, code, status: 'invalid' as const, active: false, message, lastValidatedAt });
      }
    }
    const lastOnlineValidatedAt = await this.lastOnlineValidatedAt(document);
    return codes.map((code) => this.fromDocument(code, document, lastValidatedAt, lastOnlineValidatedAt));
  }

  async assertEnabled(code: EntitlementFeature): Promise<void> {
    const snapshot = await this.snapshot(code);
    if (!snapshot.active) {
      const error = new Error(`${packDisplayName(featurePackId(code))}未授权：${snapshot.message}`);
      (error as Error & { code?: string }).code = 'ENTITLEMENT_REQUIRED';
      throw error;
    }
  }
}
