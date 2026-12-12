import { describe, expect, it } from 'vitest';
import { runFinanceEngine } from '../src/engine';
import {
  financeChangedSource,
  financePriorPeriodCloseRunInput,
  financeSourceRevisionInput,
} from './fixtures';

function priorReplacement() {
  const first = runFinanceEngine(financePriorPeriodCloseRunInput());
  const source = financeChangedSource(first.checkpoint, 'PRIOR-INCOME', 'c'.repeat(64));
  source.table!.rows[1]![1]!.value = '1100.00';
  const input = financeSourceRevisionInput(first.checkpoint, [{ operation: 'replace', source }]);
  input.priorPeriodActivity = structuredClone(first.checkpoint.priorPeriodActivity);
  input.priorPeriodActivity!.incomeItems[0]!.amount = '1100.00';
  return { first, input };
}

describe('prior-period source revisions recompute every comparison from the new preview', () => {
  it('replaces the comparison source and activity together, changes comparisons and invalidates the old fingerprint', () => {
    const { first, input } = priorReplacement();
    expect(first.output.result.accountingClose?.incomeStatementStatement?.lines.find((line) => line.item === 'net-profit')?.comparison)
      .toMatchObject({ prior: '300.00', delta: '-130.00', rate: '-0.433333' });
    const revised = runFinanceEngine(input, first.checkpoint);
    expect(revised.output.result.revision).toBe(2);
    expect(revised.output.result.sourceRevisions).toHaveLength(1);
    expect(revised.output.result.accountingClose?.incomeStatementStatement?.lines.find((line) => line.item === 'net-profit')?.comparison)
      .toMatchObject({ prior: '400.00', delta: '-230.00', rate: '-0.575000' });
    expect(revised.output.result.resultFingerprint).not.toBe(first.output.result.resultFingerprint);
    expect(first.output.result.accountingClose?.incomeStatementStatement?.lines.find((line) => line.item === 'net-profit')?.comparison?.prior).toBe('300.00');
  });

  it('requires updated activity and exact table amount/cell agreement for comparison replacements', () => {
    const { first, input } = priorReplacement();
    const missing = structuredClone(input);
    delete missing.priorPeriodActivity;
    expect(() => runFinanceEngine(missing, first.checkpoint)).toThrow(/priorPeriodActivity|比较期/);

    const mismatched = structuredClone(input);
    mismatched.priorPeriodActivity!.incomeItems[0]!.amount = '1000.00';
    expect(() => runFinanceEngine(mismatched, first.checkpoint)).toThrow(/金额或单元格来源不一致/);

    const initial = financePriorPeriodCloseRunInput();
    initial.sources.find((source) => source.id === 'PRIOR-INCOME')!.table!.rows[1]![1]!.value = '1001.00';
    expect(() => runFinanceEngine(initial)).toThrow(/金额或单元格来源不一致/);
  });
});
