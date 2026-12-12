import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import fs from 'node:fs/promises';
import type { Stats } from 'node:fs';
import { PackCapabilityError, errorCode, throwIfAborted } from './errors';
import { resolveExisting, type RootContext } from './paths';

export interface FileDigest {
  path: string;
  size: number;
  sha256: string;
}

export interface OpenedRegularFile {
  handle: fs.FileHandle;
  path: string;
  before: Stats;
}

export function sha256Bytes(data: Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

function sameIdentity(left: Stats, right: Stats): boolean {
  return left.dev === right.dev && left.ino === right.ino;
}

export function assertStableFile(before: Stats, after: Stats, bytesRead?: number): void {
  if (!sameIdentity(before, after) || before.size !== after.size
    || before.mtimeMs !== after.mtimeMs || before.ctimeMs !== after.ctimeMs
    || (bytesRead !== undefined && bytesRead !== before.size)) {
    throw new PackCapabilityError('SOURCE_CHANGED', 'Source file changed while it was being read');
  }
}

export async function openRegularFile(
  context: RootContext,
  input: string,
  maxBytes: number,
  signal?: AbortSignal,
): Promise<OpenedRegularFile> {
  throwIfAborted(signal);
  const resolved = await resolveExisting(context, input, 'file');
  if (resolved.stat.size > maxBytes) {
    throw new PackCapabilityError('SIZE_LIMIT', `File exceeds ${maxBytes} bytes: ${resolved.path}`);
  }
  let handle: fs.FileHandle | undefined;
  try {
    handle = await fs.open(resolved.path, constants.O_RDONLY | constants.O_NOFOLLOW);
    const before = await handle.stat();
    if (!before.isFile()) throw new PackCapabilityError('NOT_A_FILE', `Not a regular file: ${resolved.path}`);
    if (!sameIdentity(resolved.stat, before)) {
      throw new PackCapabilityError('SOURCE_CHANGED', `Source file changed before it could be opened: ${resolved.path}`);
    }
    if (before.size > maxBytes) throw new PackCapabilityError('SIZE_LIMIT', `File exceeds ${maxBytes} bytes: ${resolved.path}`);
    const verified = await resolveExisting(context, resolved.path, 'file');
    if (!sameIdentity(verified.stat, before)) {
      throw new PackCapabilityError('SOURCE_CHANGED', `Source path changed while it was being opened: ${resolved.path}`);
    }
    return { handle, path: resolved.path, before };
  } catch (error) {
    if (handle) await handle.close().catch(() => undefined);
    throw error;
  }
}

export async function writeAll(handle: fs.FileHandle, bytes: Uint8Array, signal?: AbortSignal): Promise<void> {
  let offset = 0;
  while (offset < bytes.length) {
    throwIfAborted(signal);
    const { bytesWritten } = await handle.write(bytes.subarray(offset));
    if (!bytesWritten) throw new Error('File write did not make progress');
    offset += bytesWritten;
  }
  throwIfAborted(signal);
}

export async function hashFile(
  context: RootContext,
  input: string,
  maxBytes: number,
  signal?: AbortSignal,
): Promise<FileDigest & { before: Stats }> {
  const source = await openRegularFile(context, input, maxBytes, signal);
  try {
    const hash = createHash('sha256');
    let size = 0;
    for await (const chunk of source.handle.createReadStream({ autoClose: false, signal })) {
      throwIfAborted(signal);
      size += chunk.length;
      if (size > maxBytes) throw new PackCapabilityError('SIZE_LIMIT', `File exceeds ${maxBytes} bytes: ${source.path}`);
      hash.update(chunk);
    }
    throwIfAborted(signal);
    const after = await source.handle.stat();
    assertStableFile(source.before, after, size);
    return { path: source.path, size, sha256: hash.digest('hex'), before: source.before };
  } finally {
    await source.handle.close();
  }
}

export async function writeExclusiveBuffer(
  context: RootContext,
  target: string,
  bytes: Uint8Array,
  maxBytes: number,
  signal?: AbortSignal,
  options: { allowSameContent?: boolean } = {},
): Promise<FileDigest> {
  throwIfAborted(signal);
  if (bytes.length > maxBytes) throw new PackCapabilityError('SIZE_LIMIT', `Output exceeds ${maxBytes} bytes: ${target}`);
  if (!bytes.length) throw new PackCapabilityError('INVALID_INPUT', 'Refusing to create an empty output file');
  let handle: fs.FileHandle | undefined;
  let created: Stats | undefined;
  let completed = false;
  try {
    try {
      handle = await fs.open(target, 'wx', 0o600);
    } catch (error) {
      if (errorCode(error) === 'EEXIST') {
        if (options.allowSameContent) {
          const existing = await hashFile(context, target, maxBytes, signal);
          if (existing.size === bytes.length && existing.sha256 === sha256Bytes(bytes)) {
            return { path: existing.path, size: existing.size, sha256: existing.sha256 };
          }
        }
        throw new PackCapabilityError('ALREADY_EXISTS', `Refusing to overwrite: ${target}`);
      }
      throw error;
    }
    created = await handle.stat();
    await writeAll(handle, bytes, signal);
    throwIfAborted(signal);
    await handle.close();
    handle = undefined;
    const verified = await resolveExisting(context, target, 'file');
    if (!created || !sameIdentity(created, verified.stat) || verified.stat.size !== bytes.length) {
      throw new PackCapabilityError('SOURCE_CHANGED', `Output changed while it was being written: ${target}`);
    }
    throwIfAborted(signal);
    completed = true;
    return { path: target, size: bytes.length, sha256: sha256Bytes(bytes) };
  } finally {
    if (handle) await handle.close().catch(() => undefined);
    if (!completed && created) {
      const current = await fs.lstat(target).catch(() => undefined);
      if (current && sameIdentity(created, current)) await fs.unlink(target).catch(() => undefined);
    }
  }
}

export async function linkExclusive(temporary: string, target: string): Promise<void> {
  try {
    await fs.link(temporary, target);
  } catch (error) {
    if (errorCode(error) === 'EEXIST') throw new PackCapabilityError('ALREADY_EXISTS', `Refusing to overwrite: ${target}`);
    throw error;
  }
}
