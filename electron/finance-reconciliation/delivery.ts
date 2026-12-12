import fs from 'node:fs/promises';
import path from 'node:path';
import ExcelJS from 'exceljs';
import type { FileInfo } from '../../src/types/message';
import type { RuntimeTask } from '../../src/features/runtime/api';
import {
  reconciliationToMarkdown,
  summarizeReconciliation,
  type ReconciliationResult,
} from '../../src/features/financeCn';
import type {
  FinanceDeliveryArtifact,
  FinanceDeliveryManifest,
  FinanceDeliveryRecord,
  FinanceDeliveryResult,
  FinanceReconciliationResult,
} from '../../src/features/financeCn/api';
import { plainMarkdownToDocxBuffer } from '../utils/markdownExport';
import { createLegalDeliveryArchive, hashFileSha256, validateArchivePath } from '../legal-delivery/archive';
import { throwIfFinanceCancelled } from './source';

export const FINANCE_WORKBOOK_NAME = '对账结果.xlsx';
export const FINANCE_EXPLANATION_NAME = '对账说明.docx';
export const FINANCE_RUN_NAME = 'run.json';
export const FINANCE_MANIFEST_NAME = 'manifest.json';

function mimeFor(name: string): string {
  const extension = path.extname(name).toLowerCase();
  return extension === '.xlsx' ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    : extension === '.docx' ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      : extension === '.json' ? 'application/json'
        : extension === '.zip' ? 'application/zip' : 'application/octet-stream';
}

export async function financeFileInfo(filePath: string, name = path.basename(filePath)): Promise<FileInfo> {
  const stat = await fs.stat(filePath);
  return { name, path: filePath, type: mimeFor(name), size: stat.size };
}

async function writeExclusive(filePath: string, bytes: Uint8Array | string): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 });
  await fs.writeFile(filePath, bytes, { flag: 'wx', mode: 0o600 });
}

function displayWidth(value: unknown): number {
  return String(value ?? '').split('').reduce((total, character) => total + (character.charCodeAt(0) > 255 ? 2 : 1), 0);
}

function addRows(sheet: ExcelJS.Worksheet, headers: string[], rows: Array<Array<string | number>>): void {
  sheet.addRow(headers);
  for (const row of rows) sheet.addRow(row);
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  const widths = headers.map((header, index) => {
    const contentWidth = Math.max(displayWidth(header), ...rows.map((row) => displayWidth(row[index])));
    return Math.min(headers.length > 8 ? 26 : 38, Math.max(11, contentWidth + 2));
  });
  sheet.columns.forEach((column, index) => { column.width = widths[index]; });
  sheet.eachRow((row, rowNumber) => {
    row.height = rowNumber === 1 ? 28 : 20;
    row.eachCell({ includeEmpty: true }, (cell, columnNumber) => {
      cell.font = { name: 'PingFang SC', size: 10, bold: rowNumber === 1, color: { argb: rowNumber === 1 ? 'FFFFFFFF' : 'FF1F2937' } };
      cell.alignment = { vertical: 'top', horizontal: rowNumber === 1 ? 'center' : 'left', wrapText: true };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: rowNumber === 1 ? 'FF31536D' : rowNumber % 2 === 0 ? 'FFF4F7FA' : 'FFFFFFFF' } };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFD4DDE5' } }, bottom: { style: 'thin', color: { argb: 'FFD4DDE5' } },
        left: { style: 'thin', color: { argb: 'FFD4DDE5' } }, right: { style: 'thin', color: { argb: 'FFD4DDE5' } },
      };
      if (rowNumber > 1) {
        const lines = Math.max(1, Math.ceil(displayWidth(cell.value) / Math.max(8, widths[columnNumber - 1] - 1)));
        row.height = Math.max(row.height ?? 20, lines * 16 + 6);
      }
    });
  });
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: sheet.rowCount, column: headers.length } };
  sheet.pageSetup = {
    paperSize: (headers.length > 6 ? 8 : 9) as ExcelJS.PaperSize,
    orientation: headers.length > 2 ? 'landscape' : 'portrait',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    horizontalCentered: true,
    verticalCentered: false,
    printTitlesRow: '1:1',
    margins: { left: 0.25, right: 0.25, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 },
  };
  sheet.headerFooter.oddFooter = '&C&P / &N';
}

function allocationGroupId(result: ReconciliationResult, invoiceId: string, bankTransactionId: string): string {
  return result.groups.find((group) => group.allocations.some((item) => item.invoiceId === invoiceId && item.bankTransactionId === bankTransactionId))?.id ?? '';
}

