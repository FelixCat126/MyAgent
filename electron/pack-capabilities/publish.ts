import fs from 'node:fs/promises';
import path from 'node:path';
import type { Stats } from 'node:fs';
import { ARCHIVE_LIMITS, type ArchiveEntryHash } from '../legal-delivery/archive';
import { PackCapabilityError, errorCode, throwIfAborted } from './errors';
import { assertStableFile, hashFile, linkExclusive, type FileDigest } from './io';
import { directPath, ensureDirectory, isContained, resolveExisting, type RootContext } from './paths';

interface StagedFile extends FileDigest {
  relativePath: string;
  before: Stats;
}

interface LinkedFile {
  path: string;
  identity: Stats;
}

interface LinkResult {
  entry: ArchiveEntryHash;
  created?: LinkedFile;
}

export interface PublishStagingResult {
  path: string;
  size: number;
  entries: ArchiveEntryHash[];
}

export interface ExistingGenerationOptions {
  /** Legacy merge is opt-in; the default permits only a byte-identical complete inventory. */
  existingGeneration?: 'merge';
}

async function replayIdenticalGeneration(
  context: RootContext,
  finalCandidate: string,
  files: readonly StagedFile[],
  totalBytes: number,
  signal?: AbortSignal,
): Promise<PublishStagingResult> {
  const final = await resolveExisting(context, finalCandidate, 'directory');
  const existing = await inventory(context, final.path, signal);
  const expected = new Map(files.map((file) => [file.relativePath, file]));
  if (existing.files.length !== files.length || existing.totalBytes !== totalBytes) {
    throw new PackCapabilityError('ALREADY_EXISTS', `Refusing to merge a different published generation: ${finalCandidate}`);
  }
  const entries = new Map<string, ArchiveEntryHash>();
  for (const file of existing.files) {
    const expectedFile = expected.get(file.relativePath);
    if (!expectedFile || expectedFile.sha256 !== file.sha256 || expectedFile.size !== file.size) {
      throw new PackCapabilityError('ALREADY_EXISTS', `Refusing to merge a different published generation: ${finalCandidate}`);
    }
    entries.set(file.relativePath, { path: file.relativePath, size: file.size, sha256: file.sha256 });
  }
  return { path: final.path, size: totalBytes, entries: orderedEntries(files, entries) };
}

async function inventory(
  context: RootContext,
  staging: string,
  signal?: AbortSignal,
): Promise<{ files: StagedFile[]; totalBytes: number }> {
  const files: StagedFile[] = [];
  let totalBytes = 0;
  const walk = async (directory: string, depth: number): Promise<void> => {
    throwIfAborted(signal);
    if (depth > 128) throw new PackCapabilityError('INVALID_INPUT', 'Staging directory is nested too deeply');
    await resolveExisting(context, directory, 'directory');
    const entries = await fs.readdir(directory, { withFileTypes: true });
    entries.sort((left, right) => left.name.localeCompare(right.name));
    for (const entry of entries) {
      throwIfAborted(signal);
      const absolute = path.join(directory, entry.name);
      if (entry.isSymbolicLink()) throw new PackCapabilityError('PATH_SYMLINK', `Staging contains a symbolic link: ${absolute}`);
      if (entry.isDirectory()) {
        await walk(absolute, depth + 1);
        continue;
      }
      if (!entry.isFile()) throw new PackCapabilityError('NOT_A_FILE', `Staging contains a non-regular object: ${absolute}`);
      if (files.length >= ARCHIVE_LIMITS.maxFiles) throw new PackCapabilityError('SIZE_LIMIT', 'Staging contains too many files');
      const remaining = ARCHIVE_LIMITS.maxTotalBytes - totalBytes;
      const digest = await hashFile(context, absolute, Math.min(ARCHIVE_LIMITS.maxFileBytes, remaining), signal);
      totalBytes += digest.size;
      if (totalBytes > ARCHIVE_LIMITS.maxTotalBytes) throw new PackCapabilityError('SIZE_LIMIT', 'Staging exceeds the host total size limit');
      const relativePath = path.relative(staging, absolute).split(path.sep).join('/');
      if (!relativePath || relativePath.startsWith('../') || path.isAbsolute(relativePath)) {
        throw new PackCapabilityError('PATH_ESCAPE', `Invalid staging entry: ${relativePath}`);
      }
      files.push({ ...digest, relativePath });
    }
  };
  await walk(staging, 0);
  if (!files.length) throw new PackCapabilityError('INVALID_INPUT', 'Staging has no files to publish');
  return { files, totalBytes };
}

