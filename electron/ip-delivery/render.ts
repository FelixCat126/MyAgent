import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  HeadingLevel,
  ImageRun,
  PageNumber,
  PageOrientation,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
  type ISectionOptions,
} from 'docx';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import type { IpReviewResult } from '../../src/features/ipCn/api';
import type {
  IpQaReport,
  IpResolvedEvidenceDate,
  IpReviewDecision,
  IpSourceRef,
  IpTimelineEntry,
  PatentClaimChartResult,
  TrademarkComparisonResult,
  TrademarkSign,
} from '../../src/features/ipCn/types';
import { documentBuffer } from '../utils/documentBuffer';
import { readRealTrademarkImage, type RealTrademarkImage } from './materials';

const BODY_FONT = process.platform === 'darwin' ? 'PingFang SC' : process.platform === 'win32' ? 'Microsoft YaHei' : 'Noto Sans CJK SC';
const LANDSCAPE_WIDTH = 16838;
const LANDSCAPE_HEIGHT = 11906;
const CONTENT_WIDTH = 15398;

function text(value: unknown): string {
  if (value === undefined || value === null || value === '') return '—';
  return String(value);
}

function paragraph(value: unknown, options: { bold?: boolean; keepNext?: boolean; alignment?: (typeof AlignmentType)[keyof typeof AlignmentType] } = {}): Paragraph {
  return new Paragraph({
    children: [new TextRun({ text: text(value), bold: options.bold, font: BODY_FONT, size: 21 })],
    spacing: { line: 312, after: 100 },
    keepNext: options.keepNext,
    alignment: options.alignment,
  });
}

function heading(value: string, level: (typeof HeadingLevel)[keyof typeof HeadingLevel] = HeadingLevel.HEADING_2): Paragraph {
  return new Paragraph({
    heading: level,
    children: [new TextRun({ text: value, font: BODY_FONT })],
    spacing: { before: 180, after: 100, line: 312 },
    keepNext: true,
  });
}

function cell(value: unknown, header = false): TableCell {
  return new TableCell({
    margins: { top: 90, bottom: 90, left: 110, right: 110 },
    shading: header ? { type: ShadingType.CLEAR, fill: 'E8EEF5', color: 'auto' } : undefined,
    children: [paragraph(value, { bold: header })],
  });
}

function table(headers: readonly string[], rows: readonly (readonly unknown[])[]): Table {
  const count = Math.max(1, headers.length);
  const columnWidths = Array.from({ length: count }, () => Math.floor(CONTENT_WIDTH / count));
  const tableRows = [
    new TableRow({ tableHeader: true, cantSplit: true, children: headers.map((header) => cell(header, true)) }),
    ...rows.map((row) => new TableRow({ cantSplit: true, children: Array.from({ length: count }, (_, index) => cell(row[index])) })),
  ];
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    columnWidths,
    borders: {
      top: { style: BorderStyle.SINGLE, size: 4, color: 'B8C4D1' },
      bottom: { style: BorderStyle.SINGLE, size: 4, color: 'B8C4D1' },
      left: { style: BorderStyle.SINGLE, size: 4, color: 'B8C4D1' },
      right: { style: BorderStyle.SINGLE, size: 4, color: 'B8C4D1' },
      insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: 'D8E0E8' },
      insideVertical: { style: BorderStyle.SINGLE, size: 4, color: 'D8E0E8' },
    },
    rows: tableRows,
  });
}

function details(rows: readonly (readonly [string, unknown])[]): Table {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    columnWidths: [2600, CONTENT_WIDTH - 2600],
    rows: rows.map(([label, value]) => new TableRow({
      cantSplit: true,
      children: [cell(label, true), cell(value)],
    })),
  });
}

function reviewLabel(review: IpReviewDecision | undefined): string {
  return review ? `${review.status}@r${review.subjectRevision}${review.reviewer ? `；${review.reviewer}` : ''}` : '—';
}

function sourceIds(sources: readonly IpSourceRef[] | undefined): string {
  return sources?.length ? sources.map((source) => source.id).join('、') : '—';
}

