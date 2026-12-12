import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ExcelJS from 'exceljs';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import type { PackCapabilityBroker, PackCapabilityInvocation } from '../pack-execution';
import type { CapabilityBroker, CapabilityExecutionContext, HostCapabilityRegistry } from '../pack-host';
import { resolveSelectedFile } from '../pack-host';
import type { RolePackPermission } from '../../src/features/rolePacks/types';
import type {
  PackCapabilityGrant,
  ProfessionalPackDeliveryClassification,
  ProfessionalPackOrigin,
  ProfessionalPackPublicationContext,
  ProfessionalPackPublishReceipt,
} from '../../src/features/packs/types';
import { canonicalJson } from '../../src/features/entitlement/canonical';
import {
  assertProfessionalPackFinalReview,
  assertRuleSetEffectiveAt,
  hasExplicitTestRuleMarker,
  hasProfessionalPackDeliveryClassificationMetadata,
  isProfessionalPackRuleBasis,
  isProductionRuleSet,
  resolveProfessionalPackDeliveryClassification,
} from '../../src/features/packs/resultProtocol';
import { plainMarkdownToDocxBuffer, type MarkdownSourceImage } from '../utils/markdownExport';
import {
  freezeSourceFile,
  readStrictTable,
  renderDocumentModel,
} from '../pack-capabilities';
import {
  columnName,
  MAX_DATA_COLS,
  MAX_DATA_ROWS,
  readWorkbook,
  scalarCell,
} from '../document-workbench/table';
import { createZipWithinRoot } from '../pack-capabilities/zip';
import { publishDirectoryWithinRoot } from '../pack-capabilities/publish';
import { assertStableFile, hashFile, openRegularFile, sha256Bytes, writeExclusiveBuffer } from '../pack-capabilities/io';
import { newRelativeFile, assertSafeRelativePath, resolveExisting, type RootContext } from '../pack-capabilities/paths';
import { PackCapabilityError, throwIfAborted } from '../pack-capabilities/errors';

import {
  authorizedSource,
  beginIdempotentArtifact,
  copyExclusive,
  existingDigest,
  fileMime,
  IDEMPOTENT_WRITE,
  IMAGE_TYPES,
  MAX_BYTES,
  MAX_RESOURCE_BYTES,
  outputRoot,
  record,
  rootContext,
  safeId,
  sourceName,
  text,
  writeJson,
  array,
  type AdapterExecution,
  type Json,
} from './shared';

export type PackReleaseResourceReader = (origin: ProfessionalPackOrigin, relativePath: string) => Promise<Uint8Array>;

export interface PackCapabilityAdapterOptions {
  /** Reads only a file declared by the signed manifest of this exact verified origin. */
  readReleaseFile?: PackReleaseResourceReader;
  /** Resolves the release-bound generic source.read grant without trusting capability input. */
  getSourceGrant?: (origin: ProfessionalPackOrigin, capabilityId: 'source.read', grantIds?: readonly string[]) => Promise<PackCapabilityGrant | undefined>;
}

async function sourceRead(input: unknown, context: CapabilityExecutionContext, execution: AdapterExecution) {
  const request = record(input);
  const sources = array<Json>(request.sources).map(record);
  const root = outputRoot(context);
  const rootContextValue = await rootContext(root);
  const requestId = safeId(text(request.requestId, 'requestId'));
  const checkpoint = execution.engineCheckpoint && typeof execution.engineCheckpoint === 'object' && !Array.isArray(execution.engineCheckpoint)
    ? record(execution.engineCheckpoint) : undefined;
  const previousProject = checkpoint?.project && typeof checkpoint.project === 'object' && !Array.isArray(checkpoint.project)
    ? record(checkpoint.project) : undefined;
  const previousSources = new Map<string, Json>();
  if (request.operation === 'revise' && previousProject && Array.isArray(previousProject.sources)) {
    for (const value of previousProject.sources) {
      const source = record(value);
      if (typeof source.id === 'string') previousSources.set(source.id, source);
    }
  }
  const output: Json[] = [];
  for (let index = 0; index < sources.length; index += 1) {
    const source = sources[index];
    const sourcePath = await authorizedSource(context.grant, text(source.path, '来源路径'));
    const id = safeId(text(source.id, '来源 ID'));
    const name = typeof source.name === 'string' && source.name ? source.name : path.basename(sourcePath);
    const original = await hashFile(await rootContext(path.dirname(sourcePath)), sourcePath, MAX_BYTES, execution.signal);
    if (source.discoverySha256 !== undefined || source.discoverySize !== undefined) {
      if (typeof source.discoverySha256 !== 'string' || !/^[a-f0-9]{64}$/.test(source.discoverySha256)
        || !Number.isSafeInteger(source.discoverySize) || Number(source.discoverySize) <= 0) {
        throw new Error(`来源 ${id} 的工作簿发现哈希绑定无效`);
      }
      if (source.discoverySha256 !== original.sha256 || Number(source.discoverySize) !== original.size) {
        throw new Error(`来源 ${id} 在确认识别结果后已变化，请重新发现并确认映射`);
      }
    }
    const previous = previousSources.get(id);
    const previousProvenance = previous?.provenance && typeof previous.provenance === 'object' && !Array.isArray(previous.provenance)
      ? record(previous.provenance) : undefined;
    if (previousProvenance && typeof previousProvenance.originalPath === 'string') {
      const previousOriginal = await resolveSelectedFile(previousProvenance.originalPath);
      if (previousOriginal.path === sourcePath) {
        if (previousProvenance.sha256 === original.sha256 && previousProvenance.size === original.size) {
          const snapshot = await resolveExisting(rootContextValue, text(previousProvenance.snapshotPath, '历史来源快照'), 'file');
          const frozen = await hashFile(rootContextValue, snapshot.path, MAX_BYTES, execution.signal);
          if (frozen.sha256 !== original.sha256 || frozen.size !== original.size) {
            throw new Error('历史冻结来源快照与当前原件不一致，拒绝沿用');
          }
          output.push({
            ...source, path: sourcePath, name,
            provenance: {
              originalPath: sourcePath, snapshotPath: snapshot.path,
              size: frozen.size, sha256: frozen.sha256,
            },
          });
          continue;
        }
      }
    }
    const destination = path.join(root, 'requests', requestId, 'snapshots', `${id}${path.extname(sourcePath).toLowerCase()}`);
    let digest = await existingDigest(rootContextValue, destination, execution.signal);
    if (digest) {
      if (digest.sha256 !== original.sha256 || digest.size !== original.size) throw new Error('同名来源快照与原件不一致，拒绝覆盖');
    } else digest = await freezeSourceFile({ root, sourceRoot: path.dirname(sourcePath), path: sourcePath, destination, signal: execution.signal });
    output.push({
      ...source, path: sourcePath, name,
      provenance: { originalPath: sourcePath, snapshotPath: digest.path, size: digest.size, sha256: digest.sha256 },
    });
  }
  return { ...request, sources: output };
}

