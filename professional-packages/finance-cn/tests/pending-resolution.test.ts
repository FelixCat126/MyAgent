import { describe, expect, it } from 'vitest';
import { runFinanceEngine } from '../src/engine';
import type { FinancePendingActionInput, FinanceSourceRef } from '../src/types';
import { financeEvidence, financeRunInput } from './fixtures';
import { deriveFinanceOpening } from '../src/stable';

function source(sourceId: 'invoice-source' | 'bank-source'): FinanceSourceRef {
  return sourceId === 'invoice-source'
    ? { sourceId, sheet: '发票', cell: 'A3', address: '发票!A3', field: 'id' }
    : { sourceId, sheet: '银行', cell: 'A3', address: '银行!A3', field: 'id' };
}

function action(id: string, closingItemId: string, kind: FinancePendingActionInput['kind'], amount: string, overrides: Partial<FinancePendingActionInput> = {}): FinancePendingActionInput {
  const clearing = ['receipt', 'payment', 'refund', 'write-off'].includes(kind);
  const sourceId = overrides.source?.sourceId === 'bank-source' ? 'bank-source' : 'invoice-source';
  const slot = amount === '1.00' ? 1 : amount === '10.00' ? 2 : 0;
  const evidence = clearing ? financeEvidence(
    sourceId,
    sourceId === 'bank-source' ? 'EVID-B2-PRIMARY' : `EVID-I2-${slot === 1 ? 'SECONDARY' : slot === 2 ? 'EXCESS' : 'PRIMARY'}`,
    sourceId === 'bank-source' ? 'REF-B2-PRIMARY' : `REF-I2-${slot === 1 ? 'SECONDARY' : slot === 2 ? 'EXCESS' : 'PRIMARY'}`,
    amount, 'credit', '2026-01-31', sourceId === 'bank-source' ? 0 : slot,
  ) : undefined;
  return {
    id, closingItemId, kind, amount, pendingReason: 'missing-evidence', ownerId: 'OWNER-FINANCE-1',
    dueOn: '2026-02-05', actionOn: '2026-01-31', note: 'TEST-ONLY 用户提供处置证据与理由',
    reviewer: 'TEST-FINANCE-REVIEWER', reviewedAt: '2026-01-31T12:00:00Z', source: source('invoice-source'),
    ...(evidence ? { evidence } : {}), ...overrides,
  };
}

function closingId(run: ReturnType<typeof runFinanceEngine>, recordId: string): string {
  const item = run.output.result.reconciliation.closingItems?.find((entry) => entry.recordId === recordId);
  if (!item) throw new Error(`missing closing item ${recordId}`);
  return item.id;
}

