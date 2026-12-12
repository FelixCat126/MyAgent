import type {
  FinanceClosePolicy,
  FinancePriorPeriodActivity,
  FinancePriorPeriodCashFlow,
  FinancePriorPeriodItem,
} from './accounting-types';
import type { FinanceEngineSourceInput, FinanceSourceCheckpoint, FinanceSourceKind } from './engine-types';
import { canonicalFinancePeriod } from './match';
import { canonicalCny } from './money';
import { INCOME_STATEMENT_LINES } from './statementModel';
import type { FinanceFieldSources, FinancePeriod, FinanceSourceRef } from './types';

const PRIOR_INCOME = 'prior-period-income' as const;
const PRIOR_CASH = 'prior-period-cash-flow' as const;

function validSource(source: FinanceSourceRef | undefined, allowed: Set<string>, label: string): FinanceSourceRef {
  if (!source || typeof source.sourceId !== 'string' || !source.sourceId.trim()
    || typeof source.address !== 'string' || !source.address.trim() || !allowed.has(source.sourceId)) {
    throw new Error(`${label} 必须引用对应的授权比较期来源`);
  }
  return { ...source };
}

function exactItems<T extends { amount: string; source: FinanceSourceRef; fieldSources?: FinanceFieldSources }>(
  values: readonly T[],
  requiredKeys: readonly string[],
  keyOf: (value: T) => string,
  sourceIds: Set<string>,
  label: string,
): T[] {
  if (!Array.isArray(values)) throw new Error(`${label} 必须是数组`);
  const byKey = new Map<string, T>();
  for (const value of values) {
    const key = keyOf(value);
    if (!requiredKeys.includes(key)) throw new Error(`${label} 含未知项目 ${key}`);
    if (byKey.has(key)) throw new Error(`${label} 含重复项目 ${key}`);
    byKey.set(key, value);
  }
  for (const key of requiredKeys) if (!byKey.has(key)) throw new Error(`${label} 缺少项目 ${key}`);
  return requiredKeys.map((key) => {
    const value = byKey.get(key)!;
    return {
      ...value,
      amount: canonicalCny(value.amount),
      source: validSource(value.source, sourceIds, `${label}.${key}.source`),
      ...(value.fieldSources ? { fieldSources: JSON.parse(JSON.stringify(value.fieldSources)) } : {}),
    };
  });
}

function sameSource(left: FinanceSourceRef, right: FinanceSourceRef): boolean {
  return left.sourceId === right.sourceId && left.sheet === right.sheet && left.cell === right.cell && left.address === right.address;
}

function assertNormalizedActivityMatches(
  items: readonly FinancePriorPeriodItem[] | readonly FinancePriorPeriodCashFlow[],
  sources: readonly (FinanceEngineSourceInput | FinanceSourceCheckpoint)[],
  kind: typeof PRIOR_INCOME | typeof PRIOR_CASH,
  label: string,
): void {
  const records = sources.filter((source) => source.kind === kind).flatMap((source) =>
    'normalized' in source ? source.normalized?.records ?? [] : []);
  const byKey = new Map<string, { amount: string; source: FinanceSourceRef }>();
  for (const value of records) {
    const record = value as unknown as { item?: unknown; code?: unknown; amount: string; source: FinanceSourceRef };
    const key = kind === PRIOR_INCOME ? record.item : record.code;
    if (typeof key !== 'string' || byKey.has(key)) throw new Error(`${label}表格含未知或重复项目 ${String(key)}`);
    byKey.set(key, { amount: record.amount, source: record.source });
  }
  for (const item of items) {
    const key = kind === PRIOR_INCOME
      ? (item as FinancePriorPeriodItem).item
      : (item as FinancePriorPeriodCashFlow).code;
    const record = byKey.get(key);
    if (!record) throw new Error(`${label}活动项目 ${key} 缺少对应表格行`);
    if (canonicalCny(record.amount) !== item.amount || !sameSource(record.source, item.source)) {
      throw new Error(`${label}活动项目 ${key} 与表格金额或单元格来源不一致`);
    }
    byKey.delete(key);
  }
  if (byKey.size) throw new Error(`${label}表格含未进入活动的项目 ${[...byKey.keys()].join('、')}`);
}

/** Canonicalize fully sourced prior activity; never derive it from opening balances. */
export function canonicalPriorPeriodActivity(
  input: FinancePriorPeriodActivity | undefined,
  currentPeriod: FinancePeriod,
  closePolicy: FinanceClosePolicy | undefined,
  sources: readonly FinanceEngineSourceInput[] | readonly FinanceSourceCheckpoint[],
): FinancePriorPeriodActivity | undefined {
  if (input === undefined) return undefined;
  if (!closePolicy || closePolicy.taxonomy !== 'prc-general-v1') {
    throw new Error('比较期三表需要显式 closePolicy.taxonomy=prc-general-v1');
  }
  const period = canonicalFinancePeriod(input.period);
  if (period.id === currentPeriod.id || period.end >= currentPeriod.start) {
    throw new Error('比较期必须早于本期且期间不得重叠');
  }
  const sourceIds = (kind: FinanceSourceKind): Set<string> => new Set(
    sources.filter((source) => source.kind === kind).map((source) => source.id),
  );
  const incomeSources = sourceIds(PRIOR_INCOME);
  const cashSources = sourceIds(PRIOR_CASH);
  if (!incomeSources.size || !cashSources.size) {
    throw new Error('比较期损益与现金流来源必须成对提供');
  }
  const periodSource = validSource(input.source, incomeSources, '比较期期间来源');
  const incomeKeys = INCOME_STATEMENT_LINES.filter((line) => line.kind === 'detail').map((line) => line.item);
  const cashKeys = closePolicy.cashFlowItems.map((item) => item.code);
  if (new Set(cashKeys).size !== cashKeys.length) throw new Error('当前现金流政策含重复项目代码');
  const incomeItems: FinancePriorPeriodItem[] = exactItems(input.incomeItems, incomeKeys, (item) => item.item, incomeSources, '比较期损益');
  const cashFlowItems: FinancePriorPeriodCashFlow[] = exactItems(input.cashFlowItems, cashKeys, (item) => item.code, cashSources, '比较期现金流');
  const hasNormalizedSources = sources.some((source) => (source.kind === PRIOR_INCOME || source.kind === PRIOR_CASH)
    && 'normalized' in source && source.normalized !== undefined);
  if (hasNormalizedSources) {
    assertNormalizedActivityMatches(incomeItems, sources, PRIOR_INCOME, '比较期损益');
    assertNormalizedActivityMatches(cashFlowItems, sources, PRIOR_CASH, '比较期现金流');
  }
  return { period, source: periodSource, incomeItems, cashFlowItems };
}

export function hasPriorPeriodSources(sources: readonly FinanceEngineSourceInput[]): boolean {
  return sources.some((source) => source.kind === PRIOR_INCOME || source.kind === PRIOR_CASH);
}
