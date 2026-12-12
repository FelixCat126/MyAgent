import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { newQuickJSWASMModule, Scope } from 'quickjs-emscripten';
import { describe, expect, it } from 'vitest';
import { financeCloseRunInput } from './fixtures';

const root = path.dirname(fileURLToPath(new URL('../package.json', import.meta.url)));

describe('built QuickJS 财管计算沙箱', () => {
  it('在真实 QuickJS 沙箱里计算比率、本量利、投资与估值并进入交付工作簿', async () => {
    const code = await fs.readFile(path.join(root, 'dist/engine.js'), 'utf8');
    const quickJS = await newQuickJSWASMModule();
    const runtime = quickJS.newRuntime();
    runtime.setMemoryLimit(96 * 1024 * 1024);
    runtime.setMaxStackSize(1024 * 1024);
    const context = runtime.newContext();
    const evaluate = (input: unknown, checkpoint?: unknown) => {
      const result = context.evalCode(
        `JSON.stringify(globalThis.run(JSON.parse(${JSON.stringify(JSON.stringify(input))}), ${checkpoint === undefined ? 'undefined' : `JSON.parse(${JSON.stringify(JSON.stringify(checkpoint))})`}))`,
        'finance-cn-fm-artifact.js', { type: 'global' },
      );
      return JSON.parse(context.getString(context.unwrapResult(result)));
    };
    try {
      Scope.withScope((scope) => {
        scope.manage(context.unwrapResult(context.evalCode(code, 'finance-cn-engine.js', { type: 'global' })));
        const run = evaluate({
          ...financeCloseRunInput(),
          financialManagement: {
            ratios: true,
            cvp: { unitPrice: '10', unitVariableCost: '6', fixedCosts: '4000', volume: '1500' },
            investment: { discountRate: '0.1', cashflows: ['-1000', '500', '600'] },
            valuation: { stockConstantGrowth: { nextDividend: '2', requiredReturn: '0.12', growthRate: '0.04' } },
          },
        });
        const fm = run.output.result.financialManagement;
        expect(fm).toBeDefined();
        const ratios = fm.ratios;
        const roe = ratios.find((r: { code: string }) => r.code === 'return-on-equity').value;
        const dupont = ratios.find((r: { code: string }) => r.code === 'dupont-roe').value;
        expect(Math.abs(Number(roe) - Number(dupont))).toBeLessThan(0.000001);
        expect(fm.cvp.breakEvenUnits).toBe('1000.0000');
        expect(fm.investment.npv).toBe('-49.59');
        expect(fm.investment.irrConverged).toBe(true);
        expect(fm.valuation.stockConstantGrowth).toBe('25.0000');
        const sheetNames = run.output.result.report.workbook.sheets.map((s: { name: string }) => s.name);
        expect(sheetNames).toContain('财管比率');
        expect(sheetNames).toContain('财管计算明细');
      });
    } finally {
      context.dispose();
      runtime.dispose();
    }
  }, 60000);
});
