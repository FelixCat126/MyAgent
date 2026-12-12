import fs from 'node:fs/promises';
import path from 'node:path';
import type { Stats } from 'node:fs';
import { PackCapabilityError, errorCode, throwIfAborted } from './errors';

const MAX_DIRECT_PATH_LENGTH = 4096;
const MAX_RELATIVE_PATH_LENGTH = 1000;

export interface RootContext {
  /** Absolute path supplied by the broker, before resolving a possible root alias. */
  requested: string;
  /** Canonical directory used for every subsequent operation. */
  real: string;
}

export interface ResolvedExistingPath {
  path: string;
  realPath: string;
  stat: Stats;
}

function assertPathString(value: string, field: string): void {
  if (typeof value !== 'string' || !value || value.includes('\0') || value.length > MAX_DIRECT_PATH_LENGTH) {
    throw new PackCapabilityError('INVALID_INPUT', `${field} must be a non-empty path of at most ${MAX_DIRECT_PATH_LENGTH} characters`);
  }
}

export function isContained(root: string, target: string): boolean {
  const relative = path.relative(root, target);
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

function assertContained(root: string, target: string): void {
  if (!isContained(root, target)) {
    throw new PackCapabilityError('PATH_ESCAPE', `Path escapes its explicit root: ${target}`);
  }
}

export async function resolveRoot(root: string): Promise<RootContext> {
  assertPathString(root, 'root');
  if (!path.isAbsolute(root) || (path.win32.isAbsolute(root) && !path.isAbsolute(root))) {
    throw new PackCapabilityError('ROOT_INVALID', 'root must be an absolute path on the host platform');
  }
  const requested = path.resolve(root);
  let real: string;
  try {
    real = await fs.realpath(requested);
  } catch (error) {
    throw new PackCapabilityError('ROOT_INVALID', `root cannot be resolved: ${error instanceof Error ? error.message : String(error)}`);
  }
  const stat = await fs.lstat(real);
  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    throw new PackCapabilityError('ROOT_INVALID', 'root must resolve to a real directory');
  }
  return { requested, real: path.resolve(real) };
}

/** Resolve direct broker-authorized paths without ever joining an absolute path as though it were relative. */
export function directPath(context: RootContext, input: string): string {
  assertPathString(input, 'path');
  if (path.win32.isAbsolute(input) && !path.isAbsolute(input)) {
    throw new PackCapabilityError('PATH_ESCAPE', 'A foreign absolute path cannot be used as a relative path');
  }
  let candidate: string;
  if (path.isAbsolute(input)) {
    const absolute = path.resolve(input);
    candidate = isContained(context.requested, absolute)
      ? path.resolve(context.real, path.relative(context.requested, absolute))
      : absolute;
  } else {
    candidate = path.resolve(context.real, input);
  }
  assertContained(context.real, candidate);
  return candidate;
}

/** Portable relative paths are deliberately stricter than host path syntax. */
export function assertSafeRelativePath(relativePath: string): string {
  if (typeof relativePath !== 'string' || !relativePath || relativePath.length >= MAX_RELATIVE_PATH_LENGTH
    || relativePath.includes('\\') || relativePath.includes('\0') || relativePath.startsWith('/')
    || path.posix.isAbsolute(relativePath) || path.win32.isAbsolute(relativePath) || /^[a-z]:/i.test(relativePath)) {
    throw new PackCapabilityError('INVALID_INPUT', `Unsafe relative path: ${relativePath}`);
  }
  const segments = relativePath.split('/');
  if (segments.some((segment) => !segment || segment === '.' || segment === '..'
    || /[\x00-\x1f:]/.test(segment) || /[.\s]$/.test(segment)
    || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i.test(segment))) {
    throw new PackCapabilityError('INVALID_INPUT', `Unsafe relative path: ${relativePath}`);
  }
  return relativePath;
}

async function assertRootRemainsDirectory(context: RootContext): Promise<void> {
  const stat = await fs.lstat(context.real);
  if (stat.isSymbolicLink()) throw new PackCapabilityError('PATH_SYMLINK', `root became a symbolic link: ${context.real}`);
  if (!stat.isDirectory()) throw new PackCapabilityError('ROOT_INVALID', `root is no longer a directory: ${context.real}`);
}

