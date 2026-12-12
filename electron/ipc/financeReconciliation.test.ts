// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import ExcelJS from 'exceljs';
import { TaskLedger } from '../workbench-runtime/taskStore';
import type { RuntimeTask } from '../../src/features/runtime/api';
import {
  FINANCE_CN_IPC_CHANNELS,
  financeExceptionId,
  type FinanceReconciliationResult,
  type FinanceReconciliationRunInput,
} from '../../src/features/financeCn/api';

const state = vi.hoisted(() => ({
  fixture: '',
  ledger: undefined as TaskLedger | undefined,
  handlers: new Map<string, (...args: any[]) => any>(),
  executors: new Map<string, (task: RuntimeTask) => Promise<void>>(),
  cancellers: new Map<string, (task: RuntimeTask) => void>(),
  entitlementError: '',
  entitlementCalls: [] as string[],
  blockEntitlementCall: 0,
  entitlementGate: undefined as Promise<void> | undefined,
}));

vi.mock('electron', () => ({
  app: { getPath: () => state.fixture },
  ipcMain: { handle: (channel: string, handler: (...args: any[]) => any) => state.handlers.set(channel, handler) },
}));
vi.mock('./entitlement', () => ({
  assertEntitlementEnabled: async (code: string) => {
    state.entitlementCalls.push(code);
    if (state.entitlementCalls.length === state.blockEntitlementCall) await state.entitlementGate;
    if (state.entitlementError) {
      const error = new Error(state.entitlementError) as Error & { code?: string };
      error.code = 'ENTITLEMENT_REQUIRED';
      throw error;
    }
  },
}));
vi.mock('../workbench-runtime', () => ({
  getRuntimeLedger: async () => state.ledger,
  notifyRuntimeChanged: () => undefined,
  registerRuntimeTaskExecutor: (kind: string, executor: (task: RuntimeTask) => Promise<void>) => state.executors.set(kind, executor),
  registerRuntimeTaskCanceller: (kind: string, cancel: (task: RuntimeTask) => void) => state.cancellers.set(kind, cancel),
}));

import './financeReconciliation';

beforeEach(async () => {
  state.fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-finance-reconciliation-'));
  state.ledger = new TaskLedger(path.join(state.fixture, 'runtime.json'));
  await state.ledger.load();
  state.entitlementError = '';
  state.entitlementCalls = [];
  state.blockEntitlementCall = 0;
  state.entitlementGate = undefined;
  process.env.MYAGENT_TEST_MODE = '1';
});

afterEach(async () => {
  delete process.env.MYAGENT_TEST_MODE;
  await state.ledger?.save();
  await fs.rm(state.fixture, { recursive: true, force: true });
});

async function hash(filePath: string): Promise<string> {
  return createHash('sha256').update(await fs.readFile(filePath)).digest('hex');
}

async function waitForTask(taskId: string): Promise<RuntimeTask> {
  let task: RuntimeTask | undefined;
  for (let index = 0; index < 400; index += 1) {
    task = state.ledger!.task(taskId);
    if (['completed', 'failed', 'cancelled', 'awaiting_action'].includes(task.status)) return task;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`任务未结束：${task?.status}`);
}

