import Decimal from 'decimal.js';
import type {
  FinanceAccount,
  FinanceTrialBalanceRow,
} from './accounting-types';
import { canonicalCny, compareCny, subtractCny, sumCny } from './money';
import type {
  CnyAmount,
  FinanceException,
  FinanceExceptionCode,
  FinanceFieldSources,
  FinancePeriod,
  FinanceSourceRef,
} from './types';

const ZERO = '0.00';
const CELL = /^[A-Z]+[1-9]\d*$/;
const MONTH = /^(\d{4})-(\d{2})$/;
const FixedAssetDecimal = Decimal.clone({ precision: 1_000_000, toExpNeg: -1_000_000, toExpPos: 1_000_000 });

export type FinanceFixedAssetDepreciationMethod = 'straight-line-monthly';
export type FinanceFixedAssetRounding = 'exact' | 'half-up-fen';
export type FinanceFixedAssetAdditionConvention = 'next-month';
export type FinanceFixedAssetDisposalConvention = 'after-current-depreciation';
export type FinanceFixedAssetFinalPeriodConvention = 'remaining-balance';

/** One opening card per asset. Every zero and every policy choice must be explicit. */
export interface FinanceFixedAssetCard {
  assetId: string;
  /** Opening original cost, before current-period additions and disposals. */
  originalCost: CnyAmount;
  residualValue: CnyAmount;
  /** Strict YYYY-MM calendar month. */
  inServiceMonth: string;
  /** Positive integer years; numeric cells are not accepted by normalization. */
  usefulLifeYears: string;
  openingAccumulatedDepreciation: CnyAmount;
  openingNetBookValue: CnyAmount;
  depreciationMethod: FinanceFixedAssetDepreciationMethod;
  depreciationRounding: FinanceFixedAssetRounding;
  additionConvention: FinanceFixedAssetAdditionConvention;
  disposalConvention: FinanceFixedAssetDisposalConvention;
  finalPeriodConvention: FinanceFixedAssetFinalPeriodConvention;
  fixedAssetAccountCode: string;
  accumulatedDepreciationAccountCode: string;
  source: FinanceSourceRef;
  fieldSources?: FinanceFieldSources;
}

export type FinanceFixedAssetEventKind = 'addition' | 'disposal';

/** Current-period addition or disposal. Unused amount fields must contain explicit zeroes. */
export interface FinanceFixedAssetEvent {
  eventId: string;
  assetId: string;
  eventKind: FinanceFixedAssetEventKind;
  date: string;
  additionAmount: CnyAmount;
  disposalCost: CnyAmount;
  disposalAccumulatedDepreciation: CnyAmount;
  disposalProceeds: CnyAmount;
  source: FinanceSourceRef;
  fieldSources?: FinanceFieldSources;
}

export interface FinanceFixedAssetWorkpaperRow {
  assetId: string;
  openingCost: CnyAmount;
  currentPeriodAdditions: CnyAmount;
  disposalCost: CnyAmount;
  closingCost: CnyAmount;
  costDifference: CnyAmount;
  openingAccumulatedDepreciation: CnyAmount;
  currentPeriodDepreciation: CnyAmount;
  disposalAccumulatedDepreciation: CnyAmount;
  closingAccumulatedDepreciation: CnyAmount;
  accumulatedDepreciationDifference: CnyAmount;
  suppliedOpeningNetBookValue: CnyAmount;
  openingNetBookValue: CnyAmount;
  openingNetBookValueDifference: CnyAmount;
  closingNetBookValue: CnyAmount;
  netBookValueDifference: CnyAmount;
  disposalNetBookValue: CnyAmount;
  disposalProceeds: CnyAmount;
  /** disposalProceeds - disposalNetBookValue; not a tax or posting conclusion. */
  disposalModelDifference: CnyAmount;
  fixedAssetAccountCode: string;
  accumulatedDepreciationAccountCode: string;
  eventIds: string[];
  conserved: boolean;
  sourceRefs: FinanceSourceRef[];
}

