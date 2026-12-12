import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import type { CapabilityExecutionContext } from '../pack-host';
import { documentBuffer } from '../utils/documentBuffer';
import { plainMarkdownToDocxBuffer, type MarkdownSourceImage } from '../utils/markdownExport';
import { freezeSourceFile, renderDocumentModel } from '../pack-capabilities';
import { assertStableFile, hashFile, openRegularFile, sha256Bytes, writeExclusiveBuffer } from '../pack-capabilities/io';
import { newRelativeFile, type RootContext } from '../pack-capabilities/paths';
import {
  array,
  authorizedSource,
  beginIdempotentArtifact,
  existingDigest,
  generatedArtifactType,
  IDEMPOTENT_WRITE,
  IMAGE_TYPES,
  MAX_BYTES,
  outputRoot,
  record,
  rootContext,
  safeId,
  sourceName,
  text,
  type AdapterExecution,
  type Json,
} from './shared';

export async function readImage(context: RootContext, filePath: string): Promise<MarkdownSourceImage & { mimeType: string; sha256: string; byteLength: number }> {
  const source = await openRegularFile(context, filePath, MAX_BYTES);
  try {
    const bytes = await source.handle.readFile();
    const after = await source.handle.stat();
    assertStableFile(source.before, after, bytes.length);
    const probe = await PDFDocument.create();
    const embedded = bytes[0] === 0x89 && bytes[1] === 0x50 ? await probe.embedPng(bytes) : await probe.embedJpg(bytes);
    const mimeType = bytes[0] === 0x89 ? 'image/png' : 'image/jpeg';
    if (!IMAGE_TYPES.has(mimeType)) throw new Error('图样必须是真实 PNG/JPEG');
    return {
      data: bytes, type: mimeType === 'image/png' ? 'png' : 'jpg', width: embedded.width, height: embedded.height,
      label: path.basename(filePath), mimeType, sha256: sha256Bytes(bytes), byteLength: bytes.length,
    };
  } finally { await source.handle.close(); }
}

function enrichSourceRefs(value: unknown, materials: ReadonlyMap<string, Json>, depth = 0): unknown {
  if (depth > 80) throw new Error('来源引用嵌套过深');
  if (Array.isArray(value)) return value.map((item) => enrichSourceRefs(item, materials, depth + 1));
  if (!value || typeof value !== 'object') return value;
  const input = value as Json;
  if (typeof input.id === 'string' && typeof input.quality === 'string') {
    const material = materials.get(input.id);
    if (!material) throw new Error(`结构化输入引用了未提供真实文件的来源：${input.id}`);
    return { ...input, sha256: material.sha256, mimeType: material.mimeType, uri: pathToFileURL(text(material.originalPath, '原件路径')).href };
  }
  return Object.fromEntries(Object.entries(input).map(([key, item]) => [key, enrichSourceRefs(item, materials, depth + 1)]));
}

export async function materialFreeze(input: unknown, context: CapabilityExecutionContext, execution: AdapterExecution) {
  const request = record(input);
  const root = outputRoot(context);
  const rootContextValue = await rootContext(root);
  const materials: Json[] = [];
  const sourceItems = array<Json>(request.sources).map(record);
  for (let index = 0; index < sourceItems.length; index += 1) {
    const source = sourceItems[index];
    const sourceId = text(source.sourceId, 'sourceId');
    const originalPath = await authorizedSource(context.grant, text(source.path, '材料路径'));
    const relativePath = `materials/${sourceName(source.name ?? path.basename(originalPath), index)}`;
    const destination = path.join(root, 'requests', safeId(execution.executionId), relativePath);
    let digest = await existingDigest(rootContextValue, destination);
    if (digest) {
      const original = await hashFile(await rootContext(path.dirname(originalPath)), originalPath, MAX_BYTES);
      if (digest.sha256 !== original.sha256) throw new Error('冻结材料已存在但内容不同，拒绝覆盖');
    } else digest = await freezeSourceFile({ root, sourceRoot: path.dirname(originalPath), path: originalPath, destination });
    materials.push({
      ...source, sourceId, name: source.name ?? path.basename(originalPath), originalPath, path: digest.path,
      relativePath, mimeType: source.mimeType ?? 'application/octet-stream', size: digest.size, sha256: digest.sha256,
      ocr: source.ocr === true, truncated: source.truncated === true,
    });
  }
  const byId = new Map<string, Json>(materials.map((material) => [text(material.sourceId, 'sourceId'), material] as const));
  const engineRequest = record(request.engineRequest);
  const engineInput = record(engineRequest.input);
  const branches = engineRequest.kind === 'patent'
    ? ['claims', 'materials', 'manualLocations']
    : engineRequest.kind === 'trademark' ? ['left', 'right']
      : engineRequest.kind === 'work' ? ['options', 'events'] : Object.keys(engineInput);
  const enrichedInput = { ...engineInput };
  for (const key of branches) {
    if (Object.prototype.hasOwnProperty.call(engineInput, key)) {
      enrichedInput[key] = enrichSourceRefs(engineInput[key], byId) as Json;
    }
  }
  return { engineRequest: { ...engineRequest, input: enrichedInput }, frozenMaterials: materials };
}

