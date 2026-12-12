import fs from 'node:fs/promises';
import path from 'node:path';
import { PDFDocument } from 'pdf-lib';
import type { PackCapabilityInvocation } from '../pack-execution';
import type { CapabilityExecutionContext } from '../pack-host';
import { documentBuffer } from '../utils/documentBuffer';
import type { LegalIntakeResult } from '../../src/features/legalIntake/types';
import { fingerprintLegalIntakeResult } from '../../src/features/legalDelivery/fingerprint';
import type { LegalDeliveryArtifact, LegalDeliveryManifest, LegalDeliveryRecord } from '../../src/features/legalDelivery/types';
import { assertLegalFinalDelivery, legalDeliveryReadiness } from '../../professional-packages/lawyer-cn/src/legalDelivery/readiness';
import type { LegalIntakeResult as PackLegalIntakeResult } from '../../professional-packages/lawyer-cn/src/legalIntake/types';
import { createZipWithinRoot } from '../pack-capabilities/zip';
import { publishDirectoryWithinRoot } from '../pack-capabilities/publish';
import { hashFile, writeExclusiveBuffer } from '../pack-capabilities/io';
import { assertSafeRelativePath, newRelativeFile, resolveExisting, resolveRoot, type RootContext } from '../pack-capabilities/paths';
import { assemblePdfParts } from './pdfAssembly';

export type LegalJson = Record<string, unknown>;
export type LegalExecution = {
  executionId: string;
  declarationId: string;
  stepId?: string;
  idempotencyKey: string;
  stepOutputs: PackCapabilityInvocation['stepOutputs'];
  engineCheckpoint?: unknown;
  signal?: AbortSignal;
};

export function legalRecord(value: unknown): LegalJson {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('律师职业包宿主输入必须是对象');
  return value as LegalJson;
}

export function legalArray<T = unknown>(value: unknown): T[] {
  return Array.isArray(value) ? value as T[] : [];
}