function qaBlocks(children: Array<Paragraph | Table>, qa: IpQaReport): void {
  children.push(heading('结构化 QA 与边界'));
  children.push(paragraph(`待复核决定数：${qa.pendingReviewCount}。${qa.disclaimer}`));
  if (qa.issues.length) {
    children.push(table(['级别', '代码', '说明', '关联项'], qa.issues.map((issue) => [issue.severity, issue.code, issue.message, issue.relatedIds?.join('、')])));
  } else children.push(paragraph('未触发已实现的 QA 规则；这不表示材料已经完备。'));
  children.push(heading('来源质量、OCR 与截断警告', HeadingLevel.HEADING_3));
  if (qa.warnings.length) {
    children.push(table(['来源', '类型', '警告'], qa.warnings.map((warning) => [warning.sourceId, warning.code, warning.message])));
  } else children.push(paragraph('未收到来源质量、OCR 或截断警告；不替代人工核验。'));
  children.push(heading('完整来源定位清单', HeadingLevel.HEADING_3));
  children.push(table(
    ['来源 ID', '质量', '定位', 'SHA-256', 'OCR / 截断'],
    qa.sources.map((source) => [source.id, source.quality, source.locator, source.sha256, `${source.ocr || source.quality === 'ocr' ? 'OCR' : '非 OCR'} / ${source.truncated ? '截断' : '未标记截断'}`]),
  ));
}

function patentBlocks(result: PatentClaimChartResult): Array<Paragraph | Table> {
  const children: Array<Paragraph | Table> = [
    paragraph('本文件仅呈现候选分段与来源定位，不生成侵权或无效结论。未定位不等于未具备该特征。'),
    details([
      ['专利标识', result.patentId],
      ['明确选择的权利要求', result.selectedClaimId],
      ['定位规范化', result.normalization],
      ['边界', result.disclaimer],
    ]),
    heading('权利要求清单'),
    table(['ID', '编号', '类型', '引用编号', '修订 / 确认'], result.claims.map((claim) => [claim.id, claim.claimNumber, claim.kind, claim.references?.join('、'), `r${claim.revision} / ${reviewLabel(claim.confirmation)}`])),
  ];
  if (!result.segmentation) {
    children.push(paragraph('尚未满足显式选择和当前修订确认条件，未生成对照候选。'));
  } else {
    children.push(heading('完整权利要求原文'));
    children.push(paragraph(result.segmentation.originalText));
    children.push(paragraph(`候选边界数：${result.segmentation.boundaries.length}；偏移采用 UTF-16，start 包含、end 不包含。`));
    // Long claim charts are deliberately sectioned per candidate, not squeezed into one wide grid.
    for (const element of result.segmentation.candidates) {
      children.push(heading(`候选要素 ${element.index + 1}`));
      children.push(details([
        ['候选 ID', element.id],
        ['候选原文', element.text],
        ['原文偏移', `${element.start} – ${element.end}`],
        ['来源', element.source.id],
      ]));
      const rows = result.rows.filter((row) => row.element.id === element.id);
      if (!rows.length) children.push(paragraph('该候选没有对照材料定位行。'));
      for (const row of rows) {
        children.push(heading(`对照材料：${row.materialId}`, HeadingLevel.HEADING_3));
        children.push(details([
          ['定位状态', row.status],
          ['定位依据', row.basis],
          ['材料原文', row.materialExcerpt],
          ['来源', row.source?.id],
          ['人工复核', reviewLabel(row.review)],
          ['边界 / 备注', row.note || (row.status === 'unlocated' ? '未定位不等于未具备该特征。' : undefined)],
        ]));
      }
    }
  }
  return children;
}

function scaledImage(image: RealTrademarkImage, maxWidth: number, maxHeight: number): { width: number; height: number } {
  const scale = Math.min(maxWidth / image.metadata.width, maxHeight / image.metadata.height);
  return { width: Math.max(1, Math.round(image.metadata.width * scale)), height: Math.max(1, Math.round(image.metadata.height * scale)) };
}

