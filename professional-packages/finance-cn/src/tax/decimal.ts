import Decimal from 'decimal.js';

/** A package-local constructor: no host Decimal configuration is changed. */
const TaxDecimal = Decimal.clone({
  precision: 1_000_000,
  toExpNeg: -1_000_000,
  toExpPos: 1_000_000,
});

export const ROUNDING_MODES = ['ROUND_UP', 'ROUND_DOWN', 'ROUND_HALF_UP', 'ROUND_HALF_EVEN'] as const;
export type RoundingMode = (typeof ROUNDING_MODES)[number];

const PLAIN_DECIMAL = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/;
const GROUPED_DECIMAL = /^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/;

function rounding(mode: RoundingMode): Decimal.Rounding {
  if (mode === 'ROUND_UP') return Decimal.ROUND_UP;
  if (mode === 'ROUND_DOWN') return Decimal.ROUND_DOWN;
  if (mode === 'ROUND_HALF_UP') return Decimal.ROUND_HALF_UP;
  if (mode === 'ROUND_HALF_EVEN') return Decimal.ROUND_HALF_EVEN;
  throw new Error(`Unsupported rounding mode: ${String(mode)}`);
}

function assertScale(scale: number): void {
  if (!Number.isSafeInteger(scale) || scale < 0 || scale > 1_000) {
    throw new Error('Decimal scale must be an integer in [0, 1000]');
  }
}

/**
 * Parse a decimal text without ever passing through a binary JavaScript number.
 * Grouping and accounting parentheses are normalized; excess digits are retained.
 */
export function decimalValue(input: string): Decimal {
  if (typeof input !== 'string') throw new TypeError('Authoritative decimal values must be strings');
  let text = input.trim().normalize('NFKC');
  let parenthesized = false;
  if (/^\(.*\)$/.test(text)) {
    parenthesized = true;
    text = text.slice(1, -1).trim();
  }
  text = text.replace(/(?:CNY|RMB)/gi, '').replace(/[¥￥元\s]/g, '').replace(/，/g, ',');
  if (parenthesized) {
    if (/^[+-]/.test(text)) throw new Error(`Invalid accounting decimal: ${input}`);
    text = `-${text}`;
  }
  const valid = text.includes(',') ? GROUPED_DECIMAL.test(text) : PLAIN_DECIMAL.test(text);
  if (!valid || !/[0-9]/.test(text)) throw new Error(`Invalid decimal string: ${input}`);
  const value = new TaxDecimal(text.replace(/,/g, ''));
  if (!value.isFinite()) throw new Error(`Decimal must be finite: ${input}`);
  return value;
}

/** Canonical non-exponent text; this function deliberately performs no rounding. */
export function canonicalDecimal(input: string): string {
  const value = decimalValue(input);
  return value.isZero() ? '0' : value.toFixed();
}

export function decimalText(value: Decimal): string {
  if (!value.isFinite()) throw new Error('Decimal result must be finite');
  return value.isZero() ? '0' : value.toFixed();
}

export function quantize(input: string, scale: number, mode: RoundingMode): string {
  assertScale(scale);
  const value = decimalValue(input).toFixed(scale, rounding(mode));
  return decimalValue(value).isZero() ? new TaxDecimal(0).toFixed(scale) : value;
}

export function quantizeValue(value: Decimal, scale: number, mode: RoundingMode): Decimal {
  assertScale(scale);
  return decimalValue(quantize(decimalText(value), scale, mode));
}

/** Exact Decimal multiplication. Call quantize explicitly where a money boundary requires it. */
export function multiply(left: string, right: string): string {
  return decimalText(decimalValue(left).times(decimalValue(right)));
}

/**
 * Division is never implicit: the caller must state the intermediate/final scale
 * and rounding mode. Tax-line traces record both values.
 */
export function divide(left: string, right: string, scale: number, mode: RoundingMode): string {
  assertScale(scale);
  const divisor = decimalValue(right);
  if (divisor.isZero()) throw new Error('Decimal division by zero');
  return quantize(decimalText(decimalValue(left).div(divisor)), scale, mode);
}

export function add(left: string, right: string): string {
  return decimalText(decimalValue(left).plus(decimalValue(right)));
}

export function subtract(left: string, right: string): string {
  return decimalText(decimalValue(left).minus(decimalValue(right)));
}

export function sum(values: readonly string[]): string {
  let total = new TaxDecimal(0);
  for (const value of values) total = total.plus(decimalValue(value));
  return decimalText(total);
}

export function compare(left: string, right: string): -1 | 0 | 1 {
  const result = decimalValue(left).comparedTo(decimalValue(right));
  if (result === null) throw new Error('Decimal comparison failed');
  return result < 0 ? -1 : result > 0 ? 1 : 0;
}

export function min(values: readonly string[]): string {
  if (!values.length) throw new Error('min requires at least one decimal');
  return values.reduce((best, value) => compare(value, best) < 0 ? canonicalDecimal(value) : canonicalDecimal(best));
}

export function max(left: string, right: string): string {
  return compare(left, right) >= 0 ? canonicalDecimal(left) : canonicalDecimal(right);
}

export function abs(value: string): string {
  return decimalText(decimalValue(value).abs());
}

export function isNegative(value: string): boolean {
  return decimalValue(value).isNegative() && !decimalValue(value).isZero();
}

export function decimalUnit(scale: number): string {
  assertScale(scale);
  return decimalText(new TaxDecimal(1).div(new TaxDecimal(10).pow(scale)));
}

/** Construct an integer Decimal for loop/index metadata, never for source amount parsing. */
export function decimalFromInteger(value: number): Decimal {
  if (!Number.isSafeInteger(value)) throw new Error('Integer metadata must be safe');
  return new TaxDecimal(value);
}
