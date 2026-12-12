import { add, canonicalNumber, div, internalRateOfReturn, netPresentValue, presentValue, type Numeric } from './financialMath';

/**
 * Investment appraisal: NPV, IRR, payback period and profitability index.
 * cashflows[0] is the time-0 flow (typically the negative initial outlay).
 */
export interface FinanceInvestmentInput {
  discountRate: Numeric;
  cashflows: readonly Numeric[];
}

export interface FinanceInvestmentResult {
  npv: Numeric;
  irr: Numeric | null;
  irrConverged: boolean;
  irrNote?: string;
  /** Undiscounted payback period in years; null if never paid back within the series. */
  paybackPeriod: Numeric | null;
  /** Discounted payback period in years; null if never paid back. */
  discountedPaybackPeriod: Numeric | null;
  /** Profitability index = PV of future inflows / |initial outlay|. */
  profitabilityIndex: Numeric | null;
  notes: string[];
}

const isNegative = (value: Numeric): boolean => canonicalNumber(value).startsWith('-');

/** Payback with linear interpolation: (year − 1) + |cumulative before recovery| / flow in recovery year. */
function interpolatePayback(year: number, beforeCumulative: Numeric, flowInRecoveryYear: Numeric): Numeric {
  const remaining = canonicalNumber(beforeCumulative).replace('-', '');
  const fraction = div(remaining, flowInRecoveryYear, 6);
  return canonicalNumber(add(String(year - 1), fraction));
}

export function evaluateInvestment(input: FinanceInvestmentInput): FinanceInvestmentResult {
  const { discountRate, cashflows } = input;
  if (cashflows.length < 2) throw new Error('投资评价至少需要两期现金流');
  const notes: string[] = [];
  const npv = netPresentValue(discountRate, cashflows, 2);
  const irr = internalRateOfReturn(cashflows);
  if (!irr.converged && irr.reason) notes.push(irr.reason);

  // Static (undiscounted) payback.
  let cumulative = canonicalNumber(cashflows[0]);
  let paybackPeriod: Numeric | null = null;
  for (let index = 1; index < cashflows.length; index += 1) {
    const before = cumulative;
    cumulative = canonicalNumber(add(before, cashflows[index]));
    if (isNegative(before) && !isNegative(cumulative)) {
      paybackPeriod = interpolatePayback(index, before, cashflows[index]);
      break;
    }
  }

  // Discounted payback.
  let discountedCumulative = canonicalNumber(cashflows[0]);
  let discountedPaybackPeriod: Numeric | null = null;
  for (let index = 1; index < cashflows.length; index += 1) {
    const discounted = presentValue(cashflows[index], discountRate, index, 6);
    const before = discountedCumulative;
    discountedCumulative = canonicalNumber(add(before, discounted));
    if (isNegative(before) && !isNegative(discountedCumulative)) {
      discountedPaybackPeriod = interpolatePayback(index, before, discounted);
      break;
    }
  }

  // Profitability index = PV(future flows) / |initial outlay|.
  let futurePv = '0';
  for (let index = 1; index < cashflows.length; index += 1) {
    futurePv = canonicalNumber(add(futurePv, presentValue(cashflows[index], discountRate, index, 6)));
  }
  const initial = canonicalNumber(cashflows[0]);
  const profitabilityIndex = isNegative(initial) && initial !== '0'
    ? canonicalNumber(div(futurePv, initial.replace('-', ''), 6))
    : null;

  if (paybackPeriod == null) notes.push('在给定现金流序列内未回收初始投资（静态回收期）');
  if (discountedPaybackPeriod == null) notes.push('在给定现金流序列内未回收初始投资（动态回收期）');
  return {
    npv, irr: irr.rate, irrConverged: irr.converged, irrNote: irr.reason,
    paybackPeriod, discountedPaybackPeriod, profitabilityIndex, notes,
  };
}
