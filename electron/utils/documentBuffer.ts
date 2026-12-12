import { app } from 'electron';
import fs from 'fs/promises';
import path from 'path';
import { randomUUID } from 'node:crypto';
import {
  markdownToCsv,
  markdownToHtml,
  markdownToPlainText,
  markdownToXlsxBuffer,
  plainMarkdownToDocxBuffer,
} from './markdownExport';
import { isDocumentFormat, type DocumentFormat } from '../../src/types/document';

export function safeBaseName(input: string): string {
  const s = Array.from(
    String(input || 'document')
      .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '')
      .replace(/[\\/:"*?<>|\u0000-\u001F]/g, '_')
      .replace(/\s+/g, ' ')
      .trim(),
  )
    .slice(0, 80)
    .join('')
    .replace(/[. ]+$/, '');
  if (!s) return 'document';
  return /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(s) ? `${s}_` : s;
}

export type ExportRequest = {
  format: DocumentFormat;
  content: string;
  defaultBaseName: string;
};

export function validateDocumentExport(arg: ExportRequest): void {
  if (!arg || !isDocumentFormat(arg.format)) {
    throw new Error('不支持的文件格式，请选择 Word、PDF、Excel、Markdown、TXT 或 CSV。');
  }
  if (typeof arg.content !== 'string' || !arg.content.trim()) {
    throw new Error('正文为空，无法生成文件。');
  }
  if (Buffer.byteLength(arg.content, 'utf8') > 12 * 1024 * 1024) {
    throw new Error('正文过大，请分成多个文件生成。');
  }
}

export function throwIfExportAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw signal.reason instanceof Error ? signal.reason : new Error('导出已取消');
}

export async function documentBuffer(
  arg: ExportRequest,
  signal?: AbortSignal,
  options?: { pdfFooter?: boolean },
): Promise<Buffer> {
  validateDocumentExport(arg);
  throwIfExportAborted(signal);
  switch (arg.format) {
    case 'md':
      return Buffer.from(arg.content, 'utf8');
    case 'txt':
      return Buffer.from(markdownToPlainText(arg.content), 'utf8');
    case 'csv':
      return Buffer.from(markdownToCsv(arg.content), 'utf8');
    case 'docx':
      return plainMarkdownToDocxBuffer(arg.content);
    case 'xlsx':
      return markdownToXlsxBuffer(arg.content);
    case 'pdf': {
      const { BrowserWindow } = await import('electron');
      const win = new BrowserWindow({
        show: false,
        webPreferences: {
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          javascript: false,
        },
      });
      const temp = path.join(app.getPath('temp'), `myagent-pdf-${randomUUID()}.html`);
      let timer: ReturnType<typeof setTimeout> | undefined;
      const onAbort = () => { if (!win.isDestroyed()) win.destroy(); };
      signal?.addEventListener('abort', onAbort, { once: true });
      try {
        await fs.writeFile(temp, markdownToHtml(arg.content), { mode: 0o600 });
        return await Promise.race([
          (async () => {
            await win.loadFile(temp);
            return win.webContents.printToPDF({
              pageSize: 'A4',
              printBackground: true,
              preferCSSPageSize: true,
              displayHeaderFooter: options?.pdfFooter !== false,
              headerTemplate: '<span></span>',
              footerTemplate:
                '<div style="font-size:9px;color:#64748b;text-align:center;width:100%"><span class="pageNumber"></span> / <span class="totalPages"></span></div>',
            });
          })(),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error('PDF 排版超时，请缩短内容后重试。')), 45000);
          }),
          new Promise<never>((_, reject) => {
            signal?.addEventListener(
              'abort',
              () => reject(signal.reason instanceof Error ? signal.reason : new Error('导出已取消')),
              { once: true },
            );
          }),
        ]);
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        if (!win.isDestroyed()) win.destroy();
        await fs.unlink(temp).catch(() => {});
      }
    }
  }
}
