import { describe, expect, it } from 'vitest';
import { runFinanceEngine } from '../src/engine';
import type { FinanceCloseAdjustmentInput, FinanceVoucherLine } from '../src/accounting-types';
import { financeFixedCloseRunInput } from './fixtures';

function fen(value: string): bigint {
  const match = /^(-?)(\d+)\.(\d{2})$/.exec(value);
  if (!match) throw new Error(`invalid CNY ${value}`);
  const result = BigInt(match[2]) * 100n + BigInt(match[3]);
  return match[1] ? -result : result;
}

function reviewableDecisions(result: ReturnType<typeof runFinanceEngine>['output']['result']) {
  return result.issues.filter((issue) => issue.resolution === 'review').map((issue, index) => ({
    issueId: issue.id, fingerprint: issue.fingerprint, issueRevision: issue.revision,
    decision: 'reviewed' as const, reviewer: '固定资产复核员', reason: '已核对当前 revision 来源与余额', decidedAt: 100 + index,
  }));
}

function depreciationDifferenceInput() {
  const input = financeFixedCloseRunInput();
  const vouchers = input.sources.find((source) => source.kind === 'vouchers')!;
  for (const row of vouchers.table!.rows) {
    const voucherId = row[0]?.value;
    if (voucherId === 'FA-DEP') {
      const debit = row[4]!;
      const credit = row[5]!;
      if (debit.value === '10.00') debit.value = '9.99';
      if (credit.value === '10.00') credit.value = '9.99';
    }
  }
  return input;
}

