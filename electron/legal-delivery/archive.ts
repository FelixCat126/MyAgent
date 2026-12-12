import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Zip, ZipDeflate } from 'fflate';
import { sha256Hex } from '../../src/features/legalDelivery/fingerprint';

const FIXED_ZIP_MTIME = new Date('2000-01-01T00:00:00Z');

export const ARCHIVE_LIMITS = {
  maxFiles: 10_000,
  maxFileBytes: 512 * 1024 * 1024,
  maxTotalBytes: 2 * 1024 * 1024 * 1024,
  maxArchiveBytes: 2 * 1024 * 1024 * 1024 + 16 * 1024 * 1024,
} as const;

export interface ArchiveFileInput {
  path: string;
  sourcePath?: string;
  data?: Uint8Array;
  sha256?: string;
}

export interface ArchiveEntryHash {
  path: string;
  size: number;
  sha256: string;
}

export interface LegalDeliveryArchiveResult {
  path: string;
  size: number;
  sha256: string;
  entries: ArchiveEntryHash[];
}

export function validateArchivePath(entryPath: string): string {
  const segments = entryPath.split('/');
  if (!entryPath || entryPath.length >= 1000 || entryPath.includes('\\') || entryPath.includes('\0') || entryPath.startsWith('/') || /^[a-z]:/i.test(entryPath)
    || segments.some(segment => !segment || segment === '.' || segment === '..' || /[\x00-\x1f:]/.test(segment) || /[.\s]$/.test(segment) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i.test(segment))) {
    throw new Error(`归档路径无效：${entryPath}`);
  }
  return entryPath;
}

function expectedHash(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  if (!/^[a-f0-9]{64}$/i.test(value)) throw new Error('SHA-256 校验值格式无效');
  return value.toLowerCase();
}

export async function hashFileSha256(filePath: string): Promise<{ size: number; sha256: string }> {
  const handle = await fs.open(filePath, 'r');
  try {
    if (!(await handle.stat()).isFile()) throw new Error(`不是普通文件：${filePath}`);
    const hash = createHash('sha256');
    let size = 0;
    for await (const chunk of handle.createReadStream({ autoClose: false })) {
      size += chunk.length;
      hash.update(chunk);
    }
    return { size, sha256: hash.digest('hex') };
  } finally {
    await handle.close();
  }
}

export async function verifyFileSha256(filePath: string, sha256: string): Promise<{ size: number; sha256: string }> {
  const expected = expectedHash(sha256)!;
  const actual = await hashFileSha256(filePath);
  if (actual.sha256 !== expected) throw new Error(`文件 SHA-256 不匹配：${filePath}`);
  return actual;
}

export function verifyManifestHashes(
  entries: ReadonlyArray<{ relativePath: string; sha256: string }>,
  files: Readonly<Record<string, Uint8Array>>,
): void {
  const seen = new Set<string>();
  for (const entry of entries) {
    validateArchivePath(entry.relativePath);
    if (seen.has(entry.relativePath)) throw new Error(`清单路径重复：${entry.relativePath}`);
    seen.add(entry.relativePath);
    const expected = expectedHash(entry.sha256)!;
    const bytes = files[entry.relativePath];
    if (!bytes || sha256Hex(bytes) !== expected) throw new Error(`清单文件 SHA-256 不匹配：${entry.relativePath}`);
  }
}

async function writeAll(handle: fs.FileHandle, bytes: Uint8Array): Promise<void> {
  let offset = 0;
  while (offset < bytes.length) {
    const { bytesWritten } = await handle.write(bytes.subarray(offset));
    if (!bytesWritten) throw new Error('归档写入未完成');
    offset += bytesWritten;
  }
}

