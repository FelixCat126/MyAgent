import fs from 'node:fs/promises';
import path from 'node:path';
import { isAgentPathAllowed } from '../utils/agentPathScope';
import { CapabilityBrokerError, type CapabilityErrorCode } from './errors';
import type { ResolvedCapabilityAccess } from './types';

function deny(code: CapabilityErrorCode, message: string): never {
  throw new CapabilityBrokerError(code, message);
}

function requirePath(value: string): string {
  if (typeof value !== 'string' || !value || value.includes('\0')) {
    deny('PATH_REQUIRED', 'A non-empty path is required');
  }
  if (value.split(/[\\/]+/).includes('..')) {
    deny('PATH_TRAVERSAL_DENIED', 'Parent-directory traversal is not accepted');
  }
  return value;
}

function compareKey(value: string): string {
  const resolved = path.resolve(value);
  return process.platform === 'darwin' || process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function isSameOrInside(root: string, candidate: string): boolean {
  const relative = path.relative(compareKey(root), compareKey(candidate));
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

function assertNotSensitive(candidate: string, deniedPaths: readonly string[]): void {
  if (!isAgentPathAllowed(candidate, [...deniedPaths])) {
    deny('SENSITIVE_PATH_DENIED', 'The path is blocked by host sensitive-path policy');
  }
}

async function assertNoSymlinkComponents(candidate: string, allowMissingLeaf = false): Promise<void> {
  const absolute = path.resolve(candidate);
  const parsed = path.parse(absolute);
  const segments = absolute.slice(parsed.root.length).split(path.sep).filter(Boolean);
  let current = parsed.root;
  for (let index = 0; index < segments.length; index += 1) {
    current = path.join(current, segments[index]);
    try {
      const stat = await fs.lstat(current);
      if (stat.isSymbolicLink()) deny('PATH_SYMLINK_DENIED', 'Symbolic links are not valid grant or access paths');
    } catch (error) {
      if (error instanceof CapabilityBrokerError) throw error;
      if (allowMissingLeaf && index === segments.length - 1
        && (error as NodeJS.ErrnoException).code === 'ENOENT') return;
      deny('PATH_NOT_FOUND', 'Every existing path component must be resolvable');
    }
  }
}

async function canonicalExisting(candidate: string, deniedPaths: readonly string[]): Promise<{
  realPath: string;
  stat: {
    size: number;
    isFile(): boolean;
    isDirectory(): boolean;
  };
}> {
  requirePath(candidate);
  if (!path.isAbsolute(candidate)) deny('PATH_REQUIRED', 'Grant and input paths must be absolute');
  assertNotSensitive(candidate, deniedPaths);
  await assertNoSymlinkComponents(candidate);
  let realPath: string;
  try {
    realPath = await fs.realpath(candidate);
  } catch {
    return deny('PATH_NOT_FOUND', 'The requested path does not exist');
  }
  assertNotSensitive(realPath, deniedPaths);
  const stat = await fs.stat(realPath);
  return { realPath, stat };
}

export async function resolveSelectedFile(
  candidate: string,
  deniedPaths: readonly string[] = [],
): Promise<{ path: string; size: number }> {
  const resolved = await canonicalExisting(candidate, deniedPaths);
  if (!resolved.stat.isFile()) deny('PATH_NOT_GRANTED', 'Only regular files can be selected');
  return { path: resolved.realPath, size: resolved.stat.size };
}

export async function resolveGrantedReadPath(
  candidate: string,
  sourcePaths: readonly string[] | undefined,
  deniedPaths: readonly string[] = [],
): Promise<Extract<ResolvedCapabilityAccess, { kind: 'file.read' }>> {
  if (!sourcePaths?.length) deny('PATH_NOT_GRANTED', 'The grant contains no readable source paths');
  const requested = await canonicalExisting(candidate, deniedPaths);
  if (!requested.stat.isFile()) deny('PATH_NOT_GRANTED', 'Only regular files can be read');

  let contained = false;
  for (const sourcePath of sourcePaths) {
    const granted = await canonicalExisting(sourcePath, deniedPaths);
    if (!granted.stat.isFile() && !granted.stat.isDirectory()) continue;
    if (granted.realPath === requested.realPath
      || (granted.stat.isDirectory() && isSameOrInside(granted.realPath, requested.realPath))) {
      contained = true;
    }
  }
  if (!contained) deny('PATH_NOT_GRANTED', 'The real path is outside every granted source path');
  return { kind: 'file.read', path: requested.realPath };
}

export async function resolveGrantedOutputPath(
  requestedPath: string,
  outputRoot: string | undefined,
  deniedPaths: readonly string[] = [],
): Promise<Extract<ResolvedCapabilityAccess, { kind: 'file.write' }>> {
  if (!outputRoot) deny('OUTPUT_ROOT_REQUIRED', 'Write capabilities require an explicit outputRoot grant');
  requirePath(requestedPath);
  const root = await canonicalExisting(outputRoot, deniedPaths);
  if (!root.stat.isDirectory()) deny('OUTPUT_PATH_DENIED', 'The granted outputRoot is not a directory');

  const candidate = path.isAbsolute(requestedPath)
    ? path.resolve(requestedPath)
    : path.resolve(root.realPath, requestedPath);
  if (!isSameOrInside(root.realPath, candidate)) {
    deny('OUTPUT_PATH_DENIED', 'The output path is outside the granted outputRoot');
  }
  assertNotSensitive(candidate, deniedPaths);
  await assertNoSymlinkComponents(candidate, true);

  let realParent: string;
  try {
    realParent = await fs.realpath(path.dirname(candidate));
  } catch {
    return deny('OUTPUT_PATH_DENIED', 'The output parent directory must already exist');
  }
  if (!isSameOrInside(root.realPath, realParent) || !(await fs.stat(realParent)).isDirectory()) {
    deny('OUTPUT_PATH_DENIED', 'The real output parent is outside the granted outputRoot');
  }
  let destination = path.join(realParent, path.basename(candidate));
  try {
    const existing = await canonicalExisting(destination, deniedPaths);
    if (!existing.stat.isFile()) deny('OUTPUT_PATH_DENIED', 'An output target must be a regular file');
    destination = existing.realPath;
  } catch (error) {
    if (!(error instanceof CapabilityBrokerError) || error.code !== 'PATH_NOT_FOUND') throw error;
  }
  if (!isSameOrInside(root.realPath, destination)) {
    deny('OUTPUT_PATH_DENIED', 'The real output path is outside the granted outputRoot');
  }
  assertNotSensitive(destination, deniedPaths);
  return { kind: 'file.write', path: destination, outputRoot: root.realPath };
}

function normalizedGrantHost(value: string, protocol: 'http:' | 'https:'): string {
  if (!value || value.trim() !== value || value.includes('*') || /[\\/?#@\s]/.test(value)) {
    deny('HOST_NOT_GRANTED', 'A grant host must be an exact host, not a URL or wildcard');
  }
  try {
    // Normalize against the request scheme so an explicit :443 grant cannot
    // collapse into a no-port grant and accidentally authorize plain HTTP.
    return new URL(`${protocol}//${value}`).host.toLowerCase();
  } catch {
    return deny('HOST_NOT_GRANTED', 'A grant host is invalid');
  }
}

export function resolveGrantedNetworkUrl(
  rawUrl: string,
  hosts: readonly string[] | undefined,
): Extract<ResolvedCapabilityAccess, { kind: 'network' }> {
  if (!hosts?.length) deny('HOST_NOT_GRANTED', 'The grant contains no network hosts');
  let url: URL;
  try {
    if (typeof rawUrl !== 'string' || !rawUrl || rawUrl.length > 2048 || rawUrl.trim() !== rawUrl) throw new Error();
    url = new URL(rawUrl);
  } catch {
    return deny('NETWORK_URL_DENIED', 'The network URL is invalid');
  }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) {
    deny('NETWORK_URL_DENIED', 'Only credential-free HTTP(S) URLs are accepted');
  }
  const actualHost = url.host.toLowerCase();
  const protocol = url.protocol as 'http:' | 'https:';
  const allowed = hosts.map((host) => normalizedGrantHost(host, protocol));
  if (!allowed.includes(actualHost)) deny('HOST_NOT_GRANTED', 'The URL host is not in the exact grant whitelist');
  return { kind: 'network', url: url.href, host: actualHost };
}