async function lstatIfPresent(target: string): Promise<Stats | undefined> {
  try {
    return await fs.lstat(target);
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return undefined;
    throw error;
  }
}

function sameIdentity(left: Stats, right: Stats): boolean {
  return left.dev === right.dev && left.ino === right.ino;
}

function destinationWithin(directory: string, relativePath: string): string {
  const destination = path.resolve(directory, ...relativePath.split('/'));
  if (!isContained(directory, destination)) throw new PackCapabilityError('PATH_ESCAPE', 'Publish entry escapes final');
  return destination;
}

/** No output is created here: every known destination conflict is found before the first link. */
async function preflightExistingGeneration(
  context: RootContext,
  final: string,
  files: readonly StagedFile[],
  signal?: AbortSignal,
): Promise<Map<string, ArchiveEntryHash>> {
  const existing = new Map<string, ArchiveEntryHash>();
  for (const file of files) {
    throwIfAborted(signal);
    const currentSource = await resolveExisting(context, file.path, 'file');
    assertStableFile(file.before, currentSource.stat);
    const destination = destinationWithin(final, file.relativePath);
    if (!await lstatIfPresent(destination)) continue;
    const digest = await hashFile(context, destination, ARCHIVE_LIMITS.maxFileBytes, signal);
    if (digest.size !== file.size || digest.sha256 !== file.sha256) {
      throw new PackCapabilityError('ALREADY_EXISTS', `Refusing to overwrite a different published file: ${destination}`);
    }
    existing.set(file.relativePath, { path: file.relativePath, size: digest.size, sha256: digest.sha256 });
  }
  return existing;
}

async function unlinkOwnLink(link: LinkedFile): Promise<void> {
  const current = await lstatIfPresent(link.path);
  if (current && sameIdentity(current, link.identity)) await fs.unlink(link.path);
}

async function rollbackNewLinks(links: readonly LinkedFile[]): Promise<void> {
  for (const link of [...links].reverse()) {
    // Preserve the original publication error and never unlink an inode that
    // replaced ours after the link was created.
    await unlinkOwnLink(link).catch(() => undefined);
  }
}

async function linkAndVerify(
  context: RootContext,
  file: StagedFile,
  destination: string,
  signal: AbortSignal | undefined,
  recoverSameContent: boolean,
): Promise<LinkResult> {
  throwIfAborted(signal);
  const currentSource = await resolveExisting(context, file.path, 'file');
  assertStableFile(file.before, currentSource.stat);
  await ensureDirectory(context, path.dirname(destination), signal);
  const ownLink = { path: destination, identity: file.before };
  let linked = false;
  try {
    await linkExclusive(file.path, destination);
    linked = true;
  } catch (error) {
    if (!(error instanceof PackCapabilityError) || error.code !== 'ALREADY_EXISTS' || !recoverSameContent) throw error;
    const existing = await hashFile(context, destination, ARCHIVE_LIMITS.maxFileBytes, signal);
    if (existing.size !== file.size || existing.sha256 !== file.sha256) {
      throw new PackCapabilityError('ALREADY_EXISTS', `Refusing to overwrite a different published file: ${destination}`);
    }
    return { entry: { path: file.relativePath, size: existing.size, sha256: existing.sha256 } };
  }

  try {
    const verified = await hashFile(context, destination, ARCHIVE_LIMITS.maxFileBytes, signal);
    if (verified.size !== file.size || verified.sha256 !== file.sha256) {
      throw new PackCapabilityError('HASH_MISMATCH', `Published file verification failed: ${destination}`);
    }
    throwIfAborted(signal);
    return {
      entry: { path: file.relativePath, size: verified.size, sha256: verified.sha256 },
      created: ownLink,
    };
  } catch (error) {
    if (linked) await unlinkOwnLink(ownLink).catch(() => undefined);
    throw error;
  }
}

