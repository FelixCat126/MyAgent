// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { unzipSync } from 'fflate';
import { buildRedlineReport } from '../../src/features/redline/engine';
import type { SemanticDocument } from '../../src/features/semanticDiff/types';

const state = vi.hoisted(() => ({ handlers: new Map<string, (...args: any[]) => any>() }));
const read = vi.hoisted(() => vi.fn());
const openDialog = vi.hoisted(() => vi.fn());
const saveDialog = vi.hoisted(() => vi.fn());
vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, handler: (...args: any[]) => any) => state.handlers.set(channel, handler) },
  dialog: { showOpenDialog: openDialog, showSaveDialog: saveDialog },
}));
vi.mock('./semanticDocument', () => ({ readSemanticDocument: read }));
vi.mock('./documentAnalysisWorker', async () => {
  const { buildRedlineReport } = await import('../../src/features/redline/engine');
  return { buildRedlineReportInWorker: async (documents: SemanticDocument[]) => buildRedlineReport(documents) };
});
import './redline';

let fixture = '';
beforeEach(async () => {
  read.mockReset();
  openDialog.mockReset();
  saveDialog.mockReset();
  fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-redline-ipc-'));
});
afterEach(async () => { await fs.rm(fixture, { recursive: true, force: true }); });

function document(filePath: string, amount: string): SemanticDocument {
  return { path: filePath, segments: [{ text: `第一条 价款${amount}。`, line: 6 }] };
}

describe('redline IPC', () => {
  it('chooses multiple files and runs adjacent comparisons in the supplied order', async () => {
    const paths = ['/tmp/v1.md', '/tmp/v2.md', '/tmp/v3.md'];
    openDialog.mockResolvedValue({ canceled: false, filePaths: paths });
    expect(await state.handlers.get('redline:choose')!({})).toEqual(paths);
    expect(openDialog).toHaveBeenCalledWith(expect.objectContaining({ properties: ['openFile', 'multiSelections'] }));
    read.mockImplementation(async (filePath: string) => document(filePath, filePath.includes('v2') ? '120元' : '100元'));
    const response = await state.handlers.get('redline:run')!({}, paths);
    expect(response.ok).toBe(true);
    expect(response.report.comparisons.map((comparison: any) => comparison.diff.leftPath)).toEqual([paths[0], paths[1]]);
    expect(response.report.reversions.length).toBeGreaterThan(0);
    expect(read.mock.calls.map((call) => call[0])).toEqual(paths);
  });

  it('rejects invalid version counts before reading files', async () => {
    const response = await state.handlers.get('redline:run')!({}, ['/tmp/only.md']);
    expect(response.ok).toBe(false);
    expect(response.error).toContain('2–8');
    expect(read).not.toHaveBeenCalled();
  });

  it('uses the main-process save dialog and writes a real non-empty DOCX', async () => {
    const report = buildRedlineReport([
      document('/tmp/v1.md', '100元'),
      document('/tmp/v2.md', '120元'),
      document('/tmp/v3.md', '100元'),
    ]);
    const output = path.join(fixture, 'report.docx');
    saveDialog.mockResolvedValue({ canceled: false, filePath: output });
    const change = report.changes[0];
    const response = await state.handlers.get('redline:export-docx')!({}, {
      report,
      decisions: change ? { [change.id]: { status: 'accepted', note: 'IPC 人工决定', updatedAt: 1 } } : {},
    });
    expect(response).toEqual({ ok: true, path: output });
    expect(saveDialog).toHaveBeenCalledOnce();
    const bytes = await fs.readFile(output);
    expect(bytes.byteLength).toBeGreaterThan(1000);
    const entries = unzipSync(new Uint8Array(bytes));
    const xml = new TextDecoder().decode(entries['word/document.xml']);
    expect(xml).toContain('w:strike');
    expect(xml).toContain('w:u');
    expect(xml).toContain('IPC 人工决定');
    expect(xml).toContain('/tmp/v1.md#L6');
  });
});
