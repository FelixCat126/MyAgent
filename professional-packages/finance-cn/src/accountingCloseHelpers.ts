import { canonicalCny, compareCny, subtractCny, sumCny } from './money';
import { parseFinanceDate } from './normalize';
import type {
  FinanceAccount,
  FinanceAccountCategory,
  FinanceCashFlowItem,
  FinanceCloseAdjustmentInput,
  FinanceCloseAdjustmentKind,
  FinanceCloseAdjustmentLine,
  FinanceOpeningBalance,
  FinanceStatementGroup,
  FinanceStatementMapping,
  FinanceVoucherBalance,
  FinanceVoucherLine,
  FinanceWorkpaperItem,
} from './accounting-types';
import type {
  CnyAmount,
  Direction,
  FinanceException,
  FinanceExceptionCode,
  FinancePeriod,
  FinanceSourceRef,
} from './types';

const CELL = /^[A-Z]+[1-9]\d*$/;
export const CATEGORIES = new Set<FinanceAccountCategory>(['asset', 'liability', 'equity', 'income', 'expense']);
const GROUP_ORDER: Record<FinanceStatementGroup, number> = { asset: 0, liability: 1, equity: 2, income: 3, expense: 4 };
export const ZERO = '0.00';

export interface NormalizedOpening extends FinanceOpeningBalance {
  auxiliaryComplete: boolean;
}

export interface NormalizedLine extends FinanceVoucherLine {
  origin: 'voucher' | 'close-adjustment';
  adjustmentKind?: FinanceCloseAdjustmentKind;
  originalVoucherId?: string;
  auxiliaryComplete: boolean;
  cashComplete: boolean;
  valid: boolean;
}

export interface LineValidationContext {
  period: FinancePeriod;
  periodRangeValid: boolean;
  accountByCode: ReadonlyMap<string, FinanceAccount>;
  cashAccountCodes: ReadonlySet<string>;
  cashFlowItemByCode: ReadonlyMap<string, FinanceCashFlowItem>;
  adjustment?: FinanceCloseAdjustmentInput;
}

export interface AuxiliaryAccumulator {
  accountCode: string;
  auxiliary: 'receivable' | 'payable';
  counterparty: string;
  documentId: string;
  dueOns: Set<string>;
  openingDebit: CnyAmount;
  openingCredit: CnyAmount;
  periodDebit: CnyAmount;
  periodCredit: CnyAmount;
  sources: FinanceSourceRef[];
}

export interface MutableTrialRow {
  accountCode: string;
  openingDebit: CnyAmount;
  openingCredit: CnyAmount;
  periodDebit: CnyAmount;
  periodCredit: CnyAmount;
  sources: FinanceSourceRef[];
}

export interface MutableWorkpaperItem extends FinanceWorkpaperItem {
  statement: 'balance-sheet' | 'income-statement';
}

export function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

export function sortedUnique(values: readonly string[]): string[] {
  return [...new Set(values)].sort(compareText);
}

export function validSourceRef(reference: FinanceSourceRef | undefined): reference is FinanceSourceRef {
  return Boolean(reference && typeof reference === 'object'
    && typeof reference.sourceId === 'string' && reference.sourceId.trim().length > 0
    && typeof reference.sheet === 'string' && reference.sheet.trim().length > 0
    && typeof reference.cell === 'string' && CELL.test(reference.cell)
    && reference.address === `${reference.sheet}!${reference.cell}`);
}

function sourceSortKey(reference: FinanceSourceRef): string {
  return `${reference.sourceId}|${reference.address}`;
}

export function sourceComparatorKey(reference: FinanceSourceRef | undefined): string {
  return validSourceRef(reference) ? `${sourceSortKey(reference)}|${reference.field ?? ''}` : '';
}

export function sourceRefs(references: readonly (FinanceSourceRef | undefined)[]): FinanceSourceRef[] {
  const byKey = new Map<string, FinanceSourceRef>();
  for (const reference of references) {
    if (!validSourceRef(reference)) continue;
    const copy = { ...reference };
    const key = sourceSortKey(copy);
    const existing = byKey.get(key);
    if (!existing || compareText(sourceComparatorKey(copy), sourceComparatorKey(existing)) < 0) byKey.set(key, copy);
  }
  return [...byKey.values()].sort((left, right) => compareText(sourceSortKey(left), sourceSortKey(right)));
}

