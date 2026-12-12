import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { newQuickJSWASMModule, Scope } from 'quickjs-emscripten';
import { describe, expect, it } from 'vitest';
import { financeRunInput } from './fixtures';

const root = path.dirname(fileURLToPath(new URL('../package.json', import.meta.url)));

describe('built QuickJS entry', () => {
  it('executes globalThis.run synchronously with bundled Decimal and no module loader', async () => {
    const code = await fs.readFile(path.join(root, 'dist/engine.js'), 'utf8');
    expect(code).not.toMatch(/\brequire\s*\(/);
    const quickJS = await newQuickJSWASMModule();
    const runtime = quickJS.newRuntime();
    runtime.setMemoryLimit(64 * 1024 * 1024);
    runtime.setMaxStackSize(1024 * 1024);
    const context = runtime.newContext();
    try {
      const result = Scope.withScope((scope) => {
        scope.manage(context.unwrapResult(context.evalCode(code, 'finance-cn-engine.js', { type: 'global' })));
        const inputJson = JSON.stringify(JSON.stringify(financeRunInput()));
        const evaluation = context.evalCode(
          `JSON.stringify(globalThis.run(JSON.parse(${inputJson}), undefined))`,
          'finance-cn-smoke.js',
          { type: 'global' },
        );
        const handle = scope.manage(context.unwrapResult(evaluation));
        return context.getString(handle);
      });
      const output = JSON.parse(result);
      expect(output.output.result.reconciliation.summary.matchedAmount).toBe('60.00');
      const sheets = output.output.result.report.workbook.sheets;
      expect(sheets).toHaveLength(12);
      expect(sheets.every((sheet: { rows: unknown[][] }) => sheet.rows.length > 0)).toBe(true);
      expect(sheets.find((sheet: { name: string }) => sheet.name === '期间外记录').rows).toEqual([['无记录/not-provided', '—', '—', '—', '—', '—']]);
      expect(sheets.find((sheet: { name: string }) => sheet.name === '未决处理链').rows).toEqual([
        ['工作表：未决处理链（续表标识）', ...Array(23).fill('—')],
        ['无记录/not-provided', ...Array(23).fill('—')],
      ]);
      expect(sheets.find((sheet: { name: string }) => sheet.name === '匹配组').rows[0]).toEqual(['工作表：匹配组（续表标识）', ...Array(12).fill('—')]);
      expect(output.checkpoint.revision).toBe(1);
      expect(runtime.hasPendingJob()).toBe(false);
    } finally {
      context.dispose();
      runtime.dispose();
    }
  }, 30_000);
});
