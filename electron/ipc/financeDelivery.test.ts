// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import ExcelJS from 'exceljs';
import { strFromU8, unzipSync } from 'fflate';
import { TaskLedger } from '../workbench-runtime/taskStore';
import type { RuntimeTask } from '../../src/features/runtime/api';
import {
  FINANCE_CN_IPC_CHANNELS,
  type FinanceDeliveryResult,
  type FinanceReconciliationResult,
  type FinanceReconciliationRunInput,
} from '../../src/features/financeCn/api';

const state = vi.hoisted(() => ({
  fixture: '',
  ledger: undefined as TaskLedger | undefined,
  handlers: new Map<string, (...args: any[]) => any>(),
  executors: new Map<string, (task: RuntimeTask) => Promise<void>>(),
}));

vi.mock('electron', () => ({
  app: { getPath: () => state.fixture },
  ipcMain: { handle: (channel: string, handler: (...args: any[]) => any) => state.handlers.set(channel, handler) },
}));
vi.mock('./entitlement', () => ({ assertEntitlementEnabled: async () => undefined }));
vi.mock('../workbench-runtime', () => ({
  getRuntimeLedger: async () => state.ledger,
  notifyRuntimeChanged: () => undefined,
  registerRuntimeTaskExecutor: (kind: string, executor: (task: RuntimeTask) => Promise<void>) => state.executors.set(kind, executor),
  registerRuntimeTaskCanceller: () => undefined,
}));

import './financeDelivery';

beforeEach(async () => {
  state.fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-finance-delivery-'));
  state.ledger = new TaskLedger(path.join(state.fixture, 'runtime.json'));
  await state.ledger.load();
  process.env.MYAGENT_TEST_MODE = '1';
});

afterEach(async () => {
  delete process.env.MYAGENT_TEST_MODE;
  await state.ledger?.save();
  await fs.rm(state.fixture, { recursive: true, force: true });
});

