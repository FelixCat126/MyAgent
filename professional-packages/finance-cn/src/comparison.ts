import type { CnyAmount, FinancePeriod, FinanceSourceRef } from './types';
import { div } from './financialMath';
import { compareCny, subtractCny } from './money';

export type StatementComparisonReason = 'zero-base' | 'negative-base' | 'sign-change';

export interface StatementComparisonCell {
  prior: CnyAmount;
  /** current - prior, with its sign retained. */
  delta: CnyAmount;
  /** Six-place decimal ratio, or null when the base is not meaningful. */
  rate: string | null;
  reason?: StatementComparisonReason;
  sourceRefs: FinanceSourceRef[];
}

export interface StatementComparisonMetadata {
  kind: 'year-over-year' | 'period';
  status: 'available' | 'not-provided';
  period?: FinancePeriod;
}

export function buildStatementComparison(
  current: CnyAmount,
  prior: CnyAmount,
  sourceRefs: readonly FinanceSourceRef[],
): StatementComparisonCell {
  const delta = subtractCny(current, prior);
  const priorSign = compareCny(prior, '0.00');
  const currentSign = compareCny(current, '0.00');
  if (priorSign === 0) {
    return { prior, delta, rate: null, reason: 'zero-base', sourceRefs: [...sourceRefs] };
  }
  if (priorSign * currentSign < 0) {
    return { prior, delta, rate: null, reason: 'sign-change', sourceRefs: [...sourceRefs] };
  }
  if (priorSign < 0) {
    return { prior, delta, rate: null, reason: 'negative-base', sourceRefs: [...sourceRefs] };
  }
  return { prior, delta, rate: div(delta, prior, 6), sourceRefs: [...sourceRefs] };
}

export function comparisonMetadata(
  period: FinancePeriod | undefined,
  prior?: FinancePeriod,
): StatementComparisonMetadata {
  if (!period || !prior) return { kind: 'period', status: 'not-provided' };
  const yearOverYear = Number(period.start.slice(0, 4)) - Number(prior.start.slice(0, 4)) === 1
    && Number(period.end.slice(0, 4)) - Number(prior.end.slice(0, 4)) === 1
    && period.start.slice(5) === prior.start.slice(5)
    && period.end.slice(5) === prior.end.slice(5);
  return { kind: yearOverYear ? 'year-over-year' : 'period', status: 'available', period: { ...prior } };
}

export function comparisonRateText(comparison: StatementComparisonCell | undefined): string {
  if (!comparison) return '—(not-provided)';
  if (comparison.rate === null) return `—(${comparison.reason ?? 'not-provided'})`;
  const value = div(comparison.rate, '0.01', 6);
  return `${value}%`;
}
