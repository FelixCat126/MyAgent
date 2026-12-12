import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { newQuickJSWASMModule, Scope, type QuickJSContext } from 'quickjs-emscripten';
import { describe, expect, it } from 'vitest';
import type {
  IpCnCheckpoint,
  IpCnEngineOutput,
  IpCnEngineRequest,
  IpCnTrademarkPreflightOutput,
  IpCnTrademarkPreflightRequest,
} from '../../api';
import type {
  PatentResponseDeliveryReceiptInput,
  PatentClaimChartInput,
  PatentClaimChartResult,
  PatentReviewDecisionInput,
} from '../../src/engine/types';
import { patentProcedureInput, patentRestorationInput, trademarkInput } from '../fixtures';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function invokeRaw<T>(context: QuickJSContext, request: unknown, checkpoint?: IpCnCheckpoint): T {
  return Scope.withScope((scope) => {
    const invoker = scope.manage(context.unwrapResult(context.evalCode(`(function (inputJson, checkpointJson) {
      var parsedCheckpoint = checkpointJson === undefined ? undefined : JSON.parse(checkpointJson);
      var result = globalThis.run(JSON.parse(inputJson), parsedCheckpoint);
      return JSON.stringify(result);
    })`)));
    const inputHandle = scope.manage(context.newString(JSON.stringify(request)));
    const checkpointHandle = checkpoint === undefined ? context.undefined : scope.manage(context.newString(JSON.stringify(checkpoint)));
    const serialized = scope.manage(context.unwrapResult(context.callFunction(invoker, context.undefined, [inputHandle, checkpointHandle])));
    return JSON.parse(context.getString(serialized)) as T;
  });
}

function invoke(context: QuickJSContext, request: IpCnEngineRequest, checkpoint?: IpCnCheckpoint): IpCnEngineOutput {
  return invokeRaw<IpCnEngineOutput>(context, request, checkpoint);
}

async function loadContext(): Promise<{ context: QuickJSContext; hasPendingJob: () => boolean; dispose: () => void }> {
  const quickJS = await newQuickJSWASMModule();
  const runtime = quickJS.newRuntime();
  runtime.setMemoryLimit(64 * 1024 * 1024);
  runtime.setMaxStackSize(1024 * 1024);
  const context = runtime.newContext();
  const code = await readFile(path.join(root, 'runtime', 'engine.js'), 'utf8');
  Scope.withScope((scope) => scope.manage(context.unwrapResult(context.evalCode(code, 'runtime/engine.js', { type: 'global' }))));
  return { context, hasPendingJob: () => runtime.hasPendingJob(), dispose: () => { context.dispose(); runtime.dispose(); } };
}

function reviewCurrent(context: QuickJSContext, output: IpCnEngineOutput): IpCnEngineOutput {
  const chart = output.output.result as PatentClaimChartResult;
  const current = chart.procedure!;
  const patentProcedure: PatentReviewDecisionInput[] = [
    ...current.qaIssues.map((issue) => ({
      targetType: 'qa' as const, targetId: issue.id, fingerprint: issue.fingerprint, revision: issue.revision,
      decision: 'acknowledge' as const, reviewer: 'QUICKJS-RESTORATION-QA', reason: '核对当前恢复日期、来源与负面事实',
    })),
    ...current.reviewItems.map((item) => ({
      targetType: 'analysis' as const, targetId: item.id, fingerprint: item.fingerprint, revision: item.revision,
      decision: 'adopt' as const, reviewer: 'QUICKJS-RESTORATION-ATTORNEY', reason: '人工采用当前工作底稿',
    })),
  ];
  const claimRows = Object.fromEntries(chart.rows.map((row) => [row.id, {
    status: 'confirmed' as const, subjectRevision: row.review.subjectRevision, reviewer: 'QUICKJS-RESTORATION-CLAIM',
  }]));
  return invoke(context, {
    schemaVersion: 1, kind: 'patent', operation: 'review', expectedRevision: output.output.revision,
    decisions: { claimRows, patentProcedure },
  }, output.checkpoint);
}

