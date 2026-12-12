import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { newQuickJSWASMModule } from 'quickjs-emscripten';
import { describe, expect, it } from 'vitest';
import type { FinanceEngineCheckpoint, FinanceEngineInput } from '../src/engine-types';
import {
  financeAddedLedgerSource,
  financeChangedSource,
  financeRunInput,
  financeSourceRevisionInput,
} from './fixtures';

const root = path.dirname(fileURLToPath(new URL('../package.json', import.meta.url)));

describe('built QuickJS source revisions', () => {
  it('adds and replaces host previews and rejects stale or forged hash bindings', async () => {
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
          'finance-cn-source-revision.js',
          { type: 'global' },
        );
        const handle = context.unwrapResult(evaluation);
        try {
          return JSON.parse(context.getString(handle)) as ReturnType<typeof import('../src/engine').runFinanceEngine>;
        } finally {
          handle.dispose();
        }
      };

      const first = invoke(financeRunInput());
      const addedInput = financeSourceRevisionInput(first.checkpoint, [
        { operation: 'add', source: financeAddedLedgerSource() },
      ]);
      const added = invoke(addedInput, first.checkpoint);
      expect(added.output.result.revision).toBe(2);
      expect(added.output.result.sources).toHaveLength(4);
      expect(added.output.result.sourceRevisions).toHaveLength(1);

      const invoice = financeChangedSource(added.checkpoint, 'invoice-source', '8'.repeat(64));
      invoice.table!.rows[2]![2]!.value = '13.00';
      const replaced = invoke(financeSourceRevisionInput(added.checkpoint, [
        { operation: 'replace', source: invoice },
      ]), added.checkpoint);
      expect(replaced.output.result.revision).toBe(3);
      expect(replaced.output.result.reconciliation.summary.invoiceTotal).toBe('113.00');
      expect(replaced.output.result.sourceRevisions.map((item) => item.operation)).toEqual(['add', 'replace']);
      expect(replaced.output.result.report.workbook.sheets.find((sheet) => sheet.name === '来源修订链')?.rows).toHaveLength(2);
      expect(first.output.result.reconciliation.summary.invoiceTotal).toBe('109.99');

      const missing = financeSourceRevisionInput(first.checkpoint, [
        { operation: 'replace', source: financeChangedSource(first.checkpoint, 'invoice-source', '7'.repeat(64)) },
      ]);
      delete missing.sourceRevisions![0].expectedPreviousSha256;
      expect(() => invoke(missing, first.checkpoint)).toThrow(/expectedPreviousSha256/);
      const wrong = financeSourceRevisionInput(first.checkpoint, [
        { operation: 'replace', source: financeChangedSource(first.checkpoint, 'invoice-source', '7'.repeat(64)) },
      ]);
      wrong.sourceRevisions![0].expectedPreviousSha256 = '0'.repeat(64);
      expect(() => invoke(wrong, first.checkpoint)).toThrow(/冻结来源不一致/);
      const forged = financeSourceRevisionInput(first.checkpoint, [
        { operation: 'replace', source: financeChangedSource(first.checkpoint, 'invoice-source', '7'.repeat(64)) },
      ]);
      forged.sourceRevisions![0].newSha256 = '6'.repeat(64);
      expect(() => invoke(forged, first.checkpoint)).toThrow(/newSha256.*provenance/);
      expect(runtime.hasPendingJob()).toBe(false);
    } finally {
      context.dispose();
      runtime.dispose();
    }
  }, 30_000);
});
