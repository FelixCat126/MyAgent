import { add, annuityPresentValue, canonicalNumber, div, mul, presentValue, sub, type Numeric } from './financialMath';

/**
 * Valuation and forecasting models: bond valuation, dividend-discount stock
 * valuation, sales-percentage external financing need, and sustainable growth.
 * All rates/inputs are explicit user parameters; nothing is inferred or fetched.
 */

/** Bond value = coupon annuity PV + face value PV at the required yield. */
export interface FinanceBondInput {
  faceValue: Numeric;
  couponRate: Numeric;
  yearsToMaturity: number;
  /** Required yield to maturity (per year). */
  yieldRate: Numeric;
}

export interface FinanceBondResult {
  annualCoupon: Numeric;
  couponPresentValue: Numeric;
  facePresentValue: Numeric;
  value: Numeric;
}

export function valueBond(input: FinanceBondInput): FinanceBondResult {
  const { faceValue, couponRate, yearsToMaturity, yieldRate } = input;
  if (!Number.isInteger(yearsToMaturity) || yearsToMaturity <= 0) throw new Error(`到期年限必须是正整数：${yearsToMaturity}`);
  const annualCoupon = canonicalNumber(mul(faceValue, couponRate));
  const couponPresentValue = annuityPresentValue(annualCoupon, yieldRate, yearsToMaturity, 6);
  const facePresentValue = presentValue(faceValue, yieldRate, yearsToMaturity, 6);
  const value = canonicalNumber(add(couponPresentValue, facePresentValue));
  return { annualCoupon, couponPresentValue, facePresentValue, value };
}

/** Zero-growth dividend discount: value = dividend / requiredReturn. */
export function valueStockZeroGrowth(dividend: Numeric, requiredReturn: Numeric): Numeric {
  if (canonicalNumber(requiredReturn) === '0') throw new Error('必要收益率为零时零增长股利贴现无意义');
  return div(dividend, requiredReturn, 4);
}

/** Gordon constant-growth model: value = nextDividend / (requiredReturn − growth). */
export function valueStockConstantGrowth(nextDividend: Numeric, requiredReturn: Numeric, growthRate: Numeric): Numeric {
  const spread = sub(requiredReturn, growthRate);
  if (!canonicalNumber(spread).startsWith('-') && canonicalNumber(spread) !== '0') {
    return div(nextDividend, spread, 4);
  }
  throw new Error('固定增长模型要求必要收益率大于股利增长率（r > g）');
}

/**
 * Sales-percentage external financing need:
 *   EFN = (assetRatio × ΔSales) − (spontaneousLiabRatio × ΔSales) − (nextSales × netMargin × retentionRatio)
 */
export interface FinanceSalesPercentageInput {
  currentSales: Numeric;
  nextSales: Numeric;
  /** Assets that vary with sales, as a ratio of current sales. */
  assetToSalesRatio: Numeric;
  /** Spontaneous liabilities (e.g. payables) as a ratio of current sales. */
  spontaneousLiabToSalesRatio: Numeric;
  netProfitMargin: Numeric;
  /** Retention (plowback) ratio = 1 − dividend payout. */
  retentionRatio: Numeric;
}

export interface FinanceSalesPercentageResult {
  salesGrowth: Numeric;
  assetIncrease: Numeric;
  spontaneousLiabIncrease: Numeric;
  retainedEarningsIncrease: Numeric;
  externalFinancingNeed: Numeric;
}

export function salesPercentageFinancing(input: FinanceSalesPercentageInput): FinanceSalesPercentageResult {
  const { currentSales, nextSales, assetToSalesRatio, spontaneousLiabToSalesRatio, netProfitMargin, retentionRatio } = input;
  const salesGrowth = sub(nextSales, currentSales);
  const assetIncrease = mul(assetToSalesRatio, salesGrowth);
  const spontaneousLiabIncrease = mul(spontaneousLiabToSalesRatio, salesGrowth);
  const retainedEarningsIncrease = mul(mul(nextSales, netProfitMargin), retentionRatio);
  const externalFinancingNeed = canonicalNumber(sub(sub(assetIncrease, spontaneousLiabIncrease), retainedEarningsIncrease));
  return {
    salesGrowth: canonicalNumber(salesGrowth),
    assetIncrease: canonicalNumber(assetIncrease),
    spontaneousLiabIncrease: canonicalNumber(spontaneousLiabIncrease),
    retainedEarningsIncrease: canonicalNumber(retainedEarningsIncrease),
    externalFinancingNeed,
  };
}

/**
 * Sustainable growth rate = (ROE × retention) / (1 − ROE × retention).
 * ROE is a decimal ratio (e.g. "0.12"), retention is the plowback ratio.
 */
export function sustainableGrowthRate(roe: Numeric, retentionRatio: Numeric): Numeric {
  const product = mul(roe, retentionRatio);
  const denominator = sub('1', product);
  if (canonicalNumber(denominator) === '0') throw new Error('ROE×留存率为 1 时可持续增长率无意义');
  return div(product, denominator, 6);
}