describe('ip-cn 1.4.0 QuickJS preflight and response lifecycle', () => {
  it('runs redacted trademark preflight without a checkpoint or business projections', async () => {
    const { context, hasPendingJob, dispose } = await loadContext();
    try {
      const input = trademarkInput();
      for (const sign of [input.left, input.right]) sign.image!.source.sha256 = sign.image!.sha256;
      const request: IpCnTrademarkPreflightRequest = {
        action: 'ip-cn-trademark-preflight',
        engineRequest: { schemaVersion: 1, kind: 'trademark', operation: 'run', input },
        frozenMaterials: [
          { sourceId: 'left-image', path: '/snapshots/left.png', originalPath: '/authorized/left.png', size: 68, sha256: 'b'.repeat(64) },
          { sourceId: 'right-image', path: '/snapshots/right.png', originalPath: '/authorized/right.png', size: 68, sha256: 'b'.repeat(64) },
        ],
      };
      const output = invokeRaw<IpCnTrademarkPreflightOutput>(context, request);
      expect(output.output).toMatchObject({ currentStep: 'preflight', preflightOnly: true, text: { status: 'same' }, revision: 1 });
      expect(output).not.toHaveProperty('checkpoint');
      for (const key of ['input', 'result', 'qa', 'report', 'workbook', 'documentModel', 'delivery', 'publication']) {
        expect(output.output).not.toHaveProperty(key);
      }
      expect(JSON.stringify(output)).not.toContain('/authorized/');
      expect(JSON.stringify(output)).not.toContain('云 岭Ａ');
      expect(hasPendingJob()).toBe(false);
    } finally {
      dispose();
    }
  });

  it('keeps exact response receipts and subsequent-notice revision invalidation', async () => {
    const { context, hasPendingJob, dispose } = await loadContext();
    try {
      const first = invoke(context, { schemaVersion: 1, kind: 'patent', operation: 'run', input: patentProcedureInput() });
      const current = (first.output.result as PatentClaimChartResult).procedure!;
      const patentProcedure: PatentReviewDecisionInput[] = [
        ...current.qaIssues.map((issue) => ({
          targetType: 'qa' as const, targetId: issue.id, fingerprint: issue.fingerprint, revision: issue.revision,
          decision: 'acknowledge' as const, reviewer: 'QUICKJS-QA', reason: '当前 QA 已核对',
        })),
        ...current.reviewItems.map((item) => ({
          targetType: 'analysis' as const, targetId: item.id, fingerprint: item.fingerprint, revision: item.revision,
          decision: 'adopt' as const, reviewer: 'QUICKJS-ATTORNEY', reason: '当前事项人工采用',
        })),
      ];
      const claimRows = Object.fromEntries((first.output.result as PatentClaimChartResult).rows.map((row) => [row.id, {
        status: 'confirmed' as const, subjectRevision: row.review.subjectRevision, reviewer: 'QUICKJS-CLAIM',
      }]));
      const reviewed = invoke(context, {
        schemaVersion: 1, kind: 'patent', operation: 'review', expectedRevision: 1, decisions: { claimRows, patentProcedure },
      }, first.checkpoint);
      const delivered = invoke(context, {
        schemaVersion: 1, kind: 'patent', operation: 'deliver', expectedRevision: 2,
        delivery: { generationId: 'quickjs-response-1' }, workProduct: { status: 'draft' },
      }, reviewed.checkpoint);
      const deliveredProcedure = (delivered.output.result as PatentClaimChartResult).procedure!;
      const responseDelivery: PatentResponseDeliveryReceiptInput = {
        kind: 'patent-response-delivery', id: 'quickjs-receipt-1', responseFingerprint: deliveredProcedure.responseFingerprint,
        contentRevision: 1, generationId: 'quickjs-response-1', adoptedAmendmentVersionId: null,
        evidenceSource: 'host', receiptReference: 'QUICKJS-TEST-ONLY-EXTERNAL-RECEIPT', deliveredAt: '2026-03-01T10:00:00Z',
        closesDeadlineIds: ['deadline-1'],
      };
      const recorded = invoke(context, {
        schemaVersion: 1, kind: 'patent', operation: 'review', expectedRevision: 2, decisions: {}, responseDelivery,
      }, delivered.checkpoint);
      const recordedProcedure = (recorded.output.result as PatentClaimChartResult).procedure!;
      expect(recordedProcedure.currentResponseDelivery).toMatchObject({ status: 'matched', receiptId: 'quickjs-receipt-1', officialAcceptanceInferred: false });
      expect(delivered.output.documentModel?.responseBinding).toMatchObject({ responseFingerprint: deliveredProcedure.responseFingerprint, contentRevision: 1 });
      expect(recorded.checkpoint.schemaVersion).toBe(1);

      const next = invoke(context, {
        schemaVersion: 1, kind: 'patent', operation: 'revise', expectedRevision: 3,
        input: structuredClone(recorded.checkpoint.input) as PatentClaimChartInput,
        subsequentNotice: {
          id: 'quickjs-notice-2', title: 'TEST-ONLY 后续通知', receivedAt: '2026-04-01', registeredAt: '2026-04-02T00:00:00Z',
          sourceRefs: [{ sourceId: 'SOURCE-1', locator: '后续通知首页', excerpt: '通知定位' }],
        },
      }, recorded.checkpoint);
      const nextProcedure = (next.output.result as PatentClaimChartResult).procedure!;
      expect(next.checkpoint.contentRevision).toBe(2);
      expect(nextProcedure.currentResponseDelivery).toMatchObject({ status: 'not-recorded', contentRevision: 2, historicalReceiptIds: ['quickjs-receipt-1'] });
      expect(nextProcedure.responseDeliveries).toEqual(recordedProcedure.responseDeliveries);
      expect(nextProcedure.subsequentNotices[0]).toMatchObject({ id: 'quickjs-notice-2', contentRevision: 2 });
      expect(nextProcedure.responseFingerprint).not.toBe(recordedProcedure.responseFingerprint);
      expect(next.output.workbook.sheets.some((sheet) => sheet.name === '后续通知')).toBe(true);
      expect(hasPendingJob()).toBe(false);
    } finally {
      dispose();
    }
  });

  it('runs restoration draft/final gating and current-review revision invalidation in the built runtime', async () => {
    const { context, hasPendingJob, dispose } = await loadContext();
    try {
      const first = invoke(context, { schemaVersion: 1, kind: 'patent', operation: 'run', input: patentRestorationInput('pending') });
      expect(first.output.generatorVersion).toBe('ip-cn-professional-pack-2.0.0');
      const pendingReviewed = reviewCurrent(context, first);
      const pendingProcedure = (pendingReviewed.output.result as PatentClaimChartResult).procedure!;
      expect(pendingProcedure.currentReview.finalDeliveryBlockers).toContain('RESTORATION_NOT_GRANTED:deadline-1');
      expect(() => invoke(context, {
        schemaVersion: 1, kind: 'patent', operation: 'deliver', expectedRevision: pendingReviewed.output.revision,
        delivery: { generationId: 'quickjs-restoration-pending-final' }, workProduct: { status: 'final' },
      }, pendingReviewed.checkpoint)).toThrow(/RESTORATION_NOT_GRANTED/);
      const draft = invoke(context, {
        schemaVersion: 1, kind: 'patent', operation: 'deliver', expectedRevision: pendingReviewed.output.revision,
        delivery: { generationId: 'quickjs-restoration-pending-draft' }, workProduct: { status: 'draft' },
      }, pendingReviewed.checkpoint);
      expect(draft.output.documentModel?.mode).toBe('draft');

      const next = structuredClone(draft.checkpoint.input) as PatentClaimChartInput;
      Object.assign(next.procedure!.proceduralDeadlines[0].restoration!, {
        outcome: 'granted', outcomeAt: '2027-01-16', note: 'QuickJS 人工修订恢复结果，旧决定不沿用。',
      });
      const revised = invoke(context, {
        schemaVersion: 1, kind: 'patent', operation: 'revise', expectedRevision: draft.output.revision, input: next,
      }, draft.checkpoint);
      const revisedProcedure = (revised.output.result as PatentClaimChartResult).procedure!;
      expect(revised.checkpoint.contentRevision).toBe(2);
      expect(revised.output.sourceFingerprint).not.toBe(draft.output.sourceFingerprint);
      expect(revisedProcedure.responseFingerprint).not.toBe(pendingProcedure.responseFingerprint);
      expect(revisedProcedure.qaIssues.every((issue) => issue.status === 'pending')).toBe(true);

      const grantedReviewed = reviewCurrent(context, revised);
      const grantedProcedure = (grantedReviewed.output.result as PatentClaimChartResult).procedure!;
      expect(grantedProcedure.currentReview.readyForFinalDelivery).toBe(true);
      expect(grantedProcedure.qaIssues.find((issue) => issue.code === 'RESTORATION_GRANTED')?.status).toBe('acknowledged');
      const final = invoke(context, {
        schemaVersion: 1, kind: 'patent', operation: 'deliver', expectedRevision: grantedReviewed.output.revision,
        delivery: { generationId: 'quickjs-restoration-granted-final' }, workProduct: { status: 'final' },
      }, grantedReviewed.checkpoint);
      const finalProcedure = (final.output.result as PatentClaimChartResult).procedure!;
      expect(final.output.documentModel).toMatchObject({
        mode: 'final', responseBinding: { contentRevision: 2, generationId: 'quickjs-restoration-granted-final' },
        publication: { externalSubmission: false },
      });
      expect(finalProcedure.proceduralDeadlines[0]).toMatchObject({
        status: 'missed', responseClosureStatus: 'open', restoration: { outcome: 'granted' },
      });
      expect(finalProcedure.currentResponseDelivery).toMatchObject({ officialAcceptanceInferred: false, proceduralOutcomeInferred: false });
      expect(final.output.workbook.sheets.some((sheet) => sheet.name === '权利恢复')).toBe(true);
      expect(hasPendingJob()).toBe(false);
    } finally {
      dispose();
    }
  });
});
