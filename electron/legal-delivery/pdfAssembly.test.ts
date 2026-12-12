import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFRef, StandardFonts, degrees } from 'pdf-lib';
import { assembleLegalDeliveryPdf } from './pdfAssembly';

const standardFontDataUrl = path.join(process.cwd(), 'node_modules', 'pdfjs-dist', 'standard_fonts') + path.sep;

async function sourcePdf(pages: Array<{ text: string; width: number; height: number; rotation?: number; origin?: boolean }>): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  const font = await document.embedFont(StandardFonts.Helvetica);
  for (const spec of pages) {
    const page = document.addPage([spec.width, spec.height]);
    if (spec.origin) page.setMediaBox(20, 30, spec.width, spec.height);
    if (spec.rotation) page.setRotation(degrees(spec.rotation));
    page.drawText(spec.text, { x: (spec.origin ? 20 : 0) + 30, y: (spec.origin ? 30 : 0) + spec.height / 2, font, size: 12 });
  }
  return document.save();
}

async function textByPage(bytes: Uint8Array): Promise<string[]> {
  const document = await getDocument({ data: bytes.slice(), disableWorker: true, standardFontDataUrl } as Parameters<typeof getDocument>[0]).promise;
  try {
    const output: string[] = [];
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      const content = await page.getTextContent();
      output.push(content.items.map(item => 'str' in item ? item.str : '').join(''));
    }
    return output;
  } finally {
    await document.destroy();
  }
}

describe('legal delivery PDF assembly', () => {
  it('merges real pages, preserves dimensions, numbers every page and creates page bookmarks', async () => {
    const first = await sourcePdf([
      { text: 'PART A PAGE 1', width: 200, height: 300 },
      { text: 'PART A PAGE 2', width: 320, height: 240, origin: true },
    ]);
    const second = await sourcePdf([{ text: 'PART B', width: 500, height: 400, rotation: 90 }]);
    const result = await assembleLegalDeliveryPdf([{ title: '合同与附件', data: first }, { title: 'Reading copy', data: second }]);
    expect(result.pageCount).toBe(3);
    expect(result.parts).toEqual([
      { title: '合同与附件', startPage: 1, endPage: 2, pageCount: 2 },
      { title: 'Reading copy', startPage: 3, endPage: 3, pageCount: 1 },
    ]);

    const document = await PDFDocument.load(result.bytes);
    expect(document.getPageCount()).toBe(3);
    expect(document.getPages().map(page => page.getSize())).toEqual([
      { width: 200, height: 300 },
      { width: 320, height: 240 },
      { width: 500, height: 400 },
    ]);
    const texts = await textByPage(result.bytes);
    expect(texts).toHaveLength(3);
    texts.forEach((text, index) => expect(text).toContain(`${index + 1} / 3`));
    expect(texts[0]).toContain('PART A PAGE 1');
    expect(texts[1]).toContain('PART A PAGE 2');
    expect(texts[2]).toContain('PART B');

    const outlinesRef = document.catalog.get(PDFName.of('Outlines')) as PDFRef;
    const outlines = document.context.lookup(outlinesRef, PDFDict);
    expect(outlines.lookup(PDFName.of('Count'), PDFNumber).asNumber()).toBe(2);
    let itemRef = outlines.get(PDFName.of('First')) as PDFRef;
    for (const [title, pageIndex] of [['合同与附件', 0], ['Reading copy', 2]] as const) {
      const item = document.context.lookup(itemRef, PDFDict);
      expect(item.lookup(PDFName.of('Title'), PDFHexString).decodeText()).toBe(title);
      const destination = item.lookup(PDFName.of('Dest'), PDFArray);
      expect(destination.get(0)).toEqual(document.getPage(pageIndex).ref);
      expect(destination.lookup(1, PDFName)).toBe(PDFName.of('Fit'));
      itemRef = item.get(PDFName.of('Next')) as PDFRef;
    }
  });

  it('rejects encrypted PDFs with an explicit error', async () => {
    const document = await PDFDocument.create();
    document.addPage([100, 100]);
    const encryptionRef = document.context.nextRef();
    document.context.assign(encryptionRef, document.context.obj({ Filter: 'Standard', V: 1, R: 2, P: -4 }));
    document.context.trailerInfo.Encrypt = encryptionRef;
    const promise = assembleLegalDeliveryPdf([{ title: '加密材料', data: await document.save() }]);
    await expect(promise).rejects.toMatchObject({ code: 'PDF_ENCRYPTED' });
    await expect(promise).rejects.toThrow(/加密/);
  });

  it('rejects corrupt and empty PDFs without returning a partial assembly', async () => {
    await expect(assembleLegalDeliveryPdf([{ title: '损坏材料', data: new TextEncoder().encode('%PDF-1.7\nbroken') }]))
      .rejects.toMatchObject({ code: 'PDF_INVALID' });
    const empty = await PDFDocument.create();
    await expect(assembleLegalDeliveryPdf([{ title: '空材料', data: await empty.save({ addDefaultPage: false }) }]))
      .rejects.toEqual(expect.objectContaining({ code: 'PDF_INVALID' }));
    await expect(assembleLegalDeliveryPdf([])).rejects.toThrow(/至少/);
  });
});
