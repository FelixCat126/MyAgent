import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { newQuickJSWASMModule } from 'quickjs-emscripten';
import { describe, expect, it } from 'vitest';
import type { FinanceEngineCheckpoint, FinanceEngineInput } from '../src/engine-types';
import {
  financeChangedSource,
  financePriorPeriodCloseRunInput,
  financeSourceRevisionInput,
} from './fixtures';

const root = path.dirname(fileURLToPath(new URL('../package.json', import.meta.url)));

describe('built QuickJS prior-period comparisons and source replacement', () => {
  it('recomputes comparisons from the replacement preview and rejects stale activity', async () => {
    const code = await fs.readFile(path.join(root, 'dist/engine.js'), 'utf8');
    const quickJS = await newQuickJSWASMModule();
    const runtime = quickJS.newRuntime();
    runtime.setMemoryLimit(96 * 1024 * 1024);
    runtime.setMaxStackSize(1024 * 1024);
    const context = runtime.newContext();
    try {
      context.unwrapResult(context.evalCode(code, 'finance-cn-engine.js', { type: 'global' })).dispose();
      const invoke = (input: FinanceEngineInput, checkpoint?: FinanceEngineCheckpoint) => {
        const inputJson = JSON.stringify(JSON.stringify(input));
        const checkpointJson = checkpoint === undefined ? 'undefined' : `JSON.parse(${JSON.stringify(JSON.stringify(checkpoint))})`;
        const evaluation = context.evalCode(
          `JSON.stringify(globalThis.run(JSON.parse(${inputJson}), ${checkpointJson}))`,
          'finance-cn-prior-period-revision.js', { type: 'global' },
        );
        const handle = context.unwrapResult(evaluation);
        try {
          return JSON.parse(context.getString(handle)) as ReturnType<typeof import('../src/engine').runFinanceEngine>;
        } finally {
          handle.dispose();
        }
      };

      const first = invoke(financePriorPeriodCloseRunInput());
      expect(first.output.result.accountingClose?.comparison).toMatchObject({ kind: 'year-over-year', status: 'available' });
      expect(first.output.result.accountingClose?.incomeStatementStatement?.lines.find((line) => line.item === 'net-profit')?.comparison)
        .toMatchObject({ prior: '300.00', delta: '-130.00', rate: '-0.433333' });
      const source = financeChangedSource(first.checkpoint, 'PRIOR-INCOME', 'd'.repeat(64));
      source.table!.rows[1]![1]!.value = '1100.00';
      const replacement = financeSourceRevisionInput(first.checkpoint, [{ operation: 'replace', source }]);
      replacement.priorPeriodActivity = structuredClone(first.checkpoint.priorPeriodActivity);
      replacement.priorPeriodActivity!.incomeItems[0]!.amount = '1100.00';
      const revised = invoke(replacement, first.checkpoint);
      expect(revised.output.result.accountingClose?.incomeStatementStatement?.lines.find((line) => line.item === 'net-profit')?.comparison)
        .toMatchObject({ prior: '400.00', delta: '-230.00', rate: '-0.575000' });
      expect(revised.output.result.resultFingerprint).not.toBe(first.output.result.resultFingerprint);

      const missing = structuredClone(replacement);
      delete missing.priorPeriodActivity;
      expect(() => invoke(missing, first.checkpoint)).toThrow(/priorPeriodActivity|比较期/);
      const stale = structuredClone(replacement);
      stale.priorPeriodActivity!.incomeItems[0]!.amount = '1000.00';
      expect(() => invoke(stale, first.checkpoint)).toThrow(/金额或单元格来源不一致/);
      expect(runtime.hasPendingJob()).toBe(false);
    } finally {
      context.dispose();
      runtime.dispose();
    }
  }, 30_000);
});
