import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import Docxtemplater from 'docxtemplater';
import Pizzip from 'pizzip';
import type { CapabilityExecutionContext, HostCapabilityRegistry } from '../pack-host';
import type { RolePackPermission } from '../../src/features/rolePacks/types';
import { resolveGrantedNetworkUrl, resolveSelectedFile } from '../pack-host/pathPolicy';
import { extractTextFromPath } from '../utils/documentText';
import { markdownToXlsxBuffer, plainMarkdownToDocxBuffer } from '../utils/markdownExport';
import { readSemanticDocument } from '../ipc/semanticDocument';
import { compareSemanticDocumentsInWorker } from '../ipc/documentAnalysisWorker';
import { ResearchBrowserSession } from '../ipc/researchBrowser';
import { documentBuffer } from '../utils/documentBuffer';
import { registerEvidenceArtifactNow } from '../ipc/evidenceRepository';
import { fetchNpcAuthority } from '../utils/npcAuthority';
import type { LegalAuthority } from '../../src/features/legalPro/types';
import { verifyAuthorityText } from '../../src/features/legalPro/research';
import { freezeSourceFile } from '../pack-capabilities';
import { hashFile } from '../pack-capabilities/io';
import { throwIfAborted } from '../pack-capabilities/errors';
import { rootLogger } from '../utils/logger';
import { resolveExisting, resolveRoot } from '../pack-capabilities/paths';
import type { ProfessionalPackOrigin } from '../../src/features/packs/types';
import {
  legalArray as array,
  legalMime as mime,
  legalOutputRoot as outputRoot,
  legalRecord as record,
  legalSafeId as safeId,
  legalText as text,
  legalUnwrapReview as unwrapReview,
  legalWriteBytes as writeBytes,
  prepareDelivery,
  publishDelivery,
  type LegalExecution as Execution,
  type LegalJson as Json,
} from './legalDeliveryAdapters';

export type ReleaseResourceReader = (origin: ProfessionalPackOrigin, path: string) => Promise<Uint8Array>;

const PERMISSIONS: Record<string, RolePackPermission> = {
  'documents.parse': 'files.read', 'network.capture': 'network.read', 'authority.fetch': 'network.read',
  'case-library.read': 'files.read', 'case-library.write': 'files.write', 'case-library.refresh': 'network.read',
  'documents.render': 'documents.write', 'delivery.prepare': 'documents.write', 'delivery.publish': 'files.write',
  'evidence.register': 'files.write', 'runtime.tasks': 'tools.invoke', 'entitlement.check': 'tools.invoke', 'semantic.diff': 'files.read',
};
export const LEGAL_PACK_CAPABILITY_ADAPTER_IDS = Object.keys(PERMISSIONS);

async function sourceAllowed(grant: CapabilityExecutionContext['grant'], input: string): Promise<string> {
  const selected = await resolveSelectedFile(input);
  const allowed = await Promise.all((grant.sourcePaths ?? []).map((candidate) => fs.realpath(candidate).catch(() => '')));
  if (!allowed.includes(selected.path)) throw new Error('材料不属于用户本次选择的授权范围');
  return selected.path;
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
