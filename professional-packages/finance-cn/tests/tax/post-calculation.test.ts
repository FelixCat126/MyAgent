import { describe, expect, it } from 'vitest';
import { runTaxEngine } from '../../src/tax/engine';
import { cloneTaxJson } from '../../src/tax/normalize';
import type { TaxDispositionRecord, TaxEngineInput, TaxEngineOutput, TaxReviewInput } from '../../src/tax/types';
import { cells, line, reviewedRunInput, runInput, verifiedRunInput, verifiedGateDeliveryBasis, verifiedGateRules } from './fixtures';

function filingReview(run: TaxEngineOutput, at = 10, overrides: Partial<TaxReviewInput> = {}): TaxEngineOutput {
  const current = run.output.result;
  return runTaxEngine({
    operation: 'review', requestId: current.requestId, revision: current.revision,
    review: {
      issueIds: [], fingerprints: [], reason: '核对当前原始数据与申报复核计划', reviewer: 'FILING-REVIEWER',
      decidedAt: at, expectedRevision: current.revision,
      filingReview: {
        decision: 'ready', fingerprint: current.filing.current.fingerprint, reviewedOn: current.period.end,
        sourceRefs: cells('复核记录', 2, ['filingFingerprint'], 'filing-review-source'),
      },
      ...overrides,
    },
  }, run.checkpoint);
}

function disposition(run: TaxEngineOutput, value: NonNullable<TaxReviewInput['disposition']>, at = 11): TaxEngineOutput {
  const current = run.output.result;
  return runTaxEngine({
    operation: 'review', requestId: current.requestId, revision: current.revision,
    review: {
      issueIds: [], fingerprints: [], reason: '人工记录用户提供处置及来源', reviewer: 'DISPOSITION-RECORDER',
      decidedAt: at, expectedRevision: current.revision, disposition: value,
    },
  }, run.checkpoint);
}

function monthlyVerifiedInput(): TaxEngineInput {
  const input = verifiedRunInput();
  input.period = { id: 'gate-2099-06', start: '2099-06-01', end: '2099-06-30' };
  input.filingSchedule = { ...input.filingSchedule!, reviewDueDate: '2099-07-10', filingDueDate: '2099-07-15' };
  return input;
}

const DOWNWARD_PAYMENT_REFERENCE = 'USER-RECEIPT-DOWNWARD-5';

function downwardCorrection() {
  const input = monthlyVerifiedInput();
  input.lines = [line({ id: 'OUT-ONLY', amountKind: 'gross', amount: '110.00', taxCode: 'TEST-A' })];
  const first = runTaxEngine(input);
  const paid = disposition(filingReview(first), {
    kind: 'payment', amount: '5.00', sourceRefs: cells('付款记录', 2, ['amount'], 'payment-source'),
    receipt: { reference: DOWNWARD_PAYMENT_REFERENCE, sourceRefs: cells('付款回执', 2, ['reference'], 'user-receipt-source') },
  });
  const corrected = runTaxEngine({
    ...input, operation: 'revise', requestId: 'tax-payment-downward-r2', revision: 2,
    revisionReason: '依据红字材料更正同期间应纳税额', changedAt: 20,
    correction: {
      reason: '依据红字材料更正同期间应纳税额', reviewer: 'CORRECTION-REVIEWER',
      sourceRefs: cells('更正依据', 2, ['OUT-ONLY'], 'correction-source'), correctedAt: 20,
      baseFingerprint: paid.output.result.filing.current.fingerprint,
    },
    changes: { lines: [line({ id: 'OUT-ONLY', amountKind: 'gross', amount: '99.00', taxCode: 'TEST-A' })] },
  }, paid.checkpoint);
  return {
    input, first, paid, corrected,
    reviewed: filingReview(corrected, 21),
    paymentReceiptReference: DOWNWARD_PAYMENT_REFERENCE,
  };
}

function continuationAfter(run: TaxEngineOutput, input: TaxEngineInput, requestId: string): TaxEngineInput {
  return {
    ...input, operation: 'revise', requestId, revision: run.output.result.revision + 1,
    revisionReason: '超额处置完成后进入下一期间', changedAt: 30,
    continuation: {
      reason: '超额处置完成后进入下一期间', reviewer: 'CONTINUATION-REVIEWER', continuedAt: 30,
      sourceRefs: cells('下期期初', 2, ['endingCredit'], 'continuation-source'),
      previousFilingFingerprint: run.output.result.filing.current.fingerprint,
    },
    changes: {
      period: { id: 'gate-2099-07', start: '2099-07-01', end: '2099-07-31' },
      lines: run.checkpoint.caseData.lines.map((item) => ({ ...item, date: '2099-07-15' })),
      expenses: run.checkpoint.caseData.expenses.map((item) => ({ ...item, date: '2099-07-15' })),
    },
  };
}

