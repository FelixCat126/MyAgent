import { dialog, ipcMain } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import { REPORT_STUDIO_IPC_CHANNELS } from '../../src/features/reportStudio/api';
import { reportToDocxBuffer } from '../../src/features/reportStudio/docx';
import { reportToMarkdown } from '../../src/features/reportStudio/markdown';
import { normalizeReportDraft } from '../../src/features/reportStudio/model';
import type { ReportDraft, ReportExportRequest, ReportExportResponse } from '../../src/features/reportStudio/types';
import { documentBuffer } from '../utils/documentBuffer';

function requestDraft(arg: ReportExportRequest | undefined): ReportDraft {
  if (!arg || typeof arg !== 'object' || !arg.draft || typeof arg.draft !== 'object' || !Array.isArray(arg.draft.blocks)) {
    throw new Error('报告草稿无效，请保存后重试');
  }
  return normalizeReportDraft(arg.draft);
}

function safeFileName(value: string): string {
  return value.replace(/[<>:"/\\|?*\u0000-\u001F]/g, '-').trim().slice(0, 120) || 'report-studio';
}

function outputPath(requested: string, extension: 'docx' | 'pdf'): string {
  const value = String(requested || '').trim();
  if (!value) throw new Error(`${extension.toUpperCase()} 输出路径为空`);
  const resolved = path.resolve(value);
  return path.extname(resolved).toLowerCase() === `.${extension}` ? resolved : `${resolved}.${extension}`;
}

export async function writeReportStudioDocxFile(draft: ReportDraft, requestedPath: string): Promise<string> {
  const finalPath = outputPath(requestedPath, 'docx');
  const bytes = await reportToDocxBuffer(draft);
  if (!bytes.byteLength) throw new Error('DOCX 生成结果为空');
  await fs.writeFile(finalPath, bytes);
  return finalPath;
}

export async function writeReportStudioPdfFile(draft: ReportDraft, requestedPath: string): Promise<string> {
  const finalPath = outputPath(requestedPath, 'pdf');
  const normalized = normalizeReportDraft(draft);
  // Reuse the established native Chromium PDF pipeline without changing DocumentWorkbench.
  const bytes = await documentBuffer({
    format: 'pdf',
    content: reportToMarkdown(normalized),
    defaultBaseName: safeFileName(normalized.title),
  });
  if (!bytes.length) throw new Error('PDF 生成结果为空');
  await fs.writeFile(finalPath, bytes);
  return finalPath;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

ipcMain.handle(REPORT_STUDIO_IPC_CHANNELS.exportDocx, async (_event, arg: ReportExportRequest): Promise<ReportExportResponse> => {
  let draft: ReportDraft;
  try {
    draft = requestDraft(arg);
  } catch (error) {
    return { ok: false, error: errorMessage(error) };
  }
  try {
    const destination = process.env.MYAGENT_TEST_MODE === '1' && arg.outputPath ? arg.outputPath : await dialog.showSaveDialog({
      title: '导出原生 Word 报告',
      defaultPath: `${safeFileName(draft.title)}.docx`,
      filters: [{ name: 'Word 文档（含原生修订）', extensions: ['docx'] }],
    }).then((result) => result.canceled ? null : result.filePath);
    if (!destination) return { ok: false, canceled: true };
    return { ok: true, path: await writeReportStudioDocxFile(draft, destination) };
  } catch (error) {
    return { ok: false, error: errorMessage(error) };
  }
});

ipcMain.handle(REPORT_STUDIO_IPC_CHANNELS.exportPdf, async (_event, arg: ReportExportRequest): Promise<ReportExportResponse> => {
  let draft: ReportDraft;
  try {
    draft = requestDraft(arg);
  } catch (error) {
    return { ok: false, error: errorMessage(error) };
  }
  try {
    const destination = process.env.MYAGENT_TEST_MODE === '1' && arg.outputPath ? arg.outputPath : await dialog.showSaveDialog({
      title: '导出 PDF 报告',
      defaultPath: `${safeFileName(draft.title)}.pdf`,
      filters: [{ name: 'PDF 文档', extensions: ['pdf'] }],
    }).then((result) => result.canceled ? null : result.filePath);
    if (!destination) return { ok: false, canceled: true };
    return { ok: true, path: await writeReportStudioPdfFile(draft, destination) };
  } catch (error) {
    return { ok: false, error: errorMessage(error) };
  }
});
