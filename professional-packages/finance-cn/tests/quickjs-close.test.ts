import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { newQuickJSWASMModule, Scope } from 'quickjs-emscripten';
import { describe, expect, it } from 'vitest';
import structuralRule from '../rules/structural-close-policy.json';
import { financeCloseRunInput } from './fixtures';

const root = path.dirname(fileURLToPath(new URL('../package.json', import.meta.url)));

describe('built QuickJS accounting close and final binding', () => {
  it('runs six sources, review and redacted final synchronously and rejects semantic drift', async () => {
    const code = await fs.readFile(path.join(root, 'dist/engine.js'), 'utf8');
    const ruleBytes = await fs.readFile(path.join(root, 'rules/structural-close-policy.json'));
    const resource = {
      ruleSetId: structuralRule.ruleSetId,
      relativePath: 'rules/structural-close-policy.json',
      sha256: createHash('sha256').update(ruleBytes).digest('hex'),
      size: ruleBytes.byteLength,
      content: structuralRule,
    };
    const quickJS = await newQuickJSWASMModule();
    const runtime = quickJS.newRuntime();
    runtime.setMemoryLimit(96 * 1024 * 1024);
    runtime.setMaxStackSize(1024 * 1024);
    const context = runtime.newContext();
    const evaluate = (input: unknown, checkpoint?: unknown) => {
      const result = context.evalCode(
        `JSON.stringify(globalThis.run(JSON.parse(${JSON.stringify(JSON.stringify(input))}), ${checkpoint === undefined ? 'undefined' : `JSON.parse(${JSON.stringify(JSON.stringify(checkpoint))})`}))`,
        'finance-cn-close-artifact.js', { type: 'global' },
      );
      return JSON.parse(context.getString(context.unwrapResult(result)));
    };
    try {
      Scope.withScope((scope) => {
        scope.manage(context.unwrapResult(context.evalCode(code, 'finance-cn-engine.js', { type: 'global' })));
        const preflight = evaluate({ ...financeCloseRunInput(), action: 'finance-preflight' });
        expect(preflight.checkpoint).toBeUndefined();
        expect(preflight.output.counts).toMatchObject({ sources: 6, voucherLines: 10 });
        const run = evaluate(financeCloseRunInput());
        expect(run.output.result.accountingClose.conserved).toBe(true);
        const pending = run.output.result.issues.filter((issue: { status: string; resolution: string }) => issue.status === 'pending' && issue.resolution === 'review');
        const reviewed = evaluate({
          operation: 'review', requestId: run.output.result.requestId, revision: 1,
          decisions: pending.map((issue: { id: string; fingerprint: string; revision: number }, index: number) => ({
            issueId: issue.id, fingerprint: issue.fingerprint, issueRevision: issue.revision,
            decision: 'reviewed', reviewer: 'QuickJS复核员', reason: '核对当前来源', decidedAt: 100 + index,
          })),
        }, run.checkpoint);
        const finalInput = {
          operation: 'deliver', requestId: run.output.result.requestId, revision: 1,
          delivery: { generationId: 'quickjs-close-final', mode: 'final', scope: 'redacted-summary' },
          expectedFingerprint: reviewed.output.result.resultFingerprint,
          ruleResourceBasis: {
            kind: 'signed-rule-resources', asOf: '2026-01-31',
            resources: [{ ruleSetId: resource.ruleSetId, relativePath: resource.relativePath, sha256: resource.sha256 }],
          },
          resource,
        };
        const final = evaluate(finalInput, reviewed.checkpoint);
        expect(final.output.delivery.scope).toBe('redacted-summary');
        expect(JSON.stringify(final.output.delivery)).not.toContain('客户甲');
        expect(runtime.hasPendingJob()).toBe(false);
        const drifted = {
          ...finalInput,
          delivery: { ...finalInput.delivery, generationId: 'quickjs-close-drift' },
          resource: { ...resource, content: { ...resource.content, closePolicy: { ...resource.content.closePolicy, cashAccountCodes: ['9999'] } } },
        };
        expect(() => evaluate(drifted, reviewed.checkpoint)).toThrow(/完整计算语义/);
      });
    } finally {
      context.dispose();
      runtime.dispose();
    }
  }, 30_000);
});
