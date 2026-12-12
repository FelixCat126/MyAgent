export function round4(value: number): number {
  return Math.round((value + Number.EPSILON) * 10000) / 10000;
}

/** Abramowitz & Stegun 7.1.26 erfc approximation for two-sided normal p-value. */
export function twoSidedNormalP(z: number): number {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const poly = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
  return round4(Math.min(1, Math.max(0, poly * Math.exp(-x * x))));
}

export function chiSquarePApprox(chiSq: number, df: number): number {
  if (chiSq <= 0 || df <= 0) return 1;
  if (df === 1) return twoSidedNormalP(Math.sqrt(chiSq));
  const z = (Math.cbrt(chiSq / df) - (1 - 2 / (9 * df))) / Math.sqrt(2 / (9 * df));
  if (z <= 0) return round4(Math.min(1, 0.5 + (1 - twoSidedNormalP(z)) / 2));
  return round4(twoSidedNormalP(z) / 2);
}
