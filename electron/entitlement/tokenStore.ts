import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { AuthSessionTokens } from '../../src/features/entitlement/types';

export interface SafeStorageLike {
  isEncryptionAvailable(): boolean;
  encryptString(plainText: string): Buffer;
  decryptString(encrypted: Buffer): string;
}

export interface EntitlementServerConfig {
  schemaVersion: 1;
  serviceUrl: string;
  portalUrl?: string;
  updatedAt: number;
}

async function writeAtomic(filePath: string, data: string): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 });
  const tmp = `${filePath}.${randomUUID().slice(0, 8)}.tmp`;
  try {
    await fs.writeFile(tmp, data, { encoding: 'utf8', mode: 0o600 });
    await fs.rename(tmp, filePath);
  } finally {
    await fs.rm(tmp, { force: true }).catch(() => undefined);
  }
}

/**
 * OS-keychain-backed token store using Electron `safeStorage`.
 * Fails closed when OS encryption is unavailable so refresh tokens are never persisted in plaintext.
 */
export class SecureAuthTokenStore {
  constructor(
    private readonly filePath: string,
    private readonly safeStorage: SafeStorageLike,
  ) {}

  async save(session: AuthSessionTokens): Promise<void> {
    if (!this.safeStorage.isEncryptionAvailable()) {
      throw new Error('当前系统密钥链不可用，拒绝以明文保存登录凭证');
    }
    const encrypted = this.safeStorage.encryptString(JSON.stringify(session));
    await writeAtomic(
      this.filePath,
      JSON.stringify({ schemaVersion: 1, cipher: 'safeStorage', payload: encrypted.toString('base64') }, null, 2),
    );
  }

  async load(): Promise<AuthSessionTokens | null> {
    try {
      const raw = await fs.readFile(this.filePath, 'utf8');
      const envelope = JSON.parse(raw) as { schemaVersion?: number; cipher?: string; payload?: string };
      if (envelope.schemaVersion !== 1 || envelope.cipher !== 'safeStorage' || typeof envelope.payload !== 'string') {
        return null;
      }
      if (!this.safeStorage.isEncryptionAvailable()) return null;
      const plain = this.safeStorage.decryptString(Buffer.from(envelope.payload, 'base64'));
      const parsed = JSON.parse(plain) as AuthSessionTokens;
      if (!parsed.accessToken || !parsed.refreshToken) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  async clear(): Promise<void> {
    await fs.rm(this.filePath, { force: true }).catch(() => undefined);
  }
}

export function validateEntitlementServiceUrl(raw: unknown): string {
  if (raw === undefined || raw === null) return '';
  if (typeof raw !== 'string') throw new Error('授权服务地址必须是字符串');
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  const parsed = new URL(trimmed);
  const localTest = process.env.MYAGENT_TEST_MODE === '1'
    && parsed.protocol === 'http:'
    && (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost');
  if ((parsed.protocol !== 'https:' && !localTest) || parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error('授权服务地址必须为不含凭证的 HTTPS 基础地址');
  }
  return parsed.href.replace(/\/+$/, '');
}

export async function readEntitlementServerConfig(filePath: string): Promise<EntitlementServerConfig | null> {
  try {
    const parsed = JSON.parse(await fs.readFile(filePath, 'utf8')) as Partial<EntitlementServerConfig>;
    if (parsed.schemaVersion !== 1 || typeof parsed.serviceUrl !== 'string') return null;
    const serviceUrl = validateEntitlementServiceUrl(parsed.serviceUrl);
    const portalUrl = parsed.portalUrl ? validateEntitlementServiceUrl(parsed.portalUrl) : undefined;
    return {
      schemaVersion: 1,
      serviceUrl,
      ...(portalUrl ? { portalUrl } : {}),
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export async function saveEntitlementServerConfig(
  filePath: string,
  input: { serviceUrl: string; portalUrl?: string },
): Promise<EntitlementServerConfig> {
  const serviceUrl = validateEntitlementServiceUrl(input.serviceUrl);
  const portalUrl = input.portalUrl ? validateEntitlementServiceUrl(input.portalUrl) : undefined;
  const record: EntitlementServerConfig = {
    schemaVersion: 1,
    serviceUrl,
    ...(portalUrl ? { portalUrl } : {}),
    updatedAt: Date.now(),
  };
  await writeAtomic(filePath, JSON.stringify(record, null, 2));
  return record;
}