describe('tax-cn 1.4 post-calculation filing and excess-disposition loop', () => {
  it('carries retained credit forward as a trusted next-period opening without accepting an override', () => {
    const input = monthlyVerifiedInput();
    const first = runTaxEngine(input);
    expect(first.output.result.calculation.vat).toMatchObject({
      currentPayable: '0.00', currentCredit: '35.00', endingCredit: '35.00', nextPeriodCarryforward: '35.00',
    });
    expect(first.output.result.filing.dispositionSummary.trustedNextPeriodOpening).toBeNull();
    const reviewed = filingReview(first);
    const retained = disposition(reviewed, {
      kind: 'retained-credit', amount: '35.00', sourceRefs: cells('留抵处置', 2, ['endingCredit'], 'credit-disposition-source'),
    });
    expect(retained.output.result.filing.dispositionSummary).toMatchObject({
      currentCredit: '35.00', recordedRetainedCredit: '35.00', endingCredit: '35.00',
      nextPeriodCarryforward: '35.00', trustedNextPeriodOpening: '35.00', conserved: true,
    });
    const continuationRef = cells('下期期初', 2, ['endingCredit'], 'continuation-source');
    const nextLines = input.lines!.map((item) => ({ ...item, date: '2099-07-15' }));
    const nextExpenses = input.expenses!.map((item) => ({ ...item, date: '2099-07-15' }));
    const continuation = {
      reason: '将已复核期末留抵结转至下一期间', reviewer: 'CONTINUATION-REVIEWER', sourceRefs: continuationRef,
      continuedAt: 12, previousFilingFingerprint: retained.output.result.filing.current.fingerprint,
    };
    const next = runTaxEngine({
      ...input, operation: 'revise', requestId: 'tax-gate-next-r2', revision: 2,
      revisionReason: continuation.reason, changedAt: 12, continuation,
      changes: {
        period: { id: 'gate-2099-07', start: '2099-07-01', end: '2099-07-31' },
        lines: nextLines, expenses: nextExpenses,
      },
    }, retained.checkpoint);
    expect(next.checkpoint.caseData.openingCredit).toEqual({ amount: '35', sourceCell: continuationRef[0] });
    expect(next.output.result.calculation.vat.openingCredit).toBe('35.00');
    expect(next.output.result.calculation.vat.currentCredit).toBe('65.00');
    expect(next.output.result.filing.dispositionSummary).toMatchObject({
      recordedRetainedCredit: '0.00', trustedNextPeriodOpening: null,
    });
    expect(next.output.result.filing.continuations.at(-1)).toMatchObject({ amount: '35.00', fromRevision: 1, toRevision: 2 });
    expect(next.output.result.filing.history[0]).toEqual(first.output.result.filing.current);
    expect(next.output.result.filing.current.kind).toBe('original');

    expect(() => runTaxEngine({
      ...input, operation: 'revise', requestId: 'tax-gate-next-override', revision: 2,
      changedAt: 12, continuation,
      changes: {
        period: { id: 'gate-2099-07', start: '2099-07-01', end: '2099-07-31' }, lines: nextLines,
        openingCredit: { amount: '999.00', sourceCell: continuationRef[0]! },
      },
    }, retained.checkpoint)).toThrow('禁止覆盖 openingCredit');
  });

  it('conserves current payable and user-recorded payment, requiring a real supplied reference', () => {
    const input = monthlyVerifiedInput();
    input.lines = [line({ id: 'OUT-ONLY', amountKind: 'gross', amount: '110.00', taxCode: 'TEST-A' })];
    const first = runTaxEngine(input);
    expect(first.output.result.calculation.vat.currentPayable).toBe('5.00');
    const reviewed = filingReview(first);
    const receipt = { reference: 'USER-RECEIPT-2099-06-001', sourceRefs: cells('付款回执', 2, ['reference'], 'user-receipt-source') };
    expect(() => disposition(reviewed, {
      kind: 'payment', amount: '5.00', sourceRefs: cells('付款记录', 2, ['amount'], 'payment-source'),
    })).toThrow('真实用户提供');
    const paid = disposition(reviewed, {
      kind: 'payment', amount: '5.00', sourceRefs: cells('付款记录', 2, ['amount'], 'payment-source'), receipt,
    });
    expect(paid.output.result.filing.dispositionSummary).toMatchObject({
      currentPayable: '5.00', recordedPaymentAmount: '5.00', remainingPayable: '0.00',
      currentCredit: '0.00', trustedNextPeriodOpening: '0.00', conserved: true,
    });
    expect(paid.output.result.filing.dispositions[0]).toMatchObject({
      kind: 'payment', amount: '5.00', userSupplied: true, receipt: { reference: receipt.reference },
    });
    expect(paid.output.result.filing.dispositions[0]).not.toHaveProperty('bankResult');
    expect(paid.output.result.filing.dispositions[0]).not.toHaveProperty('paymentSucceeded');
    expect(() => disposition(paid, {
      kind: 'payment', amount: '0.01', sourceRefs: cells('付款记录', 3, ['amount'], 'payment-source'), receipt,
    }, 12)).toThrow('不得超过 currentPayable');
  });

  it('inherits legacy same-lineage payments by receipt identity, supplements only the delta and never crosses periods', () => {
    const input = monthlyVerifiedInput();
    input.lines = [line({ id: 'OUT-ONLY', amountKind: 'gross', amount: '110.00', taxCode: 'TEST-A' })];
    const first = runTaxEngine(input);
    const reviewed = filingReview(first);
    const paid = disposition(reviewed, {
      kind: 'payment', amount: '5.00', sourceRefs: cells('付款记录', 2, ['amount'], 'payment-source'),
      receipt: { reference: 'USER-RECEIPT-ORIGINAL-5', sourceRefs: cells('付款回执', 2, ['reference'], 'user-receipt-source') },
    });
    expect(paid.output.result.filing.dispositionSummary).toMatchObject({
      currentPayable: '5.00', recordedPaymentAmount: '5.00', remainingPayable: '0.00', conserved: true,
    });
    expect(paid.output.result.filing.dispositions[0]).toMatchObject({
      requestId: first.output.result.requestId, revision: 1, lineageId: first.output.result.lineageId, periodId: input.period!.id,
    });

    const legacyCheckpoint = cloneTaxJson(paid.checkpoint);
    delete legacyCheckpoint.dispositions[0]!.lineageId;
    delete legacyCheckpoint.dispositions[0]!.periodId;
    const originalRevision = runTaxEngine({
      operation: 'deliver', requestId: first.output.result.requestId, revision: 1,
      delivery: { generationId: 'tax-original-revision-reread', mode: 'draft' },
    }, legacyCheckpoint);
    expect(originalRevision.output.result.filing.dispositionSummary).toMatchObject({
      currentPayable: '5.00', recordedPaymentAmount: '5.00', remainingPayable: '0.00', conserved: true,
    });

    const corrected = runTaxEngine({
      ...input, operation: 'revise', requestId: 'tax-payment-corrected-r2', revision: 2,
      revisionReason: '依据补充发票更正同期间应纳税额', changedAt: 20,
      correction: {
        reason: '依据补充发票更正同期间应纳税额', reviewer: 'CORRECTION-REVIEWER',
        sourceRefs: cells('更正依据', 2, ['OUT-ONLY'], 'correction-source'), correctedAt: 20,
        baseFingerprint: paid.output.result.filing.current.fingerprint,
      },
      changes: { lines: [line({ id: 'OUT-ONLY', amountKind: 'gross', amount: '121.00', taxCode: 'TEST-A' })] },
    }, legacyCheckpoint);
    expect(corrected.output.result.filing.dispositionSummary).toMatchObject({
      currentPayable: '6.00', recordedPaymentAmount: '5.00', remainingPayable: '1.00', conserved: true,
    });
    expect(corrected.output.result.filing.history).toHaveLength(2);
    expect(corrected.output.result.filing.history[0]).toEqual(first.output.result.filing.current);
    expect(corrected.output.result.filing.dispositions).toHaveLength(1);
    expect(corrected.output.result.filing.current).toMatchObject({
      requestId: 'tax-payment-corrected-r2', revision: 2, kind: 'corrected', externalSubmission: false, filingDeclared: false,
    });

    const duplicatedCheckpoint = cloneTaxJson(corrected.checkpoint);
    const inherited = duplicatedCheckpoint.dispositions[0]!;
    duplicatedCheckpoint.dispositions.push({
      ...cloneTaxJson(inherited), id: 'tax-payment-corrected-r2:disposition:payment:duplicate',
      requestId: 'tax-payment-corrected-r2', revision: 2, lineageId: corrected.output.result.lineageId,
      periodId: corrected.output.result.period.id,
    });
    const deduplicated = runTaxEngine({
      operation: 'deliver', requestId: 'tax-payment-corrected-r2', revision: 2,
      delivery: { generationId: 'tax-payment-receipt-dedup', mode: 'draft' },
    }, duplicatedCheckpoint);
    expect(deduplicated.output.result.filing.dispositions).toHaveLength(2);
    expect(deduplicated.output.result.filing.dispositionSummary).toMatchObject({
      currentPayable: '6.00', recordedPaymentAmount: '5.00', remainingPayable: '1.00', conserved: true,
    });

    const supplemented = disposition(corrected, {
      kind: 'payment', amount: '1.00', sourceRefs: cells('补差付款', 2, ['amount'], 'payment-delta-source'),
      receipt: { reference: 'USER-RECEIPT-DELTA-1', sourceRefs: cells('补差回执', 2, ['reference'], 'user-delta-receipt-source') },
    }, 21);
    expect(supplemented.output.result.filing.dispositionSummary).toMatchObject({
      currentPayable: '6.00', recordedPaymentAmount: '6.00', remainingPayable: '0.00', conserved: true,
    });
    expect(supplemented.output.result.filing.dispositions.map((record) => [record.revision, record.amount])).toEqual([[1, '5.00'], [2, '1.00']]);
    expect(() => disposition(supplemented, {
      kind: 'payment', amount: '5.00', sourceRefs: cells('重复收款', 2, ['amount'], 'payment-repeat-source'),
      receipt: { reference: 'USER-RECEIPT-REPEAT-5', sourceRefs: cells('重复回执', 2, ['reference'], 'user-repeat-receipt-source') },
    }, 22)).toThrow('未结差额');

    const nextPeriod = runTaxEngine({
      ...input, operation: 'revise', requestId: 'tax-payment-next-period-r3', revision: 3,
      revisionReason: '显式切换下一期间并保留历史', changedAt: 30,
      changes: {
        period: { id: 'gate-2099-07', start: '2099-07-01', end: '2099-07-31' },
        lines: supplemented.checkpoint.caseData.lines.map((item) => ({ ...item, date: '2099-07-15' })),
        expenses: supplemented.checkpoint.caseData.expenses.map((item) => ({ ...item, date: '2099-07-15' })),
      },
    }, supplemented.checkpoint);
    expect(nextPeriod.output.result.filing.dispositionSummary).toMatchObject({
      currentPayable: '6.00', recordedPaymentAmount: '0.00', remainingPayable: '6.00', conserved: true,
    });
    expect(nextPeriod.output.result.filing.dispositions).toHaveLength(2);
    expect(nextPeriod.output.result.filing.current.externalSubmission).toBe(false);
  });

  it('preserves an overpayment difference and blocks a downward correction instead of charging the original amount again', () => {
    const { first, paid, corrected, reviewed } = downwardCorrection();
    expect(corrected.output.result.filing.dispositionSummary).toMatchObject({
      currentPayable: '4.00', recordedPaymentAmount: '5.00', remainingPayable: '-1.00',
      overpaymentAmount: '1.00', recordedRefundAmount: '0.00', recordedOtherDispositionAmount: '0.00',
      unresolvedOverpaymentAmount: '1.00', trustedNextPeriodOpening: null, conserved: false,
    });
    expect(corrected.output.result.filing.schedule.status).toBe('blocked');
    expect(corrected.output.result.review.readyForDelivery).toBe(false);
    expect(corrected.output.result.filing.dispositions).toHaveLength(1);
    expect(corrected.output.result.filing.history[0]).toEqual(first.output.result.filing.current);
    expect(corrected.output.result.report.markdown).toContain('remainingPayable=-1.00（保留原签名差额，负数表示实际超额付款）');
    expect(corrected.output.result.report.markdown).toContain('unresolvedOverpaymentAmount=1.00');
    expect(corrected.output.result.filing.current).toMatchObject({ externalSubmission: false, filingDeclared: false });

    expect(reviewed.output.result.filing.schedule.status).toBe('blocked');
    expect(reviewed.output.result.review.readyForDelivery).toBe(false);
    expect(() => disposition(reviewed, {
      kind: 'payment', amount: '5.00', sourceRefs: cells('重复收款', 2, ['amount'], 'payment-repeat-source'),
      receipt: { reference: 'USER-RECEIPT-DOWNWARD-REPEAT-5', sourceRefs: cells('重复回执', 2, ['reference'], 'user-repeat-receipt-source') },
    }, 22)).toThrow('未结差额');
    expect(paid.output.result.filing.dispositions[0]?.receipt?.reference).toBe(DOWNWARD_PAYMENT_REFERENCE);
  });

  it('closes excess only with full linked refund/other evidence and preserves VAT, delivery, and period boundaries', () => {
    const { input, first, paid, corrected, reviewed, paymentReceiptReference } = downwardCorrection();
    const partial = disposition(reviewed, {
      kind: 'refund', amount: '0.40', sourceRefs: cells('退款记录', 2, ['amount'], 'refund-source'),
      receipt: { reference: 'USER-REFUND-RECEIPT-040', sourceRefs: cells('退款回执', 2, ['reference'], 'refund-receipt-source') },
      paymentReceiptReference,
    }, 22);
    expect(partial.output.result.filing.dispositionSummary).toMatchObject({
      remainingPayable: '-1.00', overpaymentAmount: '1.00', recordedRefundAmount: '0.40',
      recordedOtherDispositionAmount: '0.00', unresolvedOverpaymentAmount: '0.60',
      trustedNextPeriodOpening: null, conserved: false,
    });
    expect(partial.output.result.filing.schedule.status).toBe('blocked');
    expect(partial.output.result.report.markdown).toContain('unresolvedOverpaymentAmount=0.60');
    expect(() => runTaxEngine(
      continuationAfter(partial, input, 'tax-partial-excess-next-r3'), partial.checkpoint,
    )).toThrow('下一期间结转');

    const closed = disposition(partial, {
      kind: 'other-disposition', amount: '0.60', sourceRefs: cells('其他处置', 2, ['amount'], 'other-disposition-source'),
      receipt: { reference: 'USER-OTHER-DISPOSITION-060', sourceRefs: cells('其他处置回执', 2, ['reference'], 'other-receipt-source') },
      paymentReceiptReference,
    }, 23);
    expect(closed.output.result.filing.dispositionSummary).toMatchObject({
      currentPayable: '4.00', recordedPaymentAmount: '5.00', remainingPayable: '-1.00',
      overpaymentAmount: '1.00', recordedRefundAmount: '0.40', recordedOtherDispositionAmount: '0.60',
      unresolvedOverpaymentAmount: '0.00', endingCredit: '0.00', nextPeriodCarryforward: '0.00',
      trustedNextPeriodOpening: '0.00', conserved: true,
    });
    expect(closed.output.result.calculation.vat).toMatchObject(corrected.output.result.calculation.vat);
    expect(closed.output.result.filing.schedule.status).toBe('ready');
    expect(closed.output.result.review.readyForDelivery).toBe(true);
    expect(closed.output.result.filing.dispositions).toHaveLength(3);
    expect(closed.output.result.filing.dispositions[0]).toEqual(paid.output.result.filing.dispositions[0]);
    expect(closed.output.result.filing.history[0]).toEqual(first.output.result.filing.current);
    expect(closed.output.result.filing.dispositions).toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: 'refund', amount: '0.40', reviewer: 'DISPOSITION-RECORDER', recordedAt: 22,
        paymentReceiptReference, receipt: expect.objectContaining({ reference: 'USER-REFUND-RECEIPT-040' }),
      }),
      expect.objectContaining({
        kind: 'other-disposition', amount: '0.60', reviewer: 'DISPOSITION-RECORDER', recordedAt: 23,
        paymentReceiptReference, receipt: expect.objectContaining({ reference: 'USER-OTHER-DISPOSITION-060' }),
      }),
    ]));

    const final = runTaxEngine({
      operation: 'deliver', requestId: closed.output.result.requestId, revision: 2,
      delivery: { generationId: 'tax-overpayment-fully-evidenced-final', mode: 'final', ruleBasis: verifiedGateDeliveryBasis() },
    }, closed.checkpoint);
    expect(final.output.delivery?.archive.manifest.content).toMatchObject({
      generatorVersion: 'tax-cn-1.4.0', taxRefund: false, taxPayment: false, filingDeclared: false, externalSubmission: false,
      dispositionSummary: {
        remainingPayable: '-1.00', overpaymentAmount: '1.00', recordedRefundAmount: '0.40',
        recordedOtherDispositionAmount: '0.60', unresolvedOverpaymentAmount: '0.00', conserved: true,
      },
    });
    expect(final.output.delivery?.document.content.text).toContain('unresolvedOverpaymentAmount=0.00');
    expect(final.output.delivery?.document.content.text).toContain('taxRefund=false，不自动退款');
    const summaryRows = final.output.delivery?.workbook.sheets.find((sheet) => sheet.name === '汇总')?.rows;
    expect(summaryRows?.find((row) => row[0] === '实际超额付款')?.[1]).toBe('1.00');
    expect(summaryRows?.find((row) => row[0] === '未决超额付款')?.[1]).toBe('0.00');
    const dispositionRows = final.output.delivery?.workbook.sheets.find((sheet) => sheet.name === '人工处置与结转')?.rows;
    const refundRow = dispositionRows?.find((row) => row[8] === 'USER-REFUND-RECEIPT-040');
    const otherRow = dispositionRows?.find((row) => row[8] === 'USER-OTHER-DISPOSITION-060');
    expect(refundRow).toMatchObject({ 3: 'refund', 4: '0.40', 7: '22', 9: paymentReceiptReference });
    expect(otherRow).toMatchObject({ 3: 'other-disposition', 4: '0.60', 7: '23', 9: paymentReceiptReference });

    const next = runTaxEngine(
      continuationAfter(closed, input, 'tax-fully-disposed-next-r3'), closed.checkpoint,
    );
    expect(next.checkpoint.caseData.openingCredit.amount).toBe('0');
    expect(next.output.result.calculation.vat).toMatchObject({ currentPayable: '9.00', endingCredit: '0.00' });
    expect(next.output.result.filing.dispositionSummary).toMatchObject({
      recordedPaymentAmount: '0.00', remainingPayable: '9.00', overpaymentAmount: '0.00',
      recordedRefundAmount: '0.00', recordedOtherDispositionAmount: '0.00', unresolvedOverpaymentAmount: '0.00',
    });
    expect(next.output.result.filing.dispositions).toHaveLength(3);
  });

  it('fails closed for missing, unknown, duplicate, conflicting, independent, and over-disposition receipts', () => {
    const { reviewed, paymentReceiptReference } = downwardCorrection();
    const sourceRefs = cells('超额处置', 2, ['amount'], 'excess-disposition-source');
    const receipt = (reference: string) => ({
      reference, sourceRefs: cells('超额处置回执', 2, ['reference'], `receipt-${reference}`),
    });
    expect(() => disposition(reviewed, {
      kind: 'refund', amount: '1.00', sourceRefs, paymentReceiptReference,
    } as unknown as NonNullable<TaxReviewInput['disposition']>)).toThrow('独立 disposition receipt');
    expect(() => disposition(reviewed, {
      kind: 'refund', amount: '1.00', sourceRefs, receipt: receipt('USER-UNKNOWN-PAYMENT-LINK'),
      paymentReceiptReference: 'UNRELATED-PAYMENT-RECEIPT',
    })).toThrow('同期间、同 lineage 的有效付款回执');
    expect(() => disposition(reviewed, {
      kind: 'refund', amount: '1.00', sourceRefs, receipt: receipt(paymentReceiptReference), paymentReceiptReference,
    })).toThrow('独立且不得重复');
    expect(() => disposition(reviewed, {
      kind: 'refund', amount: '1.01', sourceRefs, receipt: receipt('USER-OVER-DISPOSITION'), paymentReceiptReference,
    })).toThrow('不得超过当前 unresolvedOverpaymentAmount');
    expect(() => disposition(reviewed, {
      kind: 'other-disposition', amount: '0.00', sourceRefs, receipt: receipt('USER-ZERO-DISPOSITION'), paymentReceiptReference,
    })).toThrow('必须为正数');

    const partial = disposition(reviewed, {
      kind: 'refund', amount: '0.40', sourceRefs, receipt: receipt('USER-DUPLICATE-REFUND'), paymentReceiptReference,
    }, 22);
    expect(() => disposition(partial, {
      kind: 'other-disposition', amount: '0.60', sourceRefs, receipt: receipt('USER-DUPLICATE-REFUND'), paymentReceiptReference,
    }, 23)).toThrow('独立且不得重复');

    const conflictingCheckpoint = cloneTaxJson(partial.checkpoint);
    const inherited = conflictingCheckpoint.dispositions.find((record) => record.kind === 'refund')!;
    conflictingCheckpoint.dispositions.push({
      ...cloneTaxJson(inherited), id: 'tax-payment-downward-r2:disposition:refund:conflict', amount: '0.60',
    } as TaxDispositionRecord);
    const conflicted = runTaxEngine({
      operation: 'deliver', requestId: partial.output.result.requestId, revision: 2,
      delivery: { generationId: 'tax-conflicting-disposition-draft', mode: 'draft' },
    }, conflictingCheckpoint);
    expect(conflicted.output.result.filing.dispositions).toHaveLength(3);
    expect(conflicted.output.result.filing.dispositionSummary).toMatchObject({
      recordedRefundAmount: '0.40', unresolvedOverpaymentAmount: '0.60', conserved: false, trustedNextPeriodOpening: null,
    });
    expect(conflicted.output.result.filing.schedule.status).toBe('blocked');
    expect(conflicted.output.result.review.readyForDelivery).toBe(false);
    expect(() => runTaxEngine({
      operation: 'deliver', requestId: partial.output.result.requestId, revision: 2,
      delivery: { generationId: 'tax-conflicting-disposition-final', mode: 'final', ruleBasis: verifiedGateDeliveryBasis() },
    }, conflicted.checkpoint)).toThrow('final 交付被阻止');
  });

  it('fails closed when a later upward correction invalidates previously closed excess evidence', () => {
    const { input, paid, reviewed, paymentReceiptReference } = downwardCorrection();
    const refunded = disposition(reviewed, {
      kind: 'refund', amount: '0.40', sourceRefs: cells('退款记录', 2, ['amount'], 'refund-source'),
      receipt: { reference: 'USER-UPWARD-REFUND-040', sourceRefs: cells('退款回执', 2, ['reference'], 'refund-receipt-source') },
      paymentReceiptReference,
    }, 22);
    const closed = disposition(refunded, {
      kind: 'other-disposition', amount: '0.60', sourceRefs: cells('其他处置', 2, ['amount'], 'other-source'),
      receipt: { reference: 'USER-UPWARD-OTHER-060', sourceRefs: cells('其他回执', 2, ['reference'], 'other-receipt-source') },
      paymentReceiptReference,
    }, 23);
    expect(closed.output.result.filing.dispositionSummary.conserved).toBe(true);

    const upward = runTaxEngine({
      ...input, operation: 'revise', requestId: 'tax-payment-upward-r3', revision: 3,
      revisionReason: '向上更正不得复用旧退款抵消新增应纳', changedAt: 30,
      correction: {
        reason: '向上更正不得复用旧退款抵消新增应纳', reviewer: 'CORRECTION-REVIEWER', correctedAt: 30,
        sourceRefs: cells('向上更正', 2, ['OUT-ONLY'], 'upward-correction-source'),
        baseFingerprint: closed.output.result.filing.current.fingerprint,
      },
      changes: { lines: [line({ id: 'OUT-ONLY', amountKind: 'gross', amount: '121.00', taxCode: 'TEST-A' })] },
    }, closed.checkpoint);
    expect(upward.output.result.filing.dispositionSummary).toMatchObject({
      currentPayable: '6.00', recordedPaymentAmount: '5.00', remainingPayable: '1.00',
      overpaymentAmount: '0.00', recordedRefundAmount: '0.40', recordedOtherDispositionAmount: '0.60',
      unresolvedOverpaymentAmount: '0.00', endingCredit: '0.00', nextPeriodCarryforward: '0.00',
      trustedNextPeriodOpening: null, conserved: false,
    });
    expect(upward.output.result.filing.dispositions[0]).toEqual(paid.output.result.filing.dispositions[0]);
    expect(upward.output.result.filing.schedule.status).toBe('blocked');
    expect(upward.output.result.review.readyForDelivery).toBe(false);
    const upwardReviewed = filingReview(upward, 31);
    expect(upwardReviewed.output.result.filing.schedule.status).toBe('blocked');
    expect(() => runTaxEngine({
      operation: 'deliver', requestId: upward.output.result.requestId, revision: 3,
      delivery: { generationId: 'tax-upward-stale-excess-final', mode: 'final', ruleBasis: verifiedGateDeliveryBasis() },
    }, upwardReviewed.checkpoint)).toThrow('final 交付被阻止');
    expect(() => runTaxEngine(
      continuationAfter(upwardReviewed, input, 'tax-upward-invalid-next-r4'), upwardReviewed.checkpoint,
    )).toThrow('下一期间结转');
  });

  it('inherits one complete retained-credit disposition within a corrected period without summing snapshots', () => {
    const input = monthlyVerifiedInput();
    const first = runTaxEngine(input);
    const retained = disposition(filingReview(first), {
      kind: 'retained-credit', amount: '35.00', sourceRefs: cells('留抵处置', 2, ['endingCredit'], 'credit-disposition-source'),
    });
    const corrected = runTaxEngine({
      ...input, operation: 'revise', requestId: 'tax-credit-corrected-r2', revision: 2,
      revisionReason: '同期间更正底稿并继承留抵证据', changedAt: 20,
      correction: {
        reason: '同期间更正底稿并继承留抵证据', reviewer: 'CORRECTION-REVIEWER',
        sourceRefs: cells('更正依据', 2, ['period'], 'correction-source'), correctedAt: 20,
        baseFingerprint: retained.output.result.filing.current.fingerprint,
      },
      changes: { title: '同期间更正后的留抵底稿' },
    }, retained.checkpoint);
    expect(corrected.output.result.filing.dispositionSummary).toMatchObject({
      currentCredit: '35.00', recordedRetainedCredit: '35.00', trustedNextPeriodOpening: '35.00', conserved: true,
    });
    const recordedAgain = disposition(corrected, {
      kind: 'retained-credit', amount: '35.00', sourceRefs: cells('留抵处置', 3, ['endingCredit'], 'credit-disposition-source'),
    }, 21);
    expect(recordedAgain.output.result.filing.dispositions).toHaveLength(2);
    expect(recordedAgain.output.result.filing.dispositionSummary).toMatchObject({
      currentCredit: '35.00', recordedRetainedCredit: '35.00', trustedNextPeriodOpening: '35.00', conserved: true,
    });
  });

  it('appends immutable corrected filings with per-line Decimal deltas and current-review final delivery', () => {
    const input = verifiedRunInput();
    const first = runTaxEngine(input);
    const reviewed = filingReview(first);
    const original = first.output.result.filing.current;
    const correctedLines = input.lines!.map((item) => item.id === 'OUT-A' ? { ...item, amount: '121.00' } : item);
    const corrected = runTaxEngine({
      ...input, operation: 'revise', requestId: 'tax-gate-corrected-r2', revision: 2,
      revisionReason: '依据用户补充来源更正销项税行', changedAt: 20,
      correction: {
        reason: '依据用户补充来源更正销项税行', reviewer: 'CORRECTION-REVIEWER',
        sourceRefs: cells('更正依据', 2, ['OUT-A'], 'correction-source'), correctedAt: 20,
        baseFingerprint: original.fingerprint,
      },
      changes: { lines: correctedLines },
    }, reviewed.checkpoint);
    const delta = corrected.output.result.filing.current.deltaByTaxLine.find((item) => item.lineId === 'OUT-A');
    expect(delta).toMatchObject({
      previous: { netAmount: '100.00', taxAmount: '10.00', grossAmount: '110.00' },
      current: { netAmount: '110.00', taxAmount: '11.00', grossAmount: '121.00' },
      delta: { netAmount: '10.00', taxAmount: '1.00', grossAmount: '11.00' },
    });
    expect(corrected.output.result.filing.current).toMatchObject({
      kind: 'corrected', revision: 2, reviewer: 'CORRECTION-REVIEWER', correctionOf: { revision: 1, fingerprint: original.fingerprint },
    });
    expect(corrected.output.result.filing.history).toHaveLength(2);
    expect(corrected.output.result.filing.history[0]).toEqual(original);
    expect(corrected.output.result.review.readyForDelivery).toBe(false);

    expect(() => filingReview(corrected, 21, {
      filingReview: {
        decision: 'ready', fingerprint: original.fingerprint, reviewedOn: '2099-12-31',
        sourceRefs: cells('复核记录', 3, ['filingFingerprint'], 'filing-review-source'),
      },
    })).toThrow('fingerprint 已陈旧');
    const reReviewed = filingReview(corrected, 21);
    expect(reReviewed.output.result.review).toMatchObject({ readyForDelivery: true, productionEligible: true, filingReviewReady: true });
    expect(() => runTaxEngine({
      operation: 'deliver', requestId: corrected.output.result.requestId, revision: 2,
      delivery: { generationId: 'tax-gate-final-unbound', mode: 'final' },
    }, reReviewed.checkpoint)).toThrow('签名包内的生产规则资源');
    const final = runTaxEngine({
      operation: 'deliver', requestId: corrected.output.result.requestId, revision: 2,
      delivery: { generationId: 'tax-gate-final', mode: 'final', ruleBasis: verifiedGateDeliveryBasis() },
    }, reReviewed.checkpoint);
    expect(final.output.delivery).toMatchObject({ mode: 'final', draft: false, testDraft: false });
    expect(final.output.delivery?.document.content.text).toContain('FINAL 本地底稿；未申报');
    expect(final.output.delivery?.archive.manifest.content).toMatchObject({ filingDeclared: false, externalSubmission: false, taxPayment: false });
    expect(final.output.result.filing.history).toEqual([corrected.output.result.filing.current]);
    expect(final.checkpoint.filingHistory[0]).toEqual(original);
    expect(final.checkpoint.filingHistory[1]).toEqual(corrected.output.result.filing.current);
  });

  it('requires reviewer, reason, current revision and matching issue fingerprints', () => {
    const input = verifiedRunInput();
    input.lines!.push(line({ id: 'UNKNOWN', amount: '10.00', taxCode: 'UNKNOWN' }));
    const first = runTaxEngine(input);
    const issue = first.output.result.calculation.issues.find((item) => item.id === 'VAT_RULE_NOT_FOUND:UNKNOWN')!;
    expect(() => filingReview(first, 10, { reviewer: '' })).toThrow('复核人');
    expect(() => filingReview(first, 10, { reason: '' })).toThrow('复核理由');
    expect(() => runTaxEngine({
      operation: 'review', requestId: first.output.result.requestId, revision: 1,
      decisions: [{ issueId: issue.id, fingerprint: 'stale', issueRevision: 1, decision: 'acknowledged', reason: '核对并排除未知税码行', reviewer: 'REVIEWER', decidedAt: 10 }],
    }, first.checkpoint)).toThrow('fingerprint 已陈旧');
    expect(() => runTaxEngine({
      operation: 'review', requestId: first.output.result.requestId, revision: 1,
      decisions: [{ issueId: issue.id, fingerprint: issue.fingerprint, issueRevision: 0, decision: 'acknowledged', reason: '核对并排除未知税码行', reviewer: 'REVIEWER', decidedAt: 10 }],
    }, first.checkpoint)).toThrow('issueRevision 已陈旧');
    const acknowledged = runTaxEngine({
      operation: 'review', requestId: first.output.result.requestId, revision: 1,
      decisions: [{ issueId: issue.id, fingerprint: issue.fingerprint, issueRevision: 1, decision: 'acknowledged', reason: '核对并排除未知税码行', reviewer: 'REVIEWER', decidedAt: 10 }],
    }, first.checkpoint);
    expect(acknowledged.output.result.review.acknowledgedIssueIds).toContain(issue.id);
  });

  it('fails closed for missing classification, test/synthetic/unverified rules and revise-only conflicts', () => {
    const missingSynthetic = verifiedRunInput() as unknown as Record<string, unknown>;
    delete (missingSynthetic.rules as Record<string, unknown>).synthetic;
    expect(() => runTaxEngine(missingSynthetic as unknown as TaxEngineInput)).toThrow('缺失不得按 production false');
    const missingTestOnly = verifiedRunInput() as unknown as Record<string, unknown>;
    delete (missingTestOnly.rules as Record<string, unknown>).testOnly;
    expect(() => runTaxEngine(missingTestOnly as unknown as TaxEngineInput)).toThrow('缺失不得按 production false');

    for (const input of [runInput(), reviewedRunInput()]) {
      const draft = runTaxEngine({ ...input, operation: 'deliver', delivery: { generationId: `draft-${input.requestId}`, mode: 'draft' } }, runTaxEngine(input).checkpoint);
      expect(draft.output.delivery?.draft).toBe(true);
      expect(draft.output.delivery?.testDraft).toBe(true);
      expect(draft.output.delivery?.document.content.text).toContain('TEST DRAFT');
      expect(() => runTaxEngine({ ...input, operation: 'deliver', delivery: { generationId: `final-${input.requestId}`, mode: 'final' } }, draft.checkpoint)).toThrow('final 交付被阻止');
    }

    const unverifiedInput = verifiedRunInput();
    unverifiedInput.rules!.verification = { status: 'unverified' };
    const unverified = runTaxEngine(unverifiedInput);
    const issue = unverified.output.result.calculation.issues.find((item) => item.id === 'RULE_UNVERIFIED')!;
    expect(issue.resolution).toBe('revise');
    expect(unverified.output.result.review.productionEligible).toBe(false);
    expect(() => runTaxEngine({
      operation: 'review', requestId: unverified.output.result.requestId, revision: 1,
      review: {
        issueIds: [issue.id], decision: 'acknowledged', reason: '试图确认未验证规则', reviewer: 'REVIEWER', decidedAt: 1, expectedRevision: 1,
        fingerprints: [{ issueId: issue.id, fingerprint: issue.fingerprint }],
      },
    }, unverified.checkpoint)).toThrow('必须修订');

    const conflictInput = verifiedRunInput();
    conflictInput.rules!.vatRates.push({ id: 'vat-conflict', taxCode: 'TEST-A', rate: '0.15', effectiveFrom: '2099-01-01', effectiveTo: '2099-12-31' });
    const conflict = runTaxEngine(conflictInput);
    expect(conflict.output.result.calculation.issues.find((item) => item.id === 'VAT_RULE_CONFLICT:OUT-A')?.resolution).toBe('revise');
    expect(conflict.output.result.review.productionEligible).toBe(false);

    const missingSource = verifiedRunInput();
    missingSource.rules!.provenance = null;
    expect(runTaxEngine(missingSource).output.result.calculation.issues.find((issue) => issue.id === 'RULE_SOURCE_MISSING')?.resolution).toBe('revise');
  });

  it('recomputes delivery from authoritative case data and remains deterministic', () => {
    const input = verifiedRunInput();
    const first = runTaxEngine(input);
    const again = runTaxEngine({ ...input, lines: [...input.lines!].reverse(), expenses: [...input.expenses!].reverse() });
    expect(again.output).toEqual(first.output);
    const tampered = runTaxEngine(input).checkpoint;
    tampered.calculation = {
      ...first.output.result.calculation,
      vat: { ...first.output.result.calculation.vat, outputTax: '999999.00' },
    };
    tampered.report = { ...first.output.result.report, markdown: 'tampered mutable summary' };
    const request: TaxEngineInput = { operation: 'deliver', requestId: input.requestId, revision: 1, delivery: { generationId: 'recompute-draft', mode: 'draft' } };
    const clean = runTaxEngine(request, first.checkpoint);
    const recomputed = runTaxEngine(request, tampered);
    expect(recomputed.output.delivery).toEqual(clean.output.delivery);
    expect(recomputed.output.result.calculation.vat.outputTax).toBe('10.00');
    expect(recomputed.output.result.report.markdown).not.toContain('tampered mutable summary');
  });

  it('keeps the verified gate fixture structurally explicit without presenting it as law', () => {
    const rules = verifiedGateRules();
    expect(rules).toMatchObject({ synthetic: false, testOnly: false, verification: { status: 'verified' } });
    expect(rules.provenance?.citation).toContain('no current-law claim');
  });
});
