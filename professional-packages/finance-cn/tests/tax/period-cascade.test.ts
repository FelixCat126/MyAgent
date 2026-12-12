import { describe, expect, it } from 'vitest';
import { runTaxEngine } from '../../src/tax/engine';
import { TAX_DISCLAIMERS } from '../../src/tax/types';
import type { TaxEngineOutput, TaxPeriodCascadePeriodResult, TaxReviewInput } from '../../src/tax/types';
import { cells, line, verifiedRunInput } from './fixtures';

function review(run: TaxEngineOutput, at: number, period?: TaxPeriodCascadePeriodResult): TaxEngineOutput {
  const current = period ?? run.output.result;
  const filing = 'current' in current ? current.current : current.filing.current;
  const taxPeriod = current.period;
  return runTaxEngine({
    operation: 'review', requestId: run.checkpoint.requestId, revision: run.checkpoint.revision,
    review: {
      issueIds: [], fingerprints: [], reason: '逐期本地底稿人工复核', reviewer: 'PERIOD-REVIEWER', decidedAt: at,
      expectedRevision: run.output.result.revision,
      ...(period ? { periodRequestId: period.requestId, periodRevision: period.revision } : {}),
      filingReview: {
        decision: 'ready', fingerprint: filing.fingerprint, reviewedOn: taxPeriod.end,
        sourceRefs: cells('逐期复核', at, ['fingerprint'], `review-${at}`),
      },
    },
  }, run.checkpoint);
}

function retained(run: TaxEngineOutput, amount: string, at: number, period?: TaxPeriodCascadePeriodResult): TaxEngineOutput {
  return runTaxEngine({
    operation: 'review', requestId: run.checkpoint.requestId, revision: run.checkpoint.revision,
    review: {
      issueIds: [], fingerprints: [], reason: '用户确认全部期末留抵结转', reviewer: 'CREDIT-REVIEWER', decidedAt: at,
      expectedRevision: run.output.result.revision,
      ...(period ? { periodRequestId: period.requestId, periodRevision: period.revision } : {}),
      disposition: { kind: 'retained-credit', amount, sourceRefs: cells('留抵处置', at, ['amount'], `credit-${at}`) },
    },
  }, run.checkpoint);
}

function recordDisposition(
  run: TaxEngineOutput,
  value: NonNullable<TaxReviewInput['disposition']>,
  at: number,
  period?: TaxPeriodCascadePeriodResult,
): TaxEngineOutput {
  return runTaxEngine({
    operation: 'review', requestId: run.checkpoint.requestId, revision: run.checkpoint.revision,
    review: {
      issueIds: [], fingerprints: [], reason: '逐期记录用户超额处置', reviewer: 'PERIOD-DISPOSITION-REVIEWER', decidedAt: at,
      expectedRevision: run.output.result.revision,
      ...(period ? { periodRequestId: period.requestId, periodRevision: period.revision } : {}),
      disposition: value,
    },
  }, run.checkpoint);
}