interface VerifiedPackResource {
  ruleSetId: string;
  relativePath: string;
  size: number;
  sha256: string;
  content: unknown;
}

async function readVerifiedPackResource(
  ruleSetIdInput: unknown,
  relativePathInput: unknown,
  context: CapabilityExecutionContext,
  execution: AdapterExecution,
  options: PackCapabilityAdapterOptions,
  settings: { requireJson?: boolean; expectedSha256?: string } = {},
): Promise<VerifiedPackResource> {
  throwIfAborted(execution.signal);
  const ruleSetId = safeId(text(ruleSetIdInput, 'ruleSetId'));
  const relativePath = assertSafeRelativePath(text(relativePathInput, '资源相对路径'));
  if (!options.readReleaseFile) throw new Error('宿主未提供已验证职业包资源读取器');
  // The reader, not capability input, binds these bytes to this exact signed release.
  const supplied = await options.readReleaseFile(context.origin, relativePath);
  throwIfAborted(execution.signal);
  if (!(supplied instanceof Uint8Array)) throw new Error('宿主资源读取器必须返回字节内容');
  const bytes = Buffer.from(supplied);
  if (bytes.length > MAX_RESOURCE_BYTES) throw new Error(`职业包资源超过 ${MAX_RESOURCE_BYTES} 字节限制`);
  const sha256 = sha256Bytes(bytes);
  if (settings.expectedSha256 !== undefined && sha256 !== settings.expectedSha256) {
    throw new Error('签名规则资源的字节 SHA-256 与交付描述符不一致');
  }
  let decoded: string;
  try {
    decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new Error('职业包资源必须是有效 UTF-8 文本');
  }
  let content: unknown = decoded;
  if (settings.requireJson || path.extname(relativePath).toLowerCase() === '.json') {
    try { content = JSON.parse(decoded); }
    catch { throw new Error('职业包 JSON 资源格式无效'); }
    if (!content || typeof content !== 'object' || Array.isArray(content)
      || (content as Json).ruleSetId !== ruleSetId) {
      throw new Error('资源 ruleSetId 与显式请求不一致');
    }
  }
  throwIfAborted(execution.signal);
  return { ruleSetId, relativePath, size: bytes.length, sha256, content };
}

function isFinalResourceRequest(request: Json): boolean {
  const delivery = request.delivery && typeof request.delivery === 'object' && !Array.isArray(request.delivery)
    ? record(request.delivery) : undefined;
  const mode = request.mode ?? delivery?.mode;
  if (mode === 'draft') return false;
  // Missing/ambiguous mode remains final-only; a test resource cannot use omission as a downgrade.
  return true;
}

function isExplicitTestRuleResource(content: unknown): boolean {
  return isRecordResource(content) && (content.synthetic === true || content.testOnly === true || hasExplicitTestRuleMarker(content));
}

