import { app, dialog, ipcMain } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import type { FileInfo } from '../../src/types/message';
import type { RuntimeTask, TaskKind } from '../../src/features/runtime/api';
import type { LegalIntakeCheckpoint, LegalIntakeRejectedSource, LegalIntakeRequest, LegalIntakeResult, LegalIntakeReviewRequest, LegalIntakeRevisionRequest, LegalSourceDocument, LegalMaterialKind } from '../../src/features/legalIntake/types';
import { createLegalFieldOverrides } from '../../src/features/legalIntake/revisions';
import { fingerprintLegalIntakeResult } from '../../src/features/legalDelivery/fingerprint';
import { extractUrls } from '../../src/features/legalIntake/source';
import { synthesizeMatter } from '../../src/features/legalIntake/matterSynthesis';
import { fillElementPleading } from '../../src/features/legalPleading/fillPleading';
import { selectPleadingTemplate } from '../../src/features/legalPleading/templateRegistry';
import { elementPleadingDocxBuffer, pleadingSourceTable } from '../../src/features/legalPleading/docxTemplateFiller';
import { legalDraftToDocxBuffer } from '../../src/features/legalPro/drafting';
import { lossToMarkdown } from '../../src/features/legalPro/calculation';
import { verifyAuthorityOnline } from './legalPro';
import { extractTextFromPath, isSensitiveReadPath } from '../utils/documentText';
import { markdownToXlsxBuffer, plainMarkdownToDocxBuffer } from '../utils/markdownExport';
import { ResearchBrowserSession } from './researchBrowser';
import { caseLawReportDocxBuffer } from '../../src/features/legalCaseLaw/report';
import { searchCaseLawWithIndex } from './legalCaseLaw';
import { assertEntitlementEnabled } from './entitlement';
import { legalPackResource } from './legalPackUpdates';
import { getRuntimeLedger, notifyRuntimeChanged, registerRuntimeTaskCanceller, registerRuntimeTaskExecutor } from '../workbench-runtime';

export const LEGAL_INTAKE_TASK_KIND = 'legal-intake' as TaskKind;
export const LEGAL_INTAKE_REVISION_TASK_KIND = 'legal-intake-revision' as TaskKind;
const MAX_FILES = 200;
const MAX_FILE_BYTES = 80 * 1024 * 1024;
const MAX_TOTAL_BYTES = 512 * 1024 * 1024;
const MAX_DIRECTORY_DEPTH = 6;
const MATERIAL_EXTENSIONS = new Set(['.docx', '.doc', '.pdf', '.png', '.jpg', '.jpeg', '.webp', '.txt', '.md', '.rtf', '.xlsx', '.xlsm', '.csv', '.html', '.htm']);
const controllers = new Map<string, AbortController>();

