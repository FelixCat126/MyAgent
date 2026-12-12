import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { MAX_DATA_ROWS, MAX_WORKBOOK_FILE_SIZE, readTable } from '../document-workbench/table';
import { plainMarkdownToDocxBuffer } from '../utils/markdownExport';
import { PackCapabilityError, throwIfAborted } from './errors';
import { assertStableFile, hashFile, linkExclusive, openRegularFile, writeAll, writeExclusiveBuffer, type FileDigest } from './io';
import { assertStillAbsent, newDirectFile, newRelativeFile, resolveExisting, resolveRoot } from './paths';
import { publishDirectoryWithinRoot, type ExistingGenerationOptions, type PublishStagingResult } from './publish';
import { createZipWithinRoot, type VerifiedZipResult, type VerifiedZipSource } from './zip';

export const PACK_CAPABILITY_LIMITS = Object.freeze({
  maxFreezeBytes: 512 * 1024 * 1024,
  maxWorkbookBytes: MAX_WORKBOOK_FILE_SIZE,
  maxDocumentModelBytes: 12 * 1024 * 1024,
  maxDocumentOutputBytes: 64 * 1024 * 1024,
});

export interface PackCapabilityOptions {
  /** Mandatory broker-approved boundary. Every source and destination must remain beneath it. */
  root: string;
  signal?: AbortSignal;
}

export interface FreezeSourceFileOptions extends PackCapabilityOptions {
  path: string;
  destination: string;
  /** Explicitly authorized source root; defaults to root for already managed sources. */
  sourceRoot?: string;
}

export interface ReadStrictTableOptions extends PackCapabilityOptions {
  path: string;
  sheet?: string;
  range?: string;
}

export type PackDocumentModel =
  | { format: 'docx'; content: string }
  | { format: 'markdown'; content: string }
  | { format: 'pdf'; content: string };

export interface RenderDocumentModelOptions extends PackCapabilityOptions {
  directory: string;
  relativePath: string;
  model: PackDocumentModel;
  /** Recovery is permitted only when the existing file has exactly the same bytes. */
  allowSameContent?: boolean;
}

export interface RenderDocumentModelResult extends FileDigest {
  format: PackDocumentModel['format'];
}

export interface CreateVerifiedZipOptions extends PackCapabilityOptions {
  directory: string;
  relativePath: string;
  files: readonly VerifiedZipSource[];
  /** Recovery is permitted only when the existing archive has exactly the same bytes. */
  allowSameContent?: boolean;
}

export interface PublishStagingOptions extends PackCapabilityOptions, ExistingGenerationOptions {
  staging: string;
  final: string;
}

/** The broker remains responsible for explicit user authorization; this function enforces its root and immutability. */
export async function freezeSourceFile(options: FreezeSourceFileOptions): Promise<FileDigest> {
  const { root, signal } = options;
  throwIfAborted(signal);
  const context = await resolveRoot(root);
  const sourceContext = await resolveRoot(options.sourceRoot ?? root);
  const target = await newDirectFile(context, options.destination, signal);
  const source = await openRegularFile(sourceContext, options.path, PACK_CAPABILITY_LIMITS.maxFreezeBytes, signal);
  const temporary = path.join(path.dirname(target), `.${path.basename(target)}.${randomUUID()}.tmp`);
  let output: fs.FileHandle | undefined;
  let linked = false;
  let completed = false;
  let temporaryIdentity: { dev: number; ino: number } | undefined;
  try {
    output = await fs.open(temporary, 'wx', 0o600);
    const outputHandle = output;
    const hash = createHash('sha256');
    let size = 0;
    for await (const chunk of source.handle.createReadStream({ autoClose: false, signal })) {
      throwIfAborted(signal);
      size += chunk.length;
      if (size > PACK_CAPABILITY_LIMITS.maxFreezeBytes) {
        throw new PackCapabilityError('SIZE_LIMIT', `Source exceeds ${PACK_CAPABILITY_LIMITS.maxFreezeBytes} bytes`);
      }
      hash.update(chunk);
      await writeAll(outputHandle, chunk, signal);
    }
    throwIfAborted(signal);
    const after = await source.handle.stat();
    assertStableFile(source.before, after, size);
    const outputStat = await outputHandle.stat();
    if (outputStat.size !== size) throw new PackCapabilityError('SOURCE_CHANGED', 'Frozen copy size does not match the source');
    await outputHandle.close();
    output = undefined;
    temporaryIdentity = { dev: outputStat.dev, ino: outputStat.ino };

    await assertStillAbsent(context, target);
    await linkExclusive(temporary, target);
    linked = true;
    const expectedHash = hash.digest('hex');
    const verified = await hashFile(context, target, PACK_CAPABILITY_LIMITS.maxFreezeBytes, signal);
    if (verified.size !== size || verified.sha256 !== expectedHash) {
      throw new PackCapabilityError('HASH_MISMATCH', 'Frozen output SHA-256 verification failed');
    }
    throwIfAborted(signal);
    completed = true;
    return { path: target, size, sha256: expectedHash };
  } finally {
    if (output) await output.close().catch(() => undefined);
    await source.handle.close();
    await fs.unlink(temporary).catch(() => undefined);
    if (linked && !completed && temporaryIdentity) {
      const current = await fs.lstat(target).catch(() => undefined);
      if (current && current.dev === temporaryIdentity.dev && current.ino === temporaryIdentity.ino) {
        await fs.unlink(target).catch(() => undefined);
      }
    }
  }
}

