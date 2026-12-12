import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { PDFDocument } from 'pdf-lib';
import type {
  IpEngineInput,
  IpMaterialRecord,
  IpMaterialSourceInput,
  IpReviewKind,
} from '../../src/features/ipCn/api';
import type { IpSourceQuality, IpSourceRef, IpSourceWarning, TrademarkImageMetadata } from '../../src/features/ipCn/types';
import { isSensitiveReadPath } from '../utils/documentText';
import { mimeForFile, safeFilePart, sha256, writeExclusiveOrSame } from './files';

const MAX_SOURCE_BYTES = 128 * 1024 * 1024;
const MAX_TOTAL_SOURCE_BYTES = 512 * 1024 * 1024;
const SOURCE_QUALITIES: readonly IpSourceQuality[] = ['original', 'verified-copy', 'unverified-copy', 'ocr', 'manual', 'unknown'];

export function validateMaterialInputs(sources: readonly IpMaterialSourceInput[]): void {
  if (!Array.isArray(sources) || sources.length === 0 || sources.length > 200) throw new Error('请提供 1 至 200 项明确材料来源');
  const ids = new Set<string>();
  for (const source of sources) {
    if (!source || typeof source.sourceId !== 'string' || !source.sourceId.trim()) throw new Error('材料来源 sourceId 为空');
    if (ids.has(source.sourceId)) throw new Error(`材料来源 sourceId 重复：${source.sourceId}`);
    ids.add(source.sourceId);
    if (typeof source.path !== 'string' || !path.isAbsolute(source.path)) throw new Error(`材料路径必须是绝对路径：${source.sourceId}`);
    if (isSensitiveReadPath(source.path)) throw new Error(`拒绝读取敏感材料路径：${source.name ?? source.sourceId}`);
  }
}

function sourceMaterialName(source: IpMaterialSourceInput, index: number): string {
  const original = safeFilePart(source.name || path.basename(source.path), `来源-${index + 1}`);
  const originalExtension = path.extname(original);
  const pathExtension = path.extname(source.path);
  const extension = originalExtension || pathExtension;
  const stem = originalExtension ? original.slice(0, -originalExtension.length) : original;
  return `${String(index + 1).padStart(3, '0')}-${safeFilePart(stem)}${extension.toLowerCase()}`;
}