export function lineSources(line: FinanceVoucherLine | FinanceCloseAdjustmentLine): FinanceSourceRef[] {
  return sourceRefs([line.source, line.postedEvidence, line.fieldSources?.verified]);
}

export function report(
  exceptions: FinanceException[],
  code: FinanceExceptionCode,
  message: string,
  recordIds: readonly string[] = [],
  candidateIds: readonly string[] = [],
  sources: readonly FinanceSourceRef[] = [],
): void {
  exceptions.push({
    code,
    severity: 'error',
    message,
    recordIds: sortedUnique(recordIds),
    candidateIds: sortedUnique(candidateIds),
    sourceRefs: sourceRefs(sources),
  });
}

function exceptionKey(exception: FinanceException): string {
  return [
    exception.code,
    exception.message,
    exception.recordIds.join(','),
    exception.candidateIds.join(','),
    exception.sourceRefs.map(sourceSortKey).join(','),
  ].join('|');
}

export function sortedExceptions(exceptions: readonly FinanceException[]): FinanceException[] {
  const byKey = new Map<string, FinanceException>();
  for (const exception of exceptions) byKey.set(exceptionKey(exception), exception);
  return [...byKey.values()].sort((left, right) => compareText(exceptionKey(left), exceptionKey(right)));
}

export function civilDate(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && parseFinanceDate(value) === value;
}

export function isoTimestamp(value: unknown): value is string {
  return typeof value === 'string'
    && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)
    && civilDate(value.slice(0, 10))
    && Number.isFinite(Date.parse(value));
}

export function daysBetween(start: string, end: string): number {
  return Math.trunc((Date.parse(`${end}T00:00:00.000Z`) - Date.parse(`${start}T00:00:00.000Z`)) / 86_400_000);
}

export function safeAmount(
  value: CnyAmount,
  exceptions: FinanceException[],
  code: FinanceExceptionCode,
  message: string,
  recordIds: readonly string[],
  sources: readonly FinanceSourceRef[],
): CnyAmount {
  let amount: CnyAmount;
  try {
    amount = canonicalCny(value);
  } catch (error) {
    report(exceptions, code, `${message}：${error instanceof Error ? error.message : String(error)}`, recordIds, [], sources);
    return ZERO;
  }
  if (compareCny(amount, ZERO) < 0) {
    report(exceptions, code, `${message}：金额不得为负数`, recordIds, [], sources);
    return ZERO;
  }
  return amount;
}

export function positive(amount: CnyAmount): boolean {
  return compareCny(amount, ZERO) > 0;
}

export function closingSides(debit: CnyAmount, credit: CnyAmount): { debit: CnyAmount; credit: CnyAmount } {
  const compared = compareCny(debit, credit);
  if (compared > 0) return { debit: subtractCny(debit, credit), credit: ZERO };
  if (compared < 0) return { debit: ZERO, credit: subtractCny(credit, debit) };
  return { debit: ZERO, credit: ZERO };
}

export function normalAmount(debit: CnyAmount, credit: CnyAmount, direction: Direction): CnyAmount {
  return direction === 'debit' ? subtractCny(debit, credit) : subtractCny(credit, debit);
}

export function accountComparator(left: FinanceAccount, right: FinanceAccount): number {
  const leftKey = [text(left.code), text(left.name), text(left.category), text(left.normalDirection), text(left.auxiliary), sourceComparatorKey(left.source)].join('|');
  const rightKey = [text(right.code), text(right.name), text(right.category), text(right.normalDirection), text(right.auxiliary), sourceComparatorKey(right.source)].join('|');
  return compareText(leftKey, rightKey);
}

export function openingComparator(left: FinanceOpeningBalance, right: FinanceOpeningBalance): number {
  const leftKey = [text(left.accountCode), text(left.debit), text(left.credit), text(left.counterparty), text(left.documentId), text(left.dueOn), sourceComparatorKey(left.source)].join('|');
  const rightKey = [text(right.accountCode), text(right.debit), text(right.credit), text(right.counterparty), text(right.documentId), text(right.dueOn), sourceComparatorKey(right.source)].join('|');
  return compareText(leftKey, rightKey);
}