export function legalText(value: unknown, label: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${label}不能为空`);
  return value;
}

export function legalSafeId(value: string): string {
  if (!/^[A-Za-z0-9._-]{1,128}$/.test(value)) throw new Error('任务标识无效');
  return value;
}

export function legalOutputRoot(context: CapabilityExecutionContext): string {
  if (!context.grant.outputRoot) throw new Error('律师职业包缺少宿主输出目录授权');
  return context.grant.outputRoot;
}

export function legalUnwrapReview(input: LegalJson): LegalJson {
  if (input.approved === false || input.decision === 'reject') throw new Error('人工复核已拒绝，未执行后续文件副作用');
  return input.approved === true && input.input && typeof input.input === 'object' && !Array.isArray(input.input) ? input.input as LegalJson : input;
}

export function legalMime(name: string): string {
  const ext = path.extname(name).toLowerCase();
  return ext === '.docx' ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    : ext === '.xlsx' ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      : ext === '.pdf' ? 'application/pdf' : ext === '.json' ? 'application/json'
        : ext === '.zip' ? 'application/zip' : ext === '.md' ? 'text/markdown' : 'text/plain';
}

export async function legalWriteBytes(root: string, directory: string, name: string, bytes: Uint8Array) {
  const context = await resolveRoot(root);
  const target = await newRelativeFile(context, directory, name, undefined, true);
  const digest = await writeExclusiveBuffer(context, target, bytes, 128 * 1024 * 1024, undefined, { allowSameContent: true });
  return { name: path.basename(name), path: digest.path, type: legalMime(name), size: digest.size, sha256: digest.sha256 };
}

function safeDeliveryName(value: unknown, fallback = 'artifact'): string {
  const normalized = String(value ?? '').replace(/\\/g, '/').split('/').pop() ?? '';
  const cleaned = normalized.replace(/[\x00-\x1f:]/g, '-').replace(/[.\s]+$/g, '').replace(/^\.+/, '').slice(0, 180);
  return cleaned || fallback;
}

function deliveryDescriptor(
  generationId: string,
  relativePath: string,
  kind: LegalDeliveryArtifact['kind'],
  file: { path: string; size: number; sha256: string },
): LegalDeliveryArtifact {
  return {
    id: `${generationId}:${relativePath}`,
    kind,
    relativePath,
    sha256: file.sha256,
    name: path.basename(relativePath),
    path: file.path,
    type: legalMime(relativePath),
    size: file.size,
  };
}

async function copyDeliveryArtifact(
  context: RootContext,
  staging: string,
  generationId: string,
  sourcePath: string,
  relativePath: string,
  kind: LegalDeliveryArtifact['kind'],
  expectedSha256?: unknown,
): Promise<LegalDeliveryArtifact> {
  assertSafeRelativePath(relativePath);
  const source = await resolveExisting(context, legalText(sourcePath, '交付来源路径'), 'file');
  const target = await newRelativeFile(context, staging, relativePath, undefined, true);
  try { await fs.link(source.path, target); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; }
  const [actual, original] = await Promise.all([
    hashFile(context, target, 128 * 1024 * 1024),
    hashFile(context, source.path, 128 * 1024 * 1024),
  ]);
  if (actual.size !== original.size || actual.sha256 !== original.sha256) throw new Error(`交付副本与来源不一致：${relativePath}`);
  if (typeof expectedSha256 === 'string' && /^[a-f0-9]{64}$/.test(expectedSha256) && expectedSha256 !== actual.sha256) {
    throw new Error(`交付来源哈希已变化：${relativePath}`);
  }
  return deliveryDescriptor(generationId, relativePath, kind, actual);
}

async function imagePdf(sourcePath: string): Promise<Uint8Array> {
  const bytes = await fs.readFile(sourcePath);
  const document = await PDFDocument.create();
  const extension = path.extname(sourcePath).toLowerCase();
  const image = extension === '.png' ? await document.embedPng(bytes) : await document.embedJpg(bytes);
  const page = document.addPage([595.28, 841.89]);
  const margin = 28;
  const scale = Math.min((page.getWidth() - margin * 2) / image.width, (page.getHeight() - margin * 2) / image.height, 1);
  const width = image.width * scale;
  const height = image.height * scale;
  page.drawImage(image, { x: (page.getWidth() - width) / 2, y: (page.getHeight() - height) / 2, width, height });
  return document.save();
}

function uniqueDeliveryPath(relativePath: string, used: Set<string>, index: number): string {
  if (!used.has(relativePath)) {
    used.add(relativePath);
    return relativePath;
  }
  const extension = path.extname(relativePath);
  const base = relativePath.slice(0, relativePath.length - extension.length);
  let candidate = `${base}-${index + 1}${extension}`;
  for (let suffix = index + 2; used.has(candidate); suffix += 1) candidate = `${base}-${suffix}${extension}`;
  used.add(candidate);
  return candidate;
}

export async function prepareDelivery(input: LegalJson, context: CapabilityExecutionContext, execution: LegalExecution) {
  const payload = legalUnwrapReview(input);
  const result = payload.result as LegalIntakeResult | undefined;
  if (!result?.matter || !Array.isArray(result.matter.sources) || !result.pleading) throw new Error('交付需要完整的来源案件结果');
  const actualFingerprint = fingerprintLegalIntakeResult(result);
  if ((typeof payload.expectedSourceFingerprint === 'string' && payload.expectedSourceFingerprint !== actualFingerprint)
    || (typeof payload.sourceFingerprint === 'string' && payload.sourceFingerprint !== actualFingerprint)) {
    throw new Error('来源案件已变化，请基于最新修订重新生成交付包');
  }
  const root = legalOutputRoot(context);
  const contextRoot = await resolveRoot(root);
  const staging = path.join(root, 'requests', legalSafeId(execution.executionId), 'delivery');
  const generationId = execution.executionId;
  const createdAt = Date.now();
  const artifacts: LegalDeliveryArtifact[] = [];
  const usedPaths = new Set<string>();
  const seenSourceHashes = new Set<string>();
  const sources = result.matter.sources.filter((source) => !source.duplicateOf);
  let sourceIndex = 0;
  for (const source of sources) {
    if (source.sha256 && seenSourceHashes.has(source.sha256)) continue;
    if (source.sha256) seenSourceHashes.add(source.sha256);
    const name = `${String(sourceIndex + 1).padStart(3, '0')}-${safeDeliveryName(source.name, `source-${sourceIndex + 1}${path.extname(source.path)}`)}`;
    const relativePath = uniqueDeliveryPath(`01-材料/${name}`, usedPaths, sourceIndex);
    artifacts.push(await copyDeliveryArtifact(contextRoot, staging, generationId, legalText(source.path, '原材料路径'), relativePath, 'source-material', source.sha256));
    sourceIndex += 1;
  }

  const workCandidates = [...legalArray<LegalJson>(payload.artifacts), ...legalArray<LegalJson>(result.artifacts)];
  const seenWorkPaths = new Set<string>();
  let workIndex = 0;
  for (const value of workCandidates) {
    const artifact = legalRecord(value);
    const sourcePath = legalText(artifact.path, '工作成果路径');
    const canonical = await resolveExisting(contextRoot, sourcePath, 'file');
    if (seenWorkPaths.has(canonical.realPath)) continue;
    seenWorkPaths.add(canonical.realPath);
    const relativePath = uniqueDeliveryPath(`02-成果/${safeDeliveryName(artifact.name ?? canonical.path)}`, usedPaths, workIndex);
    artifacts.push(await copyDeliveryArtifact(contextRoot, staging, generationId, canonical.path, relativePath, 'work-product', artifact.sha256));
    workIndex += 1;
  }
  const hearingCandidates = legalArray<LegalJson>(payload.hearingArtifacts);
  for (let index = 0; index < hearingCandidates.length; index += 1) {
    const artifact = legalRecord(hearingCandidates[index]);
    const relativePath = uniqueDeliveryPath(`05-开庭准备/${safeDeliveryName(artifact.name)}`, usedPaths, index);
    artifacts.push(await copyDeliveryArtifact(contextRoot, staging, generationId, legalText(artifact.path, '开庭成果路径'), relativePath, 'work-product', artifact.sha256));
  }

  const reports = payload.reports && typeof payload.reports === 'object' ? legalRecord(payload.reports) : undefined;
  const readingMarkdown = typeof reports?.matter === 'string'
    ? reports.matter
    : `# 案件材料整理阅读版\n\n${result.summary || result.matter.title}\n\n来源指纹：${actualFingerprint}`;
  const readingBytes = await documentBuffer({ format: 'pdf', content: readingMarkdown, defaultBaseName: '案件材料整理阅读版' }, execution.signal);
  const readingRelative = '03-阅读版/案件材料整理阅读版.pdf';
  const readingFile = await legalWriteBytes(root, staging, readingRelative, readingBytes);
  artifacts.push(deliveryDescriptor(generationId, readingRelative, 'reading-copy', readingFile));
  usedPaths.add(readingRelative);

  const assemblySources: Array<{ artifact: LegalDeliveryArtifact; data: Uint8Array }> = [];
  const assemblyArtifacts = [...artifacts.filter((artifact) => artifact.kind === 'reading-copy'), ...artifacts.filter((artifact) => artifact.kind !== 'reading-copy')];
  for (const artifact of assemblyArtifacts) {
    const extension = path.extname(artifact.relativePath).toLowerCase();
    if (artifact.kind === 'reading-copy' || extension === '.pdf') {
      assemblySources.push({ artifact, data: await fs.readFile(artifact.path) });
    } else if (artifact.kind === 'source-material' && ['.png', '.jpg', '.jpeg'].includes(extension)) {
      assemblySources.push({ artifact, data: await imagePdf(artifact.path) });
    }
  }
  const assembled = await assemblePdfParts(assemblySources.map((entry, index) => ({
    title: `${String(index + 1).padStart(2, '0')} ${entry.artifact.name}`,
    data: entry.data,
  })));
  const pageMap = assemblySources.map((entry, index) => ({
    ...assembled.parts[index],
    artifactId: entry.artifact.id,
    relativePath: entry.artifact.relativePath,
  }));
  for (let index = 0; index < assemblySources.length; index += 1) {
    const part = assembled.parts[index];
    Object.assign(assemblySources[index].artifact, { pageCount: part.pageCount, startPage: part.startPage, endPage: part.endPage });
  }
  const assemblyRelative = '04-汇编/材料汇编.pdf';
  const assemblyFile = await legalWriteBytes(root, staging, assemblyRelative, assembled.bytes);
  artifacts.push({ ...deliveryDescriptor(generationId, assemblyRelative, 'assembly', assemblyFile), pageCount: assembled.pageCount });
  usedPaths.add(assemblyRelative);

  const duplicateCount = result.matter.sources.length - sourceIndex;
  const checklist = [
    '# 交付清单', '', `案件：${result.matter.title}`, `版本：v${result.revision ?? 1}`, `来源指纹：${actualFingerprint}`, '',
    '## 汇编页码', ...pageMap.map((part) => `- ${part.relativePath}：第 ${part.startPage}–${part.endPage} 页，共 ${part.pageCount} 页`), '',
    '## 边界', '- 阅读版仅用于检索和合并阅读，不替代原始工作成果或证据原件。',
    `- 已排除 ${Math.max(0, duplicateCount)} 份重复原材料；审计记录仍保留在来源结果中。`,
    '- 未决复核事项不会因生成交付包而自动批准。',
  ].join('\n');
  const checklistRelative = '交付清单.md';
  const checklistFile = await legalWriteBytes(root, staging, checklistRelative, Buffer.from(checklist, 'utf8'));
  artifacts.push(deliveryDescriptor(generationId, checklistRelative, 'manifest', checklistFile));
  usedPaths.add(checklistRelative);

  const history = [...legalArray<LegalJson>(payload.deliveries), ...legalArray<LegalJson>(result.deliveries)];
  return {
    ...payload,
    result: { ...result, artifacts: workCandidates, sourceFingerprint: actualFingerprint },
    artifacts,
    staging,
    generationId,
    createdAt,
    sourceFingerprint: actualFingerprint,
    expectedSourceFingerprint: actualFingerprint,
    pageMap,
    deliveries: history.filter((item, index) => history.findIndex((candidate) => candidate.generationId === item.generationId) === index),
  };
}

