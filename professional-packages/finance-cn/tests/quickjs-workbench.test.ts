import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { newQuickJSWASMModule, Scope } from 'quickjs-emscripten';
import { describe, expect, it } from 'vitest';

const root = path.dirname(fileURLToPath(new URL('../package.json', import.meta.url)));

describe('built QuickJS 独立财管工作台', () => {
  it('无月结来源或 checkpoint 即可反求、计算敏感性并导出真实计划', async () => {
    const code = await fs.readFile(path.join(root, 'dist/engine.js'), 'utf8');
    const quickJS = await newQuickJSWASMModule();
    const runtime = quickJS.newRuntime();
    runtime.setMemoryLimit(96 * 1024 * 1024);
    runtime.setMaxStackSize(1024 * 1024);
    const context = runtime.newContext();
    try {
      Scope.withScope((scope) => {
        scope.manage(context.unwrapResult(context.evalCode(code, 'finance-cn-workbench-engine.js', { type: 'global' })));
        const input = {
          operation: 'run', action: 'run-financial-workbench', requestId: 'quickjs-workbench', revision: 1,
          workbench: {
            calculator: 'investment',
            input: { discountRate: '0.1', cashflows: ['-1000', '500', '600'] },
            solve: { output: 'investment.npv', target: '0', parameter: 'investment.discountRate' },
            sensitivity: { parameter: 'investment.discountRate', values: ['0.05', '0.1', '0.2'] },
          },
        };
        const evaluated = context.evalCode(
          `JSON.stringify(globalThis.run(JSON.parse(${JSON.stringify(JSON.stringify(input))}), undefined))`,
          'finance-cn-workbench.js', { type: 'global' },
        );
        const result = JSON.parse(context.getString(context.unwrapResult(evaluated)));
        expect(result).not.toHaveProperty('checkpoint');
        expect(result.output).not.toHaveProperty('result');
        expect(result.output.workbench.requestId).toBe('quickjs-workbench');
        expect(result.output.workbench.solve.status).toBe('solved');
        expect(result.output.workbench.solve.verifiedValue).toBe('0');
        expect(result.output.workbench.sensitivityRows).toHaveLength(3);
        expect(result.output.workbench.sensitivityRows[1]).toMatchObject({ value: '-49.59', delta: '0' });
        expect(result.output.document.name).toBe('财管工作台计算底稿.docx');
        expect(result.output.pdf.name).toBe('财管工作台计算底稿.pdf');
        expect(result.output.workbook.sheets.map((sheet: { name: string }) => sheet.name)).toContain('公式追溯');
        const leverageCases = [
          {
            target: '1.666667', fixedOperatingCosts: '0', expected: { status: 'solved', value: '500.0003', verifiedValue: '1.6666665', residual: '-0.0000005', verification: 'rounded-residual' },
          },
          {
            target: '1', fixedOperatingCosts: '0', expected: { status: 'non-unique', value: null, verifiedValue: null },
          },
          {
            target: '1', fixedOperatingCosts: '500', expected: { status: 'no-root', value: null, verifiedValue: null },
          },
        ];
        for (const testCase of leverageCases) {
          const leverageInput = {
            operation: 'run', action: 'run-financial-workbench', requestId: 'quickjs-leverage', revision: 1,
            workbench: {
              calculator: 'leverage',
              input: { ebit: '1000', fixedOperatingCosts: testCase.fixedOperatingCosts, interestExpense: '100' },
              solve: testCase.expected.status === 'solved'
                ? { output: 'leverage.totalLeverage', target: testCase.target, parameter: 'leverage.fixedOperatingCosts' }
                : { output: 'leverage.operatingLeverage', target: testCase.target, parameter: 'leverage.ebit' },
            },
          };
          const evaluated = context.evalCode(
            `JSON.stringify(globalThis.run(JSON.parse(${JSON.stringify(JSON.stringify(leverageInput))}), undefined))`,
            'finance-cn-leverage-workbench.js', { type: 'global' },
          );
          const leverageResult = JSON.parse(context.getString(context.unwrapResult(evaluated)));
          expect(leverageResult.output.workbench.solve).toMatchObject(testCase.expected);
          expect(leverageResult.output.workbook.sheets.find((sheet: { name: string }) => sheet.name === '反求').rows[0]).toContain(testCase.expected.status);
        }
        expect(runtime.hasPendingJob()).toBe(false);
      });
    } finally {
      context.dispose();
      runtime.dispose();
    }
  }, 60_000);
});
