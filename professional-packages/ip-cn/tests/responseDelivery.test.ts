import { describe, expect, it } from 'vitest';
import {
  type IpCnEngineOutput,
  type IpCnEngineRequest,
  type IpCnReviewDecisions,
  type PatentClaimChartInput,
  type PatentResponseDeliveryReceiptInput,
  type PatentSubsequentNoticeInput,
  run,
} from '../index';
import type {
  PatentClaimChartResult,
  PatentProcedureResult,
  PatentReviewDecisionInput,
} from '../src/engine/types';
import { patentAmendmentVersionsInput, patentProcedureInput, patentRestorationInput } from './fixtures';

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function start(input = patentProcedureInput()): IpCnEngineOutput {
  return run({ schemaVersion: 1, kind: 'patent', operation: 'run', input }) as IpCnEngineOutput;
}

function chart(output: IpCnEngineOutput): PatentClaimChartResult {
  return output.output.result as PatentClaimChartResult;
}

function procedure(output: IpCnEngineOutput): PatentProcedureResult {
  return chart(output).procedure!;
}

function reviewAll(output: IpCnEngineOutput, mutate?: (decisions: PatentReviewDecisionInput[]) => void): IpCnEngineOutput {
  const current = procedure(output);
  const patentProcedure: PatentReviewDecisionInput[] = [
    ...current.qaIssues.map((issue) => ({
      targetType: 'qa' as const, targetId: issue.id, fingerprint: issue.fingerprint, revision: issue.revision,
      decision: 'acknowledge' as const, reviewer: 'TEST-ONLY-QA', reason: '核对当前来源与边界', decidedAt: '2026-02-01T00:00:00Z',
    })),
    ...current.reviewItems.map((item) => ({
      targetType: 'analysis' as const, targetId: item.id, fingerprint: item.fingerprint, revision: item.revision,
      decision: 'adopt' as const, reviewer: 'TEST-ONLY-ATTORNEY', reason: '人工采用当前工作底稿', decidedAt: '2026-02-01T00:00:00Z',
    })),
  ];
  mutate?.(patentProcedure);
  const claimRows = Object.fromEntries(chart(output).rows.map((row) => [row.id, {
    status: 'confirmed' as const, subjectRevision: row.review.subjectRevision,
    reviewer: 'TEST-ONLY-CLAIM', note: '仅确认当前定位', decidedAt: '2026-02-01T00:00:00Z',
  }]));
  const decisions: IpCnReviewDecisions = { claimRows, patentProcedure };
  return run({
    schemaVersion: 1, kind: 'patent', operation: 'review', expectedRevision: output.output.revision, decisions,
  }, output.checkpoint) as IpCnEngineOutput;
}

function deliver(output: IpCnEngineOutput, generationId: string, status: 'draft' | 'final' = 'draft'): IpCnEngineOutput {
  return run({
    schemaVersion: 1, kind: 'patent', operation: 'deliver', expectedRevision: output.output.revision,
    delivery: { generationId }, workProduct: { status },
  }, output.checkpoint) as IpCnEngineOutput;
}

function receipt(output: IpCnEngineOutput, id = 'receipt-1'): PatentResponseDeliveryReceiptInput {
  const current = procedure(output);
  return {
    kind: 'patent-response-delivery', id,
    responseFingerprint: current.responseFingerprint,
    contentRevision: current.currentReview.revision,
    generationId: output.output.documentModel!.generationId,
    adoptedAmendmentVersionId: current.currentResponseDelivery.adoptedAmendmentVersionId,
    evidenceSource: 'host', receiptReference: 'TEST-ONLY-EXTERNAL-DELIVERY-EVIDENCE', deliveredAt: '2026-03-01T10:00:00+08:00',
    closesDeadlineIds: ['deadline-1'], note: '只记录用户/宿主提供的送达事实，不推断受理或结果。',
  };
}

function publishLocally(output: IpCnEngineOutput): IpCnEngineOutput {
  const model = output.output.documentModel!;
  const names = [...model.artifacts.map((artifact) => artifact.relativePath), 'manifest.json', 'ip-cn-delivery.zip'];
  return run({
    action: 'record-publication', published: true, externalSubmission: false,
    generationId: model.generationId, mode: model.mode, testDraft: model.testDraft,
    readyForFinalDelivery: model.readyForFinalDelivery, ruleBasis: model.ruleBasis, classification: model.classification,
    artifacts: names.map((name, index) => ({
      name, path: `/published/${name}`, type: name.endsWith('.zip') ? 'application/zip' : 'application/octet-stream',
      size: index + 1, sha256: 'a'.repeat(64),
    })),
  } as unknown as IpCnEngineRequest, output.checkpoint) as IpCnEngineOutput;
}

