import { constants as fsConstants } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type {
  ProfessionalPackDraftKey,
  ProfessionalPackDraftPayload,
  ProfessionalPackDraftSaveInput,
  ProfessionalPackDraftSnapshot,
} from '../../src/features/packs/api';
import { getPersistDecryptor, getPersistEncryptionStatus, getPersistEncryptor } from '../utils/securePersist';
import { isProfessionalPackId } from '../../src/features/packs/paths';

const MAX_STORE_BYTES = 4 * 1024 * 1024;
const MAX_DRAFT_BYTES = 512 * 1024;
const MAX_DRAFTS = 100;
const MAX_DEPTH = 64;
const SAFE_SCOPE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

export interface ProfessionalPackDraftContextValidator {
  (key: ProfessionalPackDraftKey, options: { requireEntitlement: boolean }): Promise<void>;
}

interface DraftServiceOptions {
  validateContext: ProfessionalPackDraftContextValidator;
}

interface EncryptedDraftEntry {
  snapshot: ProfessionalPackDraftSnapshot;
  ciphertext: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function assertBoundedJson(value: unknown, depth = 0): void {
  if (depth > MAX_DEPTH) throw new Error('职业包草稿嵌套过深');
  if (Array.isArray(value)) {
    for (const item of value) assertBoundedJson(item, depth + 1);
    return;
  }
  if (isRecord(value)) {
    for (const child of Object.values(value)) assertBoundedJson(child, depth + 1);
    return;
  }
  if (value !== null && !['string', 'number', 'boolean'].includes(typeof value)) throw new Error('职业包草稿包含不可序列化值');
}

function assertKey(value: ProfessionalPackDraftKey): void {
  if (!isRecord(value) || !isProfessionalPackId(value.packId)
    || typeof value.taskScope !== 'string' || !SAFE_SCOPE.test(value.taskScope)
    || typeof value.viewId !== 'string' || !SAFE_SCOPE.test(value.viewId)
    || (value.workspaceId !== undefined && (typeof value.workspaceId !== 'string' || !SAFE_SCOPE.test(value.workspaceId)))) {
    throw new Error('职业包草稿身份或工作区/任务/视图作用域无效');
  }
  const origin = value.origin;
  if (!isRecord(origin) || origin.packId !== value.packId
    || typeof origin.version !== 'string' || !origin.version || origin.version.length > 32
    || typeof origin.releaseDigest !== 'string' || !/^[a-f0-9]{64}$/.test(origin.releaseDigest)
    || !Number.isSafeInteger(origin.checkpointVersion) || origin.checkpointVersion < 1) {
    throw new Error('职业包草稿 origin 无效');
  }
}

function canonicalKey(key: ProfessionalPackDraftKey): string {
  assertKey(key);
  return JSON.stringify({
    packId: key.packId,
    origin: {
      packId: key.origin.packId,
      version: key.origin.version,
      releaseDigest: key.origin.releaseDigest,
      checkpointVersion: key.origin.checkpointVersion,
    },
    ...(key.workspaceId ? { workspaceId: key.workspaceId } : {}),
    taskScope: key.taskScope,
    viewId: key.viewId,
  });
}

function assertPayload(value: ProfessionalPackDraftPayload): void {
  if (!isRecord(value) || !isRecord(value.input) || !isRecord(value.jsonDrafts)
    || Object.values(value.jsonDrafts).some((entry) => typeof entry !== 'string')) {
    throw new Error('职业包草稿 input 或 JSON 原文结构无效');
  }
  assertBoundedJson(value);
  if (Buffer.byteLength(JSON.stringify(value), 'utf8') > MAX_DRAFT_BYTES) throw new Error('职业包草稿超过单份大小限制');
}

function assertSnapshot(value: ProfessionalPackDraftSnapshot): void {
  if (!isRecord(value) || !Number.isSafeInteger(value.updatedAt) || value.updatedAt < 0) throw new Error('职业包草稿时间无效');
  assertKey(value.key);
  assertPayload(value.payload);
}

export class ProfessionalPackDraftService {
  private queue: Promise<void> = Promise.resolve();

  constructor(readonly filePath: string, private readonly options: DraftServiceOptions) {}

  private serialized<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.queue.then(operation, operation);
    this.queue = result.then(() => undefined, () => undefined);
    return result;
  }

