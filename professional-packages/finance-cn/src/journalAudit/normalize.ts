import { canonicalCny, subtractCny } from '../money';
import type { TableCell, TablePreview } from '../table';
import { parseFinanceDate } from '../normalize';
import { validateProvenance, validateTable } from '../checkpoint';
import type { FinanceEngineSourceInput } from '../engine-types';
import type { CnyAmount, Direction, FinanceField, FinancePeriod, FinanceSourceRef } from '../types';
import type { FinanceAccountCategory } from '../accounting-types';
import type { JournalAuditOptions, JournalAuditRuleCategory } from './types';

export type JournalAuditSourceKind = 'vouchers' | 'accounts' | 'opening-balances';
type AmountField = 'debit' | 'credit' | 'amount' | 'direction' | 'date' | 'accountCode';

const SOURCE_ID = /^[A-Za-z0-9._-]{1,80}$/;
const COLUMN = /^[A-Z]{1,3}$/i;
const MAPPING_FIELDS: Record<JournalAuditSourceKind, ReadonlySet<string>> = {
  vouchers: new Set(['voucherId', 'lineId', 'date', 'accountCode', 'accountName', 'debit', 'credit', 'amount', 'direction', 'summary', 'counterparty', 'documentId']),
  accounts: new Set(['accountCode', 'accountName', 'accountCategory', 'normalDirection', 'auxiliary']),
  'opening-balances': new Set(['accountCode', 'debit', 'credit', 'counterparty', 'documentId']),
};
const CATEGORIES: Record<string, FinanceAccountCategory> = {
  asset: 'asset', 资产: 'asset', liability: 'liability', 负债: 'liability', equity: 'equity', 权益: 'equity', 共同: 'equity',
  income: 'income', 收入: 'income', expense: 'expense', 费用: 'expense', 成本: 'expense', 损益: 'expense',
};

export interface JournalAuditRowIssue {
  category: JournalAuditRuleCategory;
  message: string;
  sourceRefs: FinanceSourceRef[];
}

export interface JournalRawLine {
  voucherId: string;
  lineId: string;
  /** 规范化 ISO 日期；无法解析时为 null。 */
  date: string | null;
  accountCode: string;
  accountName: string;
  summary: string;
  /** 借方 − 贷方的带符号净额；金额或方向无法解析时为 0.00 且 amountUsable=false。 */
  net: CnyAmount;
  /** 单元格原值（保留符号）；单金额方向布局按方向归入借方或贷方。 */
  debitRaw: CnyAmount;
  creditRaw: CnyAmount;
  bothSides: boolean;
  negative: boolean;
  precisionFolded: string | null;
  /** 金额与方向可解析，可参与凭证借贷平衡。 */
  amountUsable: boolean;
  /** 要素完整：金额、方向、日期均可识别。 */
  valid: boolean;
  rowNumber: number;
  counterparty: string;
  documentId: string;
  source: FinanceSourceRef;
  fieldSources: Partial<Record<AmountField, FinanceSourceRef>>;
}

export interface JournalRawAccount {
  code: string;
  name: string;
  category: FinanceAccountCategory | null;
  normalDirection: Direction | null;
}

export interface JournalRawOpening {
  accountCode: string;
  counterparty: string;
  net: CnyAmount;
  debit: CnyAmount;
  credit: CnyAmount;
}

export interface JournalSourceSummary {
  id: string;
  kind: JournalAuditSourceKind;
  name: string;
  sheet: string;
  range: string;
  hasHeader: boolean;
  recordCount: number;
  sha256: string;
}

export interface JournalNormalizedInput {
  lines: JournalRawLine[];
  accounts: JournalRawAccount[];
  openings: JournalRawOpening[];
  rowIssues: JournalAuditRowIssue[];
  formulaCells: number;
  sources: JournalSourceSummary[];
}

export function journalSign(value: CnyAmount): number {
  return value.startsWith('-') ? -1 : value === '0.00' ? 0 : 1;
}

export function journalAbsolute(value: CnyAmount): CnyAmount {
  return value.startsWith('-') ? value.slice(1) : value;
}