function threePeriods() {
  const input = verifiedRunInput();
  input.requestId = 'period-1';
  input.period = { id: 'P1', start: '2099-06-01', end: '2099-06-30' };
  input.filingSchedule = { ...input.filingSchedule!, reviewDueDate: '2099-07-10', filingDueDate: '2099-07-15' };
  const first = runTaxEngine(input);
  const draft = runTaxEngine({
    operation: 'deliver', requestId: 'period-1', revision: 1,
    delivery: { generationId: 'period-one-old-draft', mode: 'draft' },
  }, first.checkpoint);
  const firstReady = review(draft, 10);
  const firstRetained = retained(firstReady, '35.00', 11);
  const second = runTaxEngine({
    ...input, operation: 'revise', requestId: 'period-2', revision: 2, revisionReason: '第二期权威结转', changedAt: 12,
    continuation: {
      reason: '第二期权威结转', reviewer: 'CONTINUATION-REVIEWER', continuedAt: 12,
      sourceRefs: cells('期间接续', 2, ['endingCredit'], 'continuation-1'),
      previousFilingFingerprint: firstRetained.output.result.filing.current.fingerprint,
    },
    changes: {
      period: { id: 'P2', start: '2099-07-01', end: '2099-07-31' },
      filingSchedule: { ...input.filingSchedule!, reviewDueDate: '2099-08-10', filingDueDate: '2099-08-15' },
      lines: input.lines!.map((item) => ({ ...item, date: '2099-07-15' })),
      expenses: input.expenses!.map((item) => ({ ...item, date: '2099-07-15' })),
    },
  }, firstRetained.checkpoint);
  expect(second.output.result.calculation.vat.endingCredit).toBe('65.00');
  const secondReady = review(second, 13);
  const secondRetained = retained(secondReady, '65.00', 14);
  const third = runTaxEngine({
    ...input, operation: 'revise', requestId: 'period-3', revision: 3, revisionReason: '第三期权威结转', changedAt: 15,
    continuation: {
      reason: '第三期权威结转', reviewer: 'CONTINUATION-REVIEWER', continuedAt: 15,
      sourceRefs: cells('期间接续', 3, ['endingCredit'], 'continuation-2'),
      previousFilingFingerprint: secondRetained.output.result.filing.current.fingerprint,
    },
    changes: {
      period: { id: 'P3', start: '2099-08-01', end: '2099-08-31' },
      filingSchedule: { ...input.filingSchedule!, reviewDueDate: '2099-09-10', filingDueDate: '2099-09-15' },
      lines: input.lines!.map((item) => ({ ...item, date: '2099-08-15' })),
      expenses: input.expenses!.map((item) => ({ ...item, date: '2099-08-15' })),
    },
  }, secondRetained.checkpoint);
  expect(third.output.result.calculation.vat.endingCredit).toBe('95.00');
  return { input, first, second, third };
}

function cascade() {
  const fixture = threePeriods();
  const corrected = runTaxEngine({
    ...fixture.input, operation: 'revise', requestId: 'historical-correction', revision: 4,
    revisionReason: '历史第一期更正并级联重算', changedAt: 20,
    correction: {
      reason: '历史第一期更正并级联重算', reviewer: 'CASCADE-CORRECTOR', correctedAt: 20,
      sourceRefs: cells('历史更正', 2, ['OUT-A'], 'cascade-correction'),
      baseFingerprint: fixture.first.output.result.filing.current.fingerprint,
      targetRequestId: 'period-1', targetPeriodId: 'P1',
    },
    changes: { lines: fixture.input.lines!.map((item) => item.id === 'OUT-A' ? { ...item, amount: '121.00' } : item) },
  }, fixture.third.checkpoint);
  return { ...fixture, corrected };
}