function orderedEntries(files: readonly StagedFile[], entries: ReadonlyMap<string, ArchiveEntryHash>): ArchiveEntryHash[] {
  return files.map((file) => {
    const entry = entries.get(file.relativePath);
    if (!entry) throw new PackCapabilityError('HASH_MISMATCH', `Published file verification is missing: ${file.relativePath}`);
    return entry;
  });
}

async function publishNewGeneration(
  context: RootContext,
  finalCandidate: string,
  files: readonly StagedFile[],
  totalBytes: number,
  signal?: AbortSignal,
): Promise<PublishStagingResult> {
  // Recheck every source before creating the temporary sibling.
  for (const file of files) {
    throwIfAborted(signal);
    const currentSource = await resolveExisting(context, file.path, 'file');
    assertStableFile(file.before, currentSource.stat);
  }
  const temporaryInput = await fs.mkdtemp(path.join(path.dirname(finalCandidate), '.publish-'));
  let renamed = false;
  try {
    const temporary = await resolveExisting(context, temporaryInput, 'directory');
    const entries = new Map<string, ArchiveEntryHash>();
    for (const file of files) {
      const linked = await linkAndVerify(context, file, destinationWithin(temporary.path, file.relativePath), signal, false);
      entries.set(file.relativePath, linked.entry);
    }
    throwIfAborted(signal);
    if (await lstatIfPresent(finalCandidate)) {
      throw new PackCapabilityError('ALREADY_EXISTS', `Refusing to replace an existing published generation: ${finalCandidate}`);
    }
    try {
      await fs.rename(temporary.path, finalCandidate);
    } catch (error) {
      if (['EEXIST', 'ENOTEMPTY', 'EISDIR'].includes(errorCode(error) ?? '')) {
        throw new PackCapabilityError('ALREADY_EXISTS', `Refusing to replace an existing published generation: ${finalCandidate}`);
      }
      throw error;
    }
    renamed = true;
    const final = await resolveExisting(context, finalCandidate, 'directory');
    return { path: final.path, size: totalBytes, entries: orderedEntries(files, entries) };
  } finally {
    if (!renamed) await fs.rm(temporaryInput, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function publishIntoExistingGeneration(
  context: RootContext,
  finalCandidate: string,
  files: readonly StagedFile[],
  totalBytes: number,
  signal?: AbortSignal,
): Promise<PublishStagingResult> {
  const final = await resolveExisting(context, finalCandidate, 'directory');
  const entries = await preflightExistingGeneration(context, final.path, files, signal);
  const created: LinkedFile[] = [];
  try {
    for (const file of files) {
      if (entries.has(file.relativePath)) continue;
      const linked = await linkAndVerify(
        context,
        file,
        destinationWithin(final.path, file.relativePath),
        signal,
        true,
      );
      entries.set(file.relativePath, linked.entry);
      if (linked.created) created.push(linked.created);
    }
    throwIfAborted(signal);
    return { path: final.path, size: totalBytes, entries: orderedEntries(files, entries) };
  } catch (error) {
    await rollbackNewLinks(created);
    throw error;
  }
}

export async function publishDirectoryWithinRoot(
  context: RootContext,
  stagingInput: string,
  finalInput: string,
  signal?: AbortSignal,
  options: ExistingGenerationOptions = {},
): Promise<PublishStagingResult> {
  throwIfAborted(signal);
  const staging = await resolveExisting(context, stagingInput, 'directory');
  const finalCandidate = directPath(context, finalInput);
  if (isContained(staging.path, finalCandidate)) {
    throw new PackCapabilityError('INVALID_INPUT', 'final must not be staging or a child of staging');
  }
  const { files, totalBytes } = await inventory(context, staging.path, signal);
  throwIfAborted(signal);
  await ensureDirectory(context, path.dirname(finalCandidate), signal);
  if (await lstatIfPresent(finalCandidate)) {
    if (options.existingGeneration === 'merge') {
      return publishIntoExistingGeneration(context, finalCandidate, files, totalBytes, signal);
    }
    return replayIdenticalGeneration(context, finalCandidate, files, totalBytes, signal);
  }
  return publishNewGeneration(context, finalCandidate, files, totalBytes, signal);
}