function safeName(value: string): string {
  return value.replace(/[\\/:"*?<>|\u0000-\u001F]/g, '_').replace(/\s+/g, ' ').trim().slice(0, 80) || '法律材料';
}

function throwIfCancelled(signal: AbortSignal): void {
  if (signal.aborted) throw signal.reason instanceof Error ? signal.reason : new Error('法律材料受理已取消');
}

export function classifyLegalDocument(name: string, text: string, extractionKind: string): LegalMaterialKind {
  if (/发票号码|价税合计|开票日期|销售方|购买方/.test(text) || /发票|票据|invoice/i.test(name)) return 'invoice';
  if (/合同|协议|买方|卖方|采购|购销/.test(text) || /合同|协议|contract/i.test(name)) return 'contract';
  return extractionKind === 'image-ocr' ? 'invoice' : 'other-document';
}

async function fileArtifact(filePath: string, name: string, type: string): Promise<FileInfo> {
  const stat = await fs.stat(filePath);
  return { name, path: filePath, type, size: stat.size };
}

async function ingestFile(file: FileInfo, index: number, signal: AbortSignal): Promise<LegalSourceDocument> {
  if (isSensitiveReadPath(file.path)) throw new Error(`拒绝读取敏感路径：${file.name}`);
  const stat = await fs.stat(file.path);
  if (stat.size > MAX_FILE_BYTES) throw new Error(`${file.name} 超过 80 MB，无法受理`);
  throwIfCancelled(signal);
  const [bytes, extraction] = await Promise.all([
    fs.readFile(file.path),
    extractTextFromPath(file.path, file.name, { signal }),
  ]);
  throwIfCancelled(signal);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const kind = classifyLegalDocument(file.name, extraction.text, extraction.kind);
  const ocrPages = extraction.pages?.map((page) => ({ page: page.page, method: page.method, ...(page.confidence !== undefined ? { confidence: page.confidence } : {}), ...(page.warning ? { warning: page.warning } : {}), ...(page.error ? { error: page.error } : {}) }));
  const hasOcr = extraction.kind === 'image-ocr' || Boolean(ocrPages?.some((page) => page.method === 'ocr' || page.method === 'failed'));
  const warnings = [
    ...(extraction.truncated ? ['正文存在截断，未覆盖部分不能视为不存在风险或事实'] : []),
    ...(hasOcr ? ['材料包含本机 OCR 识别页，字段和原文必须对照原图复核'] : []),
    ...(extraction.kind === 'unsupported' || extraction.kind.endsWith('legacy') ? [`格式 ${extraction.kind} 未能完整解析，需转换后补充`] : []),
  ];
  return {
    id: `source-${kind}-${index + 1}-${sha256.slice(0, 12)}`,
    name: file.name,
    kind,
    path: file.path,
    mime: file.type || 'application/octet-stream',
    size: stat.size,
    sha256,
    text: extraction.text,
    extractionKind: extraction.kind,
    truncated: Boolean(extraction.truncated),
    warnings,
    ...(ocrPages?.length ? { ocrPages } : {}),
  };
}

async function ingestWeb(url: string, index: number, outputDirectory: string, signal: AbortSignal): Promise<LegalSourceDocument> {
  const session = new ResearchBrowserSession(outputDirectory);
  try {
    const captured = await session.capture({ url, title: url, snippet: '', depth: 0, origin: 'seed' }, `web-${index + 1}`, signal);
    const kind: LegalMaterialKind = /^(?:flk\.npc\.gov\.cn|www\.gov\.cn)$/.test(new URL(captured.url).hostname.toLowerCase()) ? 'web-legal-authority' : 'web-evidence';
    const stat = await fs.stat(captured.textPath);
    return {
      id: `source-${kind}-${index + 1}-${captured.contentHash.slice(0, 12)}`,
      name: captured.title || `网页 ${index + 1}`,
      kind,
      path: captured.textPath,
      mime: 'text/html',
      size: stat.size,
      sha256: captured.contentHash,
      text: captured.text,
      extractionKind: 'web-snapshot',
      truncated: captured.warnings.length > 0,
      warnings: captured.warnings,
      sourceUrl: captured.url,
      capturedAt: captured.capturedAt,
      snapshotPaths: { text: captured.textPath, dom: captured.domPath, screenshot: captured.screenshotPath },
    };
  } finally { await session.close(); }
}

export function matterMarkdown(result: LegalIntakeResult): string {
  const { matter, pleading } = result;
  const lines = [
    `# ${matter.title}`, '',
    '## 材料与来源',
    ...matter.sources.map((source) => `- ${source.name}：${source.kind}；SHA-256 ${source.sha256}；${source.warnings.join('；') || '已保留来源'}`),
    '', '## 能证明什么',
    ...matter.facts.map((fact) => `- ${fact.text}（${fact.sourceRefs.map((ref) => `${ref.path} ${ref.locator}`).join('；')}）`),
    '', '## 不能证明什么及复核边界',
    ...matter.warnings.map((warning) => `- ${warning}`),
    '- 合同、票据和网页内容不自动等同于法院已查明事实。',
    '', '## 矛盾与缺口',
    ...matter.contradictions.map((item) => `- [${item.severity}] ${item.message}`),
    ...matter.missingItems.map((item) => `- ${item}`),
    '', '## 起诉状字段来源',
    pleadingSourceTable(pleading),
    '', '## 导出前 QA',
    ...pleading.issues.map((issue) => `- [${issue.severity}] ${issue.message}`),
  ];
  if (matter.loss) lines.push('', lossToMarkdown(matter.loss));
  return lines.join('\n');
}

function calculationMarkdown(result: LegalIntakeResult): string {
  if (result.matter.loss) {
    const lines = ['# 诉讼请求计算明细', '', '| 情景 | 项目 | 公式 | 金额（CNY） |', '| --- | --- | --- | ---: |'];
    for (const scenario of result.matter.loss.scenarios) {
      for (const line of scenario.lines) lines.push(`| ${scenario.name} | ${line.label} | ${line.formula} | ${line.amount} |`);
      lines.push(`| ${scenario.name} | 合计 | — | ${scenario.total} |`);
    }
    if (result.matter.loss.warnings.length) lines.push('', '## 复核事项', ...result.matter.loss.warnings.map((warning) => `- ${warning}`));
    return lines.join('\n');
  }
  return ['# 诉讼请求计算明细', '', '当前没有能够自动计算的确定损失项目。', '', '| 项目 | 金额 | 状态 |', '| --- | --- | --- |', '| 诉讼请求金额 | 【待确认】 | 需要补充实际损失、支付及责任关联证据 |'].join('\n');
}

async function pleadingTemplatePath(pleading: LegalIntakeResult['pleading']): Promise<string | undefined> {
  if (pleading.templateKind !== 'official') return undefined;
  const relative = selectPleadingTemplate(pleading.causeOfAction).resourcePath;
  if (!relative) throw new Error('官方要素式模板资源路径缺失');
  const updated = await legalPackResource(relative);
  if (updated) return updated;
  return app.isPackaged ? path.join(process.resourcesPath, relative) : path.join(process.cwd(), 'resources', relative);
}

async function writeOutputs(checkpoint: LegalIntakeCheckpoint, result: LegalIntakeResult): Promise<FileInfo[]> {
  const { matter, pleading } = result;
  const output = checkpoint.outputDirectory;
  await fs.mkdir(output, { recursive: true });
  const claimant = matter.parties.find((party) => party.id === 'buyer')?.name.value ?? '【原告待补充】';
  const respondent = matter.parties.find((party) => party.id === 'seller')?.name.value ?? '【被告待补充】';
  const draftInput = { matterName: matter.title, claimant, respondent, court: '', issues: matter.issues, evidence: matter.evidence, authorities: matter.authorities, ...(matter.loss ? { loss: matter.loss } : {}) };
  const missingMarkdown = ['# 缺失与待确认事项', '', ...matter.missingItems.map((item) => `- ${item}`), '', '## 矛盾', ...matter.contradictions.map((item) => `- [${item.severity}] ${item.message}`), '', '## 起诉状 QA', ...pleading.issues.map((issue) => `- [${issue.severity}] ${issue.message}`)].join('\n');
  const outputs: Array<{ name: string; type: string; bytes: Uint8Array | string }> = [
    { name: '买卖合同纠纷要素式起诉状.docx', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', bytes: await elementPleadingDocxBuffer(pleading, await pleadingTemplatePath(pleading)) },
    { name: '诉讼请求计算明细.xlsx', type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', bytes: await markdownToXlsxBuffer(calculationMarkdown(result)) },
    { name: '证据清单.docx', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', bytes: await legalDraftToDocxBuffer({ ...draftInput, kind: 'evidence-list' }) },
    { name: '缺失与待确认事项.docx', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', bytes: await plainMarkdownToDocxBuffer(missingMarkdown) },
    { name: '字段来源对照表.json', type: 'application/json', bytes: JSON.stringify({ matter, pleading }, null, 2) },
    { name: '案件材料整理底稿.docx', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', bytes: await plainMarkdownToDocxBuffer(matterMarkdown(result)) },
    ...(result.caseLaw ? [{ name: '类案检索与裁判规则核查报告.docx', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', bytes: await caseLawReportDocxBuffer(result.caseLaw) }] : []),
  ];
  const files: FileInfo[] = [];
  for (const item of outputs) {
    const destination = path.join(output, safeName(item.name));
    await fs.writeFile(destination, item.bytes, { mode: 0o600 });
    files.push(await fileArtifact(destination, item.name, item.type));
  }
  return files;
}

async function saveCheckpoint(taskId: string, checkpoint: LegalIntakeCheckpoint): Promise<void> {
  const ledger = await getRuntimeLedger();
  await ledger.checkpoint(taskId, checkpoint as unknown as Record<string, unknown>);
  notifyRuntimeChanged();
}

async function step(task: RuntimeTask, key: string, title: string): Promise<void> {
  const ledger = await getRuntimeLedger();
  await ledger.step({ taskId: task.id, key, title, status: 'running' });
  notifyRuntimeChanged();
}

async function completeStep(task: RuntimeTask, key: string, title: string): Promise<void> {
  const ledger = await getRuntimeLedger();
  await ledger.step({ taskId: task.id, key, title, status: 'completed' });
  notifyRuntimeChanged();
}

export async function executeLegalIntakeTask(task: RuntimeTask): Promise<void> {
  const ledger = await getRuntimeLedger();
  const checkpoint = task.checkpoint as unknown as LegalIntakeCheckpoint;
  if (!checkpoint || checkpoint.version !== 1 || !checkpoint.request) throw new Error('法律材料受理检查点不完整');
  const controller = new AbortController();
  controllers.set(task.id, controller);
  try {
    await assertEntitlementEnabled('legal.intake');
    const request = checkpoint.request;
    for (let index = 0; index < request.files.length; index += 1) {
      const file = request.files[index];
      if (checkpoint.documents.some((document) => document.path === file.path) || checkpoint.rejectedSources?.some((document) => document.path === file.path)) continue;
      await step(task, `ingest-file-${index + 1}`, `固化并解析 ${file.name}`);
      try {
        const document = await ingestFile(file, index, controller.signal);
        const duplicate = checkpoint.documents.find((item) => !item.duplicateOf && item.sha256 === document.sha256);
        if (duplicate) {
          document.duplicateOf = duplicate.id;
          document.warnings.push(`内容与 ${duplicate.name} 完全重复，仅保留审计记录，不重复计入案件和交付`);
        }
        checkpoint.documents.push(document);
        await saveCheckpoint(task.id, checkpoint);
        await completeStep(task, `ingest-file-${index + 1}`, `固化并解析 ${file.name}`);
      } catch (error) {
        if (controller.signal.aborted) throw error;
        const rejected: LegalIntakeRejectedSource = { id: randomUUID(), name: file.name, path: file.path, error: error instanceof Error ? error.message : String(error), rejectedAt: Date.now() };
        checkpoint.rejectedSources = [...(checkpoint.rejectedSources ?? []), rejected];
        await saveCheckpoint(task.id, checkpoint);
        const ledger = await getRuntimeLedger();
        await ledger.step({ taskId: task.id, key: `ingest-file-${index + 1}`, title: `固化并解析 ${file.name}`, status: 'failed', error: rejected.error });
        notifyRuntimeChanged();
      }
    }
    for (let index = 0; index < request.urls.length; index += 1) {
      const url = request.urls[index];
      if (checkpoint.documents.some((document) => document.sourceUrl === url)) continue;
      await step(task, `ingest-web-${index + 1}`, `固化网页 ${url}`);
      const document = await ingestWeb(url, index, path.join(checkpoint.outputDirectory, 'sources'), controller.signal);
      checkpoint.documents.push(document);
      await saveCheckpoint(task.id, checkpoint);
      await completeStep(task, `ingest-web-${index + 1}`, `固化网页 ${url}`);
    }
    if (!checkpoint.documents.length) throw new Error('没有可受理的法律材料');
    throwIfCancelled(controller.signal);

    let matter = checkpoint.matter;
    if (!matter) {
      await step(task, 'synthesize', '按法律关系合成事实、证据、金额和矛盾');
      matter = synthesizeMatter(checkpoint.documents, request.matterName, checkpoint.overrides ?? []);
      checkpoint.matter = matter;
      await saveCheckpoint(task.id, checkpoint);
      await completeStep(task, 'synthesize', '按法律关系合成事实、证据、金额和矛盾');
    }
    if (matter.authorities.some((authority) => authority.status === 'official-pending')) {
      await step(task, 'verify-authorities', '核验官方法律资料');
      matter.authorities = await Promise.all(matter.authorities.map((authority) => verifyAuthorityOnline(authority)));
      checkpoint.matter = matter;
      await saveCheckpoint(task.id, checkpoint);
      await completeStep(task, 'verify-authorities', '核验官方法律资料');
    }

    let pleading = checkpoint.pleading;
    if (!pleading) {
      await step(task, 'pleading', '填写买卖合同纠纷要素式起诉状');
      pleading = fillElementPleading(matter);
      checkpoint.pleading = pleading;
      await saveCheckpoint(task.id, checkpoint);
      await completeStep(task, 'pleading', '填写买卖合同纠纷要素式起诉状');
    }
    let caseLaw = checkpoint.caseLaw;
    if (!caseLaw) {
      await assertEntitlementEnabled('legal.intake');
      await step(task, 'case-law', '检索最高院指导案例及扩展裁判文书');
      caseLaw = await searchCaseLawWithIndex(matter);
      checkpoint.caseLaw = caseLaw;
      await saveCheckpoint(task.id, checkpoint);
      await completeStep(task, 'case-law', '检索最高院指导案例及扩展裁判文书');
    }
    throwIfCancelled(controller.signal);
    if (!checkpoint.artifacts.length) {
      await step(task, 'export', '生成起诉状、计算明细、证据清单和来源对照');
      const summary = `已受理 ${checkpoint.documents.length} 份材料：识别 ${matter.facts.length} 项事实、${matter.contradictions.length} 项矛盾或口径差异、${matter.missingItems.length} 项待补充事项。要素式起诉状已自动填写 ${pleading.fields.filter((field) => field.status === 'filled' || field.status === 'needs-review').length}/${pleading.fields.length} 个栏目；仍有 ${pleading.issues.filter((issue) => issue.severity === 'error').length} 项错误级 QA 和 ${pleading.issues.filter((issue) => issue.severity === 'review').length} 项复核事项。指导案例 ${caseLaw.guidingCases.length} 个，扩展案例 ${caseLaw.extendedCases.length} 个。`;
      const partial: LegalIntakeResult = { matter, pleading, caseLaw, artifacts: [], summary };
      checkpoint.artifacts = await writeOutputs(checkpoint, partial);
      await saveCheckpoint(task.id, checkpoint);
      await completeStep(task, 'export', '生成起诉状、计算明细、证据清单和来源对照');
    }
    const summary = `已受理 ${checkpoint.documents.length} 份材料：识别 ${matter.facts.length} 项事实、${matter.contradictions.length} 项矛盾或口径差异、${matter.missingItems.length} 项待补充事项${checkpoint.rejectedSources?.length ? `；${checkpoint.rejectedSources.length} 份材料未能解析并已进入复核` : ''}。要素式起诉状已自动填写 ${pleading.fields.filter((field) => field.status === 'filled' || field.status === 'needs-review').length}/${pleading.fields.length} 个栏目；仍有 ${pleading.issues.filter((issue) => issue.severity === 'error').length} 项错误级 QA 和 ${pleading.issues.filter((issue) => issue.severity === 'review').length} 项复核事项。指导案例 ${caseLaw.guidingCases.length} 个，扩展案例 ${caseLaw.extendedCases.length} 个。`;
    const resultBase: LegalIntakeResult = {
      matter,
      pleading,
      caseLaw,
      artifacts: checkpoint.artifacts,
      ...(checkpoint.rejectedSources?.length ? { rejectedSources: checkpoint.rejectedSources } : {}),
      ...(checkpoint.reviewDecisions?.length ? { reviewDecisions: checkpoint.reviewDecisions } : {}),
      ...(checkpoint.overrides?.length ? { overrides: checkpoint.overrides } : {}),
      lineageId: checkpoint.lineageId ?? task.id,
      revision: checkpoint.revision ?? 1,
      ...(checkpoint.deliveries?.length ? { deliveries: checkpoint.deliveries } : {}),
      summary,
    };
    const sourceFingerprint = fingerprintLegalIntakeResult(resultBase);
    checkpoint.sourceFingerprint = sourceFingerprint;
    await saveCheckpoint(task.id, checkpoint);
    const result: LegalIntakeResult = { ...resultBase, sourceFingerprint };
    if (request.workspaceId) {
      const { registerEvidenceArtifactNow } = await import('./evidenceRepository');
      for (const document of checkpoint.documents) await registerEvidenceArtifactNow({ filePath: document.path, name: document.name, workspaceId: request.workspaceId, kind: document.kind === 'invoice' ? 'image' : 'document', mimeType: document.mime, text: document.text.slice(0, 20_000), source: { adapter: 'manual', taskId: task.id, sourceId: document.id, uri: document.sourceUrl } });
      for (const file of checkpoint.artifacts) await registerEvidenceArtifactNow({ filePath: file.path, name: file.name, workspaceId: request.workspaceId, kind: 'export', mimeType: file.type, source: { adapter: 'runtime-task', taskId: task.id } });
    }
    await ledger.finish(task.id, result);
    notifyRuntimeChanged();
  } catch (error) {
    if ((error as Error & { code?: string }).code === 'ENTITLEMENT_REQUIRED') {
      task.error = error instanceof Error ? error.message : String(error);
      await ledger.awaitAction(task.id);
      notifyRuntimeChanged();
      return;
    }
    await ledger.finish(task.id, undefined, error instanceof Error ? error.message : String(error));
    notifyRuntimeChanged();
  } finally { controllers.delete(task.id); }
}

registerRuntimeTaskExecutor(LEGAL_INTAKE_TASK_KIND, executeLegalIntakeTask);
registerRuntimeTaskExecutor(LEGAL_INTAKE_REVISION_TASK_KIND, executeLegalIntakeTask);
registerRuntimeTaskCanceller(LEGAL_INTAKE_TASK_KIND, (task) => { controllers.get(task.id)?.abort(new Error('法律材料受理已取消')); });
registerRuntimeTaskCanceller(LEGAL_INTAKE_REVISION_TASK_KIND, (task) => { controllers.get(task.id)?.abort(new Error('法律材料修订已取消')); });

export async function startLegalIntake(request: LegalIntakeRequest): Promise<{ ok: true; taskId: string }> {
  await assertEntitlementEnabled('legal.intake');
  if (!request || !request.sessionId.trim() || !request.userMessageId.trim()) throw new Error('法律材料受理缺少会话或消息标识');
  if (!Array.isArray(request.files) || !Array.isArray(request.urls) || request.files.length > MAX_FILES || request.urls.length > 10) throw new Error('法律材料数量或格式无效');
  if (request.files.some((file) => file.size > MAX_FILE_BYTES) || request.files.reduce((sum, file) => sum + file.size, 0) > MAX_TOTAL_BYTES) throw new Error('单份材料不能超过 80 MB，每批总量不能超过 512 MB');
  const urls = [...new Set([...request.urls, ...extractUrls(request.text ?? '')])].slice(0, 10);
  const files = request.files.map((file) => ({ name: file.name, path: file.path, type: file.type, size: file.size }));
  const normalizedRequest: LegalIntakeRequest = { ...request, files, urls };
  if (!files.length && !urls.length) throw new Error('没有可受理的附件或网页');
  const taskIdempotency = `legal-intake:${request.sessionId}:${request.userMessageId}`;
  const ledger = await getRuntimeLedger();
  const task = await ledger.create({
    title: request.matterName?.trim() || `法律材料受理：${files[0]?.name || urls[0]}`,
    kind: LEGAL_INTAKE_TASK_KIND,
    ...(request.workspaceId ? { workspaceId: request.workspaceId } : {}),
    prompt: request.text,
    idempotencyKey: taskIdempotency,
    checkpoint: { placeholder: true },
  });
  if (task.status !== 'queued') {
    if (['failed', 'cancelled', 'interrupted', 'awaiting_action'].includes(task.status)) throw new Error('相同材料受理任务已存在，请从任务中心继续原任务');
    return { ok: true, taskId: task.id };
  }
  const outputDirectory = process.env.MYAGENT_TEST_MODE === '1' && request.outputDirectory
    ? request.outputDirectory
    : path.join(app.getPath('documents'), 'MyAgent', 'LegalIntake', task.id);
  const checkpoint: LegalIntakeCheckpoint = { version: 1, request: normalizedRequest, outputDirectory, documents: [], rejectedSources: [], reviewDecisions: [], artifacts: [], lineageId: task.id, revision: 1, deliveries: [] };
  const running = await ledger.start(task.id);
  await ledger.checkpoint(task.id, checkpoint as unknown as Record<string, unknown>);
  notifyRuntimeChanged();
  void executeLegalIntakeTask(running);
  return { ok: true, taskId: task.id };
}

ipcMain.handle('legal-intake:run', async (_event, request: LegalIntakeRequest) => {
  try { return await startLegalIntake(request); }
  catch (error) { return { ok: false as const, error: error instanceof Error ? error.message : String(error) }; }
});

export async function startLegalIntakeRevision(input: LegalIntakeRevisionRequest): Promise<{ ok: true; taskId: string }> {
  await assertEntitlementEnabled('legal.intake');
  const ledger = await getRuntimeLedger();
  const baseTask = ledger.task(input.taskId);
  if (!['legal-intake', 'legal-intake-revision'].includes(baseTask.kind) || baseTask.status !== 'completed') throw new Error('只能从已完成的材料受理版本创建修订');
  const base = baseTask.checkpoint as unknown as LegalIntakeCheckpoint;
  if (!base?.documents?.length) throw new Error('原受理版本缺少材料快照');
  const currentOverrides = base.overrides ?? [];
  const added = createLegalFieldOverrides(base.documents, currentOverrides, input.overrides, randomUUID, Date.now);
  const overrides = [...currentOverrides, ...added];
  const lineageId = base.lineageId ?? baseTask.id;
  const active = ledger.state.tasks.some((task) => task.kind === LEGAL_INTAKE_REVISION_TASK_KIND
    && ['queued', 'running', 'awaiting_action', 'interrupted'].includes(task.status)
    && (task.checkpoint as unknown as LegalIntakeCheckpoint | undefined)?.lineageId === lineageId);
  if (active) throw new Error('该案件已有修订任务在进行，请先继续或停止原任务');
  const idempotencyKey = `legal-intake-revision:${baseTask.id}:${createHash('sha256').update(JSON.stringify(input.overrides)).digest('hex')}`;
  const task = await ledger.create({
    title: `${baseTask.title} · 修订 v${(base.revision ?? 1) + 1}`,
    kind: LEGAL_INTAKE_REVISION_TASK_KIND,
    ...(baseTask.workspaceId ? { workspaceId: baseTask.workspaceId } : {}),
    parentTaskId: baseTask.id,
    prompt: added.map((item) => `${item.fieldId}：${item.reason}`).join('\n'),
    idempotencyKey,
    checkpoint: { placeholder: true },
  });
  if (task.status !== 'queued') {
    if (['failed', 'cancelled', 'interrupted', 'awaiting_action'].includes(task.status)) throw new Error('相同修订任务已存在，请从任务中心继续原任务');
    return { ok: true, taskId: task.id };
  }
  const outputDirectory = process.env.MYAGENT_TEST_MODE === '1' && base.request.outputDirectory
    ? path.join(base.outputDirectory, 'revisions', task.id)
    : path.join(app.getPath('documents'), 'MyAgent', 'LegalIntake', task.id);
  const checkpoint: LegalIntakeCheckpoint = {
    ...base,
    request: { ...base.request, outputDirectory: undefined },
    outputDirectory,
    documents: structuredClone(base.documents),
    rejectedSources: structuredClone(base.rejectedSources ?? []),
    reviewDecisions: [],
    overrides,
    matter: undefined,
    pleading: undefined,
    caseLaw: undefined,
    artifacts: [],
    deliveries: [],
    lineageId,
    revision: (base.revision ?? 1) + 1,
    revisionOfTaskId: baseTask.id,
    sourceFingerprint: undefined,
  };
  const running = await ledger.start(task.id);
  await ledger.checkpoint(task.id, checkpoint as unknown as Record<string, unknown>);
  notifyRuntimeChanged();
  void executeLegalIntakeTask(running);
  return { ok: true, taskId: task.id };
}

ipcMain.handle('legal-intake:revise', async (_event, input: LegalIntakeRevisionRequest) => {
  try { return await startLegalIntakeRevision(input); }
  catch (error) { return { ok: false as const, error: error instanceof Error ? error.message : String(error) }; }
});

ipcMain.handle('legal-intake:review', async (_event, input: LegalIntakeReviewRequest) => {
  try {
    await assertEntitlementEnabled('legal.intake');
    const itemIds = [...new Set(input.itemIds?.filter((id) => typeof id === 'string' && id.trim()).map((id) => id.trim()) ?? [])];
    const reason = input.reason?.trim();
    if (!itemIds.length || itemIds.length > 200 || !reason || reason.length > 500 || !['reviewed', 'rejected'].includes(input.decision)) throw new Error('复核事项、决定或理由无效');
    const ledger = await getRuntimeLedger();
    await ledger.updateCompletedLegalTask(input.taskId, (task) => {
      const checkpoint = task.checkpoint as unknown as LegalIntakeCheckpoint;
      const result = task.result as LegalIntakeResult;
      const existing = checkpoint.reviewDecisions ?? result.reviewDecisions ?? [];
      const decisions = [...existing.filter((item) => !itemIds.includes(item.itemId)), ...itemIds.map((itemId) => ({ itemId, decision: input.decision, reason, decidedAt: Date.now() }))];
      checkpoint.reviewDecisions = decisions;
      const nextResult = { ...result, reviewDecisions: decisions };
      const sourceFingerprint = fingerprintLegalIntakeResult(nextResult);
      checkpoint.sourceFingerprint = sourceFingerprint;
      task.result = { ...nextResult, sourceFingerprint };
    });
    notifyRuntimeChanged();
    return { ok: true as const };
  } catch (error) { return { ok: false as const, error: error instanceof Error ? error.message : String(error) }; }
});

async function materialFile(filePath: string): Promise<FileInfo> {
  if (isSensitiveReadPath(filePath)) throw new Error('拒绝读取敏感路径');
  const stat = await fs.stat(filePath);
  if (!stat.isFile() || stat.size > MAX_FILE_BYTES) throw new Error(stat.size > MAX_FILE_BYTES ? '单份材料超过 80 MB' : '不是普通文件');
  return { name: path.basename(filePath), path: filePath, type: 'application/octet-stream', size: stat.size };
}

export async function chooseLegalMaterials(input: { directory: boolean }): Promise<{ ok: boolean; files?: FileInfo[]; rejected?: LegalIntakeRejectedSource[]; canceled?: boolean; error?: string }> {
  try {
    await assertEntitlementEnabled('legal.intake');
    const properties: Array<'openFile' | 'multiSelections' | 'openDirectory'> = input.directory ? ['openDirectory'] : ['openFile', 'multiSelections'];
    const selected = await dialog.showOpenDialog({ properties });
    if (selected.canceled || !selected.filePaths.length) return { ok: true, canceled: true, files: [], rejected: [] };
    const files: FileInfo[] = [];
    const rejected: LegalIntakeRejectedSource[] = [];
    let total = 0;
    const add = async (filePath: string) => {
      if (files.length >= MAX_FILES) throw new Error(`每批最多 ${MAX_FILES} 份材料`);
      try {
        const file = await materialFile(filePath);
        if (total + file.size > MAX_TOTAL_BYTES) throw new Error('每批材料总量不能超过 512 MB');
        if (files.some((item) => item.path === file.path)) return;
        files.push(file);
        total += file.size;
      } catch (error) {
        rejected.push({ id: randomUUID(), name: path.basename(filePath), path: filePath, error: error instanceof Error ? error.message : String(error), rejectedAt: Date.now() });
      }
    };
    if (!input.directory) {
      for (const filePath of selected.filePaths.sort()) await add(filePath);
    } else {
      const walk = async (directory: string, depth: number): Promise<void> => {
        if (depth > MAX_DIRECTORY_DEPTH) return;
        const entries = await fs.readdir(directory, { withFileTypes: true });
        entries.sort((left, right) => left.name.localeCompare(right.name, 'zh-CN'));
        for (const entry of entries) {
          if (files.length >= MAX_FILES) return;
          const entryPath = path.join(directory, entry.name);
          if (entry.isSymbolicLink()) continue;
          if (entry.isDirectory()) await walk(entryPath, depth + 1);
          else if (entry.isFile() && MATERIAL_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) await add(entryPath);
        }
      };
      await walk(selected.filePaths[0], 0);
    }
    return { ok: true, files, rejected };
  } catch (error) { return { ok: false as const, error: error instanceof Error ? error.message : String(error) }; }
}

ipcMain.handle('legal-intake:choose-materials', (_event, input: { directory: boolean }) => chooseLegalMaterials(input));