describe('finance pending follow-up, clearing, reversal and next-period carry-forward', () => {
  it('tracks reason, owner, due date, age and evidence while conserving partial clearing', () => {
    const first = runFinanceEngine(financeRunInput());
    const i1 = closingId(first, 'I1');
    const i2 = closingId(first, 'I2');
    const b2 = closingId(first, 'B2');
    const revised = runFinanceEngine({
      operation: 'revise', requestId: 'finance-pending-v2', revision: 2,
      pendingActions: [
        action('FOLLOW-I1', i1, 'follow-up', '0.00', { pendingReason: 'partial-match', dueOn: '2026-01-15', source: { ...source('invoice-source'), cell: 'A2', address: '发票!A2' } }),
        action('EVIDENCE-I2', i2, 'supplement-evidence', '0.00'),
        action('WRITE-OFF-I2', i2, 'write-off', '9.99'),
        action('RECEIPT-B2', b2, 'receipt', '1000.00', { source: source('bank-source') }),
      ],
    }, first.checkpoint);
    const reconciliation = revised.output.result.reconciliation;
    expect(reconciliation.pendingResolution).toMatchObject({
      asOf: '2026-01-31', clearedAmount: '1009.99', remainingAmount: '3040.00', openCount: 2, clearedCount: 1,
      conserved: true, externalPosting: false, bankExecution: false,
    });
    expect(reconciliation.pendingResolution?.states).toEqual(expect.arrayContaining([
      expect.objectContaining({ closingItemId: i1, pendingReason: 'partial-match', ownerId: 'OWNER-FINANCE-1', dueOn: '2026-01-15', ageDays: 21, overdue: true, remainingAmount: '40.00', status: 'open' }),
      expect.objectContaining({ closingItemId: i2, originalAmount: '9.99', clearedAmount: '9.99', remainingAmount: '0.00', status: 'cleared', actionIds: ['EVIDENCE-I2', 'WRITE-OFF-I2'] }),
      expect.objectContaining({ closingItemId: b2, originalAmount: '4000.00', clearedAmount: '1000.00', remainingAmount: '3000.00', status: 'partially-cleared' }),
    ]));
    expect(reconciliation.periodConservation).toMatchObject({
      invoice: { openingAmount: '0.00', currentAmount: '109.99', allocatedAmount: '60.00', resolvedAmount: '9.99', closingAmount: '40.00', difference: '0.00', conserved: true },
      bank: { openingAmount: '0.00', currentAmount: '4060.00', allocatedAmount: '60.00', resolvedAmount: '1000.00', closingAmount: '3000.00', difference: '0.00', conserved: true },
    });
    expect(reconciliation.closingItems?.map((item) => item.recordId)).toEqual(expect.arrayContaining(['I1', 'B2']));
    expect(reconciliation.closingItems?.some((item) => item.recordId === 'I2')).toBe(false);
    expect(revised.output.result.report.workbook.sheets.map((sheet) => sheet.name)).toEqual(expect.arrayContaining(['未决处置状态', '未决处理链']));
    expect(revised.output.result.report.markdown).toContain('WRITE-OFF-I2');
    expect(revised.output.result.report.markdown).toContain('不表示自动过账、银行执行或外部核销');
  });

  it('rejects excess, source-less or mixed clearing and reverses only the full original action', () => {
    const first = runFinanceEngine(financeRunInput());
    const i2 = closingId(first, 'I2');
    expect(() => runFinanceEngine({
      operation: 'revise', requestId: 'excess-clearing', revision: 2,
      pendingActions: [action('EXCESS-I2', i2, 'write-off', '10.00')],
    }, first.checkpoint)).toThrow('超过当前未决余额');
    expect(() => runFinanceEngine({
      operation: 'revise', requestId: 'unknown-source-clearing', revision: 2,
      pendingActions: [action('UNKNOWN-SOURCE', i2, 'write-off', '9.99', { source: { ...source('invoice-source'), sourceId: 'not-authorized' } })],
    }, first.checkpoint)).toThrow('不在当前授权来源');
    expect(() => runFinanceEngine({
      operation: 'revise', requestId: 'mixed-clearing', revision: 2,
      pendingActions: [action('MIXED-I2', i2, 'write-off', '9.99')],
      manualAllocations: [{ groupId: 'mixed', invoiceId: 'I1', bankTransactionId: 'B2', amount: '1.00', reason: '不得混合' }],
    }, first.checkpoint)).toThrow('独立创建 revision');

    const cleared = runFinanceEngine({
      operation: 'revise', requestId: 'finance-clear-v2', revision: 2,
      pendingActions: [action('CLEAR-I2', i2, 'write-off', '9.99')],
    }, first.checkpoint);
    expect(() => runFinanceEngine({
      operation: 'revise', requestId: 'partial-reversal', revision: 3,
      pendingActions: [action('REVERSE-PART', i2, 'clearing-reversal', '1.00', { reversesActionId: 'CLEAR-I2' })],
    }, cleared.checkpoint)).toThrow('全额冲回');
    const reversed = runFinanceEngine({
      operation: 'revise', requestId: 'finance-reverse-v3', revision: 3,
      pendingActions: [action('REVERSE-CLEAR-I2', i2, 'clearing-reversal', '9.99', { reversesActionId: 'CLEAR-I2' })],
    }, cleared.checkpoint);
    expect(reversed.output.result.reconciliation.pendingResolution).toMatchObject({ clearedAmount: '0.00', remainingAmount: '4049.99', openCount: 3, clearedCount: 0 });
    expect(reversed.output.result.reconciliation.pendingResolution?.actions).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'CLEAR-I2', reversedByActionId: 'REVERSE-CLEAR-I2' }),
      expect.objectContaining({ id: 'REVERSE-CLEAR-I2', reversesActionId: 'CLEAR-I2' }),
    ]));
    expect(reversed.output.result.reconciliation.periodConservation?.invoice).toMatchObject({ resolvedAmount: '0.00', closingAmount: '49.99', conserved: true });
    expect(() => runFinanceEngine({
      operation: 'revise', requestId: 'duplicate-reversal', revision: 4,
      pendingActions: [action('REVERSE-AGAIN', i2, 'clearing-reversal', '9.99', { reversesActionId: 'CLEAR-I2' })],
    }, reversed.checkpoint)).toThrow('已被反向处置');
  });

  it('carries only actual remaining balances into the next period with their original evidence chain', () => {
    const first = runFinanceEngine(financeRunInput());
    const i2 = closingId(first, 'I2');
    const b2 = closingId(first, 'B2');
    const cleared = runFinanceEngine({
      operation: 'revise', requestId: 'finance-clear-before-carry', revision: 2,
      pendingActions: [
        action('CLEAR-BEFORE-CARRY-I2', i2, 'write-off', '9.99'),
        action('CLEAR-BEFORE-CARRY-B2', b2, 'receipt', '1000.00', { source: source('bank-source') }),
      ],
    }, first.checkpoint);
    const previous = cleared.output.result;
    const nextInput = financeRunInput();
    nextInput.requestId = 'finance-next-period-after-clearing';
    nextInput.period = { id: '2026-02', start: '2026-02-01', end: '2026-02-28' };
    for (const source of nextInput.sources ?? []) {
      source.table!.rows = source.table!.rows.slice(0, 1);
      source.table!.totalRows = 1;
    }
    const opening = deriveFinanceOpening(previous);
    nextInput.openingEvidence = opening.openingEvidence;
    nextInput.openingItems = opening.openingItems;
    const next = runFinanceEngine(nextInput);
    expect(nextInput.openingItems).toHaveLength(2);
    expect(nextInput.openingItems?.some((item) => item.record.id === 'I2')).toBe(false);
    expect(nextInput.openingItems).toEqual(expect.arrayContaining([
      expect.objectContaining({ record: expect.objectContaining({ id: 'B2' }), amount: '3000.00', carriedFrom: expect.objectContaining({ revision: 2 }) }),
    ]));
    expect(next.output.result.reconciliation.periodConservation).toMatchObject({
      invoice: { openingAmount: '40.00', currentAmount: '0.00', resolvedAmount: '0.00', closingAmount: '40.00', conserved: true },
      bank: { openingAmount: '3000.00', currentAmount: '0.00', resolvedAmount: '0.00', closingAmount: '3000.00', conserved: true },
    });
    expect(next.output.result.reconciliation.pendingResolution?.states.every((state) => state.source.sourceId)).toBe(true);
  });

  it('fails closed for post-period clearing and reversal without reducing next-period carry-forward', () => {
    const first = runFinanceEngine(financeRunInput());
    const i2 = closingId(first, 'I2');
    const followed = runFinanceEngine({
      operation: 'revise', requestId: 'finance-post-period-follow-up', revision: 2,
      pendingActions: [action('FOLLOW-AFTER-END-I2', i2, 'follow-up', '0.00', {
        actionOn: '2026-02-01', reviewedAt: '2026-02-01T12:00:00Z', pendingReason: 'counterparty-review',
      })],
    }, first.checkpoint);
    expect(followed.output.result.reconciliation.pendingResolution).toMatchObject({
      clearedAmount: '0.00', remainingAmount: '4049.99', conserved: true,
    });
    expect(followed.output.result.reconciliation.pendingResolution?.states).toContainEqual(expect.objectContaining({
      closingItemId: i2, pendingReason: 'counterparty-review', remainingAmount: '9.99', actionIds: ['FOLLOW-AFTER-END-I2'],
    }));
    expect(() => runFinanceEngine({
      operation: 'revise', requestId: 'finance-post-period-clearing', revision: 2,
      pendingActions: [action('CLEAR-AFTER-END-I2', i2, 'write-off', '9.99', {
        actionOn: '2026-02-01', reviewedAt: '2026-02-01T12:00:00Z',
      })],
    }, first.checkpoint)).toThrow('晚于本期期末');

    const cleared = runFinanceEngine({
      operation: 'revise', requestId: 'finance-before-late-reversal', revision: 2,
      pendingActions: [action('CLEAR-BEFORE-LATE-REVERSAL', i2, 'write-off', '9.99')],
    }, first.checkpoint);
    expect(() => runFinanceEngine({
      operation: 'revise', requestId: 'finance-post-period-reversal', revision: 3,
      pendingActions: [action('REVERSE-AFTER-END-I2', i2, 'clearing-reversal', '9.99', {
        reversesActionId: 'CLEAR-BEFORE-LATE-REVERSAL', actionOn: '2026-02-01', reviewedAt: '2026-02-01T12:00:00Z',
      })],
    }, cleared.checkpoint)).toThrow('晚于本期期末');

    const previous = followed.output.result;
    const nextInput = financeRunInput();
    nextInput.requestId = 'finance-post-period-carry-forward';
    nextInput.period = { id: '2026-02', start: '2026-02-01', end: '2026-02-28' };
    for (const source of nextInput.sources ?? []) {
      source.table!.rows = source.table!.rows.slice(0, 1);
      source.table!.totalRows = 1;
    }
    const opening = deriveFinanceOpening(previous);
    nextInput.openingEvidence = opening.openingEvidence;
    nextInput.openingItems = opening.openingItems;
    const next = runFinanceEngine(nextInput);
    expect(next.output.result.reconciliation.openingItems).toContainEqual(expect.objectContaining({
      record: expect.objectContaining({ id: 'I2' }), amount: '9.99',
    }));
    expect(next.output.result.reconciliation.periodConservation).toMatchObject({
      invoice: { openingAmount: '49.99', currentAmount: '0.00', resolvedAmount: '0.00', closingAmount: '49.99', conserved: true },
      bank: { openingAmount: '4000.00', currentAmount: '0.00', resolvedAmount: '0.00', closingAmount: '4000.00', conserved: true },
    });
  });

  it('replays only zero-net clear/reversal groups after a later manual allocation', () => {
    const first = runFinanceEngine(financeRunInput());
    const i2 = closingId(first, 'I2');
    const cleared = runFinanceEngine({
      operation: 'revise', requestId: 'finance-stale-clear-v2', revision: 2,
      pendingActions: [action('STALE-CLEAR-I2', i2, 'write-off', '9.99')],
    }, first.checkpoint);
    const reversed = runFinanceEngine({
      operation: 'revise', requestId: 'finance-stale-reverse-v3', revision: 3,
      pendingActions: [action('STALE-REVERSE-I2', i2, 'clearing-reversal', '9.99', { reversesActionId: 'STALE-CLEAR-I2' })],
    }, cleared.checkpoint);
    const allocated = runFinanceEngine({
      operation: 'revise', requestId: 'finance-clear-reverse-allocation-v4', revision: 4,
      manualAllocations: [{ groupId: 'clear-reverse-allocation', invoiceId: 'I2', bankTransactionId: 'B2', amount: '9.99', reason: 'TEST-ONLY 清零已完整冲回后确认人工分摊' }],
    }, reversed.checkpoint);
    const reconciliation = allocated.output.result.reconciliation;
    expect(reconciliation.allocations).toContainEqual({ invoiceId: 'I2', bankTransactionId: 'B2', amount: '9.99' });
    expect(reconciliation.closingItems?.some((item) => item.recordId === 'I2')).toBe(false);
    expect(reconciliation.pendingResolution).toMatchObject({
      clearedAmount: '0.00', remainingAmount: '4030.01', openCount: 2, clearedCount: 0, conserved: true,
    });
    expect(reconciliation.pendingResolution?.states.some((state) => state.closingItemId === i2)).toBe(false);
    expect(reconciliation.pendingResolution?.actions).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'STALE-CLEAR-I2', reversedByActionId: 'STALE-REVERSE-I2' }),
      expect.objectContaining({ id: 'STALE-REVERSE-I2', reversesActionId: 'STALE-CLEAR-I2' }),
    ]));
    expect(reconciliation.periodConservation).toMatchObject({
      invoice: { currentAmount: '109.99', allocatedAmount: '69.99', resolvedAmount: '0.00', closingAmount: '40.00', difference: '0.00', conserved: true },
      bank: { currentAmount: '4060.00', allocatedAmount: '69.99', resolvedAmount: '0.00', closingAmount: '3990.01', difference: '0.00', conserved: true },
    });

    expect(() => runFinanceEngine({
      operation: 'revise', requestId: 'finance-unreversed-stale-allocation', revision: 3,
      manualAllocations: [{ groupId: 'unreversed-stale', invoiceId: 'I2', bankTransactionId: 'B2', amount: '9.99', reason: 'TEST-ONLY 不得忽略未冲回清零' }],
    }, cleared.checkpoint)).toThrow('不得忽略未冲回或部分净额');

    const partiallyClearedAgain = runFinanceEngine({
      operation: 'revise', requestId: 'finance-partial-stale-net-v4', revision: 4,
      pendingActions: [action('STALE-PARTIAL-NET-I2', i2, 'write-off', '1.00')],
    }, reversed.checkpoint);
    expect(() => runFinanceEngine({
      operation: 'revise', requestId: 'finance-partial-stale-net-allocation', revision: 5,
      manualAllocations: [{ groupId: 'partial-stale-net', invoiceId: 'I2', bankTransactionId: 'B2', amount: '9.99', reason: 'TEST-ONLY 不得忽略部分历史净额' }],
    }, partiallyClearedAgain.checkpoint)).toThrow('不得忽略未冲回或部分净额');
  });

  it('requires matching structured evidence and rejects current or historical evidence reuse without clearing balances', () => {
    const first = runFinanceEngine(financeRunInput());
    const i2 = closingId(first, 'I2');
    const missing = action('MISSING-STRUCTURED-EVIDENCE', i2, 'write-off', '9.99');
    delete missing.evidence;
    expect(() => runFinanceEngine({ operation: 'revise', requestId: 'missing-structured-evidence', revision: 2, pendingActions: [missing] }, first.checkpoint)).toThrow(/结构化 evidence/);
    expect(first.output.result.reconciliation.closingItems?.find((item) => item.recordId === 'I2')?.amount).toBe('9.99');

    const duplicated = action('DUPLICATE-EVIDENCE-A', i2, 'write-off', '9.99');
    const duplicateB = action('DUPLICATE-EVIDENCE-B', i2, 'write-off', '9.99');
    expect(() => runFinanceEngine({
      operation: 'revise', requestId: 'duplicate-current-evidence', revision: 2, pendingActions: [duplicated, duplicateB],
    }, first.checkpoint)).toThrow(/不得跨动作或历史重复使用/);

    const wrongAmountEvidence = financeEvidence('invoice-source', 'EVID-I2-PRIMARY', 'REF-I2-PRIMARY', '9.98', 'credit');
    expect(() => runFinanceEngine({
      operation: 'revise', requestId: 'wrong-evidence-amount', revision: 2,
      pendingActions: [action('WRONG-EVIDENCE-AMOUNT', i2, 'write-off', '9.99', { evidence: wrongAmountEvidence })],
    }, first.checkpoint)).toThrow(/证据金额.*动作金额/);

    const wrongDate = financeEvidence('invoice-source', 'EVID-I2-PRIMARY', 'REF-I2-PRIMARY', '9.99', 'credit', '2026-01-30');
    expect(() => runFinanceEngine({
      operation: 'revise', requestId: 'wrong-evidence-date', revision: 2,
      pendingActions: [action('WRONG-EVIDENCE-DATE', i2, 'write-off', '9.99', { evidence: wrongDate })],
    }, first.checkpoint)).toThrow(/证据日期/);

    const unverified = { ...financeEvidence('invoice-source', 'EVID-I2-PRIMARY', 'REF-I2-PRIMARY', '9.99', 'credit'), verified: false };
    expect(() => runFinanceEngine({
      operation: 'revise', requestId: 'UNVERIFIED_MATERIAL', revision: 2,
      pendingActions: [action('UNVERIFIED-EVIDENCE', i2, 'write-off', '9.99', { evidence: unverified })],
    }, first.checkpoint)).toThrow(/verified.*不一致/);

    const wrongDirectionInput = financeRunInput();
    wrongDirectionInput.sources!.find((item) => item.kind === 'invoice')!.table!.rows[2][8].value = '借';
    const wrongDirectionFirst = runFinanceEngine(wrongDirectionInput);
    const wrongDirectionI2 = closingId(wrongDirectionFirst, 'I2');
    const debitEvidence = financeEvidence('invoice-source', 'EVID-I2-PRIMARY', 'REF-I2-PRIMARY', '9.99', 'debit');
    expect(() => runFinanceEngine({
      operation: 'revise', requestId: 'wrong-evidence-direction', revision: 2,
      pendingActions: [action('WRONG-EVIDENCE-DIRECTION', wrongDirectionI2, 'write-off', '9.99', { evidence: debitEvidence })],
    }, wrongDirectionFirst.checkpoint)).toThrow(/证据方向 debit 与动作要求 credit/);

    const cleared = runFinanceEngine({
      operation: 'revise', requestId: 'history-evidence-owner', revision: 2,
      pendingActions: [action('HISTORY-EVIDENCE-OWNER', i2, 'write-off', '9.99')],
    }, first.checkpoint);
    expect(cleared.output.result.reconciliation.closingItems?.some((item) => item.recordId === 'I2')).toBe(false);
    const reused = action('HISTORY-EVIDENCE-REUSE', i2, 'write-off', '9.99');
    expect(() => runFinanceEngine({
      operation: 'revise', requestId: 'history-evidence-reuse', revision: 3, pendingActions: [reused],
    }, cleared.checkpoint)).toThrow(/不得跨动作或历史重复使用/);
    expect(cleared.output.result.reconciliation.pendingResolution?.remainingAmount).toBe('4040.00');
    expect(deriveFinanceOpening(first.output.result).openingItems.find((item) => item.record.id === 'I2')?.amount).toBe('9.99');
  });

  it('accepts explicitly unverified material as a non-clearing draft until current human review', () => {
    const input = financeRunInput();
    // Primary invoice evidence verified cell K3 is explicitly false, matching the input.
    input.sources!.find((source) => source.id === 'invoice-source')!.table!.rows[2][10].value = false;
    const first = runFinanceEngine(input);
    const i2 = closingId(first, 'I2');
    const evidence = { ...financeEvidence('invoice-source', 'EVID-I2-PRIMARY', 'REF-I2-PRIMARY', '9.99', 'credit'), verified: false };
    const draft = runFinanceEngine({
      operation: 'revise', requestId: 'unverified-draft-v2', revision: 2,
      pendingActions: [action('UNVERIFIED-DRAFT-I2', i2, 'write-off', '9.99', { evidence })],
    }, first.checkpoint);

    expect(draft.output.result.reconciliation.closingItems?.some((item) => item.recordId === 'I2')).toBe(true);
    expect(draft.output.result.reconciliation.pendingResolution?.states.find((state) => state.closingItemId === i2)).toMatchObject({
      clearedAmount: '0.00', remainingAmount: '9.99', status: 'open',
    });
    expect(draft.output.result.reconciliation.pendingResolution?.actions.find((action) => action.id === 'UNVERIFIED-DRAFT-I2')).toMatchObject({
      clearingStatus: 'unverified-draft', evidence: { verified: false },
    });
    expect(draft.output.result.reconciliation.periodConservation?.invoice).toMatchObject({ resolvedAmount: '0.00', closingAmount: '49.99', conserved: true });
    const issue = draft.output.result.issues.find((item) => item.code === 'UNVERIFIED_MATERIAL');
    expect(issue).toMatchObject({ status: 'pending', resolution: 'review', revision: 2 });
    expect(draft.output.result.reviewSummary.readyForFinalDelivery).toBe(false);
    expect(draft.output.result.report.markdown).toContain('unverified-draft');
    expect(draft.output.result.report.workbook.sheets.find((sheet) => sheet.name === '未决处理链')?.rows.find((row) => row[0] === 'UNVERIFIED-DRAFT-I2')).toContain('unverified-draft');
    expect(() => runFinanceEngine({
      operation: 'revise', requestId: 'unverified-reversal-too-early', revision: 3,
      pendingActions: [action('REVERSE-UNVERIFIED-TOO-EARLY', i2, 'clearing-reversal', '9.99', { reversesActionId: 'UNVERIFIED-DRAFT-I2' })],
    }, draft.checkpoint)).toThrow(/尚未形成有效清零/);

    const reviewed = runFinanceEngine({
      operation: 'review', requestId: 'unverified-draft-v2', revision: 2,
      decisions: [{
        issueId: issue!.id, fingerprint: issue!.fingerprint, issueRevision: 2,
        decision: 'reviewed', reviewer: 'TEST-FINANCE-REVIEWER', reason: 'TEST-ONLY 已人工核对未验真材料并确认本代处置',
        decidedAt: Date.parse('2026-01-31T13:00:00Z'),
      }],
    }, draft.checkpoint);
    expect(reviewed.output.result.issues.find((item) => item.code === 'UNVERIFIED_MATERIAL')).toMatchObject({ status: 'reviewed', revision: 2 });
    expect(reviewed.output.result.reviewSummary.readyForFinalDelivery).toBe(false);
    expect(reviewed.output.result.reconciliation.pendingResolution?.actions.find((action) => action.id === 'UNVERIFIED-DRAFT-I2')).toMatchObject({ clearingStatus: 'review-approved' });
    expect(reviewed.output.result.reconciliation.pendingResolution?.states.find((state) => state.closingItemId === i2)).toMatchObject({
      clearedAmount: '9.99', remainingAmount: '0.00', status: 'cleared',
    });
    expect(reviewed.output.result.reconciliation.periodConservation?.invoice).toMatchObject({ resolvedAmount: '9.99', closingAmount: '40.00', conserved: true });
    const remaining = reviewed.output.result.issues.filter((item) => item.status === 'pending' && item.resolution === 'review');
    const fullyReviewed = runFinanceEngine({
      operation: 'review', requestId: 'unverified-draft-v2', revision: 2,
      decisions: remaining.map((item, index) => ({
        issueId: item.id, fingerprint: item.fingerprint, issueRevision: item.revision,
        decision: 'reviewed' as const, reviewer: 'TEST-FINANCE-REVIEWER', reason: 'TEST-ONLY 已复核其余事项',
        decidedAt: Date.parse('2026-01-31T13:01:00Z') + index,
      })),
    }, reviewed.checkpoint);
    expect(fullyReviewed.output.result.reviewSummary.readyForFinalDelivery).toBe(false);
    expect(() => runFinanceEngine({
      operation: 'deliver', requestId: 'unverified-draft-v2', revision: 2,
      delivery: { generationId: 'unverified-material-final', mode: 'final', scope: 'redacted-summary' },
      expectedFingerprint: fullyReviewed.output.result.resultFingerprint,
    }, fullyReviewed.checkpoint)).toThrow(/未验真材料/);

    const next = runFinanceEngine({
      operation: 'revise', requestId: 'unverified-next-revision', revision: 3,
      pendingActions: [action('FOLLOW-AFTER-REVIEW', i2, 'follow-up', '0.00')],
    }, reviewed.checkpoint);
    // The immutable clearing remains effective, while the new revision must review its own current issue.
    expect(next.output.result.reconciliation.pendingResolution?.states.find((state) => state.closingItemId === i2)).toMatchObject({ clearedAmount: '9.99', remainingAmount: '0.00', status: 'cleared' });
    expect(next.output.result.reconciliation.pendingResolution?.actions.find((action) => action.id === 'UNVERIFIED-DRAFT-I2')).toMatchObject({ clearingStatus: 'review-approved' });
    expect(next.output.result.issues.find((item) => item.code === 'UNVERIFIED_MATERIAL')).toMatchObject({ status: 'pending', revision: 3 });
  });
});