describe('finance fixed asset six-close-source plus card/event integration', () => {
  it('recomputes fixed assets from real previews and includes results in fingerprint, workbook and DOCX plan', () => {
    const input = financeFixedCloseRunInput();
    const first = runFinanceEngine(input);
    const result = first.output.result;
    const close = result.accountingClose!;
    const fixed = close.fixedAssets!;
    expect(result.sources).toHaveLength(8);
    expect(result.sources.map((source) => source.recordCount)).toEqual([2, 2, 2, 8, 8, 18, 1, 2]);
    expect(close.conserved).toBe(true);
    expect(close.exceptions).toEqual([]);
    expect(close.trialBalanceConservation).toMatchObject({ openingDebit: '2400.00', openingCredit: '2400.00', periodDebit: '1130.00', periodCredit: '1130.00', closingDebit: '2690.00', closingCredit: '2690.00', conserved: true });
    expect(close.cashConservation).toMatchObject({ openingNet: '1000.00', closingNet: '890.00', ledgerNetChange: '-110.00', cashFlowNet: '-110.00', conserved: true });
    expect(close.incomeStatementWorkpaper).toMatchObject({ income: '300.00', expense: '160.00', profit: '140.00' });
    expect(close.balanceSheetWorkpaper).toMatchObject({ assets: '2360.00', liabilities: '320.00', mappedEquity: '1900.00', currentEarnings: '140.00', equity: '2040.00', liabilitiesAndEquity: '2360.00', conserved: true });
    expect(fixed.totals).toEqual({
      openingCost: '1200.00', currentPeriodAdditions: '300.00', disposalCost: '240.00', closingCost: '1260.00',
      openingAccumulatedDepreciation: '200.00', currentPeriodDepreciation: '10.00', disposalAccumulatedDepreciation: '40.00', closingAccumulatedDepreciation: '170.00',
      openingNetBookValue: '1000.00', closingNetBookValue: '1090.00', disposalNetBookValue: '200.00', disposalProceeds: '180.00', disposalModelDifference: '-20.00',
    });
    const row = fixed.assets[0]!;
    expect(fen(row.openingCost) + fen(row.currentPeriodAdditions) - fen(row.disposalCost)).toBe(fen(row.closingCost));
    expect(fen(row.openingAccumulatedDepreciation) + fen(row.currentPeriodDepreciation) - fen(row.disposalAccumulatedDepreciation)).toBe(fen(row.closingAccumulatedDepreciation));
    expect(fen(row.closingCost) - fen(row.closingAccumulatedDepreciation)).toBe(fen(row.closingNetBookValue));
    expect(fixed.accountReconciliations.every((reconciliation) => reconciliation.difference === '0.00' && reconciliation.conserved)).toBe(true);
    expect(result.report.workbook.sheets.map((sheet) => sheet.name)).toEqual(expect.arrayContaining(['固定资产折旧处置', '固定资产总账勾稽', '固定资产汇总']));
    expect(runFinanceEngine(input).output.result.resultFingerprint).toBe(result.resultFingerprint);

    const sensitive = runFinanceEngine({
      operation: 'deliver', requestId: result.requestId, revision: 1, action: 'deliver-sensitive-results',
      delivery: { generationId: 'fixed-sensitive-draft', mode: 'draft', scope: 'sensitive-detail', sensitiveAuthorization: { detailGranted: true, scopeGranted: true } },
    }, first.checkpoint);
    expect(sensitive.output.delivery?.document.content.text).toContain('固定资产卡片');
    expect(sensitive.output.delivery?.document.content.text).toContain('不形成税务折旧结论');
    expect(sensitive.output.delivery?.workbook.sheets.find((sheet) => sheet.name === '固定资产折旧处置')?.rows.some((row) => row.includes('FA-1'))).toBe(true);

    const ordinary = runFinanceEngine({
      operation: 'deliver', requestId: result.requestId, revision: 1,
      delivery: { generationId: 'fixed-redacted-draft', mode: 'draft', scope: 'redacted-summary' },
    }, sensitive.checkpoint);
    expect(ordinary.output.result.deliveryPreparations).toHaveLength(1);
    expect(ordinary.output.result.deliveryPreparations[0]?.generationId).toBe('fixed-redacted-draft');
    expect(ordinary.checkpoint?.deliveryPreparations).toHaveLength(1);
    const serialized = JSON.stringify(ordinary.output.delivery);
    expect(ordinary.output.delivery?.workbook.sheets.find((sheet) => sheet.name === '脱敏摘要')?.rows).toEqual(expect.arrayContaining([
      ['固定资产卡片数', 1], ['固定资产追加/处置记录数', 2], ['固定资产折旧处置守恒', '通过'], ['固定资产总账勾稽', '通过'],
    ]));
    for (const forbidden of ['FA-1', '1200.00', '1260.00', '1090.00', '180.00', '固定资产原值']) expect(serialized).not.toContain(forbidden);

    const changed = financeFixedCloseRunInput();
    changed.sources.find((source) => source.kind === 'fixed-assets')!.table!.rows[1][5].value = '199.00';
    changed.sources.find((source) => source.kind === 'fixed-assets')!.table!.rows[1][6].value = '1001.00';
    expect(runFinanceEngine(changed).output.result.resultFingerprint).not.toBe(result.resultFingerprint);
  });

  it('keeps preflight aggregate-only for the two new real source kinds', () => {
    const preflight = runFinanceEngine({ ...financeFixedCloseRunInput(), action: 'finance-preflight' });
    expect(preflight.output.counts).toMatchObject({ sources: 8, accounts: 8, openingBalances: 8, voucherLines: 18, fixedAssetCards: 1, fixedAssetEvents: 2 });
    expect(preflight.output.conservation?.allConserved).toBe(true);
    const serialized = JSON.stringify(preflight);
    for (const forbidden of ['FA-1', '1200.00', '1260.00', '1601', '固定资产卡片.xlsx', 'resultFingerprint']) expect(serialized).not.toContain(forbidden);
  });

  it('makes ledger differences revise blockers and invalidates old review after the repairing revision', () => {
    const first = runFinanceEngine(depreciationDifferenceInput());
    const issue = first.output.result.issues.find((item) => item.code === 'fixed-asset-ledger-difference');
    expect(issue).toMatchObject({ revision: 1, resolution: 'revise', status: 'pending' });
    expect(first.output.result.accountingClose?.fixedAssets?.accountReconciliations.find((row) => row.kind === 'accumulated-depreciation')).toMatchObject({ calculatedClosing: '170.00', ledgerBalance: '169.99', difference: '0.01', conserved: false });
    expect(first.output.result.reviewSummary.readyForFinalDelivery).toBe(false);

    const reviewed = runFinanceEngine({
      operation: 'review', requestId: first.output.result.requestId, revision: 1,
      decisions: reviewableDecisions(first.output.result),
    }, first.checkpoint);
    expect(reviewed.output.result.reviewDecisions.length).toBeGreaterThan(0);
    expect(reviewed.output.result.reviewSummary.readyForFinalDelivery).toBe(false);
    expect(() => runFinanceEngine({
      operation: 'review', requestId: first.output.result.requestId, revision: 1,
      decisions: [{ issueId: issue!.id, fingerprint: issue!.fingerprint, issueRevision: 1, decision: 'reviewed', reviewer: '不得消除', reason: '差异必须修订', decidedAt: 999 }],
    }, reviewed.checkpoint)).toThrow(/必须修订/);

    const voucherSource = first.checkpoint.sources.find((source) => source.kind === 'vouchers')!;
    const originals = voucherSource.normalized!.records.filter((record) => (record as FinanceVoucherLine).voucherId === 'FA-DEP') as FinanceVoucherLine[];
    const adjustment: FinanceCloseAdjustmentInput = {
      id: 'FIX-DEP', originalVoucherId: 'FA-DEP', kind: 'adjustment', reason: 'TEST-ONLY 补足总账折旧差额', reviewer: '固定资产复核员', reviewedAt: '2026-01-31T13:00:00Z',
      lines: [
        { ...structuredClone(originals.find((line) => line.accountCode === '6601')!), voucherId: 'FIX-DEP', debit: '0.01', credit: '0.00' },
        { ...structuredClone(originals.find((line) => line.accountCode === '1602')!), voucherId: 'FIX-DEP', debit: '0.00', credit: '0.01' },
      ],
    };
    const revised = runFinanceEngine({ operation: 'revise', requestId: 'fixed-close-repair-v2', revision: 2, closeAdjustments: [adjustment] }, reviewed.checkpoint);
    expect(revised.output.result.accountingClose?.fixedAssets?.conserved).toBe(true);
    expect(revised.output.result.accountingClose?.fixedAssets?.accountReconciliations.every((row) => row.difference === '0.00')).toBe(true);
    expect(revised.output.result.reviewDecisions.every((decision) => decision.revision === 1)).toBe(true);
    expect(revised.output.result.issues.filter((item) => item.resolution === 'review')).toEqual(expect.arrayContaining([expect.objectContaining({ revision: 2, status: 'pending' })]));
    expect(revised.output.result.reviewSummary.readyForFinalDelivery).toBe(false);
    expect(revised.output.result.resultFingerprint).not.toBe(first.output.result.resultFingerprint);
  });
});
