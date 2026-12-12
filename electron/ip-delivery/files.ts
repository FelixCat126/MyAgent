import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { FileInfo } from '../../src/types/message';

export function sha256(data: Uint8Array | string): string {
  return createHash('sha256').update(data).digest('hex');
}

export async function hashFile(filePath: string): Promise<{ size: number; sha256: string }> {
  const stat = await fs.stat(filePath);
  if (!stat.isFile()) throw new Error(`不是普通文件：${filePath}`);
  return { size: stat.size, sha256: sha256(await fs.readFile(filePath)) };
}

export function safeFilePart(value: string, fallback = '材料'): string {
  const cleaned = Array.from(value
    .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '')
    .replace(/[\\/:"*?<>|\u0000-\u001F]/g, '_')
    .replace(/\s+/g, ' ')
    .trim())
    .slice(0, 100)
    .join('')
    .replace(/[. ]+$/, '');
  if (!cleaned) return fallback;
  return /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(cleaned) ? `${cleaned}_` : cleaned;
}

export function mimeForFile(name: string): string {
  switch (path.extname(name).toLowerCase()) {
    case '.docx': return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    case '.pdf': return 'application/pdf';
    case '.json': return 'application/json';
    case '.zip': return 'application/zip';
    case '.png': return 'image/png';
    case '.jpg':
    case '.jpeg': return 'image/jpeg';
    case '.txt': return 'text/plain';
    case '.md': return 'text/markdown';
    default: return 'application/octet-stream';
  }
}

export async function fileInfo(filePath: string, name = path.basename(filePath)): Promise<FileInfo> {
  const stat = await fs.stat(filePath);
  if (!stat.isFile()) throw new Error(`交付结果不是普通文件：${filePath}`);
  return { name, path: filePath, type: mimeForFile(name), size: stat.size };
}

/** Never replaces an existing object. A retry accepts only byte-identical content. */
export async function writeExclusiveOrSame(destination: string, data: Uint8Array | string): Promise<void> {
  await fs.mkdir(path.dirname(destination), { recursive: true });
  try {
    await fs.writeFile(destination, data, { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    const existing = await fs.readFile(destination);
    const expected = Buffer.isBuffer(data) ? data : Buffer.from(data);
    if (!existing.equals(expected)) throw new Error(`不可变文件已存在且内容不同：${destination}`);
  }
}

export async function listRelativeFiles(root: string): Promise<string[]> {
  const output: string[] = [];
  const walk = async (directory: string): Promise<void> => {
    const entries = await fs.readdir(directory, { withFileTypes: true });
    entries.sort((left, right) => left.name.localeCompare(right.name));
    for (const entry of entries) {
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) await walk(absolute);
      else if (entry.isFile()) output.push(path.relative(root, absolute).split(path.sep).join('/'));
      else throw new Error(`交付目录包含不支持的对象：${absolute}`);
    }
  };
  await walk(root);
  return output;
}

/**
 * Publishes with hard links and exclusive directory creation. If a crash left a
 * partial final generation, only missing links are added; existing bytes must match.
 */
export async function publishDirectory(staging: string, final: string): Promise<void> {
  const files = await listRelativeFiles(staging);
  if (!files.length) throw new Error('没有可发布的文件');
  await fs.mkdir(path.dirname(final), { recursive: true });
  try {
    await fs.mkdir(final, { recursive: false, mode: 0o700 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    if (!(await fs.stat(final)).isDirectory()) throw new Error(`发布目标不是目录：${final}`);
  }
  for (const relative of files) {
    const source = path.join(staging, relative);
    const destination = path.join(final, relative);
    await fs.mkdir(path.dirname(destination), { recursive: true });
    try {
      await fs.link(source, destination);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      const [left, right] = await Promise.all([hashFile(source), hashFile(destination)]);
      if (left.sha256 !== right.sha256 || left.size !== right.size) {
        throw new Error(`不可变发布文件已存在且哈希不同：${destination}`);
      }
    }
  }
}

export function assertRelativeArchivePath(relative: string): void {
  const segments = relative.split('/');
  if (!relative || relative.startsWith('/') || relative.includes('\\') || relative.includes('\0')
    || segments.some((segment) => !segment || segment === '.' || segment === '..')) {
    throw new Error(`交付相对路径无效：${relative}`);
  }
}
