import fs from 'node:fs';
import path from 'node:path';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { MatterProtectionStatus } from '../../src/features/matterSecurity/types';
import {
  DEFAULT_SCRYPT,
  deriveScryptKey,
  validScryptParams,
  validateMatterPassword,
  type MatterScryptParams,
} from './matterSecurityCrypto';

interface ProtectionRecord {
  matterId: string;
  kdf: MatterScryptParams;
  verifier: string;
}

interface ProtectionFile {
  version: 1;
  records: ProtectionRecord[];
}

function validMatterId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 512;
}

function validRecord(value: unknown): value is ProtectionRecord {
  if (!value || typeof value !== 'object') return false;
  const record = value as Partial<ProtectionRecord>;
  return validMatterId(record.matterId)
    && validScryptParams(record.kdf)
    && typeof record.verifier === 'string'
    && Buffer.from(record.verifier, 'base64').length === 32;
}

/**
 * Password verifiers are persisted with scrypt; successful unlocks exist only in
 * this main-process Set and disappear on restart or explicit lock.
 */
export class MatterProtectionManager {
  private records = new Map<string, ProtectionRecord>();
  private unlocked = new Set<string>();
  private loadError: Error | undefined;

  constructor(readonly file: string) {
    try {
      const raw = fs.readFileSync(file, 'utf8');
      const parsed = JSON.parse(raw) as Partial<ProtectionFile>;
      if (parsed.version !== 1 || !Array.isArray(parsed.records) || !parsed.records.every(validRecord)) {
        throw new Error('invalid format');
      }
      for (const record of parsed.records) {
        if (this.records.has(record.matterId)) throw new Error('duplicate matter');
        this.records.set(record.matterId, record);
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        this.loadError = new Error('案件保护配置不可读；为安全起见已拒绝访问');
      }
    }
  }

  private ready(): void {
    if (this.loadError) throw this.loadError;
  }

  status(matterId: string): MatterProtectionStatus {
    this.ready();
    if (!validMatterId(matterId)) throw new Error('案件标识无效');
    const isProtected = this.records.has(matterId);
    return {
      matterId,
      protected: isProtected,
      unlocked: !isProtected || this.unlocked.has(matterId),
    };
  }

  isLocked(matterId: string): boolean {
    const status = this.status(matterId);
    return status.protected && !status.unlocked;
  }

  assertReadable(matterId: string): void {
    if (this.isLocked(matterId)) throw new Error('案件已锁定，请先解锁');
  }

  private save(): void {
    const directory = path.dirname(this.file);
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    const temporary = `${fileSafeTempName(this.file)}.tmp`;
    const value: ProtectionFile = { version: 1, records: [...this.records.values()] };
    try {
      fs.writeFileSync(temporary, JSON.stringify(value), { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(temporary, this.file);
    } finally {
      try { fs.unlinkSync(temporary); } catch { /* renamed or never created */ }
    }
  }

  private async verifier(password: string, record: ProtectionRecord): Promise<Buffer> {
    return deriveScryptKey(password, record.kdf);
  }

  async setProtection(matterId: string, password: string): Promise<MatterProtectionStatus> {
    this.ready();
    if (!validMatterId(matterId)) throw new Error('案件标识无效');
    validateMatterPassword(password);
    if (this.records.has(matterId)) throw new Error('该案件已设置保护，请先验证原口令并解除保护');
    const kdf: MatterScryptParams = {
      name: 'scrypt',
      salt: randomBytes(16).toString('base64'),
      ...DEFAULT_SCRYPT,
      keyLength: 32,
    };
    const record: ProtectionRecord = { matterId, kdf, verifier: '' };
    const derived = await this.verifier(password, record);
    try {
      record.verifier = derived.toString('base64');
    } finally {
      derived.fill(0);
    }
    this.records.set(matterId, record);
    this.unlocked.delete(matterId);
    try {
      this.save();
    } catch (error) {
      this.records.delete(matterId);
      throw error;
    }
    return this.status(matterId);
  }

  async unlock(matterId: string, password: string): Promise<MatterProtectionStatus> {
    this.ready();
    const record = this.records.get(matterId);
    if (!record) return this.status(matterId);
    if (typeof password !== 'string' || password.length > 1024) throw new Error('口令错误');
    const derived = await this.verifier(password, record);
    let matches = false;
    try {
      const expected = Buffer.from(record.verifier, 'base64');
      matches = derived.length === expected.length && timingSafeEqual(derived, expected);
    } finally {
      derived.fill(0);
    }
    if (!matches) throw new Error('口令错误');
    this.unlocked.add(matterId);
    return this.status(matterId);
  }

  async removeProtection(matterId: string, password: string): Promise<MatterProtectionStatus> {
    const record = this.records.get(matterId);
    if (!record) return this.status(matterId);
    await this.unlock(matterId, password);
    this.records.delete(matterId);
    this.unlocked.delete(matterId);
    try {
      this.save();
    } catch (error) {
      this.records.set(matterId, record);
      throw error;
    }
    return this.status(matterId);
  }

  lock(matterId: string): MatterProtectionStatus {
    this.unlocked.delete(matterId);
    return this.status(matterId);
  }

  lockAll(): void {
    this.unlocked.clear();
  }
}

function fileSafeTempName(file: string): string {
  return `${file}.${process.pid}.${Date.now()}`;
}