export interface FinanceFixedAssetAccountReconciliation {
  kind: 'cost' | 'accumulated-depreciation';
  accountCode: string;
  calculatedClosing: CnyAmount;
  ledgerClosingDebit: CnyAmount;
  ledgerClosingCredit: CnyAmount;
  /** Debit-positive for cost and credit-positive for accumulated depreciation. */
  ledgerBalance: CnyAmount;
  /** calculatedClosing - ledgerBalance. */
  difference: CnyAmount;
  conserved: boolean;
  sourceRefs: FinanceSourceRef[];
}

export interface FinanceFixedAssetTotals {
  openingCost: CnyAmount;
  currentPeriodAdditions: CnyAmount;
  disposalCost: CnyAmount;
  closingCost: CnyAmount;
  openingAccumulatedDepreciation: CnyAmount;
  currentPeriodDepreciation: CnyAmount;
  disposalAccumulatedDepreciation: CnyAmount;
  closingAccumulatedDepreciation: CnyAmount;
  openingNetBookValue: CnyAmount;
  closingNetBookValue: CnyAmount;
  disposalNetBookValue: CnyAmount;
  disposalProceeds: CnyAmount;
  disposalModelDifference: CnyAmount;
}

export interface FinanceFixedAssetInput {
  period: FinancePeriod;
  cards: readonly FinanceFixedAssetCard[];
  events?: readonly FinanceFixedAssetEvent[];
  accounts: readonly FinanceAccount[];
  trialBalance: readonly FinanceTrialBalanceRow[];
}

export interface FinanceFixedAssetResult {
  period: FinancePeriod;
  assets: FinanceFixedAssetWorkpaperRow[];
  accountReconciliations: FinanceFixedAssetAccountReconciliation[];
  totals: FinanceFixedAssetTotals;
  exceptions: FinanceException[];
  conserved: boolean;
  externalPosting: false;
  ledgerWriteback: false;
  voucherGeneration: false;
  taxDepreciationConclusion: false;
}

interface Movement {
  additionAmount: CnyAmount;
  disposalCost: CnyAmount;
  disposalAccumulatedDepreciation: CnyAmount;
  disposalProceeds: CnyAmount;
  eventIds: string[];
  sources: FinanceSourceRef[];
}

