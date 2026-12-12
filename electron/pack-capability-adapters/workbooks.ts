import path from 'node:path';
import ExcelJS from 'exceljs';
import type { CapabilityExecutionContext } from '../pack-host';
import { readStrictTable } from '../pack-capabilities';
import {
  columnName,
  MAX_DATA_COLS,
  MAX_DATA_ROWS,
  readWorkbook,
  scalarCell,
} from '../document-workbench/table';
import { hashFile, writeExclusiveBuffer } from '../pack-capabilities/io';
import { throwIfAborted } from '../pack-capabilities/errors';
import {
  array,
  authorizedSource,
  beginIdempotentArtifact,
  generatedArtifactType,
  IDEMPOTENT_WRITE,
  MAX_BYTES,
  outputRoot,
  record,
  rootContext,
  safeId,
  text,
  type AdapterExecution,
  type Json,
} from './shared';

export async function workbookDiscover(input: unknown, context: CapabilityExecutionContext, execution: AdapterExecution) {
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

export async function tablePreview(input: unknown, context: CapabilityExecutionContext) {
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
  const textValue = String(value ?? '');
  return [...textValue].reduce((width, character) => width + (character.charCodeAt(0) > 0xff ? 2 : 1), 0);
}

export async function workbookCreate(input: unknown, context: CapabilityExecutionContext, execution: AdapterExecution) {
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
