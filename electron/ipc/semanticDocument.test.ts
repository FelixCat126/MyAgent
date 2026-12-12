// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { Document, Packer, Paragraph, Table, TableCell, TableRow } from 'docx';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { readSemanticDocument } from './semanticDocument';

let fixture = '';
beforeEach(async () => { fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-semantic-reader-')); });
afterEach(async () => { await fs.rm(fixture, { recursive: true, force: true }); });

describe('semantic document adapters', () => {
  it('retains text lines, markdown table cells and attachment references', async () => {
    const file = path.join(fixture, 'contract.md');
    await fs.writeFile(file, '第一条 甲方应在2026年4月5日前交付。\n附件：验收单.pdf\n| 项目 | 金额 |\n| --- | --- |\n| 设备 | 100.00 元 |');
    const document = await readSemanticDocument(file, 'left');
    expect(document.segments[0]).toMatchObject({ line: 1, text: expect.stringContaining('2026年4月5日') });
    expect(document.tables?.[0].rows[1][1]).toMatchObject({ value: '100.00 元', cell: 'B2', line: 5 });
    expect(document.path).toBe(await fs.realpath(file));
  });

  it('extracts DOCX paragraphs and real table cells', async () => {
    const file = path.join(fixture, 'contract.docx');
    const doc = new Document({ sections: [{ children: [new Paragraph('第一条 甲方交付设备'), new Table({ rows: [new TableRow({ children: [new TableCell({ children: [new Paragraph('金额')] }), new TableCell({ children: [new Paragraph('100.00 元')] })] })] })] }] });
    await fs.writeFile(file, await Packer.toBuffer(doc));
    const document = await readSemanticDocument(file, 'left');
    expect(document.segments.some((segment) => segment.text.includes('甲方'))).toBe(true);
    expect(document.tables?.[0].rows[0][1]).toMatchObject({ value: '100.00 元', cell: 'B1' });
    expect(document.attachments).toEqual([]);
  });

  it('extracts OOXML headers and revision deletions with explicit warnings', async () => {
    const file = path.join(fixture, 'revisions.docx');
    const doc = new Document({ sections: [{ children: [new Paragraph('可见正文')] }] });
    const entries = unzipSync(await Packer.toBuffer(doc));
    entries['word/header1.xml'] = strToU8('<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>页眉合同编号 A-1</w:t></w:r></w:p></w:hdr>');
    const documentXml = new TextDecoder().decode(entries['word/document.xml']);
    entries['word/document.xml'] = strToU8(documentXml.replace('</w:body>', '<w:p><w:del><w:r><w:delText>删除旧条款</w:delText></w:r></w:del></w:p></w:body>'));
    await fs.writeFile(file, zipSync(entries));
    const document = await readSemanticDocument(file, 'left');
    expect(document.segments.some((segment) => segment.text.includes('页眉合同编号 A-1') && segment.id === 'word/header1.xml')).toBe(true);
    expect(document.segments.some((segment) => segment.text.includes('[修订删除') && segment.text.includes('删除旧条款'))).toBe(true);
    expect(document.warnings?.some((warning) => warning.message.includes('修订标记'))).toBe(true);
  });

  it('keeps workbook sheet and cell anchors and marks missing formula caches', async () => {
    const file = path.join(fixture, 'amounts.xlsx');
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('合同金额');
    sheet.getCell('A1').value = '设备';
    sheet.getCell('B1').value = 100;
    sheet.getCell('B2').value = { formula: 'B1*2', result: 200 };
    await workbook.xlsx.writeFile(file);
    const document = await readSemanticDocument(file, 'right');
    expect(document.tables?.[0].sheet).toBe('合同金额');
    expect(document.tables?.[0].rows[1][1]).toMatchObject({ value: '200', cell: 'B2', line: 2 });
  });
});