async function fixtureRequest(requestId = 'request-1'): Promise<{ input: FinanceReconciliationRunInput; files: string[] }> {
  const invoicePath = path.join(state.fixture, 'invoices.xlsx');
  const workbook = new ExcelJS.Workbook();
  workbook.addWorksheet('忽略').addRow(['not', 'used']);
  const sheet = workbook.addWorksheet('发票数据');
  sheet.addRow(['ID', '发票号', '金额', '对手方', '日期', '备选发票号']);
  sheet.addRow(['I-EXACT', 'NO-EXACT', '100.00', 'EXACT', '2026-01-01', 'ALT-EXACT']);
  sheet.addRow(['I-PARTIAL', 'NO-PARTIAL', '100.00', 'PARTIAL', '2026-01-02', 'ALT-PARTIAL']);
  sheet.addRow(['I-AMB', 'NO-AMB', '100.00', 'AMB', '2026-01-03', 'ALT-AMB']);
  sheet.addRow(['I-NM1', 'NO-NM1', '40.00', 'NM', '2026-01-04', 'ALT-NM1']);
  sheet.addRow(['I-NM2', 'NO-NM2', '60.00', 'NM', '2026-01-05', 'ALT-NM2']);
  await workbook.xlsx.writeFile(invoicePath);

  const bankPath = path.join(state.fixture, 'bank.csv');
  await fs.writeFile(bankPath, [
    'ID,Amount,InvoiceNo,Counterparty,AltInvoiceNo',
    'B-EXACT,100.00,,EXACT,',
    'B-PARTIAL,60.00,NO-PARTIAL,PARTIAL,NO-PARTIAL',
    'B-AMB1,30.00,,AMB,',
    'B-AMB2,70.00,,AMB,',
    'B-AMB3,40.00,,AMB,',
    'B-AMB4,60.00,,AMB,',
    'B-NM1,30.00,,NM,',
    'B-NM2,70.00,,NM,',
  ].join('\r\n'));
  const ledgerPath = path.join(state.fixture, 'ledger.csv');
  await fs.writeFile(ledgerPath, 'ID,Amount,InvoiceID\r\nL-EXACT,100.00,I-EXACT\r\nL-UNATT,1.00,');

  const input: FinanceReconciliationRunInput = {
    requestId,
    title: '月度对账',
    workspaceId: 'finance-workspace',
    outputDirectory: path.join(state.fixture, 'output'),
    sources: [
      {
        id: 'invoice', kind: 'invoice', path: invoicePath, name: '发票.xlsx', sheet: '发票数据', range: 'A1:F6', hasHeader: true,
        mapping: { columns: { id: 'A', invoiceNumber: 'B', amount: 'C', counterparty: 'D', date: 'E' }, direction: 'credit' },
      },
      {
        id: 'bank', kind: 'bank', path: bankPath, name: '流水.csv', sheet: 'CSV', range: 'A1:E9', hasHeader: true,
        mapping: { columns: { id: 'A', amount: 'B', invoiceNumber: 'C', counterparty: 'D' }, direction: 'credit' },
      },
      {
        id: 'ledger', kind: 'ledger', path: ledgerPath, name: '账簿.csv', sheet: 'CSV', range: 'A1:C3', hasHeader: true,
        mapping: { columns: { id: 'A', amount: 'B', invoiceId: 'C' }, direction: 'credit' },
      },
    ],
  };
  return { input, files: [invoicePath, bankPath, ledgerPath] };
}

