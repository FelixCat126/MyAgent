import { describe, expect, it } from 'vitest';
import {
  type IpCnEngineOutput,
  type IpCnReviewDecisions,
  type PatentClaimChartInput,
  run,
} from '../index';
import type {
  PatentClaimChartResult,
  PatentProcedureResult,
  PatentReviewDecisionInput,
} from '../src/engine/types';
import { patentProcedureInput } from './fixtures';

function start(input = patentProcedureInput()): IpCnEngineOutput {
  return run({ schemaVersion: 1, kind: 'patent', operation: 'run', input }) as IpCnEngineOutput;
}

function chart(output: IpCnEngineOutput): PatentClaimChartResult {
  return output.output.result as PatentClaimChartResult;
}

function procedure(output: IpCnEngineOutput): PatentProcedureResult {
  return chart(output).procedure!;
}

function currentDecisions(output: IpCnEngineOutput): PatentReviewDecisionInput[] {
  const current = procedure(output);
  return [
    ...current.qaIssues.map((issue): PatentReviewDecisionInput => ({
      targetType: 'qa', targetId: issue.id, fingerprint: issue.fingerprint, revision: issue.revision,
      decision: 'acknowledge', reviewer: 'TEST-ONLY-QA-REVIEWER', reason: '已核对当前来源与边界', decidedAt: '2026-02-01T00:00:00Z',
    })),
    ...current.reviewItems.map((item): PatentReviewDecisionInput => ({
      targetType: 'analysis', targetId: item.id, fingerprint: item.fingerprint, revision: item.revision,
      decision: 'adopt', reviewer: 'TEST-ONLY-ATTORNEY', reason: '人工采用当前逐项工作底稿', decidedAt: '2026-02-01T00:00:00Z',
    })),
  ];
}

function reviewAll(output: IpCnEngineOutput, mutate?: (decisions: PatentReviewDecisionInput[]) => void): IpCnEngineOutput {
  const patentProcedure = currentDecisions(output);
  mutate?.(patentProcedure);
  const claimRows = Object.fromEntries(chart(output).rows.map((row) => [row.id, {
    status: 'confirmed' as const, subjectRevision: row.review.subjectRevision,
    reviewer: 'TEST-ONLY-CLAIM-REVIEWER', note: '仅确认当前来源定位', decidedAt: '2026-02-01T00:00:00Z',
  }]));
  const decisions: IpCnReviewDecisions = { claimRows, patentProcedure };
  return run({
    schemaVersion: 1, kind: 'patent', operation: 'review', expectedRevision: output.output.revision, decisions,
  }, output.checkpoint) as IpCnEngineOutput;
}

function deliver(output: IpCnEngineOutput, status: 'draft' | 'final', testOnly = false): IpCnEngineOutput {
  return run({
    schemaVersion: 1, kind: 'patent', operation: 'deliver', expectedRevision: output.output.revision, delivery: { generationId: 'patent-procedure-generation' },
    workProduct: { status, testOnly },
  }, output.checkpoint) as IpCnEngineOutput;
}

