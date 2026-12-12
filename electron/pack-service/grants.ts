import { constants as fsConstants } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { PackCapabilityGrant } from '../../src/features/packs/types';
import { isProfessionalPackId, isSha256 } from '../../src/features/packs/paths';
import { isStableCapabilityId, type CapabilityGrantStore } from '../pack-host';

const GRANT_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const MAX_STORE_BYTES = 16 * 1024 * 1024;
const MAX_GRANTS = 4_096;

export interface MutableCapabilityGrantStore extends CapabilityGrantStore {
  grant(input: PackCapabilityGrant): Promise<PackCapabilityGrant>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function cloneGrant(grant: PackCapabilityGrant): PackCapabilityGrant {
  return {
    id: grant.id,
    packId: grant.packId,
    releaseDigest: grant.releaseDigest,
    capabilityId: grant.capabilityId,
    createdAt: grant.createdAt,
    ...(grant.sourcePaths ? { sourcePaths: [...grant.sourcePaths] } : {}),
    ...(grant.outputRoot ? { outputRoot: grant.outputRoot } : {}),
    ...(grant.hosts ? { hosts: [...grant.hosts] } : {}),
  };
}

function validPaths(value: unknown, allowRelative: boolean): value is string[] {
  return Array.isArray(value) && value.length > 0 && value.length <= 1_024
    && value.every((entry) => typeof entry === 'string' && entry.length > 0 && entry.length <= 4_096
      && entry.trim() === entry && !entry.includes('\0') && (allowRelative || path.isAbsolute(entry)))
    && new Set(value).size === value.length;
}

function validateGrant(value: unknown): PackCapabilityGrant {
  if (!isRecord(value) || Object.keys(value).some((key) => !['id', 'packId', 'releaseDigest', 'capabilityId', 'createdAt', 'sourcePaths', 'outputRoot', 'hosts'].includes(key))
    || typeof value.id !== 'string' || !GRANT_ID.test(value.id)
    || !isProfessionalPackId(value.packId) || typeof value.releaseDigest !== 'string' || !isSha256(value.releaseDigest)
    || !isStableCapabilityId(value.capabilityId)
    || !Number.isSafeInteger(value.createdAt) || Number(value.createdAt) < 0) {
    throw new Error('职业包授权记录结构或绑定无效');
  }
  if (value.sourcePaths !== undefined && !validPaths(value.sourcePaths, false)) throw new Error('职业包授权来源路径无效');
  if (value.outputRoot !== undefined && (typeof value.outputRoot !== 'string' || !value.outputRoot
    || value.outputRoot.length > 4_096 || value.outputRoot.trim() !== value.outputRoot || !path.isAbsolute(value.outputRoot))) {
    throw new Error('职业包授权输出目录无效');
  }
  if (value.hosts !== undefined && (!validPaths(value.hosts, true)
    || value.hosts.some((host) => host.includes('*') || /[\\/?#@\s]/.test(host)))) throw new Error('职业包授权主机白名单无效');
  return cloneGrant(value as unknown as PackCapabilityGrant);
}

/**
 * Durable grants retain independent IDs as well as exact pack/release/capability
 * bindings, so a later file selection cannot replace an older task's authorization.
 */
export class FileCapabilityGrantStore implements MutableCapabilityGrantStore {
  private grants = new Map<string, PackCapabilityGrant>();
  private loaded = false;
  private queue: Promise<void> = Promise.resolve();

  constructor(readonly filePath: string) {}

  private serialized<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.queue.then(operation, operation);
    this.queue = result.then(() => undefined, () => undefined);
    return result;
  }

  private async load(): Promise<void> {
    if (this.loaded) return;
    this.grants = new Map();
    let handle: fs.FileHandle | undefined;
    try {
      handle = await fs.open(this.filePath, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW);
      const stat = await handle.stat();
      if (!stat.isFile() || stat.size > MAX_STORE_BYTES) throw new Error('职业包授权仓库不是有效普通文件或超过大小限制');
      const raw: unknown = JSON.parse((await handle.readFile()).toString('utf8'));
      if (!isRecord(raw) || raw.schemaVersion !== 1 || !Array.isArray(raw.grants)
        || Object.keys(raw).some((key) => !['schemaVersion', 'grants'].includes(key))
        || raw.grants.length > MAX_GRANTS) throw new Error('职业包授权仓库格式无效');
      for (const input of raw.grants) {
        const grant = validateGrant(input);
        if (this.grants.has(grant.id)) throw new Error('职业包授权仓库含重复 ID');
        this.grants.set(grant.id, grant);
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    } finally {
      await handle?.close();
    }
    this.loaded = true;
  }

  private async save(next: Map<string, PackCapabilityGrant>): Promise<void> {
    if (next.size > MAX_GRANTS) throw new Error('职业包授权数量超过仓库限制');
    const value = {
      schemaVersion: 1,
      grants: [...next.values()].map(cloneGrant).sort((left, right) => left.id.localeCompare(right.id)),
    };
    const bytes = JSON.stringify(value, null, 2);
    if (Buffer.byteLength(bytes, 'utf8') > MAX_STORE_BYTES) throw new Error('职业包授权仓库超过大小限制');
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

  async grant(input: PackCapabilityGrant): Promise<PackCapabilityGrant> {
    return this.serialized(async () => {
      await this.load();
      const grant = validateGrant(input);
      const previous = this.grants.get(grant.id);
      if (previous && (previous.packId !== grant.packId || previous.releaseDigest !== grant.releaseDigest
        || previous.capabilityId !== grant.capabilityId)) {
        throw new Error('授权 ID 不能重新绑定到其他包、版本或能力');
      }
      const next = new Map(this.grants);
      next.set(grant.id, grant);
      await this.save(next);
      this.grants = next;
      return cloneGrant(grant);
    });
  }

  async findGrant(packId: string, releaseDigest: string, capabilityId: string): Promise<PackCapabilityGrant | undefined> {
    return this.serialized(async () => {
      await this.load();
      const matches = [...this.grants.values()].filter((grant) => grant.packId === packId
        && grant.releaseDigest === releaseDigest && grant.capabilityId === capabilityId);
      if (matches.length > 1) throw new Error('同一能力存在多份授权，必须由任务显式选择 grantIds');
      return matches[0] ? cloneGrant(matches[0]) : undefined;
    });
  }

  async revoke(id: string): Promise<boolean> {
    return this.serialized(async () => {
      await this.load();
      const next = new Map(this.grants);
      const removed = next.delete(id);
      if (!removed) return false;
      await this.save(next);
      this.grants = next;
      return true;
    });
  }

  async list(): Promise<PackCapabilityGrant[]> {
    return this.serialized(async () => {
      await this.load();
      return [...this.grants.values()].map(cloneGrant);
    });
  }
}
