import { PDFDocument, PDFHexString, PDFName, EncryptedPDFError, StandardFonts, degrees, rgb } from 'pdf-lib';

export interface PdfAssemblyPart {
  title: string;
  data: Uint8Array;
}

export interface PdfAssemblyPartRange {
  title: string;
  startPage: number;
  endPage: number;
  pageCount: number;
}

export interface PdfAssemblyResult {
  bytes: Uint8Array;
  pageCount: number;
  parts: PdfAssemblyPartRange[];
}

export type PdfAssemblyErrorCode = 'PDF_ENCRYPTED' | 'PDF_INVALID';

export class PdfAssemblyError extends Error {
  constructor(readonly code: PdfAssemblyErrorCode, title: string) {
    super(code === 'PDF_ENCRYPTED' ? `PDF 已加密，无法合并：${title}` : `PDF 损坏、为空或格式无效：${title}`);
    this.name = 'PdfAssemblyError';
  }
}

function addOutlines(document: PDFDocument, parts: PdfAssemblyPartRange[]): void {
  const { context } = document;
  const rootRef = context.nextRef();
  const itemRefs = parts.map(() => context.nextRef());
  context.assign(rootRef, context.obj({
    Type: 'Outlines',
    First: itemRefs[0],
    Last: itemRefs[itemRefs.length - 1],
    Count: parts.length,
  }));
  parts.forEach((part, index) => {
    context.assign(itemRefs[index], context.obj({
      Title: PDFHexString.fromText(part.title),
      Parent: rootRef,
      ...(index > 0 ? { Prev: itemRefs[index - 1] } : {}),
      ...(index < parts.length - 1 ? { Next: itemRefs[index + 1] } : {}),
      Dest: [document.getPage(part.startPage - 1).ref, PDFName.of('Fit')],
    }));
  });
  document.catalog.set(PDFName.of('Outlines'), rootRef);
  document.catalog.set(PDFName.of('PageMode'), PDFName.of('UseOutlines'));
}

export async function assembleLegalDeliveryPdf(input: readonly PdfAssemblyPart[]): Promise<PdfAssemblyResult> {
  if (!input.length) throw new Error('至少需要一个 PDF 部分');
  const output = await PDFDocument.create();
  const parts: PdfAssemblyPartRange[] = [];
  for (let index = 0; index < input.length; index += 1) {
    const part = input[index];
    const title = part.title?.trim();
    if (!title || !part.data?.length) throw new PdfAssemblyError('PDF_INVALID', title || `第 ${index + 1} 部分`);
    try {
      const source = await PDFDocument.load(part.data, { updateMetadata: false, throwOnInvalidObject: true });
      const sourcePageCount = source.getPages().length;
      if (!sourcePageCount) throw new PdfAssemblyError('PDF_INVALID', title);
      const pages = await output.copyPages(source, Array.from({ length: sourcePageCount }, (_, pageIndex) => pageIndex));
      const startPage = output.getPageCount() + 1;
      pages.forEach(page => output.addPage(page));
      parts.push({ title, startPage, endPage: output.getPageCount(), pageCount: pages.length });
    } catch (error) {
      if (error instanceof PdfAssemblyError) throw error;
      const encrypted = error instanceof EncryptedPDFError || (typeof error === 'object' && error !== null && 'message' in error && String(error.message).includes('is encrypted'));
      throw new PdfAssemblyError(encrypted ? 'PDF_ENCRYPTED' : 'PDF_INVALID', title);
    }
  }

  const font = await output.embedFont(StandardFonts.Helvetica);
  const pageCount = output.getPageCount();
  output.getPages().forEach((page, index) => {
    const label = `${index + 1} / ${pageCount}`;
    const box = page.getCropBox();
    const rotation = ((page.getRotation().angle % 360) + 360) % 360;
    const radians = rotation * Math.PI / 180;
    const cosine = Math.cos(radians), sine = Math.sin(radians);
    const displayWidth = Math.abs(box.width * cosine) + Math.abs(box.height * sine);
    const displayHeight = Math.abs(box.width * sine) + Math.abs(box.height * cosine);
    if (!(displayWidth > 0) || !(displayHeight > 0) || !Number.isFinite(displayWidth + displayHeight)) throw new Error(`PDF 页面尺寸无效：第 ${index + 1} 页`);
    const size = Math.min(9, displayWidth / (label.length + 2), displayHeight / 4);
    const textWidth = font.widthOfTextAtSize(label, size);
    const dx = -textWidth / 2, dy = -displayHeight / 2 + Math.min(12, displayHeight / 20);
    page.drawText(label, {
      x: box.x + box.width / 2 + cosine * dx - sine * dy,
      y: box.y + box.height / 2 + sine * dx + cosine * dy,
      size,
      font,
      color: rgb(0, 0, 0),
      rotate: degrees(-rotation),
    });
  });
  addOutlines(output, parts);
  return { bytes: await output.save(), pageCount, parts };
}