export async function readStrictTable(options: ReadStrictTableOptions): Promise<Awaited<ReturnType<typeof readTable>>> {
  const { root, signal } = options;
  throwIfAborted(signal);
  const context = await resolveRoot(root);
  const source = await openRegularFile(context, options.path, PACK_CAPABILITY_LIMITS.maxWorkbookBytes, signal);
  const before = source.before;
  await source.handle.close();
  const result = await readTable(source.path, {
    sheet: options.sheet,
    range: options.range,
    strict: true,
    maxRows: MAX_DATA_ROWS + 1,
    signal,
  });
  throwIfAborted(signal);
  const after = await resolveExisting(context, source.path, 'file');
  assertStableFile(before, after.stat);
  return result;
}

function validateDocumentModel(model: PackDocumentModel): void {
  if (!model || typeof model !== 'object'
    || (model.format !== 'docx' && model.format !== 'markdown' && model.format !== 'pdf')
    || typeof model.content !== 'string' || !model.content.trim()) {
    throw new PackCapabilityError('INVALID_MODEL', 'Only non-empty docx, markdown and pdf Markdown models are supported');
  }
  if (Buffer.byteLength(model.content, 'utf8') > PACK_CAPABILITY_LIMITS.maxDocumentModelBytes) {
    throw new PackCapabilityError('SIZE_LIMIT', `Document model exceeds ${PACK_CAPABILITY_LIMITS.maxDocumentModelBytes} UTF-8 bytes`);
  }
}

function assertModelExtension(model: PackDocumentModel, relativePath: string): void {
  const extension = path.extname(relativePath).toLowerCase();
  const valid = model.format === 'docx'
    ? extension === '.docx'
    : model.format === 'pdf'
      ? extension === '.pdf'
      : extension === '.md' || extension === '.markdown';
  if (!valid) throw new PackCapabilityError('INVALID_MODEL', `Output extension does not match the ${model.format} model`);
}

export async function renderDocumentModel(options: RenderDocumentModelOptions): Promise<RenderDocumentModelResult> {
  const { root, signal, model } = options;
  throwIfAborted(signal);
  validateDocumentModel(model);
  assertModelExtension(model, options.relativePath);
  const context = await resolveRoot(root);
  const target = await newRelativeFile(context, options.directory, options.relativePath, signal, options.allowSameContent === true);
  let bytes: Buffer;
  if (model.format === 'docx') {
    // Markdown is parsed as data. Raw HTML/script nodes become inert document text.
    bytes = await plainMarkdownToDocxBuffer(model.content);
  } else if (model.format === 'markdown') {
    bytes = Buffer.from(model.content, 'utf8');
  } else {
    // Loaded only for actual PDF work; this module never installs an IPC handler itself.
    const { documentBuffer } = await import('../ipc/documents');
    bytes = await documentBuffer({
      format: 'pdf',
      content: model.content,
      defaultBaseName: path.basename(options.relativePath),
    }, signal);
  }
  throwIfAborted(signal);
  const written = await writeExclusiveBuffer(
    context,
    target,
    bytes,
    PACK_CAPABILITY_LIMITS.maxDocumentOutputBytes,
    signal,
    { allowSameContent: options.allowSameContent === true },
  );
  return { ...written, format: model.format };
}

export async function createVerifiedZip(options: CreateVerifiedZipOptions): Promise<VerifiedZipResult> {
  const { root, signal } = options;
  throwIfAborted(signal);
  if (path.extname(options.relativePath).toLowerCase() !== '.zip') {
    throw new PackCapabilityError('INVALID_INPUT', 'Verified ZIP output must use a .zip extension');
  }
  const context = await resolveRoot(root);
  const target = await newRelativeFile(context, options.directory, options.relativePath, signal, options.allowSameContent === true);
  return createZipWithinRoot(context, target, options.files, signal, { allowSameContent: options.allowSameContent === true });
}

export async function publishStaging(options: PublishStagingOptions): Promise<PublishStagingResult> {
  const { root, signal } = options;
  throwIfAborted(signal);
  const context = await resolveRoot(root);
  return publishDirectoryWithinRoot(context, options.staging, options.final, signal, {
    ...(options.existingGeneration ? { existingGeneration: options.existingGeneration } : {}),
  });
}

export { PackCapabilityError } from './errors';
export type { PackCapabilityErrorCode } from './errors';
export type { PublishStagingResult } from './publish';
export type { VerifiedZipResult, VerifiedZipSource } from './zip';
export type { FileDigest } from './io';