interface MutableAccountReconciliation {
  kind: 'cost' | 'accumulated-depreciation';
  accountCode: string;
  calculatedAmounts: CnyAmount[];
  sources: FinanceSourceRef[];
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function sortedUnique(values: readonly string[]): string[] {
  return [...new Set(values)].sort(compareText);
}

function validSourceRef(reference: FinanceSourceRef | undefined): reference is FinanceSourceRef {
  return Boolean(reference && typeof reference === 'object'
    && typeof reference.sourceId === 'string' && reference.sourceId.trim()
    && typeof reference.sheet === 'string' && reference.sheet.trim()
    && typeof reference.cell === 'string' && CELL.test(reference.cell)
    && reference.address === `${reference.sheet}!${reference.cell}`);
}

function sourceSortKey(reference: FinanceSourceRef): string {
  return `${reference.sourceId}|${reference.address}|${reference.field ?? ''}`;
}

function sourceRefs(references: readonly (FinanceSourceRef | undefined)[]): FinanceSourceRef[] {
  const byKey = new Map<string, FinanceSourceRef>();
  for (const reference of references) {
    if (validSourceRef(reference)) byKey.set(sourceSortKey(reference), { ...reference });
  }
  return [...byKey.values()].sort((left, right) => compareText(sourceSortKey(left), sourceSortKey(right)));
}

function allSources(record: { source: FinanceSourceRef; fieldSources?: FinanceFieldSources }): FinanceSourceRef[] {
  return sourceRefs([record.source, ...Object.values(record.fieldSources ?? {})]);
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
  return [exception.code, exception.message, exception.recordIds.join(','), exception.candidateIds.join(','), exception.sourceRefs.map(sourceSortKey).join(',')].join('|');
}

function civilDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = Date.parse(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === value;
}

function validMonth(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = MONTH.exec(value);
  return Boolean(match && Number(match[1]) >= 1 && Number(match[2]) >= 1 && Number(match[2]) <= 12);
}

function monthIndex(value: string): number {
  const match = MONTH.exec(value)!;
  return Number(match[1]) * 12 + Number(match[2]) - 1;
}

function safeAmount(
  value: CnyAmount,
  exceptions: FinanceException[],
  label: string,
  recordIds: readonly string[],
  candidateIds: readonly string[],
  sources: readonly FinanceSourceRef[],
): CnyAmount {
  let amount: CnyAmount;
  try {
    amount = canonicalCny(value);
  } catch (error) {
    report(exceptions, 'fixed-asset-input-invalid', `${label} 金额无效：${error instanceof Error ? error.message : String(error)}`, recordIds, candidateIds, sources);
    return ZERO;
  }
  if (compareCny(amount, ZERO) < 0) {
    report(exceptions, 'fixed-asset-input-invalid', `${label} 不得为负数`, recordIds, candidateIds, sources);
    return ZERO;
  }
  return amount;
}

function positive(amount: CnyAmount): boolean {
  return compareCny(amount, ZERO) > 0;
}

function movementZero(): Movement {
  return {
    additionAmount: ZERO,
    disposalCost: ZERO,
    disposalAccumulatedDepreciation: ZERO,
    disposalProceeds: ZERO,
    eventIds: [],
    sources: [],
  };
}

function total(rows: readonly FinanceFixedAssetWorkpaperRow[], key: keyof FinanceFixedAssetWorkpaperRow): CnyAmount {
  return sumCny(rows.map((row) => row[key] as CnyAmount));
}

/**
 * Calculates an internal fixed-asset depreciation/disposal workpaper and reconciles
 * closing cost/accumulated depreciation to the already calculated trial balance.
 * It never creates vouchers, posts a ledger, or derives tax depreciation.
 */
export function calculateFixedAssets(input: FinanceFixedAssetInput): FinanceFixedAssetResult {
  const exceptions: FinanceException[] = [];
  const period = input.period;
  const periodRangeValid = civilDate(period.start) && civilDate(period.end) && period.start <= period.end;
  const currentMonth = periodRangeValid ? period.end.slice(0, 7) : '';
  if (!period.id || !periodRangeValid || period.start.slice(0, 7) !== currentMonth) {
    report(exceptions, 'fixed-asset-input-invalid', `固定资产期间 ${period.id || '未知'} 必须是同一自然月内的严格 ISO 期间`);
  }

  const accounts = new Map(input.accounts.map((account) => [account.code, account]));
  const trials = new Map(input.trialBalance.map((row) => [row.accountCode, row]));
  const cards = [...input.cards].sort((left, right) => compareText(
    `${left.assetId}|${sourceSortKey(left.source)}`,
    `${right.assetId}|${sourceSortKey(right.source)}`,
  ));
  const cardCounts = new Map<string, number>();
  const cardByAsset = new Map<string, FinanceFixedAssetCard>();
  for (const card of cards) {
    cardCounts.set(card.assetId, (cardCounts.get(card.assetId) ?? 0) + 1);
    if (card.assetId && !cardByAsset.has(card.assetId)) cardByAsset.set(card.assetId, card);
    if (!card.assetId) report(exceptions, 'fixed-asset-input-invalid', '固定资产卡片缺少 assetId', [], [], allSources(card));
    if (!validSourceRef(card.source)) report(exceptions, 'fixed-asset-input-invalid', `固定资产 ${card.assetId || '未知'} 缺少真实来源单元格`, [card.assetId]);
  }
  for (const [assetId, count] of [...cardCounts].sort(([left], [right]) => compareText(left, right))) {
    if (count > 1) report(exceptions, 'duplicate-fixed-asset', `固定资产卡片 assetId 不得重复：${assetId}`, [assetId], [], sourceRefs(cards.filter((card) => card.assetId === assetId).flatMap(allSources)));
  }

  const events = [...(input.events ?? [])].sort((left, right) => compareText(
    `${left.eventId}|${left.assetId}|${sourceSortKey(left.source)}`,
    `${right.eventId}|${right.assetId}|${sourceSortKey(right.source)}`,
  ));
  const eventCounts = new Map<string, number>();
  const movements = new Map<string, Movement>();
  const acceptedEventIds = new Set<string>();
  for (const event of events) {
    eventCounts.set(event.eventId, (eventCounts.get(event.eventId) ?? 0) + 1);
    const recordIds = [event.assetId, event.eventId].filter(Boolean);
    const sources = allSources(event);
    if (!event.eventId || !event.assetId || !['addition', 'disposal'].includes(event.eventKind)) {
      report(exceptions, 'fixed-asset-input-invalid', `固定资产追加/处置 ${event.eventId || '未知'} 缺少有效 eventId、assetId 或 eventKind`, recordIds, [], sources);
      continue;
    }
    if (eventCounts.get(event.eventId)! > 1) continue;
    if (!cardByAsset.has(event.assetId)) {
      report(exceptions, 'fixed-asset-input-invalid', `固定资产记录 ${event.eventId} 引用了不存在的资产 ${event.assetId}`, recordIds, [], sources);
      continue;
    }
    if (!civilDate(event.date) || (periodRangeValid && (event.date < period.start || event.date > period.end))) {
      report(exceptions, 'fixed-asset-input-invalid', `固定资产记录 ${event.eventId} 的日期必须严格 ISO 且位于当前期间`, recordIds, [], sources);
      continue;
    }
    if (!validSourceRef(event.source)) {
      report(exceptions, 'fixed-asset-input-invalid', `固定资产记录 ${event.eventId} 缺少真实来源单元格`, recordIds);
      continue;
    }
    const before = exceptions.length;
    const additionAmount = safeAmount(event.additionAmount, exceptions, `固定资产记录 ${event.eventId} 本期新增`, recordIds, [], sources);
    const disposalCost = safeAmount(event.disposalCost, exceptions, `固定资产记录 ${event.eventId} 处置原值`, recordIds, [], sources);
    const disposalAccumulatedDepreciation = safeAmount(event.disposalAccumulatedDepreciation, exceptions, `固定资产记录 ${event.eventId} 累计折旧转出`, recordIds, [], sources);
    const disposalProceeds = safeAmount(event.disposalProceeds, exceptions, `固定资产记录 ${event.eventId} 处置收入`, recordIds, [], sources);
    if (event.eventKind === 'addition' && (!positive(additionAmount) || [disposalCost, disposalAccumulatedDepreciation, disposalProceeds].some(positive))) {
      report(exceptions, 'fixed-asset-input-invalid', `追加记录 ${event.eventId} 必须新增金额大于 0，三个处置字段均为 0`, recordIds, [], sources);
    }
    if (event.eventKind === 'disposal' && (positive(additionAmount) || !positive(disposalCost))) {
      report(exceptions, 'fixed-asset-input-invalid', `处置记录 ${event.eventId} 必须新增为 0 且处置原值大于 0`, recordIds, [], sources);
    }
    if (exceptions.length > before) continue;
    acceptedEventIds.add(event.eventId);
    const movement = movements.get(event.assetId) ?? movementZero();
    movement.additionAmount = sumCny([movement.additionAmount, additionAmount]);
    movement.disposalCost = sumCny([movement.disposalCost, disposalCost]);
    movement.disposalAccumulatedDepreciation = sumCny([movement.disposalAccumulatedDepreciation, disposalAccumulatedDepreciation]);
    movement.disposalProceeds = sumCny([movement.disposalProceeds, disposalProceeds]);
    movement.eventIds = [...movement.eventIds, event.eventId].sort(compareText);
    movement.sources = sourceRefs([...movement.sources, ...sources]);
    movements.set(event.assetId, movement);
  }
  for (const [eventId, count] of [...eventCounts].sort(([left], [right]) => compareText(left, right))) {
    if (count > 1) report(exceptions, 'duplicate-fixed-asset', `固定资产追加/处置 eventId 不得重复：${eventId}`, [eventId], [], sourceRefs(events.filter((event) => event.eventId === eventId).flatMap(allSources)));
  }

  const accountAccumulators = new Map<string, MutableAccountReconciliation>();
  const rows: FinanceFixedAssetWorkpaperRow[] = [];
  for (const card of cards) {
    if (!card.assetId || cardCounts.get(card.assetId) !== 1) continue;
    const assetId = card.assetId;
    const sources = allSources(card);
    const originalCost = safeAmount(card.originalCost, exceptions, `固定资产 ${assetId} 原值`, [assetId], [], sources);
    const residualValue = safeAmount(card.residualValue, exceptions, `固定资产 ${assetId} 残值`, [assetId], [], sources);
    const openingAccumulatedDepreciation = safeAmount(card.openingAccumulatedDepreciation, exceptions, `固定资产 ${assetId} 期初累计折旧`, [assetId], [], sources);
    const suppliedOpeningNetBookValue = safeAmount(card.openingNetBookValue, exceptions, `固定资产 ${assetId} 期初净值`, [assetId], [], sources);
    if (!positive(originalCost)) report(exceptions, 'fixed-asset-input-invalid', `固定资产 ${assetId} 原值必须大于 0`, [assetId], [], sources);
    if (compareCny(residualValue, originalCost) > 0) report(exceptions, 'fixed-asset-input-invalid', `固定资产 ${assetId} 残值不得超过原值`, [assetId], [], sources);
    const depreciableBasis = subtractCny(originalCost, residualValue);
    if (compareCny(openingAccumulatedDepreciation, depreciableBasis) > 0) {
      report(exceptions, 'fixed-asset-conservation-violation', `固定资产 ${assetId} 期初累计折旧超过原值减残值`, [assetId], [], sources);
    }
    if (!validMonth(card.inServiceMonth)) report(exceptions, 'fixed-asset-input-invalid', `固定资产 ${assetId} 启用月必须是有效 YYYY-MM`, [assetId], [], sources);
    if (!/^\d+$/.test(card.usefulLifeYears) || !Number.isSafeInteger(Number(card.usefulLifeYears)) || Number(card.usefulLifeYears) <= 0) {
      report(exceptions, 'fixed-asset-input-invalid', `固定资产 ${assetId} 折旧年限必须是正整数，负年限和零年限均禁止`, [assetId], [], sources);
    }
    const policyValid = card.depreciationMethod === 'straight-line-monthly'
      && ['exact', 'half-up-fen'].includes(card.depreciationRounding)
      && card.additionConvention === 'next-month'
      && card.disposalConvention === 'after-current-depreciation'
      && card.finalPeriodConvention === 'remaining-balance';
    if (!policyValid) report(exceptions, 'fixed-asset-input-invalid', `固定资产 ${assetId} 必须显式使用受支持的直线月折旧、舍入及追加/处置/最终期规则`, [assetId], [], sources);

    const movement = movements.get(assetId) ?? movementZero();
    const currentPeriodAdditions = movement.additionAmount;
    const disposalCost = movement.disposalCost;
    const disposalAccumulatedDepreciation = movement.disposalAccumulatedDepreciation;
    const disposalProceeds = movement.disposalProceeds;
    const availableCost = sumCny([originalCost, currentPeriodAdditions]);
    if (compareCny(disposalCost, availableCost) > 0) {
      report(exceptions, 'fixed-asset-conservation-violation', `固定资产 ${assetId} 处置原值 ${disposalCost} 超过期初原值加本期新增 ${availableCost}`, [assetId], movement.eventIds, sourceRefs([...sources, ...movement.sources]));
    }

    let currentPeriodDepreciation = ZERO;
    if (validMonth(card.inServiceMonth) && currentMonth && policyValid && /^\d+$/.test(card.usefulLifeYears) && Number(card.usefulLifeYears) > 0) {
      const elapsedMonths = monthIndex(currentMonth) - monthIndex(card.inServiceMonth);
      const lifeMonths = Number(card.usefulLifeYears) * 12;
      if (elapsedMonths < 0) {
        report(exceptions, 'fixed-asset-input-invalid', `固定资产 ${assetId} 当前期间早于启用月 ${card.inServiceMonth}`, [assetId], [], sources);
      } else if (elapsedMonths >= lifeMonths) {
        if (compareCny(openingAccumulatedDepreciation, depreciableBasis) < 0) {
          report(exceptions, 'fixed-asset-conservation-violation', `固定资产 ${assetId} 已超过折旧年限但期初累计折旧尚未达到可折旧基数`, [assetId], [], sources);
        }
      } else {
        const remainingBasis = compareCny(depreciableBasis, openingAccumulatedDepreciation) > 0
          ? subtractCny(depreciableBasis, openingAccumulatedDepreciation) : ZERO;
        if (positive(remainingBasis)) {
          const raw = new FixedAssetDecimal(originalCost).minus(new FixedAssetDecimal(residualValue)).div(lifeMonths);
          let monthly: Decimal;
          if (card.depreciationRounding === 'exact') {
            if (!raw.times(100).isInteger()) {
              report(exceptions, 'fixed-asset-rounding-required', `固定资产 ${assetId} 月折旧 ${raw.toString()} 需要舍入；exact 政策禁止静默舍入`, [assetId], [], sources);
              monthly = new FixedAssetDecimal(0);
            } else monthly = raw;
          } else {
            // Explicit half-up-fen is the only permitted rounding operation.
            monthly = raw.toDecimalPlaces(2, FixedAssetDecimal.ROUND_HALF_UP);
          }
          currentPeriodDepreciation = monthly.toFixed(2);
          if (compareCny(currentPeriodDepreciation, remainingBasis) > 0) {
            if (card.finalPeriodConvention === 'remaining-balance') currentPeriodDepreciation = remainingBasis;
            else report(exceptions, 'fixed-asset-conservation-violation', `固定资产 ${assetId} 本期折旧超过剩余可折旧基数`, [assetId], [], sources);
          }
        }
      }
    }

    const beforeDisposalAccumulated = sumCny([openingAccumulatedDepreciation, currentPeriodDepreciation]);
    if (compareCny(beforeDisposalAccumulated, depreciableBasis) > 0) {
      report(exceptions, 'fixed-asset-conservation-violation', `固定资产 ${assetId} 本期折旧越界：处置前累计折旧 ${beforeDisposalAccumulated} 超过 ${depreciableBasis}`, [assetId], movement.eventIds, sourceRefs([...sources, ...movement.sources]));
    }
    if (compareCny(disposalAccumulatedDepreciation, beforeDisposalAccumulated) > 0) {
      report(exceptions, 'fixed-asset-conservation-violation', `固定资产 ${assetId} 累计折旧转出 ${disposalAccumulatedDepreciation} 超过处置前累计折旧 ${beforeDisposalAccumulated}`, [assetId], movement.eventIds, sourceRefs([...sources, ...movement.sources]));
    }

    // Explicit conventions: additions begin next month; disposals occur after current depreciation.
    const closingCost = subtractCny(subtractCny(sumCny([originalCost, currentPeriodAdditions]), disposalCost), ZERO);
    const closingAccumulatedDepreciation = subtractCny(beforeDisposalAccumulated, disposalAccumulatedDepreciation);
    const openingNetBookValue = subtractCny(originalCost, openingAccumulatedDepreciation);
    const closingNetBookValue = subtractCny(closingCost, closingAccumulatedDepreciation);
    const disposalNetBookValue = subtractCny(disposalCost, disposalAccumulatedDepreciation);
    const disposalModelDifference = subtractCny(disposalProceeds, disposalNetBookValue);
    const costDifference = subtractCny(subtractCny(sumCny([originalCost, currentPeriodAdditions]), disposalCost), closingCost);
    const accumulatedDepreciationDifference = subtractCny(subtractCny(beforeDisposalAccumulated, disposalAccumulatedDepreciation), closingAccumulatedDepreciation);
    const netBookValueDifference = subtractCny(subtractCny(closingCost, closingAccumulatedDepreciation), closingNetBookValue);
    const openingNetBookValueDifference = subtractCny(suppliedOpeningNetBookValue, openingNetBookValue);
    if (openingNetBookValueDifference !== ZERO) {
      report(exceptions, 'fixed-asset-conservation-violation', `固定资产 ${assetId} 期初净值填报 ${suppliedOpeningNetBookValue} 与原值减累计折旧 ${openingNetBookValue} 不一致`, [assetId], [], sources);
    }
    if (compareCny(closingCost, ZERO) < 0 || compareCny(closingAccumulatedDepreciation, ZERO) < 0 || compareCny(closingNetBookValue, ZERO) < 0 || compareCny(disposalNetBookValue, ZERO) < 0) {
      report(exceptions, 'fixed-asset-conservation-violation', `固定资产 ${assetId} 期末原值、累计折旧、净值或处置净值不得为负`, [assetId], movement.eventIds, sourceRefs([...sources, ...movement.sources]));
    }

    const fixedAccount = accounts.get(card.fixedAssetAccountCode);
    const accumulatedAccount = accounts.get(card.accumulatedDepreciationAccountCode);
    for (const [kind, code, account] of [
      ['cost', card.fixedAssetAccountCode, fixedAccount],
      ['accumulated-depreciation', card.accumulatedDepreciationAccountCode, accumulatedAccount],
    ] as const) {
      if (!code || !account) {
        report(exceptions, 'unknown-account', `固定资产 ${assetId} 的${kind === 'cost' ? '固定资产' : '累计折旧'}科目 ${code || '未知'} 不存在`, [assetId, code].filter(Boolean), [], sources);
        continue;
      }
      if (account.category !== 'asset' || account.normalDirection !== 'debit') {
        report(exceptions, 'fixed-asset-input-invalid', `固定资产 ${assetId} 映射科目 ${code} 必须是正常借方的资产类科目`, [assetId, code], [], sourceRefs([...sources, account.source]));
      }
      if (!trials.has(code)) report(exceptions, 'fixed-asset-input-invalid', `固定资产 ${assetId} 映射科目 ${code} 缺少试算平衡行`, [assetId, code], [], sources);
      const key = `${kind}\u0000${code}`;
      const accumulator = accountAccumulators.get(key) ?? { kind, accountCode: code, calculatedAmounts: [], sources: [] };
      accumulator.calculatedAmounts.push(kind === 'cost' ? closingCost : closingAccumulatedDepreciation);
      accumulator.sources = sourceRefs([...accumulator.sources, ...sources, ...movement.sources]);
      accountAccumulators.set(key, accumulator);
    }
    if (card.fixedAssetAccountCode === card.accumulatedDepreciationAccountCode) {
      report(exceptions, 'fixed-asset-input-invalid', `固定资产 ${assetId} 原值与累计折旧不得映射同一科目`, [assetId, card.fixedAssetAccountCode], [], sources);
    }

    rows.push({
      assetId,
      openingCost: originalCost,
      currentPeriodAdditions,
      disposalCost,
      closingCost,
      costDifference,
      openingAccumulatedDepreciation,
      currentPeriodDepreciation,
      disposalAccumulatedDepreciation,
      closingAccumulatedDepreciation,
      accumulatedDepreciationDifference,
      suppliedOpeningNetBookValue,
      openingNetBookValue,
      openingNetBookValueDifference,
      closingNetBookValue,
      netBookValueDifference,
      disposalNetBookValue,
      disposalProceeds,
      disposalModelDifference,
      fixedAssetAccountCode: card.fixedAssetAccountCode,
      accumulatedDepreciationAccountCode: card.accumulatedDepreciationAccountCode,
      eventIds: [...movement.eventIds],
      conserved: costDifference === ZERO && accumulatedDepreciationDifference === ZERO && netBookValueDifference === ZERO && openingNetBookValueDifference === ZERO,
      sourceRefs: sourceRefs([...sources, ...movement.sources]),
    });
  }
  rows.sort((left, right) => compareText(left.assetId, right.assetId));

  const accountReconciliations: FinanceFixedAssetAccountReconciliation[] = [...accountAccumulators.values()].map((accumulator) => {
    const calculatedClosing = sumCny(accumulator.calculatedAmounts);
    const trial = trials.get(accumulator.accountCode);
    const ledgerClosingDebit = trial?.closingDebit ?? ZERO;
    const ledgerClosingCredit = trial?.closingCredit ?? ZERO;
    const ledgerBalance = accumulator.kind === 'cost'
      ? subtractCny(ledgerClosingDebit, ledgerClosingCredit)
      : subtractCny(ledgerClosingCredit, ledgerClosingDebit);
    const difference = subtractCny(calculatedClosing, ledgerBalance);
    const conserved = difference === ZERO;
    const references = sourceRefs([...accumulator.sources, ...(trial?.sourceRefs ?? [])]);
    if (!conserved) {
      report(exceptions, 'fixed-asset-ledger-difference', `固定资产${accumulator.kind === 'cost' ? '原值' : '累计折旧'}科目 ${accumulator.accountCode} 卡片 ${calculatedClosing} 与总账 ${ledgerBalance} 差额 ${difference}`, [accumulator.accountCode], [], references);
    }
    return {
      kind: accumulator.kind,
      accountCode: accumulator.accountCode,
      calculatedClosing,
      ledgerClosingDebit,
      ledgerClosingCredit,
      ledgerBalance,
      difference,
      conserved,
      sourceRefs: references,
    };
  }).sort((left, right) => compareText(`${left.kind}|${left.accountCode}`, `${right.kind}|${right.accountCode}`));

  const totals: FinanceFixedAssetTotals = {
    openingCost: total(rows, 'openingCost'),
    currentPeriodAdditions: total(rows, 'currentPeriodAdditions'),
    disposalCost: total(rows, 'disposalCost'),
    closingCost: total(rows, 'closingCost'),
    openingAccumulatedDepreciation: total(rows, 'openingAccumulatedDepreciation'),
    currentPeriodDepreciation: total(rows, 'currentPeriodDepreciation'),
    disposalAccumulatedDepreciation: total(rows, 'disposalAccumulatedDepreciation'),
    closingAccumulatedDepreciation: total(rows, 'closingAccumulatedDepreciation'),
    openingNetBookValue: total(rows, 'openingNetBookValue'),
    closingNetBookValue: total(rows, 'closingNetBookValue'),
    disposalNetBookValue: total(rows, 'disposalNetBookValue'),
    disposalProceeds: total(rows, 'disposalProceeds'),
    disposalModelDifference: total(rows, 'disposalModelDifference'),
  };
  const orderedExceptions = [...new Map(exceptions.map((exception) => [exceptionKey(exception), exception])).values()]
    .sort((left, right) => compareText(exceptionKey(left), exceptionKey(right)));
  return {
    period: { ...period },
    assets: rows,
    accountReconciliations,
    totals,
    exceptions: orderedExceptions,
    conserved: orderedExceptions.every((exception) => exception.severity !== 'error')
      && rows.every((row) => row.conserved) && accountReconciliations.every((row) => row.conserved),
    externalPosting: false,
    ledgerWriteback: false,
    voucherGeneration: false,
    taxDepreciationConclusion: false,
  };
}
