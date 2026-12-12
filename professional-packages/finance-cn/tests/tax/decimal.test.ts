import { describe, expect, it } from 'vitest';
import {
  add, canonicalDecimal, compare, decimalValue, divide, max, min, multiply, quantize, subtract, sum,
} from '../../src/tax/decimal';

describe('tax-cn Decimal arithmetic', () => {
  it('normalizes grouped and accounting values without binary floating point', () => {
    expect(canonicalDecimal('1,234.5000')).toBe('1234.5');
    expect(canonicalDecimal('(100.00)')).toBe('-100');
    expect(multiply('999999999999999999999.99', '0.10')).toBe('99999999999999999999.999');
    expect(add('0.1', '0.2')).toBe('0.3');
    expect(subtract('1.00', '0.01')).toBe('0.99');
    expect(sum(['0.1', '0.2', '0.3'])).toBe('0.6');
  });

  it('quantizes only at the explicit boundary and honors the requested mode', () => {
    expect(quantize('1.005', 2, 'ROUND_HALF_UP')).toBe('1.01');
    expect(quantize('1.005', 2, 'ROUND_HALF_EVEN')).toBe('1.00');
    expect(quantize('1.015', 2, 'ROUND_HALF_EVEN')).toBe('1.02');
    expect(quantize('-1.005', 2, 'ROUND_HALF_UP')).toBe('-1.01');
    expect(quantize('1.009', 2, 'ROUND_DOWN')).toBe('1.00');
    expect(quantize('1.001', 2, 'ROUND_UP')).toBe('1.01');
  });

  it('requires an explicit division scale and rejects zero divisors and malformed values', () => {
    expect(divide('1.00', '3', 12, 'ROUND_HALF_UP')).toBe('0.333333333333');
    expect(quantize(divide('1.00', '3', 12, 'ROUND_HALF_UP'), 2, 'ROUND_HALF_UP')).toBe('0.33');
    expect(() => divide('1', '0', 2, 'ROUND_HALF_UP')).toThrow('zero');
    expect(() => decimalValue('not-a-number')).toThrow();
    expect(() => decimalValue('1e3')).toThrow();
  });

  it('compares without losing large-number precision', () => {
    expect(compare('99999999999999999999.99', '99999999999999999999.98')).toBe(1);
    expect(min(['10', '2', '5'])).toBe('2');
    expect(max('-10', '-2')).toBe('-2');
  });
});
