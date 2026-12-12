import { describe, expect, it } from 'vitest';
import { runRolePackTests, validateRolePackData } from '../../../src/features/rolePacks/evaluator';
import { FINANCE_CN_ROLE_PACK } from '../role-pack-source';
import type { FinanceEngineInput, FinanceRunResult } from '../src/engine-types';
import { runFinanceEngine } from '../src/engine';
import { financeChangedSource, financeEvidence, financeRunInput, financeSourceRevisionInput } from './fixtures';
import { deriveFinanceOpening } from '../src/stable';

function expectValid(schemaId: string, value: unknown): void {
  const issues = validateRolePackData(FINANCE_CN_ROLE_PACK.schemas[schemaId], value);
  expect(issues, `${schemaId}: ${issues.map((issue) => `${issue.path} ${issue.code}`).join('; ')}`).toEqual([]);
}

function expectRunResult(value: FinanceRunResult): void {
  expectValid('finance-reconciliation-result', value);
}

describe('finance-cn public role schemas match the real engine', () => {
  it('accepts actual run, review, revise and final deliver outputs', () => {
    const runInput = financeRunInput();
    runInput.sources![0].table!.rows[2][4].value = '2025-12-31';
    expectValid('finance-reconciliation-input', runInput);

    const run = runFinanceEngine(runInput);
    expectRunResult(run.output.result);
    expect(run.output.result.reconciliation.deferredItems).toEqual([
      expect.objectContaining({ recordId: 'I2', reason: 'outside-period' }),
    ]);
    expect(run.output.result.issues).toContainEqual(expect.objectContaining({
      code: 'outside-period', severity: 'warning', status: 'pending',
    }));
    expect(run.output.result.reviewSummary.reviseRequiredCount).toBe(0);

    const reviewInput: FinanceEngineInput = {
      operation: 'review', requestId: runInput.requestId, revision: 1,
      decisions: run.output.result.issues.map((issue, index) => ({
        issueId: issue.id,
        fingerprint: issue.fingerprint,
        issueRevision: issue.revision,
        decision: 'reviewed',
        reviewer: '财务复核员',
        reason: '已核对当前来源、期间边界与剩余余额',
        decidedAt: 100 + index,
      })),
    };
    expectValid('finance-reconciliation-input', reviewInput);
    const reviewed = runFinanceEngine(reviewInput, run.checkpoint);
    expectRunResult(reviewed.output.result);
    expect(reviewed.output.result.reviewSummary.readyForFinalDelivery).toBe(true);

    const deliveryInput: FinanceEngineInput = {
      operation: 'deliver', requestId: runInput.requestId, revision: 1,
      delivery: { generationId: 'schema-draft-after-review', mode: 'draft' },
    };
    expectValid('finance-reconciliation-input', deliveryInput);
    const delivered = runFinanceEngine(deliveryInput, reviewed.checkpoint);
    expectRunResult(delivered.output.result);
    expectValid('finance-delivery-record', delivered.output.delivery);
    expect(delivered.output.delivery).toMatchObject({
      generationId: 'schema-draft-after-review', mode: 'draft',
      review: { readyForFinalDelivery: true },
    });
    expect(delivered.output.result.deliveryPreparations).toContainEqual(delivered.output.delivery);

    const publicationPlan = delivered.output.delivery!;
    const publicationNames = [
      ...publicationPlan.archive.entries.map((entry) => entry.name),
      publicationPlan.archive.manifest.name,
      publicationPlan.archive.name,
    ];
    const recorded = runFinanceEngine({
      action: 'record-publication', published: true, externalSubmission: false,
      generationId: 'schema-draft-after-review', mode: 'draft', testDraft: false,
      readyForFinalDelivery: true,
      classification: publicationPlan.archive.manifest.content.classification,
      artifacts: publicationNames.map((name, index) => ({
        name, path: `/published/${name}`, sha256: 'a'.repeat(64), size: 40 + index, type: 'application/octet-stream',
      })),
    } as unknown as FinanceEngineInput, delivered.checkpoint);
    expectRunResult(recorded.output.result);
    expect(recorded.output.result.publications[0]).toMatchObject({ mode: 'draft', testDraft: false, scope: 'redacted-summary' });

    const reviseInput: FinanceEngineInput = {
      operation: 'revise', requestId: 'finance-request-v2', revision: 2,
      amountOverrides: [{
        kind: 'bank', recordId: 'B1', amount: '60.00', reason: '复核原流水并创建下一 revision',
      }],
    };
    expectValid('finance-reconciliation-input', reviseInput);
    const revised = runFinanceEngine(reviseInput, reviewed.checkpoint);
    expectRunResult(revised.output.result);
    expect(revised.output.result).toMatchObject({
      requestId: 'finance-request-v2', parentRequestId: runInput.requestId, revision: 2,
      amountOverrides: [{ kind: 'bank', recordId: 'B1', revision: 2 }],
    });
  });

  it('accepts actual opening evidence and carried opening items in a later run', () => {
    const previous = runFinanceEngine(financeRunInput()).output.result;
    const { openingEvidence, openingItems } = deriveFinanceOpening(previous);

    const nextInput = financeRunInput();
    nextInput.requestId = 'finance-opening-request-v1';
    nextInput.period = { id: '2026-02', start: '2026-02-01', end: '2026-02-28' };
    nextInput.openingEvidence = openingEvidence;
    nextInput.openingItems = openingItems;
    for (const source of nextInput.sources!) {
      source.table!.rows = source.table!.rows.slice(0, 1);
      source.table!.totalRows = 1;
      source.range = source.kind === 'invoice' ? 'A1:E1' : source.kind === 'bank' ? 'A1:F1' : 'A1:C1';
      source.table!.range = source.range;
    }
    expectValid('finance-reconciliation-input', nextInput);

    const next = runFinanceEngine(nextInput);
    expectRunResult(next.output.result);
    expect(next.output.result.reconciliation.openingEvidence).toEqual(openingEvidence);
    expect(next.output.result.reconciliation.openingItems).toHaveLength(openingItems.length);
    expect(next.output.result.reconciliation.balances).toContainEqual(expect.objectContaining({
      origin: 'opening', carriedFrom: expect.objectContaining({ lineageId: previous.lineageId }),
    }));
  });

  it('accepts actual sourced pending actions and their conserved result projection', () => {
    const first = runFinanceEngine(financeRunInput());
    const closing = first.output.result.reconciliation.closingItems!.find((item) => item.recordId === 'I2')!;
    const reviseInput: FinanceEngineInput = {
      operation: 'revise', requestId: 'schema-pending-v2', revision: 2,
      pendingActions: [{
        id: 'SCHEMA-CLEAR-I2', closingItemId: closing.id, kind: 'write-off', amount: '9.99', pendingReason: 'missing-evidence',
        ownerId: 'SCHEMA-OWNER', dueOn: '2026-02-05', actionOn: '2026-01-31', note: 'TEST-ONLY 人工核销，不过账',
        reviewer: 'SCHEMA-REVIEWER', reviewedAt: '2026-01-31T12:00:00Z',
        source: { sourceId: 'invoice-source', sheet: '发票', cell: 'A3', address: '发票!A3', field: 'id' },
        evidence: financeEvidence('invoice-source', 'EVID-I2-PRIMARY', 'REF-I2-PRIMARY', '9.99', 'credit'),
      }],
    };
    expectValid('finance-reconciliation-input', reviseInput);
    const revised = runFinanceEngine(reviseInput, first.checkpoint);
    expectRunResult(revised.output.result);
    expect(revised.output.result.reconciliation.pendingResolution).toMatchObject({ clearedAmount: '9.99', remainingAmount: '4040.00', conserved: true });
  });

  it('accepts actual source-revision payloads/results and rejects non-ledger amount-override kinds', () => {
    const first = runFinanceEngine(financeRunInput());
    const invoice = financeChangedSource(first.checkpoint, 'invoice-source');
    invoice.table!.rows[2]![2]!.value = '12.34';
    const input = financeSourceRevisionInput(first.checkpoint, [{ operation: 'replace', source: invoice }]);
    const { action: _adapterAction, ...publicInput } = input;
    expectValid('finance-reconciliation-input', publicInput);
    const revised = runFinanceEngine(input, first.checkpoint);
    expectRunResult(revised.output.result);
    expect(revised.output.result.sourceRevisions[0]).toMatchObject({
      operation: 'replace', sourceId: 'invoice-source', revision: 2,
      source: { provenance: { sha256: invoice.provenance!.sha256 } },
    });

    const invalidAmount: FinanceEngineInput = {
      operation: 'revise', requestId: 'unsupported-amount-kind', revision: 2,
      amountOverrides: [{ kind: 'accounts', recordId: '1001', amount: '1.00', reason: '不支持的金额覆盖语义' }],
    };
    expect(validateRolePackData(FINANCE_CN_ROLE_PACK.schemas['finance-reconciliation-input'], invalidAmount)).not.toEqual([]);
  });

  it('keeps the existing deterministic RolePack check and eval mechanism working', () => {
    const result = runRolePackTests(FINANCE_CN_ROLE_PACK, 1234);
    expect(result.cases.filter((item) => !item.passed)).toEqual([]);
    expect(result).toMatchObject({
      rolePackId: 'finance-cn', version: '2.0.0', passed: true,
      total: FINANCE_CN_ROLE_PACK.evalCases.length,
      passedCount: FINANCE_CN_ROLE_PACK.evalCases.length,
      testedAt: 1234,
    });
  });
});