export function voucherComparator(left: FinanceVoucherLine | FinanceCloseAdjustmentLine, right: FinanceVoucherLine | FinanceCloseAdjustmentLine): number {
  const leftKey = [text(left.voucherId), text(left.lineId), text(left.date), text(left.accountCode), text(left.debit), text(left.credit), text(left.counterparty), text(left.documentId), text(left.dueOn), text(left.cashFlowItem), sourceComparatorKey(left.source), sourceComparatorKey(left.postedEvidence)].join('|');
  const rightKey = [text(right.voucherId), text(right.lineId), text(right.date), text(right.accountCode), text(right.debit), text(right.credit), text(right.counterparty), text(right.documentId), text(right.dueOn), text(right.cashFlowItem), sourceComparatorKey(right.source), sourceComparatorKey(right.postedEvidence)].join('|');
  return compareText(leftKey, rightKey);
}

export function normalizeVoucherLine(
  line: FinanceVoucherLine | FinanceCloseAdjustmentLine,
  forcedVoucherId: string | undefined,
  context: LineValidationContext,
  exceptions: FinanceException[],
): NormalizedLine {
  const adjustment = context.adjustment;
  const voucherId = forcedVoucherId ?? text(line.voucherId);
  const lineId = text(line.lineId);
  const accountCode = text(line.accountCode);
  const date = text(line.date);
  const identity = adjustment ? adjustment.id : voucherId;
  const recordIds = identity ? [identity] : [];
  const genericCode: FinanceExceptionCode = adjustment ? 'invalid-close-adjustment' : 'accounting-input-invalid';
  const sources = lineSources(line);
  let valid = true;
  const invalidate = (message: string): void => {
    valid = false;
    report(exceptions, genericCode, message, recordIds, lineId ? [lineId] : [], sources);
  };

  if (!voucherId || !lineId || !accountCode) invalidate(`凭证明细 ${voucherId || '未知'}/${lineId || '未知'} 缺少 voucherId、lineId 或 accountCode`);
  const debitErrorCount = exceptions.length;
  const debit = safeAmount(line.debit, exceptions, genericCode, `凭证明细 ${voucherId}/${lineId} 借方金额无效`, recordIds, sources);
  if (exceptions.length > debitErrorCount) valid = false;
  const creditErrorCount = exceptions.length;
  const credit = safeAmount(line.credit, exceptions, genericCode, `凭证明细 ${voucherId}/${lineId} 贷方金额无效`, recordIds, sources);
  if (exceptions.length > creditErrorCount) valid = false;
  if (!((positive(debit) && credit === ZERO) || (positive(credit) && debit === ZERO))) {
    invalidate(`凭证明细 ${voucherId}/${lineId} 必须恰好借方或贷方一侧大于 0，另一侧为 0`);
  }
  if (!civilDate(date)) {
    invalidate(`凭证明细 ${voucherId}/${lineId} 的日期不是严格 ISO 日历日期`);
  } else if (context.periodRangeValid && (date < context.period.start || date > context.period.end)) {
    invalidate(`凭证明细 ${voucherId}/${lineId} 的日期 ${date} 不在期间 ${context.period.id} 内`);
  }
  if (line.postedEvidence !== undefined && !validSourceRef(line.postedEvidence)) {
    invalidate(`凭证明细 ${voucherId}/${lineId} 缺少真实 sourceId + Sheet!Cell postedEvidence`);
  }
  if (line.postedEvidence === undefined || line.postedEvidenceVerified === false) {
    exceptions.push({
      code: 'UNVERIFIED_MATERIAL', severity: 'warning',
      message: `凭证明细 ${voucherId}/${lineId} 缺少过账证据或未明确 verified=true；仅进入草稿，不能作为生产 final 依据`,
      recordIds: sortedUnique(recordIds), candidateIds: lineId ? [lineId] : [], sourceRefs: lineSources(line),
    });
  }
  if (!validSourceRef(line.source)) invalidate(`凭证明细 ${voucherId}/${lineId} 缺少真实 sourceId + Sheet!Cell source`);

  const account = context.accountByCode.get(accountCode);
  if (!account) {
    valid = false;
    report(
      exceptions,
      adjustment ? 'invalid-close-adjustment' : 'unknown-account',
      `凭证明细 ${voucherId}/${lineId} 引用了不存在的科目 ${accountCode || '未知'}`,
      recordIds,
      lineId ? [lineId] : [],
      sources,
    );
  }

  let auxiliaryComplete = true;
  if (account && (account.auxiliary === 'receivable' || account.auxiliary === 'payable')) {
    auxiliaryComplete = Boolean(text(line.counterparty) && text(line.documentId) && civilDate(line.dueOn));
    if (!auxiliaryComplete) {
      valid = false;
      report(exceptions, 'auxiliary-incomplete', `${account.name} 明细 ${voucherId}/${lineId} 必须提供 counterparty、documentId 和有效 dueOn`, [accountCode, voucherId], lineId ? [lineId] : [], sources);
    }
  }

  let cashComplete = true;
  if (account && context.cashAccountCodes.has(account.code)) {
    const cashFlowItem = context.cashFlowItemByCode.get(text(line.cashFlowItem));
    const actualDirection: Direction | undefined = positive(debit) && credit === ZERO
      ? 'debit'
      : positive(credit) && debit === ZERO ? 'credit' : undefined;
    const actualCashDirection = actualDirection === 'debit' ? 'inflow' : actualDirection === 'credit' ? 'outflow' : undefined;
    cashComplete = Boolean(cashFlowItem && actualCashDirection && cashFlowItem.direction === actualCashDirection);
    if (!cashComplete) {
      valid = false;
      report(exceptions, 'cash-flow-unclassified', `现金明细 ${voucherId}/${lineId} 必须提供已定义且方向匹配 debit=inflow、credit=outflow 的 cashFlowItem`, [voucherId], [text(line.cashFlowItem), lineId].filter(Boolean), sources);
    }
  }

  return {
    ...line,
    voucherId,
    lineId,
    date,
    accountCode,
    debit,
    credit,
    origin: adjustment ? 'close-adjustment' : 'voucher',
    ...(adjustment ? { adjustmentKind: adjustment.kind, originalVoucherId: adjustment.originalVoucherId } : {}),
    auxiliaryComplete,
    cashComplete,
    valid,
  };
}

