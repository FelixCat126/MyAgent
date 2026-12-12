export interface DecimalValue {
  numerator: bigint;
  denominator: bigint;
}

const DECIMAL_PATTERN = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;

function pow10(exponent: number): bigint {
  if (!Number.isSafeInteger(exponent) || exponent < 0 || exponent > 100) throw new Error('十进制精度超出确定性计算上限');
  return 10n ** BigInt(exponent);
}

/** Parse without binary floating point. The returned denominator is always positive. */
export function parseDecimal(raw: string): DecimalValue {
  const value = raw.replace(/[,，\s]/g, '');
  if (!DECIMAL_PATTERN.test(value)) throw new Error(`无效十进制数：${raw}`);
  const [coefficient, exponentText = '0'] = value.toLowerCase().split('e');
  const exponent = Number(exponentText);
  if (!Number.isSafeInteger(exponent) || Math.abs(exponent) > 100) throw new Error('十进制指数超出确定性计算上限');
  const negative = coefficient.startsWith('-');
  const unsigned = coefficient.replace(/^[+-]/, '');
  const [whole = '', fraction = ''] = unsigned.split('.');
  const digits = `${whole}${fraction}` || '0';
  let numerator = BigInt(digits) * (negative ? -1n : 1n);
  let denominator = pow10(fraction.length);
  if (exponent > 0) numerator *= pow10(exponent);
  if (exponent < 0) denominator *= pow10(-exponent);
  return { numerator, denominator };
}

export const ZERO_DECIMAL: DecimalValue = { numerator: 0n, denominator: 1n };

export function addDecimal(left: DecimalValue, right: DecimalValue): DecimalValue {
  return {
    numerator: left.numerator * right.denominator + right.numerator * left.denominator,
    denominator: left.denominator * right.denominator,
  };
}

export function multiplyDecimal(left: DecimalValue, right: DecimalValue): DecimalValue {
  return { numerator: left.numerator * right.numerator, denominator: left.denominator * right.denominator };
}

export function divideDecimal(left: DecimalValue, right: DecimalValue): DecimalValue {
  if (right.numerator === 0n) throw new Error('除数不能为零');
  const numerator = left.numerator * right.denominator;
  const denominator = left.denominator * right.numerator;
  return denominator < 0n ? { numerator: -numerator, denominator: -denominator } : { numerator, denominator };
}

export function isNegativeDecimal(value: DecimalValue): boolean {
  return value.numerator < 0n;
}

export function compareDecimal(left: DecimalValue, right: DecimalValue): number {
  const difference = left.numerator * right.denominator - right.numerator * left.denominator;
  return difference < 0n ? -1 : difference > 0n ? 1 : 0;
}

export function decimalFromInteger(value: number | bigint): DecimalValue {
  return { numerator: BigInt(value), denominator: 1n };
}

export function decimalToFixed(value: DecimalValue, fractionDigits = 2): string {
  if (!Number.isSafeInteger(fractionDigits) || fractionDigits < 0 || fractionDigits > 20) throw new Error('输出小数位无效');
  const scale = pow10(fractionDigits);
  const negative = value.numerator < 0n;
  const numerator = negative ? -value.numerator : value.numerator;
  const denominator = value.denominator;
  // Round half away from zero, matching Decimal#toFixed's default ROUND_HALF_UP.
  const rounded = (numerator * scale * 2n + denominator) / (denominator * 2n);
  const whole = rounded / scale;
  const fraction = rounded % scale;
  const sign = negative && rounded !== 0n ? '-' : '';
  return fractionDigits === 0
    ? `${sign}${whole}`
    : `${sign}${whole}.${String(fraction).padStart(fractionDigits, '0')}`;
}

export function decimalToString(value: DecimalValue): string {
  const negative = value.numerator < 0n;
  let numerator = negative ? -value.numerator : value.numerator;
  let denominator = value.denominator;
  while (numerator !== 0n && numerator % 10n === 0n && denominator % 10n === 0n) {
    numerator /= 10n;
    denominator /= 10n;
  }
  if (denominator === 1n) return `${negative ? '-' : ''}${numerator}`;
  let digits = 0;
  for (let remainder = denominator; remainder > 1n && remainder % 10n === 0n; remainder /= 10n) digits += 1;
  if (10n ** BigInt(digits) !== denominator) {
    // Values used by this package are decimal fractions. Preserve a non-terminating
    // rational with a bounded representation rather than implying exactness.
    return decimalToFixed(value, 20).replace(/(?:\.0+|(\.\d*?[1-9])0+)$/, '$1');
  }
  const scaled = numerator * 10n ** BigInt(digits) / denominator;
  const text = String(scaled).padStart(digits + 1, '0');
  const whole = text.slice(0, -digits) || '0';
  const fraction = text.slice(-digits).replace(/0+$/, '');
  return `${negative ? '-' : ''}${whole}${fraction ? `.${fraction}` : ''}`;
}

export function normalizedDecimal(raw: string): DecimalValue | undefined {
  try {
    return parseDecimal(raw);
  } catch {
    return undefined;
  }
}
