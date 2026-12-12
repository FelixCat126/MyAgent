import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RuntimeSnapshot, RuntimeTask } from '../runtime/api';
import type { FileInfo } from '../../types/message';
import {
  financeExceptionId,
  type FinanceDeliveryRecord,
  type FinanceReconciliationResult,
  type FinanceSourceAudit,
} from './api';
import type { FinanceException } from './types';
import { FinanceWorkspace } from './FinanceWorkspace';

const emptySnapshot: RuntimeSnapshot = { tasks: [], schedules: [], connections: [] };

const exception: FinanceException = {
  code: 'unmatched-invoice',
  severity: 'warning',
  message: '发票 INV-001 尚无可靠银行流水匹配',
  recordIds: ['invoice-1'],
  candidateIds: [],
  sourceRefs: [{ sheet: '发票表', cell: 'A2', address: '发票表!A2', field: 'invoiceNumber' }],
};

const source: FinanceSourceAudit = {
  id: 'invoice-source',
  kind: 'invoice',
  name: 'invoice.xlsx',
  originalPath: '/data/invoice.xlsx',
  snapshotPath: '/managed/snapshots/invoice.xlsx',
  size: 2048,
  sha256: 'a'.repeat(64),
  sheet: '发票表',
  range: 'A1:D20',
  hasHeader: true,
  mapping: { columns: { invoiceNumber: '发票号码', amount: '价税合计' }, direction: 'credit' },
  recordCount: 1,
  warnings: ['标识已按文本保留'],
};

function artifact(name: string): FileInfo {
  return { name, path: `/managed/delivery/${name}`, type: 'application/octet-stream', size: 100 };
}

const delivery: FinanceDeliveryRecord = {
  generationId: 'generation-1',
  sourceTaskId: 'task-1',
  lineageId: 'lineage-1',
  revision: 1,
  createdAt: 1700000001000,
  sourceFingerprint: 'fingerprint-1',
  directory: '/managed/delivery',
  manifestPath: '/managed/delivery/manifest.json',
  workbook: artifact('reconciliation.xlsx'),
  explanation: artifact('explanation.md'),
  run: artifact('run.json'),
  archive: artifact('finance-delivery.zip'),
  archiveSha256: 'b'.repeat(64),
};

const result: FinanceReconciliationResult = {
  taskId: 'task-1',
  lineageId: 'lineage-1',
  revision: 1,
  sources: [source],
  reconciliation: {
    invoices: [],
    bankTransactions: [],
    ledgerEntries: [],
    groups: [],
    allocations: [],
    ledgerAttachments: [],
    exceptions: [exception],
    summary: {
      invoiceCount: 1,
      bankTransactionCount: 1,
      ledgerEntryCount: 1,
      matchGroupCount: 0,
      allocationGroupCount: 0,
      groupOnlyCount: 0,
      invoiceTotal: '100.10',
      bankTransactionTotal: '99.10',
      matchedAmount: '0.00',
      groupOnlyAmount: '0.00',
      unmatchedInvoiceAmount: '9007199254740993.01',
      unmatchedBankTransactionAmount: '88.01',
      partialInvoiceAmount: '0.00',
      excessBankTransactionAmount: '0.00',
      exceptionCount: 1,
    },
  },
  warnings: ['请人工确认未匹配项目'],
  amountOverrides: [],
  mappingOverrides: [],
  manualAllocations: [],
  reviewDecisions: [],
  deliveries: [delivery],
  fingerprint: 'fingerprint-1',
};

const completedTask: RuntimeTask = {
  id: 'task-1',
  title: '一月财务对账',
  kind: 'finance-reconciliation',
  status: 'completed',
  workspaceId: 'workspace-1',
  steps: [],
  result,
  createdAt: 1700000000000,
  updatedAt: 1700000002000,
};

const completedSnapshot: RuntimeSnapshot = { ...emptySnapshot, tasks: [completedTask] };

