import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RuntimeSnapshot, RuntimeTask } from '../runtime/api';
import {
  financeDeliveryRun,
  financeExceptionId,
  financeReconciliationReview,
  financeReconciliationRevise,
  financeReconciliationRun,
  type FinanceDeliveryRecord,
  type FinanceDeliveryResult,
  type FinanceReconciliationResult,
  type FinanceSourceInput,
  type FinanceSourceKind,
} from './api';
import type {
  BankTableMapping,
  InvoiceTableMapping,
  LedgerTableMapping,
} from './normalize';
import type { Direction } from './types';

const inputClass = 'w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100 disabled:cursor-not-allowed disabled:opacity-50';
const buttonClass = 'inline-flex items-center justify-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs text-stone-700 hover:bg-stone-50 dark:border-slate-600 dark:bg-slate-800/60 dark:text-slate-300 dark:hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-45';
const primaryButtonClass = 'inline-flex items-center justify-center rounded-lg border border-cyan-800 bg-cyan-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-cyan-900 disabled:cursor-not-allowed disabled:opacity-45 dark:border-cyan-700 dark:bg-cyan-800 dark:hover:bg-cyan-700';
const panelClass = 'rounded-xl border border-stone-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900/30';

const SOURCE_LABELS: Record<FinanceSourceKind, string> = {
  invoice: '发票',
  bank: '银行流水',
  ledger: '明细账',
};

const TASK_STATUS_LABELS: Record<RuntimeTask['status'], string> = {
  queued: '排队中',
  running: '运行中',
  awaiting_action: '等待处理',
  completed: '已完成',
  failed: '失败',
  cancelled: '已取消',
  interrupted: '已中断',
};

interface SourceField {
  key: string;
  label: string;
  required?: boolean;
  placeholder: string;
}

const SOURCE_FIELDS: Record<FinanceSourceKind, SourceField[]> = {
  invoice: [
    { key: 'invoiceNumber', label: '发票号码列', required: true, placeholder: '列字母，例如：A' },
    { key: 'amount', label: '金额列', required: true, placeholder: '列字母，例如：C' },
    { key: 'id', label: '记录 ID 列', placeholder: '可选列字母；留空按来源单元格生成' },
    { key: 'date', label: '日期列', placeholder: '可选列字母，例如：D' },
    { key: 'counterparty', label: '对方单位列', placeholder: '可选列字母，例如：E' },
    { key: 'businessKey', label: '业务键列', placeholder: '可选列字母；用于重复检查' },
  ],
  bank: [
    { key: 'amount', label: '金额列', required: true, placeholder: '列字母，例如：B' },
    { key: 'id', label: '记录 ID 列', placeholder: '可选列字母，例如：A' },
    { key: 'invoiceNumber', label: '关联发票号列', placeholder: '可选列字母；摘要需先整理成列' },
    { key: 'date', label: '日期列', placeholder: '可选列字母，例如：D' },
    { key: 'counterparty', label: '对方单位列', placeholder: '可选列字母，例如：E' },
    { key: 'businessKey', label: '业务键列', placeholder: '可选列字母；用于重复检查' },
  ],
  ledger: [
    { key: 'amount', label: '金额列', required: true, placeholder: '列字母，例如：B' },
    { key: 'id', label: '记录 ID 列', placeholder: '可选列字母，例如：A' },
    { key: 'date', label: '日期列', placeholder: '可选列字母，例如：C' },
    { key: 'matchGroupId', label: '匹配组 ID 列', placeholder: '可选列字母' },
    { key: 'invoiceId', label: '发票记录 ID 列', placeholder: '可选列字母' },
    { key: 'bankTransactionId', label: '银行流水 ID 列', placeholder: '可选列字母' },
    { key: 'businessKey', label: '业务键列', placeholder: '可选列字母；用于重复检查' },
  ],
};

interface SourceDraft {
  kind: FinanceSourceKind;
  path: string;
  sheet: string;
  range: string;
  hasHeader: boolean;
  columns: Record<string, string>;
  directionMode: 'fixed' | 'column';
  fixedDirection: '' | Direction;
}

function emptySource(kind: FinanceSourceKind): SourceDraft {
  return {
    kind,
    path: '',
    sheet: '',
    range: '',
    hasHeader: true,
    columns: {},
    directionMode: 'fixed',
    fixedDirection: '',
  };
}