function isRecordResource(value: unknown): value is Json {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function executionUsesTestRuleResource(execution: AdapterExecution): boolean {
  return Object.values(execution.stepOutputs).some((step) => {
    const output = step?.output;
    if (!isRecordResource(output)) return false;
    if (output.resourceDisposition === 'test-only') return true;
    return isRecordResource(output.resource) && isExplicitTestRuleResource(output.resource.content);
  });
}

async function packResourceRead(
  input: unknown,
  context: CapabilityExecutionContext,
  execution: AdapterExecution,
  options: PackCapabilityAdapterOptions,
) {
  const request = record(input);
  if (request.production !== undefined && typeof request.production !== 'boolean') {
    throw new Error('production 必须是布尔值');
  }
  const hasBasis = request.ruleResourceBasis !== undefined;
  const hasLegacySelectors = request.ruleSetId !== undefined || request.relativePath !== undefined;
  if (hasBasis && hasLegacySelectors) throw new Error('聚合规则 basis 与顶层资源选择器不得混用');
  if (hasBasis) {
    const basis = record(request.ruleResourceBasis);
    if (basis.kind === 'legacy-unclassified' || basis.kind === 'rule-free-deterministic') return request;
    if (!isProfessionalPackRuleBasis(basis) || basis.kind !== 'signed-rule-resources') {
      throw new Error('签名聚合规则 basis 结构或 asOf 无效');
    }
    if (basis.resources.length !== 1) throw new Error('交付前资源读取要求恰好一个聚合签名资源');
    const descriptor = basis.resources[0]!;
    const resource = await readVerifiedPackResource(
      descriptor.ruleSetId,
      descriptor.relativePath,
      context,
      execution,
      options,
      { requireJson: true, expectedSha256: descriptor.sha256 },
    );
    const finalRequest = isFinalResourceRequest(request);
    const production = isProductionRuleSet(resource.content);
    if (finalRequest && !production) {
      throw new Error('生产执行只接受已核验、非 synthetic、非 testOnly 且元数据完整的规则');
    }
    if (production && isProductionRuleSet(resource.content)) {
      assertRuleSetEffectiveAt(resource.content, basis.asOf);
    }
    const resourceDisposition = production ? 'production' : isExplicitTestRuleResource(resource.content) ? 'test-only' : 'unverified';
    throwIfAborted(execution.signal);
    return { ...request, resource, resourceDisposition };
  }
  if (!hasLegacySelectors) return request;
  const production = request.production === true;
  const resource = await readVerifiedPackResource(
    request.ruleSetId,
    request.relativePath,
    context,
    execution,
    options,
    { requireJson: production },
  );
  if (production) {
    if (!isProductionRuleSet(resource.content)) {
      throw new Error('生产执行只接受已核验、非 synthetic、非 testOnly 且元数据完整的规则');
    }
    assertRuleSetEffectiveAt(resource.content, text(request.asOf, '生产规则 asOf'));
  }
  throwIfAborted(execution.signal);
  return { ...request, resource };
}

/**
 * Read-only intake discovery. It returns sheet names, bounded ranges and the
 * first non-empty row only; business rows never leave the host through this
 * proposal capability. The digest binds later human confirmation to these bytes.
 */
async function workbookDiscover(input: unknown, context: CapabilityExecutionContext, execution: AdapterExecution) {
  const request = record(input);
  const requestId = safeId(text(request.requestId, 'requestId'));
  const sources = array<Json>(request.sources).map(record);
  if (!sources.length || sources.length > 64) throw new Error('工作簿发现每次需要 1–64 份授权文件');
  const files: Json[] = [];
  const sourceIds = new Set<string>();
  let discoveredSheets = 0;
  for (const source of sources) {
    throwIfAborted(execution.signal);
    const id = safeId(text(source.id, '来源 ID'));
    if (sourceIds.has(id)) throw new Error(`工作簿发现来源 ID 重复：${id}`);
    sourceIds.add(id);
    const sourcePath = await authorizedSource(context.grant, text(source.path, '来源路径'));
    if (!/\.(?:xlsx|csv)$/i.test(sourcePath)) throw new Error('工作簿发现只支持 XLSX/CSV');
    const sourceRoot = await rootContext(path.dirname(sourcePath));
    const before = await hashFile(sourceRoot, sourcePath, MAX_BYTES, execution.signal);
    const workbook = await readWorkbook(sourcePath, { signal: execution.signal });
    const after = await hashFile(sourceRoot, sourcePath, MAX_BYTES, execution.signal);
    if (before.sha256 !== after.sha256 || before.size !== after.size) {
      throw new Error(`工作簿 ${path.basename(sourcePath)} 在发现过程中发生变化，请重新选择`);
    }
    if (workbook.worksheets.length > 64) throw new Error(`工作簿 ${path.basename(sourcePath)} 超过 64 个工作表`);
    discoveredSheets += workbook.worksheets.length;
    if (discoveredSheets > 256) throw new Error('单批工作簿发现最多 256 个 Sheet');
    const warnings = new Set<string>();
    const sheets = workbook.worksheets.map((sheet) => {
      if (sheet.columnCount > MAX_DATA_COLS) throw new Error(`工作表 ${sheet.name} 超过 ${MAX_DATA_COLS} 列`);
      let headerRow = 0;
      let headers: string[] = [];
      let firstNonEmpty: { row: number; headers: string[] } | undefined;
      for (let rowNumber = 1; rowNumber <= Math.min(sheet.rowCount, 20); rowNumber += 1) {
        const values = Array.from({ length: sheet.columnCount }, (_, index) => {
          const cell = sheet.getCell(rowNumber, index + 1);
          if (cell.formula) return '';
          return scalarCell(cell, warnings);
        });
        const rowHeaders = values.map((value) => value === null ? '' : String(value));
        const nonEmpty = rowHeaders.filter((value) => value.trim()).length;
        if (nonEmpty && !firstNonEmpty) firstNonEmpty = { row: rowNumber, headers: rowHeaders };
        // A one-cell document title is not a tabular header. Prefer the first
        // multi-cell row, while retaining one-column CSVs through the fallback.
        if (nonEmpty >= 2) {
          headerRow = rowNumber;
          headers = rowHeaders;
          break;
        }
      }
      if (!headerRow && firstNonEmpty) {
        headerRow = firstNonEmpty.row;
        headers = firstNonEmpty.headers;
      }
      if (headerRow && sheet.rowCount - headerRow > MAX_DATA_ROWS) {
        throw new Error(`工作表 ${sheet.name} 超过 ${MAX_DATA_ROWS} 条数据行，请拆分后重试`);
      }
      const lastColumn = columnName(Math.max(1, sheet.columnCount));
      return {
        name: sheet.name,
        range: headerRow ? `A${headerRow}:${lastColumn}${Math.max(headerRow, sheet.rowCount)}` : 'A1:A1',
        headerRow,
        headers,
      };
    });
    files.push({
      id, path: sourcePath, name: path.basename(sourcePath), size: after.size, sha256: after.sha256,
      sheets, ...(warnings.size ? { warnings: [...warnings].sort() } : {}),
    });
  }
  return { requestId, files };
}

async function tablePreview(input: unknown, context: CapabilityExecutionContext) {
  const request = record(input);
  const root = outputRoot(context);
  const rootContextValue = await rootContext(root);
  const sources = [];
  for (const item of array<Json>(request.sources)) {
    const source = record(item);
    const provenance = record(source.provenance);
    const snapshotPath = text(provenance.snapshotPath, '来源快照');
    const expectedSha256 = text(provenance.sha256, '来源快照 SHA-256');
    const expectedSize = Number(provenance.size);
    if (!/^[a-f0-9]{64}$/.test(expectedSha256) || !Number.isSafeInteger(expectedSize) || expectedSize < 0) {
      throw new Error('来源快照的 SHA-256 或大小无效');
    }
    const actual = await hashFile(rootContextValue, snapshotPath, MAX_BYTES);
    if (actual.sha256 !== expectedSha256 || actual.size !== expectedSize) {
      throw new Error('来源快照内容与 source.read 冻结哈希不一致，已阻止表格预览');
    }
    const result = await readStrictTable({
      root,
      path: snapshotPath,
      ...(source.sheet ? { sheet: text(source.sheet, 'sheet') } : {}),
      ...(source.range ? { range: text(source.range, 'range') } : {}),
    });
    if (result.table.truncated) throw new Error('表格被截断，不能作为权威对账来源');
    sources.push({ ...source, table: result.table });
  }
  return { ...request, sources };
}

function workbookCell(value: unknown): string | number | boolean | null {
  if (value === undefined) return null;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' || value === null) return value;
  throw new Error('工作簿单元格必须是字符串、数字、布尔或空值');
}

function workbookDisplayWidth(value: unknown): number {
  const text = String(value ?? '');
  return [...text].reduce((width, character) => width + (character.charCodeAt(0) > 0xff ? 2 : 1), 0);
}

async function workbookCreate(input: unknown, context: CapabilityExecutionContext, execution: AdapterExecution) {
  const spec = record(input);
  const root = outputRoot(context);
  const directory = path.join(root, 'requests', safeId(execution.executionId), 'artifacts');
  const relativePath = text(spec.name, '工作簿名称');
  if (path.extname(relativePath).toLowerCase() !== '.xlsx') throw new Error('工作簿输出必须是 XLSX');
  const operation = await beginIdempotentArtifact(root, directory, relativePath, spec, execution);
  if (operation.existing) {
    return { artifact: { ...operation.existing, name: path.basename(operation.existing.path), kind: 'workbook' } };
  }
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'MyAgent';
  workbook.created = new Date(0);
  workbook.modified = new Date(0);
  for (const rawSheet of array<Json>(spec.sheets)) {
    const sheetSpec = record(rawSheet);
    const sheet = workbook.addWorksheet(text(sheetSpec.name, '工作表名称').slice(0, 31));
    const columns = array(sheetSpec.columns).map((value) => text(value, '列名'));
    const textColumns = new Set(array<number>(sheetSpec.stringAmountColumns));
    const rows = array<unknown[]>(sheetSpec.rows).map((rawRow) => {
      const values = rawRow.map((value, index) => textColumns.has(index) && value !== null && value !== undefined ? String(value) : workbookCell(value));
      if (values.length !== columns.length) throw new Error('工作簿行列数量不一致');
      return values;
    });
    sheet.addRow(columns);
    for (const values of rows) sheet.addRow(values);
    const widths = columns.map((column, index) => Math.min(42, Math.max(12,
      rows.reduce((width, row) => Math.max(width, workbookDisplayWidth(row[index])), workbookDisplayWidth(column)) + 2,
    )));
    const totalWidth = widths.reduce((total, width) => total + width, 0);
    const fitToWidth = columns.length > 12 ? Math.max(1, Math.ceil(totalWidth / 110)) : 1;
    sheet.views = [{ state: 'frozen', ySplit: 1 }];
    sheet.pageSetup = {
      orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth, fitToHeight: 0,
      printTitlesRow: '1:1', ...(fitToWidth > 1 ? { printTitlesColumn: 'A:A' } : {}),
      horizontalCentered: true, showGridLines: false,
      margins: { left: 0.25, right: 0.25, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 },
    };
    sheet.columns.forEach((column, index) => { column.width = widths[index]; });
    sheet.eachRow((row, rowNumber) => row.eachCell({ includeEmpty: true }, (cell) => {
      cell.alignment = { vertical: 'top', wrapText: true };
      cell.font = { name: 'PingFang SC', size: 10, bold: rowNumber === 1 };
    }));
  }
  if (!workbook.worksheets.length) throw new Error('工作簿至少需要一个工作表');
  throwIfAborted(execution.signal);
  const bytes = Buffer.from(await workbook.xlsx.writeBuffer());
  const artifact = await writeExclusiveBuffer(operation.context, operation.target, bytes, MAX_BYTES, execution.signal, IDEMPOTENT_WRITE);
  await operation.finish();
  return { artifact: { ...artifact, type: generatedArtifactType(artifact.path), name: path.basename(artifact.path), kind: 'workbook' } };
}

async function readImage(context: RootContext, filePath: string): Promise<MarkdownSourceImage & { mimeType: string; sha256: string; byteLength: number }> {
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

async function materialFreeze(input: unknown, context: CapabilityExecutionContext, execution: AdapterExecution) {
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

async function imageMetadata(input: unknown, context: CapabilityExecutionContext) {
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

async function renderMarkdown(root: string, directory: string, name: string, format: 'docx' | 'pdf', content: string, images: MarkdownSourceImage[]) {
  const context = await rootContext(root);
  const target = await newRelativeFile(context, directory, name, undefined, true);
  if (format === 'docx') {
    const bytes = await plainMarkdownToDocxBuffer(content, { images });
    return writeExclusiveBuffer(context, target, bytes, MAX_BYTES, undefined, IDEMPOTENT_WRITE);
  }
  const { documentBuffer } = await import('../ipc/documents');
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

function generatedArtifactType(filePath: string): string {
  switch (path.extname(filePath).toLowerCase()) {
    case '.docx': return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    case '.pdf': return 'application/pdf';
    case '.xlsx': return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    case '.csv': return 'text/csv';
    case '.json': return 'application/json';
    case '.md': return 'text/markdown';
    default: return 'text/plain';
  }
}

async function documentCreate(input: unknown, context: CapabilityExecutionContext, execution: AdapterExecution) {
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

function artifactFromSteps(execution: AdapterExecution, stepId: string): Json {
  const step = execution.stepOutputs[stepId];
  const artifact = record(record(step?.output).artifact);
  return artifact;
}

const DELIVERY_METADATA_FIELDS = ['classification', 'mode', 'testDraft', 'readyForFinalDelivery', 'ruleBasis'] as const;

function deliveryFields(classification: ProfessionalPackDeliveryClassification): Json {
  return {
    mode: classification.mode,
    testDraft: classification.testDraft,
    readyForFinalDelivery: classification.readyForFinalDelivery,
    ruleBasis: classification.ruleBasis,
  };
}

function classifyArchiveManifest(content: Json): {
  content: Json;
  classification: ProfessionalPackDeliveryClassification;
} {
  const classification = resolveProfessionalPackDeliveryClassification(content);
  assertProfessionalPackFinalReview(classification, content);
  return {
    classification,
    content: { ...content, ...deliveryFields(classification), classification },
  };
}

function sameClassification(left: ProfessionalPackDeliveryClassification, right: ProfessionalPackDeliveryClassification): boolean {
  return canonicalJson(left) === canonicalJson(right);
}

async function assertFinalDeliveryBackstop(
  classification: ProfessionalPackDeliveryClassification,
  context: CapabilityExecutionContext,
  execution: AdapterExecution,
  options: PackCapabilityAdapterOptions,
): Promise<void> {
  if (classification.mode !== 'final') return;
  const basis = classification.ruleBasis;
  // Resolution has already rejected testDraft/unready/legacy finals. A declared
  // rule-free deterministic product needs no fabricated rule resource.
  if (basis.kind === 'rule-free-deterministic') return;
  if (basis.kind === 'no-cross-border-rule-required') {
    if (context.origin.packId !== 'compliance-cn') {
      throw new Error('无跨境路线 final 依据只允许用于合规包的当前派生评估');
    }
    return;
  }
  if (basis.kind !== 'signed-rule-resources' || !basis.resources.length) {
    throw new Error('最终交付缺少有效的签名规则资源或显式无规则确定性依据');
  }
  for (const descriptor of basis.resources) {
    const resource = await readVerifiedPackResource(
      descriptor.ruleSetId,
      descriptor.relativePath,
      context,
      execution,
      options,
      { requireJson: true, expectedSha256: descriptor.sha256 },
    );
    if (!isProductionRuleSet(resource.content)) {
      throw new Error('最终交付规则必须为已核验、非 synthetic、非 testOnly 的生产规则');
    }
    assertRuleSetEffectiveAt(resource.content, basis.asOf);
  }
  throwIfAborted(execution.signal);
}

async function archiveCreate(
  input: unknown,
  context: CapabilityExecutionContext,
  execution: AdapterExecution,
  options: PackCapabilityAdapterOptions,
) {
  throwIfAborted(execution.signal);
  const plan = record(input);
  const root = outputRoot(context);
  const contextRoot = await rootContext(root);
  const staging = path.join(root, 'requests', safeId(execution.executionId), 'delivery');
  const entries = array<Json>(plan.entries).map(record);
  const files: Array<{ path: string; sourcePath: string; sha256?: string }> = [];
  const artifacts: Json[] = [];
  const manifestArtifacts: Json[] = [];
  const frozenSources: Json[] = [];

  // Newer packs may declare their manifest as an inline-json entry. The host
  // replaces that planned descriptor instead of creating a duplicate ZIP entry.
  let inlineManifestIndex = -1;
  if (plan.manifest === undefined) {
    inlineManifestIndex = entries.findIndex((entry) => entry.kind === 'inline-json' && entry.name === 'manifest.json');
  }
  const manifest = plan.manifest !== undefined
    ? record(plan.manifest)
    : inlineManifestIndex >= 0
      ? { name: 'manifest.json', content: entries[inlineManifestIndex].content }
      : { name: 'manifest.json', content: { schemaVersion: 1 } };
  const classified = classifyArchiveManifest(record(manifest.content));
  assertProfessionalPackFinalReview(classified.classification, plan);
  if (executionUsesTestRuleResource(execution)
    && (classified.classification.mode !== 'draft' || classified.classification.testDraft !== true
      || !text(plan.name, '归档名称').includes('TEST-ONLY'))) {
    throw new Error('测试规则只能生成 testDraft=true 且名称明确标识 TEST-ONLY 的草稿');
  }

  for (let index = 0; index < entries.length; index += 1) {
    throwIfAborted(execution.signal);
    if (index === inlineManifestIndex) continue;
    const entry = entries[index];
    const name = text(entry.name, '归档文件名');
    if (entry.kind === 'artifact-step') {
      const artifact = artifactFromSteps(execution, text(entry.stepId, '成果步骤'));
      const target = await newRelativeFile(contextRoot, staging, name, execution.signal, true);
      const copied = await copyExclusive(contextRoot, text(artifact.path, '成果路径'), target, execution.signal);
      files.push({ path: name, sourcePath: copied.path, sha256: copied.sha256 });
      artifacts.push({ name, kind: entry.kind, ...copied });
      manifestArtifacts.push({ name, kind: entry.kind, size: copied.size, sha256: copied.sha256 });
    } else if (entry.kind === 'inline-json') {
      const written = await writeJson(contextRoot, staging, name, entry.content, execution.signal);
      files.push({ path: name, sourcePath: written.path, sha256: written.sha256 });
      artifacts.push({ name, kind: entry.kind, ...written });
      manifestArtifacts.push({ name, kind: entry.kind, size: written.size, sha256: written.sha256 });
    } else if (entry.kind === 'frozen-source') {
      const sourceId = safeId(text(entry.sourceId, '冻结来源 ID'));
      const sourceStep = record(execution.stepOutputs[text(entry.stepId, '冻结来源步骤')]?.output);
      const source = array<Json>(sourceStep.sources).map(record).find((candidate) => candidate.id === sourceId);
      if (!source) throw new Error('冻结来源条目没有对应的宿主 source.read 回执');
      const provenance = record(source.provenance);
      const originalInput = text(provenance.originalPath, '冻结来源原始路径');
      if (text(source.path, '来源路径') !== originalInput) throw new Error('冻结来源回执的原始路径不一致');
      const sourceGrant = options.getSourceGrant
        ? await options.getSourceGrant(context.origin, 'source.read', execution.sourceGrantIds)
        : context.grant;
      if (!sourceGrant) throw new Error('冻结来源缺少 source.read 任务授权');
      const originalPath = await authorizedSource(sourceGrant, originalInput);
      const snapshot = await resolveExisting(contextRoot, text(provenance.snapshotPath, '冻结来源快照'), 'file');
      const verified = await hashFile(contextRoot, snapshot.path, MAX_BYTES, execution.signal);
      if (verified.sha256 !== text(provenance.sha256, '冻结来源哈希')
        || !Number.isSafeInteger(provenance.size) || verified.size !== provenance.size) {
        throw new Error('冻结来源快照的大小或哈希已变化');
      }
      const target = await newRelativeFile(contextRoot, staging, name, execution.signal, true);
      const copied = await copyExclusive(contextRoot, snapshot.path, target, execution.signal);
      if (copied.sha256 !== verified.sha256 || copied.size !== verified.size) throw new Error('冻结来源归档副本验证失败');
      files.push({ path: name, sourcePath: copied.path, sha256: verified.sha256 });
      artifacts.push({ name, kind: entry.kind, sourceId, ...copied });
      manifestArtifacts.push({ name, kind: entry.kind, sourceId, size: copied.size, sha256: copied.sha256 });
      frozenSources.push({
        sourceId, name: typeof source.name === 'string' && source.name ? source.name : path.basename(originalPath),
        originalPath, archivePath: name, size: verified.size, sha256: verified.sha256,
      });
    } else throw new Error('不支持的归档条目类型');
  }
  const manifestContent = {
    ...classified.content,
    artifacts: manifestArtifacts,
    ...(frozenSources.length ? { frozenSources } : {}),
  };
  const manifestName = text(manifest.name, 'manifest 名称');
  const manifestFile = await writeJson(contextRoot, staging, manifestName, manifestContent, execution.signal);
  files.push({ path: manifestName, sourcePath: manifestFile.path, sha256: manifestFile.sha256 });
  const archiveTarget = await newRelativeFile(contextRoot, staging, text(plan.name, 'ZIP 名称'), execution.signal, true);
  const archive = await createZipWithinRoot(contextRoot, archiveTarget, files, execution.signal, IDEMPOTENT_WRITE);
  return {
    archive: { ...archive, name: path.basename(archive.path), kind: 'archive' },
    artifacts,
    manifest: manifestContent,
    staging,
    ...deliveryFields(classified.classification),
    classification: classified.classification,
  };
}

async function renderIpDocuments(input: unknown, context: CapabilityExecutionContext, execution: AdapterExecution) {
  const model = record(input);
  // Reject an explicitly blocked final before rendering creates its first directory.
  classifyArchiveManifest(model);
  const root = outputRoot(context);
  const rootContextValue = await rootContext(root);
  const directory = path.join(root, 'requests', safeId(execution.executionId), 'delivery');
  const frozenFromSteps = Object.values(execution.stepOutputs).flatMap((step) => {
    const output = step.output;
    return output && typeof output === 'object' && Array.isArray((output as Json).frozenMaterials) ? [(output as Json).frozenMaterials] : [];
  });
  const frozenMaterials = array<Json>(model.frozenMaterials ?? frozenFromSteps[0] ?? []);
  const materials = frozenMaterials.map(record);
  const images: MarkdownSourceImage[] = [];
  for (const sourceId of array<string>(model.imageSourceIds)) {
    const material = materials.find((item) => item.sourceId === sourceId);
    if (!material) throw new Error(`缺少图样来源 ${sourceId}`);
    images.push(await readImage(rootContextValue, text(material.path, '图样路径')));
  }
  const report = record(model.report);
  const artifacts: Json[] = [];
  for (const raw of array<Json>(model.artifacts)) {
    const planned = record(raw);
    const relativePath = text(planned.relativePath, '成果路径');
    let digest;
    if (planned.kind === 'json') digest = await writeJson(rootContextValue, directory, relativePath, planned.model);
    else if (planned.kind === 'markdown') {
      const target = await newRelativeFile(rootContextValue, directory, relativePath, undefined, true);
      digest = await writeExclusiveBuffer(rootContextValue, target, Buffer.from(text(planned.model, 'Markdown 内容'), 'utf8'), MAX_BYTES, undefined, IDEMPOTENT_WRITE);
    } else if (planned.kind === 'docx' || planned.kind === 'pdf') {
      digest = await renderMarkdown(root, directory, relativePath, planned.kind, text(report.content, '报告内容'), images);
    } else throw new Error('不支持的知识产权成果类型');
    artifacts.push({ ...planned, ...digest });
  }
  return { documentModel: model, frozenMaterials: materials, artifacts };
}

async function ipArchiveCreate(input: unknown, context: CapabilityExecutionContext, execution: AdapterExecution) {
  const rendered = record(input);
  const root = outputRoot(context);
  const rootContextValue = await rootContext(root);
  const staging = path.join(root, 'requests', safeId(execution.executionId), 'delivery');
  const artifacts = array<Json>(rendered.artifacts).map(record);
  const materials = array<Json>(rendered.frozenMaterials).map(record);
  const model = record(rendered.documentModel);
  const declaredDelivery = Object.fromEntries(DELIVERY_METADATA_FIELDS
    .filter((field) => Object.prototype.hasOwnProperty.call(model, field))
    .map((field) => [field, model[field]]));
  const classified = classifyArchiveManifest({
    schemaVersion: 1, kind: model.kind, revision: model.revision, generationId: model.generationId,
    sourceIds: materials.map((item) => item.sourceId), artifacts: [...artifacts, ...materials],
    warnings: record(model.qa).warnings, issues: record(model.qa).issues,
    disclaimer: model.disclaimer,
    ...declaredDelivery,
  });
  assertProfessionalPackFinalReview(classified.classification, model);
  const files: Array<{ path: string; sourcePath: string }> = [];
  for (const artifact of artifacts) files.push({ path: text(artifact.relativePath, '成果相对路径'), sourcePath: text(artifact.path, '成果路径') });
  for (const material of materials) {
    const copied = await copyExclusive(rootContextValue, text(material.path, '冻结材料'), path.join(staging, text(material.relativePath, '材料相对路径')));
    material.path = copied.path;
    material.size = copied.size;
    material.sha256 = copied.sha256;
    files.push({ path: text(material.relativePath, '材料相对路径'), sourcePath: copied.path });
  }
  const manifest = classified.content;
  const manifestFile = await writeJson(rootContextValue, staging, 'manifest.json', manifest);
  files.push({ path: 'manifest.json', sourcePath: manifestFile.path });
  const archive = await createZipWithinRoot(rootContextValue, path.join(staging, 'ip-cn-delivery.zip'), files);
  return {
    ...rendered,
    manifest,
    archive: { ...archive, relativePath: 'ip-cn-delivery.zip' },
    staging,
    ...deliveryFields(classified.classification),
    classification: classified.classification,
  };
}

function fileArtifactKind(filePath: string): ProfessionalPackPublishReceipt['artifacts'][number]['kind'] {
  const name = path.basename(filePath);
  const extension = path.extname(name).toLowerCase();
  if (extension === '.xlsx') return 'workbook';
  if (extension === '.zip') return 'archive';
  if (name === 'run.json') return 'run';
  if (name === 'manifest.json') return 'manifest';
  if (extension === '.docx' || extension === '.md' || extension === '.markdown') return 'explanation';
  if (extension === '.pdf') return 'document';
  return 'other';
}

type PublicationBinding = Omit<ProfessionalPackPublicationContext, 'artifacts'>;

function publicationPlanDigest(value: Json, manifest: Json, generationId: string): string {
  const digestDescriptor = (candidate: unknown): unknown => {
    const item = record(candidate);
    return {
      ...(typeof item.name === 'string' ? { name: item.name } : {}),
      ...(typeof item.relativePath === 'string' ? { relativePath: item.relativePath } : {}),
      ...(typeof item.kind === 'string' ? { kind: item.kind } : {}),
      ...(Number.isSafeInteger(item.size) ? { size: item.size } : {}),
      ...(typeof item.sha256 === 'string' ? { sha256: item.sha256 } : {}),
    };
  };
  return sha256Bytes(Buffer.from(canonicalJson({
    generationId,
    manifest,
    ...(value.archive !== undefined ? { archive: digestDescriptor(value.archive) } : {}),
    artifacts: array(value.artifacts).map(digestDescriptor),
  }), 'utf8'));
}

async function reservePublicationBinding(
  contextRoot: RootContext,
  root: string,
  binding: PublicationBinding,
  signal?: AbortSignal,
): Promise<void> {
  const directory = path.join(root, 'publication-contexts');
  const name = `${safeId(binding.generationId)}.json`;
  const expected = { schemaVersion: 1, ...binding };
  const target = path.join(directory, name);
  try {
    await fs.lstat(target);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      await writeJson(contextRoot, directory, name, expected, signal);
      return;
    }
    throw error;
  }
  const existing = await resolveExisting(contextRoot, target, 'file');
  const parsed: unknown = JSON.parse(await fs.readFile(existing.path, 'utf8'));
  if (canonicalJson(parsed) !== canonicalJson(expected)) {
    throw new PackCapabilityError('ALREADY_EXISTS', 'generation 已绑定其他任务、execution、origin、scope 或发布计划');
  }
}

async function publishArtifacts(
  input: unknown,
  context: CapabilityExecutionContext,
  execution: AdapterExecution,
  options: PackCapabilityAdapterOptions,
): Promise<ProfessionalPackPublishReceipt> {
  throwIfAborted(execution.signal);
  const value = record(input);
  const manifest = value.manifest === undefined ? {} : record(value.manifest);
  const classification = resolveProfessionalPackDeliveryClassification(manifest);
  assertProfessionalPackFinalReview(classification, manifest);
  if (hasProfessionalPackDeliveryClassificationMetadata(value)) {
    const outer = resolveProfessionalPackDeliveryClassification(value);
    if (!sameClassification(classification, outer)) {
      throw new Error('发布输入与归档 manifest 的交付分类不一致');
    }
  }
  assertProfessionalPackFinalReview(classification, value);
  // Every final check, including signed-resource I/O, precedes published output creation.
  await assertFinalDeliveryBackstop(classification, context, execution, options);
  const root = outputRoot(context);
  const staging = text(value.staging, '发布 staging');
  const plannedGeneration = typeof manifest.generationId === 'string' ? manifest.generationId : '';
  const generationId = plannedGeneration || execution.executionId;
  const final = path.join(root, 'published', safeId(generationId));
  const binding: PublicationBinding = {
    origin: context.origin,
    taskId: execution.executionId,
    executionId: execution.declarationId,
    generationId,
    ...(execution.executionPurpose ? { purpose: execution.executionPurpose } : {}),
    scope: execution.deliveryScope ?? 'legacy-unclassified',
    planDigest: publicationPlanDigest(value, manifest, generationId),
  };
  throwIfAborted(execution.signal);
  const contextRootValue = await rootContext(root);
  await reservePublicationBinding(contextRootValue, root, binding, execution.signal);
  const published = await publishDirectoryWithinRoot(contextRootValue, staging, final, execution.signal);
  const artifacts = published.entries.map((entry) => {
    const filePath = path.join(final, ...entry.path.split('/'));
    return {
      ...entry,
      path: filePath,
      name: entry.path,
      type: fileMime(filePath),
      kind: fileArtifactKind(filePath),
    };
  });
  const archive = artifacts.find((entry) => entry.path.endsWith('.zip'));
  return {
    published: true,
    generationId,
    directory: final,
    artifacts,
    archive,
    externalSubmission: false,
    ...deliveryFields(classification),
    classification,
    publicationContext: { ...binding, artifacts },
  } as ProfessionalPackPublishReceipt;
}

const PERMISSIONS: Record<string, RolePackPermission> = {
  'source.read': 'files.read', 'table.preview': 'files.read', 'workbook.discover': 'files.read',
  'pack.resource.read': 'tools.invoke', 'document.create': 'documents.write',
  'workbook.create': 'documents.write', 'archive.create': 'files.write', 'publish.artifacts': 'files.write',
  'host.material.freeze': 'files.read', 'host.image.metadata': 'files.read', 'host.document.render': 'documents.write',
  'host.archive.create': 'files.write', 'host.output.publish': 'files.write',
};

export const PACK_CAPABILITY_ADAPTER_IDS = Object.keys(PERMISSIONS);

interface WrappedInput {
  payload: unknown;
  execution: AdapterExecution;
}

export function registerPackCapabilityAdapters(registry: HostCapabilityRegistry, options: PackCapabilityAdapterOptions = {}): void {
  for (const [capabilityId, permission] of Object.entries(PERMISSIONS)) {
    registry.register<WrappedInput, unknown>({
      capabilityId, apiVersion: '1.0.0', permission,
      validateInput: (value) => {
        const wrapped = record(value) as unknown as WrappedInput;
        if (!wrapped.execution || typeof wrapped.execution.executionId !== 'string'
          || typeof wrapped.execution.declarationId !== 'string' || !wrapped.execution.declarationId
          || typeof wrapped.execution.idempotencyKey !== 'string' || !wrapped.execution.idempotencyKey
          || wrapped.execution.idempotencyKey.length > 512) throw new Error('缺少宿主执行上下文');
        return wrapped;
      },
      execute: async (wrapped, context) => {
        const input = wrapped.payload;
        const execution = wrapped.execution;
        if (capabilityId === 'source.read') return sourceRead(input, context, execution);
        if (capabilityId === 'table.preview') return tablePreview(input, context);
        if (capabilityId === 'workbook.discover') return workbookDiscover(input, context, execution);
        if (capabilityId === 'pack.resource.read') return packResourceRead(input, context, execution, options);
        if (capabilityId === 'document.create') return documentCreate(input, context, execution);
        if (capabilityId === 'workbook.create') return workbookCreate(input, context, execution);
        if (capabilityId === 'archive.create') return archiveCreate(input, context, execution, options);
        if (capabilityId === 'host.material.freeze') return materialFreeze(input, context, execution);
        if (capabilityId === 'host.image.metadata') return imageMetadata(input, context);
        if (capabilityId === 'host.document.render') return renderIpDocuments(input, context, execution);
        if (capabilityId === 'host.archive.create') return ipArchiveCreate(input, context, execution);
        return publishArtifacts(input, context, execution, options);
      },
    });
  }
}

/** Preserves the interpreter-owned execution identity while still crossing the real capability broker. */
export class BrokeredPackCapabilityAdapter implements PackCapabilityBroker {
  constructor(private readonly broker: Pick<CapabilityBroker, 'forPack'>) {}
  async execute(invocation: PackCapabilityInvocation): Promise<unknown> {
    if (invocation.signal.aborted) throw Object.assign(new Error('职业包能力调用已取消'), { code: 'ABORTED' });
    const wrapped: WrappedInput = {
      payload: invocation.call.input,
      execution: {
        executionId: invocation.executionId,
        declarationId: invocation.declarationId,
        stepId: invocation.stepId,
        idempotencyKey: invocation.idempotencyKey,
        stepOutputs: invocation.stepOutputs,
        ...(invocation.engineCheckpoint !== undefined ? { engineCheckpoint: invocation.engineCheckpoint } : {}),
        ...(invocation.executionPurpose ? { executionPurpose: invocation.executionPurpose } : {}),
        ...(invocation.deliveryScope ? { deliveryScope: invocation.deliveryScope } : {}),
        ...(invocation.sourceGrantIds ? { sourceGrantIds: invocation.sourceGrantIds } : {}),
        signal: invocation.signal,
      },
    };
    let output: unknown;
    try {
      output = await this.broker.forPack(invocation.origin, invocation.grantIds).invoke({
        capabilityId: invocation.call.capabilityId, apiVersion: invocation.call.apiVersion, input: wrapped,
      });
    } catch (error) {
      if (invocation.signal.aborted) throw Object.assign(new Error('职业包能力调用已取消'), { code: 'ABORTED' });
      throw error;
    }
    if (invocation.signal.aborted) throw Object.assign(new Error('职业包能力调用已取消'), { code: 'ABORTED' });
    return output;
  }
}
