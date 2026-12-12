import { dialog, ipcMain } from 'electron';
import fs from 'fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import ExcelJS from 'exceljs';
import { isSensitiveReadPath, readTextFileDecoded } from '../utils/documentText';
import { profileAnalysisRows, runAnalysis, type AnalysisOperation } from '../../src/features/analysis/dataProfiler';

function parseCsvText(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"') {
        if (text[index + 1] === '"') { cell += '"'; index += 1; }
        else quoted = false;
      } else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === ',' || char === '\t') { row.push(cell); cell = ''; }
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[index + 1] === '\n') index += 1;
      row.push(cell); cell = '';
      if (row.some((value) => value.trim())) rows.push(row);
      row = [];
    } else cell += char;
  }
  row.push(cell);
  if (row.some((value) => value.trim())) rows.push(row);
  return rows;
}

async function readTabularFile(filePath: string): Promise<{ headers: string[]; rows: Array<Record<string, unknown>> }> {
  const resolved = path.resolve(filePath);
  if (isSensitiveReadPath(resolved)) throw new Error('该路径属于系统或凭据目录，已拒绝读取');
  const stat = await fs.stat(resolved);
  if (!stat.isFile() || stat.size > 50 * 1024 * 1024) throw new Error('数据文件过大或不存在（上限 50 MB）');
  const ext = path.extname(resolved).toLowerCase();
  if (ext === '.xlsx' || ext === '.xlsm') {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(resolved);
    const sheet = workbook.worksheets[0];
    if (!sheet) return { headers: [], rows: [] };
    const headers = sheet.getRow(1).values as unknown[];
    const names = headers.map((value, index) => String(value ?? `列${index + 1}`));
    const rows: Array<Record<string, unknown>> = [];
    sheet.eachRow((row, rowNumber) => {
      if (rowNumber === 1) return;
      const values = row.values as unknown[];
      if (!values.some((value) => value !== null && value !== undefined && String(value).trim() !== '')) return;
      rows.push(Object.fromEntries(names.map((name, index) => [name, values[index + 1]])));
    });
    return { headers: names, rows };
  }
  if (!['.csv', '.tsv', '.txt'].includes(ext)) throw new Error('请选择 CSV、TSV、TXT、XLSX 或 XLSM 数据文件');
  const text = await readTextFileDecoded(resolved);
  const matrix = parseCsvText(text);
  const names = matrix[0]?.map((value, index) => value.trim() || `列${index + 1}`) ?? [];
  const rows = matrix.slice(1).map((values) => Object.fromEntries(names.map((name, index) => [name, values[index] ?? ''])));
  return { headers: names, rows };
}

function operationOf(value: unknown): AnalysisOperation {
  return ['count', 'sum', 'avg', 'min', 'max'].includes(String(value)) ? value as AnalysisOperation : 'count';
}

function excelColumn(index: number): string {
  let value = index + 1;
  let output = '';
  while (value > 0) {
    const remainder = (value - 1) % 26;
    output = String.fromCharCode(65 + remainder) + output;
    value = Math.floor((value - 1) / 26);
  }
  return output;
}

ipcMain.handle('analysis:choose', async () => {
  const result = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: '数据文件', extensions: ['csv', 'tsv', 'txt', 'xlsx', 'xlsm'] }] });
  return result.canceled || !result.filePaths[0] ? null : result.filePaths[0];
});

ipcMain.handle('analysis:inspect', async (_event, arg: { path: string }) => {
  try {
    const { headers, rows } = await readTabularFile(String(arg?.path || ''));
    const { profiles, duplicates } = profileAnalysisRows(rows);
    return { ok: true as const, columns: headers, rows: rows.slice(0, 100), profiles, totalRows: rows.length, duplicates };
  } catch (error) {
    return { ok: false as const, error: error instanceof Error ? error.message : String(error) };
  }
});

ipcMain.handle('analysis:run', async (_event, arg: { path: string; groupBy?: string; metric?: string; operation?: AnalysisOperation }) => {
  try {
    const { rows } = await readTabularFile(String(arg?.path || ''));
    const result = runAnalysis(rows, { groupBy: arg?.groupBy || undefined, metric: arg?.metric || undefined, operation: operationOf(arg?.operation) });
    return { ok: true as const, result };
  } catch (error) {
    return { ok: false as const, error: error instanceof Error ? error.message : String(error) };
  }
});

