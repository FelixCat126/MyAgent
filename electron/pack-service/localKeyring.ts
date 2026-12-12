import { constants } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createPublicKey } from 'node:crypto';
import { PROFESSIONAL_PACK_PUBLISHER_ID } from '../../src/features/packs/types';
import { PackKeyring, type PackKeyringEntry } from '../packs/signature';

export const MAX_PROFESSIONAL_PACK_KEYRING_BYTES = 64 * 1024;
const MAX_PUBLIC_KEY_BYTES = 16 * 1024;
const KEY_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

async function readKeyFile(filePath: string, optional: boolean): Promise<string | undefined> {
  let handle: Awaited<ReturnType<typeof fs.open>>;
  try { handle = await fs.open(filePath, constants.O_RDONLY | constants.O_NOFOLLOW); }
  catch (error) {
    if (optional && (error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) throw new Error('职业包公钥文件必须是普通文件');
    if (stat.size > MAX_PROFESSIONAL_PACK_KEYRING_BYTES) throw new Error('职业包公钥文件超过 64 KiB 限制');
    // Read at most one extra byte so a file growing after stat cannot bypass the cap.
    const buffer = Buffer.alloc(MAX_PROFESSIONAL_PACK_KEYRING_BYTES + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    if (offset > MAX_PROFESSIONAL_PACK_KEYRING_BYTES) throw new Error('职业包公钥文件超过 64 KiB 限制');
    return buffer.subarray(0, offset).toString('utf8');
  } finally { await handle.close(); }
}

function publicKeyPem(input: unknown): string {
  if (typeof input !== 'string' || !input.trim() || Buffer.byteLength(input, 'utf8') > MAX_PUBLIC_KEY_BYTES) {
    throw new Error('职业包公钥必须是有效的 Ed25519 公钥 PEM');
  }
  const pem = input.replace(/\\n/g, '\n').trim();
  // createPublicKey also accepts private PEMs and derives their public half. Reject
  // that input explicitly: bundled trust configuration must never contain secrets.
  if (/PRIVATE KEY/i.test(pem) || !pem.startsWith('-----BEGIN PUBLIC KEY-----') || !pem.endsWith('-----END PUBLIC KEY-----')) {
    throw new Error('职业包签名配置只接受公钥，不能包含私钥');
  }
  try {
    const key = createPublicKey(pem);
    if (key.type !== 'public' || key.asymmetricKeyType !== 'ed25519') throw new Error('invalid key type');
    return key.export({ type: 'spki', format: 'pem' }).toString();
  } catch { throw new Error('职业包公钥必须是有效的 Ed25519 公钥 PEM'); }
}

function normalizeEntry(value: unknown): PackKeyringEntry & { publicKey: string } {
  if (!record(value) || Object.keys(value).some(key => !['keyId', 'publicKey', 'publisherId'].includes(key))
    || typeof value.keyId !== 'string' || !KEY_ID.test(value.keyId)
    || value.publisherId !== undefined && value.publisherId !== PROFESSIONAL_PACK_PUBLISHER_ID) {
    throw new Error('职业包公钥条目格式或发布者无效');
  }
  return { keyId: value.keyId, publicKey: publicKeyPem(value.publicKey), publisherId: PROFESSIONAL_PACK_PUBLISHER_ID };
}

/** Load only the fixed bundled public key file plus the existing explicit env key. */
export async function loadProfessionalPackKeyring(appPath: string): Promise<PackKeyring> {
  const entries = new Map<string, PackKeyringEntry & { publicKey: string }>();
  const add = (entry: PackKeyringEntry & { publicKey: string }): void => {
    const previous = entries.get(entry.keyId);
    if (previous && (previous.publicKey !== entry.publicKey || previous.publisherId !== entry.publisherId)) {
      throw new Error(`职业包签名密钥 ID 冲突，不能覆盖已有公钥：${entry.keyId}`);
    }
    if (!previous) entries.set(entry.keyId, entry);
  };
  const bundledPath = path.join(appPath, 'resources', 'professional-pack-keys', 'community-development.json');
  const bundled = await readKeyFile(bundledPath, true);
  if (bundled !== undefined) {
    let value: unknown;
    try { value = JSON.parse(bundled); }
    catch { throw new Error('职业包公钥配置不是有效 JSON'); }
    if (!record(value) || value.schemaVersion !== 1 || !Array.isArray(value.keys) || value.keys.length > 32
      || Object.keys(value).some(key => !['schemaVersion', 'keys'].includes(key))) {
      throw new Error('职业包公钥配置格式无效');
    }
    for (const entry of value.keys) add(normalizeEntry(entry));
  }
  const configuredPath = process.env.MYAGENT_PACK_PUBLIC_KEY_PATH;
  const configured = configuredPath ? await readKeyFile(configuredPath, false) : process.env.MYAGENT_PACK_PUBLIC_KEY;
  if (configured?.trim()) add(normalizeEntry({
    keyId: process.env.MYAGENT_PACK_KEY_ID || 'myagent-pack-2026', publicKey: configured,
  }));
  return new PackKeyring([...entries.values()]);
}
