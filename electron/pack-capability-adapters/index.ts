import fs from 'node:fs/promises';
import path from 'node:path';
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
import type { MarkdownSourceImage } from '../utils/markdownExport';
import { freezeSourceFile } from '../pack-capabilities';
import { createZipWithinRoot } from '../pack-capabilities/zip';
import { publishDirectoryWithinRoot } from '../pack-capabilities/publish';
import { hashFile, sha256Bytes, writeExclusiveBuffer } from '../pack-capabilities/io';
import { newRelativeFile, assertSafeRelativePath, resolveExisting, type RootContext } from '../pack-capabilities/paths';
import { PackCapabilityError, throwIfAborted } from '../pack-capabilities/errors';

import {
  authorizedSource,
  copyExclusive,
  existingDigest,
  fileMime,
  IDEMPOTENT_WRITE,
  MAX_BYTES,
  MAX_RESOURCE_BYTES,
  outputRoot,
  record,
  rootContext,
  safeId,
  text,
  writeJson,
  array,
  type AdapterExecution,
  type Json,
} from './shared';
import { tablePreview, workbookCreate, workbookDiscover } from './workbooks';
import { documentCreate, imageMetadata, materialFreeze, readImage, renderMarkdown } from './documentsAndMedia';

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