function trademarkImageCell(label: string, sign: TrademarkSign, image: RealTrademarkImage | undefined): TableCell {
  const children = [paragraph(label, { bold: true, alignment: AlignmentType.CENTER })];
  if (image) {
    children.push(new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [new ImageRun({
        data: image.bytes,
        type: image.metadata.mimeType === 'image/png' ? 'png' : 'jpg',
        transformation: scaledImage(image, 620, 390),
      })],
    }));
    children.push(paragraph(`${image.metadata.width} × ${image.metadata.height}；${image.metadata.sha256}`, { alignment: AlignmentType.CENTER }));
  } else children.push(paragraph('未提供图样；未进行图样内容比较。'));
  children.push(paragraph(`标识：${sign.id}`));
  return new TableCell({ margins: { top: 120, bottom: 120, left: 120, right: 120 }, children });
}

function trademarkBlocks(result: TrademarkComparisonResult, images: { left?: RealTrademarkImage; right?: RealTrademarkImage }): Array<Paragraph | Table> {
  const children: Array<Paragraph | Table> = [
    paragraph('本文件仅比较明确规范化文字、商品描述及同类交集；图样原样嵌入，不生成近似或混淆结论。'),
    details([
      ['规范化步骤', result.text.normalization.join(' → ')],
      ['左侧原文 / 规范化', `${text(result.text.leftOriginal)} / ${text(result.text.leftNormalized)}`],
      ['右侧原文 / 规范化', `${text(result.text.rightOriginal)} / ${text(result.text.rightNormalized)}`],
      ['文字相同性状态', result.text.status],
      ['边界', result.disclaimer],
    ]),
    heading('实际商标图样'),
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      columnWidths: [CONTENT_WIDTH / 2, CONTENT_WIDTH / 2],
      rows: [new TableRow({ cantSplit: true, children: [trademarkImageCell('左侧图样', result.left, images.left), trademarkImageCell('右侧图样', result.right, images.right)] })],
    }),
    heading('商品 / 服务分类版本'),
    table(['侧别', '项目 ID', '类别', '分类版本'], result.classifications.map((item) => [item.side, item.itemId, item.classNumber, item.classificationVersion])),
    heading('相同类别且相同分类版本的比较行'),
  ];
  if (result.goodsRows.length) {
    children.push(table(
      ['结果', '类别 / 版本', '左项目与描述', '右项目与描述', '来源'],
      result.goodsRows.map((row) => [`${row.kind}`, `${row.classNumber} / ${row.classificationVersion}`, `${row.leftItemId}：${row.leftDescription}`, `${row.rightItemId}：${row.rightDescription}`, sourceIds(row.sources)]),
    ));
  } else children.push(paragraph('没有符合相同类别及相同分类版本前提的比较行；不同版本仍在上表保留，未合并。'));
  return children;
}

function dateLabel(date: IpResolvedEvidenceDate): string {
  const raw = date.date.kind === 'unknown' ? `${date.date.raw || '未提供'}（未知：${date.date.reason}）` : `${date.date.raw}（${date.date.kind}）`;
  return `${raw}${date.orderable ? '' : '；不可排序'}`;
}

function workBlocks(result: Extract<IpReviewResult['result'], { kind: 'work' }>): Array<Paragraph | Table> {
  const children: Array<Paragraph | Table> = [paragraph(result.disclaimer), paragraph('最早日期仅指有来源主张的排序结果，不构成著作权或其他权属结论。')];
  if (!result.entries.length) children.push(paragraph('未提供事件。'));
  for (const entry of result.entries) {
    children.push(heading(`事件：${entry.event.id}`));
    children.push(timelineDetails(entry));
  }
  children.push(heading('日期冲突并列项'));
  if (result.conflicts.length) {
    children.push(table(['冲突 ID', '事件类型', '事件与原始日期'], result.conflicts.map((conflict) => [conflict.id, conflict.kind, conflict.dates.map((item) => `${item.eventId}=${item.raw}`).join('；')])));
  } else children.push(paragraph('未识别到可排序日期之间的不相容冲突；未知日期不参与此判断。'));
  children.push(heading('最早的有来源主张（非权属结论）'));
  if (result.earliest.status === 'answered' && result.earliest.assertion) {
    const assertion = result.earliest.assertion;
    children.push(details([['事件', assertion.eventId], ['原始日期 / 精度', `${assertion.date.kind === 'unknown' ? assertion.date.raw : assertion.date.raw} / ${assertion.date.kind}`], ['来源', sourceIds(assertion.sources)]]));
  } else if (result.earliest.status === 'ambiguous') {
    children.push(paragraph('多个主张在各自日期精度下都可能最早，未自动任选其一。'));
    children.push(table(['事件', '原始日期', '来源'], result.earliest.candidates.map((candidate) => [candidate.eventId, candidate.date.kind === 'unknown' ? candidate.date.raw : candidate.date.raw, sourceIds(candidate.sources)])));
  } else children.push(paragraph('没有可排序的有来源日期主张；这不否定未提供来源或日期未知的事件。'));
  children.push(paragraph(`因无来源而排除：${result.earliest.excludedUnsourcedEventIds.join('、') || '—'}；因日期未知而排除：${result.earliest.excludedUnknownDateEventIds.join('、') || '—'}。`));
  return children;
}

