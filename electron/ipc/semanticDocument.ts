import fs from 'node:fs/promises';
import path from 'node:path';
import mammoth from 'mammoth';
import { unzipSync } from 'fflate';
import { isSensitiveReadPath, readTextFileDecoded } from '../utils/documentText';
import { extractPdfPages } from '../document-workbench/pdf';
import { columnName, readWorkbook, scalarCell } from '../document-workbench/table';
import type { DocumentSide, DocumentWarning, FileEntry, SemanticDocument, StructuredCell, StructuredTable } from '../../src/features/semanticDiff/types';

const MAX_DOCUMENT_BYTES = 80 * 1024 * 1024;
const MAX_SHEETS = 15;
const MAX_ROWS = 2_000;
const MAX_COLS = 100;
const MAX_TEXT_CHARS = 300_000;
const MAX_TEXT_LINES = 2_000;

function htmlText(value: string): string {
  return value.replace(/<[^>]+>/g, ' ').replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (match, entity: string) => {
    if (entity.startsWith('#x')) return String.fromCodePoint(Number.parseInt(entity.slice(2), 16));
    if (entity.startsWith('#')) return String.fromCodePoint(Number.parseInt(entity.slice(1), 10));
    return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[entity] ?? match;
  }).replace(/\s+/g, ' ').trim();
}

function embeddedFiles(bytes: Uint8Array, prefix: string): FileEntry[] {
  try {
    const entries = unzipSync(bytes);
    return Object.keys(entries).filter((name) => name.startsWith(prefix) && !name.endsWith('/')).map((name) => ({ name: path.basename(name), path: name, excerpt: `内嵌附件：${name}` }));
  } catch { return []; }
}

function textSegments(text: string, page?: number): { segments: Array<{ text: string; line: number; page?: number }>; lineCount: number } {
  const segments: Array<{ text: string; line: number; page?: number }> = [];
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  lines.forEach((line, index) => { if (line.trim()) segments.push({ text: line.trim(), line: index + 1, ...(page ? { page } : {}) }); });
  return { segments, lineCount: lines.length };
}

function markdownTables(lines: string[]): StructuredTable[] {
  const tables: StructuredTable[] = [];
  let index = 0;
  while (index < lines.length) {
    if (!/^\s*\|.*\|\s*$/.test(lines[index])) { index += 1; continue; }
    const start = index;
    const rows: StructuredCell[][] = [];
    while (index < lines.length && /^\s*\|.*\|\s*$/.test(lines[index])) {
      const raw = lines[index].trim().slice(1, -1);
      const values = raw.split('|').map((value) => value.trim());
      if (!values.every((value) => /^:?-{3,}:?$/.test(value))) {
        rows.push(values.map((value, column) => ({ value, cell: `${columnName(column + 1)}${rows.length + 1}`, line: index + 1, excerpt: lines[index].trim() })));
      }
      index += 1;
    }
    if (rows.length) tables.push({ id: `text-table-${start + 1}`, sheet: `文本表格 ${tables.length + 1}`, line: start + 1, rows });
  }
  return tables;
}

async function readTextDocument(filePath: string): Promise<SemanticDocument> {
  const raw = await readTextFileDecoded(filePath);
  const text = raw.slice(0, MAX_TEXT_CHARS);
  const allLines = text.replace(/\r\n?/g, '\n').split('\n');
  const lines = allLines.slice(0, MAX_TEXT_LINES);
  const tableLines = new Set<number>();
  lines.forEach((line, index) => { if (/^\s*\|.*\|\s*$/.test(line)) tableLines.add(index + 1); });
  const warnings: DocumentWarning[] = raw.length > MAX_TEXT_CHARS || allLines.length > MAX_TEXT_LINES
    ? [{ kind: 'truncation', message: `文本仅处理前 ${lines.length} 行、最多 ${MAX_TEXT_CHARS} 字`, path: filePath }]
    : [];
  return {
    path: filePath,
    segments: lines.flatMap((line, index) => line.trim() && !tableLines.has(index + 1) ? [{ text: line.trim(), line: index + 1 }] : []),
    tables: markdownTables(lines), attachments: [], warnings,
  };
}

function xmlParagraphs(xml: string): string[] {
  const paragraphs: string[] = [];
  const pattern = /<w:p\b[^>]*>([\s\S]*?)<\/w:p>/gi;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(xml))) {
    const text = htmlText(match[1]);
    if (text) paragraphs.push(text);
  }
  return paragraphs;
}

