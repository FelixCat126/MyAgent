import { add, canonicalNumber, div, mul, sub, type Numeric } from './financialMath';

/**
 * Cost-Volume-Profit (本量利) analysis. All inputs are explicit user-supplied
 * parameters; the engine never infers costs from documents. Every result exposes
 * the formula so it can be checked against CPA formula rearrangements.
 */
export interface FinanceCvpInput {
  unitPrice: Numeric;
  unitVariableCost: Numeric;
  fixedCosts: Numeric;
  /** Actual or planned sales volume (units). */
  volume: Numeric;
  /** Optional target pre-tax profit for the 保利点 (target-profit) point. */
  targetProfit?: Numeric;
}

export interface FinanceCvpResult {
  contributionPerUnit: Numeric;
  contributionMarginRatio: Numeric;
  breakEvenUnits: Numeric | null;
  breakEvenSales: Numeric | null;
  targetProfitUnits: Numeric | null;
  safetyMarginUnits: Numeric | null;
  safetyMarginRatio: Numeric | null;
  operatingLeverageAtVolume: Numeric | null;
  notes: string[];
}

export function calculateCvp(input: FinanceCvpInput): FinanceCvpResult {
  const { unitPrice, unitVariableCost, fixedCosts, volume, targetProfit } = input;
  const notes: string[] = [];
  const contributionPerUnit = sub(unitPrice, unitVariableCost);
  if (canonicalNumber(contributionPerUnit).startsWith('-')) {
    notes.push('单位边际贡献为负，每多销一件亏损扩大，不存在保本点');
  }
  const contributionMarginRatio = div(contributionPerUnit, unitPrice, 6);
  const breakEvenUnits = canonicalNumber(contributionPerUnit) === '0'
    ? null
    : div(fixedCosts, contributionPerUnit, 4);
  const breakEvenSales = canonicalNumber(contributionMarginRatio) === '0'
    ? null
    : div(fixedCosts, contributionMarginRatio, 2);
  const targetProfitUnits = targetProfit !== undefined && canonicalNumber(contributionPerUnit) !== '0'
    ? div(add(fixedCosts, targetProfit), contributionPerUnit, 4)
    : null;
  const safetyMarginUnits = breakEvenUnits != null ? sub(volume, breakEvenUnits) : null;
  const safetyMarginRatio = safetyMarginUnits != null && canonicalNumber(volume) !== '0'
    ? div(safetyMarginUnits, volume, 6)
    : null;
  // DOL at a volume = total contribution / EBIT = (volume × contributionPerUnit) / (volume × contributionPerUnit − fixedCosts).
  const totalContribution = mul(volume, contributionPerUnit);
  const ebit = sub(totalContribution, fixedCosts);
  const operatingLeverageAtVolume = canonicalNumber(ebit) === '0'
    ? null
    : div(totalContribution, ebit, 6);
  if (breakEvenUnits != null && canonicalNumber(volume) === canonicalNumber(breakEvenUnits)) {
    notes.push('当前销量恰为保本点，经营杠杆趋于无穷大，未给出数值');
  }
  return {
    contributionPerUnit, contributionMarginRatio, breakEvenUnits, breakEvenSales,
    targetProfitUnits, safetyMarginUnits, safetyMarginRatio, operatingLeverageAtVolume, notes,
  };
}