export function journalNegate(value: CnyAmount): CnyAmount {
  return value.startsWith('-') ? value.slice(1) : value === '0.00' ? value : `-${value}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function civilDate(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && parseFinanceDate(value) === value;
}

export function validJournalPeriod(value: unknown): value is FinancePeriod {
  return isRecord(value) && typeof value.id === 'string' && Boolean(value.id.trim()) && value.id.length <= 80
    && civilDate(value.start) && civilDate(value.end) && value.start <= value.end;
}

function descriptor(source: unknown, index: number): FinanceEngineSourceInput {
  if (!isRecord(source)) throw new Error(`分录检查第 ${index + 1} 个来源配置无效`);
  if (typeof source.id !== 'string' || !SOURCE_ID.test(source.id)) throw new Error('分录检查来源 id 须为 1–80 位字母、数字、点、下划线或连字符');
  if (source.kind !== 'vouchers' && source.kind !== 'accounts' && source.kind !== 'opening-balances') {
    throw new Error(`来源 ${String(source.id)}：分录差错检查只接受 vouchers、accounts 或 opening-balances 来源`);
  }
  const id = source.id as string;
  if (typeof source.sheet !== 'string' || !source.sheet.trim() || typeof source.range !== 'string' || !source.range.trim()) {
    throw new Error(`来源 ${id} 必须明确 sheet 与 range`);
  }
  if (typeof source.hasHeader !== 'boolean') throw new Error(`来源 ${id} 必须明确 hasHeader`);
  if (!isRecord(source.mapping) || !isRecord(source.mapping.columns)) throw new Error(`来源 ${id} 的列映射无效`);
  const columns: Record<string, string> = {};
  for (const [field, raw] of Object.entries(source.mapping.columns)) {
    if (raw === undefined || raw === '') continue;
    if (typeof raw !== 'string' || !COLUMN.test(raw.trim())) throw new Error(`来源 ${id} 的列映射 ${field} 必须使用 Excel 列字母`);
    if (!MAPPING_FIELDS[source.kind].has(field)) throw new Error(`来源 ${id}：${source.kind} 不支持列映射 ${field}`);
    columns[field] = raw.trim().toUpperCase();
  }
  const mapped = Object.values(columns);
  if (new Set(mapped).size !== mapped.length) throw new Error(`来源 ${id} 不得把多个字段映射到同一列`);
  const required = source.kind === 'vouchers' ? ['voucherId', 'date', 'accountCode']
    : source.kind === 'accounts' ? ['accountCode', 'accountName'] : ['accountCode', 'debit', 'credit'];
  for (const field of required) if (!columns[field]) throw new Error(`来源 ${id}（${source.kind}）必须映射 ${field} 列`);
  if (source.kind === 'vouchers') {
    const twoSides = Boolean(columns.debit && columns.credit && !columns.amount && !columns.direction);
    const single = Boolean(columns.amount && columns.direction && !columns.debit && !columns.credit);
    if (!twoSides && !single) throw new Error(`来源 ${id}：凭证金额必须二选一——借方+贷方两列，或金额+方向单列`);
  }
  return {
    id, kind: source.kind,
    ...(typeof source.name === 'string' && source.name.trim() ? { name: source.name } : {}),
    ...(typeof source.path === 'string' && source.path ? { path: source.path } : {}),
    sheet: source.sheet, range: source.range, hasHeader: source.hasHeader,
    mapping: { columns },
    ...(isRecord(source.provenance) ? { provenance: source.provenance as unknown as FinanceEngineSourceInput['provenance'] } : {}),
    ...(isRecord(source.table) ? { table: source.table as unknown as TablePreview } : {}),
  } as FinanceEngineSourceInput;
}

/** Descriptor-level gate used before any host source.read: no file is touched for a malformed request. */
export function validateJournalAuditRequest(input: Record<string, unknown>): {
  title: string;
  sources: FinanceEngineSourceInput[];
  period: FinancePeriod | null;
  options: Required<JournalAuditOptions>;
} {
  if (!isRecord(input.journalAudit) || !Array.isArray(input.journalAudit.sources) || !input.journalAudit.sources.length || input.journalAudit.sources.length > 3) {
    throw new Error('分录差错检查需要在 journalAudit.sources 提供 1–3 个来源：一个凭证来源，可选科目表和期初余额');
  }
  const title = input.journalAudit.title;
  if (title !== undefined && (typeof title !== 'string' || !title.trim() || title.length > 200)) {
    throw new Error('分录差错检查名称须为 1–200 字的字符串');
  }
  const sources = input.journalAudit.sources.map(descriptor);
  if (new Set(sources.map((source) => source.id)).size !== sources.length) throw new Error('分录检查来源 id 不得重复');
  if (new Set(sources.map((source) => source.kind)).size !== sources.length) throw new Error('分录检查每种来源类型只能提供一个');
  if (!sources.some((source) => source.kind === 'vouchers')) throw new Error('分录差错检查必须提供一个 vouchers 凭证来源');
  const periodValue = input.journalAudit.period;
  const periodProvided = isRecord(periodValue) && Object.keys(periodValue).length > 0;
  if (periodProvided && !validJournalPeriod(periodValue)) {
    throw new Error('检查期间必须提供 id 及严格 ISO 的 start/end 日期，且 start <= end');
  }
  const optionsValue = input.journalAudit.options;
  const optionKeys = ['informational', 'hideInformational'];
  if (optionsValue !== undefined && optionsValue !== null
    && (!isRecord(optionsValue) || Object.keys(optionsValue).some((key) => !optionKeys.includes(key))
      || optionKeys.some((key) => optionsValue[key] !== undefined && typeof optionsValue[key] !== 'boolean'))) {
    throw new Error('分录检查选项只接受布尔值 informational 或 hideInformational');
  }
  // 工作区复选框缺省为 false，因此用 hideInformational 表达“默认输出提示级发现”。
  const hide = isRecord(optionsValue) && optionsValue.hideInformational === true;
  return {
    title: typeof title === 'string' ? title.trim() : '会计分录差错检查',
    sources,
    period: periodProvided && validJournalPeriod(periodValue) ? { id: periodValue.id, start: periodValue.start, end: periodValue.end } : null,
    options: { informational: !hide && (!isRecord(optionsValue) || optionsValue.informational !== false) },
  };
}

function dataRows(table: TablePreview, hasHeader: boolean): TableCell[][] {
  return hasHeader ? table.rows.slice(1) : table.rows;
}

function cellText(cell: TableCell | undefined): string {
  if (!cell || cell.value === null || cell.value === undefined) return '';
  if (typeof cell.value === 'string') return cell.value.trim();
  return String(cell.value);
}

function refOf(sourceId: string, table: TablePreview, cell: TableCell | undefined, field?: FinanceField): FinanceSourceRef | undefined {
  if (!cell) return undefined;
  const name = cell.address.includes('!') ? cell.address.slice(cell.address.lastIndexOf('!') + 1) : cell.address;
  return { sourceId, sheet: table.sheet, cell: name, address: `${table.sheet}!${name}`, ...(field ? { field } : {}) };
}

function excelRowOf(row: readonly TableCell[], rowIndex: number): number {
  return Number(/\d+/.exec(row.find((cell) => cell.address)?.address ?? '')?.[0] ?? rowIndex + 1);
}

interface ParsedAmount { net: CnyAmount; folded: string | null; invalid: string | null }

const EMPTY_AMOUNT: ParsedAmount = { net: '0.00', folded: null, invalid: null };

/** Text amounts stay exact; numeric cells fold only sub-micro floating noise and disclose it. */
function parseAmountCell(cell: TableCell | undefined): ParsedAmount {
  if (!cell || cell.value === null || cell.value === undefined) return EMPTY_AMOUNT;
  if (typeof cell.value === 'number') {
    if (!Number.isFinite(cell.value)) return { ...EMPTY_AMOUNT, invalid: '金额不是有限数值' };
    const text = String(cell.value);
    if (/^-?\d+(?:\.\d{1,2})?$/.test(text)) return { net: canonicalCny(text), folded: null, invalid: null };
    const fixed = cell.value.toFixed(2);
    if (Math.abs(cell.value - Number(fixed)) <= 1e-6) return { net: canonicalCny(fixed), folded: text, invalid: null };
    return { ...EMPTY_AMOUNT, invalid: `数值金额 ${text} 的小数位超过两位` };
  }
  if (typeof cell.value !== 'string') return { ...EMPTY_AMOUNT, invalid: '金额不是文本或数值' };
  const raw = cell.value.trim();
  if (!raw || /^[-—_/\\|]+$/.test(raw)) return EMPTY_AMOUNT;
  try {
    return { net: canonicalCny(raw), folded: null, invalid: null };
  } catch {
    return { ...EMPTY_AMOUNT, invalid: `金额“${raw.slice(0, 40)}”无法识别` };
  }
}

export function parseJournalDirection(value: unknown): Direction | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value.normalize('NFKC').toLowerCase().replace(/[\s()（）]/g, '');
  if (['借', '借方', 'debit', 'dr', 'd', 'j', '收', '收入', '入'].includes(text)) return 'debit';
  if (['贷', '贷方', 'credit', 'cr', 'c', '付', '支出', '出'].includes(text)) return 'credit';
  return undefined;
}

function parseCellDate(cell: TableCell | undefined): string | null {
  if (!cell || cell.value === null || cell.value === undefined || cell.value === '') return null;
  if (typeof cell.value === 'number') {
    // Excel 1900 date system serial; disclosed as a numeric date cell, never a guess for text values.
    return Number.isInteger(cell.value) && cell.value >= 20_000 && cell.value <= 80_000
      ? parseFinanceDate(new Date(Date.UTC(1899, 11, 30) + cell.value * 86_400_000).toISOString().slice(0, 10)) ?? null
      : null;
  }
  if (typeof cell.value !== 'string') return null;
  const raw = cell.value.trim();
  const iso = /^(\d{4}-\d{2}-\d{2})T/.exec(raw);
  if (iso) return parseFinanceDate(iso[1]!) ?? null;
  return parseFinanceDate(raw) ?? null;
}

function emptyRow(row: readonly TableCell[]): boolean {
  return row.every((cell) => cell.value === null || cell.value === undefined || String(cell.value).trim() === '');
}

function sourceSummary(source: FinanceEngineSourceInput, recordCount: number): JournalSourceSummary {
  return {
    id: source.id, kind: source.kind as JournalAuditSourceKind, name: source.name?.trim() || source.id, sheet: source.sheet, range: source.range,
    hasHeader: source.hasHeader, recordCount, sha256: source.provenance?.sha256 ?? '',
  };
}

function readerOf(source: FinanceEngineSourceInput): (row: readonly TableCell[], field: string) => TableCell | undefined {
  const table = source.table!;
  const resolved: Partial<Record<string, number>> = {};
  for (const [field, letter] of Object.entries(source.mapping.columns as Record<string, string>)) {
    const matches = table.columns.flatMap((column, index) => column.trim().toUpperCase() === letter ? [index] : []);
    if (matches.length !== 1) throw new Error(`来源 ${source.id} 的列映射 ${field}=${letter} 必须对应 TablePreview 中恰好一列`);
    resolved[field] = matches[0];
  }
  return (row, field) => {
    const index = resolved[field];
    return index === undefined ? undefined : row[index];
  };
}

function normalizeJournal(source: FinanceEngineSourceInput, normalized: JournalNormalizedInput): void {
  const table = source.table!;
  const at = readerOf(source);
  const voucherCounts = new Map<string, number>();
  let count = 0;
  dataRows(table, source.hasHeader).forEach((row, rowIndex) => {
    if (emptyRow(row)) return;
    const excelRow = excelRowOf(row, rowIndex);
    const voucherCell = at(row, 'voucherId');
    const accountCell = at(row, 'accountCode');
    const dateCell = at(row, 'date');
    const voucherId = cellText(voucherCell);
    const accountCode = cellText(accountCell);
    const problems: string[] = [];
    if (!voucherId) problems.push('缺少凭证号');
    if (!accountCode) problems.push('缺少科目');
    const date = parseCellDate(dateCell);
    if (!date) problems.push(`日期“${cellText(dateCell).slice(0, 20) || '空'}”无法识别`);
    const refs: JournalRawLine['fieldSources'] = {};
    let net: CnyAmount = '0.00';
    let debitRaw: CnyAmount = '0.00';
    let creditRaw: CnyAmount = '0.00';
    let folded: string | null = null;
    let amountUsable = false;
    if (at(row, 'amount') !== undefined || at(row, 'direction') !== undefined) {
      const amountCell = at(row, 'amount');
      const directionCell = at(row, 'direction');
      if (amountCell?.formula) normalized.formulaCells += 1;
      refs.amount = refOf(source.id, table, amountCell, 'amount');
      refs.direction = refOf(source.id, table, directionCell, 'direction');
      const amount = parseAmountCell(amountCell);
      const direction = parseJournalDirection(directionCell?.value);
      // A zero amount with a blank direction is a placeholder line, not an unreadable one.
      const placeholder = !amount.invalid && amount.net === '0.00' && !cellText(directionCell);
      if (amount.invalid) problems.push(amount.invalid);
      if (!direction && !placeholder) problems.push(`方向“${cellText(directionCell).slice(0, 20) || '空'}”无法识别`);
      amountUsable = !amount.invalid && (Boolean(direction) || placeholder);
      if (amountUsable && direction === 'debit') debitRaw = amount.net;
      if (amountUsable && direction === 'credit') creditRaw = amount.net;
      folded = amount.folded;
    } else {
      const debitCell = at(row, 'debit');
      const creditCell = at(row, 'credit');
      if (debitCell?.formula) normalized.formulaCells += 1;
      if (creditCell?.formula) normalized.formulaCells += 1;
      refs.debit = refOf(source.id, table, debitCell, 'debit');
      refs.credit = refOf(source.id, table, creditCell, 'credit');
      const debit = parseAmountCell(debitCell);
      const credit = parseAmountCell(creditCell);
      if (debit.invalid) problems.push(`借方${debit.invalid}`);
      if (credit.invalid) problems.push(`贷方${credit.invalid}`);
      amountUsable = !debit.invalid && !credit.invalid;
      if (amountUsable) {
        debitRaw = debit.net;
        creditRaw = credit.net;
      }
      folded = debit.folded ?? credit.folded ?? null;
    }
    if (amountUsable) net = subtractCny(debitRaw, creditRaw);
    const bothSides = amountUsable && journalSign(debitRaw) !== 0 && journalSign(creditRaw) !== 0;
    const negative = debitRaw.startsWith('-') || creditRaw.startsWith('-');
    if (dateCell?.formula) normalized.formulaCells += 1;
    refs.date = refOf(source.id, table, dateCell, 'date');
    refs.accountCode = refOf(source.id, table, accountCell, 'accountCode');
    const primary = refOf(source.id, table, voucherCell ?? accountCell ?? row[0]);
    if (!primary) return;
    if (problems.length) {
      normalized.rowIssues.push({
        category: 'completeness',
        message: `${source.id} 第 ${excelRow} 行：${problems.join('；')}`,
        sourceRefs: [primary, ...Object.values(refs).filter((item): item is FinanceSourceRef => Boolean(item))],
      });
    }
    if (!voucherId) return;
    const position = (voucherCounts.get(voucherId) ?? 0) + 1;
    voucherCounts.set(voucherId, position);
    count += 1;
    normalized.lines.push({
      voucherId,
      lineId: cellText(at(row, 'lineId')) || String(position),
      date,
      accountCode,
      accountName: cellText(at(row, 'accountName')),
      summary: cellText(at(row, 'summary')).slice(0, 200),
      net,
      debitRaw,
      creditRaw,
      bothSides,
      negative,
      precisionFolded: folded,
      amountUsable,
      valid: problems.length === 0,
      rowNumber: excelRow,
      counterparty: cellText(at(row, 'counterparty')),
      documentId: cellText(at(row, 'documentId')),
      source: primary,
      fieldSources: refs,
    });
  });
  normalized.sources.push(sourceSummary(source, count));
}

function normalizeAccounts(source: FinanceEngineSourceInput, normalized: JournalNormalizedInput): void {
  const table = source.table!;
  const at = readerOf(source);
  let count = 0;
  dataRows(table, source.hasHeader).forEach((row, rowIndex) => {
    if (emptyRow(row)) return;
    count += 1;
    const excelRow = excelRowOf(row, rowIndex);
    const code = cellText(at(row, 'accountCode'));
    const name = cellText(at(row, 'accountName'));
    const categoryText = cellText(at(row, 'accountCategory')).toLowerCase();
    const directionText = cellText(at(row, 'normalDirection'));
    const direction = parseJournalDirection(directionText);
    const problems: string[] = [];
    if (!code) problems.push('缺少科目编码');
    if (!name) problems.push('缺少科目名称');
    if (at(row, 'accountCategory') !== undefined && !CATEGORIES[categoryText]) problems.push(`类别“${categoryText.slice(0, 20)}”无法识别`);
    if (at(row, 'normalDirection') !== undefined && !direction) problems.push(`方向“${directionText.slice(0, 20)}”无法识别`);
    if (problems.length) {
      normalized.rowIssues.push({
        category: 'account',
        message: `科目表 ${source.id} 第 ${excelRow} 行：${problems.join('；')}`,
        sourceRefs: [refOf(source.id, table, at(row, 'accountCode') ?? row[0])].filter((item): item is FinanceSourceRef => Boolean(item)),
      });
      return;
    }
    normalized.accounts.push({ code, name, category: CATEGORIES[categoryText] ?? null, normalDirection: direction ?? null });
  });
  normalized.sources.push(sourceSummary(source, count));
}

function normalizeOpenings(source: FinanceEngineSourceInput, normalized: JournalNormalizedInput): void {
  const table = source.table!;
  const at = readerOf(source);
  let count = 0;
  dataRows(table, source.hasHeader).forEach((row, rowIndex) => {
    if (emptyRow(row)) return;
    count += 1;
    const excelRow = excelRowOf(row, rowIndex);
    const accountCode = cellText(at(row, 'accountCode'));
    const debit = parseAmountCell(at(row, 'debit'));
    const credit = parseAmountCell(at(row, 'credit'));
    if (!accountCode || debit.invalid || credit.invalid) {
      normalized.rowIssues.push({
        category: 'balance',
        message: `期初余额 ${source.id} 第 ${excelRow} 行：${[!accountCode && '缺少科目编码', debit.invalid, credit.invalid].filter(Boolean).join('；')}`,
        sourceRefs: [refOf(source.id, table, at(row, 'accountCode') ?? row[0])].filter((item): item is FinanceSourceRef => Boolean(item)),
      });
      return;
    }
    normalized.openings.push({
      accountCode, counterparty: cellText(at(row, 'counterparty')),
      net: subtractCny(debit.net, credit.net), debit: debit.net, credit: credit.net,
    });
  });
  normalized.sources.push(sourceSummary(source, count));
}

/**
 * Tolerant journal reading for the audit only: text or numeric amounts, debit/credit or amount/direction
 * layouts, optional line ids, summary and formula cells. Every relaxation is disclosed in the result.
 */
export function normalizeJournalAuditSources(sources: readonly unknown[]): JournalNormalizedInput {
  const normalized: JournalNormalizedInput = { lines: [], accounts: [], openings: [], rowIssues: [], formulaCells: 0, sources: [] };
  for (const raw of sources) {
    const source = descriptor(raw, normalized.sources.length);
    validateProvenance(source);
    const table = validateTable(source, { allowFormula: true });
    const withTable = { ...source, table };
    if (source.kind === 'vouchers') normalizeJournal(withTable, normalized);
    else if (source.kind === 'accounts') normalizeAccounts(withTable, normalized);
    else normalizeOpenings(withTable, normalized);
  }
  if (!normalized.sources.some((source) => source.kind === 'vouchers')) throw new Error('分录差错检查缺少凭证来源');
  return normalized;
}