function readDocxAuxiliary(buffer: Buffer, rawText: string, startLine: number, warnings: DocumentWarning[]): Array<SemanticDocument['segments'][number]> {
  const segments: Array<SemanticDocument['segments'][number]> = [];
  let line = startLine;
  try {
    const entries = unzipSync(new Uint8Array(buffer));
    const decoder = new TextDecoder();
    const add = (text: string, id: string) => {
      if (!text.trim()) return;
      line += 1;
      segments.push({ text: text.trim(), line, id });
    };
    const documentXml = entries['word/document.xml'] ? decoder.decode(entries['word/document.xml']) : '';
    const textboxes = documentXml.match(/<w:txbxContent\b[^>]*>[\s\S]*?<\/w:txbxContent>/gi) ?? [];
    for (const [index, block] of textboxes.entries()) {
      for (const text of xmlParagraphs(block)) if (!rawText.includes(text)) add(`[文本框 ${index + 1}] ${text}`, `document.xml#textbox-${index + 1}`);
    }
    if (/<w:(?:ins|del)\b/i.test(documentXml)) {
      warnings.push({ kind: 'other', message: '文档包含 Word 修订标记；可见正文与删除内容已分开提取，请人工复核修订状态' });
      const deleted = documentXml.match(/<w:del\b[^>]*>[\s\S]*?<\/w:del>/gi) ?? [];
      for (const [index, block] of deleted.entries()) {
        const text = htmlText(block);
        if (text && !rawText.includes(text)) add(`[修订删除 ${index + 1}] ${text}`, `document.xml#revision-deleted-${index + 1}`);
      }
    }
    const auxiliary = Object.keys(entries).filter((name) => /^word\/(?:header\d+|footer\d+|footnotes|endnotes|comments)\.xml$/i.test(name)).sort();
    for (const name of auxiliary) {
      for (const text of xmlParagraphs(decoder.decode(entries[name]))) add(`[${name}] ${text}`, name);
    }
  } catch {
    warnings.push({ kind: 'parsing', message: '无法读取 Word OOXML 辅助内容（页眉页脚、脚注、批注或修订）' });
  }
  return segments;
}

async function readDocxDocument(filePath: string): Promise<SemanticDocument> {
  const buffer = await fs.readFile(filePath);
  const [raw, html] = await Promise.all([mammoth.extractRawText({ buffer }), mammoth.convertToHtml({ buffer })]);
  const warnings: DocumentWarning[] = [...raw.messages, ...html.messages].map((message) => ({ kind: 'parsing', message: message.message, path: filePath }));
  const rawText = (raw.value || '').slice(0, MAX_TEXT_CHARS);
  const allLines = rawText.replace(/\r\n?/g, '\n').split('\n');
  const lines = allLines.slice(0, MAX_TEXT_LINES);
  if ((raw.value || '').length > MAX_TEXT_CHARS || allLines.length > MAX_TEXT_LINES) warnings.push({ kind: 'truncation', message: `Word 正文仅处理前 ${lines.length} 行、最多 ${MAX_TEXT_CHARS} 字`, path: filePath });
  const tables: StructuredTable[] = [];
  const tablePattern = /<table\b[^>]*>([\s\S]*?)<\/table>/gi;
  let tableMatch: RegExpExecArray | null;
  while ((tableMatch = tablePattern.exec(html.value))) {
    const rows: StructuredCell[][] = [];
    const rowPattern = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
    let rowMatch: RegExpExecArray | null;
    while ((rowMatch = rowPattern.exec(tableMatch[1]))) {
      const cells: StructuredCell[] = [];
      const cellPattern = /<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi;
      let cellMatch: RegExpExecArray | null;
      while ((cellMatch = cellPattern.exec(rowMatch[1]))) {
        const value = htmlText(cellMatch[1]);
        const line = lines.findIndex((item) => value && item.includes(value));
        cells.push({ value, cell: `${columnName(cells.length + 1)}${rows.length + 1}`, ...(line >= 0 ? { line: line + 1, excerpt: lines[line].trim() } : { excerpt: value }) });
      }
      if (cells.length) rows.push(cells);
    }
    if (rows.length) tables.push({ id: `docx-table-${tables.length + 1}`, sheet: `Word 表格 ${tables.length + 1}`, rows });
  }
  if (/(?:rowspan|colspan)=/i.test(html.value)) warnings.push({ kind: 'other', message: 'Word 表格包含合并单元格，已按解析后的单元格顺序记录，请复核对应位置' });
  const segments = [...textSegments(lines.join('\n')).segments, ...readDocxAuxiliary(buffer, raw.value || '', lines.length, warnings)];
  return {
    path: filePath, segments, tables,
    attachments: embeddedFiles(buffer, 'word/embeddings/'), warnings,
  };
}