function fileName(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

function createRequestId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID();
  return `finance-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function buildSource(draft: SourceDraft): FinanceSourceInput {
  const label = SOURCE_LABELS[draft.kind];
  if (!draft.path.trim()) throw new Error(`请选择${label}文件`);
  if (!/\.(xlsx|csv)$/i.test(draft.path.trim())) throw new Error(`${label}仅支持本地 XLSX 或 CSV 文件`);
  if (!draft.sheet.trim()) throw new Error(`请填写${label} Sheet；CSV 请填写 CSV`);
  if (!draft.range.trim()) throw new Error(`请填写${label}的 A1 范围`);
  const columns = Object.fromEntries(
    Object.entries(draft.columns)
      .map(([key, value]) => [key, value.trim()] as const)
      .filter(([, value]) => Boolean(value)),
  );
  for (const [field, column] of Object.entries(columns)) {
    if (!/^[A-Z]{1,3}$/i.test(column)) throw new Error(`${label}${field}映射必须填写 Excel 列字母（如 A、B、C），不能填写表头文字`);
  }
  for (const field of SOURCE_FIELDS[draft.kind]) {
    if (field.required && !columns[field.key]) throw new Error(`请填写${label}${field.label}`);
  }
  let fixedDirection: Direction | undefined;
  if (draft.directionMode === 'fixed') {
    if (!draft.fixedDirection) throw new Error(`请选择${label}固定方向，或改用方向列`);
    fixedDirection = draft.fixedDirection;
    delete columns.direction;
  } else if (!columns.direction) {
    throw new Error(`请填写${label}方向列，或改用固定方向`);
  } else if (!/^[A-Z]{1,3}$/i.test(columns.direction)) {
    throw new Error(`${label}方向列必须使用 Excel 列字母`);
  }
  const base = {
    id: `${draft.kind}-source`,
    path: draft.path.trim(),
    name: fileName(draft.path.trim()),
    sheet: draft.sheet.trim(),
    range: draft.range.trim(),
    hasHeader: draft.hasHeader,
  };
  const mapping = { columns, ...(fixedDirection ? { direction: fixedDirection } : {}) };
  if (draft.kind === 'invoice') {
    return { ...base, kind: 'invoice', mapping: mapping as InvoiceTableMapping };
  }
  if (draft.kind === 'bank') {
    return { ...base, kind: 'bank', mapping: mapping as BankTableMapping };
  }
  return { ...base, kind: 'ledger', mapping: mapping as LedgerTableMapping };
}

function financeResult(task: RuntimeTask): FinanceReconciliationResult | null {
  if (task.status !== 'completed' || !task.result || typeof task.result !== 'object') return null;
  const candidate = task.result as Partial<FinanceReconciliationResult>;
  if (!candidate.reconciliation || !candidate.reconciliation.summary
    || !Array.isArray(candidate.reconciliation.exceptions) || !Array.isArray(candidate.sources)) return null;
  return candidate as FinanceReconciliationResult;
}

function isFinanceDeliveryResult(value: unknown): value is FinanceDeliveryResult {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<FinanceDeliveryResult>;
  return Boolean(candidate.record?.sourceTaskId && candidate.record.generationId
    && candidate.record.workbook?.path && candidate.record.explanation?.path
    && candidate.record.run?.path && candidate.record.archive?.path);
}

function isReconciliationTask(task: RuntimeTask): boolean {
  return task.kind === 'finance-reconciliation' || task.kind === 'finance-reconciliation-revision';
}

function isFinanceTask(task: RuntimeTask): boolean {
  return isReconciliationTask(task) || task.kind === 'finance-delivery';
}

function formatTime(value: number): string {
  return new Date(value).toLocaleString('zh-CN', { hour12: false });
}

function errorText(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}

interface SourceCardProps {
  source: SourceDraft;
  disabled: boolean;
  onChange: (patch: Partial<SourceDraft>) => void;
  onChoose: () => void;
}

function SourceCard({ source, disabled, onChange, onChoose }: SourceCardProps): React.JSX.Element {
  const label = SOURCE_LABELS[source.kind];
  const fields = SOURCE_FIELDS[source.kind];
  const renderMappingInput = (field: SourceField): React.JSX.Element => (
    <label className="block text-[11px] text-stone-600 dark:text-slate-400" key={field.key}>
      {label} {field.label}{field.required ? <span className="text-rose-600"> *</span> : null}
      <input
        aria-label={`${label} ${field.label}`}
        className={`${inputClass} mt-1`}
        value={source.columns[field.key] ?? ''}
        placeholder={field.placeholder}
        onChange={(event) => onChange({ columns: { ...source.columns, [field.key]: event.target.value } })}
      />
    </label>
  );
  return (
    <section className="rounded-lg border border-stone-200 p-3 dark:border-slate-700" aria-label={`${label}来源设置`}>
      <div className="flex items-center justify-between gap-2">
        <h5 className="text-xs font-semibold text-stone-800 dark:text-slate-100">{label}</h5>
        <button type="button" className={buttonClass} onClick={onChoose} disabled={disabled}>选择{label}文件</button>
      </div>
      <p className="mt-2 break-all text-[11px] text-stone-500 dark:text-slate-400" title={source.path}>
        {source.path || '未选择本地 XLSX/CSV 文件'}
      </p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <label className="text-[11px] text-stone-600 dark:text-slate-400">
          {label} Sheet<span className="text-rose-600"> *</span>
          <input aria-label={`${label} Sheet`} className={`${inputClass} mt-1`} value={source.sheet} placeholder="Sheet1；CSV 填 CSV" onChange={(event) => onChange({ sheet: event.target.value })} />
        </label>
        <label className="text-[11px] text-stone-600 dark:text-slate-400">
          {label} 范围<span className="text-rose-600"> *</span>
          <input aria-label={`${label} 范围`} className={`${inputClass} mt-1 font-mono`} value={source.range} placeholder="A1:H1000" onChange={(event) => onChange({ range: event.target.value })} />
        </label>
      </div>
      <label className="mt-2 flex items-center gap-2 text-[11px] text-stone-600 dark:text-slate-400">
        <input type="checkbox" aria-label={`${label} 首行为表头`} checked={source.hasHeader} onChange={(event) => onChange({ hasHeader: event.target.checked })} />
        {label} 首行为表头
      </label>
      <div className="mt-3 space-y-2">{fields.filter((field) => field.required).map(renderMappingInput)}</div>
      <details className="mt-3 text-[11px]">
        <summary className="cursor-pointer text-stone-500 dark:text-slate-400">更多{label}列映射（可选）</summary>
        <div className="mt-2 space-y-2">{fields.filter((field) => !field.required).map(renderMappingInput)}</div>
      </details>
      <div className="mt-3 border-t border-stone-100 pt-3 dark:border-slate-800">
        <label className="block text-[11px] text-stone-600 dark:text-slate-400">
          {label} 方向方式
          <select aria-label={`${label} 方向方式`} className={`${inputClass} mt-1`} value={source.directionMode} onChange={(event) => onChange({ directionMode: event.target.value as SourceDraft['directionMode'] })}>
            <option value="fixed">整表固定方向</option>
            <option value="column">逐行读取方向列</option>
          </select>
        </label>
        {source.directionMode === 'fixed' ? (
          <label className="mt-2 block text-[11px] text-stone-600 dark:text-slate-400">
            {label} 固定方向<span className="text-rose-600"> *</span>
            <select aria-label={`${label} 固定方向`} className={`${inputClass} mt-1`} value={source.fixedDirection} onChange={(event) => onChange({ fixedDirection: event.target.value as SourceDraft['fixedDirection'] })}>
              <option value="">请选择，不做方向猜测</option>
              <option value="debit">借 / 支出</option>
              <option value="credit">贷 / 收入</option>
            </select>
          </label>
        ) : (
          <label className="mt-2 block text-[11px] text-stone-600 dark:text-slate-400">
            {label} 方向列<span className="text-rose-600"> *</span>
            <input aria-label={`${label} 方向列`} className={`${inputClass} mt-1`} value={source.columns.direction ?? ''} placeholder="Excel 列字母，例如：F" onChange={(event) => onChange({ columns: { ...source.columns, direction: event.target.value } })} />
          </label>
        )}
      </div>
    </section>
  );
}

interface AllocationDraft {
  groupId: string;
  invoiceId: string;
  bankTransactionId: string;
  amount: string;
}

const emptyAllocation = (): AllocationDraft => ({ groupId: '', invoiceId: '', bankTransactionId: '', amount: '' });

interface FinanceResultViewProps {
  task: RuntimeTask;
  result: FinanceReconciliationResult;
  deliveries: FinanceDeliveryRecord[];
  active: boolean;
  onTaskSelected: (taskId: string) => void;
  onRuntimeRefresh: () => Promise<void>;
}

function FinanceResultView({ task, result, deliveries, active, onTaskSelected, onRuntimeRefresh }: FinanceResultViewProps): React.JSX.Element {
  const [busy, setBusy] = useState('');
  const [opening, setOpening] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reviewIds, setReviewIds] = useState<string[]>([]);
  const [decision, setDecision] = useState<'reviewed' | 'rejected'>('reviewed');
  const [reviewReason, setReviewReason] = useState('');
  const [allocations, setAllocations] = useState<AllocationDraft[]>([emptyAllocation()]);
  const [revisionReason, setRevisionReason] = useState('');
  const reconciliation = result.reconciliation;
  const summary = reconciliation.summary;
  const actionsDisabled = !active || Boolean(busy);
  const decisions = new Map(result.reviewDecisions.map((item) => [item.exceptionId, item]));

  const execute = async (key: string, action: () => Promise<void>): Promise<void> => {
    setBusy(key);
    setError('');
    setNotice('');
    try { await action(); } catch (reason) { setError(errorText(reason)); }
    finally { setBusy(''); }
  };

  const deliver = (): Promise<void> => execute('delivery', async () => {
    if (!active) throw new Error('finance-cn 未启用，不能新建交付任务');
    const response = await financeDeliveryRun({ taskId: task.id });
    if (!response.ok) throw new Error(response.error);
    setNotice(`交付任务已提交：${response.taskId}。完成后会在此版本显示四类文件。`);
    await onRuntimeRefresh();
  });

  const review = (): Promise<void> => execute('review', async () => {
    if (!active) throw new Error('finance-cn 未启用，不能提交复核');
    if (!reviewIds.length) throw new Error('请至少选择一项异常进行复核');
    if (!reviewReason.trim()) throw new Error('请填写复核理由');
    const response = await financeReconciliationReview({
      taskId: task.id,
      exceptionIds: reviewIds,
      decision,
      reason: reviewReason.trim(),
    });
    if (!response.ok) throw new Error(response.error);
    setNotice(`已提交 ${reviewIds.length} 项异常的人工复核决定。`);
    setReviewIds([]);
    setReviewReason('');
    await onRuntimeRefresh();
  });

  const revise = (): Promise<void> => execute('revision', async () => {
    if (!active) throw new Error('finance-cn 未启用，不能创建修订');
    if (!revisionReason.trim()) throw new Error('请填写人工分摊修订理由');
    if (!allocations.length) throw new Error('请至少添加一行人工分摊');
    const manualAllocations = allocations.map((item, index) => {
      const groupId = item.groupId.trim();
      const invoiceId = item.invoiceId.trim();
      const bankTransactionId = item.bankTransactionId.trim();
      const amount = item.amount.trim();
      if (!groupId || !invoiceId || !bankTransactionId || !amount) {
        throw new Error(`第 ${index + 1} 行人工分摊信息不完整`);
      }
      return { groupId, invoiceId, bankTransactionId, amount, reason: revisionReason.trim() };
    });
    const response = await financeReconciliationRevise({ taskId: task.id, manualAllocations });
    if (!response.ok) throw new Error(response.error);
    setNotice(`人工分摊修订已提交：${response.taskId}。原版本保持不变。`);
    setAllocations([emptyAllocation()]);
    setRevisionReason('');
    onTaskSelected(response.taskId);
    await onRuntimeRefresh();
  });

  const openArtifact = async (kind: string, path: string): Promise<void> => {
    setOpening(kind);
    setError('');
    try {
      const response = await window.electron.openLocalFile({ path });
      if (!response.ok) throw new Error(response.error || '系统未能打开该文件');
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setOpening('');
    }
  };

  const summaryItems: Array<{ label: string; value: string; amount?: boolean }> = [
    { label: '发票', value: `${summary.invoiceCount} 张 / ${summary.invoiceTotal} CNY`, amount: true },
    { label: '银行流水', value: `${summary.bankTransactionCount} 笔 / ${summary.bankTransactionTotal} CNY`, amount: true },
    { label: '明细账', value: `${summary.ledgerEntryCount} 行` },
    { label: '匹配组', value: `${summary.matchGroupCount} 组 / 已匹配 ${summary.matchedAmount} CNY`, amount: true },
    { label: '未匹配发票', value: `${summary.unmatchedInvoiceAmount} CNY`, amount: true },
    { label: '未匹配银行流水', value: `${summary.unmatchedBankTransactionAmount} CNY`, amount: true },
    { label: '部分匹配发票', value: `${summary.partialInvoiceAmount} CNY`, amount: true },
    { label: '异常', value: `${summary.exceptionCount} 项` },
  ];

  return (
    <div className="space-y-4" data-testid="finance-result">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h4 className="text-sm font-semibold text-stone-800 dark:text-slate-100">{task.title} · v{result.revision}</h4>
          <p className="mt-1 break-all font-mono text-[11px] text-stone-500 dark:text-slate-400">taskId：{task.id} · lineage：{result.lineageId}</p>
          <p className="mt-1 text-[11px] text-stone-500 dark:text-slate-400">完成版本更新于 {formatTime(task.updatedAt)} · 指纹 {result.fingerprint || '未提供'}</p>
        </div>
        <button type="button" className={primaryButtonClass} disabled={actionsDisabled} onClick={() => void deliver()}>
          {busy === 'delivery' ? '正在提交…' : '生成交付包'}
        </button>
      </div>
      {!active ? <p className="rounded-lg bg-amber-50 p-2 text-[11px] text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">当前仅可查看历史和打开已交付文件；交付、复核、修订均需启用 finance-cn。</p> : null}
      {error ? <p role="alert" className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">{error}</p> : null}
      {notice ? <p role="status" className="rounded-lg bg-emerald-50 p-2 text-xs text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300">{notice}</p> : null}

      <section aria-labelledby={`summary-${task.id}`}>
        <h5 id={`summary-${task.id}`} className="mb-2 text-xs font-semibold">对账汇总</h5>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
          {summaryItems.map((item) => (
            <div className="rounded-lg bg-stone-50 p-2.5 dark:bg-slate-900/70" key={item.label}>
              <p className="text-[11px] text-stone-500 dark:text-slate-400">{item.label}</p>
              <p className={`mt-1 break-all text-xs font-medium ${item.amount ? 'font-mono' : ''}`}>{item.value}</p>
            </div>
          ))}
        </div>
        <p className="mt-2 text-[11px] text-stone-500 dark:text-slate-400">金额保持十进制字符串；匹配与异常仅供人工判断，系统不会自动核销、过账或改写原文件。</p>
      </section>

      {result.warnings.length ? (
        <section className="rounded-lg bg-amber-50 p-2.5 dark:bg-amber-950/20">
          <h5 className="text-xs font-medium text-amber-800 dark:text-amber-300">运行警告</h5>
          <ul className="mt-1 list-inside list-disc text-[11px] text-amber-800 dark:text-amber-300">{result.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
        </section>
      ) : null}

      <section aria-labelledby={`sources-${task.id}`}>
        <h5 id={`sources-${task.id}`} className="mb-2 text-xs font-semibold">来源快照与列映射</h5>
        <div className="space-y-2">
          {result.sources.map((source) => (
            <article className="rounded-lg border border-stone-200 p-2.5 dark:border-slate-700" key={source.id}>
              <div className="flex flex-wrap justify-between gap-2 text-xs">
                <strong>{SOURCE_LABELS[source.kind]} · {source.name}</strong>
                <span>{source.recordCount} 条有效记录</span>
              </div>
              <p className="mt-1 break-all text-[11px] text-stone-500 dark:text-slate-400">{source.originalPath}</p>
              <p className="mt-1 font-mono text-[11px] text-stone-500 dark:text-slate-400">{source.sheet}!{source.range} · {source.hasHeader ? '首行表头' : '无表头'} · SHA-256 {source.sha256}</p>
              <details className="mt-1 text-[11px] text-stone-500 dark:text-slate-400">
                <summary className="cursor-pointer">查看快照路径、映射和来源警告</summary>
                <p className="mt-1 break-all">快照：{source.snapshotPath}</p>
                <pre className="mt-1 overflow-auto whitespace-pre-wrap rounded bg-stone-50 p-2 font-mono dark:bg-slate-900">{JSON.stringify(source.mapping, null, 2)}</pre>
                {source.warnings.map((warning) => <p className="mt-1 text-amber-700 dark:text-amber-300" key={warning}>{warning}</p>)}
              </details>
            </article>
          ))}
        </div>
      </section>

      <section aria-labelledby={`exceptions-${task.id}`}>
        <h5 id={`exceptions-${task.id}`} className="mb-2 text-xs font-semibold">异常与人工复核（{reconciliation.exceptions.length}）</h5>
        {reconciliation.exceptions.length ? (
          <fieldset disabled={actionsDisabled} className="space-y-3 disabled:opacity-70">
            <div className="max-h-80 space-y-2 overflow-auto pr-1">
              {reconciliation.exceptions.map((exception, index) => {
                const id = financeExceptionId(exception);
                const existingDecision = decisions.get(id);
                return (
                  <article className="rounded-lg border border-stone-200 p-2.5 dark:border-slate-700" key={`${id}-${index}`}>
                    <label className="flex cursor-pointer items-start gap-2 text-xs">
                      <input
                        type="checkbox"
                        className="mt-0.5"
                        aria-label={`选择复核异常 ${index + 1}`}
                        checked={reviewIds.includes(id)}
                        onChange={(event) => setReviewIds((current) => event.target.checked ? [...new Set([...current, id])] : current.filter((item) => item !== id))}
                      />
                      <span>
                        <span className={exception.severity === 'error' ? 'font-medium text-rose-700 dark:text-rose-300' : 'font-medium text-amber-700 dark:text-amber-300'}>{exception.code} · {exception.severity === 'error' ? '错误' : '警告'}</span>
                        <span className="mt-1 block">{exception.message}</span>
                      </span>
                    </label>
                    {exception.recordIds.length ? <p className="mt-1 break-all text-[11px] text-stone-500">记录：{exception.recordIds.join('、')}</p> : null}
                    {exception.candidateIds.length ? <p className="mt-1 break-all text-[11px] text-stone-500">候选组：{exception.candidateIds.join('、')}</p> : null}
                    {exception.sourceRefs.length ? <p className="mt-1 break-all font-mono text-[11px] text-stone-500">来源：{exception.sourceRefs.map((source) => `${source.address}${source.field ? ` (${source.field})` : ''}`).join('；')}</p> : null}
                    {existingDecision ? <p className="mt-2 rounded bg-stone-50 p-2 text-[11px] text-stone-600 dark:bg-slate-900 dark:text-slate-300">已复核：{existingDecision.decision === 'reviewed' ? '确认已审阅' : '驳回候选'} · {existingDecision.reason} · {formatTime(existingDecision.decidedAt)}</p> : null}
                  </article>
                );
              })}
            </div>
            <div className="grid gap-2 md:grid-cols-[180px_1fr_auto] md:items-end">
              <label className="text-[11px] text-stone-600 dark:text-slate-400">复核决定
                <select aria-label="复核决定" className={`${inputClass} mt-1`} value={decision} onChange={(event) => setDecision(event.target.value as 'reviewed' | 'rejected')}>
                  <option value="reviewed">确认已审阅</option>
                  <option value="rejected">驳回候选</option>
                </select>
              </label>
              <label className="text-[11px] text-stone-600 dark:text-slate-400">复核理由
                <input aria-label="复核理由" className={`${inputClass} mt-1`} value={reviewReason} maxLength={500} placeholder="记录人工判断依据（必填）" onChange={(event) => setReviewReason(event.target.value)} />
              </label>
              <button type="button" className={buttonClass} disabled={actionsDisabled} onClick={() => void review()}>{busy === 'review' ? '正在提交…' : '提交复核'}</button>
            </div>
          </fieldset>
        ) : <p className="rounded-lg bg-stone-50 p-3 text-xs text-stone-500 dark:bg-slate-900 dark:text-slate-400">本版本没有异常；仍需由经办人确认是否生成交付。</p>}
      </section>

      <section aria-labelledby={`revision-${task.id}`}>
        <div className="mb-2">
          <h5 id={`revision-${task.id}`} className="text-xs font-semibold">人工分摊修订</h5>
          <p className="mt-1 text-[11px] text-stone-500 dark:text-slate-400">基于 taskId {task.id} 创建新版本。多行使用相同分摊组 ID 可组成 1:N 或 N:1；金额始终按字符串提交。</p>
        </div>
        <fieldset disabled={actionsDisabled} className="space-y-2 disabled:opacity-70">
          {allocations.map((item, index) => (
            <div className="rounded-lg border border-stone-200 p-2.5 dark:border-slate-700" key={index}>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[11px] font-medium">分摊行 {index + 1}</span>
                {allocations.length > 1 ? <button type="button" className="text-[11px] text-rose-600" onClick={() => setAllocations((current) => current.filter((_, itemIndex) => itemIndex !== index))}>删除本行</button> : null}
              </div>
              <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-4">
                <label className="text-[11px] text-stone-600 dark:text-slate-400">分摊组 ID
                  <input aria-label={`分摊组 ID ${index + 1}`} className={`${inputClass} mt-1`} value={item.groupId} onChange={(event) => setAllocations((current) => current.map((row, rowIndex) => rowIndex === index ? { ...row, groupId: event.target.value } : row))} />
                </label>
                <label className="text-[11px] text-stone-600 dark:text-slate-400">发票记录 ID
                  <input aria-label={`发票记录 ID ${index + 1}`} className={`${inputClass} mt-1`} value={item.invoiceId} onChange={(event) => setAllocations((current) => current.map((row, rowIndex) => rowIndex === index ? { ...row, invoiceId: event.target.value } : row))} />
                </label>
                <label className="text-[11px] text-stone-600 dark:text-slate-400">银行流水记录 ID
                  <input aria-label={`银行流水记录 ID ${index + 1}`} className={`${inputClass} mt-1`} value={item.bankTransactionId} onChange={(event) => setAllocations((current) => current.map((row, rowIndex) => rowIndex === index ? { ...row, bankTransactionId: event.target.value } : row))} />
                </label>
                <label className="text-[11px] text-stone-600 dark:text-slate-400">分摊金额（CNY）
                  <input type="text" inputMode="decimal" aria-label={`分摊金额 ${index + 1}`} className={`${inputClass} mt-1 font-mono`} value={item.amount} placeholder="例如 1000.00" onChange={(event) => setAllocations((current) => current.map((row, rowIndex) => rowIndex === index ? { ...row, amount: event.target.value } : row))} />
                </label>
              </div>
            </div>
          ))}
          <div className="flex flex-wrap items-end gap-2">
            <button type="button" className={buttonClass} onClick={() => setAllocations((current) => [...current, emptyAllocation()])}>添加分摊行</button>
            <label className="min-w-56 flex-1 text-[11px] text-stone-600 dark:text-slate-400">修订理由
              <input aria-label="修订理由" className={`${inputClass} mt-1`} value={revisionReason} placeholder="说明人工分摊依据（必填）" onChange={(event) => setRevisionReason(event.target.value)} />
            </label>
            <button type="button" className={buttonClass} disabled={actionsDisabled} onClick={() => void revise()}>{busy === 'revision' ? '正在提交…' : '创建人工分摊修订'}</button>
          </div>
        </fieldset>
      </section>

      <section aria-labelledby={`delivery-${task.id}`}>
        <h5 id={`delivery-${task.id}`} className="mb-2 text-xs font-semibold">已生成交付</h5>
        {deliveries.length ? deliveries.map((delivery) => {
          const artifacts = [
            { key: 'workbook', label: '打开工作簿', file: delivery.workbook },
            { key: 'explanation', label: '打开说明', file: delivery.explanation },
            { key: 'run', label: '打开运行记录', file: delivery.run },
            { key: 'archive', label: '打开归档包', file: delivery.archive },
          ];
          return (
            <article className="mb-2 rounded-lg border border-stone-200 p-2.5 dark:border-slate-700" key={delivery.generationId}>
              <p className="break-all text-[11px] text-stone-500 dark:text-slate-400">{delivery.generationId} · {formatTime(delivery.createdAt)}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {artifacts.map((artifact) => <button type="button" className={buttonClass} key={artifact.key} disabled={opening === artifact.key} onClick={() => void openArtifact(artifact.key, artifact.file.path)}>{opening === artifact.key ? '正在打开…' : artifact.label}</button>)}
              </div>
              <p className="mt-2 break-all font-mono text-[11px] text-stone-500 dark:text-slate-400">归档 SHA-256：{delivery.archiveSha256}</p>
            </article>
          );
        }) : <p className="text-[11px] text-stone-500 dark:text-slate-400">尚无交付版本。启用 finance-cn 后可基于当前已完成结果生成；系统不会自动交付。</p>}
      </section>
    </div>
  );
}

export interface FinanceWorkspaceProps {
  workspaceId?: string;
  active: boolean;
}

export const FinanceWorkspace: React.FC<FinanceWorkspaceProps> = ({ workspaceId, active }) => {
  const [runtime, setRuntime] = useState<RuntimeSnapshot | null>(null);
  const [runtimeError, setRuntimeError] = useState('');
  const [sources, setSources] = useState<Record<FinanceSourceKind, SourceDraft>>(() => ({
    invoice: emptySource('invoice'),
    bank: emptySource('bank'),
    ledger: emptySource('ledger'),
  }));
  const [title, setTitle] = useState('财务对账');
  const [selectedTaskId, setSelectedTaskId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const mounted = useRef(false);

  const refreshRuntime = useCallback(async (): Promise<void> => {
    try {
      const snapshot = await window.electron.runtimeGetState();
      if (mounted.current) {
        setRuntime(snapshot);
        setRuntimeError('');
      }
    } catch (reason) {
      if (mounted.current) setRuntimeError(`无法读取持久任务：${errorText(reason)}`);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void refreshRuntime();
    const unsubscribe = window.electron.onRuntimeChanged((snapshot) => {
      if (mounted.current) {
        setRuntime(snapshot);
        setRuntimeError('');
      }
    });
    return () => {
      mounted.current = false;
      unsubscribe();
    };
  }, [refreshRuntime]);

  const financeTasks = useMemo(() => (runtime?.tasks ?? [])
    .filter((task) => isFinanceTask(task) && (!workspaceId || !task.workspaceId || task.workspaceId === workspaceId))
    .sort((left, right) => right.updatedAt - left.updatedAt), [runtime, workspaceId]);
  const reconciliationTasks = useMemo(() => financeTasks.filter(isReconciliationTask), [financeTasks]);
  const selectedTask = selectedTaskId ? reconciliationTasks.find((task) => task.id === selectedTaskId) : reconciliationTasks[0];
  const selectedResult = selectedTask ? financeResult(selectedTask) : null;
  const completedTasks = reconciliationTasks.filter((task) => financeResult(task));
  const pendingTasks = financeTasks.filter((task) => task.status !== 'completed').slice(0, 8);
  const selectedDeliveries = useMemo(() => {
    if (!selectedTask || !selectedResult) return [];
    const records = [...(selectedResult.deliveries ?? [])];
    for (const task of financeTasks) {
      if (task.kind !== 'finance-delivery' || task.status !== 'completed' || !isFinanceDeliveryResult(task.result)) continue;
      if (task.result.record.sourceTaskId === selectedTask.id) records.push(task.result.record);
    }
    return [...new Map(records.map((record) => [record.generationId, record])).values()]
      .sort((left, right) => right.createdAt - left.createdAt);
  }, [financeTasks, selectedResult, selectedTask]);

  const updateSource = (kind: FinanceSourceKind, patch: Partial<SourceDraft>): void => {
    setSources((current) => ({ ...current, [kind]: { ...current[kind], ...patch } }));
  };

  const chooseSource = async (kind: FinanceSourceKind): Promise<void> => {
    if (!active || busy) return;
    setError('');
    setNotice('');
    try {
      const paths = await window.electron.redlineChoose();
      if (!paths.length) return;
      const path = paths[0];
      if (!/\.(xlsx|csv)$/i.test(path)) throw new Error(`${SOURCE_LABELS[kind]}仅支持 XLSX/CSV；不提供扫描、OCR 或 PDF 识别`);
      updateSource(kind, { path });
      if (paths.length > 1) setNotice(`${SOURCE_LABELS[kind]}每次使用一份文件，已取所选第一项。`);
    } catch (reason) {
      setError(errorText(reason));
    }
  };

  const run = async (): Promise<void> => {
    if (!active || busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const input = {
        requestId: createRequestId(),
        title: title.trim() || '财务对账',
        ...(workspaceId ? { workspaceId } : {}),
        sources: (['invoice', 'bank', 'ledger'] as const).map((kind) => buildSource(sources[kind])),
      };
      const response = await financeReconciliationRun(input);
      if (!response.ok) throw new Error(response.error);
      setSelectedTaskId(response.taskId);
      setNotice(`对账任务已提交：${response.taskId}。任务结果会从持久运行时自动更新。`);
      await refreshRuntime();
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4 text-stone-800 dark:text-slate-200" data-testid="finance-workspace">
      <header>
        <h3 className="text-sm font-semibold">finance-cn · 本地财务对账</h3>
        <p className="mt-1 text-xs text-stone-500 dark:text-slate-400">严格读取三份 XLSX/CSV，保留单元格来源、异常与版本。仅处理结构化表格，不伪装扫描或 OCR 能力。</p>
      </header>
      {!active ? (
        <section className="rounded-xl border border-dashed border-amber-300 bg-amber-50/60 p-3 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/20 dark:text-amber-300" data-testid="finance-inactive-banner">
          finance-cn 未启用、欠费或当前未选择。已禁止新建对账、交付、复核和修订；持久历史版本与已交付文件仍可查看、打开。
        </section>
      ) : null}
      {runtimeError ? <p role="alert" className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">{runtimeError}</p> : null}
      {error ? <p role="alert" className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">{error}</p> : null}
      {notice ? <p role="status" className="rounded-lg bg-emerald-50 p-2 text-xs text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300">{notice}</p> : null}

      <section className={panelClass} aria-labelledby="finance-new-task">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h4 id="finance-new-task" className="text-xs font-semibold">新建对账</h4>
            <p className="mt-1 text-[11px] text-stone-500 dark:text-slate-400">只填写 Excel 列字母（A、B、C…），不是中文表头；固定方向和方向列二选一，不自动推断。</p>
          </div>
          <label className="w-full max-w-xs text-[11px] text-stone-600 dark:text-slate-400">任务名称
            <input aria-label="任务名称" className={`${inputClass} mt-1`} value={title} disabled={!active || busy} onChange={(event) => setTitle(event.target.value)} />
          </label>
        </div>
        <fieldset disabled={!active || busy} className="grid gap-3 xl:grid-cols-3 disabled:opacity-70">
          {(['invoice', 'bank', 'ledger'] as const).map((kind) => (
            <SourceCard key={kind} source={sources[kind]} disabled={!active || busy} onChange={(patch) => updateSource(kind, patch)} onChoose={() => void chooseSource(kind)} />
          ))}
        </fieldset>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button type="button" className={primaryButtonClass} disabled={!active || busy} onClick={() => void run()}>{busy ? '正在提交…' : '开始对账'}</button>
          <p className="text-[11px] text-stone-500 dark:text-slate-400">提交即生成独立 requestId；任务持久化运行，不自动核销，原始文件保持不变。</p>
        </div>
      </section>

      {pendingTasks.length ? (
        <section className={panelClass} aria-labelledby="finance-task-progress">
          <h4 id="finance-task-progress" className="mb-2 text-xs font-semibold">任务进展</h4>
          <div className="space-y-2">
            {pendingTasks.map((task) => (
              <article className="rounded-lg bg-stone-50 p-2 text-[11px] dark:bg-slate-900" key={task.id}>
                <div className="flex flex-wrap justify-between gap-2"><span>{task.title}</span><strong>{TASK_STATUS_LABELS[task.status]}</strong></div>
                <p className="mt-1 break-all font-mono text-stone-500">{task.id}</p>
                {task.error ? <p className="mt-1 text-rose-600">{task.error}</p> : null}
                {task.steps.length ? <p className="mt-1 text-stone-500">{task.steps[task.steps.length - 1].title} · {task.steps[task.steps.length - 1].status}</p> : null}
              </article>
            ))}
          </div>
        </section>
      ) : null}

      <section className={panelClass} aria-labelledby="finance-selected-result">
        <h4 id="finance-selected-result" className="sr-only">当前对账结果</h4>
        {selectedTask && selectedResult ? (
          <FinanceResultView
            key={selectedTask.id}
            task={selectedTask}
            result={selectedResult}
            deliveries={selectedDeliveries}
            active={active}
            onTaskSelected={setSelectedTaskId}
            onRuntimeRefresh={refreshRuntime}
          />
        ) : selectedTask ? (
          <div className="rounded-lg bg-stone-50 p-4 text-xs dark:bg-slate-900">
            <p>{selectedTask.title} · {TASK_STATUS_LABELS[selectedTask.status]}</p>
            <p className="mt-1 break-all font-mono text-[11px] text-stone-500">{selectedTask.id}</p>
            {selectedTask.error ? <p className="mt-2 text-rose-600">{selectedTask.error}</p> : <p className="mt-2 text-stone-500">任务尚无完整结果；运行完成后将在此显示汇总、异常与来源。</p>}
          </div>
        ) : selectedTaskId ? (
          <p className="rounded-lg bg-stone-50 p-4 text-xs text-stone-500 dark:bg-slate-900 dark:text-slate-400">任务 {selectedTaskId} 已提交，等待持久运行时状态。</p>
        ) : (
          <p className="rounded-lg border border-dashed border-stone-300 p-6 text-center text-xs text-stone-500 dark:border-slate-700 dark:text-slate-400">{runtime ? '尚无对账结果。请选择三份本地表格并明确配置后启动。' : '正在读取持久对账历史…'}</p>
        )}
      </section>

      <section className={panelClass} aria-labelledby="finance-history">
        <h4 id="finance-history" className="text-xs font-semibold">已完成历史版本（{completedTasks.length}）</h4>
        <p className="mt-1 text-[11px] text-stone-500 dark:text-slate-400">修订生成新 taskId，并保留 parentTaskId 与 lineageId；查看历史不会启动新任务。</p>
        {completedTasks.length ? (
          <div className="mt-3 space-y-2">
            {completedTasks.map((task) => {
              const result = financeResult(task)!;
              return (
                <button type="button" className={`w-full rounded-lg border p-2.5 text-left text-xs ${selectedTask?.id === task.id ? 'border-cyan-700 bg-cyan-50/50 dark:border-cyan-700 dark:bg-cyan-950/20' : 'border-stone-200 hover:bg-stone-50 dark:border-slate-700 dark:hover:bg-slate-800/50'}`} key={task.id} onClick={() => setSelectedTaskId(task.id)}>
                  <span className="flex flex-wrap items-center justify-between gap-2"><strong>{task.title} · v{result.revision}</strong><span className="text-[11px] text-stone-500">{formatTime(task.updatedAt)}</span></span>
                  <span className="mt-1 block break-all font-mono text-[11px] text-stone-500">taskId {task.id}{task.parentTaskId ? ` · parent ${task.parentTaskId}` : ''} · lineage {result.lineageId}</span>
                </button>
              );
            })}
          </div>
        ) : <p className="mt-3 text-xs text-stone-500 dark:text-slate-400">暂无已完成版本。</p>}
      </section>
    </div>
  );
};

export default FinanceWorkspace;