function assertContinuousPageMap(pageMapValue: unknown, artifacts: LegalDeliveryArtifact[]): void {
  const pageMap = legalArray<LegalJson>(pageMapValue);
  if (!pageMap.length) throw new Error('交付缺少实际 PDF 页码 manifest');
  let nextPage = 1;
  for (const value of pageMap) {
    const part = legalRecord(value);
    if (!Number.isSafeInteger(part.startPage) || !Number.isSafeInteger(part.endPage) || !Number.isSafeInteger(part.pageCount)
      || part.startPage !== nextPage || Number(part.endPage) !== Number(part.startPage) + Number(part.pageCount) - 1
      || Number(part.pageCount) < 1 || typeof part.relativePath !== 'string') throw new Error('交付 PDF 页码不连续或无效');
    const artifact = artifacts.find((item) => item.relativePath === part.relativePath);
    if (!artifact || artifact.startPage !== part.startPage || artifact.endPage !== part.endPage || artifact.pageCount !== part.pageCount) {
      throw new Error(`交付 artifact 与页码 manifest 不一致：${part.relativePath}`);
    }
    nextPage = Number(part.endPage) + 1;
  }
  const assembly = artifacts.find((item) => item.kind === 'assembly');
  if (!assembly || assembly.pageCount !== nextPage - 1) throw new Error('交付汇编总页数与页码 manifest 不一致');
}

