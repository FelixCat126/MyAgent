import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Zip, ZipDeflate } from 'fflate';
import { ARCHIVE_LIMITS, validateArchivePath, type ArchiveEntryHash } from '../legal-delivery/archive';
import { PackCapabilityError, throwIfAborted } from './errors';
import { assertStableFile, hashFile, linkExclusive, openRegularFile, writeAll, type FileDigest } from './io';
import { assertStillAbsent, type RootContext } from './paths';

const FIXED_ZIP_MTIME = new Date('2000-01-01T00:00:00Z');

export interface VerifiedZipSource {
  /** Portable ZIP entry name; never a host filesystem path. */
  path: string;
  /** Host source file, absolute or relative to the explicit root. */
  sourcePath: string;
  sha256?: string;
}

export interface VerifiedZipResult extends FileDigest {
  entries: ArchiveEntryHash[];
}

function expectedHash(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  if (!/^[a-f0-9]{64}$/i.test(value)) throw new PackCapabilityError('INVALID_INPUT', 'Invalid SHA-256 value');
  return value.toLowerCase();
}

/** A streaming, cancellable counterpart of legal-delivery/archive with broker-root checks. */
export async function createZipWithinRoot(
  context: RootContext,
  target: string,
  files: readonly VerifiedZipSource[],
  signal?: AbortSignal,
  options: { allowSameContent?: boolean } = {},
): Promise<VerifiedZipResult> {
  throwIfAborted(signal);
  if (!Array.isArray(files) || !files.length || files.length > ARCHIVE_LIMITS.maxFiles) {
    throw new PackCapabilityError('INVALID_INPUT', 'ZIP file count is empty or exceeds the host limit');
  }
  const names = new Set<string>();
  const expected = new Map<string, string>();
  for (const input of files) {
    validateArchivePath(input.path);
    if (names.has(input.path)) throw new PackCapabilityError('INVALID_INPUT', `Duplicate ZIP entry: ${input.path}`);
    names.add(input.path);
    const hash = expectedHash(input.sha256);
    if (hash) expected.set(input.path, hash);
  }

  const temporary = path.join(path.dirname(target), `.${path.basename(target)}.${randomUUID()}.tmp`);
  let output: fs.FileHandle | undefined;
  let linked = false;
  let completed = false;
  let temporaryIdentity: { dev: number; ino: number } | undefined;
  try {
    output = await fs.open(temporary, 'wx', 0o600);
    const outputHandle = output;
    const archiveHash = createHash('sha256');
    const entries: ArchiveEntryHash[] = [];
    let archiveSize = 0;
    let totalBytes = 0;
    let outputError: unknown;
    let writes = Promise.resolve();
    const zip = new Zip((error, chunk) => {
      if (error) {
        outputError = error;
        return;
      }
      writes = writes.then(async () => {
        throwIfAborted(signal);
        await writeAll(outputHandle, chunk, signal);
        archiveHash.update(chunk);
        archiveSize += chunk.length;
        if (archiveSize > ARCHIVE_LIMITS.maxArchiveBytes) {
          throw new PackCapabilityError('SIZE_LIMIT', 'ZIP archive exceeds the host size limit');
        }
      });
    });
    const drain = async (): Promise<void> => {
      await writes;
      if (outputError) throw outputError;
      throwIfAborted(signal);
    };

    for (const input of files) {
      throwIfAborted(signal);
      const remaining = ARCHIVE_LIMITS.maxTotalBytes - totalBytes;
      if (remaining < 0) throw new PackCapabilityError('SIZE_LIMIT', 'ZIP sources exceed the host total size limit');
      const source = await openRegularFile(context, input.sourcePath, Math.min(ARCHIVE_LIMITS.maxFileBytes, remaining), signal);
      try {
        if (totalBytes + source.before.size > ARCHIVE_LIMITS.maxTotalBytes) {
          throw new PackCapabilityError('SIZE_LIMIT', 'ZIP sources exceed the host total size limit');
        }
        const entry = new ZipDeflate(input.path, { level: 6 });
        entry.mtime = FIXED_ZIP_MTIME;
        zip.add(entry);
        const hash = createHash('sha256');
        let size = 0;
        const push = async (chunk: Uint8Array, final: boolean): Promise<void> => {
          throwIfAborted(signal);
          size += chunk.length;
          totalBytes += chunk.length;
          if (size > ARCHIVE_LIMITS.maxFileBytes || totalBytes > ARCHIVE_LIMITS.maxTotalBytes) {
            throw new PackCapabilityError('SIZE_LIMIT', 'ZIP content exceeds a host size limit');
          }
          hash.update(chunk);
          entry.push(chunk, final);
          await drain();
        };
        for await (const chunk of source.handle.createReadStream({ autoClose: false, signal })) {
          await push(chunk, false);
        }
        await push(new Uint8Array(), true);
        const after = await source.handle.stat();
        assertStableFile(source.before, after, size);
        const sha256 = hash.digest('hex');
        const required = expected.get(input.path);
        if (required && required !== sha256) {
          throw new PackCapabilityError('HASH_MISMATCH', `Source SHA-256 mismatch: ${input.sourcePath}`);
        }
        entries.push({ path: input.path, size, sha256 });
      } finally {
        await source.handle.close();
      }
    }
    zip.end();
    await drain();
    throwIfAborted(signal);
    const temporaryStat = await output.stat();
    temporaryIdentity = { dev: temporaryStat.dev, ino: temporaryStat.ino };
    await output.close();
    output = undefined;

    if (options.allowSameContent) {
      try { await assertStillAbsent(context, target); }
      catch (error) {
        if (!(error instanceof PackCapabilityError) || error.code !== 'ALREADY_EXISTS') throw error;
      }
    } else await assertStillAbsent(context, target);
    const expectedArchiveHash = archiveHash.digest('hex');
    try {
      await linkExclusive(temporary, target);
      linked = true;
    } catch (error) {
      if (!options.allowSameContent || !(error instanceof PackCapabilityError) || error.code !== 'ALREADY_EXISTS') throw error;
      const existing = await hashFile(context, target, ARCHIVE_LIMITS.maxArchiveBytes, signal);
      if (existing.size !== archiveSize || existing.sha256 !== expectedArchiveHash) {
        throw new PackCapabilityError('ALREADY_EXISTS', 'Refusing to overwrite a different ZIP archive');
      }
      throwIfAborted(signal);
      completed = true;
      return { path: existing.path, size: existing.size, sha256: existing.sha256, entries };
    }
    const verified = await hashFile(context, target, ARCHIVE_LIMITS.maxArchiveBytes, signal);
    if (verified.size !== archiveSize || verified.sha256 !== expectedArchiveHash) {
      throw new PackCapabilityError('HASH_MISMATCH', 'ZIP output SHA-256 verification failed');
    }
    throwIfAborted(signal);
    completed = true;
    return { path: target, size: verified.size, sha256: verified.sha256, entries };
  } finally {
    if (output) await output.close().catch(() => undefined);
    await fs.unlink(temporary).catch(() => undefined);
    if (linked && !completed && temporaryIdentity) {
      const current = await fs.lstat(target).catch(() => undefined);
      if (current && current.dev === temporaryIdentity.dev && current.ino === temporaryIdentity.ino) {
        await fs.unlink(target).catch(() => undefined);
      }
    }
  }
}
