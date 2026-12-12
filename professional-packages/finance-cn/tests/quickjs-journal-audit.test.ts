import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { newQuickJSWASMModule, Scope } from 'quickjs-emscripten';
import { describe, expect, it } from 'vitest';
import { JOURNAL_MAPPING, line, vouchers } from './journal-audit-fixtures';

const root = path.dirname(fileURLToPath(new URL('../package.json', import.meta.url)));

describe('built QuickJS 会计分录差错检查', () => {
  it('runs prepare-audit-sources and audit-journal-entries as independent actions with a sensitive delivery plan', async () => {
    const code = await fs.readFile(path.join(root, 'dist/engine.js'), 'utf8');
    const quickJS = await newQuickJSWASMModule();
    const runtime = quickJS.newRuntime();
    runtime.setMemoryLimit(96 * 1024 * 1024);
    runtime.setMaxStackSize(1024 * 1024);
    const context = runtime.newContext();
    try {
      Scope.withScope((scope) => {
        scope.manage(context.unwrapResult(context.evalCode(code, 'finance-cn-journal-engine.js', { type: 'global' })));
        const run = (input: unknown, checkpoint?: unknown) => {
          const checkpointArgument = checkpoint === undefined
            ? 'undefined'
            : `JSON.parse(${JSON.stringify(JSON.stringify(checkpoint))})`;
          const evaluation = context.evalCode(
            `JSON.stringify(globalThis.run(JSON.parse(${JSON.stringify(JSON.stringify(input))}), ${checkpointArgument}))`,
            'finance-cn-journal.js', { type: 'global' },
          );
          const handle = scope.manage(context.unwrapResult(evaluation));
          return JSON.parse(context.getString(handle));
        };

      // Step 1: the engine projects only the audit namespace; month-end keys stay unread.
      const prepared = run({
        action: 'prepare-audit-sources', operation: 'run', requestId: 'quickjs-journal', revision: 1,
        title: '月结核对', closePolicy: { untouched: true },
        journalAudit: {
          title: 'QuickJS 分录检查', period: { id: '2026-11', start: '2026-11-01', end: '2026-11-30' },
          options: { hideInformational: true },
          sources: [{ id: 'vouchers', kind: 'vouchers', path: '/host-only/vouchers.xlsx', sheet: '凭证', range: 'A1:H3', hasHeader: true, mapping: { columns: JOURNAL_MAPPING } }],
        },
      });
      expect(prepared).not.toHaveProperty('checkpoint');
      expect(prepared.output).toEqual({
        operation: 'run', requestId: 'quickjs-journal', title: 'QuickJS 分录检查', revision: 1,
        sources: [{ id: 'vouchers', kind: 'vouchers', path: '/host-only/vouchers.xlsx', sheet: '凭证', range: 'A1:H3', hasHeader: true, mapping: { columns: JOURNAL_MAPPING } }],
        period: { id: '2026-11', start: '2026-11-01', end: '2026-11-30' },
        options: { informational: false },
      });

      // Step 2: after the host reads and previews the source, the audit runs standalone.
      const source = vouchers([
        line('记-1', '1', '2026-11-02', '6601', '管理费用', '100.00', '', ''),
        line('记-1', '2', '2026-11-02', '1001', '库存现金', '', '40.00', ''),
        line('记-1', '3', '2026-11-02', '1002', '银行存款', '60.00', '', ''),
      ]);
      const audited = run({
        ...(prepared.output as Record<string, unknown>), sources: [source], action: 'audit-journal-entries',
      });
      const result = audited.output.audit;
      expect(result).toMatchObject({
        generatorVersion: 'finance-cn-1.12.0', requestId: 'quickjs-journal', title: 'QuickJS 分录检查',
        periodSource: 'provided', externalPosting: false, ledgerWriteback: false, externalSubmission: false,
        summary: { voucherCount: 1, totalDebit: '160.00', totalCredit: '40.00', totalDifference: '120.00', unbalancedVoucherCount: 1, errorCount: 2, pass: false },
      });
      expect(result.findings.map((finding: { ruleId: string }) => finding.ruleId)).toEqual(['TRIAL-BALANCE-BROKEN', 'VOUCHER-UNBALANCED']);
      expect(result.findings[1].diagnostics[0]).toMatchObject({ method: 'divide-2', lineIds: ['3'] });
      expect(result.corrections).toEqual([expect.objectContaining({ kind: 'side-flip', text: '贷 1002 银行存款 120.00' })]);
      expect(audited.warnings).toHaveLength(1);
      const checkpoint = audited.checkpoint;
      expect(checkpoint).toMatchObject({ kind: 'finance-journal-audit', schemaVersion: 1, resultFingerprint: result.resultFingerprint, deliveryPreparations: [], publications: [] });

      // An audit checkpoint can never parent month-end work inside QuickJS either.
      expect(() => run({ operation: 'revise', action: 'revise-checkpoint', requestId: 'next', revision: 2 }, checkpoint))
        .toThrow('不能作为对账复核、修订或结账交付的父任务');

      // Step 3: double-authorized sensitive draft plan only.
      const plan = run({
        action: 'prepare-audit-delivery', operation: 'deliver',
        delivery: { generationId: 'quickjs-audit-draft', mode: 'draft', scope: 'sensitive-detail', sensitiveAuthorization: { detailGranted: true, scopeGranted: true } },
      }, checkpoint).output.delivery;
      expect(plan).toMatchObject({
        generationId: 'quickjs-audit-draft', sourceRequestId: 'quickjs-journal', revision: 1, mode: 'draft',
        testDraft: false, scope: 'sensitive-detail', resultFingerprint: result.resultFingerprint,
      });
      expect(plan.archive.entries.map((entry: { name: string }) => entry.name)).toEqual([
        '会计分录差错检查底稿.docx', '会计分录差错检查底稿.pdf', '会计分录差错检查底稿.xlsx', 'run.json',
      ]);
      expect(plan.archive.manifest.content).toMatchObject({
        scope: 'sensitive-detail', readyForFinalDelivery: false, generatorVersion: 'finance-cn-1.12.0',
        ruleBasis: { kind: 'rule-free-deterministic' },
      });
      // Authorization and generation guards run inside the sandbox too.
      const plannedCheckpoint = run({
        action: 'prepare-audit-delivery', operation: 'deliver',
        delivery: { generationId: 'quickjs-audit-draft', mode: 'draft', scope: 'sensitive-detail', sensitiveAuthorization: { detailGranted: true, scopeGranted: true } },
      }, checkpoint).checkpoint;
      expect(plannedCheckpoint.deliveryPreparations).toHaveLength(1);
      expect(() => run({
        action: 'prepare-audit-delivery', operation: 'deliver',
        delivery: { generationId: 'quickjs-audit-draft-2', mode: 'draft', scope: 'sensitive-detail', sensitiveAuthorization: { detailGranted: true } },
      }, checkpoint)).toThrow('需要两个不同的显式授权');
      expect(() => run({
        action: 'prepare-audit-delivery', operation: 'deliver',
        delivery: { generationId: 'quickjs-audit-draft', mode: 'draft', scope: 'sensitive-detail', sensitiveAuthorization: { detailGranted: true, scopeGranted: true } },
      }, plannedCheckpoint)).toThrow('generationId 已使用：quickjs-audit-draft');

      // Step 4: a real receipt shape records the publication and clears the pending plan.
      const names = [...plan.archive.entries.map((entry: { name: string }) => entry.name), 'manifest.json', plan.archive.name];
      const recorded = run({
        action: 'record-audit-publication', published: true, externalSubmission: false, generationId: 'quickjs-audit-draft',
        mode: 'draft', testDraft: false, readyForFinalDelivery: false,
        classification: plan.archive.manifest.content.classification,
        artifacts: names.map((name: string, index: number) => ({ name, path: `/published/quickjs-audit-draft/${name}`, size: 100 + index, sha256: String(index).repeat(64), type: 'application/octet-stream' })),
      }, plannedCheckpoint);
      expect(recorded.output.audit.publications).toEqual([expect.objectContaining({
        published: true, generationId: 'quickjs-audit-draft', scope: 'sensitive-detail', resultFingerprint: result.resultFingerprint,
      })]);
        expect(recorded.checkpoint.deliveryPreparations).toEqual([]);
        expect(recorded.checkpoint.publications).toHaveLength(1);
        expect(runtime.hasPendingJob()).toBe(false);
      });
    } finally {
      context.dispose();
      runtime.dispose();
    }
  }, 60_000);
});
