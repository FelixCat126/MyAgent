import type { RuntimeTask } from '../runtime/api';
import type {
  FinanceDeliveryResult,
  FinanceReconciliationResult,
  FinanceSourceInput,
  FinanceSourceKind,
} from './api';
import type {
  BankTableMapping,
  InvoiceTableMapping,
  LedgerTableMapping,
} from './normalize';
import type { Direction } from './types';

export const FINANCE_UI = {
  inputClass: 'w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100 disabled:cursor-not-allowed disabled:opacity-50',
  buttonClass: 'inline-flex items-center justify-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs text-stone-700 hover:bg-stone-50 dark:border-slate-600 dark:bg-slate-800/60 dark:text-slate-300 dark:hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-45',
  primaryButtonClass: 'inline-flex items-center justify-center rounded-lg border border-cyan-800 bg-cyan-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-cyan-900 disabled:cursor-not-allowed disabled:opacity-45 dark:border-cyan-700 dark:bg-cyan-800 dark:hover:bg-cyan-700',
  panelClass: 'rounded-xl border border-stone-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900/30',
} as const;

export const SOURCE_LABELS: Record<FinanceSourceKind, string> = {
  invoice: '发票',
  bank: '银行流水',
  ledger: '明细账',
};

export const TASK_STATUS_LABELS: Record<RuntimeTask['status'], string> = {
  queued: '排队中',
  running: '运行中',
  awaiting_action: '等待处理',
  completed: '已完成',
  failed: '失败',
  cancelled: '已取消',
  interrupted: '已中断',
};

export interface SourceField {
  key: string;
  label: string;
  required?: boolean;
  placeholder: string;
}

export const SOURCE_FIELDS: Record<FinanceSourceKind, SourceField[]> = {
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

export interface SourceDraft {
  kind: FinanceSourceKind;
  path: string;
  sheet: string;
  range: string;
  hasHeader: boolean;
  columns: Record<string, string>;
  directionMode: 'fixed' | 'column';
  fixedDirection: '' | Direction;
}

export function emptySource(kind: FinanceSourceKind): SourceDraft {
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

export function fileName(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

export function createRequestId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID();
  return `finance-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

export function buildSource(draft: SourceDraft): FinanceSourceInput {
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

export function financeResult(task: RuntimeTask): FinanceReconciliationResult | null {
  if (task.status !== 'completed' || !task.result || typeof task.result !== 'object') return null;
  const candidate = task.result as Partial<FinanceReconciliationResult>;
  if (!candidate.reconciliation || !candidate.reconciliation.summary
    || !Array.isArray(candidate.reconciliation.exceptions) || !Array.isArray(candidate.sources)) return null;
  return candidate as FinanceReconciliationResult;
}

export function isFinanceDeliveryResult(value: unknown): value is FinanceDeliveryResult {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<FinanceDeliveryResult>;
  return Boolean(candidate.record?.sourceTaskId && candidate.record.generationId
    && candidate.record.workbook?.path && candidate.record.explanation?.path
    && candidate.record.run?.path && candidate.record.archive?.path);
}

export function isReconciliationTask(task: RuntimeTask): boolean {
  return task.kind === 'finance-reconciliation' || task.kind === 'finance-reconciliation-revision';
}

export function isFinanceTask(task: RuntimeTask): boolean {
  return isReconciliationTask(task) || task.kind === 'finance-delivery';
}

export function formatTime(value: number): string {
  return new Date(value).toLocaleString('zh-CN', { hour12: false });
}

export function errorText(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}