function sourceHashes(result: FinanceReconciliationResult, kind: 'invoice' | 'bank' | 'ledger', sheet: string): string {
  return result.sources.filter((source) => source.kind === kind && source.sheet === sheet).map((source) => `${source.name}:${source.sha256}`).join('；');
}

/** Every monetary Excel cell is a string, never an IEEE-754 number. */
export async function financeWorkbookBuffer(result: FinanceReconciliationResult): Promise<Buffer> {
  const data = result.reconciliation;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'MyAgent finance-cn';
  workbook.created = new Date(0);
  workbook.modified = new Date(0);

  const summary = addRows.bind(null, workbook.addWorksheet('汇总'));
  summary(['指标', '值'], [
    ['发票记录数', data.summary.invoiceCount],
    ['银行流水记录数', data.summary.bankTransactionCount],
    ['账簿分录记录数', data.summary.ledgerEntryCount],
    ['匹配组数', data.summary.matchGroupCount],
    ['含分摊组数', data.summary.allocationGroupCount],
    ['N:M 仅建组数', data.summary.groupOnlyCount],
    ['发票总额（CNY）', data.summary.invoiceTotal],
    ['银行流水总额（CNY）', data.summary.bankTransactionTotal],
    ['已明确分摊金额（CNY）', data.summary.matchedAmount],
    ['N:M 仅建组金额（CNY）', data.summary.groupOnlyAmount],
    ['未入组发票金额（CNY）', data.summary.unmatchedInvoiceAmount],
    ['未入组银行流水金额（CNY）', data.summary.unmatchedBankTransactionAmount],
    ['部分匹配发票余额（CNY）', data.summary.partialInvoiceAmount],
    ['超额银行流水余额（CNY）', data.summary.excessBankTransactionAmount],
    ['异常行数', data.summary.exceptionCount],
  ]);

  addRows(workbook.addWorksheet('匹配组'),
    ['匹配组ID', '类型', '状态', '方向', '发票ID', '银行流水ID', '账簿分录ID', '发票总额', '流水总额', '已分摊', '发票余额', '流水余额', '仅建组'],
    data.groups.map((group) => [
      group.id, group.kind, group.status, group.direction, group.invoiceIds.join(', '), group.bankTransactionIds.join(', '),
      group.ledgerEntryIds.join(', '), group.invoiceTotal, group.bankTotal, group.matchedAmount,
      group.invoiceRemainder, group.bankRemainder, group.groupOnly ? '是' : '否',
    ]));

  addRows(workbook.addWorksheet('分摊'), ['匹配组ID', '发票ID', '银行流水ID', '金额（CNY）', '发票来源', '流水来源'],
    data.allocations.map((allocation) => [
      allocationGroupId(data, allocation.invoiceId, allocation.bankTransactionId), allocation.invoiceId,
      allocation.bankTransactionId, allocation.amount,
      data.invoices.find((record) => record.id === allocation.invoiceId)?.source.address ?? '',
      data.bankTransactions.find((record) => record.id === allocation.bankTransactionId)?.source.address ?? '',
    ]));

  addRows(workbook.addWorksheet('异常'), ['代码', '级别', '记录ID', '候选组ID', '来源单元格', '说明'],
    data.exceptions.map((exception) => [
      exception.code, exception.severity, exception.recordIds.join(', '), exception.candidateIds.join(', '),
      exception.sourceRefs.map((source) => source.address).join(', '), exception.message,
    ]));

  const sourceRows: Array<Array<string | number>> = [];
  for (const invoice of data.invoices) sourceRows.push([
    'invoice', invoice.id, invoice.businessKey ?? '', invoice.invoiceNumber, invoice.amount, invoice.direction,
    invoice.date ?? '', invoice.counterparty ?? '', invoice.source.address, JSON.stringify(invoice.fieldSources ?? {}),
    sourceHashes(result, 'invoice', invoice.source.sheet),
  ]);
  for (const bank of data.bankTransactions) sourceRows.push([
    'bank', bank.id, bank.businessKey ?? '', bank.invoiceNumber ?? '', bank.amount, bank.direction,
    bank.date ?? '', bank.counterparty ?? '', bank.source.address, JSON.stringify(bank.fieldSources ?? {}),
    sourceHashes(result, 'bank', bank.source.sheet),
  ]);
  for (const entry of data.ledgerEntries) sourceRows.push([
    'ledger', entry.id, entry.businessKey ?? '', entry.invoiceId ?? '', entry.amount, entry.direction,
    entry.date ?? '', entry.matchGroupId ?? '', entry.source.address, JSON.stringify(entry.fieldSources ?? {}),
    sourceHashes(result, 'ledger', entry.source.sheet),
  ]);
  addRows(workbook.addWorksheet('明细'),
    ['类型', '记录ID', '业务键', '发票号或引用', '金额（CNY）', '方向', '日期', '对手方或匹配组', '主来源', '字段来源JSON', '来源文件SHA256'],
    sourceRows);
  addRows(workbook.addWorksheet('来源'),
    ['来源ID', '类型', '文件名', 'Sheet', '范围', '首行表头', '有效记录数', '原件SHA256', '快照路径', '来源警告'],
    result.sources.map((source) => [
      source.id, source.kind, source.name, source.sheet, source.range, source.hasHeader ? '是' : '否',
      source.recordCount, source.sha256, source.snapshotPath, source.warnings.join('；'),
    ]));

  const bytes = await workbook.xlsx.writeBuffer();
  return Buffer.from(bytes);
}

