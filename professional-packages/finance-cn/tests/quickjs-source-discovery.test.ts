import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { newQuickJSWASMModule } from 'quickjs-emscripten';
import { describe, expect, it } from 'vitest';

const root = path.dirname(fileURLToPath(new URL('../package.json', import.meta.url)));

describe('built QuickJS workbook discovery', () => {
  it('runs signed source identification without host objects or a business checkpoint', async () => {
    const code = await fs.readFile(path.join(root, 'dist/engine.js'), 'utf8');
    const quickJS = await newQuickJSWASMModule();
    const runtime = quickJS.newRuntime();
    runtime.setMemoryLimit(96 * 1024 * 1024);
    runtime.setMaxStackSize(1024 * 1024);
    const context = runtime.newContext();
    try {
      context.unwrapResult(context.evalCode(code, 'finance-cn-engine.js', { type: 'global' })).dispose();
      const input = {
        operation: 'run', action: 'identify-sources', requestId: 'quickjs-discovery', revision: 1,
        files: [{
          id: 'voucher-book', path: '/tmp/vouchers.xlsx', name: 'vouchers.xlsx', size: 42, sha256: 'b'.repeat(64),
          sheets: [{
            name: '凭证', range: 'A1:G2', headerRow: 1,
            headers: ['凭证号', '行号', '日期', '科目编码', '借方金额', '贷方金额', '过账证据'],
          }],
        }],
      };
      const evaluation = context.evalCode(
        `JSON.stringify(globalThis.run(JSON.parse(${JSON.stringify(JSON.stringify(input))}), undefined))`,
        'finance-cn-source-discovery.js', { type: 'global' },
      );
      const handle = context.unwrapResult(evaluation);
      const result = JSON.parse(context.getString(handle));
      handle.dispose();
      expect(result.output.discoveryOnly).toBe(true);
      expect(result.output.rejectedSources).toEqual([]);
      expect(result.output.candidates[0]).toMatchObject({
        kind: 'vouchers', verification: 'unverified', requiresConfirmation: true, missingFields: [],
        mapping: { columns: { voucherId: 'A', lineId: 'B', date: 'C', accountCode: 'D', debit: 'E', credit: 'F', postedEvidence: 'G' } },
      });
      expect(result).not.toHaveProperty('checkpoint');
      expect(runtime.hasPendingJob()).toBe(false);
    } finally {
      context.dispose();
      runtime.dispose();
    }
  }, 30_000);
});
