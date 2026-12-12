import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { newQuickJSWASMModule, Scope } from 'quickjs-emscripten';
import { describe, expect, it } from 'vitest';
import { runInput } from './tax/fixtures';

const root = path.dirname(fileURLToPath(new URL('../package.json', import.meta.url)));

describe('built QuickJS merged tax engine inside finance-cn', () => {
  it('runs tax-run and blocks mixing tax checkpoint into finance operations', async () => {
    const code = await fs.readFile(path.join(root, 'dist/engine.js'), 'utf8');
    const quickJS = await newQuickJSWASMModule();
    const runtime = quickJS.newRuntime();
    runtime.setMemoryLimit(96 * 1024 * 1024);
    runtime.setMaxStackSize(1024 * 1024);
    const context = runtime.newContext();
    const evaluate = (input: unknown, checkpoint?: unknown) => {
      const result = context.evalCode(
        `JSON.stringify(globalThis.run(JSON.parse(${JSON.stringify(JSON.stringify(input))}), ${checkpoint === undefined ? 'undefined' : `JSON.parse(${JSON.stringify(JSON.stringify(checkpoint))})`}))`,
        'finance-cn-tax-artifact.js',
        { type: 'global' },
      );
      return JSON.parse(context.getString(context.unwrapResult(result)));
    };
    try {
      Scope.withScope((scope) => {
        scope.manage(context.unwrapResult(context.evalCode(code, 'finance-cn-engine.js', { type: 'global' })));
        const input = { ...runInput(), action: 'tax-run' };
        const response = evaluate(input);
        expect(response.checkpoint.taxEngine).toBe(true);
        expect(response.output.result.calculation.vat.outputTax).toBe('10.00');
        expect(() => evaluate({
          operation: 'review',
          requestId: input.requestId,
          revision: 1,
          review: { reviewer: 'tester', reviewedAt: 1, decisions: [] },
        }, response.checkpoint)).toThrow(/税务检查点只能用于税务相关操作/);
      });
    } finally {
      context.dispose();
      runtime.dispose();
    }
  });
});
