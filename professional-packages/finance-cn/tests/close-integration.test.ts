import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { runFinanceEngine } from '../src/engine';
import type {
  FinanceEngineInput,
  FinanceHostRuleResource,
  FinanceRunResult,
  FinanceSignedRuleResourceBasis,
} from '../src/engine-types';
import type { FinanceCloseAdjustmentInput, FinanceVoucherLine } from '../src/accounting-types';
import type { VoucherTableMapping } from '../src/normalize';
import { deriveFinanceOpening } from '../src/stable';
import structuralRule from '../rules/structural-close-policy.json';
import { financeChangedSource, financeCloseRunInput, financeSourceRevisionInput } from './fixtures';

const RULE_PATH = 'rules/structural-close-policy.json';

async function hostResource(): Promise<FinanceHostRuleResource> {
  const bytes = await fs.readFile(new URL(`../${RULE_PATH}`, import.meta.url));
  return {
    ruleSetId: structuralRule.ruleSetId,
    relativePath: RULE_PATH,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    size: bytes.byteLength,
    content: structuredClone(structuralRule),
  };
}

async function basis(): Promise<FinanceSignedRuleResourceBasis> {
  const resource = await hostResource();
  return {
    kind: 'signed-rule-resources', asOf: '2026-01-31',
    resources: [{ ruleSetId: resource.ruleSetId, relativePath: resource.relativePath, sha256: resource.sha256 }],
  };
}

function reviewAll(run: ReturnType<typeof runFinanceEngine>) {
  const result = run.output.result;
  const checkpoint = run.checkpoint;
  const pending = result.issues.filter((issue) => issue.status === 'pending' && issue.resolution === 'review');
  return runFinanceEngine({
    operation: 'review', requestId: result.requestId, revision: result.revision,
    decisions: pending.map((issue, index) => ({
      issueId: issue.id, fingerprint: issue.fingerprint, issueRevision: issue.revision,
      decision: 'reviewed', reviewer: 'SENSITIVE-REVIEWER-TEXT', reason: 'SENSITIVE-REVIEW-REASON', decidedAt: 100 + index,
    })),
  }, checkpoint);
}

async function finalInput(result: FinanceRunResult, generationId: string, scope: 'redacted-summary' | 'sensitive-detail' = 'redacted-summary'): Promise<FinanceEngineInput> {
  return {
    operation: 'deliver', requestId: result.requestId, revision: result.revision,
    delivery: {
      generationId, mode: 'final', scope,
      ...(scope === 'sensitive-detail' ? { sensitiveAuthorization: { detailGranted: true, scopeGranted: true } } : {}),
    },
    expectedFingerprint: result.resultFingerprint,
    ruleResourceBasis: await basis(),
    resource: await hostResource(),
  };
}