function timelineDetails(entry: IpTimelineEntry): Table {
  return details([
    ['作品 / 事件类型', `${entry.event.workId} / ${entry.event.kind}`],
    ['主张键', entry.event.assertionKey],
    ['事件时间', dateLabel(entry.occurredAt)],
    ['抓取时间', dateLabel(entry.capturedAt)],
    ['记录时间', dateLabel(entry.recordedAt)],
    ['说明', entry.event.description],
    ['来源', sourceIds(entry.event.sources)],
    ['修订 / 复核', `r${entry.event.revision} / ${reviewLabel(entry.event.review)}`],
  ]);
}

async function loadTrademarkImages(result: TrademarkComparisonResult, review: IpReviewResult): Promise<{ left?: RealTrademarkImage; right?: RealTrademarkImage }> {
  const output: { left?: RealTrademarkImage; right?: RealTrademarkImage } = {};
  for (const side of ['left', 'right'] as const) {
    const image = result[side].image;
    if (image) output[side] = await readRealTrademarkImage(image, review.sources);
  }
  return output;
}

function documentTitle(review: IpReviewResult): string {
  return review.kind === 'patent' ? '专利权利要求对照表' : review.kind === 'trademark' ? '商标材料对比表' : '作品证据时间线';
}

export async function renderIpReviewDocx(review: IpReviewResult): Promise<Buffer> {
  const children: Array<Paragraph | Table> = [heading(documentTitle(review), HeadingLevel.HEADING_1)];
  if (review.kind === 'patent') children.push(...patentBlocks(review.result as PatentClaimChartResult));
  else if (review.kind === 'trademark') {
    const result = review.result as TrademarkComparisonResult;
    children.push(...trademarkBlocks(result, await loadTrademarkImages(result, review)));
  } else children.push(...workBlocks(review.result as Extract<IpReviewResult['result'], { kind: 'work' }>));
  qaBlocks(children, review.qa);
  const footer = new Footer({
    children: [new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [new TextRun({ text: '第 ', font: BODY_FONT, size: 18 }), new TextRun({ children: [PageNumber.CURRENT], size: 18 }), new TextRun({ text: ' 页 / 共 ', font: BODY_FONT, size: 18 }), new TextRun({ children: [PageNumber.TOTAL_PAGES], size: 18 }), new TextRun({ text: ' 页', font: BODY_FONT, size: 18 })],
    })],
  });
  const section: ISectionOptions = {
    properties: {
      page: {
        size: { width: LANDSCAPE_WIDTH, height: LANDSCAPE_HEIGHT, orientation: PageOrientation.LANDSCAPE },
        margin: { top: 720, right: 720, bottom: 720, left: 720 },
      },
    },
    footers: { default: footer },
    children,
  };
  const document = new Document({
    creator: 'MyAgent',
    title: documentTitle(review),
    description: '确定性知识产权来源核查材料',
    styles: { default: { document: { run: { font: BODY_FONT, size: 21 }, paragraph: { spacing: { line: 312 } } } } },
    sections: [section],
  });
  return Packer.toBuffer(document);
}

