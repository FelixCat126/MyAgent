import { compareCny, cnyToFen, fenToCny, subtractCny, sumCny } from '../money';
import type { CnyAmount, Direction, FinancePeriod, FinanceSourceRef } from '../types';
import type { FinanceAccountCategory } from '../accounting-types';
import { boundedFingerprint } from '../stable';
import { categoryNormalDirection, isProfitAndLossCategory, normalizeAccountName, resolveJournalRole } from './roles';
import { JOURNAL_AUDIT_BOUNDARY, JOURNAL_CATEGORY_LABELS, JOURNAL_RULES, JOURNAL_RULE_IDS, JOURNAL_SEVERITY_LABELS, journalRule } from './rules';
import { journalAbsolute, journalNegate, journalSign, normalizeJournalAuditSources, type JournalRawLine } from './normalize';
import type {
  FinanceJournalAuditCheckpoint, FinanceJournalAuditResult, JournalAccount, JournalAccountRole,
  JournalAuditOptions, JournalAuditSeverity, JournalBalanceRow, JournalCorrection, JournalCorrectionLine, JournalDiagnostic, JournalFinding,
  JournalRuleCount,
} from './types';

const ZERO = '0.00';
export const JOURNAL_CASH_THRESHOLD = '1000.00';
const MAX_LIST = 50;
const MAX_REFS = 24;
const SEVERITY_RANK: Record<JournalAuditSeverity, number> = { error: 0, warning: 1, info: 2 };
const CATEGORY_ORDER = ['arithmetic', 'completeness', 'account', 'balance', 'duplicate', 'period', 'closing', 'tax', 'pattern', 'control'];
const BALANCE_RULES = ['OPENING-UNBALANCED', 'BALANCE-NEGATIVE-CASH', 'BALANCE-NEGATIVE-BANK', 'BALANCE-RUNNING-NEGATIVE', 'BALANCE-DIRECTION-ABNORMAL', 'COUNTERPARTY-RECLASSIFICATION'];
const CHART_RULES = ['ACCOUNT-UNKNOWN', 'ACCOUNT-NON-LEAF', 'ACCOUNT-NAME-MISMATCH'];
const PURCHASE_ROLES: JournalAccountRole[] = ['inventory', 'fixed-asset', 'intangible', 'construction-in-progress', 'work-in-progress'];
const MONEY_ROLES: JournalAccountRole[] = ['cash', 'bank', 'other-money'];

type Side = 'debit' | 'credit' | 'none';
const SIDE_LABEL: Record<Side, string> = { debit: '借方', credit: '贷方', none: '零' };
const OPPOSITE: Record<Side, Side> = { debit: 'credit', credit: 'debit', none: 'none' };

export interface JournalAuditRequest {
  requestId: string;
  title?: string;
  sources: readonly unknown[];
  period: FinancePeriod | null;
  options: Required<JournalAuditOptions>;
}

interface Voucher {
  voucherId: string;
  lines: JournalRawLine[];
  usable: JournalRawLine[];
  date: string | null;
  dates: string[];
  debit: CnyAmount;
  credit: CnyAmount;
  difference: CnyAmount;
}

interface FindingSeed {
  ruleId: string;
  message: string;
  suggestion?: string;
  voucherIds?: readonly string[];
  lineIds?: readonly string[];
  accountCodes?: readonly string[];
  amount?: CnyAmount;
  date?: string | null;
  sourceRefs?: readonly (FinanceSourceRef | undefined)[];
  details?: ReadonlyArray<readonly [string, string]>;
  diagnostics?: JournalDiagnostic[];
  /** Prefix for the derived one-line locator, or the whole locator when there is no voucher/account scope. */
  subject?: string;
}

interface PendingCorrection { finding: JournalFinding; kind: JournalCorrection['kind']; note: string; lines: JournalCorrectionLine[] }

interface AuditContext {
  request: JournalAuditRequest;
  normalized: ReturnType<typeof normalizeJournalAuditSources>;
  period: FinancePeriod | null;
  inPeriod: Set<JournalRawLine>;
  chartProvided: boolean;
  openingProvided: boolean;
  accountByCode: Map<string, JournalAccount>;
  openingByCode: Map<string, { debit: CnyAmount; credit: CnyAmount }>;
  vouchers: Voucher[];
  /** 按日期、再按凭证号排序，用于滚动余额。 */
  byDate: Voucher[];
  activity: Map<string, JournalRawLine[]>;
  balances: JournalBalanceRow[];
  closingVouchers: Set<string>;
  profitAccountCode: string;
  unbalancedVoucherCount: number;
  findings: JournalFinding[];
  pending: PendingCorrection[];
  statuses: Map<string, string>;
  add: (seed: FindingSeed) => JournalFinding | undefined;
}