function payableCascade() {
  const input = verifiedRunInput();
  input.requestId = 'payable-period-1';
  input.period = { id: 'PAY-P1', start: '2099-06-01', end: '2099-06-30' };
  input.filingSchedule = { ...input.filingSchedule!, reviewDueDate: '2099-07-10', filingDueDate: '2099-07-15' };
  input.lines = [line({ id: 'PAY-OUT', amountKind: 'gross', amount: '110.00', taxCode: 'TEST-A' })];
  const first = runTaxEngine(input);
  const firstPaid = recordDisposition(review(first, 10), {
    kind: 'payment', amount: '5.00', sourceRefs: cells('一期付款', 2, ['amount'], 'pay-p1-source'),
    receipt: { reference: 'PAY-P1-RECEIPT-5', sourceRefs: cells('一期付款回执', 2, ['reference'], 'pay-p1-receipt') },
  }, 11);
  expect(firstPaid.output.result.filing.dispositionSummary.trustedNextPeriodOpening).toBe('0.00');
  const second = runTaxEngine({
    ...input, operation: 'revise', requestId: 'payable-period-2', revision: 2,
    revisionReason: '第二期从已结清一期结转', changedAt: 12,
    continuation: {
      reason: '第二期从已结清一期结转', reviewer: 'CONTINUATION-REVIEWER', continuedAt: 12,
      sourceRefs: cells('期间接续', 2, ['endingCredit'], 'payable-continuation'),
      previousFilingFingerprint: firstPaid.output.result.filing.current.fingerprint,
    },
    changes: {
      period: { id: 'PAY-P2', start: '2099-07-01', end: '2099-07-31' },
      lines: input.lines.map((item) => ({ ...item, date: '2099-07-15' })),
      expenses: input.expenses!.map((item) => ({ ...item, date: '2099-07-15' })),
    },
  }, firstPaid.checkpoint);
  expect(second.output.result.calculation.vat.currentPayable).toBe('10.00');
  const secondPaid = recordDisposition(review(second, 13), {
    kind: 'payment', amount: '10.00', sourceRefs: cells('二期付款', 2, ['amount'], 'pay-p2-source'),
    receipt: { reference: 'PAY-P2-RECEIPT-10', sourceRefs: cells('二期付款回执', 2, ['reference'], 'pay-p2-receipt') },
  }, 14);
  const corrected = runTaxEngine({
    ...input, operation: 'revise', requestId: 'payable-historical-correction', revision: 3,
    revisionReason: '一期向下更正形成超额并级联', changedAt: 20,
    correction: {
      reason: '一期向下更正形成超额并级联', reviewer: 'CASCADE-CORRECTOR', correctedAt: 20,
      sourceRefs: cells('历史更正', 2, ['PAY-OUT'], 'payable-correction'),
      baseFingerprint: first.output.result.filing.current.fingerprint,
      targetRequestId: 'payable-period-1', targetPeriodId: 'PAY-P1',
    },
    changes: { lines: [line({ id: 'PAY-OUT', amountKind: 'gross', amount: '99.00', taxCode: 'TEST-A' })] },
  }, secondPaid.checkpoint);
  return { input, first, second, corrected };
}