export async function financeExplanationBuffer(result: FinanceReconciliationResult): Promise<Buffer> {
  const revisionLines = [
    '',
    '## 版本与人工复核',
    '',
    `- 任务：${result.taskId}`,
    `-  lineage / revision：${result.lineageId} / v${result.revision}`,
    `- 金额修订：${result.amountOverrides.length} 项；映射修订：${result.mappingOverrides.length} 项；人工分摊：${result.manualAllocations.length} 项`,
    `- 已记录复核决定：${result.reviewDecisions.length} 项`,
  ];
  return plainMarkdownToDocxBuffer(reconciliationToMarkdown(result.reconciliation) + revisionLines.join('\n'));
}

async function listRelativeFiles(root: string): Promise<string[]> {
  const output: string[] = [];
  const walk = async (directory: string): Promise<void> => {
    const entries = await fs.readdir(directory, { withFileTypes: true });
    entries.sort((left, right) => left.name.localeCompare(right.name));
    for (const entry of entries) {
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) await walk(absolute);
      else if (entry.isFile()) output.push(path.relative(root, absolute).split(path.sep).join('/'));
    }
  };
  await walk(root);
  return output;
}

/** Files are completely generated in staging, then linked with no overwrite semantics. */
export async function publishFinanceDirectory(staging: string, final: string): Promise<void> {
  await fs.mkdir(final, { recursive: false, mode: 0o700 });
  for (const relative of await listRelativeFiles(staging)) {
    const destination = path.join(final, relative);
    await fs.mkdir(path.dirname(destination), { recursive: true, mode: 0o700 });
    await fs.link(path.join(staging, relative), destination);
  }
}

function artifactKind(relativePath: string): FinanceDeliveryArtifact['kind'] {
  if (relativePath === FINANCE_WORKBOOK_NAME) return 'workbook';
  if (relativePath === FINANCE_EXPLANATION_NAME) return 'explanation';
  return 'run';
}

function recordFromManifest(
  manifest: FinanceDeliveryManifest,
  directory: string,
  archive: FileInfo,
  archiveSha256: string,
  files: Map<string, FileInfo>,
): FinanceDeliveryRecord {
  const workbook = files.get(FINANCE_WORKBOOK_NAME);
  const explanation = files.get(FINANCE_EXPLANATION_NAME);
  const run = files.get(FINANCE_RUN_NAME);
  if (!workbook || !explanation || !run) throw new Error('已发布 generation 缺少核心成果');
  return {
    generationId: manifest.generationId,
    sourceTaskId: manifest.sourceTaskId,
    lineageId: manifest.lineageId,
    revision: manifest.revision,
    createdAt: manifest.createdAt,
    sourceFingerprint: manifest.sourceFingerprint,
    directory,
    manifestPath: path.join(directory, FINANCE_MANIFEST_NAME),
    workbook,
    explanation,
    run,
    archive,
    archiveSha256,
  };
}