/** Chunk-wise natural order so 记-2 sorts before 记-10 without numeric precision loss. */
export function journalNaturalCompare(left: string, right: string): number {
  const a = left.match(/\d+|\D+/g) ?? [];
  const b = right.match(/\d+|\D+/g) ?? [];
  const length = Math.min(a.length, b.length);
  for (let index = 0; index < length; index += 1) {
    const x = a[index]!;
    const y = b[index]!;
    if (x === y) continue;
    if (/^\d+$/.test(x) && /^\d+$/.test(y)) {
      const xs = x.replace(/^0+/, '') || '0';
      const ys = y.replace(/^0+/, '') || '0';
      return xs.length !== ys.length ? xs.length - ys.length : xs < ys ? -1 : 1;
    }
    return x < y ? -1 : 1;
  }
  return a.length - b.length;
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function sideOf(net: CnyAmount): Side {
  const sign = journalSign(net);
  return sign > 0 ? 'debit' : sign < 0 ? 'credit' : 'none';
}

function sides(net: CnyAmount): { debit: CnyAmount; credit: CnyAmount } {
  return journalSign(net) > 0 ? { debit: net, credit: ZERO } : journalSign(net) < 0 ? { debit: ZERO, credit: journalAbsolute(net) } : { debit: ZERO, credit: ZERO };
}

function amount(line: JournalRawLine): CnyAmount {
  return journalAbsolute(line.net);
}

function unique<T>(values: readonly T[], cap = MAX_LIST): T[] {
  return [...new Set(values)].slice(0, cap);
}

function uniqueRefs(refs: readonly (FinanceSourceRef | undefined)[], cap = MAX_REFS): FinanceSourceRef[] {
  const byKey = new Map<string, FinanceSourceRef>();
  for (const ref of refs) if (ref) byKey.set(`${ref.sourceId}|${ref.address}`, ref);
  return [...byKey.values()].sort((left, right) => journalNaturalCompare(left.address, right.address)).slice(0, cap);
}

/** Long division of a non-negative integer string; null when not exactly divisible. */
function divideExactly(digits: string, divisor: number): string | null {
  let remainder = 0;
  let quotient = '';
  for (const digit of digits) {
    const current = remainder * 10 + Number(digit);
    const part = Math.floor(current / divisor);
    remainder = current % divisor;
    if (quotient || part) quotient += String(part);
  }
  return remainder === 0 ? quotient || '0' : null;
}

/** True when an adjacent digit pair of the amount differs by exactly the 除9 quotient at that place. */
function transposable(amountFen: string, ninth: string): boolean {
  for (let place = 0; place < amountFen.length - 1; place += 1) {
    const high = Number(amountFen[amountFen.length - 2 - place]);
    const low = Number(amountFen[amountFen.length - 1 - place]);
    if (high !== low && `${Math.abs(high - low)}${'0'.repeat(place)}` === ninth) return true;
  }
  return false;
}

function clip(values: readonly string[], limit: number): string {
  const uniqueValues = [...new Set(values)];
  return uniqueValues.slice(0, limit).join('、') + (uniqueValues.length > limit ? ' 等' : '');
}

/** One-line locator for tables and chat summaries; the structured id lists stay authoritative. */
function subjectOf(seed: FindingSeed): string {
  const vouchers = seed.voucherIds ?? [];
  const lines = seed.lineIds ?? [];
  const codes = seed.accountCodes ?? [];
  const parts: string[] = [];
  if (vouchers.length) parts.push(`凭证 ${clip(vouchers, 3)}`);
  if (vouchers.length === 1 && lines.length) parts.push(`第 ${clip(lines, 4)} 行`);
  if (codes.length) parts.push(`科目 ${clip(codes, 3)}`);
  if (!parts.length) return seed.subject ?? '全部凭证';
  return [seed.subject, ...parts].filter(Boolean).join(' · ');
}

function buildAccount(code: string, name: string, chartCategory: FinanceAccountCategory | null, chartDirection: Direction | null, inChart: boolean): JournalAccount {
  const resolved = resolveJournalRole(code, name);
  const category = chartCategory ?? resolved.category;
  const contra = resolved.role === 'provision' || resolved.role === 'accumulated-depreciation' || resolved.role === 'accumulated-amortization';
  return {
    code, name, category,
    normalDirection: contra ? 'credit' : chartDirection ?? (category ? categoryNormalDirection(category) : resolved.normalDirection),
    role: resolved.role, roleLabel: resolved.roleLabel, roleBasis: resolved.roleBasis, vatDetail: resolved.vatDetail,
    leaf: true, childCodes: [], inChart,
  };
}

const accountOf = (ctx: AuditContext, line: JournalRawLine): JournalAccount | undefined => ctx.accountByCode.get(line.accountCode);
const roleOf = (ctx: AuditContext, line: JournalRawLine): JournalAccountRole => accountOf(ctx, line)?.role ?? 'unresolved';
const lineRefs = (line: JournalRawLine): (FinanceSourceRef | undefined)[] => [line.source, ...Object.values(line.fieldSources)];
const lineWhere = (line: JournalRawLine): string => `凭证 ${line.voucherId} 第 ${line.lineId} 行`;
/** Pure account name for correction lines; the readable text adds the code exactly once. */
const accountNameOf = (ctx: AuditContext, code: string): string => ctx.accountByCode.get(code)?.name ?? '';
function accountLabel(ctx: AuditContext, code: string): string {
  const name = ctx.accountByCode.get(code)?.name;
  return name ? `${code} ${name}` : code;
}
function voucherScope(voucher: Voucher): Pick<FindingSeed, 'voucherIds' | 'date' | 'sourceRefs'> {
  return { voucherIds: [voucher.voucherId], date: voucher.date, sourceRefs: voucher.usable.map(lineRefs).flat() };
}
const hasRole = (ctx: AuditContext, voucher: Voucher, role: JournalAccountRole, side?: Side): boolean =>
  voucher.usable.some((line) => roleOf(ctx, line) === role && (side === undefined || sideOf(line.net) === side));
const lineKey = (line: JournalRawLine): string =>
  `${line.accountCode}|${sideOf(line.net)}|${amount(line)}|${line.counterparty}|${line.documentId}|${line.summary}`;

function runRowRules(ctx: AuditContext): void {
  for (const issue of ctx.normalized.rowIssues) {
    ctx.add({
      ruleId: issue.category === 'account' ? 'CHART-ROW-INVALID' : 'JRN-ROW-INVALID',
      subject: issue.category === 'account' ? '科目表' : issue.category === 'balance' ? '期初余额表' : '凭证表',
      message: issue.message, sourceRefs: issue.sourceRefs,
      details: [['位置', issue.sourceRefs[0]?.address ?? '']],
    });
  }
  if (ctx.normalized.formulaCells) {
    ctx.add({
      ruleId: 'JRN-FORMULA-CELL',
      subject: '全部来源表',
      message: `${ctx.normalized.formulaCells} 个金额或日期单元格为公式，按当前缓存结果检查`,
      details: [['公式单元格数', String(ctx.normalized.formulaCells)]],
    });
  }
}

function runLineRules(ctx: AuditContext): void {
  for (const line of ctx.normalized.lines) {
    const scope = { voucherIds: [line.voucherId], lineIds: [line.lineId], accountCodes: [line.accountCode], date: line.date, sourceRefs: lineRefs(line) };
    if (line.bothSides) {
      ctx.add({
        ruleId: 'JRN-LINE-BOTH-SIDES', ...scope, amount: amount(line),
        message: `${lineWhere(line)}借贷双方同时有金额（借方 ${line.debitRaw}、贷方 ${line.creditRaw}），净额 ${amount(line)} 在${SIDE_LABEL[sideOf(line.net)]}`,
      });
    } else if (line.amountUsable && journalSign(line.net) === 0) {
      ctx.add({ ruleId: 'JRN-LINE-ZERO', ...scope, message: `${lineWhere(line)}金额为零（科目 ${line.accountCode || '未知'}）` });
    }
    if (line.negative) {
      ctx.add({
        ruleId: 'JRN-NEGATIVE-AMOUNT', ...scope, amount: amount(line),
        message: `${lineWhere(line)}使用负数（红字）金额 ${amount(line)}（科目 ${line.accountCode || '未知'}），已按红字冲销参与计算`,
      });
    }
    if (line.precisionFolded) {
      ctx.add({
        ruleId: 'JRN-AMOUNT-PRECISION', ...scope, amount: amount(line),
        message: `${lineWhere(line)}数值型金额 ${line.precisionFolded} 含浮点尾差，按 ${amount(line)} 参与检查`,
        details: [['原值', line.precisionFolded], ['采用值', amount(line)]],
      });
    }
  }
}

function runVoucherFormRules(ctx: AuditContext): void {
  for (const voucher of ctx.vouchers) {
    for (const lineId of new Set(voucher.lines.map((line) => line.lineId))) {
      const lines = voucher.lines.filter((line) => line.lineId === lineId);
      if (lines.length < 2) continue;
      ctx.add({
        ruleId: 'JRN-LINE-DUPLICATE', voucherIds: [voucher.voucherId], lineIds: [lineId], sourceRefs: lines.map(lineRefs).flat(),
        message: `凭证 ${voucher.voucherId} 的行号 ${lineId} 出现 ${lines.length} 次（来源第 ${lines.map((line) => line.rowNumber).join('、')} 行）`,
      });
    }
    if (voucher.dates.length > 1) {
      ctx.add({
        ruleId: 'VOUCHER-DATE-CONFLICT', voucherIds: [voucher.voucherId], lineIds: voucher.lines.map((line) => line.lineId),
        sourceRefs: voucher.lines.map((line) => line.fieldSources.date ?? line.source).flat(),
        message: `凭证 ${voucher.voucherId} 存在 ${voucher.dates.length} 个不同日期：${voucher.dates.join('、')}`,
        details: voucher.lines.filter((line) => line.date).map((line) => [`第 ${line.lineId} 行`, line.date!] as const),
      });
    }
  }
}

function runVoucherBalanceRules(ctx: AuditContext): void {
  for (const voucher of ctx.vouchers) {
    if (!voucher.usable.length || journalSign(voucher.difference) === 0) continue;
    ctx.unbalancedVoucherCount += 1;
    const difference = journalAbsolute(voucher.difference);
    const details: Array<readonly [string, string]> = [['借方合计', voucher.debit], ['贷方合计', voucher.credit], ['差额（借−贷）', voucher.difference]];
    const unusable = voucher.lines.length - voucher.usable.length;
    if (unusable) details.push(['未计入的行', `${unusable} 行金额或方向无法解析`]);
    const scope = { ...voucherScope(voucher), lineIds: voucher.usable.map((line) => line.lineId), amount: difference, details };
    if (journalSign(voucher.debit) === 0 || journalSign(voucher.credit) === 0) {
      ctx.add({
        ruleId: 'VOUCHER-ONE-SIDED', ...scope,
        message: `凭证 ${voucher.voucherId} 只有${SIDE_LABEL[sideOf(voucher.difference)]}（合计 ${difference}），${SIDE_LABEL[OPPOSITE[sideOf(voucher.difference)]]}整侧漏记`,
      });
      continue;
    }
    const diagnostics: JournalDiagnostic[] = [];
    const candidates = voucher.usable.filter((line) => journalSign(line.net) !== 0);
    const label = (lines: JournalRawLine[]): string => `${lines.slice(0, 6).map((line) => `第 ${line.lineId} 行`).join('、')}${lines.length > 6 ? '等' : ''}`;
    const exact = candidates.filter((line) => amount(line) === difference);
    if (exact.length) diagnostics.push({ method: 'exact-line', lineIds: exact.map((line) => line.lineId), message: `差额 ${difference} 恰等于${label(exact)}的金额：可能该行漏记对方科目或重复录入` });
    let flipped: JournalRawLine[] = [];
    const half = divideExactly(cnyToFen(difference), 2);
    if (half !== null) {
      flipped = candidates.filter((line) => cnyToFen(amount(line)) === half);
      if (flipped.length) diagnostics.push({ method: 'divide-2', lineIds: flipped.map((line) => line.lineId), message: `差额 ${difference} 等于${label(flipped)}金额的 2 倍（除2法）：可能该行借贷方向记反` });
    }
    const ninth = divideExactly(cnyToFen(difference), 9);
    if (ninth !== null) {
      const shifted = candidates.filter((line) => ['', '0', '00', '000'].some((zeros) => cnyToFen(amount(line)) === ninth + zeros));
      if (shifted.length) {
        diagnostics.push({
          method: 'divide-9-shift', lineIds: shifted.map((line) => line.lineId),
          message: `差额 ${difference} 能被 9 整除（商 ${fenToCny(ninth)}），${label(shifted)}的金额可能存在小数点移位`,
        });
      }
      const transposed = candidates.filter((line) => transposable(cnyToFen(amount(line)), ninth));
      if (transposed.length) {
        diagnostics.push({
          method: 'divide-9-transpose', lineIds: transposed.map((line) => line.lineId),
          message: `差额 ${difference} 能被 9 整除，${label(transposed)}的金额含相差 ${fenToCny(ninth)} 的相邻两位，可能相邻两位颠倒`,
        });
      }
    }
    if (!diagnostics.length) diagnostics.push({ method: 'manual', lineIds: [], message: '未命中除2法/除9法典型差错，请对照原始凭证逐行核对' });
    const finding = ctx.add({ ruleId: 'VOUCHER-UNBALANCED', ...scope, diagnostics, message: `凭证 ${voucher.voucherId} 借贷不平：借方 ${voucher.debit}，贷方 ${voucher.credit}，差额 ${difference}` });
    if (finding && flipped.length === 1 && !exact.length) {
      const line = flipped[0]!;
      const doubled = sumCny([amount(line), amount(line)]);
      ctx.pending.push({
        finding, kind: 'side-flip',
        note: `若${lineWhere(line)}方向记反：将 ${amount(line)} 由${SIDE_LABEL[sideOf(line.net)]}调整到${SIDE_LABEL[OPPOSITE[sideOf(line.net)]]}（净额调整 ${doubled}）`,
        lines: [{ accountCode: line.accountCode, accountName: accountNameOf(ctx, line.accountCode), ...sides(sideOf(line.net) === 'debit' ? journalNegate(doubled) : doubled) }],
      });
    }
  }
  const usable = ctx.normalized.lines.filter((line) => line.amountUsable);
  const totalDebit = sumCny(usable.map((line) => line.debitRaw));
  const totalCredit = sumCny(usable.map((line) => line.creditRaw));
  const totalDifference = subtractCny(totalDebit, totalCredit);
  if (journalSign(totalDifference) !== 0) {
    const unbalanced = ctx.vouchers.filter((voucher) => journalSign(voucher.difference) !== 0);
    ctx.add({
      ruleId: 'TRIAL-BALANCE-BROKEN', amount: journalAbsolute(totalDifference), voucherIds: unbalanced.map((voucher) => voucher.voucherId),
      subject: `全部凭证（${ctx.vouchers.length} 张）`,
      sourceRefs: unbalanced.flatMap((voucher) => voucher.usable.flatMap(lineRefs)),
      message: `全部凭证借方发生额合计 ${totalDebit} ≠ 贷方合计 ${totalCredit}，差额 ${totalDifference}（${unbalanced.length} 张凭证不平）`,
      details: [['借方发生额合计', totalDebit], ['贷方发生额合计', totalCredit], ['不平凭证数', String(unbalanced.length)]],
    });
  }
}

function runPeriodRules(ctx: AuditContext): void {
  if (!ctx.period) {
    ctx.statuses.set('VOUCHER-DATE-OUT-OF-PERIOD', '无可识别日期，期间规则未执行');
    return;
  }
  for (const voucher of ctx.vouchers) {
    // Period membership depends on the date only; an unreadable amount must never read as "out of period".
    const outside = voucher.lines.filter((line) => line.date && (line.date < ctx.period!.start || line.date > ctx.period!.end));
    if (!outside.length) continue;
    ctx.add({
      ruleId: 'VOUCHER-DATE-OUT-OF-PERIOD', voucherIds: [voucher.voucherId], lineIds: outside.map((line) => line.lineId),
      date: outside[0]!.date, sourceRefs: outside.map((line) => line.fieldSources.date ?? line.source),
      message: `凭证 ${voucher.voucherId} 的日期 ${[...new Set(outside.map((line) => line.date))].join('、')} 不在检查期间 ${ctx.period.start} 至 ${ctx.period.end}`,
    });
  }
  const prefixOf = (voucherId: string): string | null => /^(\D*?)(\d+)$/.exec(voucherId)?.[1] ?? null;
  for (const prefix of new Set(ctx.vouchers.map((voucher) => prefixOf(voucher.voucherId)).filter((value): value is string => value !== null))) {
    let latest: Voucher | undefined;
    let latestDate = '';
    for (const voucher of ctx.vouchers) {
      if (!voucher.date || prefixOf(voucher.voucherId) !== prefix) continue;
      if (latest && voucher.date < latestDate) {
        ctx.add({
          ruleId: 'VOUCHER-SEQUENCE-DATE', voucherIds: [voucher.voucherId, latest.voucherId], date: voucher.date,
          sourceRefs: voucher.lines.map((line) => line.fieldSources.date ?? line.source).flat(),
          message: `凭证 ${voucher.voucherId}（${voucher.date}）编号晚于 ${latest.voucherId}（${latestDate}）但日期更早`,
        });
      } else if (!latest || voucher.date > latestDate) {
        latest = voucher;
        latestDate = voucher.date;
      }
    }
  }
}

function runChartRules(ctx: AuditContext): void {
  if (!ctx.chartProvided) return;
  const byCode = new Map<string, JournalRawLine[]>();
  for (const line of ctx.normalized.lines) {
    if (line.accountCode) byCode.set(line.accountCode, [...(byCode.get(line.accountCode) ?? []), line]);
  }
  for (const [code, lines] of [...byCode].sort(([left], [right]) => journalNaturalCompare(left, right))) {
    const account = ctx.accountByCode.get(code);
    const names = [...new Set(lines.map((line) => line.accountName).filter(Boolean))];
    const display = names[0] ? `${code}（${names[0]}）` : code;
    if (!account) {
      ctx.add({
        ruleId: 'ACCOUNT-UNKNOWN', accountCodes: [code], voucherIds: lines.map((line) => line.voucherId),
        lineIds: lines.map((line) => line.lineId), amount: sumCny(lines.map(amount)), sourceRefs: lines.map(lineRefs).flat(),
        message: `科目 ${display} 不在科目表中，共 ${lines.length} 行`, details: [['涉及行数', String(lines.length)]],
      });
      continue;
    }
    if (!account.leaf) {
      ctx.add({
        ruleId: 'ACCOUNT-NON-LEAF', accountCodes: [code], voucherIds: lines.map((line) => line.voucherId),
        lineIds: lines.map((line) => line.lineId), amount: sumCny(lines.map(amount)), sourceRefs: lines.map(lineRefs).flat(),
        message: `科目 ${display} 为非末级科目（下级：${account.childCodes.slice(0, 8).join('、')}），不应直接入账，共 ${lines.length} 行`,
      });
    }
    const chartName = normalizeAccountName(account.name);
    for (const name of names) {
      const journalName = normalizeAccountName(name);
      if (journalName.includes(chartName) || chartName.includes(journalName)) continue;
      const matched = lines.filter((line) => line.accountName === name);
      ctx.add({
        ruleId: 'ACCOUNT-NAME-MISMATCH', accountCodes: [code], voucherIds: matched.map((line) => line.voucherId),
        lineIds: matched.map((line) => line.lineId), amount: sumCny(matched.map(amount)), sourceRefs: matched.map(lineRefs).flat(),
        message: `凭证中的科目名称“${name}”与科目表 ${code} “${account.name}”不一致`,
      });
    }
  }
}

function runVoucherPatternRules(ctx: AuditContext): void {
  for (const voucher of ctx.vouchers) {
    const scope = voucherScope(voucher);
    const taxLines = voucher.usable.filter((line) => roleOf(ctx, line) === 'tax');
    const profitLines = voucher.usable.filter((line) => roleOf(ctx, line) === 'current-year-profit');
    if (profitLines.length) {
      const misuse = voucher.usable.filter((line) => accountOf(ctx, line) && roleOf(ctx, line) !== 'current-year-profit'
        && roleOf(ctx, line) !== 'profit-distribution' && !isProfitAndLossCategory(accountOf(ctx, line)!.category));
      if (misuse.length) {
        ctx.add({
          ruleId: 'CURRENT-YEAR-PROFIT-MISUSE', ...scope, lineIds: misuse.map((line) => line.lineId),
          accountCodes: misuse.map((line) => line.accountCode), amount: sumCny(misuse.map(amount)),
          message: `凭证 ${voucher.voucherId} 的“本年利润”与 ${[...new Set(misuse.map((line) => accountLabel(ctx, line.accountCode)))].join('、')} 直接对应；本年利润只与损益类科目或“利润分配”对应`,
        });
      }
    }
    for (const line of voucher.usable) {
      const vat = accountOf(ctx, line)?.vatDetail;
      const lineScope = { voucherIds: [voucher.voucherId], lineIds: [line.lineId], accountCodes: [line.accountCode], amount: amount(line), date: voucher.date, sourceRefs: lineRefs(line) };
      if (vat === 'input' && sideOf(line.net) === 'credit') {
        ctx.add({
          ruleId: 'VAT-SUBACCOUNT-DIRECTION', ...lineScope,
          message: `${lineWhere(line)}“进项税额”出现在贷方（${amount(line)}）：进项税额转出应通过“进项税额转出”专栏`,
        });
      }
      if (vat === 'output' && sideOf(line.net) === 'debit'
        && !voucher.usable.some((other) => ['revenue', 'other-income'].includes(roleOf(ctx, other)) && sideOf(other.net) === 'debit')) {
        ctx.add({
          ruleId: 'VAT-SUBACCOUNT-DIRECTION', ...lineScope,
          message: `${lineWhere(line)}“销项税额”出现在借方（${amount(line)}）且同一凭证没有收入冲减`,
        });
      }
      if (roleOf(ctx, line) === 'cash' && sideOf(line.net) === 'credit' && compareCny(amount(line), JOURNAL_CASH_THRESHOLD) > 0) {
        ctx.add({
          ruleId: 'CASH-ABOVE-SETTLEMENT-THRESHOLD', ...lineScope,
          message: `${lineWhere(line)}库存现金付出 ${amount(line)}，超过 1000 元的现金结算起点`,
        });
      }
    }
    const creditOn = (roles: JournalAccountRole[]): CnyAmount => sumCny(voucher.usable
      .filter((line) => roles.includes(roleOf(ctx, line)) && sideOf(line.net) === 'credit').map(amount));
    const debitOn = (roles: JournalAccountRole[]): CnyAmount => sumCny(voucher.usable
      .filter((line) => roles.includes(roleOf(ctx, line)) && sideOf(line.net) === 'debit').map(amount));
    const revenueCredit = creditOn(['revenue']);
    if (journalSign(revenueCredit) > 0 && !taxLines.length) {
      ctx.add({
        ruleId: 'OUTPUT-VAT-MISSING', ...scope, accountCodes: voucher.usable.filter((line) => roleOf(ctx, line) === 'revenue').map((line) => line.accountCode),
        amount: revenueCredit, message: `凭证 ${voucher.voucherId} 贷记收入 ${revenueCredit}，但没有应交税费科目`,
      });
    }
    const purchase = debitOn(PURCHASE_ROLES);
    if (journalSign(purchase) > 0 && !taxLines.length && voucher.usable.some((line) => ['payable', ...MONEY_ROLES].includes(roleOf(ctx, line)) && sideOf(line.net) === 'credit')) {
      ctx.add({
        ruleId: 'INPUT-VAT-MISSING', ...scope, amount: purchase,
        message: `凭证 ${voucher.voucherId} 购入存货或资产 ${purchase}，对方为应付款项或货币资金，但没有应交税费科目`,
      });
    }
    const assetCredit = voucher.usable.filter((line) => roleOf(ctx, line) === 'fixed-asset' && sideOf(line.net) === 'credit');
    if (assetCredit.length && !hasRole(ctx, voucher, 'fixed-asset-clearing')) {
      const toExpense = debitOn(['expense', 'cost', 'work-in-progress']);
      const assetAmount = sumCny(assetCredit.map(amount));
      ctx.add({
        ruleId: journalSign(toExpense) > 0 ? 'DEPRECIATION-CREDIT-ASSET' : 'DISPOSAL-SKIPS-CLEARING', ...scope,
        lineIds: assetCredit.map((line) => line.lineId), accountCodes: assetCredit.map((line) => line.accountCode), amount: assetAmount,
        message: journalSign(toExpense) > 0
          ? `凭证 ${voucher.voucherId} 借记费用/成本并直接贷记固定资产 ${assetAmount}：计提折旧应贷记“累计折旧”`
          : `凭证 ${voucher.voucherId} 贷记固定资产 ${assetAmount} 但未通过“固定资产清理”`,
      });
    }
    const receivableCredit = voucher.usable.filter((line) => roleOf(ctx, line) === 'receivable' && sideOf(line.net) === 'credit');
    if (receivableCredit.length && !hasRole(ctx, voucher, 'provision') && journalSign(debitOn(['impairment-loss', 'expense'])) > 0) {
      const receivableAmount = sumCny(receivableCredit.map(amount));
      ctx.add({
        ruleId: 'BAD-DEBT-DIRECT-WRITEOFF', ...scope, lineIds: receivableCredit.map((line) => line.lineId),
        accountCodes: receivableCredit.map((line) => line.accountCode), amount: receivableAmount,
        message: `凭证 ${voucher.voucherId} 核销应收款项 ${receivableAmount} 时直接计入费用且未通过“坏账准备”`,
      });
    }
    if (journalSign(debitOn(['revenue'])) > 0 && journalSign(creditOn(['cost'])) > 0
      && voucher.usable.every((line) => ['revenue', 'other-income', 'cost', 'current-year-profit'].includes(roleOf(ctx, line)))) {
      ctx.add({
        ruleId: 'REVENUE-COST-OFFSET', ...scope,
        message: `凭证 ${voucher.voucherId} 仅由收入类与成本类科目组成，收入与成本相互冲抵，应分别全额核算`,
      });
    }
  }
}

function runClosingRule(ctx: AuditContext): void {
  if (!ctx.closingVouchers.size) {
    ctx.statuses.set('PL-CLOSING-INCOMPLETE', '未发现损益结转分录（可能采用表结法或尚未结转）');
    return;
  }
  for (const code of [...ctx.accountByCode.keys()].sort(journalNaturalCompare)) {
    const account = ctx.accountByCode.get(code)!;
    if (!isProfitAndLossCategory(account.category)) continue;
    const lines = ctx.activity.get(code) ?? [];
    const operating = lines.filter((line) => !ctx.closingVouchers.has(line.voucherId));
    const closing = lines.filter((line) => ctx.closingVouchers.has(line.voucherId));
    if (!ctx.openingProvided && !operating.length) continue;
    const opening = ctx.openingByCode.get(code) ?? { debit: ZERO, credit: ZERO };
    const openingNet = subtractCny(opening.debit, opening.credit);
    const operatingNet = sumCny(operating.map((line) => line.net));
    const closingNet = sumCny(closing.map((line) => line.net));
    const remaining = sumCny([openingNet, operatingNet, closingNet]);
    if (journalSign(remaining) === 0) continue;
    const absolute = journalAbsolute(remaining);
    const finding = ctx.add({
      ruleId: 'PL-CLOSING-INCOMPLETE', accountCodes: [code], voucherIds: [...closing, ...operating].map((line) => line.voucherId),
      lineIds: [...closing, ...operating].map((line) => line.lineId), amount: absolute, date: ctx.period?.end ?? null,
      sourceRefs: [...closing, ...operating].map(lineRefs).flat(),
      message: `损益科目 ${accountLabel(ctx, code)} 结转后余额在${SIDE_LABEL[sideOf(remaining)]}（${absolute}）：本期经营净发生额（借−贷）${operatingNet}，已结转（借−贷）${closingNet}`,
      details: [
        ...(ctx.openingProvided ? [['期初余额（借−贷）', openingNet] as const] : []),
        ['经营净发生额（借−贷）', operatingNet], ['结转金额（借−贷）', closingNet], ['结转后余额（借−贷）', remaining],
      ],
    });
    if (finding && ctx.profitAccountCode) {
      ctx.pending.push({
        finding, kind: 'pl-close',
        note: `将 ${accountLabel(ctx, code)} 的余额结转至“${accountLabel(ctx, ctx.profitAccountCode)}”`,
        lines: journalSign(remaining) > 0
          ? [{ accountCode: code, accountName: account.name, debit: ZERO, credit: absolute }, { accountCode: ctx.profitAccountCode, accountName: accountNameOf(ctx, ctx.profitAccountCode), debit: absolute, credit: ZERO }]
          : [{ accountCode: code, accountName: account.name, debit: absolute, credit: ZERO }, { accountCode: ctx.profitAccountCode, accountName: accountNameOf(ctx, ctx.profitAccountCode), debit: ZERO, credit: absolute }],
      });
    }
  }
}

function computeBalances(ctx: AuditContext): void {
  for (const code of [...ctx.accountByCode.keys()].sort(journalNaturalCompare)) {
    const account = ctx.accountByCode.get(code)!;
    const lines = ctx.activity.get(code) ?? [];
    const opening = ctx.openingByCode.get(code) ?? { debit: ZERO, credit: ZERO };
    const periodDebit = sumCny(lines.map((line) => line.debitRaw));
    const periodCredit = sumCny(lines.map((line) => line.creditRaw));
    const closingNet = subtractCny(sumCny([opening.debit, periodDebit]), sumCny([opening.credit, periodCredit]));
    const closing = sides(closingNet);
    let running = subtractCny(opening.debit, opening.credit);
    let runningAbnormalDate: string | null = null;
    let runningAbnormalAmount = ZERO;
    if (ctx.openingProvided && MONEY_ROLES.includes(account.role)) {
      for (const voucher of ctx.byDate) {
        const movement = voucher.usable.filter((line) => line.accountCode === code && ctx.inPeriod.has(line));
        if (!movement.length) continue;
        running = sumCny([running, ...movement.map((line) => line.net)]);
        if (journalSign(running) < 0 && !runningAbnormalDate) {
          runningAbnormalDate = voucher.date;
          runningAbnormalAmount = journalAbsolute(running);
        }
      }
    }
    ctx.balances.push({
      accountCode: code, accountName: account.name, category: account.category, normalDirection: account.normalDirection,
      openingProvided: ctx.openingProvided, openingDebit: opening.debit, openingCredit: opening.credit,
      periodDebit, periodCredit, closingDebit: closing.debit, closingCredit: closing.credit,
      abnormal: journalSign(closingNet) !== 0 && account.normalDirection !== null && sideOf(closingNet) !== account.normalDirection,
      runningAbnormalDate, runningAbnormalAmount, lineCount: lines.length,
    });
  }
}

function runBalanceRules(ctx: AuditContext): void {
  if (!ctx.openingProvided) {
    for (const ruleId of BALANCE_RULES) statusesSkip(ctx, ruleId, '未提供期初余额，余额方向类规则未执行');
    return;
  }
  const openingDebitTotal = sumCny(ctx.normalized.openings.map((row) => row.debit));
  const openingCreditTotal = sumCny(ctx.normalized.openings.map((row) => row.credit));
  const openingDifference = subtractCny(openingDebitTotal, openingCreditTotal);
  if (journalSign(openingDifference) !== 0) {
    ctx.add({
      ruleId: 'OPENING-UNBALANCED', amount: journalAbsolute(openingDifference), subject: '期初余额表',
      message: `期初借方合计 ${openingDebitTotal} ≠ 贷方合计 ${openingCreditTotal}，差额 ${openingDifference}`,
      details: [['期初借方合计', openingDebitTotal], ['期初贷方合计', openingCreditTotal]],
    });
  }
  for (const row of ctx.balances) {
    const account = ctx.accountByCode.get(row.accountCode)!;
    const closingNet = subtractCny(row.closingDebit, row.closingCredit);
    if (journalSign(closingNet) === 0) continue;
    const label = accountLabel(ctx, row.accountCode);
    const scope = { accountCodes: [row.accountCode], date: ctx.period?.end ?? null };
    if (account.role === 'cash' && journalSign(closingNet) < 0) {
      ctx.add({
        ruleId: 'BALANCE-NEGATIVE-CASH', ...scope, amount: row.closingCredit,
        message: `${label} 期末出现贷方余额 ${row.closingCredit}：库存现金不得透支`,
      });
    } else if (['bank', 'other-money'].includes(account.role) && journalSign(closingNet) < 0) {
      ctx.add({
        ruleId: 'BALANCE-NEGATIVE-BANK', ...scope, amount: row.closingCredit,
        message: `${label} 期末出现贷方余额 ${row.closingCredit}：请核对未达账项、漏记收款或透支安排`,
      });
    }
    if (row.runningAbnormalDate) {
      ctx.add({
        ruleId: 'BALANCE-RUNNING-NEGATIVE', ...scope, amount: row.runningAbnormalAmount, date: row.runningAbnormalDate,
        message: `${label} 在 ${row.runningAbnormalDate} 出现贷方余额 ${row.runningAbnormalAmount}（期末${SIDE_LABEL[sideOf(closingNet)]} ${journalAbsolute(closingNet)}）`,
        details: [['期末余额', journalAbsolute(closingNet)], ['期末方向', SIDE_LABEL[sideOf(closingNet)]]],
      });
    }
    if (row.abnormal && account.normalDirection && !['cash', 'bank', 'other-money'].includes(account.role)) {
      ctx.add({
        ruleId: 'BALANCE-DIRECTION-ABNORMAL', ...scope, amount: journalAbsolute(closingNet),
        message: `科目 ${label} 期末余额在${SIDE_LABEL[sideOf(closingNet)]}（${journalAbsolute(closingNet)}），与正常方向（${SIDE_LABEL[account.normalDirection]}）相反`,
      });
    }
  }
  runCounterpartyRule(ctx);
}

function statusesSkip(ctx: AuditContext, ruleId: string, reason: string): void {
  if (!ctx.statuses.has(ruleId)) ctx.statuses.set(ruleId, reason);
}

function runCounterpartyRule(ctx: AuditContext): void {
  const tradeRole = (code: string): boolean => ['receivable', 'payable'].includes(ctx.accountByCode.get(code)?.role ?? 'unresolved');
  const openingsWithoutDetail = new Set(ctx.normalized.openings.filter((row) => !row.counterparty).map((row) => row.accountCode));
  // 期初未按往来单位提供的往来科目无法分摊，不做单位级结论。
  const eligible = (code: string): boolean => tradeRole(code) && !openingsWithoutDetail.has(code);
  const nets = new Map<string, { code: string; counterparty: string; net: CnyAmount }>();
  const put = (code: string, counterparty: string, net: CnyAmount): void => {
    const key = `${code}\u0000${counterparty}`;
    nets.set(key, { code, counterparty, net: sumCny([nets.get(key)?.net ?? ZERO, net]) });
  };
  for (const row of ctx.normalized.openings) if (row.counterparty && eligible(row.accountCode)) put(row.accountCode, row.counterparty, row.net);
  let evaluated = 0;
  for (const line of ctx.normalized.lines) {
    if (!ctx.inPeriod.has(line) || !line.amountUsable || !line.counterparty || !eligible(line.accountCode)) continue;
    put(line.accountCode, line.counterparty, line.net);
    evaluated += 1;
  }
  if (!evaluated && !nets.size) statusesSkip(ctx, 'COUNTERPARTY-RECLASSIFICATION', '往来科目分录未填写往来单位，未执行重分类提示');
  for (const { code, counterparty, net } of [...nets.values()].sort((left, right) => compareText(`${left.code}|${left.counterparty}`, `${right.code}|${right.counterparty}`))) {
    const payable = ctx.accountByCode.get(code)?.role === 'payable';
    if (payable ? journalSign(net) <= 0 : journalSign(net) >= 0) continue;
    ctx.add({
      ruleId: 'COUNTERPARTY-RECLASSIFICATION', accountCodes: [code], amount: journalAbsolute(net), date: ctx.period?.end ?? null,
      message: `${accountLabel(ctx, code)}—${counterparty} 期末余额在${SIDE_LABEL[sideOf(net)]}（${journalAbsolute(net)}），${payable ? '实为预付款项，编制报表时应重分类至预付款项' : '实为预收款项，编制报表时应重分类至预收款项/合同负债'}`,
    });
  }
}

function runDuplicateRules(ctx: AuditContext): void {
  const dated = (voucher: Voucher): boolean => Boolean(voucher.date);
  const groups = new Map<string, Voucher[]>();
  for (const voucher of ctx.vouchers) {
    const lines = voucher.usable.filter((line) => journalSign(line.net) !== 0);
    if (!dated(voucher) || !lines.length) continue;
    const key = `${voucher.date}|${lines.map(lineKey).sort().join('|')}`;
    groups.set(key, [...(groups.get(key) ?? []), voucher]);
  }
  const covered = new Set<string>();
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    group.forEach((voucher) => covered.add(voucher.voucherId));
    const finding = ctx.add({
      ruleId: 'DUPLICATE-VOUCHER', voucherIds: group.map((voucher) => voucher.voucherId), date: group[0]!.date,
      lineIds: group.flatMap((voucher) => voucher.usable.map((line) => line.lineId)),
      amount: sumCny(group[0]!.usable.map((line) => line.debitRaw)),
      sourceRefs: group.flatMap((voucher) => voucher.usable.flatMap(lineRefs)),
      message: `凭证 ${group.map((voucher) => voucher.voucherId).join('、')} 的日期与全部分录完全相同，疑似整笔重复入账（${group.length} 张）`,
    });
    if (!finding) continue;
    for (const voucher of group.slice(1)) {
      ctx.pending.push({
        finding, kind: 'reversal',
        note: `全额冲销重复凭证 ${voucher.voucherId}：按原分录相反方向登记；采用红字冲销时以红字记入原方向`,
        lines: voucher.usable.filter((line) => journalSign(line.net) !== 0).map((line) => ({
          accountCode: line.accountCode, accountName: accountNameOf(ctx, line.accountCode),
          debit: sideOf(line.net) === 'credit' ? amount(line) : ZERO, credit: sideOf(line.net) === 'debit' ? amount(line) : ZERO,
        })),
      });
    }
  }
  const byLine = new Map<string, JournalRawLine[]>();
  for (const voucher of ctx.vouchers) {
    if (!dated(voucher) || covered.has(voucher.voucherId)) continue;
    for (const line of voucher.usable) {
      if (journalSign(line.net) === 0) continue;
      const key = `${line.date}|${lineKey(line)}`;
      byLine.set(key, [...(byLine.get(key) ?? []), line]);
    }
  }
  for (const lines of byLine.values()) {
    if (new Set(lines.map((line) => line.voucherId)).size < 2) continue;
    ctx.add({
      ruleId: 'DUPLICATE-ENTRY', voucherIds: lines.map((line) => line.voucherId), lineIds: lines.map((line) => line.lineId),
      accountCodes: [lines[0]!.accountCode], amount: amount(lines[0]!), date: lines[0]!.date, sourceRefs: lines.map(lineRefs).flat(),
      message: `${lines.slice(0, 6).map(lineWhere).join('、')}${lines.length > 6 ? '等' : ''}的日期、科目 ${lines[0]!.accountCode || '未知'}、${SIDE_LABEL[sideOf(lines[0]!.net)]}方金额 ${amount(lines[0]!)} 及辅助信息完全相同（共 ${lines.length} 行）`,
    });
  }
  for (const voucher of ctx.vouchers) {
    const seen = new Map<string, JournalRawLine[]>();
    for (const line of voucher.usable) {
      if (journalSign(line.net) === 0) continue;
      seen.set(lineKey(line), [...(seen.get(lineKey(line)) ?? []), line]);
    }
    for (const lines of seen.values()) {
      if (lines.length < 2) continue;
      ctx.add({
        ruleId: 'REPEATED-LINE-IN-VOUCHER', voucherIds: [voucher.voucherId], lineIds: lines.map((line) => line.lineId),
        accountCodes: [lines[0]!.accountCode], amount: sumCny(lines.map(amount)), date: voucher.date, sourceRefs: lines.map(lineRefs).flat(),
        message: `凭证 ${voucher.voucherId} 的${lines.map((line) => `第 ${line.lineId} 行`).join('、')}科目、方向、金额 ${amount(lines[0]!)} 及辅助信息完全相同`,
      });
    }
  }
}

