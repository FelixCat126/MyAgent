import { createHash } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';
import { assertProfessionalPackBundleManifest } from '../../src/features/packs/manifest';
import { professionalPackLimits, type ProfessionalPackLimits } from '../../src/features/packs/limits';
import { assertNoPackPathCollisions, assertProfessionalPackPath, foldedPackPath } from '../../src/features/packs/paths';
import type { PackFileDescriptor, ProfessionalPackBundleManifest } from '../../src/features/packs/types';

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
const decoder = new TextDecoder('utf-8', { fatal: true });

export interface VerifiedProfessionalPackFile extends PackFileDescriptor {
  data: Buffer;
}

export interface VerifiedProfessionalPackArchive {
  files: VerifiedProfessionalPackFile[];
  totalBytes: number;
}

interface ZipEntry {
  path: string;
  flags: number;
  method: number;
  crc32: number;
  compressedSize: number;
  size: number;
  localOffset: number;
}

function u16(bytes: Buffer, offset: number): number {
  if (offset < 0 || offset + 2 > bytes.length) throw new Error('Truncated ZIP structure');
  return bytes.readUInt16LE(offset);
}

function u32(bytes: Buffer, offset: number): number {
  if (offset < 0 || offset + 4 > bytes.length) throw new Error('Truncated ZIP structure');
  return bytes.readUInt32LE(offset);
}

function decodeName(bytes: Uint8Array, flags: number): string {
  if (!(flags & 0x800) && [...bytes].some((byte) => byte > 0x7f)) throw new Error('Non-ASCII ZIP name must use the UTF-8 flag');
  try { return decoder.decode(bytes); }
  catch { throw new Error('ZIP entry name is not valid UTF-8'); }
}

function findEnd(bytes: Buffer): { offset: number; count: number; centralOffset: number; centralSize: number } {
  const minimum = Math.max(0, bytes.length - 22 - 65_535);
  for (let offset = bytes.length - 22; offset >= minimum; offset -= 1) {
    if (u32(bytes, offset) !== EOCD) continue;
    const commentLength = u16(bytes, offset + 20);
    if (offset + 22 + commentLength !== bytes.length) continue;
    const disk = u16(bytes, offset + 4);
    const centralDisk = u16(bytes, offset + 6);
    const diskEntries = u16(bytes, offset + 8);
    const count = u16(bytes, offset + 10);
    const centralSize = u32(bytes, offset + 12);
    const centralOffset = u32(bytes, offset + 16);
    if (disk || centralDisk || diskEntries !== count || count === 0xffff || centralSize === 0xffffffff || centralOffset === 0xffffffff) {
      throw new Error('Multi-disk and ZIP64 professional pack archives are not supported');
    }
    if (centralOffset + centralSize !== offset) throw new Error('ZIP central directory bounds are invalid');
    return { offset, count, centralOffset, centralSize };
  }
  throw new Error('ZIP end-of-central-directory record is missing or ambiguous');
}

