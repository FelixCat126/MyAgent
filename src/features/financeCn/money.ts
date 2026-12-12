import Decimal from 'decimal.js';
import type { CnyAmount, FenAmount } from './types';

/**
 * A local Decimal constructor avoids changing host-application settings. The
 * generous precision also prevents Decimal's default 20-digit rounding from
 * corrupting large identifiers-as-amounts or long conservation sums.
 */
const CnyDecimal = Decimal.clone({ precision: 1_000_000, toExpNeg: -1_000_000, toExpPos: 1_000_000 });
const CNY_PATTERN = /^[+-]?(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/;
const GROUPED_CNY_PATTERN = /^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/;
const FEN_PATTERN = /^[+-]?\d+$/;

export interface ParsedCny {
  amount: CnyAmount;
  /** True only for insignificant zeroes before the integer part (for example 0001.00). */
  leadingZeros: boolean;
}

export interface CnyConservation {
  leftTotal: CnyAmount;
  rightTotal: CnyAmount;
  /** leftTotal - rightTotal, with its sign retained. */
  difference: CnyAmount;
  conserved: boolean;
}

function moneyText(input: string): { unsigned: string; negative: boolean; leadingZeros: boolean } {
  if (typeof input !== 'string') throw new TypeError('CNY amount must be a string');
  let text = input.trim().normalize('NFKC');
  let parenthesized = false;
  if (/^\(.*\)$/.test(text)) {
    parenthesized = true;
    text = text.slice(1, -1).trim();
  }
  text = text.replace(/(?:CNY|RMB)/gi, '').replace(/[¥￥元\s]/g, '').replace(/，/g, ',');
  if (parenthesized) {
    if (text.startsWith('-') || text.startsWith('+')) throw new Error(`Invalid CNY amount: ${input}`);
    text = `-${text}`;
  }
  if (!text || !/[0-9]/.test(text)) throw new Error(`Invalid CNY amount: ${input}`);
  const valid = text.includes(',') ? GROUPED_CNY_PATTERN.test(text) : CNY_PATTERN.test(text);
  if (!valid) throw new Error(`CNY amount must have at most two decimal places and valid grouping: ${input}`);
  const unsigned = text.replace(/^[+-]/, '').replace(/,/g, '');
  const integer = (unsigned.split('.')[0] || '0');
  return {
    unsigned,
    negative: text.startsWith('-'),
    leadingZeros: integer.length > 1 && integer.startsWith('0'),
  };
}

function decimalFor(input: string): { decimal: Decimal; leadingZeros: boolean } {
  const parsed = moneyText(input);
  const signed = `${parsed.negative ? '-' : ''}${parsed.unsigned}`;
  const decimal = new CnyDecimal(signed);
  if (!decimal.isFinite()) throw new Error(`Invalid CNY amount: ${input}`);
  return { decimal, leadingZeros: parsed.leadingZeros };
}

function fixedCny(value: Decimal): CnyAmount {
  return value.isZero() ? '0.00' : value.toFixed(2);
}

function fenDecimal(value: string): Decimal {
  if (typeof value !== 'string' || !FEN_PATTERN.test(value.trim())) {
    throw new Error(`Fen amount must be an integer string: ${value}`);
  }
  return new CnyDecimal(value.trim());
}

/** Parse and canonicalize a CNY string. Extra fractional digits are rejected, never rounded. */
export function parseCny(input: string): ParsedCny {
  const { decimal, leadingZeros } = decimalFor(input);
  const amount = fixedCny(decimal);
  // toFixed would be a rounding operation if the grammar regressed; keep this guard explicit.
  if (!decimal.equals(new CnyDecimal(amount))) throw new Error(`CNY amount requires rounding: ${input}`);
  return { amount, leadingZeros };
}

export function canonicalCny(input: CnyAmount): CnyAmount {
  return parseCny(input).amount;
}

export function sumCny(values: readonly CnyAmount[]): CnyAmount {
  let total = new CnyDecimal(0);
  for (const value of values) total = total.plus(decimalFor(value).decimal);
  return fixedCny(total);
}

export function subtractCny(left: CnyAmount, right: CnyAmount): CnyAmount {
  return fixedCny(decimalFor(left).decimal.minus(decimalFor(right).decimal));
}

export function compareCny(left: CnyAmount, right: CnyAmount): -1 | 0 | 1 {
  const compared = decimalFor(left).decimal.comparedTo(decimalFor(right).decimal);
  if (compared < 0) return -1;
  if (compared > 0) return 1;
  return 0;
}

/** Convert CNY to an integer fen string without Number or floating-point arithmetic. */
export function cnyToFen(value: CnyAmount): FenAmount {
  const decimal = decimalFor(value).decimal;
  const fen = decimal.times(100);
  if (!fen.isInteger()) throw new Error(`CNY amount has a fractional fen: ${value}`);
  return fen.toFixed(0);
}

export function fenToCny(value: FenAmount): CnyAmount {
  return fixedCny(fenDecimal(value).div(100));
}

export function sumFen(values: readonly FenAmount[]): FenAmount {
  let total = new CnyDecimal(0);
  for (const value of values) total = total.plus(fenDecimal(value));
  return total.toFixed(0);
}

export function checkCnyConservation(left: readonly CnyAmount[], right: readonly CnyAmount[]): CnyConservation {
  const leftTotal = sumCny(left);
  const rightTotal = sumCny(right);
  const difference = subtractCny(leftTotal, rightTotal);
  return { leftTotal, rightTotal, difference, conserved: difference === '0.00' || difference === '-0.00' };
}