  private async load(): Promise<Map<string, EncryptedDraftEntry>> {
    const entries = new Map<string, EncryptedDraftEntry>();
    const decrypt = getPersistDecryptor();
    if (!decrypt) throw new Error('系统钥匙串不可用，无法读取加密职业包草稿');
    let handle: fs.FileHandle | undefined;
    try {
      handle = await fs.open(this.filePath, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW);
      const stat = await handle.stat();
      if (!stat.isFile() || stat.size > MAX_STORE_BYTES) throw new Error('职业包草稿仓库不是有效普通文件或超过大小限制');
      const raw: unknown = JSON.parse((await handle.readFile()).toString('utf8'));
      if (!isRecord(raw) || raw.schemaVersion !== 1 || raw.encryption !== 'safeStorage' || !Array.isArray(raw.entries)
        || Object.keys(raw).some((key) => !['schemaVersion', 'encryption', 'entries'].includes(key))
        || raw.entries.length > MAX_DRAFTS || raw.entries.some((entry) => typeof entry !== 'string')) {
        throw new Error('职业包草稿仓库格式无效');
      }
      for (const ciphertext of raw.entries) {
        const snapshot = JSON.parse(decrypt(ciphertext)) as ProfessionalPackDraftSnapshot;
        assertSnapshot(snapshot);
        const key = canonicalKey(snapshot.key);
        if (entries.has(key)) throw new Error('职业包草稿仓库含重复身份');
        entries.set(key, { snapshot, ciphertext });
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    } finally {
      await handle?.close();
    }
    return entries;
  }

  private async save(entries: Map<string, EncryptedDraftEntry>): Promise<void> {
    const bytes = JSON.stringify({
      schemaVersion: 1,
      encryption: 'safeStorage',
      entries: [...entries.entries()].sort(([left], [right]) => left.localeCompare(right)).map(([, entry]) => entry.ciphertext),
    });
    if (Buffer.byteLength(bytes, 'utf8') > MAX_STORE_BYTES) throw new Error('职业包草稿仓库超过大小限制');
    await fs.mkdir(path.dirname(this.filePath), { recursive: true, mode: 0o700 });
    const temporary = `${this.filePath}.${randomUUID()}.tmp`;
    let handle: fs.FileHandle | undefined;
    try {
      handle = await fs.open(temporary, 'wx', 0o600);
      await handle.writeFile(bytes, 'utf8');
      await handle.sync();
      await handle.close();
      handle = undefined;
      await fs.rename(temporary, this.filePath);
    } finally {
      await handle?.close().catch(() => undefined);
      await fs.unlink(temporary).catch(() => undefined);
    }
  }

  async get(key: ProfessionalPackDraftKey): Promise<ProfessionalPackDraftSnapshot | undefined> {
    return this.serialized(async () => {
      await this.options.validateContext(key, { requireEntitlement: true });
      const snapshot = (await this.load()).get(canonicalKey(key))?.snapshot;
      return snapshot ? clone(snapshot) : undefined;
    });
  }

  async saveDraft(input: ProfessionalPackDraftSaveInput): Promise<{ updatedAt: number }> {
    return this.serialized(async () => {
      const { payload: _payload, ...draftKey } = input;
      await this.options.validateContext(draftKey, { requireEntitlement: false });
      assertPayload(input.payload);
      if (getPersistEncryptionStatus() !== 'keychain') throw new Error('系统钥匙串不可用或强度不足，未保存职业包草稿，避免明文落盘');
      const encrypt = getPersistEncryptor();
      if (!encrypt) throw new Error('系统钥匙串不可用，无法加密职业包草稿');
      const entries = await this.load();
      const snapshot: ProfessionalPackDraftSnapshot = {
        key: {
          packId: input.packId,
          origin: clone(input.origin),
          ...(input.workspaceId ? { workspaceId: input.workspaceId } : {}),
          taskScope: input.taskScope,
          viewId: input.viewId,
        },
        payload: clone(input.payload),
        updatedAt: Date.now(),
      };
      const ciphertext = encrypt(JSON.stringify(snapshot));
      entries.set(canonicalKey(input), { snapshot, ciphertext });
      const bounded = new Map([...entries.entries()]
        .sort(([, left], [, right]) => right.snapshot.updatedAt - left.snapshot.updatedAt)
        .slice(0, MAX_DRAFTS));
      await this.save(bounded);
      return { updatedAt: snapshot.updatedAt };
    });
  }

  async clear(key: ProfessionalPackDraftKey): Promise<void> {
    return this.serialized(async () => {
      const entries = await this.load();
      if (!entries.delete(canonicalKey(key))) return;
      await this.save(entries);
    });
  }
}