export async function imageMetadata(input: unknown, context: CapabilityExecutionContext) {
  const frozen = record(input);
  const root = outputRoot(context);
  const rootContextValue = await rootContext(root);
  const materials = array<Json>(frozen.frozenMaterials).map(record);
  const byId = new Map<string, Json>(materials.map((material) => [text(material.sourceId, 'sourceId'), material] as const));
  const engineRequest = record(frozen.engineRequest);
  if (engineRequest.kind !== 'trademark') return frozen;
  const engineInput = record(engineRequest.input);
  for (const side of ['left', 'right']) {
    const sign = record(engineInput[side]);
    if (!sign.image) continue;
    const image = record(sign.image);
    const source = record(image.source);
    const material = byId.get(text(source.id, '图样来源 ID'));
    if (!material) throw new Error('图样没有对应真实冻结材料');
    const actual = await readImage(rootContextValue, text(material.path, '图样路径'));
    sign.image = {
      ...image, uri: pathToFileURL(text(material.originalPath, '图样原件')).href,
      mimeType: actual.mimeType, width: actual.width, height: actual.height,
      byteLength: actual.byteLength, sha256: actual.sha256,
    };
    engineInput[side] = sign;
  }
  return { ...frozen, engineRequest: { ...engineRequest, input: engineInput } };
}

export async function renderMarkdown(root: string, directory: string, name: string, format: 'docx' | 'pdf', content: string, images: MarkdownSourceImage[]) {
  const context = await rootContext(root);
  const target = await newRelativeFile(context, directory, name, undefined, true);
  if (format === 'docx') {
    const bytes = await plainMarkdownToDocxBuffer(content, { images });
    return writeExclusiveBuffer(context, target, bytes, MAX_BYTES, undefined, IDEMPOTENT_WRITE);
  }
  const base = await documentBuffer({ format: 'pdf', content, defaultBaseName: path.basename(name, '.pdf') }, undefined, { pdfFooter: false });
  const pdf = await PDFDocument.load(base);
  if (images.length) {
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const page = pdf.addPage([841.89, 595.28]);
    page.drawText('Source image appendix', { x: 36, y: 560, size: 14, font, color: rgb(0.12, 0.2, 0.28) });
    const slotWidth = (page.getWidth() - 96) / Math.min(2, images.length);
    for (let index = 0; index < images.length; index += 1) {
      const source = images[index];
      const embedded = source.type === 'png' ? await pdf.embedPng(source.data) : await pdf.embedJpg(source.data);
      const scale = Math.min(slotWidth / embedded.width, 420 / embedded.height, 4);
      page.drawImage(embedded, { x: 36 + index * slotWidth, y: 120, width: embedded.width * scale, height: embedded.height * scale });
      const sourceLabel = `source-${index + 1}-${source.sha256?.slice(0, 12) ?? 'verified'}.${source.type === 'png' ? 'png' : 'jpg'}`;
      page.drawText(sourceLabel, { x: 36 + index * slotWidth, y: 100, size: 9, font });
    }
  }
  const pages = pdf.getPages();
  for (let index = 0; index < pages.length; index += 1) {
    const label = `${index + 1} / ${pages.length}`;
    pages[index].drawText(label, { x: 36, y: 16, size: 9, font: await pdf.embedFont(StandardFonts.Helvetica), color: rgb(0.35, 0.4, 0.45) });
  }
  return writeExclusiveBuffer(context, target, await pdf.save(), MAX_BYTES, undefined, IDEMPOTENT_WRITE);
}

export async function documentCreate(input: unknown, context: CapabilityExecutionContext, execution: AdapterExecution) {
  const plan = record(input);
  const root = outputRoot(context);
  const content = record(plan.content);
  const relativePath = text(plan.name, '文档名称');
  const extension = path.extname(relativePath).toLowerCase();
  const inferredFormat = extension === '.pdf' ? 'pdf'
    : extension === '.md' || extension === '.markdown' ? 'markdown' : 'docx';
  const format = plan.format === undefined ? inferredFormat : text(plan.format, '文档格式');
  if (format !== 'docx' && format !== 'pdf' && format !== 'markdown') throw new Error('通用文档输出仅支持 DOCX、PDF 或 Markdown');
  const directory = path.join(root, 'requests', safeId(execution.executionId), 'artifacts');
  const operation = await beginIdempotentArtifact(root, directory, relativePath, plan, execution);
  let artifact: { path: string; size: number; sha256: string };
  if (operation.existing) artifact = operation.existing;
  else {
    artifact = await renderDocumentModel({
      root,
      directory,
      relativePath,
      model: { format, content: text(content.text, '文档 Markdown') },
      signal: execution.signal,
      allowSameContent: true,
    });
    await operation.finish();
  }
  return { artifact: { ...artifact, type: generatedArtifactType(artifact.path), format, name: path.basename(artifact.path), kind: 'explanation' } };
}
