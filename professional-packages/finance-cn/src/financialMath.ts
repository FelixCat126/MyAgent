import Decimal from 'decimal.js';

/**
 * Financial-management arithmetic needs arbitrary-precision decimals for rates,
 * ratios, discount factors and iterative roots — a different domain from the
 * two-decimal CNY money in money.ts. A local clone keeps the host Decimal global
 * configuration untouched and matches the money.ts / fixed-assets.ts pattern.
 * No JavaScript floating-point arithmetic is used anywhere in this module.
 */
/**
 * 60 significant digits are ample for financial rates/ratios (IRR tolerance is
 * 1e-10) while keeping pow()/div() fast. Do NOT copy money.ts's precision of
 * 1,000,000 — that exists to protect huge integer identifiers, and would make
 * every discount-factor power computation orders of magnitude slower.
 */
const MathDecimal = Decimal.clone({ precision: 60, toExpNeg: -1_000_000, toExpPos: 1_000_000 });

/** A numeric value is always transported as a string to avoid float corruption. */
export type Numeric = string;

const NUMBER_PATTERN = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/;

function parse(value: Numeric, label: string): Decimal {
  if (typeof value !== 'string') throw new TypeError(`${label} must be a string`);
  const text = value.trim().replace(/%/g, '');
  if (!NUMBER_PATTERN.test(text)) throw new Error(`${label} must be a finite decimal number: ${value}`);
  const decimal = new MathDecimal(text);
  if (!decimal.isFinite()) throw new Error(`${label} must be finite: ${value}`);
  return decimal;
}

/** Canonical plain-string form without exponent or trailing zeros. */
export function canonicalNumber(value: Numeric): Numeric {
  const decimal = parse(value, 'number');
  return decimal.isZero() ? '0' : decimal.toFixed();
}

export function mul(left: Numeric, right: Numeric): Numeric {
  return canonicalNumber(parse(left, 'left').times(parse(right, 'right')).toFixed());
}

export function add(left: Numeric, right: Numeric): Numeric {
  return canonicalNumber(parse(left, 'left').plus(parse(right, 'right')).toFixed());
}

export function sub(left: Numeric, right: Numeric): Numeric {
  return canonicalNumber(parse(left, 'left').minus(parse(right, 'right')).toFixed());
}

/**
 * Divide with an explicit result scale (decimal places), half-up. A scale is
 * mandatory so a non-terminating quotient is a deliberate, documented rounding
 * rather than silent precision loss.
 */
export function div(left: Numeric, right: Numeric, scale: number): Numeric {
  const divisor = parse(right, 'divisor');
  if (divisor.isZero()) throw new Error('Division by zero is not a defined financial ratio');
  if (!Number.isInteger(scale) || scale < 0 || scale > 40) throw new Error(`Invalid result scale: ${scale}`);
  const quotient = parse(left, 'dividend').div(divisor);
  return quotient.toFixed(scale, Decimal.ROUND_HALF_UP);
}

/** Integer-exponent power. Non-integer exponents are not needed for period math. */
export function powInt(base: Numeric, exponent: number): Numeric {
  if (!Number.isInteger(exponent)) throw new Error(`Exponent must be an integer: ${exponent}`);
  return canonicalNumber(parse(base, 'base').pow(exponent).toFixed());
}

export function sqrt(value: Numeric): Numeric {
  const parsed = parse(value, 'value');
  if (parsed.isNeg()) throw new Error('Square root of a negative number is undefined');
  return canonicalNumber(parsed.sqrt().toFixed());
}

/** (1 + rate)^periods — the compound growth / discount base. */
export function compoundFactor(rate: Numeric, periods: number): Numeric {
  if (!Number.isInteger(periods) || periods < 0) throw new Error(`Periods must be a non-negative integer: ${periods}`);
  const base = parse(rate, 'rate').plus(1);
  if (base.isNeg()) throw new Error(`Rate below -100% is not meaningful: ${rate}`);
  return canonicalNumber(base.pow(periods).toFixed());
}

/** Single-amount present value: amount / (1 + rate)^periods. */
export function presentValue(amount: Numeric, rate: Numeric, periods: number, scale = 2): Numeric {
  const factor = parse(compoundFactor(rate, periods), 'factor');
  if (factor.isZero()) throw new Error('Discount factor is zero');
  return parse(amount, 'amount').div(factor).toFixed(scale, Decimal.ROUND_HALF_UP);
}

/** Ordinary annuity present value: payment × [1 − (1+r)^−n] / r. Zero-rate → n × payment. */
export function annuityPresentValue(payment: Numeric, rate: Numeric, periods: number, scale = 2): Numeric {
  if (!Number.isInteger(periods) || periods < 0) throw new Error(`Periods must be a non-negative integer: ${periods}`);
  const p = parse(payment, 'payment');
  const r = parse(rate, 'rate');
  if (r.isZero()) return p.times(periods).toFixed(scale, Decimal.ROUND_HALF_UP);
  if (r.lte(-1)) throw new Error(`Rate below -100% is not meaningful: ${rate}`);
  const factor = r.plus(1).pow(periods);
  const annuityFactor = new MathDecimal(1).minus(new MathDecimal(1).div(factor)).div(r);
  return p.times(annuityFactor).toFixed(scale, Decimal.ROUND_HALF_UP);
}

