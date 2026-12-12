import { add, canonicalNumber, div, mul, sub, type Numeric } from './financialMath';

/**
 * Operating / financial / total leverage. Inputs are explicit parameters; no
 * value is inferred from documents. EBIT = earnings before interest and tax.
 */
export interface FinanceLeverageInput {
  /** 息税前利润 EBIT. */
  ebit: Numeric;
  /** 固定经营成本 (operating fixed costs, excluding interest). */
  fixedOperatingCosts: Numeric;
  /** 利息费用. */
  interestExpense: Numeric;
}

export interface FinanceLeverageResult {
  contribution: Numeric;
  earningsBeforeTax: Numeric;
  operatingLeverage: Numeric | null;
  financialLeverage: Numeric | null;
  totalLeverage: Numeric | null;
  notes: string[];
}

export function calculateLeverage(input: FinanceLeverageInput): FinanceLeverageResult {
  const { ebit, fixedOperatingCosts, interestExpense } = input;
  const notes: string[] = [];
  const contribution = add(ebit, fixedOperatingCosts);
  const earningsBeforeTax = sub(ebit, interestExpense);
  const operatingLeverage = canonicalNumber(ebit) === '0' ? null : div(contribution, ebit, 6);
  const financialLeverage = canonicalNumber(earningsBeforeTax) === '0' ? null : div(ebit, earningsBeforeTax, 6);
  const totalLeverage = operatingLeverage != null && financialLeverage != null
    ? canonicalNumber(mul(operatingLeverage, financialLeverage))
    : null;
  if (canonicalNumber(ebit) === '0') notes.push('EBIT 为零，经营杠杆无意义');
  if (canonicalNumber(earningsBeforeTax) === '0') notes.push('税前利润为零，财务杠杆趋于无穷大');
  if (canonicalNumber(earningsBeforeTax).startsWith('-')) notes.push('税前利润为负，财务杠杆为负值，解释时需谨慎');
  return { contribution, earningsBeforeTax, operatingLeverage, financialLeverage, totalLeverage, notes };
}
