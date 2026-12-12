import { add, canonicalNumber, div, mul, sub, type Numeric } from './financialMath';

/**
 * Cost of capital: after-tax debt cost, CAPM equity cost, and WACC.
 * All rates and parameters are explicit user inputs; nothing is inferred.
 */

/** After-tax cost of debt = pre-tax interest rate × (1 − income tax rate). */
export function afterTaxDebtCost(preTaxRate: Numeric, taxRate: Numeric): Numeric {
  return canonicalNumber(mul(preTaxRate, sub('1', taxRate)));
}

/** CAPM equity cost = riskFree + beta × (marketReturn − riskFree). */
export function capmEquityCost(riskFreeRate: Numeric, beta: Numeric, marketReturn: Numeric): Numeric {
  return canonicalNumber(add(riskFreeRate, mul(beta, sub(marketReturn, riskFreeRate))));
}

export interface FinanceCapitalComponent {
  label: string;
  /** Market value of this component (used to derive weights). */
  marketValue: Numeric;
  /** After-tax cost rate for debt, CAPM/required return for equity. */
  costRate: Numeric;
}

export interface FinanceWaccComponent extends FinanceCapitalComponent {
  weight: Numeric;
  weightedCost: Numeric;
}

export interface FinanceWaccResult {
  totalMarketValue: Numeric;
  components: FinanceWaccComponent[];
  wacc: Numeric;
}

export function calculateWacc(components: readonly FinanceCapitalComponent[]): FinanceWaccResult {
  if (!components.length) throw new Error('WACC requires at least one capital component');
  let totalMarketValue = '0';
  for (const component of components) totalMarketValue = add(totalMarketValue, component.marketValue);
  if (canonicalNumber(totalMarketValue) === '0') throw new Error('Total capital market value is zero');
  const detailed: FinanceWaccComponent[] = components.map((component) => {
    const weight = div(component.marketValue, totalMarketValue, 8);
    return { ...component, weight, weightedCost: canonicalNumber(mul(weight, component.costRate)) };
  });
  let wacc = '0';
  for (const component of detailed) wacc = add(wacc, component.weightedCost);
  return { totalMarketValue: canonicalNumber(totalMarketValue), components: detailed, wacc: canonicalNumber(wacc) };
}