describe('finance-cn six-source close integration and final security', () => {
  it('drives trial balance, aging, cash and workpapers from six real table previews', () => {
    const first = runFinanceEngine(financeCloseRunInput());
    const close = first.output.result.accountingClose!;
    expect(close.conserved).toBe(true);
    expect(close.exceptions).toEqual([]);
    expect(close.trialBalanceConservation).toMatchObject({ closingDebit: '1520.00', closingCredit: '1520.00', conserved: true });
    expect(close.cashConservation).toMatchObject({ ledgerNetChange: '10.00', cashFlowNet: '10.00', difference: '0.00' });
    expect(close.incomeStatementWorkpaper).toMatchObject({ kind: 'workpaper', profit: '170.00' });
    expect(close.balanceSheetWorkpaper).toMatchObject({ kind: 'workpaper', assets: '1390.00', liabilitiesAndEquity: '1390.00' });
    expect(first.output.result.report.workbook.sheets.map((sheet) => sheet.name)).toEqual(expect.arrayContaining([
      '凭证平衡', '试算平衡', '往来辅助余额', '账龄汇总', '直接法现金流', '资产负债表底稿', '利润表底稿',
    ]));
    expect(first.output.result.resultFingerprint).toMatch(/^[a-f0-9]{64}$/);
    expect(runFinanceEngine(financeCloseRunInput()).output.result.resultFingerprint).toBe(first.output.result.resultFingerprint);
  });

  it('allows an unverified close only as a draft and never upgrades reviewed material to final', async () => {
    const input = financeCloseRunInput();
    const vouchers = input.sources.find((source) => source.kind === 'vouchers')!;
    vouchers.table!.rows[1][10].value = '';
    const first = runFinanceEngine(input);
    expect(first.output.result.accountingClose?.conserved).toBe(true);
    expect(first.output.result.issues.filter((issue) => issue.code === 'UNVERIFIED_MATERIAL')).toHaveLength(1);
    expect(first.output.result.reviewSummary.readyForFinalDelivery).toBe(false);

    const draft = runFinanceEngine({
      operation: 'deliver', requestId: first.output.result.requestId, revision: 1,
      delivery: { generationId: 'unverified-close-draft', mode: 'draft', scope: 'redacted-summary' },
    }, first.checkpoint);
    expect(draft.output.delivery).toMatchObject({
      mode: 'draft', review: { readyForFinalDelivery: false },
      archive: { manifest: { content: { classification: { readyForFinalDelivery: false } } } },
    });

    const reviewed = reviewAll(first);
    expect(reviewed.output.result.issues.find((issue) => issue.code === 'UNVERIFIED_MATERIAL')).toMatchObject({ status: 'reviewed' });
    expect(reviewed.output.result.reviewSummary.readyForFinalDelivery).toBe(false);
    const finalRequest = await finalInput(reviewed.output.result, 'unverified-close-final');
    expect(() => runFinanceEngine(finalRequest, reviewed.checkpoint)).toThrow(/未验真材料/);

    const verifiedInput = financeCloseRunInput();
    const verifiedVouchers = verifiedInput.sources.find((source) => source.kind === 'vouchers')!;
    (verifiedVouchers.mapping as VoucherTableMapping).columns.verified = 'L';
    verifiedVouchers.range = 'A1:L11';
    verifiedVouchers.table!.range = 'A1:L11';
    verifiedVouchers.table!.columns = [...verifiedVouchers.table!.columns, 'L'];
    for (const [index, row] of verifiedVouchers.table!.rows.entries()) row[11] = { address: `L${index + 1}`, value: index === 0 ? '已核验' : true };
    const verified = runFinanceEngine(verifiedInput);
    expect(verified.output.result.issues.some((issue) => issue.code === 'UNVERIFIED_MATERIAL')).toBe(false);
    expect(verified.output.result.resultFingerprint).not.toBe(first.output.result.resultFingerprint);
  });

  it('keeps preflight aggregate-only and rejects formulas, row drift, provenance drift and revise sources', () => {
    const input = financeCloseRunInput();
    const preflight = runFinanceEngine({ ...input, action: 'finance-preflight' });
    expect((preflight as unknown as { checkpoint?: unknown }).checkpoint).toBeUndefined();
    expect(preflight.output.result).toBeUndefined();
    expect(preflight.output.counts).toMatchObject({ sources: 6, accounts: 6, openingBalances: 6, voucherLines: 10 });
    const serialized = JSON.stringify(preflight);
    for (const sentinel of ['客户甲', 'INV-002', '300.00', '/host-only', 'resultFingerprint', 'V1']) expect(serialized).not.toContain(sentinel);

    const inertBlanks = financeCloseRunInput();
    for (const source of inertBlanks.sources) {
      if (['accounts', 'opening-balances', 'vouchers'].includes(source.kind)) {
        (source.mapping.columns as { amount?: string }).amount = '';
      } else {
        (source.mapping.columns as { accountCode?: string }).accountCode = '';
      }
    }
    expect(runFinanceEngine(inertBlanks).output.result.accountingClose?.conserved).toBe(true);
    (inertBlanks.sources.find((source) => source.kind === 'bank')!.mapping as { direction?: string }).direction = 'unset';
    expect(runFinanceEngine(inertBlanks).output.result.accountingClose?.conserved).toBe(true);

    const formula = financeCloseRunInput();
    formula.sources!.find((source) => source.kind === 'vouchers')!.table!.rows[1][4].formula = '300';
    expect(() => runFinanceEngine(formula)).toThrow(/公式/);
    const rowDrift = financeCloseRunInput();
    rowDrift.sources![0].table!.totalRows += 1;
    expect(() => runFinanceEngine(rowDrift)).toThrow(/totalRows/);
    const provenance = financeCloseRunInput();
    provenance.sources![0].provenance!.originalPath = '/host-only/other.xlsx';
    expect(() => runFinanceEngine(provenance)).toThrow(/provenance/);

    const first = runFinanceEngine(financeCloseRunInput());
    expect(() => runFinanceEngine({ operation: 'revise', requestId: 'new-sources', revision: 2, sources: [] }, first.checkpoint)).toThrow(/不隐式合并/);
  });

  it('accepts only identical inherited source configurations or complete previews on revise', () => {
    const first = runFinanceEngine(financeCloseRunInput());
    const inherited = runFinanceEngine({
      operation: 'revise', requestId: 'inherited-sources-v2', revision: 2,
      sources: structuredClone(financeCloseRunInput().sources),
      amountOverrides: [{ kind: 'bank', recordId: 'B1', amount: '60.00', reason: '仅修改结构化金额，继承来源不变' }],
    }, first.checkpoint);
    expect(inherited.output.result.revision).toBe(2);
    const configSources = financeCloseRunInput().sources.map((source) => ({ ...source }));
    for (const source of configSources) {
      delete source.table;
      delete source.provenance;
      delete source.name;
    }
    (configSources[0]!.mapping.columns as { direction?: string }).direction = '';
    (configSources[1]!.mapping.columns as { businessKey?: string }).businessKey = '';
    const configOnly = runFinanceEngine({
      operation: 'revise', requestId: 'inherited-source-config-v2', revision: 2,
      sources: configSources,
      amountOverrides: [{ kind: 'bank', recordId: 'B1', amount: '60.00', reason: 'UI 仅继承原始来源配置' }],
    }, first.checkpoint);
    expect(configOnly.output.result.revision).toBe(2);
    const changed = structuredClone(first.checkpoint.sources);
    const invoice = changed.find((source) => source.kind === 'invoice')!;
    invoice.table.rows[1][2].value = '999.00';
    expect(() => runFinanceEngine({
      operation: 'revise', requestId: 'changed-sources-v2', revision: 2, sources: changed,
      amountOverrides: [{ kind: 'bank', recordId: 'B1', amount: '60.00', reason: '变更来源必须拒绝' }],
    }, first.checkpoint)).toThrow(/不隐式合并/);
  });

  it('publishes a redacted structural final and an independently authorized sensitive plan without mixing scopes', async () => {
    const first = runFinanceEngine(financeCloseRunInput());
    const reviewed = reviewAll(first);
    expect(reviewed.output.result.reviewSummary.readyForFinalDelivery).toBe(true);
    const ordinary = runFinanceEngine(await finalInput(reviewed.output.result, 'finance-final-redacted'), reviewed.checkpoint);
    expect(ordinary.output.delivery).toMatchObject({ mode: 'final', scope: 'redacted-summary', resultFingerprint: reviewed.output.result.resultFingerprint });
    const normalSerialized = JSON.stringify(ordinary.output.delivery);
    for (const sentinel of [
      '客户甲', '供应商乙', 'INV-002', 'AP-002', 'V1', 'POSTED-V1-1', '/host-only',
      'SENSITIVE-REVIEWER-TEXT', 'SENSITIVE-REVIEW-REASON', '300.00', 'sourceRows', 'postedEvidence',
    ]) expect(normalSerialized).not.toContain(sentinel);

    const withoutGrant = await finalInput(reviewed.output.result, 'finance-final-sensitive-denied', 'sensitive-detail');
    withoutGrant.delivery!.sensitiveAuthorization = { detailGranted: false, scopeGranted: true };
    expect(() => runFinanceEngine(withoutGrant, ordinary.checkpoint)).toThrow(/两个不同的显式授权/);
    const wrongAction = await finalInput(reviewed.output.result, 'finance-final-sensitive-wrong-action', 'sensitive-detail');
    wrongAction.action = 'deliver-results';
    expect(() => runFinanceEngine(wrongAction, ordinary.checkpoint)).toThrow(/普通交付 action/);

    const sensitive = runFinanceEngine({
      ...await finalInput(reviewed.output.result, 'finance-final-sensitive', 'sensitive-detail'),
      action: 'deliver-sensitive-results',
    }, ordinary.checkpoint);
    expect(sensitive.output.delivery).toMatchObject({ mode: 'final', scope: 'sensitive-detail' });
    expect(sensitive.output.delivery?.archive.name).not.toBe(ordinary.output.delivery?.archive.name);
    const sensitiveSerialized = JSON.stringify(sensitive.output.delivery);
    expect(sensitiveSerialized).toContain('客户甲');
    expect(sensitiveSerialized).toContain('INV-002');
    expect(sensitiveSerialized).toContain('试算平衡');
    expect(sensitive.output.result.resultFingerprint).toBe(reviewed.output.result.resultFingerprint);
    expect(ordinary.output.result.deliveryPreparations).toHaveLength(1);
    expect(sensitive.output.result.publications).toEqual([]);
  });

  it('rejects stale fingerprints and same-ID semantic drift before consuming a generation', async () => {
    const first = runFinanceEngine(financeCloseRunInput());
    const reviewed = reviewAll(first);
    const stale = await finalInput(reviewed.output.result, 'stale-fingerprint');
    stale.expectedFingerprint = '0'.repeat(64);
    expect(() => runFinanceEngine(stale, reviewed.checkpoint)).toThrow(/expectedFingerprint/);

    const drifted = await finalInput(reviewed.output.result, 'semantic-drift');
    drifted.resource!.content = {
      ...drifted.resource!.content,
      closePolicy: { ...(drifted.resource!.content.closePolicy as Record<string, unknown>), cashAccountCodes: ['9999'] },
    };
    expect(() => runFinanceEngine(drifted, reviewed.checkpoint)).toThrow(/完整计算语义/);
    expect(reviewed.checkpoint.deliveryPreparations).toEqual([]);
    expect(reviewed.checkpoint.publications).toEqual([]);
  });

  it('appends an exact close reversal with a new fingerprint and preserves the original checkpoint', () => {
    const first = runFinanceEngine(financeCloseRunInput());
    const originalFingerprint = first.output.result.resultFingerprint;
    const voucherSource = first.checkpoint.sources.find((source) => source.kind === 'vouchers')!;
    const originals = voucherSource.normalized!.records.filter((record) => (record as FinanceVoucherLine).voucherId === 'V5') as FinanceVoucherLine[];
    const adjustment: FinanceCloseAdjustmentInput = {
      id: 'R1', originalVoucherId: 'V5', kind: 'reversal', reason: 'TEST-ONLY 付款退回',
      reviewer: '结账复核员', reviewedAt: '2026-01-31T10:00:00Z',
      lines: originals.map((line) => ({
        ...structuredClone(line), voucherId: 'R1', date: '2026-01-31', debit: line.credit, credit: line.debit,
        ...(line.accountCode === '1001' ? { cashFlowItem: 'CF-REFUND' } : {}),
      })),
    };
    const revised = runFinanceEngine({
      operation: 'revise', requestId: 'finance-close-reversal-v2', revision: 2, closeAdjustments: [adjustment],
    }, first.checkpoint);
    expect(revised.output.result.accountingClose?.conserved).toBe(true);
    expect(revised.output.result.closeAdjustments[0]).toMatchObject({ id: 'R1', revision: 2 });
    expect(revised.output.result.resultFingerprint).not.toBe(originalFingerprint);
    expect(first.output.result.resultFingerprint).toBe(originalFingerprint);
    expect(first.checkpoint.closeAdjustments).toEqual([]);
  });

  it('rejects a stale final fingerprint after fresh source-revision review', async () => {
    const first = runFinanceEngine(financeCloseRunInput());
    const oldReview = reviewAll(first);
    const vouchers = financeChangedSource(first.checkpoint, 'vouchers-source');
    vouchers.table!.rows[9]![4]!.value = '40.00';
    vouchers.table!.rows[10]![5]!.value = '40.00';
    const revised = runFinanceEngine(financeSourceRevisionInput(first.checkpoint, [
      { operation: 'replace', source: vouchers },
    ]), first.checkpoint);
    expect(revised.output.result.resultFingerprint).not.toBe(oldReview.output.result.resultFingerprint);
    expect(revised.output.result.issues.some((issue) => issue.status === 'pending')).toBe(true);

    const freshReview = reviewAll(revised);
    expect(freshReview.output.result.reviewSummary.readyForFinalDelivery).toBe(true);
    const stale = await finalInput(freshReview.output.result, 'source-revision-stale-final');
    stale.expectedFingerprint = oldReview.output.result.resultFingerprint;
    expect(() => runFinanceEngine(stale, freshReview.checkpoint)).toThrow(/expectedFingerprint/);
    expect(first.output.result.accountingClose?.trialBalanceConservation.closingDebit).toBe('1520.00');
  });

  it('requires complete next-period coverage or an explicit evidenced exclusion', () => {
    const previous = runFinanceEngine(financeCloseRunInput()).output.result;
    const opening = deriveFinanceOpening(previous);
    const omitted = financeCloseRunInput();
    omitted.requestId = 'close-opening-omitted';
    omitted.period = { id: '2026-02', start: '2026-02-01', end: '2026-02-28' };
    omitted.openingEvidence = opening.openingEvidence;
    omitted.openingItems = opening.openingItems.slice(1);
    expect(() => runFinanceEngine(omitted)).toThrow(/未完整接续/);

    const excluded = financeCloseRunInput();
    excluded.requestId = 'close-opening-excluded';
    excluded.period = omitted.period;
    const omittedItem = opening.openingItems[0]!;
    excluded.openingItems = opening.openingItems.slice(1);
    excluded.openingEvidence = {
      ...opening.openingEvidence,
      excludedClosingItems: [{
        closingItemId: omittedItem.carriedFrom.closingItemId,
        reason: 'TEST-ONLY 上期已外部结清，不进入本期', reviewer: '财务复核员', reviewedAt: '2026-02-01T00:00:00Z',
        source: omittedItem.record.source,
      }],
    };
    const next = runFinanceEngine(excluded);
    expect(next.output.result.reconciliation.openingItems).toHaveLength(opening.openingItems.length - 1);
    expect(next.output.result.reconciliation.openingEvidence?.excludedClosingItems).toHaveLength(1);
  });
});