ipcMain.handle('analysis:export', async (_event, arg: { path: string; groupBy?: string; metric?: string; operation?: AnalysisOperation; defaultName?: string }) => {
  try {
    const { headers, rows } = await readTabularFile(String(arg?.path || ''));
    const operation = operationOf(arg?.operation);
    const result = runAnalysis(rows, { groupBy: arg?.groupBy, metric: arg?.metric, operation });
    const { canceled, filePath } = await dialog.showSaveDialog({ defaultPath: `${arg?.defaultName || '数据分析'}.xlsx`, filters: [{ name: 'Excel', extensions: ['xlsx'] }] });
    if (canceled || !filePath) return { ok: false as const, canceled: true };
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'MyAgent';
    workbook.created = new Date();
    const detail = workbook.addWorksheet('明细');
    detail.addRow(headers);
    for (const row of rows) detail.addRow(headers.map((header) => row[header] ?? ''));
    detail.getRow(1).font = { bold: true };
    detail.views = [{ state: 'frozen', ySplit: 1 }];
    const summary = workbook.addWorksheet('汇总');
    summary.addRow(['分组', '行数', '求和', '平均', '最小', '最大']);
    summary.getRow(1).font = { bold: true };
    const groupColumn = arg?.groupBy ? headers.indexOf(arg.groupBy) : -1;
    const metricColumn = arg?.metric ? headers.indexOf(arg.metric) : -1;
    if (arg?.groupBy && groupColumn < 0) throw new Error('分组字段不存在');
    if (arg?.metric && metricColumn < 0) throw new Error('指标字段不存在');
    const groupLetter = groupColumn >= 0 ? excelColumn(groupColumn) : '';
    const metricLetter = metricColumn >= 0 ? excelColumn(metricColumn) : '';
    for (const [index, group] of result.groups.entries()) {
      const rowNumber = index + 2;
      const row = summary.getRow(rowNumber);
      row.getCell(1).value = group.group;
      if (groupColumn >= 0) {
        const criteria = `明细!$${groupLetter}:$${groupLetter},A${rowNumber}`;
        if (operation === 'count') row.getCell(2).value = { formula: `COUNTIF(${criteria})` };
        else if (operation === 'sum') row.getCell(3).value = { formula: `SUMIF(${criteria},明细!$${metricLetter}:$${metricLetter})` };
        else if (operation === 'avg') row.getCell(4).value = { formula: `AVERAGEIF(${criteria},明细!$${metricLetter}:$${metricLetter})` };
        else if (operation === 'min') row.getCell(5).value = { formula: `MINIFS(明细!$${metricLetter}:$${metricLetter},${criteria})` };
        else row.getCell(6).value = { formula: `MAXIFS(明细!$${metricLetter}:$${metricLetter},${criteria})` };
      } else {
        if (operation === 'count') row.getCell(2).value = { formula: `COUNT(明细!$${metricLetter || 'A'}:$${metricLetter || 'A'})` };
        else if (operation === 'sum') row.getCell(3).value = { formula: `SUM(明细!$${metricLetter}:$${metricLetter})` };
        else if (operation === 'avg') row.getCell(4).value = { formula: `AVERAGE(明细!$${metricLetter}:$${metricLetter})` };
        else if (operation === 'min') row.getCell(5).value = { formula: `MIN(明细!$${metricLetter}:$${metricLetter})` };
        else row.getCell(6).value = { formula: `MAX(明细!$${metricLetter}:$${metricLetter})` };
      }
      row.commit();
    }
    const trace = workbook.addWorksheet('计算说明');
    trace.addRow(['计算过程']);
    result.trace.forEach((line) => trace.addRow([line]));
    trace.addRow(['由 MyAgent 主进程确定性计算；未调用模型计算金额']);
    const chart = workbook.addWorksheet('图表数据');
    chart.addRow(['分组', '数值']);
    result.chartData.labels.forEach((label, index) => chart.addRow([label, result.chartData.values[index]]));
    summary.columns.forEach((column) => { column.width = 18; });
    const temporary = `${filePath}.${randomUUID()}.tmp`;
    try {
      await workbook.xlsx.writeFile(temporary);
      await fs.chmod(temporary, 0o644).catch(() => {});
      await fs.rename(temporary, filePath);
    } finally {
      await fs.unlink(temporary).catch(() => {});
    }
    return { ok: true as const, path: filePath };
  } catch (error) {
    return { ok: false as const, error: error instanceof Error ? error.message : String(error) };
  }
});
