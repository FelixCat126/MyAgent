import { dialog, ipcMain } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import { buildRedlineReportInWorker } from './documentAnalysisWorker';
import { redlineToDocxBuffer } from '../../src/features/redline/docx';
import { REDLINE_IPC_CHANNELS } from '../../src/features/redline/api';
import {
  REDLINE_MAX_VERSIONS,
  REDLINE_MIN_VERSIONS,
  type RedlineExportRequest,
  type RedlineExportResponse,
  type RedlineReport,
  type RedlineRunResponse,
  type ReviewDecisionMap,
} from '../../src/features/redline/types';
import type { SemanticDocument } from '../../src/features/semanticDiff/types';
import { readSemanticDocument } from './semanticDocument';

function normalizedPaths(input: unknown): string[] {
  const value = Array.isArray(input)
    ? input
    : input && typeof input === 'object' && Array.isArray((input as { paths?: unknown }).paths)
      ? (input as { paths: unknown[] }).paths
      : [];
  return value.map((item) => String(item || '').trim());
}

export async function runRedlinePaths(input: readonly string[]): Promise<RedlineReport> {
  const paths = normalizedPaths(input);
  if (paths.length < REDLINE_MIN_VERSIONS || paths.length > REDLINE_MAX_VERSIONS || paths.some((item) => !item)) {
    throw new Error(`请按顺序选择 ${REDLINE_MIN_VERSIONS}–${REDLINE_MAX_VERSIONS} 个文档版本`);
  }
  const documents: SemanticDocument[] = [];
  for (let index = 0; index < paths.length; index += 1) {
    const filePath = paths[index];
    if (!filePath) throw new Error('文档路径为空');
    documents.push(await readSemanticDocument(filePath, index % 2 === 0 ? 'left' : 'right'));
  }
  return buildRedlineReportInWorker(documents);
}

function validReport(value: unknown): value is RedlineReport {
  if (!value || typeof value !== 'object') return false;
  const report = value as Partial<RedlineReport>;
  return Array.isArray(report.versions)
    && report.versions.length >= REDLINE_MIN_VERSIONS
    && report.versions.length <= REDLINE_MAX_VERSIONS
    && Array.isArray(report.comparisons)
    && report.comparisons.length === report.versions.length - 1
    && Array.isArray(report.timeline)
    && Array.isArray(report.changes);
}

export async function writeRedlineDocxFile(
  report: RedlineReport,
  outputPath: string,
  decisions: ReviewDecisionMap = {},
): Promise<string> {
  const requested = String(outputPath || '').trim();
  if (!requested) throw new Error('DOCX 输出路径为空');
  const resolved = path.resolve(requested);
  const finalPath = path.extname(resolved).toLowerCase() === '.docx' ? resolved : `${resolved}.docx`;
  const bytes = await redlineToDocxBuffer(report, decisions);
  if (bytes.byteLength === 0) throw new Error('DOCX 生成结果为空');
  await fs.writeFile(finalPath, bytes);
  return finalPath;
}

ipcMain.handle(REDLINE_IPC_CHANNELS.choose, async (): Promise<string[]> => {
  const result = await dialog.showOpenDialog({
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: '可审查文档', extensions: ['md', 'markdown', 'txt', 'docx', 'pdf', 'xlsx', 'xlsm', 'csv'] }],
  });
  return result.canceled ? [] : result.filePaths;
});

ipcMain.handle(
  REDLINE_IPC_CHANNELS.run,
  async (_event, arg: string[] | { paths: string[] }): Promise<RedlineRunResponse> => {
    try {
      const report = await runRedlinePaths(normalizedPaths(arg));
      return { ok: true, report };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  },
);

ipcMain.handle(
  REDLINE_IPC_CHANNELS.exportDocx,
  async (_event, arg: RedlineExportRequest): Promise<RedlineExportResponse> => {
    if (!validReport(arg?.report)) return { ok: false, error: '红线报告无效，请重新运行多版本比较' };
    try {
      const destination = process.env.MYAGENT_TEST_MODE === '1' && arg.outputPath ? arg.outputPath : await dialog.showSaveDialog({
        defaultPath: 'redline-report.docx',
        filters: [{ name: 'Word 视觉红线报告', extensions: ['docx'] }],
      }).then((result) => result.canceled ? null : result.filePath);
      if (!destination) return { ok: false, canceled: true };
      const outputPath = await writeRedlineDocxFile(arg.report, destination, arg.decisions || {});
      return { ok: true, path: outputPath };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  },
);
