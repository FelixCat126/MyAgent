import { describe, expect, it } from 'vitest';
import { runTaxEngine } from '../../src/tax/engine';
import { cells, expense, line, runInput } from './fixtures';

describe('tax-cn revisions and human review', () => {
  it('creates the next revision with explicit changes while preserving history', () => {
    const previous = runTaxEngine(runInput());
    const revised = runTaxEngine({
      ...runInput(), operation: 'revise', requestId: 'tax-test-r2', revision: 2,
      revisionReason: '补充期初留抵和利润依据', changedAt: 1,
      changes: {
        openingCredit: { amount: '10.00', sourceCell: { sourceId: 'fixture-vat', sheet: '增值税', cell: 'B2', address: '增值税!B2', field: 'openingCredit' } },
        enterprise: {
          accountingProfit: { amount: '2000.00', sourceCell: { sourceId: 'fixture-cit', sheet: '企税', cell: 'B2', address: '企税!B2', field: 'accountingProfit' } },
          revenueAmount: { amount: '10000.00', sourceCell: { sourceId: 'fixture-cit', sheet: '企税', cell: 'B3', address: '企税!B3', field: 'revenueAmount' } },
        },
      },
    }, previous.checkpoint);
    expect(revised.output.result.revision).toBe(2);
    expect(revised.output.result.parentRequestId).toBe('tax-test-r1');
    expect(revised.output.result.revisionHistory).toHaveLength(1);
    expect(revised.output.result.reviewDecisions).toEqual(previous.output.result.reviewDecisions);
    expect(revised.output.result.calculation.vat.openingCredit).toBe('10.00');
    expect(revised.output.result.calculation.enterprise.accountingProfit).toBe('2000.00');
    expect(revised.output.result.calculation.enterprise.adjustedIncome).toBe('2870.00');
    expect(revised.checkpoint.revision).toBe(2);
  });

  it('rejects stale revisions, reused request IDs and empty changes', () => {
    const previous = runTaxEngine(runInput());
    expect(() => runTaxEngine({ ...runInput(), operation: 'revise', revision: 1, requestId: 'different', revisionReason: 'old revision', changedAt: 1, changes: { openingCredit: { amount: '1', sourceCell: cells('增值税', 2, ['openingCredit'])[0]! } } }, previous.checkpoint)).toThrow('下一 revision');
    expect(() => runTaxEngine({ ...runInput(), operation: 'revise', revision: 2, requestId: 'tax-test-r1', revisionReason: 'same request', changedAt: 1, changes: { openingCredit: { amount: '1', sourceCell: { sourceId: 'fixture-vat', sheet: '增值税', cell: 'B2', address: '增值税!B2', field: 'openingCredit' } } } }, previous.checkpoint)).toThrow('新的 requestId');
    expect(() => runTaxEngine({ ...runInput(), operation: 'revise', revision: 2, requestId: 'tax-test-r2', revisionReason: 'no changes', changedAt: 1, changes: {} }, previous.checkpoint)).toThrow('至少包含一项');
  });

  it('detaches old table sources when the complete line set is replaced', () => {
    const previous = runTaxEngine(runInput());
    const revised = runTaxEngine({
      ...runInput(), operation: 'revise', requestId: 'tax-test-r2', revision: 2,
      revisionReason: '替换完整行集', changedAt: 2,
      changes: { lines: [line({ id: 'NEW-ONLY', amount: '100.00', taxCode: 'TEST-A' })], expenses: [expense({ id: 'NEW-EXPENSE', category: 'FULL' })] },
    }, previous.checkpoint);
    expect(revised.output.result.calculation.lines.map((line) => line.id)).toEqual(['NEW-ONLY']);
    expect(revised.output.result.calculation.expenses.map((line) => line.id)).toEqual(['NEW-EXPENSE']);
    expect(revised.checkpoint.caseData.sources).toEqual([]);
  });

  it('appends immutable issue decisions and rejects duplicate or revision-required shortcuts', () => {
    const input = runInput();
    input.lines!.push(line({ id: 'UNKNOWN', amount: '10.00', taxCode: 'UNKNOWN' }));
    const previous = runTaxEngine(input);
    const reviewed = runTaxEngine({
      ...input, operation: 'review',
      review: {
        issueIds: ['VAT_RULE_NOT_FOUND:UNKNOWN'], decision: 'rejected', reason: '税码来源未确认', reviewer: 'TEST-REVIEWER', decidedAt: 2, expectedRevision: 1,
        fingerprints: [{ issueId: 'VAT_RULE_NOT_FOUND:UNKNOWN', fingerprint: previous.output.result.calculation.issues.find((issue) => issue.id === 'VAT_RULE_NOT_FOUND:UNKNOWN')!.fingerprint }],
      },
    }, previous.checkpoint);
    expect(reviewed.output.result.review.rejectedIssueIds).toContain('VAT_RULE_NOT_FOUND:UNKNOWN');
    expect(reviewed.output.result.reviewDecisions[0]).toMatchObject({ decision: 'rejected', revision: 1, decidedAt: 2 });
    expect(reviewed.output.result.review.readyForDelivery).toBe(false);
    expect(() => runTaxEngine({ ...input, operation: 'review', review: { issueIds: ['VAT_RULE_NOT_FOUND:UNKNOWN'], decision: 'acknowledged', reason: '重复决定', reviewer: 'TEST-REVIEWER', decidedAt: 3, expectedRevision: 1, fingerprints: [{ issueId: 'VAT_RULE_NOT_FOUND:UNKNOWN', fingerprint: reviewed.output.result.calculation.issues.find((issue) => issue.id === 'VAT_RULE_NOT_FOUND:UNKNOWN')!.fingerprint }] } }, reviewed.checkpoint)).toThrow('不可变决定');
    expect(() => runTaxEngine({ ...input, operation: 'review', review: { issueIds: ['SYNTHETIC_RULES'], decision: 'acknowledged', reason: '试图忽略测试边界', reviewer: 'TEST-REVIEWER', decidedAt: 3, expectedRevision: 1, fingerprints: [{ issueId: 'SYNTHETIC_RULES', fingerprint: reviewed.output.result.calculation.issues.find((issue) => issue.id === 'SYNTHETIC_RULES')!.fingerprint }] } }, reviewed.checkpoint)).toThrow('必须修订');
    expect(() => runTaxEngine({ ...input, operation: 'deliver', delivery: { generationId: 'blocked-by-rejected', mode: 'final' } }, reviewed.checkpoint)).toThrow('交付被阻止');
  });
});