function recordReceipt(output: IpCnEngineOutput, value = receipt(output)): IpCnEngineOutput {
  return run({
    schemaVersion: 1, kind: 'patent', operation: 'review', expectedRevision: output.output.revision,
    decisions: {}, responseDelivery: value,
  }, output.checkpoint) as IpCnEngineOutput;
}

function notice(id = 'notice-2'): PatentSubsequentNoticeInput {
  return {
    id, title: 'TEST-ONLY 后续审查意见通知', receivedAt: '2026-04-01', registeredAt: '2026-04-02T09:00:00+08:00',
    sourceRefs: [{ sourceId: 'SOURCE-1', locator: '后续通知书首页', excerpt: '后续通知来源定位' }],
  };
}

function registerNotice(output: IpCnEngineOutput, value = notice()): IpCnEngineOutput {
  return run({
    schemaVersion: 1, kind: 'patent', operation: 'revise', expectedRevision: output.output.revision,
    input: clone(output.checkpoint.input) as PatentClaimChartInput, subsequentNotice: value,
  }, output.checkpoint) as IpCnEngineOutput;
}

describe('patent response-delivery evidence and subsequent-notice reconciliation', () => {
  it('binds the exact response fingerprint, content revision, generation and adopted version without mutating prior state', () => {
    const reviewed = reviewAll(start());
    const delivered = deliver(reviewed, 'response-generation-1');
    const binding = delivered.output.documentModel!.responseBinding!;
    expect(binding).toEqual({
      responseFingerprint: procedure(delivered).responseFingerprint, contentRevision: 1,
      generationId: 'response-generation-1', adoptedAmendmentVersionId: null,
    });
    const before = JSON.stringify(delivered.checkpoint);
    const recorded = recordReceipt(delivered);

    expect(recorded.checkpoint.schemaVersion).toBe(1);
    expect(recorded.checkpoint.contentRevision).toBe(1);
    expect(recorded.output.revision).toBe(delivered.output.revision + 1);
    expect(procedure(recorded).currentResponseDelivery).toMatchObject({
      status: 'matched', responseFingerprint: binding.responseFingerprint, contentRevision: 1,
      adoptedAmendmentVersionId: null, receiptId: 'receipt-1', generationId: 'response-generation-1',
      officialAcceptanceInferred: false, patentabilityInferred: false, validityInferred: false,
      infringementInferred: false, proceduralOutcomeInferred: false, externalSubmissionByPack: false,
    });
    expect(procedure(recorded).proceduralDeadlines[0]).toMatchObject({
      responseClosureStatus: 'closed-by-response-delivery', closedByResponseDeliveryId: 'receipt-1',
    });
    expect(recorded.output.responseDelivery).toMatchObject({ lineageRevision: recorded.output.revision, externalSubmissionByPack: false });
    expect(JSON.stringify(delivered.checkpoint)).toBe(before);
    expect(recorded.output.report.content).toContain('本地 publish.artifacts 只证明本地发布，不证明专利局送达');
    expect(recorded.output.documentModel).toBeUndefined();
    expect(recorded.output.workbook.sheets.find((sheet) => sheet.name === '答复与期限')?.rows[0]).toContain('current');
  });

  it('never accepts a local publish.artifacts receipt as response delivery', () => {
    const delivered = deliver(reviewAll(start()), 'response-local-publication');
    const published = publishLocally(delivered);
    expect(published.output.publication?.responseBinding).toEqual(delivered.output.documentModel?.responseBinding);
    expect(published.checkpoint.patentResponseDeliveries).toBeUndefined();
    expect(procedure(published).currentResponseDelivery.status).toBe('not-recorded');
    expect(() => recordReceipt(
      delivered, published.output.publication as unknown as PatentResponseDeliveryReceiptInput,
    )).toThrow(/publish\.artifacts|不能冒充|外部证据字段/);
  });

  it('rejects duplicate, wrong-generation and stale-fingerprint receipts', () => {
    const delivered = deliver(reviewAll(start()), 'response-binding-errors');
    expect(() => recordReceipt(delivered, { ...receipt(delivered), generationId: 'unknown-generation' })).toThrow(/generation.*不匹配/);
    expect(() => recordReceipt(delivered, { ...receipt(delivered), responseFingerprint: '0'.repeat(64) })).toThrow(/陈旧/);
    expect(() => recordReceipt(delivered, { ...receipt(delivered), contentRevision: 2 })).toThrow(/陈旧/);

    const recorded = recordReceipt(delivered);
    expect(() => recordReceipt(recorded, receipt(delivered))).toThrow(/重复/);
    expect(recorded.checkpoint.patentResponseDeliveries).toHaveLength(1);
  });

  it('requires the exact adopted amendment version in the generation binding', () => {
    const reviewed = reviewAll(start(patentAmendmentVersionsInput()), (decisions) => {
      const alternate = decisions.find((decision) => decision.targetId === 'amendment-version:version-b')!;
      alternate.decision = 'not-adopt';
    });
    expect(procedure(reviewed).currentReview.adoptedAmendmentVersionId).toBe('version-a');
    const delivered = deliver(reviewed, 'response-adopted-version');
    expect(delivered.output.documentModel?.responseBinding?.adoptedAmendmentVersionId).toBe('version-a');
    expect(() => recordReceipt(delivered, { ...receipt(delivered), adoptedAmendmentVersionId: null })).toThrow(/陈旧/);
    expect(() => recordReceipt(delivered, { ...receipt(delivered), adoptedAmendmentVersionId: 'version-b' })).toThrow(/陈旧/);
    const recorded = recordReceipt(delivered);
    expect(procedure(recorded).currentResponseDelivery).toMatchObject({ status: 'matched', adoptedAmendmentVersionId: 'version-a' });
  });

  it('keeps old receipts immutable history and not evidence after content changes', () => {
    const recorded = recordReceipt(deliver(reviewAll(start()), 'response-before-content-change'));
    const oldReceipts = clone(recorded.checkpoint.patentResponseDeliveries);
    const input = clone(recorded.checkpoint.input) as PatentClaimChartInput;
    input.procedure!.responseOpinions[0]!.text += ' 新内容修订。';
    const revised = run({
      schemaVersion: 1, kind: 'patent', operation: 'revise', expectedRevision: recorded.output.revision, input,
    }, recorded.checkpoint) as IpCnEngineOutput;

    expect(revised.checkpoint.contentRevision).toBe(2);
    expect(revised.checkpoint.patentResponseDeliveries).toEqual(oldReceipts);
    expect(procedure(revised).currentResponseDelivery).toMatchObject({ status: 'not-recorded', contentRevision: 2, historicalReceiptIds: ['receipt-1'] });
    expect(procedure(revised).currentResponseDelivery).not.toHaveProperty('receiptId');
    expect(procedure(revised).responseFingerprint).not.toBe(oldReceipts![0]!.responseFingerprint);
    const newDelivery = deliver(revised, 'response-after-content-change');
    expect(() => recordReceipt(newDelivery, { ...receipt(newDelivery), responseFingerprint: oldReceipts![0]!.responseFingerprint })).toThrow(/陈旧/);
  });

  it('registers a subsequent notice as a new revision cycle while preserving receipt and notice append-only history', () => {
    const recorded = recordReceipt(deliver(reviewAll(start()), 'response-before-notice'));
    const oldReceipts = clone(recorded.checkpoint.patentResponseDeliveries);
    const next = registerNotice(recorded);

    expect(next.output.operation).toBe('revise');
    expect(next.checkpoint.contentRevision).toBe(2);
    expect(next.checkpoint.patentResponseDeliveries).toEqual(oldReceipts);
    expect(next.checkpoint.patentSubsequentNotices).toHaveLength(1);
    expect(next.checkpoint.patentSubsequentNotices![0]).toMatchObject({ id: 'notice-2', contentRevision: 2, lineageRevision: next.output.revision });
    expect(procedure(next).currentResponseDelivery).toMatchObject({ status: 'not-recorded', contentRevision: 2, historicalReceiptIds: ['receipt-1'] });
    expect(procedure(next).responseFingerprint).not.toBe(oldReceipts![0]!.responseFingerprint);
    expect(next.output.report.content).toContain('后续通知书首页');
    expect(next.output.workbook.sheets.find((sheet) => sheet.name === '后续通知')?.rows).toHaveLength(1);
    expect(() => registerNotice(next)).toThrow(/重复/);
  });

  it('blocks subsequent notices and final delivery when response deadlines are not explicitly closed', () => {
    const delivered = deliver(reviewAll(start()), 'response-unclosed-deadline');
    expect(() => registerNotice(delivered)).toThrow(/未闭合期限/);

    const incomplete = recordReceipt(delivered, { ...receipt(delivered), closesDeadlineIds: [] });
    expect(procedure(incomplete).currentReview.unclosedResponseDeadlineIds).toEqual(['deadline-1']);
    expect(procedure(incomplete).currentReview.finalDeliveryBlockers).toContain('RESPONSE_DEADLINE_UNCLOSED:deadline-1');
    expect(procedure(incomplete).qaIssues.some((issue) => issue.code === 'RESPONSE_DEADLINE_UNCLOSED')).toBe(true);
    expect(() => deliver(incomplete, 'response-unclosed-final', 'final')).toThrow(/RESPONSE_DEADLINE_UNCLOSED|QA_PENDING/);
  });

  it('allows a new exact final generation after matched evidence without treating receipt as an official outcome', () => {
    const recorded = recordReceipt(deliver(reviewAll(start()), 'response-final-draft-generation'));
    const final = deliver(recorded, 'response-final-generation', 'final');
    expect(final.output.documentModel).toMatchObject({
      mode: 'final', responseBinding: {
        responseFingerprint: procedure(recorded).responseFingerprint, contentRevision: 1,
        generationId: 'response-final-generation', adoptedAmendmentVersionId: null,
      },
      publication: { externalSubmission: false },
    });
    expect(procedure(final).currentResponseDelivery).toMatchObject({ status: 'matched', officialAcceptanceInferred: false, proceduralOutcomeInferred: false });
    expect(final.output.documentModel?.workbook.sheets.find((sheet) => sheet.name === '答复与期限')).toBeDefined();
  });

  it('invalidates old delivery evidence when restoration fields change and preserves it only as history', () => {
    const recorded = recordReceipt(deliver(reviewAll(start(patentRestorationInput('pending'))), 'response-before-restoration-change'));
    const oldReceipts = clone(recorded.checkpoint.patentResponseDeliveries);
    const oldResponseFingerprint = procedure(recorded).responseFingerprint;
    const oldSourceFingerprint = recorded.output.sourceFingerprint;
    const input = clone(recorded.checkpoint.input) as PatentClaimChartInput;
    Object.assign(input.procedure!.proceduralDeadlines[0].restoration!, {
      outcome: 'granted', outcomeAt: '2027-01-16', note: '人工修订恢复结果；旧送达回执不得自动沿用。',
    });
    const revised = run({
      schemaVersion: 1, kind: 'patent', operation: 'revise', expectedRevision: recorded.output.revision, input,
    }, recorded.checkpoint) as IpCnEngineOutput;

    expect(revised.checkpoint.contentRevision).toBe(2);
    expect(revised.output.sourceFingerprint).not.toBe(oldSourceFingerprint);
    expect(procedure(revised).responseFingerprint).not.toBe(oldResponseFingerprint);
    expect(revised.checkpoint.patentResponseDeliveries).toEqual(oldReceipts);
    expect(procedure(revised).currentResponseDelivery).toMatchObject({
      status: 'not-recorded', contentRevision: 2, historicalReceiptIds: ['receipt-1'],
    });
    expect(procedure(revised).currentResponseDelivery).not.toHaveProperty('receiptId');
    expect(procedure(revised).proceduralDeadlines[0]).toMatchObject({
      status: 'missed', responseClosureStatus: 'open', restoration: { outcome: 'granted' },
    });
    expect(procedure(revised).proceduralDeadlines[0]).not.toHaveProperty('closedByResponseDeliveryId');

    const newDelivery = deliver(revised, 'response-after-restoration-change');
    expect(() => recordReceipt(newDelivery, {
      ...receipt(newDelivery, 'receipt-2'), responseFingerprint: oldResponseFingerprint,
      contentRevision: oldReceipts![0]!.contentRevision, generationId: oldReceipts![0]!.generationId,
    })).toThrow(/陈旧/);
    expect(procedure(newDelivery).currentResponseDelivery.historicalReceiptIds).toEqual(['receipt-1']);
  });
});
