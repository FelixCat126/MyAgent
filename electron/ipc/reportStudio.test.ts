// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { unzipSync } from 'fflate';
import { createReportBlock, createReportDraft } from '../../src/features/reportStudio/model';

const state = vi.hoisted(() => ({ handlers: new Map<string, (...args: any[]) => any>() }));
const saveDialog = vi.hoisted(() => vi.fn());
const pdfBuffer = vi.hoisted(() => vi.fn());
vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, handler: (...args: any[]) => any) => state.handlers.set(channel, handler) },
  dialog: { showSaveDialog: saveDialog },
}));
vi.mock('../utils/documentBuffer', () => ({ documentBuffer: pdfBuffer }));

import './reportStudio';

let fixture = '';

function draft() {
  const value = createReportDraft('contract-diff', { id: 'ipc-draft', now: 1 });
  value.title = 'IPC 原生报告';
  value.style = { bodyFont: 'IPC Body', headingFont: 'IPC Heading', header: 'IPC 页眉', footer: 'IPC 页脚' };
  const summary = { ...createReportBlock('summary', 1, 'summary'), text: 'IPC 摘要内容', citations: [{
    id: 'cite', claimId: 'claim-ipc', claimText: 'IPC 声明',
    sources: [{ sourceId: 'source-ipc', ref: 'S1', title: 'IPC 来源', relation: 'support' as const, anchor: { path: '/tmp/ipc-source.txt', line: 6 } }],
  }] };
  const diff = { ...createReportBlock('diff', 1, 'diff'), before: '旧 IPC 文本', after: '新 IPC 文本', author: 'IPC Reviewer', changedAt: '2026-10-27T01:02:03.000Z' };
  value.blocks = [summary, diff];
  return value;
}

beforeEach(async () => {
  saveDialog.mockReset();
  pdfBuffer.mockReset();
  fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-report-studio-ipc-'));
});

afterEach(async () => {
  await fs.rm(fixture, { recursive: true, force: true });
});

describe('reportStudio IPC', () => {
  it('uses the main-process DOCX save dialog and writes a real native-revision DOCX', async () => {
    const selected = path.join(fixture, 'native-report');
    const output = `${selected}.docx`;
    saveDialog.mockResolvedValue({ canceled: false, filePath: selected });
    const response = await state.handlers.get('reportStudio:export-docx')!({}, { draft: draft(), outputPath: '/tmp/renderer-must-not-win.docx' });
    expect(response).toEqual({ ok: true, path: output });
    expect(saveDialog).toHaveBeenCalledWith(expect.objectContaining({ defaultPath: 'IPC 原生报告.docx' }));
    const bytes = await fs.readFile(output);
    expect(bytes.byteLength).toBeGreaterThan(1_000);
    const entries = unzipSync(new Uint8Array(bytes));
    const xml = new TextDecoder().decode(entries['word/document.xml']);
    expect(xml).toMatch(/<w:del\b[^>]*w:author="IPC Reviewer"[^>]*>/);
    expect(xml).toMatch(/<w:ins\b[^>]*w:author="IPC Reviewer"[^>]*>/);
    expect(xml).toContain('旧 IPC 文本');
    expect(xml).toContain('新 IPC 文本');
    expect(xml).toContain('/tmp/ipc-source.txt#line 6');
    expect(new TextDecoder().decode(entries['word/styles.xml'])).toContain('IPC Body');
    const header = Object.keys(entries).find((name) => /^word\/header\d+\.xml$/.test(name));
    const footer = Object.keys(entries).find((name) => /^word\/footer\d+\.xml$/.test(name));
    expect(new TextDecoder().decode(entries[header!])).toContain('IPC 页眉');
    expect(new TextDecoder().decode(entries[footer!])).toContain('IPC 页脚');
    await expect(fs.access('/tmp/renderer-must-not-win.docx')).rejects.toThrow();
  });

  it('reuses the native PDF chain with serialized blocks and owns its save dialog', async () => {
    const output = path.join(fixture, 'report.pdf');
    saveDialog.mockResolvedValue({ canceled: false, filePath: output });
    pdfBuffer.mockResolvedValue(Buffer.from('%PDF-1.4\n% report studio fixture\n%%EOF'));
    const response = await state.handlers.get('reportStudio:export-pdf')!({}, { draft: draft() });
    expect(response).toEqual({ ok: true, path: output });
    expect(saveDialog).toHaveBeenCalledWith(expect.objectContaining({ defaultPath: 'IPC 原生报告.pdf' }));
    expect(pdfBuffer).toHaveBeenCalledWith(expect.objectContaining({
      format: 'pdf',
      content: expect.stringContaining('旧 IPC 文本'),
      defaultBaseName: 'IPC 原生报告',
    }));
    expect(pdfBuffer.mock.calls[0][0].content).toContain('新 IPC 文本');
    expect(pdfBuffer.mock.calls[0][0].content).toContain('/tmp/ipc-source.txt#line 6');
    expect((await fs.readFile(output)).subarray(0, 8).toString()).toBe('%PDF-1.4');
  });

  it('returns cancellation and rejects malformed drafts before showing a dialog', async () => {
    saveDialog.mockResolvedValueOnce({ canceled: true });
    expect(await state.handlers.get('reportStudio:export-docx')!({}, { draft: draft() })).toEqual({ ok: false, canceled: true });
    saveDialog.mockClear();
    const response = await state.handlers.get('reportStudio:export-docx')!({}, { draft: { title: 'missing blocks' } });
    expect(response.ok).toBe(false);
    expect(response.error).toContain('草稿无效');
    expect(saveDialog).not.toHaveBeenCalled();
  });
});
