import {
  abs,
  add,
  canonicalDecimal,
  compare,
  decimalFromInteger,
  decimalText,
  decimalUnit,
  decimalValue,
  divide,
  multiply,
  quantize,
  subtract,
  sum,
} from './decimal';
import { compareText } from './normalize';
import type { RoundingComponent, TaxRoundingPolicy } from './types';

export interface AllocationEntry {
  id: string;
  rawAmount: string;
  lineAmount: string;
}

export interface AllocationResult {
  values: Map<string, string>;
  residualByLine: Map<string, string>;
  scaledByLine: Map<string, string>;
  residual: string;
}

/** Allocate a Decimal residual in integer summary units; input order cannot affect the result. */
export function allocateResidual(
  entries: readonly AllocationEntry[],
  target: string,
  policy: TaxRoundingPolicy,
): AllocationResult {
  const scaledByLine = new Map<string, string>();
  const values = new Map<string, string>();
  const residualByLine = new Map<string, string>();
  const ordered = [...entries].sort((left, right) => compare(abs(right.rawAmount), abs(left.rawAmount)) || compareText(left.id, right.id));
  for (const entry of entries) scaledByLine.set(entry.id, quantize(entry.lineAmount, policy.summaryScale, policy.summaryMode));
  const scaledTotal = sum([...scaledByLine.values()]);
  const residual = quantize(subtract(target, scaledTotal), policy.summaryScale, policy.summaryMode);
  const unit = decimalUnit(policy.summaryScale);
  const absoluteUnits = divide(abs(residual), unit, 0, 'ROUND_DOWN');
  if (compare(multiply(absoluteUnits, unit), abs(residual)) !== 0) throw new Error('尾差不能表示为汇总最小单位的整数倍');
  const count = decimalFromInteger(entries.length);
  const baseUnits = entries.length ? divide(absoluteUnits, decimalText(count), 0, 'ROUND_DOWN') : '0';
  const remainderUnits = entries.length ? subtract(absoluteUnits, multiply(baseUnits, decimalText(count))) : '0';
  const sign = compare(residual, '0') < 0 ? '-1' : '1';
  for (let index = 0; index < ordered.length; index += 1) {
    const entry = ordered[index]!;
    const extra = decimalFromInteger(index).lessThan(decimalValue(remainderUnits)) ? unit : '0';
    const adjustment = entries.length
      ? quantize(multiply(sign, add(multiply(baseUnits, unit), extra)), policy.summaryScale, policy.summaryMode)
      : quantize('0', policy.summaryScale, policy.summaryMode);
    values.set(entry.id, quantize(add(scaledByLine.get(entry.id) ?? '0', adjustment), policy.summaryScale, policy.summaryMode));
    residualByLine.set(entry.id, adjustment);
  }
  return { values, residualByLine, scaledByLine, residual };
}

export function roundingComponent(
  component: string,
  raw: string,
  line: string,
  scaled: string,
  summary: string,
  policy: TaxRoundingPolicy,
  lineScale = policy.lineScale,
): RoundingComponent {
  const lineAtScale = quantize(line, lineScale, policy.lineMode);
  const scaledAtSummary = quantize(scaled, policy.summaryScale, policy.summaryMode);
  const summaryAtSummary = quantize(summary, policy.summaryScale, policy.summaryMode);
  const independentlyRoundedRawTotal = quantize(raw, policy.summaryScale, policy.summaryMode);
  const scaleAdjustment = quantize(subtract(scaledAtSummary, lineAtScale), policy.summaryScale, policy.summaryMode);
  const residualAdjustment = quantize(subtract(summaryAtSummary, scaledAtSummary), policy.summaryScale, policy.summaryMode);
  const reconstructed = quantize(add(add(lineAtScale, scaleAdjustment), residualAdjustment), policy.summaryScale, policy.summaryMode);
  return {
    component,
    unroundedTotal: canonicalDecimal(raw),
    lineTotal: lineAtScale,
    scaledLineTotal: scaledAtSummary,
    summaryTotal: summaryAtSummary,
    scaleAdjustment,
    residualAdjustment,
    independentlyRoundedRawTotal,
    derivedDifference: quantize(subtract(summaryAtSummary, independentlyRoundedRawTotal), policy.summaryScale, policy.summaryMode),
    conserved: compare(reconstructed, summaryAtSummary) === 0,
  };
}
