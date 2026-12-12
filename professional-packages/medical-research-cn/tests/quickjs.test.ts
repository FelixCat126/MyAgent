import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { newQuickJSWASMModule, Scope } from 'quickjs-emscripten';
import { describe, expect, it } from 'vitest';

const root = path.dirname(fileURLToPath(new URL('../package.json', import.meta.url)));

describe('medical-research-cn built QuickJS artifact', () => {
  it('executes cohort & binary outcome analysis inside QuickJS sandbox', async () => {
    const code = await fs.readFile(path.join(root, 'dist', 'engine.js'), 'utf8');
    const quickJS = await newQuickJSWASMModule();
    const runtime = quickJS.newRuntime();
    runtime.setMemoryLimit(64 * 1024 * 1024);
    runtime.setMaxStackSize(1024 * 1024);
    const context = runtime.newContext();
    try {
      Scope.withScope((scope) => {
        scope.manage(context.unwrapResult(context.evalCode(code, 'medical-engine.js', { type: 'global' })));
        const input = {
          operation: 'run',
          requestId: 'qjs-med-1',
          revision: 1,
          research: {
            studyTitle: 'QuickJS 医学统计验证',
            binaryOutcomes: [
              { outcomeName: '主要终点', treatmentEvents: 30, treatmentTotal: 60, controlEvents: 15, controlTotal: 60 },
            ],
          },
        };
        const res = context.evalCode(`JSON.stringify(globalThis.run(JSON.parse(${JSON.stringify(JSON.stringify(input))})))`, 'eval.js', { type: 'global' });
        const parsed = JSON.parse(context.getString(context.unwrapResult(res)));
        expect(parsed.output.result.binaryOutcomes[0].riskRatio).toBe(2);
        expect(parsed.output.result.clinicalAdvice).toBe(false);
      });
    } finally {
      context.dispose();
      runtime.dispose();
    }
  });

  it('executes deep paper analysis and 3-group ANOVA dataset parsing inside QuickJS sandbox', async () => {
    const code = await fs.readFile(path.join(root, 'dist', 'engine.js'), 'utf8');
    const quickJS = await newQuickJSWASMModule();
    const runtime = quickJS.newRuntime();
    runtime.setMemoryLimit(64 * 1024 * 1024);
    runtime.setMaxStackSize(1024 * 1024);
    const context = runtime.newContext();
    try {
      Scope.withScope((scope) => {
        scope.manage(context.unwrapResult(context.evalCode(code, 'medical-engine.js', { type: 'global' })));
        const input = {
          operation: 'run',
          requestId: 'qjs-med-v13',
          revision: 1,
          research: {
            studyTitle: 'QuickJS 1.3.0 论文解读与多组 ANOVA 验证',
            papers: [
              {
                title: 'QuickJS Trial',
                fullText: 'Background: We hypothesized that AMPK pathway activation reduces events. Methods: Multicenter double-blind randomized controlled trial (NCT09998888, n = 300). Results: Primary endpoint HR = 0.65 (95% CI: 0.49-0.86, p = 0.002).',
              },
            ],
            datasets: [
              {
                datasetName: '三组数据',
                groupColumn: 'arm',
                rawCsv: 'id,arm,score\n1,A,10\n2,A,11\n3,A,12\n4,B,20\n5,B,21\n6,B,22\n7,C,30\n8,C,31\n9,C,32',
              },
            ],
          },
        };
        const res = context.evalCode(`JSON.stringify(globalThis.run(JSON.parse(${JSON.stringify(JSON.stringify(input))})))`, 'eval-v13.js', { type: 'global' });
        const parsed = JSON.parse(context.getString(context.unwrapResult(res)));
        expect(parsed.output.result.paperAnalyses[0].statisticalInsights[0].statisticallySignificant).toBe(true);
        expect(parsed.output.result.datasetAnalyses[0].multiGroupAnova[0].fStatistic).toBeGreaterThan(100);
      });
    } finally {
      context.dispose();
      runtime.dispose();
    }
  });
});
