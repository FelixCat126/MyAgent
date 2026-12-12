import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import Docxtemplater from 'docxtemplater';
import Pizzip from 'pizzip';
import { PDFDocument } from 'pdf-lib';
import type { PackCapabilityInvocation } from '../pack-execution';
import type { CapabilityExecutionContext, HostCapabilityRegistry } from '../pack-host';
import type { RolePackPermission } from '../../src/features/rolePacks/types';
import { resolveGrantedNetworkUrl, resolveSelectedFile } from '../pack-host/pathPolicy';
import { extractTextFromPath } from '../utils/documentText';
import { markdownToXlsxBuffer, plainMarkdownToDocxBuffer } from '../utils/markdownExport';
import { readSemanticDocument } from '../ipc/semanticDocument';
import { compareSemanticDocumentsInWorker } from '../ipc/documentAnalysisWorker';
import { ResearchBrowserSession } from '../ipc/researchBrowser';
import { registerEvidenceArtifactNow } from '../ipc/evidenceRepository';
import { fetchNpcAuthority } from '../utils/npcAuthority';
import type { LegalAuthority } from '../../src/features/legalPro/types';
import { verifyAuthorityText } from '../../src/features/legalPro/research';
import type { LegalIntakeResult } from '../../src/features/legalIntake/types';
import { fingerprintLegalIntakeResult } from '../../src/features/legalDelivery/fingerprint';
import type { LegalDeliveryArtifact, LegalDeliveryManifest, LegalDeliveryRecord } from '../../src/features/legalDelivery/types';
import { assertLegalFinalDelivery, legalDeliveryReadiness } from '../../professional-packages/lawyer-cn/src/legalDelivery/readiness';
import type { LegalIntakeResult as PackLegalIntakeResult } from '../../professional-packages/lawyer-cn/src/legalIntake/types';
import { freezeSourceFile } from '../pack-capabilities';
import { createZipWithinRoot } from '../pack-capabilities/zip';
import { publishDirectoryWithinRoot } from '../pack-capabilities/publish';
import { hashFile, writeExclusiveBuffer } from '../pack-capabilities/io';
import { throwIfAborted } from '../pack-capabilities/errors';
import { rootLogger } from '../utils/logger';
import { newRelativeFile, assertSafeRelativePath, resolveExisting, resolveRoot, type RootContext } from '../pack-capabilities/paths';
import { assemblePdfParts } from './pdfAssembly';
import type { ProfessionalPackOrigin } from '../../src/features/packs/types';

type Json = Record<string, unknown>;
type Execution = {
  executionId: string;
  declarationId: string;
  stepId?: string;
  idempotencyKey: string;
  stepOutputs: PackCapabilityInvocation['stepOutputs'];
  engineCheckpoint?: unknown;
  signal?: AbortSignal;
};
export type ReleaseResourceReader = (origin: ProfessionalPackOrigin, path: string) => Promise<Uint8Array>;

const PERMISSIONS: Record<string, RolePackPermission> = {
  'documents.parse': 'files.read', 'network.capture': 'network.read', 'authority.fetch': 'network.read',
  'case-library.read': 'files.read', 'case-library.write': 'files.write', 'case-library.refresh': 'network.read',
  'documents.render': 'documents.write', 'delivery.prepare': 'documents.write', 'delivery.publish': 'files.write',
  'evidence.register': 'files.write', 'runtime.tasks': 'tools.invoke', 'entitlement.check': 'tools.invoke', 'semantic.diff': 'files.read',
};
export const LEGAL_PACK_CAPABILITY_ADAPTER_IDS = Object.keys(PERMISSIONS);