beforeEach(() => {
  vi.spyOn(window.electron, 'runtimeGetState').mockResolvedValue(emptySnapshot);
  vi.spyOn(window.electron, 'onRuntimeChanged').mockReturnValue(() => {});
  vi.spyOn(window.electron, 'redlineChoose').mockResolvedValue([]);
  vi.spyOn(window.electron, 'financeReconciliationRun').mockResolvedValue({ ok: true, taskId: 'task-new' });
  vi.spyOn(window.electron, 'financeReconciliationReview').mockResolvedValue({ ok: true });
  vi.spyOn(window.electron, 'financeReconciliationRevise').mockResolvedValue({ ok: true, taskId: 'task-revision-2' });
  vi.spyOn(window.electron, 'financeDeliveryRun').mockResolvedValue({ ok: true, taskId: 'task-delivery-1' });
  vi.spyOn(window.electron, 'openLocalFile').mockResolvedValue({ ok: true });
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function configureSource(
  label: '发票' | '银行流水' | '明细账',
  path: string,
  sheet: string,
  amountColumn: string,
  direction: 'debit' | 'credit',
): Promise<void> {
  fireEvent.click(screen.getByRole('button', { name: `选择${label}文件` }));
  expect(await screen.findByText(path)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText(`${label} Sheet`), { target: { value: sheet } });
  fireEvent.change(screen.getByLabelText(`${label} 范围`), { target: { value: 'A1:H20' } });
  if (label === '发票') {
    fireEvent.change(screen.getByLabelText('发票 发票号码列'), { target: { value: 'A' } });
  }
  fireEvent.change(screen.getByLabelText(`${label} 金额列`), { target: { value: amountColumn } });
  fireEvent.change(screen.getByLabelText(`${label} 固定方向`), { target: { value: direction } });
}

describe('FinanceWorkspace', () => {
  it('选择三份本地表格并生成带显式映射、方向和 requestId 的真实对账任务', async () => {
    const choose = vi.mocked(window.electron.redlineChoose);
    choose
      .mockResolvedValueOnce(['/data/invoice.xlsx'])
      .mockResolvedValueOnce(['/data/bank.csv'])
      .mockResolvedValueOnce(['/data/ledger.xlsx']);
    const run = vi.mocked(window.electron.financeReconciliationRun);

    render(<FinanceWorkspace active workspaceId="workspace-1" />);
    await configureSource('发票', '/data/invoice.xlsx', '发票表', 'B', 'credit');
    await configureSource('银行流水', '/data/bank.csv', 'CSV', 'B', 'debit');
    await configureSource('明细账', '/data/ledger.xlsx', '明细表', 'B', 'debit');
    fireEvent.click(screen.getByRole('button', { name: '开始对账' }));

    await waitFor(() => expect(run).toHaveBeenCalledTimes(1));
    const input = run.mock.calls[0][0];
    expect(input.requestId).toEqual(expect.any(String));
    expect(input.requestId.length).toBeGreaterThan(10);
    expect(input.workspaceId).toBe('workspace-1');
    expect(input.sources).toEqual([
      {
        id: 'invoice-source', kind: 'invoice', path: '/data/invoice.xlsx', name: 'invoice.xlsx', sheet: '发票表', range: 'A1:H20', hasHeader: true,
        mapping: { columns: { invoiceNumber: 'A', amount: 'B' }, direction: 'credit' },
      },
      {
        id: 'bank-source', kind: 'bank', path: '/data/bank.csv', name: 'bank.csv', sheet: 'CSV', range: 'A1:H20', hasHeader: true,
        mapping: { columns: { amount: 'B' }, direction: 'debit' },
      },
      {
        id: 'ledger-source', kind: 'ledger', path: '/data/ledger.xlsx', name: 'ledger.xlsx', sheet: '明细表', range: 'A1:H20', hasHeader: true,
        mapping: { columns: { amount: 'B' }, direction: 'debit' },
      },
    ]);
    expect(await screen.findByText(/对账任务已提交：task-new/)).toBeInTheDocument();
  });

  it('在提交前拒绝把中文表头误当成 Excel 列字母', async () => {
    vi.mocked(window.electron.redlineChoose).mockResolvedValueOnce(['/data/invoice.xlsx']);
    const run = vi.mocked(window.electron.financeReconciliationRun);
    render(<FinanceWorkspace active />);
    await configureSource('发票', '/data/invoice.xlsx', '发票表', '价税合计', 'credit');
    fireEvent.click(screen.getByRole('button', { name: '开始对账' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Excel 列字母');
    expect(run).not.toHaveBeenCalled();
  });

  it('从持久任务渲染字符串金额汇总、异常、来源和历史，并生成交付及打开四类产物', async () => {
    vi.mocked(window.electron.runtimeGetState).mockResolvedValue(completedSnapshot);
    const deliver = vi.mocked(window.electron.financeDeliveryRun);
    const open = vi.mocked(window.electron.openLocalFile);

    render(<FinanceWorkspace active workspaceId="workspace-1" />);
    expect(await screen.findByTestId('finance-result')).toBeInTheDocument();
    expect(screen.getByText('9007199254740993.01 CNY')).toBeInTheDocument();
    expect(screen.getByText('发票 INV-001 尚无可靠银行流水匹配')).toBeInTheDocument();
    expect(screen.getByText('/managed/snapshots/invoice.xlsx', { exact: false })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '已完成历史版本（1）' })).toBeInTheDocument();
    expect(screen.getByText(/不自动核销/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '生成交付包' }));
    await waitFor(() => expect(deliver).toHaveBeenCalledWith({ taskId: 'task-1' }));
    expect(await screen.findByText(/交付任务已提交：task-delivery-1/)).toBeInTheDocument();

    const artifacts = [
      ['打开工作簿', '/managed/delivery/reconciliation.xlsx'],
      ['打开说明', '/managed/delivery/explanation.md'],
      ['打开运行记录', '/managed/delivery/run.json'],
      ['打开归档包', '/managed/delivery/finance-delivery.zip'],
    ] as const;
    for (const [label, path] of artifacts) {
      fireEvent.click(screen.getByRole('button', { name: label }));
      await waitFor(() => expect(open).toHaveBeenCalledWith({ path }));
    }
    expect(open).toHaveBeenCalledTimes(4);
  });

  it('欠费或未选择时禁止新任务和写操作，但保留历史及产物打开能力', async () => {
    vi.mocked(window.electron.runtimeGetState).mockResolvedValue(completedSnapshot);
    const run = vi.mocked(window.electron.financeReconciliationRun);
    const open = vi.mocked(window.electron.openLocalFile);

    render(<FinanceWorkspace active={false} workspaceId="workspace-1" />);
    expect(await screen.findByTestId('finance-result')).toBeInTheDocument();
    expect(screen.getByTestId('finance-inactive-banner')).toHaveTextContent('欠费或当前未选择');
    expect(screen.getByRole('button', { name: '开始对账' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '选择发票文件' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '生成交付包' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '提交复核' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '创建人工分摊修订' })).toBeDisabled();
    expect(run).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: '打开工作簿' }));
    await waitFor(() => expect(open).toHaveBeenCalledWith({ path: '/managed/delivery/reconciliation.xlsx' }));
  });

  it('按稳定 exceptionIds、decision 和 reason 提交异常复核', async () => {
    vi.mocked(window.electron.runtimeGetState).mockResolvedValue(completedSnapshot);
    const review = vi.mocked(window.electron.financeReconciliationReview);

    render(<FinanceWorkspace active workspaceId="workspace-1" />);
    fireEvent.click(await screen.findByRole('checkbox', { name: '选择复核异常 1' }));
    fireEvent.change(screen.getByLabelText('复核决定'), { target: { value: 'rejected' } });
    fireEvent.change(screen.getByLabelText('复核理由'), { target: { value: '流水用途不一致，退回补充凭证' } });
    fireEvent.click(screen.getByRole('button', { name: '提交复核' }));

    await waitFor(() => expect(review).toHaveBeenCalledWith({
      taskId: 'task-1',
      exceptionIds: [financeExceptionId(exception)],
      decision: 'rejected',
      reason: '流水用途不一致，退回补充凭证',
    }));
    expect(await screen.findByText('已提交 1 项异常的人工复核决定。')).toBeInTheDocument();
  });

  it('基于来源 taskId 创建人工分摊修订并完整保留大数字符串金额', async () => {
    vi.mocked(window.electron.runtimeGetState).mockResolvedValue(completedSnapshot);
    const revise = vi.mocked(window.electron.financeReconciliationRevise);

    render(<FinanceWorkspace active workspaceId="workspace-1" />);
    expect(await screen.findByTestId('finance-result')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('分摊组 ID 1'), { target: { value: 'manual-group-1' } });
    fireEvent.change(screen.getByLabelText('发票记录 ID 1'), { target: { value: 'invoice-1' } });
    fireEvent.change(screen.getByLabelText('银行流水记录 ID 1'), { target: { value: 'bank-1' } });
    fireEvent.change(screen.getByLabelText('分摊金额 1'), { target: { value: '9007199254740993.01' } });
    fireEvent.change(screen.getByLabelText('修订理由'), { target: { value: '经办人依据合同与回单确认分摊' } });
    fireEvent.click(screen.getByRole('button', { name: '创建人工分摊修订' }));

    await waitFor(() => expect(revise).toHaveBeenCalledWith({
      taskId: 'task-1',
      manualAllocations: [{
        groupId: 'manual-group-1',
        invoiceId: 'invoice-1',
        bankTransactionId: 'bank-1',
        amount: '9007199254740993.01',
        reason: '经办人依据合同与回单确认分摊',
      }],
    }));
    const submitted = revise.mock.calls[0][0].manualAllocations?.[0].amount;
    expect(typeof submitted).toBe('string');
    expect(submitted).toBe('9007199254740993.01');
  });
});