describe('patent invalidity and office-action lifecycle 1.1.0', () => {
  it('combines cited claims exactly once and retains competing source-bound interpretations', () => {
    const input = patentProcedureInput();
    input.procedure!.claimCombinations[0].citedClaimIds = ['claim-2', 'claim-1'];
    const result = start(input);
    const current = procedure(result);
    expect(current.claimCombinations[0].features.map((feature) => feature.sourceElementId)).toEqual([
      'claim-1:element:0', 'claim-1:element:1', 'claim-2:element:0',
    ]);
    expect(current.claimConstructions[0].competing).toBe(true);
    expect(current.claimConstructions[0].interpretations.map((item) => item.side)).toEqual(['invalidity-requester', 'patentee']);
    expect(current.issues[0].featureMappings[0]).toMatchObject({
      sourceElementId: 'claim-2:element:0', combinedFeatureId: 'combo-1:claim-2:element:0', evidenceIds: ['evidence-1'], counterEvidenceIds: ['counter-1'],
    });
    expect(current.evidence[0].resolvedSources[0]).toMatchObject({
      sourceId: 'SOURCE-2', locator: '引证文本第2页[0021]', sha256: input.materials[0].source.sha256,
    });
    expect(result.output.report.content).toContain('不自动形成侵权、无效或其他法律结论');
  });

  it('requires both sides rather than accepting a single construction', () => {
    const input = patentProcedureInput();
    input.procedure!.claimConstructions[0].interpretations = [input.procedure!.claimConstructions[0].interpretations[0]];
    const result = start(input);
    expect(procedure(result).claimConstructions[0].competing).toBe(false);
    expect(procedure(result).qaIssues).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'COMPETING_INTERPRETATIONS_REQUIRED', resolution: 'revise', status: 'pending' }),
    ]));
  });

  it('keeps publication date boundaries, precision overlap and unknown/pending availability explicit', () => {
    const cases = [
      ['2021-12-31', 'before'],
      ['2022-01-01', 'same-day'],
      ['2022-01-02', 'after'],
      ['2022', 'overlapping'],
      ['2022-01-01T00:00:00', 'unknown'],
    ] as const;
    for (const [date, relation] of cases) {
      const input = patentProcedureInput();
      input.procedure!.evidence[0].publicationDate = date;
      const item = procedure(start(input)).evidence[0];
      expect(item.relationToReferenceDate).toBe(relation);
      if (relation === 'unknown') expect(item.resolvedPublicationDate.orderable).toBe(false);
    }
    const pendingInput = patentProcedureInput();
    pendingInput.procedure!.evidence[0].availability = { status: 'pending', reason: '公开文本仍在人工调取' };
    const pending = procedure(start(pendingInput));
    expect(pending.evidence[0].availability.status).toBe('pending');
    expect(pending.qaIssues).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'EVIDENCE_NOT_AVAILABLE', status: 'pending', resolution: 'revise' }),
    ]));
    expect(pending.currentReview.finalDeliveryBlockers).toContain('DECISIVE_EVIDENCE_UNAVAILABLE:evidence-1');
    expect(() => deliver(start(pendingInput), 'final')).toThrow(/正式答复\/final 交付被阻止/);
  });

  it('binds current review to reviewer/reason/revision/fingerprint and rejects duplicates', () => {
    const first = start();
    const stale = currentDecisions(first).slice(0, 1).map((decision) => ({ ...decision, fingerprint: '0'.repeat(64) }));
    expect(() => run({
      schemaVersion: 1, kind: 'patent', operation: 'review', expectedRevision: 1,
      decisions: { patentProcedure: stale },
    }, first.checkpoint)).toThrow(/fingerprint/);

    const duplicate = currentDecisions(first).slice(0, 1);
    expect(() => run({
      schemaVersion: 1, kind: 'patent', operation: 'review', expectedRevision: 1,
      decisions: { patentProcedure: [...duplicate, ...duplicate] },
    }, first.checkpoint)).toThrow(/不得重复/);

    const reviewed = reviewAll(first);
    const repeated = currentDecisions(first).slice(0, 1);
    expect(() => run({
      schemaVersion: 1, kind: 'patent', operation: 'review', expectedRevision: reviewed.output.revision,
      decisions: { patentProcedure: repeated },
    }, reviewed.checkpoint)).toThrow(/不得重复/);
    expect(procedure(reviewed).currentReview.readyForFinalDelivery).toBe(true);
    expect(procedure(reviewed).reviewItems.every((item) => item.decision?.reviewer && item.decision.reason)).toBe(true);
  });

  it('never acknowledges revise-required QA and blocks rejected or pending final plans', () => {
    const input = patentProcedureInput();
    input.procedure!.evidence[0].availability = { status: 'unknown', reason: '未知' };
    const first = start(input);
    const qa = procedure(first).qaIssues.find((issue) => issue.code === 'EVIDENCE_NOT_AVAILABLE')!;
    const acknowledge: PatentReviewDecisionInput = {
      targetType: 'qa', targetId: qa.id, fingerprint: qa.fingerprint, revision: qa.revision,
      decision: 'acknowledge', reviewer: 'TEST-ONLY-REVIEWER', reason: '试图仅知悉但未修订',
    };
    expect(() => run({
      schemaVersion: 1, kind: 'patent', operation: 'review', expectedRevision: 1, decisions: { patentProcedure: [acknowledge] },
    }, first.checkpoint)).toThrow(/不可 acknowledge/);
    const reviseRequired = run({
      schemaVersion: 1, kind: 'patent', operation: 'review', expectedRevision: 1,
      decisions: { patentProcedure: [{ ...acknowledge, decision: 'revise-required' }] },
    }, first.checkpoint) as IpCnEngineOutput;
    expect(procedure(reviseRequired).currentReview.reviseRequiredIssueCount).toBe(1);
    expect(() => deliver(reviseRequired, 'final')).toThrow(/QA_REVISE_REQUIRED/);

    const pending = start();
    expect(() => deliver(pending, 'final')).toThrow(/QA_PENDING|HUMAN_ADOPTION_PENDING|CLAIM_ROW_REVIEW_PENDING/);

    const afterInput = patentProcedureInput();
    afterInput.procedure!.evidence[0].publicationDate = '2022-01-02';
    const after = start(afterInput);
    const rejected = reviewAll(after, (decisions) => {
      const target = decisions.find((decision) => decision.targetType === 'qa')!;
      target.decision = 'reject';
    });
    expect(procedure(rejected).currentReview.rejectedIssueCount).toBe(1);
    expect(() => deliver(rejected, 'final')).toThrow(/QA_REJECTED/);
  });

  it('increments lineage/content revisions exactly once, preserves history and invalidates old fingerprints', () => {
    const first = start();
    const firstCheckpoint = structuredClone(first.checkpoint);
    const reviewed = reviewAll(first);
    expect(reviewed.output.revision).toBe(2);
    expect(reviewed.checkpoint.contentRevision).toBe(1);
    const oldDecision = currentDecisions(first)[0];
    const next = structuredClone(reviewed.checkpoint.input) as PatentClaimChartInput;
    next.procedure!.responseOpinions[0].text = '人工修订后的答复意见：重新核对双方解释和反证。';
    const revised = run({
      schemaVersion: 1, kind: 'patent', operation: 'revise', expectedRevision: reviewed.output.revision, input: next,
    }, reviewed.checkpoint) as IpCnEngineOutput;
    expect(revised.output.revision).toBe(3);
    expect(revised.checkpoint.contentRevision).toBe(2);
    expect(first.checkpoint).toEqual(firstCheckpoint);
    expect(procedure(revised).decisionHistory).toEqual(procedure(reviewed).decisionHistory);
    expect(procedure(revised).reviewItems.every((item) => item.status === 'pending')).toBe(true);
    expect(procedure(revised).currentReview.readyForFinalDelivery).toBe(false);
    expect(() => run({
      schemaVersion: 1, kind: 'patent', operation: 'review', expectedRevision: 3,
      decisions: { patentProcedure: [oldDecision] },
    }, revised.checkpoint)).toThrow(/revision|fingerprint/);
    expect(() => deliver(revised, 'final')).toThrow(/HUMAN_ADOPTION_PENDING/);

    const reReviewed = reviewAll(revised);
    expect(reReviewed.output.revision).toBe(4);
    expect(reReviewed.checkpoint.contentRevision).toBe(2);
    expect(procedure(reReviewed).decisionHistory.length).toBeGreaterThan(procedure(reviewed).decisionHistory.length);
    expect(procedure(reReviewed).currentReview.readyForFinalDelivery).toBe(true);
    expect(deliver(reReviewed, 'final').output.documentModel?.workProduct.status).toBe('final');
  });

  it('marks test/work drafts, emits plans only, and recomputes rather than trusting checkpoint summaries', () => {
    const first = start();
    const draft = deliver(first, 'draft', true);
    expect(draft.output.workProduct).toMatchObject({ status: 'draft', testOnly: true });
    expect(draft.output.documentModel).toMatchObject({
      artifactStage: 'plan-only-no-files-created', workProduct: { status: 'draft', testOnly: true },
      publication: { externalSubmission: false },
    });
    expect(draft.output.report.content).toContain('TEST ONLY');
    for (const artifact of draft.output.documentModel!.artifacts) {
      expect(artifact).not.toHaveProperty('path');
      expect(artifact).not.toHaveProperty('size');
      expect(artifact).not.toHaveProperty('sha256');
    }
    expect(draft.output).not.toHaveProperty('publicationReceipt');

    const reviewed = reviewAll(first);
    const tampered = {
      ...structuredClone(reviewed.checkpoint),
      report: { content: '伪造通过报告' }, qa: { readyForFinalDelivery: true }, sourceFingerprint: '0'.repeat(64),
    } as unknown as IpCnEngineOutput['checkpoint'];
    const final = deliver({ ...reviewed, checkpoint: tampered }, 'final');
    expect(final.output.report.content).not.toContain('伪造通过报告');
    expect(final.output.sourceFingerprint).toBe(reviewed.output.sourceFingerprint);
    expect(final.output.sourceFingerprint).toMatch(/^[a-f0-9]{64}$/);
    expect(final.output.documentModel?.workProduct.status).toBe('final');
    expect(final.output.documentModel?.artifacts.map((artifact) => artifact.kind)).toEqual(['json', 'markdown', 'docx', 'pdf']);
  });
});
