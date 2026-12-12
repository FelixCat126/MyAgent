import { describe, expect, it } from 'vitest';
import {
  canonicalCny,
  checkCnyConservation,
  cnyToFen,
  compareCny,
  fenToCny,
  parseCny,
  subtractCny,
  sumCny,
  sumFen,
} from '../src/money';

describe('financeCn money', () => {
  it('calculates 0.1 + 0.2 exactly without binary floating point', () => {
    expect(sumCny(['0.1', '0.2'])).toBe('0.30');
    expect(subtractCny('0.30', '0.10')).toBe('0.20');
    expect(compareCny('0.30', '0.3')).toBe(0);
  });

  it('retains large-number precision beyond Number.MAX_SAFE_INTEGER', () => {
    expect(sumCny(['999999999999999999999999.99', '0.01'])).toBe('1000000000000000000000000.00');
    expect(cnyToFen('999999999999999999999999.99')).toBe('99999999999999999999999999');
  });

  it('sums 1000 individual fen as an integer string', () => {
    const oneThousandFen = Array.from({ length: 1000 }, () => '1');
    expect(sumFen(oneThousandFen)).toBe('1000');
    expect(fenToCny(sumFen(oneThousandFen))).toBe('10.00');
    expect(cnyToFen('10.00')).toBe('1000');
  });

  it('does not treat 3999.99 and 4000 as a tolerance match', () => {
    expect(compareCny('3999.99', '4000')).toBe(-1);
    expect(checkCnyConservation(['3999.99'], ['4000.00'])).toEqual({
      leftTotal: '3999.99', rightTotal: '4000.00', difference: '-0.01', conserved: false,
    });
  });

  it('canonicalizes two decimals and explicitly flags leading zeroes', () => {
    expect(parseCny(' ￥0001234.5 元')).toEqual({ amount: '1234.50', leadingZeros: true });
    expect(parseCny('0.05')).toEqual({ amount: '0.05', leadingZeros: false });
    expect(canonicalCny('1,234.00')).toBe('1234.00');
    expect(canonicalCny('-0')).toBe('0.00');
  });

  it('rejects rounding, malformed grouping and non-string amounts', () => {
    expect(() => parseCny('1.001')).toThrow(/at most two decimal places/);
    expect(() => parseCny('12,34.00')).toThrow(/valid grouping/);
    expect(() => parseCny('1e3')).toThrow();
    expect(() => canonicalCny(0.1 as unknown as string)).toThrow(/must be a string/);
  });

  it('checks signed conservation with exact totals', () => {
    expect(checkCnyConservation(['0.10', '0.20'], ['0.30'])).toEqual({
      leftTotal: '0.30', rightTotal: '0.30', difference: '0.00', conserved: true,
    });
  });
});
