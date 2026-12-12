import { inflateRawSync } from 'node:zlib';
import { professionalPackLimits } from '../../src/features/packs/limits';

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
const decoder = new TextDecoder('utf-8', { fatal: true });

interface PortalZipEntry {
  name: string;
  flags: number;
  method: number;
  crc32: number;
  compressedSize: number;
  size: number;
  localOffset: number;
}

export interface PortalBundleContents {
  envelope: unknown;
  archive: Buffer;
}

function u16(bytes: Buffer, offset: number): number {
  if (offset < 0 || offset + 2 > bytes.length) throw new Error('Truncated portal ZIP structure');
  return bytes.readUInt16LE(offset);
}

function u32(bytes: Buffer, offset: number): number {
  if (offset < 0 || offset + 4 > bytes.length) throw new Error('Truncated portal ZIP structure');
  return bytes.readUInt32LE(offset);
}

function entryName(bytes: Buffer): string {
  try { return decoder.decode(bytes); }
  catch { throw new Error('Portal ZIP entry name is not valid UTF-8'); }
}

function centralDirectory(bytes: Buffer): { offset: number; size: number } {
  const minimum = Math.max(0, bytes.length - 22 - 65_535);
  for (let offset = bytes.length - 22; offset >= minimum; offset -= 1) {
    if (u32(bytes, offset) !== EOCD) continue;
    const commentLength = u16(bytes, offset + 20);
    if (commentLength || offset + 22 !== bytes.length) throw new Error('Portal ZIP comments are not allowed');
    if (u16(bytes, offset + 4) || u16(bytes, offset + 6)) throw new Error('Multi-disk portal ZIP files are not allowed');
    const diskEntries = u16(bytes, offset + 8);
    const count = u16(bytes, offset + 10);
    if (diskEntries !== count || count !== 2) throw new Error('Portal ZIP must contain exactly envelope.json and pack.zip');
    const size = u32(bytes, offset + 12);
    const centralOffset = u32(bytes, offset + 16);
    if (size === 0xffffffff || centralOffset === 0xffffffff || centralOffset + size !== offset) {
      throw new Error('Portal ZIP central directory bounds are invalid');
    }
    return { offset: centralOffset, size };
  }
  throw new Error('Portal ZIP end-of-central-directory record is missing');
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

function readEntries(bytes: Buffer, centralOffset: number, centralSize: number): PortalZipEntry[] {
  const limits = professionalPackLimits();
  const entries: PortalZipEntry[] = [];
  let offset = centralOffset;
  let totalSize = 0;
  for (let index = 0; index < 2; index += 1) {
    if (u32(bytes, offset) !== CENTRAL) throw new Error(`Portal ZIP central entry ${index} is invalid at byte ${offset} (directory ${centralOffset}+${centralSize}, signature ${u32(bytes, offset).toString(16)})`);
    const madeBy = u16(bytes, offset + 4) >> 8;
    const flags = u16(bytes, offset + 8);
    const method = u16(bytes, offset + 10);
    const crc = u32(bytes, offset + 16);
    const compressedSize = u32(bytes, offset + 20);
    const size = u32(bytes, offset + 24);
    const nameLength = u16(bytes, offset + 28);
    const extraLength = u16(bytes, offset + 30);
    const commentLength = u16(bytes, offset + 32);
    const diskStart = u16(bytes, offset + 34);
    const externalAttributes = u32(bytes, offset + 38);
    const localOffset = u32(bytes, offset + 42);
    if (extraLength || commentLength || diskStart || localOffset === 0xffffffff || compressedSize === 0xffffffff || size === 0xffffffff) {
      throw new Error('Portal ZIP64, comments, and multi-disk entries are not allowed');
    }
    if (flags & ~0x808 || (method !== 0 && method !== 8)) throw new Error('Portal ZIP encryption or compression method is not supported');
    const nameStart = offset + 46;
    const nameEnd = nameStart + nameLength;
    if (nameEnd > centralOffset + centralSize) throw new Error('Portal ZIP entry name exceeds the central directory');
    const name = entryName(bytes.subarray(nameStart, nameEnd));
    const unixMode = (externalAttributes >>> 16) & 0xffff;
    const fileType = unixMode & 0xf000;
    if (externalAttributes & 0x10 || fileType === 0xa000 || ((madeBy === 3 || madeBy === 19 || unixMode !== 0) && fileType !== 0 && fileType !== 0x8000)) {
      throw new Error(`Portal ZIP entry is not a regular file: ${name}`);
    }
    if (localOffset >= centralOffset || compressedSize > bytes.length) throw new Error(`Portal ZIP entry is out of bounds: ${name}`);
    if (name !== 'envelope.json' && name !== 'pack.zip' && name !== 'archive.zip') throw new Error(`Undeclared portal ZIP entry: ${name}`);
    if (name === 'envelope.json' && size > limits.maxEnvelopeBytes) throw new Error('Portal envelope.json exceeds the size limit');
    if (name !== 'envelope.json' && size > limits.maxArchiveBytes) throw new Error('Portal pack archive exceeds the size limit');
    totalSize += size;
    if (totalSize > limits.maxArchiveBytes + limits.maxEnvelopeBytes) throw new Error('Portal ZIP expanded content exceeds the size limit');
    entries.push({ name, flags, method, crc32: crc, compressedSize, size, localOffset });
    offset = nameEnd;
  }
  if (offset !== centralOffset + centralSize) throw new Error('Portal ZIP central directory size mismatch');
  if (new Set(entries.map((entry) => entry.name)).size !== 2 || !entries.some((entry) => entry.name === 'envelope.json')
    || entries.filter((entry) => entry.name !== 'envelope.json').length !== 1
    || Math.min(...entries.map((entry) => entry.localOffset)) !== 0) {
    throw new Error('Portal ZIP must contain exactly envelope.json and one pack archive');
  }
  return entries;
}

function extract(bytes: Buffer, entry: PortalZipEntry, centralOffset: number): Buffer {
  const offset = entry.localOffset;
  if (u32(bytes, offset) !== LOCAL) throw new Error(`Portal ZIP local header mismatch: ${entry.name}`);
  const flags = u16(bytes, offset + 6);
  const method = u16(bytes, offset + 8);
  const crc = u32(bytes, offset + 14);
  const compressedSize = u32(bytes, offset + 18);
  const size = u32(bytes, offset + 22);
  const nameLength = u16(bytes, offset + 26);
  const extraLength = u16(bytes, offset + 28);
  if (flags !== entry.flags || method !== entry.method || extraLength) throw new Error(`Portal ZIP local metadata mismatch: ${entry.name}`);
  if (entryName(bytes.subarray(offset + 30, offset + 30 + nameLength)) !== entry.name) throw new Error(`Portal ZIP local name mismatch: ${entry.name}`);
  if (!(flags & 8)) {
    if (crc !== entry.crc32 || compressedSize !== entry.compressedSize || size !== entry.size) throw new Error(`Portal ZIP local size mismatch: ${entry.name}`);
  } else if ((crc && crc !== entry.crc32) || (compressedSize && compressedSize !== entry.compressedSize) || (size && size !== entry.size)) {
    throw new Error(`Portal ZIP data descriptor mismatch: ${entry.name}`);
  }
  const dataStart = offset + 30 + nameLength;
  const dataEnd = dataStart + entry.compressedSize;
  if (dataStart < 0 || dataEnd > centralOffset) throw new Error(`Portal ZIP entry data is out of bounds: ${entry.name}`);
  const compressed = bytes.subarray(dataStart, dataEnd);
  let data: Buffer;
  try {
    if (entry.method === 0) {
      if (compressed.length !== entry.size) throw new Error('Portal ZIP stored entry length mismatch');
      data = Buffer.from(compressed);
    } else {
      data = inflateRawSync(compressed, { maxOutputLength: entry.size + 1, finishFlush: 4 });
    }
  } catch (error) {
    throw new Error(`Cannot safely inflate portal ZIP entry ${entry.name}: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!data.length || data.length !== entry.size || crc32(data) !== entry.crc32) throw new Error(`Portal ZIP entry size/CRC mismatch: ${entry.name}`);
  return data;
}

/** Reads the two-file portal transport without extracting anything to disk. */
export function readPortalBundle(input: Uint8Array): PortalBundleContents {
  const bytes = Buffer.isBuffer(input) ? input : Buffer.from(input);
  const central = centralDirectory(bytes);
  const entries = readEntries(bytes, central.offset, central.size);
  const envelopeEntry = entries.find((entry) => entry.name === 'envelope.json')!;
  const archiveEntry = entries.find((entry) => entry.name !== 'envelope.json')!;
  const envelopeBytes = extract(bytes, envelopeEntry, central.offset);
  const archive = extract(bytes, archiveEntry, central.offset);
  let envelope: unknown;
  try { envelope = JSON.parse(envelopeBytes.toString('utf8')); }
  catch { throw new Error('Portal envelope.json is not valid JSON'); }
  return { envelope, archive };
}
