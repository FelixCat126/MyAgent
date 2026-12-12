import Decimal from 'decimal.js';

export function toDecimal(v: number | undefined): Decimal {
  return new Decimal(v ?? 0);
}

export function formatCny(v: Decimal): string {
  return v.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}