/** Future value of a single amount: amount × (1 + rate)^periods. */
export function futureValue(amount: Numeric, rate: Numeric, periods: number, scale = 2): Numeric {
  const factor = parse(compoundFactor(rate, periods), 'factor');
  return parse(amount, 'amount').times(factor).toFixed(scale, Decimal.ROUND_HALF_UP);
}

/**
 * Net present value of a cash-flow series. cashflows[0] is the time-0 flow
 * (typically the negative initial outlay); cashflows[i] is discounted by i periods.
 */
export function netPresentValue(rate: Numeric, cashflows: readonly Numeric[], scale = 2): Numeric {
  if (!cashflows.length) throw new Error('NPV requires at least one cash flow');
  const r = parse(rate, 'rate');
  if (r.lte(-1)) throw new Error(`Rate below -100% is not meaningful: ${rate}`);
  let total = new MathDecimal(0);
  for (let index = 0; index < cashflows.length; index += 1) {
    const flow = parse(cashflows[index], `cashflow[${index}]`);
    const factor = r.plus(1).pow(index);
    total = total.plus(flow.div(factor));
  }
  return total.toFixed(scale, Decimal.ROUND_HALF_UP);
}

export interface IrrResult {
  /** The solved rate as a canonical decimal string (e.g. "0.0823…"), or null when no root exists. */
  rate: Numeric | null;
  converged: boolean;
  iterations: number;
  reason?: string;
}

/**
 * Internal rate of return: solve NPV(rate) = 0 for rate.
 * Newton's method with a bisection fallback over a bounded bracket. Returns a
 * non-converged result with a reason instead of inventing a root when the
 * cash-flow series has no sign change or no real root in the search domain.
 */
export function internalRateOfReturn(cashflows: readonly Numeric[], options: { maxIterations?: number; tolerance?: Numeric } = {}): IrrResult {
  if (cashflows.length < 2) return { rate: null, converged: false, iterations: 0, reason: 'IRR requires at least two cash flows' };
  const flows = cashflows.map((value, index) => parse(value, `cashflow[${index}]`));
  const hasPositive = flows.some((f) => f.gt(0));
  const hasNegative = flows.some((f) => f.lt(0));
  if (!hasPositive || !hasNegative) {
    return { rate: null, converged: false, iterations: 0, reason: 'IRR requires at least one positive and one negative cash flow' };
  }
  const maxIterations = options.maxIterations ?? 200;
  const tolerance = parse(options.tolerance ?? '0.0000000001', 'tolerance');

  const npvAt = (rate: Decimal): Decimal => {
    let total = new MathDecimal(0);
    for (let index = 0; index < flows.length; index += 1) {
      total = total.plus(flows[index].div(rate.plus(1).pow(index)));
    }
    return total;
  };
  // d(NPV)/dr = Σ −i × CF_i / (1+r)^(i+1) for i ≥ 1.
  const derivativeAt = (rate: Decimal): Decimal => {
    let total = new MathDecimal(0);
    for (let index = 1; index < flows.length; index += 1) {
      total = total.plus(flows[index].times(-index).div(rate.plus(1).pow(index + 1)));
    }
    return total;
  };

  // Newton's method first: it converges in a handful of iterations for typical
  // series, far faster than pure bisection. Falls back to bisection when Newton
  // stalls, diverges, or leaves the domain (rate ≤ −1).
  let newtonRate = new MathDecimal('0.1');
  let newtonIterations = 0;
  for (let index = 0; index < 50; index += 1) {
    newtonIterations = index + 1;
    const f = npvAt(newtonRate);
    if (f.abs().lte(tolerance)) {
      return { rate: canonicalNumber(newtonRate.toFixed()), converged: true, iterations: newtonIterations };
    }
    const df = derivativeAt(newtonRate);
    if (df.isZero()) break;
    const next = newtonRate.minus(f.div(df));
    if (!next.isFinite() || next.lte(-1) || next.gt(1000)) break;
    newtonRate = next;
  }

  const zero = new MathDecimal(0);
  const signOf = (d: Decimal): number => d.comparedTo(zero);
  // Bisection fallback over a wide, economically meaningful bracket (-99.99%, 1000%).
  let low = new MathDecimal('-0.9999');
  let high = new MathDecimal('1000');
  let fLow = npvAt(low);
  const fHigh = npvAt(high);
  if (fLow.isZero()) return { rate: canonicalNumber(low.toFixed()), converged: true, iterations: 0 };
  if (fHigh.isZero()) return { rate: canonicalNumber(high.toFixed()), converged: true, iterations: 0 };
  if (signOf(fLow) === signOf(fHigh)) {
    return { rate: null, converged: false, iterations: 0, reason: 'No sign change in NPV over the search bracket; IRR may not exist or may have multiple roots' };
  }

  let iterations = 0;
  let mid = new MathDecimal(0);
  for (let index = 0; index < maxIterations; index += 1) {
    iterations = index + 1;
    mid = low.plus(high).div(2);
    const fMid = npvAt(mid);
    if (fMid.abs().lte(tolerance) || high.minus(low).abs().lte(tolerance)) {
      return { rate: canonicalNumber(mid.toFixed()), converged: true, iterations };
    }
    if (signOf(fLow) === signOf(fMid)) {
      low = mid;
      fLow = fMid;
    } else {
      high = mid;
    }
  }
  return { rate: canonicalNumber(mid.toFixed()), converged: false, iterations, reason: `Did not converge within ${maxIterations} iterations` };
}