export async function createFinanceGeneration(options: {
  staging: string;
  final: string;
  generationId: string;
  sourceTask: RuntimeTask;
  result: FinanceReconciliationResult;
  signal: AbortSignal;
}): Promise<FinanceDeliveryResult> {
  const { staging, final, generationId, sourceTask, result, signal } = options;
  throwIfFinanceCancelled(signal);
  const workbookPath = path.join(staging, FINANCE_WORKBOOK_NAME);
  const explanationPath = path.join(staging, FINANCE_EXPLANATION_NAME);
  const runPath = path.join(staging, FINANCE_RUN_NAME);
  await writeExclusive(workbookPath, await financeWorkbookBuffer(result));
  throwIfFinanceCancelled(signal);
  await writeExclusive(explanationPath, await financeExplanationBuffer(result));
  const runDocument = {
    schemaVersion: 1,
    generationId,
    task: {
      id: sourceTask.id,
      kind: sourceTask.kind,
      parentTaskId: sourceTask.parentTaskId,
      workspaceId: sourceTask.workspaceId,
    },
    result,
  };
  await writeExclusive(runPath, JSON.stringify(runDocument, null, 2));
  throwIfFinanceCancelled(signal);

  const artifacts: FinanceDeliveryArtifact[] = [];
  for (const relativePath of [FINANCE_WORKBOOK_NAME, FINANCE_EXPLANATION_NAME, FINANCE_RUN_NAME]) {
    const absolute = path.join(staging, relativePath);
    const hashed = await hashFileSha256(absolute);
    artifacts.push({
      kind: artifactKind(relativePath),
      relativePath,
      sha256: hashed.sha256,
      ...(await financeFileInfo(absolute)),
      path: path.join(final, relativePath),
    });
  }
  const createdAt = Date.now();
  const archiveName = `对账交付-v${result.revision}-${generationId}.zip`;
  const manifest: FinanceDeliveryManifest = {
    schemaVersion: 1,
    generationId,
    sourceTaskId: sourceTask.id,
    lineageId: result.lineageId,
    revision: result.revision,
    createdAt,
    sourceFingerprint: result.fingerprint,
    generatorVersion: 'finance-cn-1.0.0',
    archiveName,
    sources: result.sources.map((source) => ({
      id: source.id, kind: source.kind, name: source.name, size: source.size,
      sha256: source.sha256, sheet: source.sheet, range: source.range,
    })),
    artifacts,
    summary: summarizeReconciliation(result.reconciliation),
    warnings: result.warnings,
  };
  const manifestPath = path.join(staging, FINANCE_MANIFEST_NAME);
  await writeExclusive(manifestPath, JSON.stringify(manifest, null, 2));
  throwIfFinanceCancelled(signal);
  const archivePath = path.join(staging, archiveName);
  const archive = await createLegalDeliveryArchive({
    targetPath: archivePath,
    files: [...artifacts.map((artifact) => ({
      path: artifact.relativePath,
      sourcePath: path.join(staging, artifact.relativePath),
      sha256: artifact.sha256,
    })), { path: FINANCE_MANIFEST_NAME, sourcePath: manifestPath }],
  });
  throwIfFinanceCancelled(signal);
  await publishFinanceDirectory(staging, final);

  const files = new Map<string, FileInfo>();
  for (const artifact of artifacts) files.set(artifact.relativePath, await financeFileInfo(path.join(final, artifact.relativePath)));
  const finalArchive = await financeFileInfo(path.join(final, archiveName));
  const record = recordFromManifest(manifest, final, finalArchive, archive.sha256, files);
  return { manifest, record };
}

/** Resume after a crash between hard-link publication and ledger completion. */
export async function readPublishedFinanceGeneration(options: {
  final: string;
  generationId: string;
  sourceTaskId: string;
  sourceFingerprint: string;
}): Promise<FinanceDeliveryResult> {
  const manifestPath = path.join(options.final, FINANCE_MANIFEST_NAME);
  const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8')) as FinanceDeliveryManifest;
  if (manifest.schemaVersion !== 1 || manifest.generationId !== options.generationId
    || manifest.sourceTaskId !== options.sourceTaskId || manifest.sourceFingerprint !== options.sourceFingerprint) {
    throw new Error('已发布 generation 与当前交付任务不一致，拒绝覆盖');
  }
  const files = new Map<string, FileInfo>();
  for (const artifact of manifest.artifacts) {
    validateArchivePath(artifact.relativePath);
    const absolute = path.join(options.final, artifact.relativePath);
    const hashed = await hashFileSha256(absolute);
    if (hashed.sha256 !== artifact.sha256 || hashed.size !== artifact.size) throw new Error(`已发布文件校验失败：${artifact.relativePath}`);
    files.set(artifact.relativePath, await financeFileInfo(absolute));
  }
  if (path.basename(manifest.archiveName) !== manifest.archiveName) throw new Error('已发布归档名称无效');
  const archivePath = path.join(options.final, manifest.archiveName);
  const archiveHash = await hashFileSha256(archivePath);
  const archive = await financeFileInfo(archivePath);
  return { manifest, record: recordFromManifest(manifest, options.final, archive, archiveHash.sha256, files) };
}