describe('tax-cn historical correction continuation-DAG cascade', () => {
  it('recalculates every descendant from the latest corrected ending and marks old artifacts stale', () => {
    const { corrected } = cascade();
    const result = corrected.output.result.periodCascade!;
    expect(result.periods.map((period) => period.period.id)).toEqual(['P1', 'P2', 'P3']);
    expect(result.periods.map((period) => period.requestId)).toEqual(['historical-correction', 'historical-correction-c1', 'historical-correction-c2']);
    expect(result.periods.map((period) => period.current.vat.endingCredit)).toEqual(['34.00', '64.00', '94.00']);
    expect(result.periods.map((period) => period.delta.endingCredit)).toEqual(['-1.00', '-1.00', '-1.00']);
    expect(result.periods[0]!.creditBridge).toMatchObject({ openingAfter: '5.00', endingBefore: '35.00', endingAfter: '34.00', conserved: false });
    expect(result.periods[1]!.creditBridge).toMatchObject({ fromPeriodId: 'P1', openingBefore: '35.00', openingFromPreviousEnding: '34.00', openingAfter: '34.00', endingAfter: '64.00', conserved: false });
    expect(result.periods[2]!.creditBridge).toMatchObject({ fromPeriodId: 'P2', openingBefore: '65.00', openingFromPreviousEnding: '64.00', openingAfter: '64.00', endingAfter: '94.00', conserved: true });
    expect(result.allPeriodsConfirmed).toBe(false);
    expect(result.externalSubmission).toBe(false);
    expect(result.filingDeclared).toBe(false);
    expect(result.taxPayment).toBe(false);
    expect(result.taxRefund).toBe(false);
    expect(corrected.output.result.staleArtifacts).toContainEqual(expect.objectContaining({
      kind: 'delivery-preparation', generationId: 'period-one-old-draft', stale: true,
      supersededByRequestId: 'historical-correction', supersededByRevision: 4,
    }));
    expect(corrected.checkpoint.continuations.filter((edge) => edge.cascadeOfContinuationId)).toHaveLength(2);

    const delivered = runTaxEngine({
      operation: 'deliver', requestId: corrected.checkpoint.requestId, revision: 4,
      delivery: { generationId: 'period-cascade-draft', mode: 'draft' },
    }, corrected.checkpoint);
    expect(delivered.output.result.report.markdown).toContain('历史更正后续期间级联重算');
    const markdown = delivered.output.result.report.markdown;
    const openingBoundary = [
      `# ${delivered.output.result.report.visibleMark}税务计算与人工复核底稿`,
      '',
      ...TAX_DISCLAIMERS.map((item) => `> ${item}`),
      '',
      '## 版本、辖区与规则',
    ].join('\n');
    expect(markdown.startsWith(openingBoundary)).toBe(true);
    expect(openingBoundary).toContain('> 本包不自动申报、不缴税、不退款、不申请退税、不写回账簿、不生成真实文件；taxRefund=false，文件与哈希仅由宿主能力真实生成。');
    expect(markdown).not.toContain('本报告不是申报表、缴税凭证或账簿写回指令。DOCX/XLSX/ZIP 和真实哈希只能由已授权宿主能力生成。');
    expect(delivered.output.delivery?.document.content.text).toBe(markdown);
    expect(delivered.output.delivery?.workbook.sheets.map((sheet) => sheet.name)).toEqual(expect.arrayContaining([
      '期间级联重算', '级联回执去重', '陈旧成果不覆盖',
    ]));
    const receiptSheet = delivered.output.delivery?.workbook.sheets.find((sheet) => sheet.name === '级联回执去重');
    expect(delivered.output.result.periodCascade?.periods.flatMap((period) => period.receipts)).toEqual([]);
    expect(receiptSheet?.columns).toEqual(['期间', '类型', 'reference', '关联有效付款回执', '金额', '请求ID', 'revision', '来源单元格']);
    expect(receiptSheet?.rows).toEqual([
      ['-', '-', '-', '-', '-', '-', '-', '无付款/退款/其他处置回执记录（不表示已付款、已申报或已退款）；无来源单元格'],
    ]);
    const cascadeEntry = delivered.output.delivery?.archive.entries.find((entry) => entry.kind === 'inline-json' && entry.name === 'period-cascade.json');
    expect(cascadeEntry).toBeDefined();
    expect(cascadeEntry && 'content' in cascadeEntry ? cascadeEntry.content : undefined).toMatchObject({
      generationId: 'period-cascade-draft', externalSubmission: false, filingDeclared: false, taxPayment: false, taxRefund: false,
      cascade: { id: result.id }, staleArtifacts: [expect.objectContaining({ generationId: 'period-one-old-draft' })],
    });
    expect(Buffer.byteLength(JSON.stringify(delivered), 'utf8')).toBeLessThan(2 * 1024 * 1024);
  });

  it('requires separate current period review and disposition identities and rejects old filing fingerprints', () => {
    const { corrected } = cascade();
    const july = corrected.output.result.periodCascade!.periods[1]!;
    expect(july.staleReviews.length).toBeGreaterThan(0);
    expect(() => runTaxEngine({
      operation: 'review', requestId: corrected.checkpoint.requestId, revision: 4,
      review: {
        issueIds: [], fingerprints: [], reason: '试图复用旧期间复核', reviewer: 'STALE-REVIEWER', decidedAt: 21, expectedRevision: 4,
        periodRequestId: july.requestId, periodRevision: 4,
        filingReview: {
          decision: 'ready', fingerprint: july.staleReviews[0]!.filingFingerprint, reviewedOn: '2099-07-31',
          sourceRefs: cells('陈旧复核', 2, ['fingerprint'], 'stale-review'),
        },
      },
    }, corrected.checkpoint)).toThrow('fingerprint');

    const reviewed = review(corrected, 22, july);
    expect(reviewed.output.result.requestId).toBe(july.requestId);
    expect(reviewed.output.result.periodCascade!.periods.find((period) => period.period.id === 'P2')?.confirmed).toBe(false);
    const settled = retained(reviewed, '64.00', 23, july);
    expect(settled.output.result.periodCascade!.periods.find((period) => period.period.id === 'P2')).toMatchObject({
      confirmed: true,
      creditBridge: { openingAfter: '34.00', endingAfter: '64.00', recordedRetainedCredit: '64.00', conserved: true },
    });
    expect(settled.output.result.periodCascade!.periods.find((period) => period.period.id === 'P1')?.confirmed).toBe(false);
  });

  it('exposes kinded excess receipts per period without inheriting descendant dispositions', () => {
    const { corrected } = payableCascade();
    const initial = corrected.output.result.periodCascade!;
    expect(initial.periods.map((period) => period.period.id)).toEqual(['PAY-P1', 'PAY-P2']);
    expect(initial.periods[0]?.dispositionSummary).toMatchObject({
      currentPayable: '4.00', recordedPaymentAmount: '5.00', overpaymentAmount: '1.00',
      unresolvedOverpaymentAmount: '1.00', conserved: false,
    });
    expect(initial.periods[1]?.dispositionSummary).toMatchObject({
      currentPayable: '10.00', recordedPaymentAmount: '10.00', overpaymentAmount: '0.00',
      recordedRefundAmount: '0.00', recordedOtherDispositionAmount: '0.00', conserved: true,
    });
    expect(initial.periods[0]?.receipts.map((receipt) => [receipt.kind, receipt.reference])).toEqual([['payment', 'PAY-P1-RECEIPT-5']]);
    expect(initial.periods[1]?.receipts.map((receipt) => [receipt.kind, receipt.reference])).toEqual([['payment', 'PAY-P2-RECEIPT-10']]);

    const firstPeriod = initial.periods[0]!;
    const rootReviewed = review(corrected, 21, firstPeriod);
    expect(() => recordDisposition(rootReviewed, {
      kind: 'refund', amount: '0.40', sourceRefs: cells('一期退款', 2, ['amount'], 'pay-p1-refund'),
      receipt: { reference: 'PAY-P1-REFUND-040', sourceRefs: cells('一期退款回执', 2, ['reference'], 'pay-p1-refund-receipt') },
      paymentReceiptReference: 'PAY-P2-RECEIPT-10',
    }, 22, firstPeriod)).toThrow('同期间、同 lineage 的有效付款回执');
    const partial = recordDisposition(rootReviewed, {
      kind: 'refund', amount: '0.40', sourceRefs: cells('一期退款', 2, ['amount'], 'pay-p1-refund'),
      receipt: { reference: 'PAY-P1-REFUND-040', sourceRefs: cells('一期退款回执', 2, ['reference'], 'pay-p1-refund-receipt') },
      paymentReceiptReference: 'PAY-P1-RECEIPT-5',
    }, 22, firstPeriod);
    expect(partial.output.result.periodCascade?.periods[0]?.dispositionSummary).toMatchObject({
      unresolvedOverpaymentAmount: '0.60', conserved: false,
    });
    const closed = recordDisposition(partial, {
      kind: 'other-disposition', amount: '0.60', sourceRefs: cells('一期其他处置', 2, ['amount'], 'pay-p1-other'),
      receipt: { reference: 'PAY-P1-OTHER-060', sourceRefs: cells('一期其他回执', 2, ['reference'], 'pay-p1-other-receipt') },
      paymentReceiptReference: 'PAY-P1-RECEIPT-5',
    }, 23, firstPeriod);
    const closedFirst = closed.output.result.periodCascade!.periods[0]!;
    const closedSecond = closed.output.result.periodCascade!.periods[1]!;
    expect(closedFirst.dispositionSummary).toMatchObject({
      remainingPayable: '-1.00', recordedRefundAmount: '0.40', recordedOtherDispositionAmount: '0.60',
      unresolvedOverpaymentAmount: '0.00', trustedNextPeriodOpening: '0.00', conserved: true,
    });
    expect(closedFirst.receipts).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'payment', reference: 'PAY-P1-RECEIPT-5', amount: '5.00' }),
      expect.objectContaining({ kind: 'refund', reference: 'PAY-P1-REFUND-040', amount: '0.40', paymentReceiptReference: 'PAY-P1-RECEIPT-5' }),
      expect.objectContaining({ kind: 'other-disposition', reference: 'PAY-P1-OTHER-060', amount: '0.60', paymentReceiptReference: 'PAY-P1-RECEIPT-5' }),
    ]));
    expect(closedSecond.receipts).toEqual([
      expect.objectContaining({ kind: 'payment', reference: 'PAY-P2-RECEIPT-10', amount: '10.00' }),
    ]);
    expect(closedSecond.dispositionSummary).toMatchObject({
      recordedPaymentAmount: '10.00', recordedRefundAmount: '0.00', recordedOtherDispositionAmount: '0.00',
      unresolvedOverpaymentAmount: '0.00', conserved: true,
    });

    const allReviewed = review(closed, 24, closedSecond);
    expect(allReviewed.output.result.periodCascade?.allPeriodsConfirmed).toBe(true);
    const delivered = runTaxEngine({
      operation: 'deliver', requestId: allReviewed.checkpoint.requestId, revision: 3,
      delivery: { generationId: 'payable-cascade-excess-draft', mode: 'draft' },
    }, allReviewed.checkpoint);
    const receiptRows = delivered.output.delivery?.workbook.sheets.find((sheet) => sheet.name === '级联回执去重')?.rows;
    expect(receiptRows).toEqual(expect.arrayContaining([
      expect.arrayContaining(['PAY-P1', 'payment', 'PAY-P1-RECEIPT-5']),
      expect.arrayContaining(['PAY-P1', 'refund', 'PAY-P1-REFUND-040', 'PAY-P1-RECEIPT-5']),
      expect.arrayContaining(['PAY-P1', 'other-disposition', 'PAY-P1-OTHER-060', 'PAY-P1-RECEIPT-5']),
      expect.arrayContaining(['PAY-P2', 'payment', 'PAY-P2-RECEIPT-10']),
    ]));
    expect(receiptRows?.filter((row) => row[0] === 'PAY-P2')).toHaveLength(1);
    const cascadeSheet = delivered.output.delivery?.workbook.sheets.find((sheet) => sheet.name === '期间级联重算');
    expect(cascadeSheet?.rows[0]).toMatchObject({ 10: '1.00', 11: '0.40', 12: '0.60', 13: '0.00', 14: 'true' });
    expect(delivered.output.delivery?.archive.manifest.content).toMatchObject({
      taxRefund: false,
      dispositionSummary: { overpaymentAmount: '1.00', unresolvedOverpaymentAmount: '0.00', conserved: true },
    });
  });

  it('fails closed for stale roots, successor opening overrides and malformed continuation topology', () => {
    const fixture = threePeriods();
    const base = {
      ...fixture.input, operation: 'revise' as const, requestId: 'bad-cascade', revision: 4,
      revisionReason: '负向级联测试', changedAt: 30,
      changes: { lines: fixture.input.lines! },
    };
    expect(() => runTaxEngine({
      ...base,
      correction: {
        reason: '陈旧根指纹', reviewer: 'CASCADE-CORRECTOR', correctedAt: 30,
        sourceRefs: cells('历史更正', 2, ['OUT-A'], 'bad-cascade'), baseFingerprint: 'stale', targetRequestId: 'period-1',
      },
    }, fixture.third.checkpoint)).toThrow('baseFingerprint');
    expect(() => runTaxEngine({
      ...base, requestId: 'bad-opening',
      correction: {
        reason: '试图覆盖后继期初', reviewer: 'CASCADE-CORRECTOR', correctedAt: 30,
        sourceRefs: cells('历史更正', 2, ['openingCredit'], 'bad-opening'),
        baseFingerprint: fixture.second.output.result.filing.current.fingerprint, targetRequestId: 'period-2',
      },
      changes: { openingCredit: { amount: '1', sourceCell: cells('历史更正', 3, ['openingCredit'], 'bad-opening')[0]! } },
    }, fixture.third.checkpoint)).toThrow('禁止覆盖 openingCredit');

    const malformed = JSON.parse(JSON.stringify(fixture.third.checkpoint)) as TaxEngineOutput['checkpoint'];
    malformed.continuations.push({ ...malformed.continuations[0]! });
    expect(() => runTaxEngine({
      operation: 'deliver', requestId: 'period-3', revision: 3,
      delivery: { generationId: 'malformed-cascade-draft', mode: 'draft' },
    }, malformed)).toThrow('continuation');
  });
});