export async function publishDelivery(input: LegalJson, context: CapabilityExecutionContext, execution: LegalExecution) {
  const payload = legalUnwrapReview(input);
  const root = legalOutputRoot(context);
  const contextRoot = await resolveRoot(root);
  const prepared = execution.stepOutputs['delivery-prepare']?.output;
  const preparedRecord = legalRecord(prepared);
  const result = preparedRecord.result as LegalIntakeResult | undefined;
  if (!result) throw new Error('发布缺少准备阶段来源结果');
  const actualFingerprint = fingerprintLegalIntakeResult(result);
  if (actualFingerprint !== preparedRecord.sourceFingerprint || actualFingerprint !== preparedRecord.expectedSourceFingerprint) {
    throw new Error('来源案件在准备后已变化，拒绝发布交付包');
  }
  const payloadManifest = legalRecord(payload.manifest);
  if (payloadManifest.mode !== undefined && payloadManifest.mode !== 'draft' && payloadManifest.mode !== 'final') {
    throw new Error('交付 mode 必须是 draft 或 final');
  }
  const mode = (payloadManifest.mode ?? 'draft') as LegalDeliveryManifest['mode'];
  const packResult = result as unknown as PackLegalIntakeResult;
  const readiness = mode === 'final' ? assertLegalFinalDelivery(packResult) : legalDeliveryReadiness(packResult);
  const staging = legalText(preparedRecord.staging, '交付 staging');
  const artifacts: LegalDeliveryArtifact[] = [];
  for (const value of legalArray<LegalJson>(preparedRecord.artifacts)) {
    const candidate = legalRecord(value) as unknown as LegalDeliveryArtifact;
    if (!['source-material', 'work-product', 'reading-copy', 'assembly', 'manifest'].includes(candidate.kind)) throw new Error('交付 artifact kind 无效');
    const relativePath = assertSafeRelativePath(legalText(candidate.relativePath, '交付相对路径'));
    const staged = await resolveExisting(contextRoot, path.join(staging, ...relativePath.split('/')), 'file');
    const digest = await hashFile(contextRoot, staged.path, 128 * 1024 * 1024, execution.signal);
    if (candidate.sha256 !== digest.sha256 || candidate.size !== digest.size) throw new Error(`交付文件哈希复核失败：${relativePath}`);
    const { pageCount, startPage, endPage, ...candidateMetadata } = candidate;
    artifacts.push({
      ...candidateMetadata,
      ...deliveryDescriptor(execution.executionId, relativePath, candidate.kind, digest),
      ...(pageCount !== undefined ? { pageCount } : {}),
      ...(startPage !== undefined ? { startPage } : {}),
      ...(endPage !== undefined ? { endPage } : {}),
    });
  }
  assertContinuousPageMap(preparedRecord.pageMap, artifacts);
  const manifest = {
    ...payloadManifest, mode, testDraft: false as const,
    readyForFinalDelivery: readiness.readyForFinalDelivery, artifacts,
  } as LegalDeliveryManifest;
  if (manifest.schemaVersion !== 1 || typeof manifest.sourceTaskId !== 'string' || !manifest.sourceTaskId
    || typeof manifest.lineageId !== 'string' || !manifest.lineageId || !Number.isSafeInteger(manifest.revision) || manifest.revision < 1
    || !Number.isSafeInteger(manifest.createdAt) || manifest.createdAt < 0 || typeof manifest.generatorVersion !== 'string' || !manifest.generatorVersion
    || !Array.isArray(manifest.warnings) || manifest.warnings.some((warning) => typeof warning !== 'string')) throw new Error('交付 manifest 元数据无效');
  if (manifest.sourceFingerprint !== actualFingerprint || manifest.generationId !== execution.executionId) throw new Error('交付 manifest 的来源指纹或 generationId 不一致');
  const manifestFile = await legalWriteBytes(root, staging, 'manifest.json', Buffer.from(JSON.stringify(manifest, null, 2), 'utf8'));
  await createZipWithinRoot(contextRoot, path.join(staging, `delivery-${legalSafeId(execution.executionId)}.zip`), [
    ...artifacts.map((artifact) => ({ path: artifact.relativePath, sourcePath: artifact.path, sha256: artifact.sha256 })),
    { path: 'manifest.json', sourcePath: manifestFile.path, sha256: manifestFile.sha256 },
  ], execution.signal, { allowSameContent: true });
  const published = await publishDirectoryWithinRoot(contextRoot, staging, path.join(root, 'published', legalSafeId(execution.executionId)), execution.signal);
  const publishedArtifacts = published.entries.map((entry): LegalDeliveryArtifact => {
    const filePath = path.join(published.path, ...entry.path.split('/'));
    const existing = artifacts.find((artifact) => artifact.relativePath === entry.path);
    const kind: LegalDeliveryArtifact['kind'] = existing?.kind ?? (entry.path === 'manifest.json' ? 'manifest' : 'archive');
    return {
      ...(existing ?? {}),
      id: `${execution.executionId}:${entry.path}`,
      kind,
      relativePath: entry.path,
      path: filePath,
      name: path.basename(filePath),
      type: legalMime(filePath),
      size: entry.size,
      sha256: entry.sha256,
    };
  });
  const archiveInfo = publishedArtifacts.find((artifact) => artifact.kind === 'archive');
  const assemblyInfo = publishedArtifacts.find((artifact) => artifact.kind === 'assembly');
  if (!archiveInfo) throw new Error('发布结果缺少 ZIP 文件');
  const classification = {
    mode,
    testDraft: false as const,
    readyForFinalDelivery: readiness.readyForFinalDelivery,
    ruleBasis: {
      kind: 'rule-free-deterministic' as const,
      reason: '律师交付由固定来源、不可变指纹、当前人工复核和宿主文件回执形成；不自动形成法律结论或外部提交。',
    },
  };
  const deliveryRecord: LegalDeliveryRecord = {
    published: true,
    generationId: manifest.generationId,
    sourceTaskId: manifest.sourceTaskId,
    lineageId: manifest.lineageId,
    revision: manifest.revision,
    createdAt: manifest.createdAt,
    sourceFingerprint: manifest.sourceFingerprint,
    mode,
    testDraft: false,
    readyForFinalDelivery: readiness.readyForFinalDelivery,
    ...(manifest.hearingTaskId ? { hearingTaskId: manifest.hearingTaskId } : {}),
    directory: published.path,
    manifestPath: path.join(published.path, 'manifest.json'),
    archive: archiveInfo,
    ...(assemblyInfo ? { assembly: assemblyInfo } : {}),
    artifactCount: artifacts.length,
  };
  const prior = [...legalArray<LegalJson>(preparedRecord.deliveries), ...legalArray<LegalJson>(result.deliveries)];
  const deliveries = [...prior.filter((item) => item.generationId !== deliveryRecord.generationId), deliveryRecord]
    .filter((item, index, all) => all.findIndex((candidate) => candidate.generationId === item.generationId) === index);
  const updatedResult = { ...result, sourceFingerprint: actualFingerprint, deliveries };
  return {
    ...payload,
    result: updatedResult,
    manifest,
    record: deliveryRecord,
    deliveries,
    pageMap: preparedRecord.pageMap,
    published: true,
    externalSubmission: false,
    generationId: manifest.generationId,
    mode,
    testDraft: false,
    readyForFinalDelivery: readiness.readyForFinalDelivery,
    classification,
    publicationArtifacts: publishedArtifacts.map((artifact) => ({
      name: artifact.name,
      path: artifact.path,
      type: artifact.type,
      size: artifact.size,
      sha256: artifact.sha256,
      kind: artifact.relativePath.endsWith('.xlsx') ? 'workbook'
        : artifact.relativePath.endsWith('.zip') ? 'archive'
          : artifact.relativePath === 'manifest.json' ? 'manifest'
            : artifact.relativePath.endsWith('.docx') || artifact.relativePath.endsWith('.md') ? 'explanation'
              : artifact.relativePath.endsWith('.pdf') ? 'document' : 'other',
    })),
    directory: published.path,
    archive: archiveInfo,
    manifestPath: deliveryRecord.manifestPath,
    artifacts: publishedArtifacts,
  };
}