/**
 * Deterministic journal-entry audit. It only reports what the supplied journal, chart and opening
 * balances prove under the published rule catalog; it never corrects, posts or writes back.
 */
export function auditJournalEntries(request: JournalAuditRequest): {
  result: FinanceJournalAuditResult;
  checkpoint: FinanceJournalAuditCheckpoint;
} {
  const normalized = normalizeJournalAuditSources(request.sources);
  const chartProvided = normalized.sources.some((source) => source.kind === 'accounts');
  const openingProvided = normalized.sources.some((source) => source.kind === 'opening-balances');
  const dated = normalized.lines.map((line) => line.date).filter((value): value is string => Boolean(value)).sort();
  const period = request.period ?? (dated.length ? { id: 'auto', start: dated[0]!, end: dated[dated.length - 1]! } : null);
  const periodSource = request.period ? 'provided' : period ? 'derived' : 'unavailable';

  const accountByCode = new Map<string, JournalAccount>();
  const chartCodeCounts = new Map<string, number>();
  for (const account of normalized.accounts) {
    chartCodeCounts.set(account.code, (chartCodeCounts.get(account.code) ?? 0) + 1);
    if (!accountByCode.has(account.code)) accountByCode.set(account.code, buildAccount(account.code, account.name, account.category, account.normalDirection, true));
  }
  if (chartProvided) {
    const codes = [...accountByCode.keys()].filter((code) => /^\d+$/.test(code));
    for (const code of codes) {
      const account = accountByCode.get(code)!;
      account.childCodes = codes.filter((other) => other.length > code.length && other.startsWith(code)).sort(journalNaturalCompare);
      account.leaf = account.childCodes.length === 0;
    }
  } else {
    for (const line of normalized.lines) {
      if (!line.accountCode) continue;
      if (!accountByCode.has(line.accountCode) || (!accountByCode.get(line.accountCode)!.name && line.accountName)) {
        accountByCode.set(line.accountCode, buildAccount(line.accountCode, line.accountName, null, null, false));
      }
    }
  }

  const findings: JournalFinding[] = [];
  const pending: PendingCorrection[] = [];
  const statuses = new Map<string, string>();
  if (!request.options.informational) {
    for (const rule of JOURNAL_RULES) if (rule.severity === 'info') statuses.set(rule.id, 'informational=false，未输出提示级发现');
  }
  if (!chartProvided) for (const code of CHART_RULES) statuses.set(code, '未提供科目表，科目类规则未执行');
  const add = (seed: FindingSeed): JournalFinding | undefined => {
    const rule = journalRule(seed.ruleId);
    if (rule.severity === 'info' && !request.options.informational) return undefined;
    const sourceRefs = uniqueRefs(seed.sourceRefs ?? []);
    const finding: JournalFinding = {
      id: '', fingerprint: '', ruleId: rule.id, severity: rule.severity, severityLabel: JOURNAL_SEVERITY_LABELS[rule.severity] as JournalFinding['severityLabel'],
      category: rule.category, categoryLabel: JOURNAL_CATEGORY_LABELS[rule.category], title: rule.title,
      subject: subjectOf(seed), message: seed.message, explanation: rule.description, suggestion: seed.suggestion ?? rule.suggestion, basis: rule.basis,
      voucherIds: unique(seed.voucherIds ?? []), lineIds: unique(seed.lineIds ?? []), accountCodes: unique(seed.accountCodes ?? []),
      amount: seed.amount ?? ZERO, date: seed.date ?? null, sourceRefs,
      details: (seed.details ?? []).map(([label, value]) => ({ label, value })), diagnostics: seed.diagnostics ?? [],
    };
    finding.fingerprint = boundedFingerprint({
      ruleId: finding.ruleId, subject: finding.subject, message: finding.message, voucherIds: finding.voucherIds, lineIds: finding.lineIds,
      accountCodes: finding.accountCodes, amount: finding.amount, date: finding.date,
      refs: sourceRefs.map((ref) => `${ref.sourceId}:${ref.address}`),
    }, 'finance-cn-journal-finding-v1');
    findings.push(finding);
    return finding;
  };

  const voucherMap = new Map<string, Voucher>();
  for (const line of normalized.lines) {
    let voucher = voucherMap.get(line.voucherId);
    if (!voucher) {
      voucher = { voucherId: line.voucherId, lines: [], usable: [], date: null, dates: [], debit: ZERO, credit: ZERO, difference: ZERO };
      voucherMap.set(line.voucherId, voucher);
    }
    voucher.lines.push(line);
  }
  const vouchers = [...voucherMap.values()].sort((left, right) => journalNaturalCompare(left.voucherId, right.voucherId));
  for (const voucher of vouchers) {
    voucher.dates = [...new Set(voucher.lines.map((line) => line.date).filter((value): value is string => Boolean(value)))].sort();
    voucher.date = voucher.lines.find((line) => line.date)?.date ?? null;
    voucher.usable = voucher.lines.filter((line) => line.amountUsable);
    voucher.debit = sumCny(voucher.usable.map((line) => line.debitRaw));
    voucher.credit = sumCny(voucher.usable.map((line) => line.creditRaw));
    voucher.difference = subtractCny(voucher.debit, voucher.credit);
  }
  const byDate = vouchers.filter((voucher) => voucher.date)
    .sort((left, right) => left.date! < right.date! ? -1 : left.date! > right.date! ? 1 : journalNaturalCompare(left.voucherId, right.voucherId));
  const inPeriod = new Set(period ? normalized.lines.filter((line) => line.valid && line.date! >= period.start && line.date! <= period.end) : []);
  const activity = new Map<string, JournalRawLine[]>();
  for (const line of normalized.lines) {
    if (!inPeriod.has(line) || !line.amountUsable || !line.accountCode) continue;
    activity.set(line.accountCode, [...(activity.get(line.accountCode) ?? []), line]);
  }
  const openingByCode = new Map<string, { debit: CnyAmount; credit: CnyAmount }>();
  for (const code of new Set(normalized.openings.map((row) => row.accountCode))) {
    const rows = normalized.openings.filter((row) => row.accountCode === code);
    openingByCode.set(code, sides(subtractCny(sumCny(rows.map((row) => row.debit)), sumCny(rows.map((row) => row.credit)))));
  }
  const ctx: AuditContext = {
    request, normalized, period, inPeriod, chartProvided, openingProvided, accountByCode, openingByCode, vouchers, byDate,
    activity, balances: [], closingVouchers: new Set(), profitAccountCode: '', unbalancedVoucherCount: 0, findings, pending, statuses, add,
  };
  for (const [code, count] of chartCodeCounts) if (count > 1) add({ ruleId: 'CHART-DUPLICATE-CODE', subject: '科目表', message: `科目表中科目编码 ${code} 出现 ${count} 次，按首次出现的行解析`, accountCodes: [code] });
  ctx.closingVouchers = new Set(vouchers.filter((voucher) => hasRole(ctx, voucher, 'current-year-profit')
    && voucher.usable.some((line) => isProfitAndLossCategory(accountOf(ctx, line)?.category ?? null))).map((voucher) => voucher.voucherId));
  ctx.profitAccountCode = vouchers.flatMap((voucher) => voucher.usable).filter((line) => roleOf(ctx, line) === 'current-year-profit')
    .map((line) => line.accountCode).sort(journalNaturalCompare)[0]
    ?? [...accountByCode.values()].filter((account) => account.role === 'current-year-profit').map((account) => account.code).sort(journalNaturalCompare)[0]
    ?? '';

  runRowRules(ctx);
  runLineRules(ctx);
  runVoucherFormRules(ctx);
  runVoucherBalanceRules(ctx);
  runPeriodRules(ctx);
  runChartRules(ctx);
  runVoucherPatternRules(ctx);
  runClosingRule(ctx);
  computeBalances(ctx);
  runBalanceRules(ctx);
  runDuplicateRules(ctx);

  findings.sort((left, right) => SEVERITY_RANK[left.severity] - SEVERITY_RANK[right.severity]
    || CATEGORY_ORDER.indexOf(left.category) - CATEGORY_ORDER.indexOf(right.category)
    || compareText(left.ruleId, right.ruleId)
    || compareText(left.date ?? '9999-99-99', right.date ?? '9999-99-99')
    || journalNaturalCompare(left.voucherIds[0] ?? '', right.voucherIds[0] ?? '')
    || journalNaturalCompare(left.lineIds[0] ?? '', right.lineIds[0] ?? '')
    || compareText(left.message, right.message));
  findings.forEach((finding, index) => { finding.id = `JA-${String(index + 1).padStart(4, '0')}`; });
  const corrections: JournalCorrection[] = pending.map(({ finding, ...correction }) => ({ findingId: finding.id, ...correction, text: '' }))
    .sort((left, right) => compareText(left.findingId, right.findingId));
  // 借方行在前，便于阅读建议分录。
  for (const correction of corrections) {
    correction.lines.sort((left, right) => Number(journalSign(left.debit) === 0) - Number(journalSign(right.debit) === 0)
      || journalNaturalCompare(left.accountCode, right.accountCode));
    correction.text = correction.lines
      .map((line) => {
        const account = line.accountName.trim() ? `${line.accountCode} ${line.accountName.trim()}` : line.accountCode;
        return journalSign(line.debit) !== 0 ? `借 ${account} ${line.debit}` : `贷 ${account} ${line.credit}`;
      })
      .join('；');
  }

  const count = (severity: JournalAuditSeverity): number => findings.filter((finding) => finding.severity === severity).length;
  const findingCounts = [...findings.reduce((map, finding) => {
    const entry = map.get(finding.ruleId);
    map.set(finding.ruleId, { ruleId: finding.ruleId, severity: finding.severity, severityLabel: finding.severityLabel, title: finding.title, count: (entry?.count ?? 0) + 1 });
    return map;
  }, new Map<string, JournalRuleCount>()).values()]
    .sort((left, right) => SEVERITY_RANK[left.severity] - SEVERITY_RANK[right.severity] || compareText(left.ruleId, right.ruleId));
  const errorCount = count('error');
  const usableLines = normalized.lines.filter((line) => line.amountUsable);
  const totalDebit = sumCny(usableLines.map((line) => line.debitRaw));
  const totalCredit = sumCny(usableLines.map((line) => line.creditRaw));
  const totalDifference = subtractCny(totalDebit, totalCredit);
  const summary: FinanceJournalAuditResult['summary'] = {
    voucherCount: vouchers.length, lineCount: normalized.lines.length,
    invalidRowCount: normalized.rowIssues.filter((issue) => issue.category !== 'account').length,
    accountCount: accountByCode.size, openingProvided, chartProvided, periodProvided: Boolean(request.period),
    totalDebit, totalCredit, totalDifference, balanced: journalSign(totalDifference) === 0,
    unbalancedVoucherCount: ctx.unbalancedVoucherCount,
    errorCount, warningCount: count('warning'), infoCount: count('info'), findingCounts, pass: errorCount === 0,
  };
  const ruleStatuses = JOURNAL_RULE_IDS.map((ruleId) => ({
    ruleId, status: statuses.has(ruleId) ? 'skipped' as const : 'run' as const, reason: statuses.get(ruleId) ?? '',
  }));
  const roleResolution = [...new Set(normalized.lines.map((line) => line.accountCode).filter(Boolean))].sort(journalNaturalCompare).map((code) => {
    const account = accountByCode.get(code);
    return {
      accountCode: code, accountName: account?.name ?? normalized.lines.find((line) => line.accountCode === code)?.accountName ?? '',
      role: account?.role ?? 'unresolved', roleLabel: account?.roleLabel ?? '未识别', roleBasis: account?.roleBasis ?? 'none',
    };
  });
  const result: FinanceJournalAuditResult = {
    schemaVersion: 1, generatorVersion: 'finance-cn-1.12.0', requestId: request.requestId, title: request.title ?? '会计分录差错检查',
    period: period ? { ...period } : null, periodSource, resultFingerprint: '', options: { informational: request.options.informational },
    sources: normalized.sources.map((source) => ({ ...source })), summary, findings, corrections, balances: ctx.balances,
    roleResolution, ruleStatuses, rules: JOURNAL_RULES.map((rule) => ({ ...rule })),
    boundaries: [
      JOURNAL_AUDIT_BOUNDARY,
      '“差错”为确定违反簿记规则的发现；“疑似”需人工核实；“提示”需职业判断。未发现差错不表示分录全部正确。',
      '未提供期初余额时不执行余额方向类规则；未提供科目表时不执行科目类规则，业务模式规则依赖按名称/编码解析的科目角色。',
      '建议更正分录由确定性规则推导，仅供人工确认，不自动过账或写回账簿。',
    ],
    externalPosting: false, ledgerWriteback: false, externalSubmission: false,
  };
  result.resultFingerprint = boundedFingerprint({
    requestId: result.requestId, title: result.title, period: result.period, periodSource, options: result.options,
    sources: result.sources, summary, findings: findings.map((finding) => finding.fingerprint),
    balances: ctx.balances.map((row) => [row.accountCode, row.openingDebit, row.openingCredit, row.periodDebit, row.periodCredit, row.closingDebit, row.closingCredit]),
    rules: JOURNAL_RULE_IDS, statuses: ruleStatuses,
  }, 'finance-cn-journal-audit-v1');
  return {
    result,
    checkpoint: {
      kind: 'finance-journal-audit', schemaVersion: 1, requestId: request.requestId,
      resultFingerprint: result.resultFingerprint, result, deliveryPreparations: [], publications: [],
    },
  };
}
