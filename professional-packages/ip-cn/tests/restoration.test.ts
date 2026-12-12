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
import { patentProcedureInput, patentRestorationInput } from './fixtures';

function start(input: PatentClaimChartInput): IpCnEngineOutput {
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
      decision: 'acknowledge' as const, reviewer: 'TEST-ONLY-RESTORATION-QA', reason: '核对当前负面事实、恢复日期与冻结来源',
    })),
    ...current.reviewItems.map((item) => ({
      targetType: 'analysis' as const, targetId: item.id, fingerprint: item.fingerprint, revision: item.revision,
      decision: 'adopt' as const, reviewer: 'TEST-ONLY-RESTORATION-ATTORNEY', reason: '人工采用当前工作底稿',
    })),
  ];
  mutate?.(patentProcedure);
  const claimRows = Object.fromEntries(chart(output).rows.map((row) => [row.id, {
    status: 'confirmed' as const, subjectRevision: row.review.subjectRevision,
    reviewer: 'TEST-ONLY-RESTORATION-CLAIM', note: '仅确认当前定位',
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

describe('patent procedural deadline restoration 1.4.0', () => {
  it('records an unrequested evidence-complete missed deadline as acknowledgeable QA and permits draft only', () => {
    const input = patentRestorationInput();
    delete input.procedure!.proceduralDeadlines[0].restoration;
    const first = start(input);
    const deadline = procedure(first).proceduralDeadlines[0];
    expect(deadline).toMatchObject({ status: 'missed', responseClosureStatus: 'open' });
    expect(deadline.restoration).toBeUndefined();
    expect(procedure(first).qaIssues).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'PROCEDURAL_DEADLINE_MISSED', severity: 'warning', resolution: 'acknowledge', status: 'pending' }),
    ]));
    expect(procedure(first).currentReview.finalDeliveryBlockers).toContain('RESTORATION_NOT_GRANTED:deadline-1');
    expect(deliver(first, 'restoration-unrequested-draft').output.workProduct.status).toBe('draft');

    const reviewed = reviewAll(first);
    expect(procedure(reviewed).qaIssues.find((issue) => issue.code === 'PROCEDURAL_DEADLINE_MISSED')?.status).toBe('acknowledged');
    expect(procedure(reviewed).currentReview.readyForFinalDelivery).toBe(false);
    expect(() => deliver(reviewed, 'restoration-unrequested-final', 'final')).toThrow(/RESTORATION_NOT_GRANTED:deadline-1/);
    expect(reviewed.output.workbook.sheets.find((sheet) => sheet.name === '权利恢复')?.rows[0]).toContain('not-requested');
  });

  it('records pending and rejected restoration with drafts but keeps explicit final blockers after review', () => {
    for (const outcome of ['pending', 'rejected'] as const) {
      const first = start(patentRestorationInput(outcome));
      const restoration = procedure(first).proceduralDeadlines[0].restoration!;
      expect(restoration).toMatchObject({
        outcome, resolvedRequestedAt: { orderable: true }, resolvedRequestDueAt: { orderable: true },
        resolvedSources: [expect.objectContaining({ sourceId: 'SOURCE-1', locator: '恢复权利请求及结果通知书首页' })],
      });
      expect(deliver(first, `restoration-${outcome}-draft`).output.workProduct.status).toBe('draft');
      const reviewed = reviewAll(first);
      expect(procedure(reviewed).currentReview.readyForFinalDelivery).toBe(false);
      expect(procedure(reviewed).currentReview.finalDeliveryBlockers).toContain('RESTORATION_NOT_GRANTED:deadline-1');
      expect(() => deliver(reviewed, `restoration-${outcome}-final`, 'final')).toThrow(/RESTORATION_NOT_GRANTED/);
      expect(procedure(reviewed).proceduralDeadlines[0].status).toBe('missed');
    }
  });

  it('allows granted final only after current fingerprint acknowledgement without completing or closing other deadlines', () => {
    const input = patentRestorationInput('granted');
    input.procedure!.proceduralDeadlines = [...input.procedure!.proceduralDeadlines, {
      id: 'deadline-other', title: 'TEST-ONLY 其他期限', dueAt: '2027-02-01', status: 'pending',
      sourceRefs: [{ sourceId: 'SOURCE-1', locator: '其他通知书期限栏', excerpt: '其他期限' }],
    }];
    const first = start(input);
    const withoutGrantReview = reviewAll(first, (decisions) => {
      const index = decisions.findIndex((decision) => decision.targetId === 'procedure:deadline-1:restoration-granted');
      decisions.splice(index, 1);
    });
    expect(procedure(withoutGrantReview).currentReview.finalDeliveryBlockers).toContain('RESTORATION_NOT_GRANTED:deadline-1');
    expect(() => deliver(withoutGrantReview, 'restoration-grant-unreviewed-final', 'final')).toThrow(/RESTORATION_NOT_GRANTED/);

    const reviewed = reviewAll(first);
    expect(procedure(reviewed).qaIssues.find((issue) => issue.code === 'RESTORATION_GRANTED')?.status).toBe('acknowledged');
    expect(procedure(reviewed).currentReview.readyForFinalDelivery).toBe(true);
    const final = deliver(reviewed, 'restoration-granted-final', 'final');
    const deadlines = procedure(final).proceduralDeadlines;
    expect(deadlines[0]).toMatchObject({
      status: 'missed', responseClosureStatus: 'open',
      restoration: { outcome: 'granted', resolvedOutcomeAt: { orderable: true } },
    });
    expect(deadlines[1]).toMatchObject({ id: 'deadline-other', status: 'pending', responseClosureStatus: 'open' });
    expect(procedure(final).currentResponseDelivery).toMatchObject({
      status: 'not-recorded', officialAcceptanceInferred: false, proceduralOutcomeInferred: false,
    });
    expect(final.output.report.content).toContain('granted 不将原 missed 期限改写为 completed，不关闭其他期限');
    expect(final.output.qa.sourceIdentities.some((source) => source.locator === '恢复权利请求及结果通知书首页')).toBe(true);
    expect(final.output.workbook.sheets.find((sheet) => sheet.name === '权利恢复')?.rows[0]).not.toContain('RESTORATION_NOT_GRANTED:deadline-1');
  });

  it('keeps missing deadline/restoration sources and invalid frozen sources revise-only and fail closed', () => {
    const cases: Array<[string, (input: PatentClaimChartInput) => void]> = [
      ['PROCEDURAL_DEADLINE_UNRESOLVED', (input) => { delete input.procedure!.proceduralDeadlines[0].dueAt; }],
      ['PROCEDURAL_DEADLINE_UNRESOLVED', (input) => { input.procedure!.proceduralDeadlines[0].sourceRefs = []; }],
      ['RESTORATION_SOURCE_REQUIRED', (input) => { input.procedure!.proceduralDeadlines[0].restoration!.sourceRefs = []; }],
      ['SOURCE_NOT_FROZEN', (input) => {
        input.procedure!.proceduralDeadlines[0].restoration!.sourceRefs = [{ sourceId: 'NOT-FROZEN', locator: '不存在的来源' }];
      }],
    ];
    for (const [code, mutate] of cases) {
      const input = patentRestorationInput('granted');
      mutate(input);
      const first = start(input);
      expect(procedure(first).qaIssues).toEqual(expect.arrayContaining([
        expect.objectContaining({ code, severity: 'error', resolution: 'revise' }),
      ]));
      expect(procedure(first).currentReview.finalDeliveryBlockers).toContain('RESTORATION_NOT_GRANTED:deadline-1');
      expect(() => reviewAll(first)).toThrow(/不可 acknowledge/);
      expect(() => deliver(first, `restoration-invalid-source-${code}`, 'final')).toThrow(/正式答复\/final 交付被阻止/);
    }
  });

  it('fails closed for invalid or inverted dates, missing granted outcomeAt and non-missed restoration', () => {
    const cases: Array<[string, (input: PatentClaimChartInput) => void]> = [
      ['RESTORATION_REQUEST_DATE_REQUIRED', (input) => { input.procedure!.proceduralDeadlines[0].restoration!.requestedAt = '2027-02-30'; }],
      ['RESTORATION_REQUEST_DUE_DATE_INVALID', (input) => { input.procedure!.proceduralDeadlines[0].restoration!.requestDueAt = '2027-01-10T10:00:00'; }],
      ['RESTORATION_OUTCOME_DATE_REQUIRED', (input) => { delete input.procedure!.proceduralDeadlines[0].restoration!.outcomeAt; }],
      ['RESTORATION_DATE_ORDER_INVALID', (input) => { input.procedure!.proceduralDeadlines[0].restoration!.requestDueAt = '2027-01-09'; }],
      ['RESTORATION_DATE_ORDER_INVALID', (input) => { input.procedure!.proceduralDeadlines[0].restoration!.outcomeAt = '2027-01-09'; }],
      ['RESTORATION_REQUIRES_MISSED_DEADLINE', (input) => { input.procedure!.proceduralDeadlines[0].status = 'pending'; }],
    ];
    for (const [code, mutate] of cases) {
      const input = patentRestorationInput('granted');
      mutate(input);
      const first = start(input);
      expect(procedure(first).qaIssues).toEqual(expect.arrayContaining([
        expect.objectContaining({ code, severity: 'error', resolution: 'revise' }),
      ]));
      expect(() => reviewAll(first)).toThrow(/不可 acknowledge/);
      expect(() => deliver(first, `restoration-invalid-date-${code}`, 'final')).toThrow(/正式答复\/final 交付被阻止/);
    }
  });

  it('accepts a granted record without requestDueAt rather than deriving a statutory two-month checkpoint', () => {
    const input = patentRestorationInput('granted');
    delete input.procedure!.proceduralDeadlines[0].restoration!.requestDueAt;
    const reviewed = reviewAll(start(input));
    expect(procedure(reviewed).proceduralDeadlines[0].restoration).toMatchObject({
      outcome: 'granted', resolvedRequestDueAt: { orderable: false },
    });
    expect(procedure(reviewed).currentReview.readyForFinalDelivery).toBe(true);
    const final = deliver(reviewed, 'restoration-no-derived-request-due', 'final');
    expect(final.output.report.content).toContain('未提供（不推定两个月）');
  });

  it('leaves legacy non-missed inputs without restoration QA, report or workbook projections', () => {
    const first = start(patentProcedureInput());
    expect(procedure(first).proceduralDeadlines[0]).not.toHaveProperty('restoration');
    expect(procedure(first).qaIssues.some((issue) => issue.code.startsWith('RESTORATION_'))).toBe(false);
    expect(first.output.report.content).not.toContain('权利恢复');
    expect(first.output.workbook.sheets.some((sheet) => sheet.name === '权利恢复')).toBe(false);
    const repeated = start(patentProcedureInput());
    expect(repeated.output.sourceFingerprint).toBe(first.output.sourceFingerprint);
    expect(procedure(repeated).responseFingerprint).toBe(procedure(first).responseFingerprint);
    expect(repeated.output.report.content).toBe(first.output.report.content);
    expect(repeated.output.workbook).toEqual(first.output.workbook);
  });
});