function md(value: unknown): string {
  return text(value).replace(/\|/g, '\\|').replace(/\r?\n|\r/g, '<br>');
}

function markdownQa(lines: string[], qa: IpQaReport): void {
  lines.push('## 结构化 QA', '', qa.disclaimer, '', `- 待复核决定数：${qa.pendingReviewCount}`);
  for (const issue of qa.issues) lines.push(`- [${issue.severity}] ${issue.code}：${issue.message}`);
  lines.push('', '## 来源、OCR 与截断', '');
  for (const warning of qa.warnings) lines.push(`- ${warning.sourceId ?? '—'} / ${warning.code}：${warning.message}`);
  for (const source of qa.sources) {
    lines.push(`### 来源 ${source.id}`, '', `- 质量：${source.quality}`, `- 定位：${md(source.locator)}`, `- URI：${md(source.uri)}`, `- SHA-256：${md(source.sha256)}`, `- OCR：${source.ocr || source.quality === 'ocr' ? '是' : '否'}；截断：${source.truncated ? '是' : '否'}`, `- 摘录：${md(source.excerpt)}`, '');
  }
}

export function renderIpDeliveryMarkdown(review: IpReviewResult): string {
  const lines: string[] = [`# ${documentTitle(review)}`, '', '本文件仅呈现确定性材料处理与来源定位，不构成法律意见。', ''];
  if (review.kind === 'patent') {
    const result = review.result as PatentClaimChartResult;
    lines.push('## 专利与权利要求', '', `- 专利：${result.patentId}`, `- 明确选择：${result.selectedClaimId ?? '未选择'}`, `- 规范化：${result.normalization}`, `- ${result.disclaimer}`, '');
    if (result.segmentation) {
      lines.push('## 完整原文', '', result.segmentation.originalText, '');
      for (const element of result.segmentation.candidates) {
        lines.push(`## 候选要素 ${element.index + 1}`, '', element.text, '', `- ID：${element.id}`, `- UTF-16 偏移：${element.start} – ${element.end}`, `- 来源：${element.source.id}`, '');
        for (const row of result.rows.filter((item) => item.element.id === element.id)) {
          lines.push(`### 材料 ${row.materialId}`, '', `- 状态：${row.status}`, `- 定位依据：${md(row.basis)}`, `- 材料原文：${md(row.materialExcerpt)}`, `- 来源：${md(row.source?.id)}`, `- 复核：${reviewLabel(row.review)}`, `- 备注：${md(row.note || (row.status === 'unlocated' ? '未定位不等于未具备该特征。' : undefined))}`, '');
        }
      }
    } else lines.push('尚未满足显式选择和当前修订确认条件，未生成对照候选。', '');
  } else if (review.kind === 'trademark') {
    const result = review.result as TrademarkComparisonResult;
    lines.push('## 文字与图样', '', `- ${result.disclaimer}`, `- 左原文 / 规范化：${md(result.text.leftOriginal)} / ${md(result.text.leftNormalized)}`, `- 右原文 / 规范化：${md(result.text.rightOriginal)} / ${md(result.text.rightNormalized)}`, `- 文字状态：${result.text.status}`, '- 实际 PNG/JPEG 图样在本 PDF 后续页面原样嵌入；不生成图样近似或混淆结论。', '');
    for (const item of result.classifications) lines.push(`- ${item.side} / ${item.itemId}：类别 ${item.classNumber}；分类版本 ${item.classificationVersion}`);
    lines.push('', '## 商品与服务比较行', '');
    for (const row of result.goodsRows) lines.push(`### ${row.id}`, '', `- 结果：${row.kind}`, `- 类别 / 分类版本：${row.classNumber} / ${row.classificationVersion}`, `- 左：${row.leftDescription}`, `- 右：${row.rightDescription}`, `- 来源：${sourceIds(row.sources)}`, '');
  } else {
    const result = review.result as Extract<IpReviewResult['result'], { kind: 'work' }>;
    lines.push(result.disclaimer, '', '最早日期仅为有来源主张排序，不构成权属结论。', '');
    for (const entry of result.entries) lines.push(`## 事件 ${entry.event.id}`, '', `- 作品 / 类型：${entry.event.workId} / ${entry.event.kind}`, `- 事件时间：${dateLabel(entry.occurredAt)}`, `- 抓取时间：${dateLabel(entry.capturedAt)}`, `- 记录时间：${dateLabel(entry.recordedAt)}`, `- 来源：${sourceIds(entry.event.sources)}`, `- 修订 / 复核：r${entry.event.revision} / ${reviewLabel(entry.event.review)}`, '');
    lines.push('## 日期冲突', '');
    for (const conflict of result.conflicts) lines.push(`- ${conflict.id}：${conflict.dates.map((item) => `${item.eventId}=${item.raw}`).join('；')}`);
    lines.push('', `最早有来源主张状态：${result.earliest.status}；该状态不构成权属结论。`, '');
  }
  markdownQa(lines, review.qa);
  return lines.join('\n');
}