export function groupLines(lines: readonly NormalizedLine[]): Map<string, NormalizedLine[]> {
  const groups = new Map<string, NormalizedLine[]>();
  for (const line of lines) groups.set(line.voucherId, [...(groups.get(line.voucherId) ?? []), line]);
  for (const grouped of groups.values()) grouped.sort(voucherComparator);
  return groups;
}

export function makeVoucherBalance(voucherId: string, lines: readonly NormalizedLine[]): FinanceVoucherBalance {
  const first = lines[0];
  const debit = sumCny(lines.map((line) => line.debit));
  const credit = sumCny(lines.map((line) => line.credit));
  const difference = subtractCny(debit, credit);
  return {
    voucherId,
    origin: first?.origin ?? 'voucher',
    ...(first?.adjustmentKind ? { adjustmentKind: first.adjustmentKind } : {}),
    ...(first?.originalVoucherId ? { originalVoucherId: first.originalVoucherId } : {}),
    debit,
    credit,
    difference,
    balanced: difference === ZERO,
    lineCount: lines.length,
    lineIds: lines.map((line) => line.lineId).sort(compareText),
    sourceRefs: sourceRefs(lines.flatMap(lineSources)),
  };
}

export function statementGroupMatches(statement: 'balance-sheet' | 'income-statement', group: FinanceStatementGroup): boolean {
  return statement === 'balance-sheet'
    ? group === 'asset' || group === 'liability' || group === 'equity'
    : group === 'income' || group === 'expense';
}

export function mappingComparator(left: FinanceStatementMapping, right: FinanceStatementMapping): number {
  return compareText(
    [text(left.accountCode), text(left.statement), text(left.group), text(left.item)].join('|'),
    [text(right.accountCode), text(right.statement), text(right.group), text(right.item)].join('|'),
  );
}

export function workpaperComparator(left: FinanceWorkpaperItem, right: FinanceWorkpaperItem): number {
  return GROUP_ORDER[left.group] - GROUP_ORDER[right.group] || compareText(left.item, right.item);
}

export function reverseMetadataMatches(original: FinanceVoucherLine, reversal: FinanceVoucherLine): boolean {
  return original.accountCode === reversal.accountCode
    && original.counterparty === reversal.counterparty
    && original.documentId === reversal.documentId
    && original.dueOn === reversal.dueOn;
}
