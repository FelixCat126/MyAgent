import {
  DeletedTextRun,
  Document,
  Footer,
  Header,
  HeadingLevel,
  InsertedTextRun,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import { formatReportSourceAnchor } from './sourceDisplay';
import { normalizeReportDraft } from './model';
import { getReportTemplate, REPORT_BLOCK_LABELS } from './templates';
import type { ReportBlock, ReportDraft } from './types';

function font(value: string, fallback: string): string {
  return value.trim() || fallback;
}

function bodyParagraph(text: string, bodyFont: string, bold = false): Paragraph {
  return new Paragraph({
    children: [new TextRun({ text, font: bodyFont, bold })],
    spacing: { line: 312, after: 120 },
  });
}

function blockHeading(block: ReportBlock, headingFont: string): Paragraph {
  return new Paragraph({
    heading: HeadingLevel.HEADING_1,
    children: [new TextRun({ text: block.title.trim() || REPORT_BLOCK_LABELS[block.kind], font: headingFont, bold: true })],
  });
}

function textParagraphs(text: string, bodyFont: string): Paragraph[] {
  return text.replace(/\r\n?/g, '\n').split('\n').map((line) => bodyParagraph(line, bodyFont));
}

function citationParagraphs(block: ReportBlock, bodyFont: string): Paragraph[] {
  const paragraphs: Paragraph[] = [];
  for (const citation of block.citations) {
    paragraphs.push(bodyParagraph(`声明 ${citation.claimId}：${citation.claimText}`, bodyFont, true));
    for (const source of citation.sources) {
      paragraphs.push(bodyParagraph(`[${source.ref}] ${source.title} · ${source.relation} · ${formatReportSourceAnchor(source.anchor)}`, bodyFont));
      if (source.anchor.excerpt) paragraphs.push(bodyParagraph(`原文：${source.anchor.excerpt}`, bodyFont));
    }
  }
  return paragraphs;
}

function tableForBlock(block: Extract<ReportBlock, { kind: 'table' }>, bodyFont: string): Table | undefined {
  if (!block.columns.length) return undefined;
  const row = (cells: string[], header = false): TableRow => new TableRow({
    tableHeader: header,
    cantSplit: true,
    children: cells.map((cell) => new TableCell({
      margins: { top: 80, bottom: 80, left: 100, right: 100 },
      children: [bodyParagraph(cell, bodyFont, header)],
    })),
  });
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [row(block.columns, true), ...block.rows.map((cells) => row(cells))],
  });
}

function blockChildren(block: ReportBlock, bodyFont: string, nextRevisionId: () => number): Array<Paragraph | Table> {
  const children: Array<Paragraph | Table> = [];
  switch (block.kind) {
    case 'summary':
    case 'appendix':
      children.push(...textParagraphs(block.text, bodyFont));
      break;
    case 'facts':
      for (const fact of block.facts) {
        children.push(new Paragraph({
          bullet: { level: 0 },
          children: [new TextRun({ text: fact.text, font: bodyFont })],
          spacing: { line: 312, after: 80 },
        }));
      }
      break;
    case 'timeline':
      for (const event of block.events) children.push(bodyParagraph(`${event.date || '未定时间'} · ${event.text}`, bodyFont));
      break;
    case 'diff': {
      const author = block.author.trim() || 'MyAgent Report Studio';
      const date = Number.isFinite(Date.parse(block.changedAt)) ? new Date(block.changedAt).toISOString() : new Date(0).toISOString();
      children.push(new Paragraph({
        children: [
          new DeletedTextRun({ id: nextRevisionId(), author, date, text: block.before || ' ', font: bodyFont }),
          new InsertedTextRun({ id: nextRevisionId(), author, date, text: block.after || ' ', font: bodyFont }),
        ],
        spacing: { line: 312, after: 120 },
      }));
      children.push(bodyParagraph(`修订作者：${author} · 修订时间：${date}`, bodyFont));
      break;
    }
    case 'table': {
      const table = tableForBlock(block, bodyFont);
      if (table) children.push(table);
      break;
    }
  }
  children.push(...citationParagraphs(block, bodyFont));
  return children;
}

/** Build a real DOCX; diff blocks are native w:del/w:ins revisions, not visual redlines. */
export function createReportDocument(input: ReportDraft): Document {
  const draft = normalizeReportDraft(input);
  const template = getReportTemplate(draft.templateId);
  const bodyFont = font(draft.style.bodyFont, template.style.bodyFont);
  const headingFont = font(draft.style.headingFont, template.style.headingFont);
  let revisionId = 0;
  const nextRevisionId = (): number => { revisionId += 1; return revisionId; };
  const children: Array<Paragraph | Table> = [
    new Paragraph({
      heading: HeadingLevel.TITLE,
      children: [new TextRun({ text: draft.title.trim() || template.title, font: headingFont, bold: true })],
    }),
  ];
  for (const block of draft.blocks) {
    children.push(blockHeading(block, headingFont), ...blockChildren(block, bodyFont, nextRevisionId));
  }
  return new Document({
    creator: 'MyAgent Report Studio',
    lastModifiedBy: 'MyAgent Report Studio',
    title: draft.title || template.title,
    description: `${template.name}；diff 区块使用原生 OOXML tracked changes。`,
    features: { trackRevisions: true },
    styles: {
      default: {
        document: {
          run: { font: bodyFont, size: 24 },
          paragraph: { spacing: { line: 312 } },
        },
        title: { run: { font: headingFont, size: 36, bold: true } },
        heading1: { run: { font: headingFont, size: 30, bold: true } },
        heading2: { run: { font: headingFont, size: 26, bold: true } },
      },
    },
    sections: [{
      properties: {
        page: {
          size: { width: 11906, height: 16838 },
          margin: { top: 1440, right: 1440, bottom: 1440, left: 1440 },
        },
      },
      headers: {
        default: new Header({
          children: [new Paragraph({ children: [new TextRun({ text: draft.style.header, font: headingFont, size: 18 })] })],
        }),
      },
      footers: {
        default: new Footer({
          children: [new Paragraph({ children: [new TextRun({ text: draft.style.footer, font: bodyFont, size: 18 })] })],
        }),
      },
      children,
    }],
  });
}

export async function reportToDocxBuffer(draft: ReportDraft): Promise<Uint8Array> {
  const buffer = await Packer.toBuffer(createReportDocument(draft));
  return new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
}

export const exportReportDocx = reportToDocxBuffer;