async function waitForTask(taskId: string): Promise<RuntimeTask> {
  for (let index = 0; index < 400; index += 1) {
    const task = state.ledger!.task(taskId);
    if (['completed', 'failed', 'cancelled', 'awaiting_action'].includes(task.status)) return task;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('任务等待超时');
}

async function hash(filePath: string): Promise<string> {
  return createHash('sha256').update(await fs.readFile(filePath)).digest('hex');
}

function hashBytes(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

async function makeInput(): Promise<{ input: FinanceReconciliationRunInput; sourceFiles: string[] }> {
  const invoicePath = path.join(state.fixture, 'invoice.xlsx');
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('发票');
  sheet.addRow(['ID', '号码', '金额', '对手方']);
  sheet.addRow(['I-EXACT', 'N-EXACT', '100.00', 'EXACT']);
  sheet.addRow(['I-PARTIAL', 'N-PARTIAL', '100.00', 'PARTIAL']);
  sheet.addRow(['I-AMB', 'N-AMB', '100.00', 'AMB']);
  sheet.addRow(['I-NM1', 'N-NM1', '40.00', 'NM']);
  sheet.addRow(['I-NM2', 'N-NM2', '60.00', 'NM']);
  await workbook.xlsx.writeFile(invoicePath);
  const bankPath = path.join(state.fixture, 'bank.csv');
  await fs.writeFile(bankPath, [
    'ID,金额,引用,对手方',
    'B-EXACT,100.00,,EXACT',
    'B-PARTIAL,60.00,N-PARTIAL,PARTIAL',
    'B-AMB1,30.00,,AMB',
    'B-AMB2,70.00,,AMB',
    'B-AMB3,40.00,,AMB',
    'B-AMB4,60.00,,AMB',
    'B-NM1,30.00,,NM',
    'B-NM2,70.00,,NM',
  ].join('\n'));
  return {
    sourceFiles: [invoicePath, bankPath],
    input: {
      requestId: 'delivery-source', title: '交付测试', outputDirectory: path.join(state.fixture, 'finance-output'),
      sources: [
        {
          id: 'invoice', kind: 'invoice', path: invoicePath, sheet: '发票', range: 'A1:D6', hasHeader: true,
          mapping: { columns: { id: 'A', invoiceNumber: 'B', amount: 'C', counterparty: 'D' }, direction: 'credit' },
        },
        {
          id: 'bank', kind: 'bank', path: bankPath, sheet: 'CSV', range: 'A1:D9', hasHeader: true,
          mapping: { columns: { id: 'A', amount: 'B', invoiceNumber: 'C', counterparty: 'D' }, direction: 'credit' },
        },
      ],
    },
  };
}

async function runSource(input: FinanceReconciliationRunInput): Promise<RuntimeTask> {
  const started = await state.handlers.get(FINANCE_CN_IPC_CHANNELS.run)!({}, input);
  expect(started).toMatchObject({ ok: true });
  const task = await waitForTask(started.taskId);
  expect(task.status, task.error).toBe('completed');
  return task;
}

async function runDelivery(taskId: string): Promise<{ task: RuntimeTask; delivery: FinanceDeliveryResult }> {
  const started = await state.handlers.get(FINANCE_CN_IPC_CHANNELS.deliver)!({}, { taskId });
  expect(started).toMatchObject({ ok: true });
  const task = await waitForTask(started.taskId);
  expect(task.status, task.error).toBe('completed');
  return { task, delivery: task.result as FinanceDeliveryResult };
}

function rowWithValue(sheet: ExcelJS.Worksheet, column: number, value: string): ExcelJS.Row {
  let found: ExcelJS.Row | undefined;
  sheet.eachRow((row) => { if (row.getCell(column).value === value) found = row; });
  if (!found) throw new Error(`Excel 行不存在：${value}`);
  return found;
}

describe('finance delivery real artifacts and immutable generations', () => {
  it('writes multi-sheet XLSX, DOCX, run.json, manifest and a streamed verifiable ZIP', async () => {
    const { input, sourceFiles } = await makeInput();
    const sourceHashes = await Promise.all(sourceFiles.map(hash));
    const source = await runSource(input);
    const { task, delivery } = await runDelivery(source.id);
    expect(task.parentTaskId).toBe(source.id);
    const { manifest, record } = delivery;
    expect(record.generationId).toBe(manifest.generationId);
    expect(record.sourceFingerprint).toBe((source.result as FinanceReconciliationResult).fingerprint);
    expect(manifest.sources.map((source) => source.sha256)).toEqual(sourceHashes);
    expect(manifest.artifacts.map((artifact) => artifact.relativePath).sort()).toEqual(['run.json', '对账说明.docx', '对账结果.xlsx'].sort());
    for (const artifact of manifest.artifacts) {
      expect(artifact.path.startsWith(record.directory)).toBe(true);
      expect(await hash(artifact.path)).toBe(artifact.sha256);
    }

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await fs.readFile(record.workbook.path) as unknown as ArrayBuffer);
    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual(['汇总', '匹配组', '分摊', '异常', '明细', '来源']);
    expect(workbook.getWorksheet('匹配组')!.pageSetup).toMatchObject({ orientation: 'landscape', fitToWidth: 1, fitToHeight: 0, printTitlesRow: '1:1' });
    expect(workbook.getWorksheet('匹配组')!.getRow(1).getCell(1).alignment.wrapText).toBe(true);
    expect(workbook.getWorksheet('匹配组')!.getRow(1).getCell(1).border.top?.style).toBe('thin');
    const detailSheet = workbook.getWorksheet('明细')!;
    const exactSource = rowWithValue(detailSheet, 2, 'I-EXACT');
    expect(exactSource.getCell(5).value).toBe('100.00');
    expect(typeof exactSource.getCell(5).value).toBe('string');
    expect(exactSource.getCell(9).value).toBe('发票!A2');
    expect(exactSource.getCell(10).value).toContain('发票!C2');
    const sourceSheet = workbook.getWorksheet('来源')!;
    const invoiceSource = rowWithValue(sourceSheet, 1, 'invoice');
    expect(invoiceSource.getCell(8).value).toBe(sourceHashes[0]);
    expect(invoiceSource.getCell(4).value).toBe('发票');
    expect(invoiceSource.getCell(5).value).toBe('A1:D6');
    const allocationSheet = workbook.getWorksheet('分摊')!;
    const exactAllocation = rowWithValue(allocationSheet, 2, 'I-EXACT');
    expect(exactAllocation.getCell(4).value).toBe('100.00');
    expect(typeof exactAllocation.getCell(4).value).toBe('string');
    expect(rowWithValue(workbook.getWorksheet('异常')!, 1, 'ambiguous-match').getCell(6).value).toContain('替代');
    const groupOnly = workbook.getWorksheet('匹配组')!;
    let sawGroupOnly = false;
    groupOnly.eachRow((row) => { if (row.getCell(13).value === '是') sawGroupOnly = true; });
    expect(sawGroupOnly).toBe(true);

    const docxEntries = unzipSync(await fs.readFile(record.explanation.path));
    expect(strFromU8(docxEntries['word/document.xml'])).toContain('财务对账说明');
    const run = JSON.parse(await fs.readFile(record.run.path, 'utf8'));
    expect(run).toMatchObject({ schemaVersion: 1, generationId: record.generationId, task: { id: source.id }, result: { revision: 1 } });
    expect(run.result.reconciliation.groups.length).toBeGreaterThan(0);

    const archiveBytes = await fs.readFile(record.archive.path);
    expect(hashBytes(archiveBytes)).toBe(record.archiveSha256);
    const entries = unzipSync(archiveBytes);
    expect(Object.keys(entries).sort()).toEqual(['manifest.json', 'run.json', '对账说明.docx', '对账结果.xlsx'].sort());
    expect(entries['对账结果.xlsx']).toEqual(new Uint8Array(await fs.readFile(record.workbook.path)));
    for (const artifact of manifest.artifacts) expect(hashBytes(entries[artifact.relativePath])).toBe(artifact.sha256);
    expect(JSON.parse(strFromU8(entries['manifest.json']))).toMatchObject({ generationId: record.generationId, sourceTaskId: source.id });
    expect(await Promise.all(sourceFiles.map(hash))).toEqual(sourceHashes);

    const repeated = await state.handlers.get(FINANCE_CN_IPC_CHANNELS.deliver)!({}, { taskId: source.id });
    expect(repeated).toEqual({ ok: true, taskId: task.id });
    expect(state.ledger!.state.tasks.filter((item) => item.kind === 'finance-delivery')).toHaveLength(1);
    expect((state.ledger!.task(source.id).result as FinanceReconciliationResult).deliveries).toHaveLength(1);
  }, 30_000);

  it('keeps every old source and delivery hash unchanged after a revision and new generation', async () => {
    const { input, sourceFiles } = await makeInput();
    const source = await runSource(input);
    const { delivery: oldDelivery } = await runDelivery(source.id);
    const oldPaths = [
      ...sourceFiles,
      oldDelivery.record.workbook.path,
      oldDelivery.record.explanation.path,
      oldDelivery.record.run.path,
      oldDelivery.record.manifestPath,
      oldDelivery.record.archive.path,
    ];
    const oldHashes = await Promise.all(oldPaths.map(hash));
    const oldSourceResult = structuredClone((source.result as FinanceReconciliationResult).reconciliation);

    const revised = await state.handlers.get(FINANCE_CN_IPC_CHANNELS.revise)!({}, {
      taskId: source.id,
      amountOverrides: [{ kind: 'invoice', recordId: 'I-PARTIAL', amount: '60.00', reason: '复核确认发票金额' }],
    });
    expect(revised).toMatchObject({ ok: true });
    const revision = await waitForTask(revised.taskId);
    expect(revision.status, revision.error).toBe('completed');
    const { delivery: newDelivery } = await runDelivery(revision.id);
    expect(newDelivery.record.revision).toBe(2);
    expect(newDelivery.record.generationId).not.toBe(oldDelivery.record.generationId);
    expect(newDelivery.record.directory).not.toBe(oldDelivery.record.directory);
    expect(newDelivery.manifest.sourceFingerprint).not.toBe(oldDelivery.manifest.sourceFingerprint);
    expect(await Promise.all(oldPaths.map(hash))).toEqual(oldHashes);
    expect((source.result as FinanceReconciliationResult).reconciliation).toEqual(oldSourceResult);

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await fs.readFile(newDelivery.record.workbook.path) as unknown as ArrayBuffer);
    const revisedSource = rowWithValue(workbook.getWorksheet('明细')!, 2, 'I-PARTIAL');
    expect(revisedSource.getCell(5).value).toBe('60.00');
    const revisedGroup = rowWithValue(workbook.getWorksheet('匹配组')!, 4, 'credit');
    expect(workbook.getWorksheet('匹配组')!.getSheetValues()).toBeDefined();
    const groupRows: ExcelJS.Row[] = [];
    workbook.getWorksheet('匹配组')!.eachRow((row) => groupRows.push(row));
    const partialGroup = groupRows.find((row) => String(row.getCell(5).value).includes('I-PARTIAL'))!;
    expect(partialGroup.getCell(3).value).toBe('matched');
    expect(partialGroup.getCell(10).value).toBe('60.00');
    expect(partialGroup.getCell(11).value).toBe('0.00');
    expect(revisedGroup).toBeDefined();
  }, 30_000);

  it('recovers an already published generation without overwriting any file', async () => {
    const { input } = await makeInput();
    const source = await runSource(input);
    const started = await state.handlers.get(FINANCE_CN_IPC_CHANNELS.deliver)!({}, { taskId: source.id });
    const task = await waitForTask(started.taskId);
    const delivery = task.result as FinanceDeliveryResult;
    const paths = [delivery.record.workbook.path, delivery.record.explanation.path, delivery.record.run.path, delivery.record.manifestPath, delivery.record.archive.path];
    const hashes = await Promise.all(paths.map(hash));

    // Simulate a crash after publication: only the durable checkpoint and files survive.
    task.status = 'failed';
    task.result = undefined;
    await state.ledger!.save();
    const checkpoint = structuredClone(task.checkpoint);
    await state.ledger!.start(task.id, true);
    await state.executors.get('finance-delivery')!(state.ledger!.task(task.id));
    expect(state.ledger!.task(task.id).status).toBe('completed');
    expect(state.ledger!.task(task.id).checkpoint).toEqual(checkpoint);
    expect(await Promise.all(paths.map(hash))).toEqual(hashes);
  }, 30_000);
});