function readCentralEntries(bytes: Buffer, limits: ProfessionalPackLimits, runtimeEntry: string): ZipEntry[] {
  const end = findEnd(bytes);
  if (!end.count || end.count > limits.maxFiles) throw new Error(`ZIP file count exceeds 1-${limits.maxFiles}`);
  const entries: ZipEntry[] = [];
  let offset = end.centralOffset;
  let total = 0;
  for (let index = 0; index < end.count; index += 1) {
    if (u32(bytes, offset) !== CENTRAL) throw new Error('ZIP central directory entry is invalid');
    const madeBy = u16(bytes, offset + 4) >> 8;
    const flags = u16(bytes, offset + 8);
    const method = u16(bytes, offset + 10);
    const crc32 = u32(bytes, offset + 16);
    const compressedSize = u32(bytes, offset + 20);
    const size = u32(bytes, offset + 24);
    const nameLength = u16(bytes, offset + 28);
    const extraLength = u16(bytes, offset + 30);
    const commentLength = u16(bytes, offset + 32);
    const diskStart = u16(bytes, offset + 34);
    const externalAttributes = u32(bytes, offset + 38);
    const localOffset = u32(bytes, offset + 42);
    if (extraLength || commentLength || diskStart || localOffset === 0xffffffff || compressedSize === 0xffffffff || size === 0xffffffff) {
      throw new Error('ZIP64, comments, and multi-disk entries are not allowed');
    }
    if (flags & ~0x808) throw new Error('Encrypted or unsupported ZIP flags are not allowed');
    if (method !== 0 && method !== 8) throw new Error(`Unsupported ZIP compression method: ${method}`);
    const nameStart = offset + 46;
    const nameEnd = nameStart + nameLength;
    if (nameEnd > bytes.length) throw new Error('Truncated ZIP entry name');
    const entryPath = decodeName(bytes.subarray(nameStart, nameEnd), flags);
    assertProfessionalPackPath(entryPath, runtimeEntry);
    if (entryPath.endsWith('/') || externalAttributes & 0x10) throw new Error(`ZIP directories are not declared files: ${entryPath}`);
    const unixMode = (externalAttributes >>> 16) & 0xffff;
    const fileType = unixMode & 0xf000;
    if (fileType === 0xa000) throw new Error(`ZIP symbolic links are not allowed: ${entryPath}`);
    if ((madeBy === 3 || madeBy === 19 || unixMode !== 0) && fileType !== 0 && fileType !== 0x8000) {
      throw new Error(`ZIP entry is not a regular file: ${entryPath}`);
    }
    if (unixMode & 0o111) throw new Error(`Executable ZIP entry modes are not allowed: ${entryPath}`);
    if (size > limits.maxFileBytes || compressedSize > limits.maxArchiveBytes) throw new Error(`ZIP entry exceeds size limits: ${entryPath}`);
    total += size;
    if (total > limits.maxTotalBytes) throw new Error('ZIP expanded content exceeds the total size limit');
    if (localOffset >= end.centralOffset) throw new Error('ZIP local header points outside the file data region');
    entries.push({ path: entryPath, flags, method, crc32, compressedSize, size, localOffset });
    offset = nameEnd;
  }
  if (offset !== end.centralOffset + end.centralSize) throw new Error('ZIP central directory size mismatch');
  assertNoPackPathCollisions(entries.map((entry) => entry.path));
  if (!entries.length || Math.min(...entries.map((entry) => entry.localOffset)) !== 0) throw new Error('ZIP prefixes/self-extracting archives are not allowed');
  return entries;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let value = 0; value < 256; value += 1) {
    let crc = value;
    for (let bit = 0; bit < 8; bit += 1) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
    table[value] = crc >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function extractEntry(bytes: Buffer, entry: ZipEntry, centralDirectoryOffset: number): Buffer {
  const offset = entry.localOffset;
  if (u32(bytes, offset) !== LOCAL) throw new Error(`ZIP local header mismatch: ${entry.path}`);
  const flags = u16(bytes, offset + 6);
  const method = u16(bytes, offset + 8);
  const crc = u32(bytes, offset + 14);
  const compressedSize = u32(bytes, offset + 18);
  const size = u32(bytes, offset + 22);
  const nameLength = u16(bytes, offset + 26);
  const extraLength = u16(bytes, offset + 28);
  if (flags !== entry.flags || method !== entry.method || extraLength) throw new Error(`ZIP local/central metadata mismatch: ${entry.path}`);
  const localName = decodeName(bytes.subarray(offset + 30, offset + 30 + nameLength), flags);
  if (localName !== entry.path) throw new Error(`ZIP local/central path mismatch: ${entry.path}`);
  if (!(flags & 8)) {
    if (crc !== entry.crc32 || compressedSize !== entry.compressedSize || size !== entry.size) throw new Error(`ZIP local/central sizes mismatch: ${entry.path}`);
  } else if ((crc && crc !== entry.crc32) || (compressedSize && compressedSize !== entry.compressedSize) || (size && size !== entry.size)) {
    throw new Error(`ZIP data-descriptor metadata mismatch: ${entry.path}`);
  }
  const dataStart = offset + 30 + nameLength + extraLength;
  const dataEnd = dataStart + entry.compressedSize;
  if (dataStart < 0 || dataEnd > centralDirectoryOffset) throw new Error(`ZIP entry data is out of bounds: ${entry.path}`);
  const compressed = bytes.subarray(dataStart, dataEnd);
  let data: Buffer;
  try {
    if (entry.method === 0) {
      if (compressed.length !== entry.size) throw new Error('Stored ZIP entry length mismatch');
      data = Buffer.from(compressed);
    } else {
      data = inflateRawSync(compressed, { maxOutputLength: entry.size + 1, finishFlush: 4 });
    }
  } catch (error) {
    throw new Error(`Cannot safely inflate ZIP entry ${entry.path}: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (data.length !== entry.size || crc32(data) !== entry.crc32) throw new Error(`ZIP entry size/CRC mismatch: ${entry.path}`);
  return data;
}

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function rejectExecutableContent(file: VerifiedProfessionalPackFile, runtimeEntry: string): void {
  const bytes = file.data;
  const magic = bytes.length >= 4 ? bytes.subarray(0, 4).toString('hex') : '';
  const native = bytes.length >= 4 && (
    magic === '7f454c46'
    || bytes[0] === 0x4d && bytes[1] === 0x5a
    || new Set(['feedface', 'feedfacf', 'cefaedfe', 'cffaedfe', 'cafebabe', 'bebafeca']).has(magic)
  );
  if (native || (bytes.length >= 2 && bytes[0] === 0x23 && bytes[1] === 0x21)) {
    throw new Error(`Native or directly executable pack content is not allowed: ${file.path}`);
  }
  if (file.path !== runtimeEntry && file.path.toLowerCase().endsWith('.js')) throw new Error(`Undeclared JavaScript entry: ${file.path}`);
}

/** Verifies central-directory metadata before inflating, then every declared byte and hash. */
export function verifyProfessionalPackArchive(
  inputManifest: ProfessionalPackBundleManifest,
  archive: Uint8Array,
  limitOverrides: Partial<ProfessionalPackLimits> = {},
): VerifiedProfessionalPackArchive {
  const limits = professionalPackLimits(limitOverrides);
  const manifest = assertProfessionalPackBundleManifest(inputManifest, { limits });
  const bytes = Buffer.isBuffer(archive) ? archive : Buffer.from(archive);
  if (!bytes.length || bytes.length > limits.maxArchiveBytes) throw new Error('ZIP archive exceeds the compressed size limit');
  const centralEntries = readCentralEntries(bytes, limits, manifest.runtime.entry);
  const end = findEnd(bytes);
  const descriptors = new Map<string, PackFileDescriptor>(manifest.files.map((file) => [file.path, file]));
  if (centralEntries.length !== manifest.files.length) throw new Error('ZIP entries must exactly match manifest.files');
  const folded = new Set<string>();
  const files: VerifiedProfessionalPackFile[] = [];
  let totalBytes = 0;
  for (const entry of centralEntries) {
    assertProfessionalPackPath(entry.path, manifest.runtime.entry);
    const descriptor = descriptors.get(entry.path);
    if (!descriptor) throw new Error(`ZIP contains an undeclared file: ${entry.path}`);
    const fold = foldedPackPath(entry.path);
    if (folded.has(fold)) throw new Error(`ZIP case/Unicode collision: ${entry.path}`);
    folded.add(fold);
    if (entry.size !== descriptor.size) throw new Error(`ZIP file size mismatch: ${entry.path}`);
    const data = extractEntry(bytes, entry, end.centralOffset);
    const actualHash = sha256(data);
    if (actualHash !== descriptor.sha256) throw new Error(`ZIP file SHA-256 mismatch: ${entry.path}`);
    totalBytes += data.length;
    if (totalBytes > limits.maxTotalBytes) throw new Error('ZIP expanded content exceeds the total size limit');
    const file = { path: entry.path, size: data.length, sha256: actualHash, data };
    rejectExecutableContent(file, manifest.runtime.entry);
    files.push(file);
  }
  for (const descriptor of manifest.files) if (!files.some((file) => file.path === descriptor.path)) throw new Error(`ZIP is missing declared file: ${descriptor.path}`);
  files.sort((left, right) => left.path.localeCompare(right.path));
  return { files, totalBytes };
}

export const verifyPackArchive = verifyProfessionalPackArchive;
export const verifyProfessionalPackZip = verifyProfessionalPackArchive;
