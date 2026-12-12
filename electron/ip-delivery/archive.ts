import fs from 'node:fs/promises';
import path from 'node:path';
import { unzipSync, zipSync } from 'fflate';
import type { IpDeliveryManifest } from '../../src/features/ipCn/api';
import { assertRelativeArchivePath, hashFile, sha256, writeExclusiveOrSame } from './files';

const MAX_FILES = 500;
const MAX_TOTAL_BYTES = 1024 * 1024 * 1024;

export interface IpArchiveEntryInput {
  relativePath: string;
  sourcePath: string;
  sha256?: string;
}

export interface IpArchiveResult {
  path: string;
  size: number;
  sha256: string;
}

export function verifyIpDeliveryArchive(bytes: Uint8Array): IpDeliveryManifest {
  const entries = unzipSync(bytes);
  const manifestBytes = entries['manifest.json'];
  if (!manifestBytes) throw new Error('ZIP 缺少 manifest.json');
  const manifest = JSON.parse(new TextDecoder().decode(manifestBytes)) as IpDeliveryManifest;
  if (!Array.isArray(manifest.artifacts)) throw new Error('ZIP manifest 缺少 artifacts');
  const expected = new Set<string>(['manifest.json']);
  for (const artifact of manifest.artifacts) {
    assertRelativeArchivePath(artifact.relativePath);
    if (expected.has(artifact.relativePath)) throw new Error(`ZIP manifest 条目重复：${artifact.relativePath}`);
    expected.add(artifact.relativePath);
    const content = entries[artifact.relativePath];
    if (!content) throw new Error(`ZIP 缺少 manifest 条目：${artifact.relativePath}`);
    if (content.length !== artifact.size || sha256(content) !== artifact.sha256) throw new Error(`ZIP 条目哈希不匹配：${artifact.relativePath}`);
  }
  for (const name of Object.keys(entries)) if (!expected.has(name)) throw new Error(`ZIP 包含 manifest 未登记条目：${name}`);
  return manifest;
}

export async function createIpDeliveryArchive(
  targetPath: string,
  files: readonly IpArchiveEntryInput[],
): Promise<IpArchiveResult> {
  if (!files.length || files.length > MAX_FILES) throw new Error('ZIP 文件数量无效');
  const names = new Set<string>();
  const input: Record<string, [Uint8Array, { level: 6; mtime: Date }]> = {};
  let total = 0;
  for (const file of [...files].sort((left, right) => left.relativePath.localeCompare(right.relativePath))) {
    assertRelativeArchivePath(file.relativePath);
    if (names.has(file.relativePath)) throw new Error(`ZIP 条目重复：${file.relativePath}`);
    names.add(file.relativePath);
    const actual = await hashFile(file.sourcePath);
    if (file.sha256 && file.sha256 !== actual.sha256) throw new Error(`交付文件 SHA-256 不匹配：${file.relativePath}`);
    total += actual.size;
    if (total > MAX_TOTAL_BYTES) throw new Error('ZIP 内容超过 1 GB 上限');
    input[file.relativePath] = [await fs.readFile(file.sourcePath), { level: 6, mtime: new Date('2000-01-01T00:00:00Z') }];
  }
  const bytes = zipSync(input);
  await writeExclusiveOrSame(targetPath, bytes);
  verifyIpDeliveryArchive(bytes);
  const result = await hashFile(targetPath);
  return { path: targetPath, ...result };
}

export function archivePathFor(directory: string): string {
  return path.join(directory, 'ip-cn-delivery.zip');
}
