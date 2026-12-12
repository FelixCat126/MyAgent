import fs from 'node:fs/promises';
import Docxtemplater from 'docxtemplater';
import PizZip from 'pizzip';
import { Document, Footer, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } from 'docx';
import type { ElementPleading, PleadingField } from '../legalIntake/types';

export function pleadingTemplateData(pleading: ElementPleading): Record<string, string> {
  return Object.fromEntries(pleading.fields.map((field) => [field.id.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase()), field.value || ' ']));
}

function paragraph(text: string, bold = false): Paragraph {
  return new Paragraph({ children: [new TextRun({ text: text || ' ', font: 'SimSun', size: 22, bold })], spacing: { line: 300, after: 100 } });
}

function sourceAppendix(pleading: ElementPleading): string {
  return pleading.fields.flatMap((field) => field.sourceRefs.map((ref) => `${field.label}：${ref.path} · ${ref.locator}\n${ref.excerpt}`)).join('\n\n') || '暂无可自动定位的字段来源。';
}

export function pleadingSourceTable(pleading: ElementPleading): string {
  const lines = ['| 字段 | 填写值 | 状态 | 来源 |', '| --- | --- | --- | --- |'];
  for (const field of pleading.fields) lines.push(`| ${field.label} | ${field.value.replace(/\|/g, '\\|').replace(/\n/g, '<br>')} | ${field.status} | ${field.sourceRefs.map((ref) => `${ref.path} ${ref.locator}`).join('<br>') || field.note || '—'} |`);
  return lines.join('\n');
}

export async function elementPleadingDocxBuffer(pleading: ElementPleading, templatePath?: string): Promise<Uint8Array> {
  if (pleading.templateKind === 'official' && templatePath) {
    const template = await fs.readFile(templatePath);
    const document = new Docxtemplater(new PizZip(template), { paragraphLoop: true, linebreaks: true, delimiters: { start: '[[', end: ']]' }, nullGetter: () => '【待补充】' });
    document.render(pleadingTemplateData(pleading));
    return document.getZip().generate({ type: 'uint8array', compression: 'DEFLATE' });
  }
  const sections = [
    { id: 'parties' as const, title: '一、当事人信息' },
    { id: 'claims' as const, title: '二、诉讼请求' },
    { id: 'facts' as const, title: '三、事实、理由与证据' },
    { id: 'procedure' as const, title: '四、程序事项与法律依据' },
    { id: 'signature' as const, title: '五、签署' },
  ];
  const fieldRows = (fields: PleadingField[]) => fields.map((field) => new TableRow({ children: [
    new TableCell({ children: [paragraph(field.label, true)] }),
    new TableCell({ children: field.value.split('\n').map((line) => paragraph(line)) }),
    new TableCell({ children: [paragraph(field.status === 'filled' ? '已填写' : field.status === 'missing' ? '待补充' : field.status === 'conflict' ? '有冲突' : '待复核')] }),
  ] }));
  const children: Array<Paragraph | Table> = [
    new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun({ text: pleading.templateName, font: 'SimHei', size: 36, bold: true })] }),
    paragraph(pleading.templateKind === 'official' ? `模板版本：${pleading.templateVersion} · 官方模板` : `模板版本：${pleading.templateVersion} · 通用要素式工作底稿（非特定法院官方表格）`),
  ];
  for (const section of sections) {
    const fields = pleading.fields.filter((field) => field.section === section.id);
    if (!fields.length) continue;
    children.push(new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun({ text: section.title, font: 'SimHei', size: 28, bold: true })] }));
    children.push(new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: [
      new TableRow({ children: [paragraph('要素', true), paragraph('填写内容', true), paragraph('状态', true)].map((cell) => new TableCell({ children: [cell] })) }),
      ...fieldRows(fields),
    ] }));
  }
  children.push(new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun({ text: '六、导出前 QA', font: 'SimHei', size: 28, bold: true })] }));
  for (const issue of pleading.issues) children.push(paragraph(`[${issue.severity === 'error' ? '错误' : '待复核'}] ${issue.message}`));
  children.push(new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun({ text: '七、字段来源对照', font: 'SimHei', size: 28, bold: true })] }));
  for (const line of sourceAppendix(pleading).split('\n')) children.push(paragraph(line));
  return Packer.toBuffer(new Document({
    creator: 'MyAgent Legal Intake', lastModifiedBy: 'MyAgent Legal Intake', title: pleading.templateName,
    description: '由法律材料自动填写的要素式起诉状工作底稿，提交前须由律师复核。',
    styles: { default: { document: { run: { font: 'SimSun', size: 22 } } } },
    sections: [{
      properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1200, right: 1200, bottom: 1200, left: 1200 } } },
      footers: { default: new Footer({ children: [paragraph('自动填写不等于完成法律审查；事实、请求、金额、管辖和证据均须承办律师复核')] }) },
      children,
    }],
  }));
}