export async function createLegalDeliveryArchive(options: {
  targetPath: string;
  files: readonly ArchiveFileInput[];
}): Promise<LegalDeliveryArchiveResult> {
  if (!options.files.length || options.files.length > ARCHIVE_LIMITS.maxFiles) throw new Error('归档文件数量无效');
  const names = new Set<string>();
  for (const input of options.files) {
    validateArchivePath(input.path);
    if (names.has(input.path)) throw new Error(`归档路径重复：${input.path}`);
    names.add(input.path);
    expectedHash(input.sha256);
    const hasData = input.data !== undefined, hasSource = Boolean(input.sourcePath);
    if (hasData === hasSource) throw new Error(`归档条目必须且只能提供一个数据源：${input.path}`);
    if (input.data && input.data.length > ARCHIVE_LIMITS.maxFileBytes) throw new Error(`归档单文件超过上限：${input.path}`);
  }

  const target = path.resolve(options.targetPath);
  await fs.mkdir(path.dirname(target), { recursive: true });
  if (await fs.lstat(target).then(() => true).catch(error => { if (error.code === 'ENOENT') return false; throw error; })) throw new Error('归档目标已存在，拒绝覆盖');
  const temporary = path.join(path.dirname(target), `.${path.basename(target)}.${randomUUID()}.tmp`);
  let output: fs.FileHandle | undefined;
  try {
    output = await fs.open(temporary, 'wx', 0o600);
    const outputHandle = output;
    const archiveHash = createHash('sha256');
    const entries: ArchiveEntryHash[] = [];
    let archiveSize = 0, totalBytes = 0, outputError: unknown;
    let writes = Promise.resolve();
    const zip = new Zip((error, chunk) => {
      if (error) { outputError = error; return; }
      writes = writes.then(async () => {
        await writeAll(outputHandle, chunk);
        archiveHash.update(chunk);
        archiveSize += chunk.length;
        if (archiveSize > ARCHIVE_LIMITS.maxArchiveBytes) throw new Error('ZIP 归档超过大小上限');
      });
    });
    const drain = async () => { await writes; if (outputError) throw outputError; };

    for (const input of options.files) {
      const entry = new ZipDeflate(input.path, { level: 6 });
      entry.mtime = FIXED_ZIP_MTIME;
      zip.add(entry);
      const hash = createHash('sha256');
      let size = 0;
      const push = async (chunk: Uint8Array, final: boolean) => {
        size += chunk.length;
        totalBytes += chunk.length;
        if (size > ARCHIVE_LIMITS.maxFileBytes || totalBytes > ARCHIVE_LIMITS.maxTotalBytes) throw new Error('归档内容超过大小上限');
        hash.update(chunk);
        entry.push(chunk, final);
        await drain();
      };
      if (input.data) await push(input.data, true);
      else {
        const source = await fs.open(input.sourcePath!, 'r');
        try {
          const before = await source.stat();
          if (!before.isFile()) throw new Error(`归档来源不是普通文件：${input.sourcePath}`);
          if (before.size > ARCHIVE_LIMITS.maxFileBytes || totalBytes + before.size > ARCHIVE_LIMITS.maxTotalBytes) throw new Error('归档内容超过大小上限');
          for await (const chunk of source.createReadStream({ autoClose: false })) await push(chunk, false);
          await push(new Uint8Array(), true);
          const after = await source.stat();
          if (size !== before.size || after.size !== before.size || after.mtimeMs !== before.mtimeMs) throw new Error(`归档期间源文件发生变化：${input.sourcePath}`);
        } finally {
          await source.close();
        }
      }
      const sha256 = hash.digest('hex');
      if (input.sha256 && sha256 !== input.sha256.toLowerCase()) throw new Error(`文件 SHA-256 不匹配：${input.path}`);
      entries.push({ path: input.path, size, sha256 });
    }
    zip.end();
    await drain();
    await output.close();
    output = undefined;
    try {
      await fs.link(temporary, target);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new Error('归档目标已存在，拒绝覆盖');
      throw error;
    }
    return { path: target, size: archiveSize, sha256: archiveHash.digest('hex'), entries };
  } finally {
    if (output) await output.close().catch(() => {});
    await fs.unlink(temporary).catch(() => {});
  }
}