export async function resolveExisting(
  context: RootContext,
  input: string,
  expected: 'file' | 'directory',
): Promise<ResolvedExistingPath> {
  const candidate = directPath(context, input);
  await assertRootRemainsDirectory(context);
  const relative = path.relative(context.real, candidate);
  const segments = relative ? relative.split(path.sep) : [];
  let current = context.real;
  let stat = (await fs.lstat(current));
  for (let index = 0; index < segments.length; index += 1) {
    if (!stat.isDirectory()) throw new PackCapabilityError('NOT_A_DIRECTORY', `Path component is not a directory: ${current}`);
    current = path.join(current, segments[index]);
    try {
      stat = await fs.lstat(current);
    } catch (error) {
      if (errorCode(error) === 'ENOENT') throw new PackCapabilityError('NOT_A_FILE', `Path does not exist: ${candidate}`);
      throw error;
    }
    if (stat.isSymbolicLink()) throw new PackCapabilityError('PATH_SYMLINK', `Symbolic links are not allowed: ${current}`);
  }
  if (expected === 'file' && !stat.isFile()) throw new PackCapabilityError('NOT_A_FILE', `Not a regular file: ${candidate}`);
  if (expected === 'directory' && !stat.isDirectory()) throw new PackCapabilityError('NOT_A_DIRECTORY', `Not a directory: ${candidate}`);
  const realPath = await fs.realpath(candidate);
  assertContained(context.real, realPath);
  return { path: candidate, realPath, stat };
}

export async function ensureDirectory(context: RootContext, input: string, signal?: AbortSignal): Promise<string> {
  const candidate = directPath(context, input);
  await assertRootRemainsDirectory(context);
  const relative = path.relative(context.real, candidate);
  const segments = relative ? relative.split(path.sep) : [];
  let current = context.real;
  for (const segment of segments) {
    throwIfAborted(signal);
    if (!(await fs.lstat(current)).isDirectory()) {
      throw new PackCapabilityError('NOT_A_DIRECTORY', `Path component is not a directory: ${current}`);
    }
    current = path.join(current, segment);
    try {
      const stat = await fs.lstat(current);
      if (stat.isSymbolicLink()) throw new PackCapabilityError('PATH_SYMLINK', `Symbolic links are not allowed: ${current}`);
      if (!stat.isDirectory()) throw new PackCapabilityError('NOT_A_DIRECTORY', `Not a directory: ${current}`);
    } catch (error) {
      if (errorCode(error) !== 'ENOENT') throw error;
      try {
        await fs.mkdir(current, { mode: 0o700 });
      } catch (mkdirError) {
        if (errorCode(mkdirError) !== 'EEXIST') throw mkdirError;
        const stat = await fs.lstat(current);
        if (stat.isSymbolicLink() || !stat.isDirectory()) {
          throw new PackCapabilityError(stat.isSymbolicLink() ? 'PATH_SYMLINK' : 'NOT_A_DIRECTORY', `Unsafe directory: ${current}`);
        }
      }
    }
    assertContained(context.real, await fs.realpath(current));
  }
  return candidate;
}

async function assertAbsent(context: RootContext, candidate: string): Promise<void> {
  assertContained(context.real, candidate);
  const parent = await resolveExisting(context, path.dirname(candidate), 'directory');
  if (parent.path !== path.dirname(candidate)) throw new PackCapabilityError('PATH_ESCAPE', 'Output parent is not stable');
  try {
    const stat = await fs.lstat(candidate);
    if (stat.isSymbolicLink()) throw new PackCapabilityError('PATH_SYMLINK', `Symbolic link output is not allowed: ${candidate}`);
    throw new PackCapabilityError('ALREADY_EXISTS', `Refusing to overwrite: ${candidate}`);
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return;
    throw error;
  }
}

export async function newDirectFile(context: RootContext, input: string, signal?: AbortSignal): Promise<string> {
  const candidate = directPath(context, input);
  await ensureDirectory(context, path.dirname(candidate), signal);
  await assertAbsent(context, candidate);
  return candidate;
}

export async function newRelativeFile(
  context: RootContext,
  directory: string,
  relativePath: string,
  signal?: AbortSignal,
  allowExisting = false,
): Promise<string> {
  const safeRelative = assertSafeRelativePath(relativePath);
  const parent = await ensureDirectory(context, directory, signal);
  const candidate = path.resolve(parent, ...safeRelative.split('/'));
  assertContained(parent, candidate);
  await ensureDirectory(context, path.dirname(candidate), signal);
  if (allowExisting) {
    try { await resolveExisting(context, candidate, 'file'); }
    catch (error) {
      const code = errorCode(error);
      if (!code || !['ENOENT', 'NOT_A_FILE'].includes(code)) throw error;
    }
  } else await assertAbsent(context, candidate);
  return candidate;
}

export async function assertStillAbsent(context: RootContext, candidate: string): Promise<void> {
  await assertAbsent(context, candidate);
}