describe('finance reconciliation durable IPC with real files and engine', () => {
  it('freezes every source, matches exact/ambiguous/partial/N:M boundaries, and is idempotent', async () => {
    const { input, files } = await fixtureRequest();
    const originalHashes = await Promise.all(files.map(hash));
    const started = await state.handlers.get(FINANCE_CN_IPC_CHANNELS.run)!({}, input);
    expect(started).toMatchObject({ ok: true });
    const task = await waitForTask(started.taskId);
    expect(task.status, task.error).toBe('completed');
    const result = task.result as FinanceReconciliationResult;
    expect(result.revision).toBe(1);
    expect(result.sources.map((source) => source.sha256)).toEqual(originalHashes);
    expect(result.sources.every((source) => !files.includes(source.snapshotPath))).toBe(true);
    expect(result.reconciliation.groups.map((group) => group.kind)).toEqual(expect.arrayContaining([
      'exact-one-to-one', 'strong-reference', 'many-to-many-total',
    ]));
    expect(result.reconciliation.groups.find((group) => group.invoiceIds.includes('I-PARTIAL'))).toMatchObject({
      status: 'partial', matchedAmount: '60.00', invoiceRemainder: '40.00',
    });
    expect(result.reconciliation.groups.find((group) => group.groupOnly)).toMatchObject({
      kind: 'many-to-many-total', invoiceIds: ['I-NM1', 'I-NM2'], allocations: [],
    });
    expect(result.reconciliation.exceptions).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'ambiguous-match' }),
      expect.objectContaining({ code: 'partial-match' }),
      expect.objectContaining({ code: 'group-only' }),
    ]));
    const exact = result.reconciliation.invoices.find((invoice) => invoice.id === 'I-EXACT')!;
    expect(exact.source.address).toBe('发票数据!A2');
    expect(exact.fieldSources?.amount?.address).toBe('发票数据!C2');
    expect(result.reconciliation.ledgerAttachments).toEqual([
      expect.objectContaining({ ledgerEntryId: 'L-EXACT', amount: '100.00' }),
    ]);
    expect(task.steps.map((step) => step.key)).toEqual(expect.arrayContaining([
      'source:invoice:snapshot:r1', 'source:invoice:normalize:r1',
      'source:bank:snapshot:r1', 'source:bank:normalize:r1',
      'source:ledger:snapshot:r1', 'source:ledger:normalize:r1', 'reconcile',
    ]));
    expect(await Promise.all(files.map(hash))).toEqual(originalHashes);

    const repeated = await state.handlers.get(FINANCE_CN_IPC_CHANNELS.run)!({}, input);
    expect(repeated).toEqual({ ok: true, taskId: task.id });
    expect(state.ledger!.state.tasks.filter((item) => item.kind === 'finance-reconciliation')).toHaveLength(1);
    expect(state.entitlementCalls.every((code) => code === 'finance-cn')).toBe(true);
  }, 30_000);

  it('creates linked immutable revisions for amounts, mappings and conserved manual allocations', async () => {
    const { input, files } = await fixtureRequest('request-revision');
    const originalHashes = await Promise.all(files.map(hash));
    const started = await state.handlers.get(FINANCE_CN_IPC_CHANNELS.run)!({}, input);
    const original = await waitForTask(started.taskId);
    const originalResult = structuredClone(original.result as FinanceReconciliationResult);
    const originalCheckpoint = structuredClone(original.checkpoint);
    const revisionInput = {
      taskId: original.id,
      amountOverrides: [{ kind: 'invoice' as const, recordId: 'I-PARTIAL', amount: '60', reason: '人工核对红字发票后的含税金额' }],
      mappingOverrides: [{
        sourceId: 'bank',
        mapping: { columns: { id: 'A', amount: 'B', invoiceNumber: 'E', counterparty: 'D' }, direction: 'credit' as const },
        reason: '银行导出模板改用备选发票号列',
      }],
      manualAllocations: [
        { groupId: 'amb-confirmed', invoiceId: 'I-AMB', bankTransactionId: 'B-AMB1', amount: '30', reason: '出纳确认' },
        { groupId: 'amb-confirmed', invoiceId: 'I-AMB', bankTransactionId: 'B-AMB2', amount: '70', reason: '出纳确认' },
      ],
    };
    const startedRevision = await state.handlers.get(FINANCE_CN_IPC_CHANNELS.revise)!({}, revisionInput);
    expect(startedRevision).toMatchObject({ ok: true });
    const revision = await waitForTask(startedRevision.taskId);
    expect(revision.status, revision.error).toBe('completed');
    expect(revision.parentTaskId).toBe(original.id);
    const result = revision.result as FinanceReconciliationResult;
    expect(result).toMatchObject({ revision: 2, lineageId: original.id, parentTaskId: original.id });
    expect(result.reconciliation.invoices.find((invoice) => invoice.id === 'I-PARTIAL')?.amount).toBe('60.00');
    expect(result.reconciliation.groups.find((group) => group.invoiceIds.includes('I-PARTIAL'))).toMatchObject({ status: 'matched', matchedAmount: '60.00' });
    expect(result.reconciliation.groups.find((group) => group.id.startsWith('manual:amb-confirmed'))).toMatchObject({
      kind: 'exact-subset', invoiceIds: ['I-AMB'], bankTransactionIds: ['B-AMB1', 'B-AMB2'], matchedAmount: '100.00',
    });
    expect(result.sources.find((source) => source.id === 'bank')?.mapping).toMatchObject({ columns: { invoiceNumber: 'E' } });
    expect(original.result).toEqual(originalResult);
    expect(original.checkpoint).toEqual(originalCheckpoint);
    expect(await Promise.all(files.map(hash))).toEqual(originalHashes);

    const repeated = await state.handlers.get(FINANCE_CN_IPC_CHANNELS.revise)!({}, revisionInput);
    expect(repeated).toEqual({ ok: true, taskId: revision.id });
    expect(state.ledger!.state.tasks.filter((item) => item.kind === 'finance-reconciliation-revision')).toHaveLength(1);
  }, 30_000);

  it('persists review decisions without rewriting the reconciliation generation', async () => {
    const { input } = await fixtureRequest('request-review');
    const started = await state.handlers.get(FINANCE_CN_IPC_CHANNELS.run)!({}, input);
    const task = await waitForTask(started.taskId);
    const result = task.result as FinanceReconciliationResult;
    const partial = result.reconciliation.exceptions.find((exception) => exception.code === 'partial-match')!;
    const response = await state.handlers.get(FINANCE_CN_IPC_CHANNELS.review)!({}, {
      taskId: task.id, exceptionIds: [financeExceptionId(partial)], decision: 'reviewed', reason: '已核对付款计划，余额下期支付',
    });
    expect(response).toEqual({ ok: true });
    const reviewed = state.ledger!.task(task.id).result as FinanceReconciliationResult;
    expect(reviewed.reviewDecisions).toEqual([expect.objectContaining({ decision: 'reviewed', reason: '已核对付款计划，余额下期支付' })]);
    expect(reviewed.fingerprint).not.toBe(result.fingerprint);
    expect(reviewed.reconciliation).toEqual(result.reconciliation);
    const reloaded = new TaskLedger(path.join(state.fixture, 'runtime.json'));
    await reloaded.load();
    expect((reloaded.task(task.id).result as FinanceReconciliationResult).reviewDecisions).toHaveLength(1);
  }, 30_000);

  it('resumes a cancelled task from per-source frozen checkpoints', async () => {
    const { input, files } = await fixtureRequest('request-cancel-resume');
    const originalHashes = await Promise.all(files.map(hash));
    const { initialFinanceCheckpoint } = await import('../finance-reconciliation/source');
    const task = await state.ledger!.create({ title: '取消恢复', kind: 'finance-reconciliation', checkpoint: { placeholder: true } });
    const checkpoint = initialFinanceCheckpoint(task.id, input, path.join(state.fixture, 'cancel-output'));
    task.checkpoint = checkpoint as unknown as Record<string, unknown>;
    await state.ledger!.save();
    const running = await state.ledger!.start(task.id);
    let release: () => void = () => undefined;
    state.entitlementGate = new Promise<void>((resolve) => { release = resolve; });
    state.blockEntitlementCall = 3;
    const execution = state.executors.get('finance-reconciliation')!(running);
    for (let index = 0; index < 200 && state.entitlementCalls.length < 3; index += 1) await new Promise((resolve) => setTimeout(resolve, 10));
    expect(state.entitlementCalls).toHaveLength(3);
    const invoiceCheckpoint = (state.ledger!.task(task.id).checkpoint as any).sources[0];
    expect(invoiceCheckpoint.normalized.records.length).toBe(5);
    const invoiceSnapshot = invoiceCheckpoint.snapshotPath;
    await state.ledger!.cancel(task.id);
    state.cancellers.get('finance-reconciliation')!(state.ledger!.task(task.id));
    release();
    await execution;
    expect(state.ledger!.task(task.id).status).toBe('cancelled');

    state.blockEntitlementCall = 0;
    state.entitlementGate = undefined;
    const resumed = await state.ledger!.start(task.id, true);
    await state.executors.get('finance-reconciliation')!(resumed);
    const completed = state.ledger!.task(task.id);
    expect(completed.status, completed.error).toBe('completed');
    expect((completed.checkpoint as any).sources[0].snapshotPath).toBe(invoiceSnapshot);
    expect((completed.result as FinanceReconciliationResult).reconciliation.groups.length).toBeGreaterThan(0);
    expect(await Promise.all(files.map(hash))).toEqual(originalHashes);
  }, 30_000);

  it('blocks new work when finance-cn is unavailable and pauses an existing task for recovery', async () => {
    state.entitlementError = '财务包已欠费';
    const { input } = await fixtureRequest('request-entitlement');
    const rejected = await state.handlers.get(FINANCE_CN_IPC_CHANNELS.run)!({}, input);
    expect(rejected).toEqual({ ok: false, error: '财务包已欠费' });
    expect(state.ledger!.state.tasks).toHaveLength(0);

    state.entitlementError = '';
    const valid = validateInput(input);
    const checkpoint = (await import('../finance-reconciliation/source')).initialFinanceCheckpoint(
      'paused-task', valid, path.join(state.fixture, 'paused-output'),
    );
    const task = await state.ledger!.create({
      title: '暂停恢复', kind: 'finance-reconciliation', checkpoint: checkpoint as unknown as Record<string, unknown>,
    });
    await state.ledger!.start(task.id);
    state.entitlementError = '执行中欠费';
    await state.executors.get('finance-reconciliation')!(state.ledger!.task(task.id));
    expect(state.ledger!.task(task.id).status).toBe('awaiting_action');
    expect(state.ledger!.task(task.id).checkpoint).toMatchObject({ version: 1, lineageId: 'paused-task' });
  }, 30_000);
});

function validateInput(input: FinanceReconciliationRunInput): FinanceReconciliationRunInput {
  return input;
}
