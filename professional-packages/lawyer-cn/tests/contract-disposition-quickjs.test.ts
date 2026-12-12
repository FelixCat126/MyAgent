import { beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { newQuickJSWASMModule, type QuickJSContext } from 'quickjs-emscripten';
import { CONTRACT_SECRET, LAWYER_SECRET, REVIEWER_SECRET, contractDispositionInput } from './contract-disposition-fixtures';

let code = '';
beforeAll(async () => { code = await fs.readFile(fileURLToPath(new URL('../runtime/engine.js', import.meta.url)), 'utf8'); });

function unwrap(context: QuickJSContext, result: ReturnType<QuickJSContext['evalCode']>) {
  if (result.error) {
    const error = context.dump(result.error);
    result.error.dispose();
    throw new Error(typeof error === 'string' ? error : JSON.stringify(error));
  }
  return result.value;
}

async function invoke(input: Record<string, unknown>, checkpoint?: unknown): Promise<any> {
  const quickJS = await newQuickJSWASMModule();
  const runtime = quickJS.newRuntime();
  const context = runtime.newContext();
  try {
    runtime.setMemoryLimit(64 * 1024 * 1024);
    const deadline = Date.now() + 30_000;
    runtime.setInterruptHandler(() => Date.now() > deadline);
    unwrap(context, context.evalCode(code, 'runtime/engine.js')).dispose();
    const inputJson = JSON.stringify(JSON.stringify(input));
    const checkpointJson = checkpoint === undefined ? 'undefined' : JSON.stringify(JSON.stringify(checkpoint));
    const expression = `JSON.stringify(globalThis.run(JSON.parse(${inputJson}), ${checkpointJson === 'undefined' ? 'undefined' : `JSON.parse(${checkpointJson})`}))`;
    const handle = unwrap(context, context.evalCode(expression, 'contract-disposition-invoke.js'));
    const serialized = context.getString(handle);
    handle.dispose();
    return JSON.parse(serialized);
  } finally {
    context.dispose();
    runtime.dispose();
  }
}

async function start() {
  const fixture = contractDispositionInput();
  return invoke({
    action: 'contract-disposition.run', documents: [{ ...fixture.document, path: '/frozen/contract.docx' }],
    diff: fixture.diff, contractSide: 'left', playbookId: fixture.playbookId,
    lineageId: 'quickjs-contract-disposition', revision: 1,
  });
}

async function revise(computation: any, defer = false) {
  const operations = defer ? ['accept', 'amend', 'remove', 'supplement', 'defer'] : ['accept', 'amend', 'remove', 'supplement', 'accept'];
  return invoke({
    action: 'contract-disposition.revise', revision: computation.output.result.revision + 1,
    expectedSourceFingerprint: computation.output.result.sourceFingerprint,
    changes: computation.output.workbench.items.map((item: any, index: number) => {
      const operation = operations[index] ?? 'accept';
      return {
        itemId: item.itemId, operation,
        ...(operation === 'amend' || operation === 'supplement' ? { amendedText: `QUICKJS-AMEND-${index}` } : {}),
        reason: operation === 'accept' ? '' : `${LAWYER_SECRET}-${index}`,
        changedBy: 'QUICKJS-LAWYER', changedAt: 10,
      };
    }),
  }, computation.checkpoint);
}

async function reviewAll(computation: any) {
  return invoke({
    action: 'contract-disposition.review', expectedSourceFingerprint: computation.output.result.sourceFingerprint,
    decisions: computation.output.result.issues.filter((issue: any) => issue.status === 'pending' && issue.resolution === 'review').map((issue: any) => ({
      issueId: issue.id, fingerprint: issue.fingerprint, issueRevision: issue.revision,
      decision: 'reviewed', reviewer: REVIEWER_SECRET, reason: LAWYER_SECRET, decidedAt: 20,
    })),
  }, computation.checkpoint);
}

describe('built lawyer-cn contract disposition QuickJS lifecycle', () => {
  it('runs, revises, reviews and plans a minimized final with local-only detail', async () => {
    const first = await start();
    expect(first.output.result.summary.pending).toBe(7);
    expect(JSON.stringify(first.output.result)).not.toContain(CONTRACT_SECRET);
    const revised = await revise(first);
    expect(revised.output.result.summary).toMatchObject({ accept: 4, amend: 1, remove: 1, supplement: 1, defer: 0 });
    const reviewed = await reviewAll(revised);
    expect(reviewed.output.result.reviewSummary.readyForFinalDelivery).toBe(true);
    const delivered = await invoke({
      action: 'contract-disposition.deliver', mode: 'final', generationId: 'quickjs-contract-final',
      expectedSourceFingerprint: reviewed.output.result.sourceFingerprint,
    }, reviewed.checkpoint);
    expect(delivered.output.delivery.mode).toBe('final');
    expect(delivered.output.delivery.document.content.text).toContain(CONTRACT_SECRET);
    expect(delivered.output.delivery.document.content.text).toContain(LAWYER_SECRET);
    expect(JSON.stringify(delivered.output.delivery.archive.entries.at(-1).content)).not.toContain(CONTRACT_SECRET);
    expect(JSON.stringify(delivered.output.delivery.archive.manifest.content)).not.toContain(REVIEWER_SECRET);
    expect(delivered.output.delivery.workbook.sheets[0].rows).toHaveLength(7);
    expect(delivered.output.delivery.archive.manifest.content.externalSubmission).toBe(false);
  }, 60_000);

  it('keeps defer and stale fingerprints out of final in the built sandbox', async () => {
    const first = await start();
    const revised = await revise(first, true);
    const reviewed = await reviewAll(revised);
    expect(reviewed.output.result.reviewSummary.readyForFinalDelivery).toBe(false);
    await expect(invoke({
      action: 'contract-disposition.deliver', mode: 'final', generationId: 'quickjs-defer-final',
      expectedSourceFingerprint: reviewed.output.result.sourceFingerprint,
    }, reviewed.checkpoint)).rejects.toThrow('无暂缓');
    await expect(invoke({
      action: 'contract-disposition.review', expectedSourceFingerprint: '0'.repeat(64),
      decisions: reviewed.checkpoint.reviewDecisions.map((decision: any) => ({
        issueId: decision.itemId, fingerprint: decision.fingerprint, issueRevision: decision.revision,
        decision: decision.decision, reviewer: decision.reviewer, reason: decision.reason, decidedAt: decision.decidedAt,
      })),
    }, reviewed.checkpoint)).rejects.toThrow('已变化');
  }, 60_000);
});
