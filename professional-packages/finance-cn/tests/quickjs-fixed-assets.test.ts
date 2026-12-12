import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { newQuickJSWASMModule, Scope } from 'quickjs-emscripten';
import { describe, expect, it } from 'vitest';
import { financeEvidence, financeFixedCloseRunInput, financeRunInput } from './fixtures';

const root = path.dirname(fileURLToPath(new URL('../package.json', import.meta.url)));

async function withQuickJS(runTest: (evaluate: (input: unknown, checkpoint?: unknown) => any) => void) {
  const code = await fs.readFile(path.join(root, 'dist/engine.js'), 'utf8');
  const quickJS = await newQuickJSWASMModule();
  const runtime = quickJS.newRuntime();
  runtime.setMemoryLimit(128 * 1024 * 1024);
  runtime.setMaxStackSize(1024 * 1024);
  const context = runtime.newContext();
  const evaluate = (input: unknown, checkpoint?: unknown) => {
    const evaluation = context.evalCode(
      `JSON.stringify(globalThis.run(JSON.parse(${JSON.stringify(JSON.stringify(input))}), ${checkpoint === undefined ? 'undefined' : `JSON.parse(${JSON.stringify(JSON.stringify(checkpoint))})`}))`,
      'finance-cn-fixed-artifact-test.js', { type: 'global' },
    );
    return JSON.parse(context.getString(context.unwrapResult(evaluation)));
  };
  try {
    Scope.withScope((scope) => {
      scope.manage(context.unwrapResult(context.evalCode(code, 'finance-cn-engine.js', { type: 'global' })));
      runTest(evaluate);
      expect(runtime.hasPendingJob()).toBe(false);
    });
  } finally {
    context.dispose();
    runtime.dispose();
  }
}

describe('built QuickJS fixed assets and structured pending evidence', () => {
  it('runs fixed asset depreciation/disposal/ledger reconciliation from the bundled artifact', async () => {
    await withQuickJS((evaluate) => {
      const run = evaluate(financeFixedCloseRunInput());
      const close = run.output.result.accountingClose;
      expect(close.conserved).toBe(true);
      expect(close.fixedAssets.totals).toMatchObject({ currentPeriodDepreciation: '10.00', closingCost: '1260.00', closingAccumulatedDepreciation: '170.00', closingNetBookValue: '1090.00', disposalModelDifference: '-20.00' });
      expect(close.fixedAssets.accountReconciliations.every((row: { conserved: boolean }) => row.conserved)).toBe(true);
      expect(run.output.result.report.workbook.sheets.map((sheet: { name: string }) => sheet.name)).toEqual(expect.arrayContaining(['固定资产折旧处置', '固定资产总账勾稽']));
      const aging = run.output.result.report.workbook.sheets.find((sheet: { name: string }) => sheet.name === '账龄汇总');
      expect(aging.stringAmountColumns).toEqual(expect.arrayContaining([1, 2, 3, 4, 5, 6]));
      expect(run.output.result.report.workbook.sheets.find((sheet: { name: string }) => sheet.name === '固定资产折旧处置').rows[0]).toEqual(['工作表：固定资产折旧处置（续表标识）', ...Array(23).fill('—')]);
      const sensitive = evaluate({
        operation: 'deliver', requestId: run.output.result.requestId, revision: 1, action: 'deliver-sensitive-results',
        delivery: { generationId: 'quickjs-fixed-sensitive', mode: 'draft', scope: 'sensitive-detail', sensitiveAuthorization: { detailGranted: true, scopeGranted: true } },
      }, run.checkpoint);
      const review = sensitive.output.delivery.workbook.sheets.find((sheet: { name: string }) => sheet.name === '复核状态');
      expect(review.stringAmountColumns).toContain(1);
      expect(review.rows.some((row: unknown[]) => row[2] === 'ledger-unattached')).toBe(true);
      const draft = evaluate({
        operation: 'deliver', requestId: run.output.result.requestId, revision: 1,
        delivery: { generationId: 'quickjs-fixed-redacted', mode: 'draft', scope: 'redacted-summary' },
      }, sensitive.checkpoint);
      expect(JSON.stringify(draft.output.delivery)).not.toContain('FA-1');
      expect(draft.output.delivery.workbook.sheets[0].rows).toContainEqual(['固定资产卡片数', 1]);
    });
  }, 30_000);

  it('replays real structured clearing evidence and rejects historical reuse in QuickJS', async () => {
    await withQuickJS((evaluate) => {
      const first = evaluate(financeRunInput());
      const closing = first.output.result.reconciliation.closingItems.find((item: { recordId: string }) => item.recordId === 'I2');
      const action = {
        id: 'QUICKJS-CLEAR-I2', closingItemId: closing.id, kind: 'write-off', amount: '9.99', pendingReason: 'missing-evidence',
        ownerId: 'QUICKJS-OWNER', dueOn: '2026-02-05', actionOn: '2026-01-31', note: 'TEST-ONLY QuickJS 结构化核销证据',
        reviewer: 'QUICKJS-REVIEWER', reviewedAt: '2026-01-31T12:00:00Z',
        source: { sourceId: 'invoice-source', sheet: '发票', cell: 'A3', address: '发票!A3', field: 'id' },
        evidence: financeEvidence('invoice-source', 'EVID-I2-PRIMARY', 'REF-I2-PRIMARY', '9.99', 'credit'),
      };
      const cleared = evaluate({ operation: 'revise', requestId: 'quickjs-evidence-v2', revision: 2, pendingActions: [action] }, first.checkpoint);
      expect(cleared.output.result.reconciliation.pendingResolution.clearedAmount).toBe('9.99');
      expect(cleared.output.result.reconciliation.pendingResolution.actions[0].evidence.fieldSources.amount.address).toBe('发票!H3');
      expect(() => evaluate({
        operation: 'revise', requestId: 'quickjs-evidence-reuse-v3', revision: 3,
        pendingActions: [{ ...action, id: 'QUICKJS-REUSE-I2' }],
      }, cleared.checkpoint)).toThrow();
      expect(cleared.output.result.reconciliation.pendingResolution.remainingAmount).toBe('4040.00');
    });
  }, 30_000);
});