function record(value: unknown): Json {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('律师职业包宿主输入必须是对象');
  return value as Json;
}
function array<T = unknown>(value: unknown): T[] { return Array.isArray(value) ? value as T[] : []; }
function text(value: unknown, label: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${label}不能为空`);
  return value;
}
function safeId(value: string): string {
  if (!/^[A-Za-z0-9._-]{1,128}$/.test(value)) throw new Error('任务标识无效');
  return value;
}
function outputRoot(context: CapabilityExecutionContext): string {
  if (!context.grant.outputRoot) throw new Error('律师职业包缺少宿主输出目录授权');
  return context.grant.outputRoot;
}
function unwrapReview(input: Json): Json {
  if (input.approved === false || input.decision === 'reject') throw new Error('人工复核已拒绝，未执行后续文件副作用');
  return input.approved === true && input.input && typeof input.input === 'object' && !Array.isArray(input.input) ? input.input as Json : input;
}
function mime(name: string): string {
  const ext = path.extname(name).toLowerCase();
  return ext === '.docx' ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    : ext === '.xlsx' ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      : ext === '.pdf' ? 'application/pdf' : ext === '.json' ? 'application/json'
        : ext === '.zip' ? 'application/zip' : ext === '.md' ? 'text/markdown' : 'text/plain';
}
async function sourceAllowed(grant: CapabilityExecutionContext['grant'], input: string): Promise<string> {
  const selected = await resolveSelectedFile(input);
  const allowed = await Promise.all((grant.sourcePaths ?? []).map((candidate) => fs.realpath(candidate).catch(() => '')));
  if (!allowed.includes(selected.path)) throw new Error('材料不属于用户本次选择的授权范围');
  return selected.path;
}
async function writeBytes(root: string, directory: string, name: string, bytes: Uint8Array) {
  const context = await resolveRoot(root);
  const target = await newRelativeFile(context, directory, name, undefined, true);
  const digest = await writeExclusiveBuffer(context, target, bytes, 128 * 1024 * 1024, undefined, { allowSameContent: true });
  return { name: path.basename(name), path: digest.path, type: mime(name), size: digest.size, sha256: digest.sha256 };
}

function deduplicateDocuments(documents: Json[]): Json[] {
  const canonical = new Map<string, Json>();
  return documents.map((document) => {
    const sha256 = typeof document.sha256 === 'string' ? document.sha256 : '';
    const original = sha256 ? canonical.get(sha256) : undefined;
    if (!original) {
      if (sha256) canonical.set(sha256, document);
      return document;
    }
    const warnings = [...array<string>(document.warnings), `内容与 ${String(original.name ?? original.id ?? '前序材料')} 完全重复，仅保留审计记录，不重复计入案件和交付`];
    return { ...document, duplicateOf: original.id, warnings: [...new Set(warnings)] };
  });
}

function requestedUrls(input: Json): string[] {
  const fromArray = array(input.urls).map((value) => typeof value === 'string' ? value : typeof value === 'object' && value && 'url' in value ? String((value as Json).url) : '');
  const fromText = typeof input.urlsText === 'string' ? input.urlsText.split(/\r?\n/) : [];
  return [...new Set([...fromArray, ...fromText].map((value) => value.trim()).filter(Boolean))];
}

function parentEnvelope(execution: Execution): Json {
  const preferred = ['task-complete', 'review-commit', 'evidence-register', 'documents-render', 'review.apply', 'intake.revise', 'intake.synthesize-verified', 'delivery-publish'];
  const entries = Object.entries(execution.stepOutputs ?? {});
  const latestFirst = [...entries].reverse();
  const selected = latestFirst.find(([id]) => preferred.includes(id))?.[1]
    ?? latestFirst.find(([, value]) => value?.output && typeof value.output === 'object')?.[1];
  if (!selected) return {};
  const output = selected.output && typeof selected.output === 'object' && !Array.isArray(selected.output) ? selected.output as Json : {};
  const checkpoint = selected.checkpoint && typeof selected.checkpoint === 'object' && !Array.isArray(selected.checkpoint) ? selected.checkpoint as Json : {};
  const engineCheckpoint = execution.engineCheckpoint && typeof execution.engineCheckpoint === 'object' && !Array.isArray(execution.engineCheckpoint)
    ? execution.engineCheckpoint as Json
    : entries.reverse().map(([, value]) => value?.checkpoint).find((value) => value && typeof value === 'object' && !Array.isArray(value)) as Json | undefined;
  const pure = Object.keys(checkpoint).length ? checkpoint : engineCheckpoint ?? {};
  const result = output.result ?? pure.result;
  const matter = result && typeof result === 'object' && !Array.isArray(result) ? record((result as Json).matter) : undefined;
  const selectedTask = output.task && typeof output.task === 'object' && !Array.isArray(output.task) ? output.task as Json : undefined;
  const pureTask = pure.task && typeof pure.task === 'object' && !Array.isArray(pure.task) ? pure.task as Json : undefined;
  const latestTask = latestFirst.map(([, value]) => (value?.output as Json | undefined)?.task).find((task) => task && typeof task === 'object' && !Array.isArray(task) && typeof (task as Json).id === 'string') as Json | undefined;
  const task = selectedTask ?? pureTask ?? latestTask;
  return {
    ...pure,
    ...output,
    ...(result !== undefined ? { result } : {}),
    ...(task ? { task } : {}),
    documents: output.documents ?? pure.documents ?? matter?.sources,
    currentOverrides: (result && typeof result === 'object' ? (result as Json).overrides : undefined) ?? pure.overrides ?? output.currentOverrides ?? pure.currentOverrides,
    verifiedAuthorities: output.verifiedAuthorities ?? pure.verifiedAuthorities ?? matter?.authorities,
    reviewDecisions: output.reviewDecisions ?? pure.reviewDecisions ?? (result && typeof result === 'object' ? (result as Json).reviewDecisions : undefined),
    deliveries: output.deliveries ?? pure.deliveries ?? (result && typeof result === 'object' ? (result as Json).deliveries : undefined),
  };
}

function runtimeTask(input: Json, context: CapabilityExecutionContext, execution: Execution) {
  if (input.approved === false || input.decision === 'reject') return { ...input, committed: false, task: { id: execution.executionId, origin: context.origin } };
  const isRevision = execution.stepId === 'base-checkpoint' || input.operation === 'revise';
  const hydrateParent = isRevision || execution.stepId === 'source-checkpoint' || input.operation === 'deliver'
    || (input.operation === 'review' && !input.decidedItemIds);
  if (!hydrateParent) {
    return { ...input, task: { id: execution.executionId, origin: context.origin } };
  }
  const parent = parentEnvelope(execution);
  const hasExplicitPleadingSource = execution.declarationId === 'pleading.fill' && input.result === undefined
    && (input.matter !== undefined || input.documents !== undefined);
  const result = hasExplicitPleadingSource ? undefined : input.result ?? parent.result;
  const resultRecord = result && typeof result === 'object' && !Array.isArray(result) ? result as Json : {};
  const matter = resultRecord.matter && typeof resultRecord.matter === 'object' && !Array.isArray(resultRecord.matter) ? resultRecord.matter as Json : {};
  const parentTask = parent.task && typeof parent.task === 'object' && !Array.isArray(parent.task) ? parent.task as Json : {};
  const sourceTaskId = input.sourceTaskId ?? parent.sourceTaskId ?? parentTask.id;
  const deliveryGeneration = input.generationId
    ?? (input.delivery && typeof input.delivery === 'object' && !Array.isArray(input.delivery)
      ? (input.delivery as Json).generationId : undefined)
    ?? parent.generationId;
  if (process.env.MYAGENT_DEBUG) {
    rootLogger.info('legal.runtime.parent', {
      stepId: execution.stepId ?? execution.declarationId,
      sourceTaskId: sourceTaskId ?? null,
      parentTaskId: typeof parentTask.id === 'string' ? parentTask.id : null,
      inputHasSourceTaskId: Object.prototype.hasOwnProperty.call(input, 'sourceTaskId'),
    });
  }
  const documents = input.documents ?? parent.documents ?? matter.sources;
  const omitInheritedPleadingDocuments = execution.declarationId === 'pleading.fill'
    && (result !== undefined || hasExplicitPleadingSource) && input.documents === undefined;
  const hydrated = {
    ...parent,
    ...input,
    ...(result !== undefined ? { result } : {}),
    ...(documents !== undefined && !omitInheritedPleadingDocuments ? { documents } : {}),
    currentOverrides: resultRecord.overrides ?? input.currentOverrides ?? parent.currentOverrides ?? [],
    verifiedAuthorities: input.verifiedAuthorities ?? parent.verifiedAuthorities ?? matter.authorities,
    reviewDecisions: input.reviewDecisions ?? parent.reviewDecisions ?? resultRecord.reviewDecisions ?? [],
    deliveries: input.deliveries ?? parent.deliveries ?? resultRecord.deliveries ?? [],
    caseIndex: input.caseIndex ?? parent.caseIndex,
    searchedAt: input.searchedAt ?? parent.searchedAt,
    revision: input.revision ?? resultRecord.revision ?? parent.revision,
    lineageId: input.lineageId ?? parent.lineageId ?? resultRecord.lineageId,
    ...(deliveryGeneration !== undefined ? { generationId: deliveryGeneration } : {}),
    task: { id: execution.executionId, origin: context.origin },
    ...(sourceTaskId !== undefined ? { sourceTaskId } : {}),
    ...(isRevision ? { revisionOfTaskId: input.revisionOfTaskId ?? sourceTaskId } : {}),
    expectedSourceFingerprint: input.expectedSourceFingerprint ?? resultRecord.sourceFingerprint ?? parent.sourceFingerprint,
  };
  if (documents === undefined || omitInheritedPleadingDocuments) delete hydrated.documents;
  if (hasExplicitPleadingSource) delete hydrated.result;
  for (const key of ['verifiedAuthorities', 'caseIndex', 'searchedAt', 'expectedSourceFingerprint'] as const) {
    if (hydrated[key] === undefined) delete hydrated[key];
  }
  return hydrated;
}

async function parseDocuments(input: Json, context: CapabilityExecutionContext, execution: Execution) {
  const root = outputRoot(context);
  const documents: Json[] = [];
  const rejectedSources: Json[] = [...array<Json>(input.rejectedSources)];
  const explicitFiles = array<Json>(input.files);
  const sideFiles = [...new Set([input.leftPath, input.rightPath]
    .filter((value): value is string => typeof value === 'string' && Boolean(value.trim())))]
    .map((filePath) => ({ path: filePath, name: path.basename(filePath), type: mime(filePath) }));
  const hasContractSides = (input.contractSide === 'left' || input.contractSide === 'right') && sideFiles.length === 2;
  const files = hasContractSides || !explicitFiles.length ? sideFiles : explicitFiles;
  for (let index = 0; index < files.length; index += 1) {
    const file = record(files[index]);
    const name = typeof file.name === 'string' && file.name ? file.name : `source-${index + 1}`;
    try {
      const originalPath = await sourceAllowed(context.grant, text(file.path, '文件路径'));
      const destination = path.join(root, 'requests', safeId(execution.executionId), 'materials', `${String(index + 1).padStart(3, '0')}-${path.basename(originalPath)}`);
      const frozen = await freezeSourceFile({ root, sourceRoot: path.dirname(originalPath), path: originalPath, destination });
      const extracted = await extractTextFromPath(frozen.path, name);
      documents.push({
        id: `${frozen.sha256.slice(0, 16)}-${index + 1}`, name, kind: 'other-document', path: frozen.path,
        mime: typeof file.type === 'string' ? file.type : mime(name), size: frozen.size, sha256: frozen.sha256,
        text: extracted.text, extractionKind: extracted.kind, truncated: extracted.truncated === true,
        warnings: [], ...(extracted.pages ? { ocrPages: extracted.pages } : {}),
      });
    } catch (error) {
      rejectedSources.push({ id: `rejected-${index + 1}`, name, path: typeof file.path === 'string' ? file.path : '', error: error instanceof Error ? error.message : String(error), rejectedAt: Date.now() });
    }
  }
  return { ...input, documents: deduplicateDocuments(documents), rejectedSources };
}

async function captureWeb(input: Json, context: CapabilityExecutionContext, execution: Execution) {
  const urls = requestedUrls(input);
  if (!urls.length) return input;
  throwIfAborted(execution.signal);
  const signal = execution.signal ?? new AbortController().signal;
  const root = outputRoot(context);
  const directory = path.join(root, 'requests', safeId(execution.executionId), 'web');
  const session = new ResearchBrowserSession(directory);
  const documents = [...array<Json>(input.documents)];
  try {
    for (let index = 0; index < urls.length; index += 1) {
      throwIfAborted(signal);
      const url = resolveGrantedNetworkUrl(urls[index], context.grant.hosts).url;
      const captured = await session.capture({ url, title: '', snippet: '', depth: 0, origin: 'seed' }, `web-${index + 1}`, signal);
      throwIfAborted(signal);
      const digest = await hashFile(await resolveRoot(root), captured.textPath, 128 * 1024 * 1024, signal);
      documents.push({
        id: `web-${captured.contentHash.slice(0, 16)}-${index + 1}`, name: captured.title, kind: 'web-evidence',
        path: captured.textPath, mime: 'text/plain', size: digest.size, sha256: digest.sha256,
        text: captured.text, extractionKind: 'web', truncated: captured.warnings.length > 0, warnings: captured.warnings,
        sourceUrl: captured.url, capturedAt: captured.capturedAt,
        snapshotPaths: { text: captured.textPath, dom: captured.domPath, screenshot: captured.screenshotPath },
      });
    }
    throwIfAborted(signal);
  } finally { await session.close(); }
  return { ...input, documents: deduplicateDocuments(documents) };
}

async function readCaseIndex(input: Json, context: CapabilityExecutionContext, readResource: ReleaseResourceReader) {
  const root = outputRoot(context);
  const current = path.join(root, 'case-law', 'index.json');
  const bytes = await fs.readFile(current).catch(async (error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
    return readResource(context.origin, 'resources/legal-case-law/seed-v1.json');
  });
  if (bytes.length > 32 * 1024 * 1024) throw new Error('案例索引超过宿主大小限制');
  const caseIndex = JSON.parse(Buffer.from(bytes).toString('utf8')) as Json;
  if (!Array.isArray(caseIndex.cases)) throw new Error('案例索引缺少 cases');
  return { ...input, caseIndex };
}

async function fetchAuthority(input: Json, context: CapabilityExecutionContext, fetchImpl: typeof fetch, execution: Execution) {
  const prior = execution.stepOutputs['case-index-read']?.output;
  const priorEnvelope = prior && typeof prior === 'object' && !Array.isArray(prior) ? prior as Json : {};
  const result = input.result && typeof input.result === 'object' ? record(input.result) : undefined;
  const matter = result?.matter && typeof result.matter === 'object' ? record(result.matter) : input.matter && typeof input.matter === 'object' ? record(input.matter) : undefined;
  const authorities = input.authority ? [record(input.authority)] : array<Json>(input.verifiedAuthorities).length ? array<Json>(input.verifiedAuthorities) : array<Json>(input.authorities ?? matter?.authorities);
  const snapshots: Json[] = [];
  const signal = execution.signal ?? new AbortController().signal;
  for (const authority of authorities) {
    throwIfAborted(signal);
    const resolved = resolveGrantedNetworkUrl(text(authority.sourceUri, '法规来源 URL'), context.grant.hosts);
    const sourceUri = resolved.url;
    const controller = new AbortController();
    const abort = () => controller.abort();
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(() => controller.abort(), 12_000);
    try {
      let snapshot: Json;
      if (resolved.host === 'flk.npc.gov.cn') {
        const legalAuthority = { ...authority, sourceUri, quotedText: text(authority.quotedText, '法规引用原文') } as unknown as LegalAuthority;
        snapshot = { authorityId: authority.id, ...await fetchNpcAuthority(legalAuthority, controller.signal) };
      } else {
        const response = await fetchImpl(sourceUri, { signal: controller.signal, redirect: 'error', headers: { Accept: 'text/html,text/plain' } });
        throwIfAborted(signal);
        const bytes = await response.arrayBuffer();
        throwIfAborted(signal);
        if (bytes.byteLength > 2 * 1024 * 1024) throw new Error('法规来源正文超过 2 MB');
        const body = Buffer.from(bytes).toString('utf8');
        snapshot = {
          authorityId: authority.id, ok: response.ok, status: response.status, finalUrl: response.url || sourceUri,
          text: body.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
          contentHash: createHash('sha256').update(Buffer.from(bytes)).digest('hex'), checkedAt: Date.now(),
        };
      }
      throwIfAborted(signal);
      snapshots.push(snapshot);
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
    }
  }
  throwIfAborted(signal);
  if (input.authority) return { ...priorEnvelope, ...input, snapshot: snapshots[0] };
  return { ...priorEnvelope, ...input, verifiedAuthorities: authorities.map((authority) => {
    const snapshot = snapshots.find((item) => item.authorityId === authority.id);
    if (!snapshot) return { ...authority, status: 'official-pending', error: '未取得官方来源快照，未完成在线核验。' };
    return verifyAuthorityText(authority as unknown as LegalAuthority, snapshot as unknown as Parameters<typeof verifyAuthorityText>[1]);
  }), authoritySnapshots: snapshots };
}

async function refreshCases(input: Json, context: CapabilityExecutionContext, execution: Execution) {
  const caseIndex = record(input.caseIndex);
  const cases = array<Json>(caseIndex.cases).slice(0, 30);
  throwIfAborted(execution.signal);
  const signal = execution.signal ?? new AbortController().signal;
  const root = outputRoot(context);
  const session = new ResearchBrowserSession(path.join(root, 'requests', safeId(execution.executionId), 'case-law'));
  const captures: Json[] = [];
  try {
    for (let index = 0; index < cases.length; index += 1) {
      throwIfAborted(signal);
      const item = cases[index];
      const url = resolveGrantedNetworkUrl(text(item.officialUrl, '案例官方 URL'), context.grant.hosts).url;
      const captured = await session.capture({ url, title: '', snippet: '', depth: 0, origin: 'seed' }, `case-${index + 1}`, signal);
      throwIfAborted(signal);
      captures.push({ id: item.id, capture: { url: captured.url, text: captured.text, capturedAt: captured.capturedAt, snapshotPaths: { text: captured.textPath, dom: captured.domPath, screenshot: captured.screenshotPath } } });
    }
    throwIfAborted(signal);
  } finally { await session.close(); }
  return { ...input, captures, libraryVersion: `online-${Date.now()}`, updatedAt: Date.now() };
}

async function writeCaseIndex(input: Json, context: CapabilityExecutionContext, execution: Execution) {
  if (!Array.isArray(input.cases)) throw new Error('合并结果不是有效案例索引');
  throwIfAborted(execution.signal);
  const root = outputRoot(context);
  const directory = path.join(root, 'case-law');
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  const target = path.join(directory, 'index.json');
  const temporary = `${target}.${createHash('sha256').update(JSON.stringify(input)).digest('hex').slice(0, 12)}.tmp`;
  try {
    await fs.writeFile(temporary, JSON.stringify(input, null, 2), {
      mode: 0o600,
      ...(execution.signal ? { signal: execution.signal } : {}),
    });
    // Cancellation before this atomic commit must leave the last valid index untouched.
    throwIfAborted(execution.signal);
    await fs.rename(temporary, target);
  } finally {
    await fs.rm(temporary, { force: true }).catch(() => undefined);
  }
  return { ...input, savedAt: Date.now(), path: target };
}

async function semanticDiff(input: Json, context: CapabilityExecutionContext) {
  if (input.diff) return input;
  const controller = new AbortController();
  const leftPath = await sourceAllowed(context.grant, text(input.leftPath, '左文档'));
  const rightPath = await sourceAllowed(context.grant, text(input.rightPath, '右文档'));
  const left = await readSemanticDocument(leftPath, 'left', controller.signal);
  const right = await readSemanticDocument(rightPath, 'right', controller.signal);
  return { ...input, diff: await compareSemanticDocumentsInWorker(left, right, controller.signal) };
}

async function renderDocuments(input: Json, context: CapabilityExecutionContext, execution: Execution, readResource: ReleaseResourceReader) {
  const payload = unwrapReview(input);
  const requests = array<Json>(payload.artifactRequests);
  if (!requests.length && payload.work && typeof payload.work === 'object') {
    const work = record(payload.work);
    requests.push({ id: 'legal-work', name: '律师工作底稿.docx', format: 'docx', renderer: 'markdown-docx', content: work.markdown });
  }
  const artifacts: Json[] = [];
  for (const raw of requests) {
    const request = record(raw);
    const name = text(request.name, '成果名称');
    let bytes: Uint8Array;
    if (request.renderer === 'official-docx-template') {
      const template = await readResource(context.origin, text(request.templateResourcePath, '模板资源'));
      const document = new Docxtemplater(new Pizzip(Buffer.from(template)), { delimiters: { start: '[[', end: ']]' }, paragraphLoop: true, linebreaks: true, nullGetter: () => '【待补充】' });
      document.render(record(request.templateData) as Record<string, string>);
      const renderedZip = document.getZip();
      const documentXml = renderedZip.file('word/document.xml');
      if (!documentXml) throw new Error('官方 DOCX 模板缺少 word/document.xml');
      // The official 9344-twid table otherwise exceeds A4 text width and clips contact fields.
      const normalizedDocumentXml = documentXml.asText().replace(/<w:pgMar\b[^>]*>/g, (tag) => tag.replace(/w:(left|right)="\d+"/g, 'w:$1="1200"'));
      renderedZip.file('word/document.xml', normalizedDocumentXml);
      bytes = renderedZip.generate({ type: 'uint8array', compression: 'DEFLATE' });
    } else if (request.renderer === 'markdown-docx') bytes = await plainMarkdownToDocxBuffer(text(request.content, 'DOCX Markdown'), { footerText: '承办律师复核' });
    else if (request.renderer === 'markdown-table-xlsx') bytes = await markdownToXlsxBuffer(text(request.content, 'XLSX Markdown'));
    else if (request.renderer === 'json-file') bytes = Buffer.from(typeof request.content === 'string' ? request.content : JSON.stringify(request.payload ?? request.content, null, 2), 'utf8');
    else if (request.renderer === 'markdown-pdf') {
      const { documentBuffer } = await import('../ipc/documents');
      bytes = await documentBuffer({ format: 'pdf', content: text(request.content, 'PDF Markdown'), defaultBaseName: path.basename(name, '.pdf') });
    } else throw new Error('未知律师成果渲染类型');
    artifacts.push(await writeBytes(outputRoot(context), path.join(outputRoot(context), 'requests', safeId(execution.executionId), 'artifacts'), name, bytes));
  }
  return { ...payload, artifacts, ...(artifacts.length === 1 ? { artifact: artifacts[0] } : {}) };
}

async function registerEvidence(input: Json, context: CapabilityExecutionContext, execution: Execution) {
  const workspaceId = typeof input.workspaceId === 'string' && input.workspaceId ? input.workspaceId : `professional-${context.origin.packId}`;
  const registrations: Json[] = [];
  const candidates = [...array<Json>(input.documents), ...array<Json>(input.artifacts)];
  for (const candidateValue of candidates) {
    const candidate = record(candidateValue);
    const filePath = text(candidate.path, '证据文件路径');
    await resolveExisting(await resolveRoot(outputRoot(context)), filePath, 'file');
    const artifact = await registerEvidenceArtifactNow({
      filePath, name: text(candidate.name ?? path.basename(filePath), '证据名称'), workspaceId,
      kind: mime(filePath).startsWith('image/') ? 'image' : candidate.sha256 && array<Json>(input.artifacts).some((item) => record(item).path === filePath) ? 'export' : 'document',
      mimeType: mime(filePath), source: { adapter: 'runtime-task', taskId: execution.executionId },
    });
    registrations.push({ id: artifact.id, path: filePath });
  }
  return { ...input, evidenceRegistrations: registrations };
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
    type: mime(relativePath),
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
  const source = await resolveExisting(context, text(sourcePath, '交付来源路径'), 'file');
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

async function prepareDelivery(input: Json, context: CapabilityExecutionContext, execution: Execution) {
  const payload = unwrapReview(input);
  const result = payload.result as LegalIntakeResult | undefined;
  if (!result?.matter || !Array.isArray(result.matter.sources) || !result.pleading) throw new Error('交付需要完整的来源案件结果');
  const actualFingerprint = fingerprintLegalIntakeResult(result);
  if ((typeof payload.expectedSourceFingerprint === 'string' && payload.expectedSourceFingerprint !== actualFingerprint)
    || (typeof payload.sourceFingerprint === 'string' && payload.sourceFingerprint !== actualFingerprint)) {
    throw new Error('来源案件已变化，请基于最新修订重新生成交付包');
  }
  const root = outputRoot(context);
  const contextRoot = await resolveRoot(root);
  const staging = path.join(root, 'requests', safeId(execution.executionId), 'delivery');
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
    artifacts.push(await copyDeliveryArtifact(contextRoot, staging, generationId, text(source.path, '原材料路径'), relativePath, 'source-material', source.sha256));
    sourceIndex += 1;
  }

  const workCandidates = [...array<Json>(payload.artifacts), ...array<Json>(result.artifacts)];
  const seenWorkPaths = new Set<string>();
  let workIndex = 0;
  for (const value of workCandidates) {
    const artifact = record(value);
    const sourcePath = text(artifact.path, '工作成果路径');
    const canonical = await resolveExisting(contextRoot, sourcePath, 'file');
    if (seenWorkPaths.has(canonical.realPath)) continue;
    seenWorkPaths.add(canonical.realPath);
    const relativePath = uniqueDeliveryPath(`02-成果/${safeDeliveryName(artifact.name ?? canonical.path)}`, usedPaths, workIndex);
    artifacts.push(await copyDeliveryArtifact(contextRoot, staging, generationId, canonical.path, relativePath, 'work-product', artifact.sha256));
    workIndex += 1;
  }
  const hearingCandidates = array<Json>(payload.hearingArtifacts);
  for (let index = 0; index < hearingCandidates.length; index += 1) {
    const artifact = record(hearingCandidates[index]);
    const relativePath = uniqueDeliveryPath(`05-开庭准备/${safeDeliveryName(artifact.name)}`, usedPaths, index);
    artifacts.push(await copyDeliveryArtifact(contextRoot, staging, generationId, text(artifact.path, '开庭成果路径'), relativePath, 'work-product', artifact.sha256));
  }

  const reports = payload.reports && typeof payload.reports === 'object' ? record(payload.reports) : undefined;
  const readingMarkdown = typeof reports?.matter === 'string'
    ? reports.matter
    : `# 案件材料整理阅读版\n\n${result.summary || result.matter.title}\n\n来源指纹：${actualFingerprint}`;
  const { documentBuffer } = await import('../ipc/documents');
  const readingBytes = await documentBuffer({ format: 'pdf', content: readingMarkdown, defaultBaseName: '案件材料整理阅读版' }, execution.signal);
  const readingRelative = '03-阅读版/案件材料整理阅读版.pdf';
  const readingFile = await writeBytes(root, staging, readingRelative, readingBytes);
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
  const assemblyFile = await writeBytes(root, staging, assemblyRelative, assembled.bytes);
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
  const checklistFile = await writeBytes(root, staging, checklistRelative, Buffer.from(checklist, 'utf8'));
  artifacts.push(deliveryDescriptor(generationId, checklistRelative, 'manifest', checklistFile));
  usedPaths.add(checklistRelative);

  const history = [...array<Json>(payload.deliveries), ...array<Json>(result.deliveries)];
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
  const pageMap = array<Json>(pageMapValue);
  if (!pageMap.length) throw new Error('交付缺少实际 PDF 页码 manifest');
  let nextPage = 1;
  for (const value of pageMap) {
    const part = record(value);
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

async function publishDelivery(input: Json, context: CapabilityExecutionContext, execution: Execution) {
  const payload = unwrapReview(input);
  const root = outputRoot(context);
  const contextRoot = await resolveRoot(root);
  const prepared = execution.stepOutputs['delivery-prepare']?.output;
  const preparedRecord = record(prepared);
  const result = preparedRecord.result as LegalIntakeResult | undefined;
  if (!result) throw new Error('发布缺少准备阶段来源结果');
  const actualFingerprint = fingerprintLegalIntakeResult(result);
  if (actualFingerprint !== preparedRecord.sourceFingerprint || actualFingerprint !== preparedRecord.expectedSourceFingerprint) {
    throw new Error('来源案件在准备后已变化，拒绝发布交付包');
  }
  const payloadManifest = record(payload.manifest);
  if (payloadManifest.mode !== undefined && payloadManifest.mode !== 'draft' && payloadManifest.mode !== 'final') {
    throw new Error('交付 mode 必须是 draft 或 final');
  }
  const mode = (payloadManifest.mode ?? 'draft') as LegalDeliveryManifest['mode'];
  const packResult = result as unknown as PackLegalIntakeResult;
  const readiness = mode === 'final' ? assertLegalFinalDelivery(packResult) : legalDeliveryReadiness(packResult);
  const staging = text(preparedRecord.staging, '交付 staging');
  const artifacts: LegalDeliveryArtifact[] = [];
  for (const value of array<Json>(preparedRecord.artifacts)) {
    const candidate = record(value) as unknown as LegalDeliveryArtifact;
    if (!['source-material', 'work-product', 'reading-copy', 'assembly', 'manifest'].includes(candidate.kind)) throw new Error('交付 artifact kind 无效');
    const relativePath = assertSafeRelativePath(text(candidate.relativePath, '交付相对路径'));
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
  const manifestFile = await writeBytes(root, staging, 'manifest.json', Buffer.from(JSON.stringify(manifest, null, 2), 'utf8'));
  await createZipWithinRoot(contextRoot, path.join(staging, `delivery-${safeId(execution.executionId)}.zip`), [
    ...artifacts.map((artifact) => ({ path: artifact.relativePath, sourcePath: artifact.path, sha256: artifact.sha256 })),
    { path: 'manifest.json', sourcePath: manifestFile.path, sha256: manifestFile.sha256 },
  ], execution.signal, { allowSameContent: true });
  const published = await publishDirectoryWithinRoot(contextRoot, staging, path.join(root, 'published', safeId(execution.executionId)), execution.signal);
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
      type: mime(filePath),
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
  const prior = [...array<Json>(preparedRecord.deliveries), ...array<Json>(result.deliveries)];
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

export function registerLegalPackCapabilityAdapters(
  registry: HostCapabilityRegistry,
  options: { readReleaseFile: ReleaseResourceReader; fetchImpl?: typeof fetch },
): void {
  for (const [capabilityId, permission] of Object.entries(PERMISSIONS)) {
    registry.register<{ payload: Json; execution: Execution }, unknown>({
      capabilityId, apiVersion: '1.0.0', permission,
      validateInput: (value) => {
        const wrapped = record(value) as unknown as { payload: Json; execution: Execution };
        if (!wrapped.execution?.executionId || typeof wrapped.execution.idempotencyKey !== 'string' || !wrapped.execution.idempotencyKey) throw new Error('缺少律师任务执行上下文');
        return wrapped;
      },
      execute: async ({ payload, execution }, context) => {
        if (capabilityId === 'entitlement.check') return { ...payload, entitlementCheckedAt: Date.now() };
        if (capabilityId === 'runtime.tasks') return runtimeTask(payload, context, execution);
        if (capabilityId === 'documents.parse') return parseDocuments(payload, context, execution);
        if (capabilityId === 'network.capture') return captureWeb(payload, context, execution);
        if (capabilityId === 'case-library.read') return readCaseIndex(payload, context, options.readReleaseFile);
        if (capabilityId === 'case-library.write') return writeCaseIndex(payload, context, execution);
        if (capabilityId === 'case-library.refresh') return refreshCases(payload, context, execution);
        if (capabilityId === 'authority.fetch') return fetchAuthority(payload, context, options.fetchImpl ?? fetch, execution);
        if (capabilityId === 'semantic.diff') return semanticDiff(payload, context);
        if (capabilityId === 'documents.render') return renderDocuments(payload, context, execution, options.readReleaseFile);
        if (capabilityId === 'evidence.register') return registerEvidence(payload, context, execution);
        if (capabilityId === 'delivery.prepare') return prepareDelivery(payload, context, execution);
        return publishDelivery(payload, context, execution);
      },
    });
  }
}
