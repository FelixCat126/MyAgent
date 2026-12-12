// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';
import type { AnalysisGroup } from '../../src/features/analysis/dataProfiler';

const state = vi.hoisted(() => ({ handlers: new Map<string, (...args: any[]) => any>(), output: '' }));
vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, handler: (...args: any[]) => any) => state.handlers.set(channel, handler) },
  dialog: { showSaveDialog: vi.fn(async () => ({ canceled: false, filePath: state.output })) },
}));
import './dataAnalysis';

let fixture = '';
beforeEach(async () => {
  fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-analysis-'));
  state.output = path.join(fixture, 'analysis.xlsx');
  await fs.writeFile(path.join(fixture, 'data.csv'), 'region,amount,date\nEast,10,2026-01-01\nWest,20,2026-01-02\nEast,5,2026-01-03\n');
});
afterEach(async () => { await fs.rm(fixture, { recursive: true, force: true }); });

describe('data analysis IPC', () => {
  it('profiles and groups data, then writes formulas and chart data to Excel', async () => {
    const source = path.join(fixture, 'data.csv');
    const inspected = await state.handlers.get('analysis:inspect')!({}, { path: source });
    expect(inspected).toMatchObject({ ok: true, totalRows: 3 });
    const result = await state.handlers.get('analysis:run')!({}, { path: source, groupBy: 'region', metric: 'amount', operation: 'sum' });
    expect(result.result.groups.find((group: AnalysisGroup) => group.group === 'East')).toMatchObject({ count: 2, sum: 15 });

    const exported = await state.handlers.get('analysis:export')!({}, { path: source, groupBy: 'region', metric: 'amount', operation: 'sum' });
    expect(exported).toMatchObject({ ok: true });
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(state.output);
    const summary = workbook.getWorksheet('汇总')!;
    expect((summary.getCell('C2').value as { formula?: string }).formula).toContain('SUMIF');
    expect(workbook.getWorksheet('图表数据')?.getCell('A2').value).toBe('East');
    expect(workbook.getWorksheet('明细')?.getCell('B2').value).toBe('10');
  });
});