async function readPdfDocument(filePath: string, signal?: AbortSignal): Promise<SemanticDocument> {
  const result = await extractPdfPages(filePath, { signal, ocr: true });
  const segments: Array<SemanticDocument['segments'][number]> = [];
  const warnings: DocumentWarning[] = [];
  let line = 0;
  for (const page of result.pages) {
    for (const segment of page.text.replace(/\r\n?/g, '\n').split('\n')) {
      line += 1;
      if (segment.trim()) segments.push({ text: segment.trim(), line, page: page.page });
    }
    if (page.method === 'ocr') warnings.push({ kind: 'ocr', message: `第 ${page.page} 页使用 OCR${page.confidence !== undefined ? `，置信度 ${Math.round(page.confidence)}%` : ''}`, path: filePath, page: page.page });
    if (page.method === 'failed') warnings.push({ kind: 'parsing', message: `第 ${page.page} 页解析失败：${page.error || '未知错误'}`, path: filePath, page: page.page });
    if (page.warning) warnings.push({ kind: 'other', message: `第 ${page.page} 页：${page.warning}`, path: filePath, page: page.page });
  }
  if (result.truncated) warnings.push({ kind: 'truncation', message: `PDF 仅处理前 ${result.pages.length}/${result.totalPages} 页`, path: filePath });
  return { path: filePath, segments, warnings };
}

async function readWorkbookDocument(filePath: string, signal?: AbortSignal): Promise<SemanticDocument> {
  const workbook = await readWorkbook(filePath, { signal });
  const tables: StructuredTable[] = [];
  const warnings: DocumentWarning[] = [];
  const cellWarnings = new Set<string>();
  for (const sheet of workbook.worksheets.slice(0, MAX_SHEETS)) {
    const rows: StructuredCell[][] = [];
    const rowLimit = Math.min(sheet.rowCount, MAX_ROWS);
    const colLimit = Math.min(sheet.columnCount, MAX_COLS);
    for (let rowNumber = 1; rowNumber <= rowLimit; rowNumber += 1) {
      if (rowNumber % 100 === 0 && signal?.aborted) throw new Error('DOCUMENT_CANCELED');
      const row: StructuredCell[] = [];
      let hasValue = false;
      for (let column = 1; column <= colLimit; column += 1) {
        const cell = sheet.getCell(rowNumber, column);
        const value = scalarCell(cell, cellWarnings);
        if (value !== null && String(value).trim()) hasValue = true;
        row.push({ value: String(value ?? ''), cell: cell.address, line: rowNumber, excerpt: `${sheet.name}!${cell.address}` });
      }
      if (hasValue) rows.push(row);
    }
    tables.push({ id: `sheet-${sheet.id}`, sheet: sheet.name, rows });
    if (sheet.rowCount > MAX_ROWS || sheet.columnCount > MAX_COLS) warnings.push({ kind: 'truncation', message: `${sheet.name} 超出 ${MAX_ROWS} 行或 ${MAX_COLS} 列，已截断`, path: filePath, sheet: sheet.name });
  }
  if (workbook.worksheets.length > MAX_SHEETS) warnings.push({ kind: 'truncation', message: `仅处理前 ${MAX_SHEETS}/${workbook.worksheets.length} 个工作表`, path: filePath });
  for (const message of cellWarnings) warnings.push({ kind: 'parsing', message, path: filePath });
  const bytes = /\.(xlsx|xlsm)$/i.test(filePath) ? new Uint8Array(await fs.readFile(filePath)) : new Uint8Array();
  return { path: filePath, segments: [], tables, warnings, attachments: bytes.length ? embeddedFiles(bytes, 'xl/embeddings/') : [] };
}

export async function readSemanticDocument(inputPath: string, _side: DocumentSide, signal?: AbortSignal): Promise<SemanticDocument> {
  const filePath = await fs.realpath(path.resolve(inputPath));
  if (isSensitiveReadPath(filePath)) throw new Error('该路径属于系统或凭据目录，已拒绝读取');
  const stat = await fs.stat(filePath);
  if (!stat.isFile() || stat.size > MAX_DOCUMENT_BYTES) throw new Error('文档不存在或超过 80MB 上限');
  const ext = path.extname(filePath).toLowerCase();
  if (signal?.aborted) throw new Error('DOCUMENT_CANCELED');
  if (['.md', '.markdown', '.txt'].includes(ext)) return readTextDocument(filePath);
  if (ext === '.docx') return readDocxDocument(filePath);
  if (ext === '.pdf') return readPdfDocument(filePath, signal);
  if (['.xlsx', '.xlsm', '.csv'].includes(ext)) return readWorkbookDocument(filePath, signal);
  if (['.doc', '.xls'].includes(ext)) throw new Error('旧版 Office 格式请先另存为 DOCX 或 XLSX');
  throw new Error('语义比较支持 MD、TXT、DOCX、PDF、XLSX、XLSM、CSV');
}