async function appendTrademarkImages(pdf: PDFDocument, result: TrademarkComparisonResult, review: IpReviewResult): Promise<void> {
  const images = await loadTrademarkImages(result, review);
  if (!images.left && !images.right) return;
  const page = pdf.addPage([841.89, 595.28]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  page.drawText('Trademark image appendix - original source images only; no similarity finding.', {
    x: 36, y: page.getHeight() - 30, size: 13, font: bold, color: rgb(0.12, 0.2, 0.28),
  });
  const margin = 36;
  const gap = 24;
  const imageBottom = margin + 30;
  const availableHeight = page.getHeight() - imageBottom - margin - 30;
  const slots = images.left && images.right
    ? [{ image: images.left, label: 'Left image', x: margin, width: (page.getWidth() - margin * 2 - gap) / 2 }, { image: images.right, label: 'Right image', x: margin + (page.getWidth() - margin * 2 - gap) / 2 + gap, width: (page.getWidth() - margin * 2 - gap) / 2 }]
    : [{ image: (images.left ?? images.right)!, label: images.left ? 'Left image' : 'Right image', x: margin, width: page.getWidth() - margin * 2 }];
  for (const slot of slots) {
    const embedded = slot.image.metadata.mimeType === 'image/png' ? await pdf.embedPng(slot.image.bytes) : await pdf.embedJpg(slot.image.bytes);
    const scale = Math.min(slot.width / embedded.width, availableHeight / embedded.height);
    const width = embedded.width * scale;
    const height = embedded.height * scale;
    page.drawImage(embedded, { x: slot.x + (slot.width - width) / 2, y: imageBottom + (availableHeight - height) / 2, width, height });
    page.drawText(`${slot.label} | ${slot.image.metadata.width} x ${slot.image.metadata.height} | SHA-256 ${slot.image.metadata.sha256.slice(0, 16)}...`, {
      x: slot.x, y: margin + 8, size: 9, font, color: rgb(0.25, 0.32, 0.38),
    });
  }
}

export async function renderIpReviewPdf(review: IpReviewResult, signal?: AbortSignal): Promise<Buffer> {
  const base = await documentBuffer({
    format: 'pdf',
    content: renderIpDeliveryMarkdown(review),
    defaultBaseName: documentTitle(review),
  }, signal, { pdfFooter: false });
  const pdf = await PDFDocument.load(base);
  if (review.kind === 'trademark') await appendTrademarkImages(pdf, review.result as TrademarkComparisonResult, review);
  const footerFont = await pdf.embedFont(StandardFonts.Helvetica);
  const pages = pdf.getPages();
  for (let index = 0; index < pages.length; index += 1) {
    const label = `${index + 1} / ${pages.length}`;
    const width = footerFont.widthOfTextAtSize(label, 9);
    pages[index].drawText(label, { x: (pages[index].getWidth() - width) / 2, y: 16, size: 9, font: footerFont, color: rgb(0.35, 0.4, 0.45) });
  }
  pdf.setTitle(documentTitle(review));
  pdf.setAuthor('MyAgent');
  pdf.setCreator('MyAgent');
  pdf.setSubject('确定性知识产权来源核查与材料交付');
  return Buffer.from(await pdf.save());
}
