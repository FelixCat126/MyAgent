import { canonicalCny, checkCnyConservation, compareCny, subtractCny, sumCny } from './money';
import { calculateFixedAssets } from './fixed-assets';
import { buildBalanceSheetStatement, buildCashFlowStatement, buildIncomeStatementStatement } from './statementBuilder';
import type { BalanceSheetStatement, CashFlowStatement, IncomeStatementStatement } from './statementBuilder';
import { buildNotesWorkpaper } from './notes';
import { comparisonMetadata } from './comparison';
import { parseFinanceDate } from './normalize';
import type {
  AccountingCloseInput,
  AccountingCloseResult,
  FinanceAccount,
  FinanceAccountCategory,
  FinanceAgingBucketBalance,
  FinanceAuxiliaryBalance,
  FinanceBalanceSheetWorkpaper,
  FinanceBalanceSheetWorkpaperItem,
  FinanceCashFlowBalance,
  FinanceCashFlowItem,
  FinanceCloseAdjustmentInput,
  FinanceCloseAdjustmentKind,
  FinanceCloseAdjustmentLine,
  FinanceIncomeStatementWorkpaper,
  FinanceOpeningBalance,
  FinanceStatementGroup,
  FinanceStatementMapping,
  FinanceTrialBalanceRow,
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
const CATEGORIES = new Set<FinanceAccountCategory>(['asset', 'liability', 'equity', 'income', 'expense']);
const GROUP_ORDER: Record<FinanceStatementGroup, number> = { asset: 0, liability: 1, equity: 2, income: 3, expense: 4 };
const ZERO = '0.00';

interface NormalizedOpening extends FinanceOpeningBalance {
  auxiliaryComplete: boolean;
}

interface NormalizedLine extends FinanceVoucherLine {
  origin: 'voucher' | 'close-adjustment';
  adjustmentKind?: FinanceCloseAdjustmentKind;
  originalVoucherId?: string;
  auxiliaryComplete: boolean;
  cashComplete: boolean;
  valid: boolean;
}

interface LineValidationContext {
  period: FinancePeriod;
  periodRangeValid: boolean;
  accountByCode: ReadonlyMap<string, FinanceAccount>;
  cashAccountCodes: ReadonlySet<string>;
  cashFlowItemByCode: ReadonlyMap<string, FinanceCashFlowItem>;
  adjustment?: FinanceCloseAdjustmentInput;
}

interface AuxiliaryAccumulator {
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

interface MutableTrialRow {
  accountCode: string;
  openingDebit: CnyAmount;
  openingCredit: CnyAmount;
  periodDebit: CnyAmount;
  periodCredit: CnyAmount;
  sources: FinanceSourceRef[];
}

interface MutableWorkpaperItem extends FinanceWorkpaperItem {
  statement: 'balance-sheet' | 'income-statement';
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function sortedUnique(values: readonly string[]): string[] {
  return [...new Set(values)].sort(compareText);
}

function validSourceRef(reference: FinanceSourceRef | undefined): reference is FinanceSourceRef {
  return Boolean(reference && typeof reference === 'object'
    && typeof reference.sourceId === 'string' && reference.sourceId.trim().length > 0
    && typeof reference.sheet === 'string' && reference.sheet.trim().length > 0
    && typeof reference.cell === 'string' && CELL.test(reference.cell)
    && reference.address === `${reference.sheet}!${reference.cell}`);
}

function sourceSortKey(reference: FinanceSourceRef): string {
  return `${reference.sourceId}|${reference.address}`;
}

function sourceComparatorKey(reference: FinanceSourceRef | undefined): string {
  return validSourceRef(reference) ? `${sourceSortKey(reference)}|${reference.field ?? ''}` : '';
}

function sourceRefs(references: readonly (FinanceSourceRef | undefined)[]): FinanceSourceRef[] {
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

function lineSources(line: FinanceVoucherLine | FinanceCloseAdjustmentLine): FinanceSourceRef[] {
  return sourceRefs([line.source, line.postedEvidence, line.fieldSources?.verified]);
}

function report(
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

function sortedExceptions(exceptions: readonly FinanceException[]): FinanceException[] {
  const byKey = new Map<string, FinanceException>();
  for (const exception of exceptions) byKey.set(exceptionKey(exception), exception);
  return [...byKey.values()].sort((left, right) => compareText(exceptionKey(left), exceptionKey(right)));
}

function civilDate(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && parseFinanceDate(value) === value;
}

function isoTimestamp(value: unknown): value is string {
  return typeof value === 'string'
    && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)
    && civilDate(value.slice(0, 10))
    && Number.isFinite(Date.parse(value));
}

export function daysBetween(start: string, end: string): number {
  return Math.trunc((Date.parse(`${end}T00:00:00.000Z`) - Date.parse(`${start}T00:00:00.000Z`)) / 86_400_000);
}

function safeAmount(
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

function positive(amount: CnyAmount): boolean {
  return compareCny(amount, ZERO) > 0;
}

function closingSides(debit: CnyAmount, credit: CnyAmount): { debit: CnyAmount; credit: CnyAmount } {
  const compared = compareCny(debit, credit);
  if (compared > 0) return { debit: subtractCny(debit, credit), credit: ZERO };
  if (compared < 0) return { debit: ZERO, credit: subtractCny(credit, debit) };
  return { debit: ZERO, credit: ZERO };
}

function normalAmount(debit: CnyAmount, credit: CnyAmount, direction: Direction): CnyAmount {
  return direction === 'debit' ? subtractCny(debit, credit) : subtractCny(credit, debit);
}

function accountComparator(left: FinanceAccount, right: FinanceAccount): number {
  const leftKey = [text(left.code), text(left.name), text(left.category), text(left.normalDirection), text(left.auxiliary), sourceComparatorKey(left.source)].join('|');
  const rightKey = [text(right.code), text(right.name), text(right.category), text(right.normalDirection), text(right.auxiliary), sourceComparatorKey(right.source)].join('|');
  return compareText(leftKey, rightKey);
}

function openingComparator(left: FinanceOpeningBalance, right: FinanceOpeningBalance): number {
  const leftKey = [text(left.accountCode), text(left.debit), text(left.credit), text(left.counterparty), text(left.documentId), text(left.dueOn), sourceComparatorKey(left.source)].join('|');
  const rightKey = [text(right.accountCode), text(right.debit), text(right.credit), text(right.counterparty), text(right.documentId), text(right.dueOn), sourceComparatorKey(right.source)].join('|');
  return compareText(leftKey, rightKey);
}

function voucherComparator(left: FinanceVoucherLine | FinanceCloseAdjustmentLine, right: FinanceVoucherLine | FinanceCloseAdjustmentLine): number {
  const leftKey = [text(left.voucherId), text(left.lineId), text(left.date), text(left.accountCode), text(left.debit), text(left.credit), text(left.counterparty), text(left.documentId), text(left.dueOn), text(left.cashFlowItem), sourceComparatorKey(left.source), sourceComparatorKey(left.postedEvidence)].join('|');
  const rightKey = [text(right.voucherId), text(right.lineId), text(right.date), text(right.accountCode), text(right.debit), text(right.credit), text(right.counterparty), text(right.documentId), text(right.dueOn), text(right.cashFlowItem), sourceComparatorKey(right.source), sourceComparatorKey(right.postedEvidence)].join('|');
  return compareText(leftKey, rightKey);
}

function normalizeVoucherLine(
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

function groupLines(lines: readonly NormalizedLine[]): Map<string, NormalizedLine[]> {
  const groups = new Map<string, NormalizedLine[]>();
  for (const line of lines) groups.set(line.voucherId, [...(groups.get(line.voucherId) ?? []), line]);
  for (const grouped of groups.values()) grouped.sort(voucherComparator);
  return groups;
}

function makeVoucherBalance(voucherId: string, lines: readonly NormalizedLine[]): FinanceVoucherBalance {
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

function statementGroupMatches(statement: 'balance-sheet' | 'income-statement', group: FinanceStatementGroup): boolean {
  return statement === 'balance-sheet'
    ? group === 'asset' || group === 'liability' || group === 'equity'
    : group === 'income' || group === 'expense';
}

function mappingComparator(left: FinanceStatementMapping, right: FinanceStatementMapping): number {
  return compareText(
    [text(left.accountCode), text(left.statement), text(left.group), text(left.item)].join('|'),
    [text(right.accountCode), text(right.statement), text(right.group), text(right.item)].join('|'),
  );
}

function workpaperComparator(left: FinanceWorkpaperItem, right: FinanceWorkpaperItem): number {
  return GROUP_ORDER[left.group] - GROUP_ORDER[right.group] || compareText(left.item, right.item);
}

function reverseMetadataMatches(original: FinanceVoucherLine, reversal: FinanceVoucherLine): boolean {
  return original.accountCode === reversal.accountCode
    && original.counterparty === reversal.counterparty
    && original.documentId === reversal.documentId
    && original.dueOn === reversal.dueOn;
}

/**
 * Deterministically calculates an accounting close from evidenced inputs. It only
 * appends valid close adjustments in memory and never posts or writes a ledger.
 */
export function calculateAccountingClose(input: AccountingCloseInput): AccountingCloseResult {
  const exceptions: FinanceException[] = [];
  const period = input.period;
  const startValid = civilDate(period.start);
  const endValid = civilDate(period.end);
  const periodRangeValid = startValid && endValid && period.start <= period.end;
  if (!text(period.id) || !periodRangeValid) {
    report(exceptions, 'accounting-input-invalid', `期间 ${text(period.id) || '未知'} 必须具有 id 和严格 ISO 且 start <= end 的日期`);
  }

  const accounts = [...input.accounts].sort(accountComparator);
  const accountByCode = new Map<string, FinanceAccount>();
  const accountCodeCounts = new Map<string, number>();
  const accountNameCounts = new Map<string, number>();
  for (const account of accounts) {
    accountCodeCounts.set(account.code, (accountCodeCounts.get(account.code) ?? 0) + 1);
    accountNameCounts.set(account.name, (accountNameCounts.get(account.name) ?? 0) + 1);
    if (!accountByCode.has(account.code) && account.code) accountByCode.set(account.code, account);
    if (!account.code || !account.name || !CATEGORIES.has(account.category) || !['none', 'receivable', 'payable', 'cash'].includes(account.auxiliary)) {
      report(exceptions, 'accounting-input-invalid', `科目 ${account.code || '未知'} 缺少有效代码、名称、类别或辅助核算类型`, [account.code], [], sourceRefs([account.source]));
    }
    const expectedDirection: Direction | undefined = account.category === 'asset' || account.category === 'expense'
      ? 'debit'
      : account.category === 'liability' || account.category === 'equity' || account.category === 'income' ? 'credit' : undefined;
    if (expectedDirection && account.normalDirection !== expectedDirection) {
      report(exceptions, 'accounting-input-invalid', `科目 ${account.code} 的类别 ${account.category} 与正常方向 ${account.normalDirection} 不符`, [account.code], [], sourceRefs([account.source]));
    }
    if (!validSourceRef(account.source)) {
      report(exceptions, 'accounting-input-invalid', `科目 ${account.code || '未知'} 缺少真实 sourceId + Sheet!Cell source`, [account.code]);
    }
  }
  for (const [code, count] of [...accountCodeCounts].sort(([left], [right]) => compareText(left, right))) {
    if (count > 1) report(exceptions, 'accounting-input-invalid', `科目代码必须唯一：${code}`, [code], [], sourceRefs(accounts.filter((account) => account.code === code).map((account) => account.source)));
  }
  for (const [name, count] of [...accountNameCounts].sort(([left], [right]) => compareText(left, right))) {
    if (count > 1) report(exceptions, 'accounting-input-invalid', `科目名称必须唯一：${name}`, accounts.filter((account) => account.name === name).map((account) => account.code), [], sourceRefs(accounts.filter((account) => account.name === name).map((account) => account.source)));
  }

  const openings = [...input.openingBalances].sort(openingComparator);
  const openingCounts = new Map<string, number>();
  for (const opening of openings) openingCounts.set(opening.accountCode, (openingCounts.get(opening.accountCode) ?? 0) + 1);
  for (const [accountCode, count] of [...openingCounts].sort(([left], [right]) => compareText(left, right))) {
    if (count > 1) report(exceptions, 'opening-incomplete', `科目 ${accountCode} 的期初记录必须唯一`, [accountCode], [], sourceRefs(openings.filter((opening) => opening.accountCode === accountCode).map((opening) => opening.source)));
  }
  const normalizedOpenings: NormalizedOpening[] = [];
  for (const opening of openings) {
    const accountCode = text(opening.accountCode);
    const sources = sourceRefs([opening.source]);
    const debit = safeAmount(opening.debit, exceptions, 'accounting-input-invalid', `科目 ${accountCode} 期初借方金额无效`, [accountCode], sources);
    const credit = safeAmount(opening.credit, exceptions, 'accounting-input-invalid', `科目 ${accountCode} 期初贷方金额无效`, [accountCode], sources);
    if (positive(debit) && positive(credit)) {
      report(exceptions, 'accounting-input-invalid', `科目 ${accountCode} 期初不得同时在借贷两侧有余额`, [accountCode], [], sources);
    }
    if (!validSourceRef(opening.source)) report(exceptions, 'accounting-input-invalid', `科目 ${accountCode || '未知'} 期初缺少真实 sourceId + Sheet!Cell source`, [accountCode]);
    const account = accountByCode.get(accountCode);
    if (!account) {
      report(exceptions, 'unknown-account', `期初引用了不存在的科目 ${accountCode || '未知'}`, [accountCode], [], sources);
      continue;
    }
    let auxiliaryComplete = true;
    if (account.auxiliary === 'receivable' || account.auxiliary === 'payable') {
      auxiliaryComplete = Boolean(text(opening.counterparty) && text(opening.documentId) && civilDate(opening.dueOn));
      if (!auxiliaryComplete) report(exceptions, 'auxiliary-incomplete', `${account.name} 期初必须提供 counterparty、documentId 和有效 dueOn`, [accountCode], [], sources);
    }
    normalizedOpenings.push({ ...opening, accountCode, debit, credit, auxiliaryComplete });
  }
  for (const account of accountByCode.values()) {
    if (!openingCounts.has(account.code)) report(exceptions, 'opening-incomplete', `科目 ${account.code} 缺少期初记录；零余额也必须显式提供`, [account.code], [], sourceRefs([account.source]));
  }
  const openingBalanceCheck = checkCnyConservation(normalizedOpenings.map((opening) => opening.debit), normalizedOpenings.map((opening) => opening.credit));
  if (!openingBalanceCheck.conserved) {
    report(exceptions, 'opening-unbalanced', `期初总借贷不平衡：借方 ${openingBalanceCheck.leftTotal}，贷方 ${openingBalanceCheck.rightTotal}`, [], [], sourceRefs(normalizedOpenings.map((opening) => opening.source)));
  }

  const policy = input.closePolicy;
  if (!text(policy.id)) report(exceptions, 'accounting-input-invalid', 'closePolicy.id 不得为空');
  const cashAccountCodes = new Set<string>();
  const cashCodeCounts = new Map<string, number>();
  for (const code of policy.cashAccountCodes) {
    cashCodeCounts.set(code, (cashCodeCounts.get(code) ?? 0) + 1);
    cashAccountCodes.add(code);
    const account = accountByCode.get(code);
    if (!account || account.auxiliary !== 'cash') report(exceptions, 'accounting-input-invalid', `cashAccountCodes 中的 ${code} 必须对应 auxiliary=cash 的已定义科目`, [code]);
  }
  for (const [code, count] of cashCodeCounts) {
    if (count > 1) report(exceptions, 'accounting-input-invalid', `cashAccountCodes 不得重复：${code}`, [code]);
  }
  for (const account of accountByCode.values()) {
    if (account.auxiliary === 'cash' && !cashAccountCodes.has(account.code)) {
      report(exceptions, 'accounting-input-invalid', `现金辅助科目 ${account.code} 必须显式列入 cashAccountCodes`, [account.code], [], sourceRefs([account.source]));
    }
  }
  const cashFlowItems = [...policy.cashFlowItems].sort((left, right) => compareText([left.code, left.label, left.direction].join('|'), [right.code, right.label, right.direction].join('|')));
  const cashFlowItemByCode = new Map<string, FinanceCashFlowItem>();
  const cashFlowItemCounts = new Map<string, number>();
  for (const item of cashFlowItems) {
    cashFlowItemCounts.set(item.code, (cashFlowItemCounts.get(item.code) ?? 0) + 1);
    if (!cashFlowItemByCode.has(item.code) && item.code) cashFlowItemByCode.set(item.code, item);
    if (!item.code || !item.label || !['inflow', 'outflow'].includes(item.direction)) report(exceptions, 'accounting-input-invalid', `现金流项目 ${item.code || '未知'} 缺少有效 code、label 或 direction`);
  }
  for (const [code, count] of cashFlowItemCounts) {
    if (count > 1) report(exceptions, 'accounting-input-invalid', `cashFlowItems.code 必须唯一：${code}`, [code]);
  }
  if (policy.agingBuckets.length === 0) report(exceptions, 'accounting-input-invalid', 'agingBuckets 至少需要一个有序账龄区间');
  let previousMax: number | null = null;
  policy.agingBuckets.forEach((bucket, index) => {
    const valid = Number.isSafeInteger(bucket.minDays)
      && (bucket.maxDays === null || Number.isSafeInteger(bucket.maxDays))
      && (bucket.maxDays === null || bucket.maxDays >= bucket.minDays)
      && (bucket.maxDays !== null || index === policy.agingBuckets.length - 1)
      && (previousMax === null ? index === 0 : bucket.minDays === previousMax + 1);
    if (!valid) report(exceptions, 'accounting-input-invalid', `agingBuckets[${index}] 必须有序、连续、不重叠，且只有最后区间 maxDays 可为 null`);
    if (bucket.maxDays === null && index < policy.agingBuckets.length - 1) previousMax = null;
    else previousMax = bucket.maxDays;
  });

  const originalInputs = [...input.voucherLines].sort(voucherComparator);
  const originalLineCounts = new Map<string, number>();
  for (const line of originalInputs) {
    const key = `${line.voucherId}\u0000${line.lineId}`;
    originalLineCounts.set(key, (originalLineCounts.get(key) ?? 0) + 1);
  }
  for (const line of originalInputs) {
    const key = `${line.voucherId}\u0000${line.lineId}`;
    if (originalLineCounts.get(key)! > 1) {
      report(exceptions, 'duplicate-voucher', `凭证号+行号不得重复：${line.voucherId}/${line.lineId}`, [line.voucherId], [line.lineId], lineSources(line));
    }
  }
  const lineContext: LineValidationContext = { period, periodRangeValid, accountByCode, cashAccountCodes, cashFlowItemByCode };
  const originalLines = originalInputs.map((line) => normalizeVoucherLine(line, undefined, lineContext, exceptions));
  const originalGroups = groupLines(originalLines);
  for (const [voucherId, lines] of originalGroups) {
    const balance = makeVoucherBalance(voucherId, lines);
    if (!balance.balanced) report(exceptions, 'voucher-unbalanced', `凭证 ${voucherId} 借贷不平衡：借方 ${balance.debit}，贷方 ${balance.credit}`, [voucherId], balance.lineIds, balance.sourceRefs);
  }

  const effectiveLines = [...originalLines];
  const adjustments = [...(input.closeAdjustments ?? [])].sort((left, right) => compareText(
    [text(left.id), text(left.originalVoucherId), text(left.kind), text(left.reviewedAt)].join('|'),
    [text(right.id), text(right.originalVoucherId), text(right.kind), text(right.reviewedAt)].join('|'),
  ));
  const adjustmentCounts = new Map<string, number>();
  for (const adjustment of adjustments) adjustmentCounts.set(adjustment.id, (adjustmentCounts.get(adjustment.id) ?? 0) + 1);
  for (const adjustment of adjustments) {
    let valid = true;
    const invalidate = (message: string): void => {
      valid = false;
      report(exceptions, 'invalid-close-adjustment', message, [text(adjustment.id)], [text(adjustment.originalVoucherId)]);
    };
    if (!text(adjustment.id) || !text(adjustment.originalVoucherId) || !['adjustment', 'reversal'].includes(adjustment.kind)) invalidate(`期末调整 ${text(adjustment.id) || '未知'} 缺少有效 id、originalVoucherId 或 kind`);
    if (!text(adjustment.reason) || !text(adjustment.reviewer) || !isoTimestamp(adjustment.reviewedAt)) invalidate(`期末调整 ${text(adjustment.id) || '未知'} 缺少 reason、reviewer 或有效 reviewedAt`);
    if ((adjustmentCounts.get(adjustment.id) ?? 0) > 1 || originalGroups.has(adjustment.id)) invalidate(`期末调整 ${adjustment.id} 的 id 必须唯一且不得与凭证号冲突`);
    const original = originalGroups.get(adjustment.originalVoucherId);
    if (!original) invalidate(`期末调整 ${adjustment.id} 引用的原凭证 ${adjustment.originalVoucherId} 不存在`);
    if (!Array.isArray(adjustment.lines) || adjustment.lines.length === 0) invalidate(`期末调整 ${adjustment.id} 至少需要一个凭证明细`);
    if (!valid || !original) continue;

    const adjustmentLineCounts = new Map<string, number>();
    for (const line of adjustment.lines) {
      adjustmentLineCounts.set(line.lineId, (adjustmentLineCounts.get(line.lineId) ?? 0) + 1);
      if (line.voucherId !== undefined && line.voucherId !== adjustment.id && line.voucherId !== adjustment.originalVoucherId) invalidate(`期末调整 ${adjustment.id} 的行 voucherId 只能省略、等于调整 id 或原凭证号`);
    }
    for (const [lineId, count] of adjustmentLineCounts) {
      if (count > 1) invalidate(`期末调整 ${adjustment.id} 的 lineId 重复：${lineId}`);
    }
    const normalized = adjustment.lines.map((line) => normalizeVoucherLine(line, adjustment.id, { ...lineContext, adjustment }, exceptions));
    if (normalized.some((line) => !line.valid)) invalidate(`期末调整 ${adjustment.id} 存在无效明细，未纳入计算`);
    const proposedBalance = makeVoucherBalance(adjustment.id, normalized);
    if (!proposedBalance.balanced) invalidate(`期末调整 ${adjustment.id} 自身必须借贷平衡`);
    if (adjustment.kind === 'reversal') {
      const originalByLineId = new Map<string, NormalizedLine>();
      for (const line of original) {
        if (originalByLineId.has(line.lineId)) originalByLineId.set(line.lineId, { ...line, valid: false });
        else originalByLineId.set(line.lineId, line);
      }
      const exact = normalized.length === original.length && normalized.every((line) => {
        const target = originalByLineId.get(line.lineId);
        return Boolean(target && target.valid
          && reverseMetadataMatches(target, line)
          && line.debit === target.credit
          && line.credit === target.debit);
      });
      if (!exact) invalidate(`冲销 ${adjustment.id} 必须按原凭证 lineId 精确反向全部金额和科目，不得部分或无关冲销`);
    }
    if (valid) effectiveLines.push(...normalized);
  }
  effectiveLines.sort(voucherComparator);

  const voucherBalances = [...groupLines(effectiveLines)].map(([voucherId, lines]) => makeVoucherBalance(voucherId, lines))
    .sort((left, right) => compareText(left.voucherId, right.voucherId));

  const trialAccumulators = new Map<string, MutableTrialRow>();
  for (const account of accountByCode.values()) {
    trialAccumulators.set(account.code, { accountCode: account.code, openingDebit: ZERO, openingCredit: ZERO, periodDebit: ZERO, periodCredit: ZERO, sources: sourceRefs([account.source]) });
  }
  for (const opening of normalizedOpenings) {
    const row = trialAccumulators.get(opening.accountCode);
    if (!row) continue;
    row.openingDebit = sumCny([row.openingDebit, opening.debit]);
    row.openingCredit = sumCny([row.openingCredit, opening.credit]);
    row.sources = sourceRefs([...row.sources, opening.source]);
  }
  for (const line of effectiveLines) {
    const row = trialAccumulators.get(line.accountCode);
    if (!row) continue;
    row.periodDebit = sumCny([row.periodDebit, line.debit]);
    row.periodCredit = sumCny([row.periodCredit, line.credit]);
    row.sources = sourceRefs([...row.sources, ...lineSources(line)]);
  }
  let everyTrialRowConserved = true;
  const trialBalance: FinanceTrialBalanceRow[] = [...trialAccumulators.values()].sort((left, right) => compareText(left.accountCode, right.accountCode)).map((row) => {
    const debitBeforeClosing = sumCny([row.openingDebit, row.periodDebit]);
    const creditBeforeClosing = sumCny([row.openingCredit, row.periodCredit]);
    const closing = closingSides(debitBeforeClosing, creditBeforeClosing);
    const conservation = checkCnyConservation(
      [row.openingDebit, row.periodDebit, closing.credit],
      [row.openingCredit, row.periodCredit, closing.debit],
    );
    everyTrialRowConserved = everyTrialRowConserved && conservation.conserved;
    return {
      ...row,
      closingDebit: closing.debit,
      closingCredit: closing.credit,
      conserved: conservation.conserved,
      sourceRefs: sourceRefs(row.sources),
    };
  });
  const trialTotals = {
    openingDebit: sumCny(trialBalance.map((row) => row.openingDebit)),
    openingCredit: sumCny(trialBalance.map((row) => row.openingCredit)),
    periodDebit: sumCny(trialBalance.map((row) => row.periodDebit)),
    periodCredit: sumCny(trialBalance.map((row) => row.periodCredit)),
    closingDebit: sumCny(trialBalance.map((row) => row.closingDebit)),
    closingCredit: sumCny(trialBalance.map((row) => row.closingCredit)),
  };
  const trialConserved = everyTrialRowConserved
    && trialTotals.openingDebit === trialTotals.openingCredit
    && trialTotals.periodDebit === trialTotals.periodCredit
    && trialTotals.closingDebit === trialTotals.closingCredit;
  const trialBalanceConservation = { ...trialTotals, conserved: trialConserved };
  if (!trialConserved) report(exceptions, 'trial-balance-violation', `全账试算不守恒：期初 ${trialTotals.openingDebit}/${trialTotals.openingCredit}，发生 ${trialTotals.periodDebit}/${trialTotals.periodCredit}，期末 ${trialTotals.closingDebit}/${trialTotals.closingCredit}`);

  const auxiliaryAccumulators = new Map<string, AuxiliaryAccumulator>();
  const ensureAuxiliary = (
    account: FinanceAccount,
    counterparty: string,
    documentId: string,
    dueOn: string,
  ): AuxiliaryAccumulator => {
    const key = `${account.code}\u0000${counterparty}\u0000${documentId}`;
    const existing = auxiliaryAccumulators.get(key);
    if (existing) {
      existing.dueOns.add(dueOn);
      return existing;
    }
    const created: AuxiliaryAccumulator = {
      accountCode: account.code,
      auxiliary: account.auxiliary as 'receivable' | 'payable',
      counterparty,
      documentId,
      dueOns: new Set([dueOn]),
      openingDebit: ZERO,
      openingCredit: ZERO,
      periodDebit: ZERO,
      periodCredit: ZERO,
      sources: [],
    };
    auxiliaryAccumulators.set(key, created);
    return created;
  };
  for (const opening of normalizedOpenings) {
    const account = accountByCode.get(opening.accountCode);
    if (!account || (account.auxiliary !== 'receivable' && account.auxiliary !== 'payable') || !opening.auxiliaryComplete) continue;
    const item = ensureAuxiliary(account, opening.counterparty!, opening.documentId!, opening.dueOn!);
    item.openingDebit = sumCny([item.openingDebit, opening.debit]);
    item.openingCredit = sumCny([item.openingCredit, opening.credit]);
    item.sources = sourceRefs([...item.sources, opening.source]);
  }
  for (const line of effectiveLines) {
    const account = accountByCode.get(line.accountCode);
    if (!account || (account.auxiliary !== 'receivable' && account.auxiliary !== 'payable') || !line.auxiliaryComplete) continue;
    const item = ensureAuxiliary(account, line.counterparty!, line.documentId!, line.dueOn!);
    item.periodDebit = sumCny([item.periodDebit, line.debit]);
    item.periodCredit = sumCny([item.periodCredit, line.credit]);
    item.sources = sourceRefs([...item.sources, ...lineSources(line)]);
  }
  const auxiliaryBalances: FinanceAuxiliaryBalance[] = [...auxiliaryAccumulators.values()].map((item) => {
    const dueOnValues = [...item.dueOns].sort(compareText);
    const dueOn = dueOnValues[0];
    if (dueOnValues.length > 1) report(exceptions, 'auxiliary-incomplete', `辅助单据 ${item.accountCode}/${item.counterparty}/${item.documentId} 的 dueOn 不一致`, [item.accountCode, item.documentId], dueOnValues, item.sources);
    const closing = closingSides(sumCny([item.openingDebit, item.periodDebit]), sumCny([item.openingCredit, item.periodCredit]));
    const ageDays = endValid ? daysBetween(dueOn, period.end) : null;
    const agingBucketIndex = ageDays === null ? null : policy.agingBuckets.findIndex((bucket) => Number.isSafeInteger(bucket.minDays)
      && (bucket.maxDays === null || Number.isSafeInteger(bucket.maxDays))
      && ageDays >= bucket.minDays
      && (bucket.maxDays === null || ageDays <= bucket.maxDays));
    const bucketIndex = agingBucketIndex !== null && agingBucketIndex >= 0 ? agingBucketIndex : null;
    if (ageDays !== null && bucketIndex === null) report(exceptions, 'auxiliary-conservation-violation', `辅助单据 ${item.documentId} 的账龄 ${ageDays} 天未进入任何 agingBucket`, [item.accountCode, item.documentId], [], item.sources);
    return {
      accountCode: item.accountCode,
      auxiliary: item.auxiliary,
      counterparty: item.counterparty,
      documentId: item.documentId,
      dueOn,
      openingDebit: item.openingDebit,
      openingCredit: item.openingCredit,
      periodDebit: item.periodDebit,
      periodCredit: item.periodCredit,
      closingDebit: closing.debit,
      closingCredit: closing.credit,
      ageDays,
      agingBucketIndex: bucketIndex,
      sourceRefs: sourceRefs(item.sources),
    };
  }).sort((left, right) => compareText(
    [left.accountCode, left.counterparty, left.documentId, left.dueOn].join('|'),
    [right.accountCode, right.counterparty, right.documentId, right.dueOn].join('|'),
  ));
  const receivables = auxiliaryBalances.filter((item) => item.auxiliary === 'receivable');
  const payables = auxiliaryBalances.filter((item) => item.auxiliary === 'payable');
  for (const account of accountByCode.values()) {
    if (account.auxiliary !== 'receivable' && account.auxiliary !== 'payable') continue;
    const related = auxiliaryBalances.filter((item) => item.accountCode === account.code);
    const trial = trialBalance.find((row) => row.accountCode === account.code)!;
    const debit = sumCny(related.map((item) => item.closingDebit));
    const credit = sumCny(related.map((item) => item.closingCredit));
    if (debit !== trial.closingDebit || credit !== trial.closingCredit) {
      report(exceptions, 'auxiliary-conservation-violation', `科目 ${account.code} 辅助期末 ${debit}/${credit} 与总账期末 ${trial.closingDebit}/${trial.closingCredit} 不一致`, [account.code], [], trial.sourceRefs);
    }
  }
  const agingBuckets: FinanceAgingBucketBalance[] = [];
  for (const auxiliary of ['receivable', 'payable'] as const) {
    const related = auxiliaryBalances.filter((item) => item.auxiliary === auxiliary);
    policy.agingBuckets.forEach((bucket, bucketIndex) => {
      const items = related.filter((item) => item.agingBucketIndex === bucketIndex);
      const debit = sumCny(items.map((item) => item.closingDebit));
      const credit = sumCny(items.map((item) => item.closingCredit));
      const net = closingSides(debit, credit);
      agingBuckets.push({
        auxiliary,
        bucketIndex,
        minDays: bucket.minDays,
        maxDays: bucket.maxDays,
        debit,
        credit,
        amount: net.debit === ZERO && net.credit !== ZERO ? net.credit : net.debit,
        direction: net.credit !== ZERO ? 'credit' : 'debit',
        itemCount: items.length,
      });
    });
    const bucketDebit = sumCny(agingBuckets.filter((bucket) => bucket.auxiliary === auxiliary).map((bucket) => bucket.debit));
    const bucketCredit = sumCny(agingBuckets.filter((bucket) => bucket.auxiliary === auxiliary).map((bucket) => bucket.credit));
    if (bucketDebit !== sumCny(related.map((item) => item.closingDebit)) || bucketCredit !== sumCny(related.map((item) => item.closingCredit))) {
      report(exceptions, 'auxiliary-conservation-violation', `${auxiliary} 账龄区间合计与辅助余额不一致`);
    }
  }

  const cashFlowAccumulators = new Map<string, { item: FinanceCashFlowItem; inflow: CnyAmount; outflow: CnyAmount; sources: FinanceSourceRef[] }>();
  for (const item of cashFlowItemByCode.values()) cashFlowAccumulators.set(item.code, { item, inflow: ZERO, outflow: ZERO, sources: [] });
  const cashLines = effectiveLines.filter((line) => cashAccountCodes.has(line.accountCode));
  for (const line of cashLines) {
    const accumulator = cashFlowAccumulators.get(text(line.cashFlowItem));
    if (!accumulator) continue;
    accumulator.inflow = sumCny([accumulator.inflow, line.debit]);
    accumulator.outflow = sumCny([accumulator.outflow, line.credit]);
    accumulator.sources = sourceRefs([...accumulator.sources, ...lineSources(line)]);
  }
  const cashFlows: FinanceCashFlowBalance[] = [...cashFlowAccumulators.values()].map(({ item, inflow, outflow, sources }) => ({
    code: item.code,
    label: item.label,
    direction: item.direction,
    inflow,
    outflow,
    net: subtractCny(inflow, outflow),
    sourceRefs: sourceRefs(sources),
  })).sort((left, right) => compareText(left.code, right.code));
  const cashTrial = trialBalance.filter((row) => cashAccountCodes.has(row.accountCode));
  const openingNet = sumCny(cashTrial.map((row) => normalAmount(row.openingDebit, row.openingCredit, 'debit')));
  const closingNet = sumCny(cashTrial.map((row) => normalAmount(row.closingDebit, row.closingCredit, 'debit')));
  const ledgerNetChange = subtractCny(closingNet, openingNet);
  const cashFlowNet = sumCny(cashFlows.map((item) => item.net));
  const cashDifference = subtractCny(ledgerNetChange, cashFlowNet);
  const cashConserved = cashDifference === ZERO;
  const cashConservation = { openingNet, closingNet, ledgerNetChange, cashFlowNet, difference: cashDifference, conserved: cashConserved };
  if (!cashConserved) report(exceptions, 'cash-flow-conservation-violation', `现金桥接不守恒：总账净变动 ${ledgerNetChange}，现金流净额 ${cashFlowNet}，差额 ${cashDifference}`, [...cashAccountCodes], [], sourceRefs(cashLines.flatMap(lineSources)));

  const mappings = [...policy.statementMappings].sort(mappingComparator);
  const mappingCounts = new Map<string, number>();
  for (const mapping of mappings) mappingCounts.set(mapping.accountCode, (mappingCounts.get(mapping.accountCode) ?? 0) + 1);
  for (const [accountCode, count] of mappingCounts) {
    if (count > 1) report(exceptions, 'statement-mapping-invalid', `科目 ${accountCode} 的 statementMappings 必须唯一`, [accountCode]);
  }
  if (!text(policy.currentEarningsItem)) report(exceptions, 'statement-mapping-invalid', 'currentEarningsItem 不得为空');
  const selectedMappings = new Map<string, FinanceStatementMapping>();
  for (const mapping of mappings) {
    const account = accountByCode.get(mapping.accountCode);
    let valid = Boolean(account && mapping.item && CATEGORIES.has(mapping.group)
      && ['balance-sheet', 'income-statement'].includes(mapping.statement));
    if (!account && mapping.optional !== true) report(exceptions, 'statement-mapping-invalid', `报表映射引用了不存在的科目 ${mapping.accountCode}`, [mapping.accountCode]);
    if (account && (mapping.group !== account.category || !statementGroupMatches(mapping.statement, mapping.group))) {
      valid = false;
      report(exceptions, 'statement-mapping-invalid', `科目 ${mapping.accountCode} 的 statement/group 必须属于正确报表且与 category 一致`, [mapping.accountCode], [mapping.item]);
    }
    if (mapping.item === policy.currentEarningsItem && (mapping.statement !== 'balance-sheet' || mapping.group !== 'equity')) {
      valid = false;
      report(exceptions, 'statement-mapping-invalid', `currentEarningsItem ${mapping.item} 只能作为资产负债表 equity 项目`, [mapping.accountCode], [mapping.item]);
    }
    if (valid && !selectedMappings.has(mapping.accountCode)) selectedMappings.set(mapping.accountCode, mapping);
  }
  const trialByAccount = new Map(trialBalance.map((row) => [row.accountCode, row]));
  for (const row of trialBalance) {
    const nonZero = [row.openingDebit, row.openingCredit, row.periodDebit, row.periodCredit, row.closingDebit, row.closingCredit].some(positive);
    if (nonZero && !selectedMappings.has(row.accountCode)) report(exceptions, 'statement-mapping-invalid', `非零科目 ${row.accountCode} 缺少有效且唯一的报表映射`, [row.accountCode], [], row.sourceRefs);
  }

  const workpaperAccumulators = new Map<string, MutableWorkpaperItem>();
  for (const mapping of selectedMappings.values()) {
    const trial = trialByAccount.get(mapping.accountCode);
    const account = accountByCode.get(mapping.accountCode);
    if (!trial || !account) continue;
    const key = `${mapping.statement}\u0000${mapping.group}\u0000${mapping.item}`;
    let item = workpaperAccumulators.get(key);
    if (!item) {
      item = {
        statement: mapping.statement,
        item: mapping.item,
        group: mapping.group,
        accountCodes: [],
        debit: ZERO,
        credit: ZERO,
        mappedAmount: ZERO,
        amount: ZERO,
        sourceRefs: [],
      };
      workpaperAccumulators.set(key, item);
    }
    const balanceSheet = mapping.statement === 'balance-sheet';
    const debit = balanceSheet ? trial.closingDebit : trial.periodDebit;
    const credit = balanceSheet ? trial.closingCredit : trial.periodCredit;
    const direction: Direction = mapping.group === 'asset' || mapping.group === 'expense' ? 'debit' : 'credit';
    const amount = normalAmount(debit, credit, direction);
    item.accountCodes = sortedUnique([...item.accountCodes, mapping.accountCode]);
    item.debit = sumCny([item.debit, debit]);
    item.credit = sumCny([item.credit, credit]);
    item.mappedAmount = sumCny([item.mappedAmount, amount]);
    item.amount = item.mappedAmount;
    item.sourceRefs = sourceRefs([...item.sourceRefs, ...trial.sourceRefs]);
  }
  const incomeItems: FinanceWorkpaperItem[] = [...workpaperAccumulators.values()]
    .filter((item) => item.statement === 'income-statement')
    .map((item) => ({
      item: item.item,
      group: item.group,
      accountCodes: [...item.accountCodes],
      debit: item.debit,
      credit: item.credit,
      mappedAmount: item.mappedAmount,
      amount: item.mappedAmount,
      sourceRefs: sourceRefs(item.sourceRefs),
    }))
    .sort(workpaperComparator);
  const income = sumCny(incomeItems.filter((item) => item.group === 'income').map((item) => item.amount));
  const expense = sumCny(incomeItems.filter((item) => item.group === 'expense').map((item) => item.amount));
  const profit = subtractCny(income, expense);
  const incomeStatementWorkpaper: FinanceIncomeStatementWorkpaper = {
    kind: 'workpaper',
    statement: 'income-statement',
    items: incomeItems,
    income,
    expense,
    profit,
    conserved: profit === subtractCny(income, expense),
  };

  const balanceSheetItems: FinanceBalanceSheetWorkpaperItem[] = [...workpaperAccumulators.values()]
    .filter((item) => item.statement === 'balance-sheet')
    .map((item) => ({
      item: item.item,
      group: item.group,
      accountCodes: [...item.accountCodes],
      debit: item.debit,
      credit: item.credit,
      mappedAmount: item.mappedAmount,
      amount: item.mappedAmount,
      currentEarnings: ZERO,
      sourceRefs: sourceRefs(item.sourceRefs),
    }));
  const currentEarningsKey = `${policy.currentEarningsItem}\u0000equity`;
  let currentEarningsItem = balanceSheetItems.find((item) => `${item.item}\u0000${item.group}` === currentEarningsKey);
  if (!currentEarningsItem) {
    currentEarningsItem = {
      item: policy.currentEarningsItem,
      group: 'equity',
      accountCodes: [],
      debit: ZERO,
      credit: ZERO,
      mappedAmount: ZERO,
      amount: ZERO,
      currentEarnings: ZERO,
      sourceRefs: [],
    };
    balanceSheetItems.push(currentEarningsItem);
  }
  currentEarningsItem.currentEarnings = profit;
  currentEarningsItem.amount = sumCny([currentEarningsItem.mappedAmount, profit]);
  balanceSheetItems.sort(workpaperComparator);
  const assets = sumCny(balanceSheetItems.filter((item) => item.group === 'asset').map((item) => item.amount));
  const liabilities = sumCny(balanceSheetItems.filter((item) => item.group === 'liability').map((item) => item.amount));
  const mappedEquity = sumCny(balanceSheetItems.filter((item) => item.group === 'equity').map((item) => item.mappedAmount));
  const equity = sumCny(balanceSheetItems.filter((item) => item.group === 'equity').map((item) => item.amount));
  const liabilitiesAndEquity = sumCny([liabilities, equity]);
  const statementDifference = subtractCny(assets, liabilitiesAndEquity);
  const statementConserved = statementDifference === ZERO;
  const balanceSheetWorkpaper: FinanceBalanceSheetWorkpaper = {
    kind: 'workpaper',
    statement: 'balance-sheet',
    items: balanceSheetItems,
    assets,
    liabilities,
    mappedEquity,
    currentEarningsItem: policy.currentEarningsItem,
    currentEarnings: profit,
    equity,
    liabilitiesAndEquity,
    difference: statementDifference,
    conserved: statementConserved,
  };
  if (!statementConserved) report(exceptions, 'statement-conservation-violation', `资产负债表 workpaper 不守恒：资产 ${assets}，负债+权益（含本期利润）${liabilitiesAndEquity}，差额 ${statementDifference}`, [], [], sourceRefs(balanceSheetItems.flatMap((item) => item.sourceRefs)));

  const fixedAssets = input.fixedAssetCards !== undefined || input.fixedAssetEvents !== undefined
    ? calculateFixedAssets({
      period,
      cards: input.fixedAssetCards ?? [],
      events: input.fixedAssetEvents ?? [],
      accounts,
      trialBalance,
    })
    : undefined;
  if (fixedAssets) exceptions.push(...fixedAssets.exceptions);

  const authorizedSourceIds = new Set<string>();
  const registerSource = (reference: FinanceSourceRef | undefined): void => {
    if (validSourceRef(reference)) authorizedSourceIds.add(reference.sourceId);
  };
  for (const account of accounts) registerSource(account.source);
  for (const opening of input.openingBalances) registerSource(opening.source);
  for (const line of originalInputs) registerSource(line.source);
  for (const adjustment of input.closeAdjustments ?? []) for (const line of adjustment.lines) registerSource(line.source);
  for (const card of input.fixedAssetCards ?? []) registerSource(card.source);
  for (const event of input.fixedAssetEvents ?? []) registerSource(event.source);

  // 启用结构 taxonomy 时组装正式三表工作底稿（含比较列/流动小计/多步式利润表）。
  let balanceSheetStatement: BalanceSheetStatement | undefined;
  let incomeStatementStatement: IncomeStatementStatement | undefined;
  let cashFlowStatement: CashFlowStatement | undefined;
  if (policy.taxonomy === 'prc-general-v1') {
    incomeStatementStatement = buildIncomeStatementStatement({ accounts, trialBalance, closePolicy: policy, period, priorPeriodActivity: input.priorPeriodActivity });
    balanceSheetStatement = buildBalanceSheetStatement({ accounts, trialBalance, closePolicy: policy, period, priorPeriodActivity: input.priorPeriodActivity, netProfit: incomeStatementStatement.netProfit });
    for (const adjustment of policy.indirectAdjustments ?? []) {
      const references = adjustment.sourceRefs ?? [];
      if (!references.length) {
        report(exceptions, 'cash-flow-conservation-violation', `间接法调整项 ${adjustment.label} 缺少来源单元格`, [], [], []);
        continue;
      }
      for (const reference of references) {
        if (!validSourceRef(reference) || !authorizedSourceIds.has(reference.sourceId)) {
          report(exceptions, 'cash-flow-conservation-violation', `间接法调整项 ${adjustment.label} 的来源 ${reference?.sourceId ?? '未知'} 不属于已授权材料`, [], [], sourceRefs(references));
        }
      }
    }
    cashFlowStatement = buildCashFlowStatement({
      cashFlows, closePolicy: policy, netProfit: incomeStatementStatement.netProfit, period,
      priorPeriodActivity: input.priorPeriodActivity,
      ...(policy.indirectAdjustments ? { indirectAdjustments: policy.indirectAdjustments } : {}),
    });
    if (!balanceSheetStatement.conserved) {
      report(exceptions, 'statement-conservation-violation', `正式资产负债表底稿不守恒：期末差额 ${balanceSheetStatement.difference}，期初差额 ${balanceSheetStatement.openingDifference}`, [], [], []);
    }
    if (cashFlowStatement.indirect && !cashFlowStatement.indirect.conserved) {
      report(exceptions, 'cash-flow-conservation-violation', `间接法与直接法经营现金流不一致：差额 ${cashFlowStatement.indirect.difference}`, [], [], []);
    }
    for (const item of balanceSheetStatement.unmappedItems) {
      report(exceptions, 'statement-mapping-invalid', `报表项目 ${item} 不在 prc-general-v1 taxonomy 内`, [], [item]);
    }
  }

  const orderedExceptions = sortedExceptions(exceptions);
  const result: AccountingCloseResult = {
    period: { ...period },
    comparison: comparisonMetadata(period, input.priorPeriodActivity?.period),
    policyId: policy.id,
    voucherBalances,
    trialBalance,
    trialBalanceConservation,
    receivables,
    payables,
    agingBuckets,
    cashFlows,
    cashConservation,
    balanceSheetWorkpaper,
    incomeStatementWorkpaper,
    ...(balanceSheetStatement ? { balanceSheetStatement } : {}),
    ...(incomeStatementStatement ? { incomeStatementStatement } : {}),
    ...(cashFlowStatement ? { cashFlowStatement } : {}),
    ...(fixedAssets ? { fixedAssets } : {}),
    exceptions: orderedExceptions,
    conserved: orderedExceptions.every((exception) => exception.severity !== 'error'),
    externalPosting: false,
    ledgerWriteback: false,
  };
  if (policy.taxonomy === 'prc-general-v1') result.notes = buildNotesWorkpaper(result);
  return result;
}