async function existingMaterial(record: IpMaterialRecord, staging: string, final: string): Promise<string | undefined> {
  for (const candidate of [record.path, path.join(final, record.relativePath), path.join(staging, record.relativePath)]) {
    try {
      const bytes = await fs.readFile(candidate);
      if (bytes.length === record.size && sha256(bytes) === record.sha256) return candidate;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
  return undefined;
}

export async function materializeIpSources(options: {
  sources: readonly IpMaterialSourceInput[];
  stagingDirectory: string;
  finalDirectory: string;
  existing?: readonly IpMaterialRecord[];
  signal: AbortSignal;
  onMaterial: (records: IpMaterialRecord[]) => Promise<void>;
}): Promise<IpMaterialRecord[]> {
  validateMaterialInputs(options.sources);
  const records: IpMaterialRecord[] = [];
  let totalBytes = 0;
  for (let index = 0; index < options.sources.length; index += 1) {
    if (options.signal.aborted) throw options.signal.reason instanceof Error ? options.signal.reason : new Error('知识产权核查已取消');
    const source = options.sources[index];
    const previous = options.existing?.find((record) => record.sourceId === source.sourceId);
    if (previous) {
      const existingPath = await existingMaterial(previous, options.stagingDirectory, options.finalDirectory);
      if (!existingPath) throw new Error(`已固化的材料缺失或哈希变化，不能覆盖原 generation：${source.sourceId}`);
      const restored = { ...previous, path: existingPath };
      records.push(restored);
      totalBytes += restored.size;
      continue;
    }
    const stat = await fs.stat(source.path);
    if (!stat.isFile()) throw new Error(`材料不是普通文件：${source.path}`);
    if (stat.size <= 0 || stat.size > MAX_SOURCE_BYTES) throw new Error(`材料大小无效或超过 128 MB：${source.name ?? source.sourceId}`);
    totalBytes += stat.size;
    if (totalBytes > MAX_TOTAL_SOURCE_BYTES) throw new Error('单次核查材料总大小超过 512 MB');
    const bytes = await fs.readFile(source.path);
    if (bytes.length !== stat.size) throw new Error(`材料读取期间大小变化：${source.path}`);
    const digest = sha256(bytes);
    const relativePath = `materials/${sourceMaterialName(source, index)}`;
    const destination = path.join(options.stagingDirectory, relativePath);
    await writeExclusiveOrSame(destination, bytes);
    const record: IpMaterialRecord = {
      sourceId: source.sourceId,
      name: source.name || path.basename(source.path),
      originalPath: source.path,
      path: destination,
      relativePath,
      mimeType: source.mimeType || mimeForFile(source.path),
      size: bytes.length,
      sha256: digest,
      ...(source.capturedAt ? { capturedAt: source.capturedAt } : {}),
      ocr: Boolean(source.ocr),
      truncated: Boolean(source.truncated),
      warnings: [...(source.warnings ?? [])],
    };
    records.push(record);
    await options.onMaterial([...records]);
  }
  return records;
}

function isSourceRef(value: Record<string, unknown>): boolean {
  return typeof value.id === 'string' && typeof value.quality === 'string'
    && SOURCE_QUALITIES.includes(value.quality as IpSourceQuality);
}

function mergeWarnings(left: readonly IpSourceWarning[] | undefined, right: readonly IpSourceWarning[]): IpSourceWarning[] {
  const output = [...(left ?? [])];
  for (const warning of right) {
    if (!output.some((item) => item.code === warning.code && item.message === warning.message)) output.push(warning);
  }
  return output;
}

function enrichSource(source: IpSourceRef, material: IpMaterialRecord): IpSourceRef {
  return {
    ...source,
    uri: source.uri || pathToFileURL(material.originalPath).href,
    sha256: material.sha256,
    mimeType: source.mimeType || material.mimeType,
    capturedAt: source.capturedAt || material.capturedAt,
    ocr: Boolean(source.ocr || material.ocr || source.quality === 'ocr'),
    truncated: Boolean(source.truncated || material.truncated),
    warnings: mergeWarnings(source.warnings, material.warnings),
  };
}

function enrichSourceRefs(value: unknown, byId: ReadonlyMap<string, IpMaterialRecord>): unknown {
  if (Array.isArray(value)) return value.map((item) => enrichSourceRefs(item, byId));
  if (!value || typeof value !== 'object') return value;
  const record = value as Record<string, unknown>;
  if (isSourceRef(record)) {
    const material = byId.get(record.id as string);
    if (!material) throw new Error(`结构化输入引用了未提供真实文件的来源：${record.id as string}`);
    return enrichSource(record as unknown as IpSourceRef, material);
  }
  return Object.fromEntries(Object.entries(record).map(([key, item]) => [key, enrichSourceRefs(item, byId)]));
}

export interface RealTrademarkImage {
  bytes: Uint8Array;
  metadata: TrademarkImageMetadata;
}

export async function readRealTrademarkImage(
  image: TrademarkImageMetadata,
  materials: readonly IpMaterialRecord[],
): Promise<RealTrademarkImage> {
  const material = materials.find((record) => record.sourceId === image.source.id);
  if (!material) throw new Error(`图样没有对应的真实材料文件：${image.source.id}`);
  const bytes = await fs.readFile(material.path);
  const digest = sha256(bytes);
  if (digest !== material.sha256 || bytes.length !== material.size) throw new Error(`图样固化文件哈希变化：${material.path}`);
  const png = bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  const jpeg = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (!png && !jpeg) throw new Error(`图样必须是实际 PNG 或 JPEG 文件：${material.name}`);
  // pdf-lib decodes the real file and supplies its actual dimensions.
  const probe = await PDFDocument.create();
  const embedded = png ? await probe.embedPng(bytes) : await probe.embedJpg(bytes);
  return {
    bytes,
    metadata: {
      ...image,
      uri: image.uri || pathToFileURL(material.originalPath).href,
      mimeType: png ? 'image/png' : 'image/jpeg',
      width: embedded.width,
      height: embedded.height,
      byteLength: bytes.length,
      sha256: digest,
    },
  };
}

/** Clone and enrich every source ref; no legal inference or source-text synthesis occurs. */
export async function enrichEngineInput(
  kind: IpReviewKind,
  input: unknown,
  materials: readonly IpMaterialRecord[],
): Promise<IpEngineInput> {
  const byId = new Map(materials.map((material) => [material.sourceId, material]));
  const enriched = enrichSourceRefs(input, byId) as IpEngineInput;
  if (kind !== 'trademark') return enriched;
  const trademark = enriched as Extract<IpEngineInput, { left: unknown }>;
  for (const side of ['left', 'right'] as const) {
    const image = trademark[side].image;
    if (!image) continue;
    const actual = await readRealTrademarkImage(image, materials);
    trademark[side] = { ...trademark[side], image: actual.metadata };
  }
  return trademark;
}
