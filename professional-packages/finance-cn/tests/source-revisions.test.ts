import { describe, expect, it } from 'vitest';
import { runFinanceEngine } from '../src/engine';
import type {
  FinanceEngineCheckpoint,
  FinanceEngineInput,
  FinanceEngineSourceInput,
  FinanceSourceRevisionOperation,
} from '../src/engine-types';
import type { FinanceCloseAdjustmentInput, FinanceVoucherLine } from '../src/accounting-types';
import {
  financeAddedLedgerSource,
  financeChangedSource,
  financeCloseRunInput,
  financeEvidence,
  financeFixedCloseRunInput,
  financeRunInput,
  financeSourceRevisionInput,
} from './fixtures';

const REVIEWED_AT = '2026-01-31T12:00:00Z';

type Run = ReturnType<typeof runFinanceEngine>;

function revision(
  previous: Run,
  source: FinanceEngineSourceInput,
  operation: FinanceSourceRevisionOperation = 'replace',
): FinanceEngineInput {
  return financeSourceRevisionInput(previous.checkpoint, [{ operation, source }]);
}

function validArtifacts(checkpoint: FinanceEngineCheckpoint) {
  const plan = checkpoint.deliveryPreparations.at(-1)!;
  const names = [...plan.archive.entries.map((entry) => entry.name), plan.archive.manifest.name, plan.archive.name];
  return names.map((name, index) => ({
    name, path: `/published/${name}`, sha256: 'd'.repeat(64), size: 100 + index, type: 'application/octet-stream',
  }));
}

describe('finance-cn 1.6.0 exclusive source revisions', () => {
  it('adds a host-previewed source, freezes unchanged identities, and emits a complete audit chain', () => {
    const first = runFinanceEngine(financeRunInput());
    const before = JSON.stringify(first.checkpoint);
    const unchangedInvoice = JSON.stringify(first.checkpoint.sources.find((source) => source.id === 'invoice-source'));
    const added = financeAddedLedgerSource();
    const revised = runFinanceEngine(revision(first, added, 'add'), first.checkpoint);

    expect(revised.output.result.sources).toHaveLength(4);
    expect(revised.output.result.reconciliation.ledgerEntries).toHaveLength(2);
    expect(revised.output.result.sourceRevisions).toHaveLength(1);
    expect(revised.output.result.sourceRevisions[0]).toMatchObject({
      operation: 'add', sourceId: added.id, newSha256: added.provenance!.sha256, revision: 2,
      reviewer: 'SOURCE-REVIEWER', source: { id: added.id, kind: 'ledger', recordCount: 0 },
    });
    expect(revised.output.result.sourceRevisions[0]).not.toHaveProperty('expectedPreviousSha256');
    expect(revised.output.result.sourceRevisions[0].source.provenance).toEqual(added.provenance);
    expect(revised.output.result.sourceRevisions[0].source.mapping).toEqual(added.mapping);
    expect(JSON.stringify(revised.checkpoint.sources.find((source) => source.id === 'invoice-source'))).toBe(unchangedInvoice);
    expect(revised.output.result.resultFingerprint).not.toBe(first.output.result.resultFingerprint);
    expect(revised.output.result.report.markdown).toContain('## 来源修订审计链');
    expect(revised.output.result.report.markdown).toContain(added.provenance!.sha256!);
    expect(revised.output.result.report.markdown).toContain('SOURCE-REVIEWER');
    const auditSheet = revised.output.result.report.workbook.sheets.find((sheet) => sheet.name === '来源修订链');
    expect(auditSheet).toBeDefined();
    expect(auditSheet!.rows).toHaveLength(1);
    expect(auditSheet!.rows[0]).toEqual(expect.arrayContaining(['add', added.id, added.provenance!.sha256!, 'SOURCE-REVIEWER']));
    expect(JSON.parse(String(auditSheet!.rows[0]![8]))).toEqual(revised.output.result.sourceRevisions[0].source);
    expect(JSON.stringify(first.checkpoint)).toBe(before);
    expect(first.output.result.sourceRevisions).toEqual([]);
  });

  it('treats an empty optional sourceRevisions array as absent for an ordinary run', () => {
    const input = financeRunInput();
    input.sourceRevisions = [];
    expect(() => runFinanceEngine(input)).not.toThrow();
    const first = runFinanceEngine(financeRunInput());
    const ordinary = { ...financeRunInput(), operation: 'revise' as const, revision: 2, requestId: 'ordinary-empty-source-revisions', title: '普通修订不使用来源变更', sourceRevisions: [],
      amountOverrides: [{ kind: 'bank' as const, recordId: 'B1', amount: '100.00', reason: 'TEST-ONLY 普通金额修订，来源数组为空' }] };
    expect(() => runFinanceEngine(ordinary, first.checkpoint)).not.toThrow();
  });

  it('allows unchanged inherited period/opening/closePolicy fields but rejects an actual period change', () => {
    const first = runFinanceEngine(financeCloseRunInput());
    const input = revision(first, financeChangedSource(first.checkpoint, 'invoice-source'));
    input.period = structuredClone(first.checkpoint.period);
    input.closePolicy = structuredClone(first.checkpoint.closePolicy);
    input.openingEvidence = structuredClone(first.checkpoint.openingEvidence);
    input.openingItems = structuredClone(first.checkpoint.openingItems);
    expect(() => runFinanceEngine(input, first.checkpoint)).not.toThrow();
    expect(() => runFinanceEngine({ ...input, period: { ...input.period!, id: '2027-01' } }, first.checkpoint)).toThrow(/期间/);
  });

  it('fully replaces a preview without implicit row merge and preserves the previous checkpoint', () => {
    const first = runFinanceEngine(financeRunInput());
    const previousInvoiceTotal = first.output.result.reconciliation.summary.invoiceTotal;
    const invoice = financeChangedSource(first.checkpoint, 'invoice-source');
    invoice.table!.rows[2]![2]!.value = '12.34';
    const revised = runFinanceEngine(revision(first, invoice), first.checkpoint);
    expect(revised.output.result.reconciliation.summary.invoiceTotal).toBe('112.34');
    expect(revised.output.result.reconciliation.summary.unmatchedInvoiceAmount).toBe('12.34');
    expect(first.output.result.reconciliation.summary.invoiceTotal).toBe(previousInvoiceTotal);
    expect(first.checkpoint.sources.find((source) => source.id === 'invoice-source')!.table.rows[2]![2]!.value).toBe('9.99');
    expect(revised.checkpoint.sources.find((source) => source.id === 'bank-source')!.provenance)
      .toEqual(first.checkpoint.sources.find((source) => source.id === 'bank-source')!.provenance);

    const removalInput = financeRunInput();
    removalInput.requestId = 'source-full-replacement-lineage';
    const original = runFinanceEngine(removalInput);
    const shorter = financeChangedSource(original.checkpoint, 'invoice-source', 'e'.repeat(64));
    shorter.range = 'A1:W2';
    shorter.table = { ...shorter.table!, range: shorter.range, rows: shorter.table!.rows.slice(0, 2), totalRows: 2 };
    const replaced = runFinanceEngine(revision(original, shorter), original.checkpoint);
    expect(replaced.output.result.reconciliation.invoices.map((record) => record.id)).toEqual(['I1']);
    expect(replaced.output.result.reconciliation.invoices.some((record) => record.id === 'I2')).toBe(false);
  });

  it('rejects wrong/missing previous SHA, add-existing, replace-missing and add previous-SHA bindings', () => {
    const first = runFinanceEngine(financeRunInput());
    const invoice = financeChangedSource(first.checkpoint, 'invoice-source');
    const missing = revision(first, invoice);
    delete missing.sourceRevisions![0].expectedPreviousSha256;
    expect(() => runFinanceEngine(missing, first.checkpoint)).toThrow(/expectedPreviousSha256/);

    const wrong = revision(first, invoice);
    wrong.sourceRevisions![0].expectedPreviousSha256 = '0'.repeat(64);
    expect(() => runFinanceEngine(wrong, first.checkpoint)).toThrow(/冻结来源不一致/);

    expect(() => runFinanceEngine(revision(first, financeChangedSource(first.checkpoint, 'invoice-source'), 'add'), first.checkpoint))
      .toThrow(/add 不得命中已存在来源/);
    const missingSource = financeAddedLedgerSource('not-in-checkpoint');
    expect(() => runFinanceEngine(revision(first, missingSource, 'replace'), first.checkpoint)).toThrow(/来源不存在/);
    const addWithPrevious = revision(first, financeAddedLedgerSource(), 'add');
    addWithPrevious.sourceRevisions![0].expectedPreviousSha256 = '0'.repeat(64);
    expect(() => runFinanceEngine(addWithPrevious, first.checkpoint)).toThrow(/add 不得提供/);
  });

  it('rejects forged new hashes/provenance, kind changes, deletions and duplicate changes', () => {
    const first = runFinanceEngine(financeRunInput());
    const forged = financeChangedSource(first.checkpoint, 'invoice-source');
    const forgedInput = revision(first, forged);
    forgedInput.sourceRevisions![0].newSha256 = 'f'.repeat(64);
    expect(() => runFinanceEngine(forgedInput, first.checkpoint)).toThrow(/newSha256.*provenance/);

    const provenance = financeChangedSource(first.checkpoint, 'invoice-source');
    provenance.provenance!.originalPath = '/host-only/forged.xlsx';
    expect(() => runFinanceEngine(revision(first, provenance), first.checkpoint)).toThrow(/provenance/);

    const kind = financeChangedSource(first.checkpoint, 'invoice-source');
    kind.kind = 'bank';
    expect(() => runFinanceEngine(revision(first, kind), first.checkpoint)).toThrow(/不得改变 kind/);

    const deletion = revision(first, financeChangedSource(first.checkpoint, 'invoice-source'));
    (deletion.sourceRevisions![0] as { operation: string }).operation = 'delete';
    expect(() => runFinanceEngine(deletion, first.checkpoint)).toThrow(/add\/replace/);

    const invoice = financeChangedSource(first.checkpoint, 'invoice-source');
    const bank = financeChangedSource(first.checkpoint, 'bank-source', 'b'.repeat(64));
    const duplicate = financeSourceRevisionInput(first.checkpoint, [
      { operation: 'replace', source: invoice }, { operation: 'replace', source: bank },
    ]);
    duplicate.sourceRevisions![1]!.sourceId = invoice.id;
    expect(() => runFinanceEngine(duplicate, first.checkpoint)).toThrow(/只能变更一次/);
  });

  it('rejects missing/extra descriptors, mixed runtime omission and exclusive-payload mixing', () => {
    const first = runFinanceEngine(financeRunInput());
    const invoice = financeChangedSource(first.checkpoint, 'invoice-source');
    const missing = revision(first, invoice);
    missing.sources = [];
    expect(() => runFinanceEngine(missing, first.checkpoint)).toThrow(/不得缺失|精确包含/);

    const extra = revision(first, invoice);
    extra.sources = [invoice, financeChangedSource(first.checkpoint, 'bank-source', 'b'.repeat(64))];
    expect(() => runFinanceEngine(extra, first.checkpoint)).toThrow(/不得缺失|精确包含/);

    const omitted = revision(first, invoice);
    delete omitted.sources![0]!.table;
    expect(() => runFinanceEngine(omitted, first.checkpoint)).toThrow(/不得混合省略|完整 TablePreview/);

    for (const field of ['amountOverrides', 'mappingOverrides', 'manualAllocations', 'pendingActions', 'closeAdjustments'] as const) {
      const mixed = revision(first, financeChangedSource(first.checkpoint, 'invoice-source'));
      (mixed as unknown as Record<string, unknown>)[field] = [{}];
      expect(() => runFinanceEngine(mixed, first.checkpoint), field).toThrow(/独立 payload/);
    }
    const ordinaryAction = revision(first, financeChangedSource(first.checkpoint, 'invoice-source'));
    ordinaryAction.action = 'revise-checkpoint';
    expect(() => runFinanceEngine(ordinaryAction, first.checkpoint)).toThrow(/finance-revise-sources/);
  });

  it('rejects stale revisions, source-count overflow and silent 1.5.0 checkpoint migration', () => {
    const first = runFinanceEngine(financeRunInput());
    const stale = revision(first, financeChangedSource(first.checkpoint, 'invoice-source'));
    stale.revision = 3;
    expect(() => runFinanceEngine(stale, first.checkpoint)).toThrow(/revision=2/);

    const old = structuredClone(first.checkpoint) as unknown as FinanceEngineCheckpoint;
    (old as { engineVersion: string }).engineVersion = 'finance-cn-1.5.0';
    delete (old as unknown as { sourceRevisions?: unknown }).sourceRevisions;
    expect(() => runFinanceEngine({ operation: 'review', requestId: old.requestId, revision: 1, decisions: [] }, old))
      .toThrow(/版本不兼容/);

    const full = financeRunInput();
    full.requestId = 'source-overflow-lineage';
    for (let index = 0; index < 27; index += 1) full.sources!.push(financeAddedLedgerSource(`ledger-${index}`));
    const thirty = runFinanceEngine(full);
    expect(thirty.output.result.sources).toHaveLength(30);
    expect(() => runFinanceEngine(revision(thirty, financeAddedLedgerSource('ledger-overflow'), 'add'), thirty.checkpoint))
      .toThrow(/不得超过 30/);
  });

  it('replays valid amount and manual overlays on unchanged targets but rejects replacement of their original targets', () => {
    const amountBase = runFinanceEngine(financeRunInput());
    const amount = runFinanceEngine({
      operation: 'revise', requestId: 'amount-before-source', revision: 2,
      amountOverrides: [{ kind: 'bank', recordId: 'B1', amount: '100.00', reason: 'TEST-ONLY 原流水金额修订' }],
    }, amountBase.checkpoint);
    const amountReplay = runFinanceEngine(revision(amount, financeAddedLedgerSource(), 'add'), amount.checkpoint);
    expect(amountReplay.output.result.amountOverrides).toHaveLength(1);
    expect(amountReplay.output.result.reconciliation.summary.matchedAmount).toBe('100.00');
    const bank = financeChangedSource(amount.checkpoint, 'bank-source');
    expect(() => runFinanceEngine(revision(amount, bank), amount.checkpoint)).toThrow(/金额修订.*原始目标来源/);

    const manualBase = runFinanceEngine(financeRunInput({ strongReference: false }));
    const manual = runFinanceEngine({
      operation: 'revise', requestId: 'manual-before-source', revision: 2,
      manualAllocations: [{ groupId: 'manual-before-source', invoiceId: 'I1', bankTransactionId: 'B1', amount: '60.00', reason: 'TEST-ONLY 人工分摊' }],
    }, manualBase.checkpoint);
    const manualReplay = runFinanceEngine(revision(manual, financeAddedLedgerSource(), 'add'), manual.checkpoint);
    expect(manualReplay.output.result.reconciliation.allocations).toContainEqual({ invoiceId: 'I1', bankTransactionId: 'B1', amount: '60.00' });
    const invoice = financeChangedSource(manual.checkpoint, 'invoice-source');
    expect(() => runFinanceEngine(revision(manual, invoice), manual.checkpoint)).toThrow(/人工分摊.*原始目标来源/);
  });

  it('replays mapping history only on frozen sources and refuses to overlay replacement rows', () => {
    const first = runFinanceEngine(financeRunInput());
    const mapping = structuredClone(first.checkpoint.sources.find((source) => source.id === 'invoice-source')!.mapping);
    const mapped = runFinanceEngine({
      operation: 'revise', requestId: 'mapping-before-source', revision: 2,
      mappingOverrides: [{ sourceId: 'invoice-source', mapping, reason: 'TEST-ONLY 明确重述冻结来源映射' }],
    }, first.checkpoint);
    const replayed = runFinanceEngine(revision(mapped, financeAddedLedgerSource(), 'add'), mapped.checkpoint);
    expect(replayed.output.result.mappingOverrides).toHaveLength(1);
    const invoice = financeChangedSource(mapped.checkpoint, 'invoice-source');
    expect(() => runFinanceEngine(revision(mapped, invoice), mapped.checkpoint)).toThrow(/映射修订.*替换后的来源行/);
  });

  it('replays pending targets/evidence on unchanged sources and rejects replaced evidence or disappeared targets', () => {
    const first = runFinanceEngine(financeRunInput());
    const closing = first.output.result.reconciliation.closingItems!.find((item) => item.recordId === 'I2')!;
    const pending = runFinanceEngine({
      operation: 'revise', requestId: 'pending-before-source', revision: 2,
      pendingActions: [{
        id: 'SOURCE-PENDING-I2', closingItemId: closing.id, kind: 'write-off', amount: '9.99', pendingReason: 'missing-evidence',
        ownerId: 'OWNER', dueOn: '2026-02-05', actionOn: '2026-01-31', note: 'TEST-ONLY 人工核销，不过账',
        reviewer: 'PENDING-REVIEWER', reviewedAt: REVIEWED_AT,
        source: { sourceId: 'invoice-source', sheet: '发票', cell: 'A3', address: '发票!A3', field: 'id' },
        evidence: financeEvidence('invoice-source', 'EVID-I2-PRIMARY', 'REF-I2-PRIMARY', '9.99', 'credit'),
      }],
    }, first.checkpoint);
    const replayed = runFinanceEngine(revision(pending, financeAddedLedgerSource(), 'add'), pending.checkpoint);
    expect(replayed.output.result.pendingActions).toHaveLength(1);
    expect(replayed.output.result.reconciliation.pendingResolution).toMatchObject({ clearedAmount: '9.99', conserved: true });
    const invoice = financeChangedSource(pending.checkpoint, 'invoice-source');
    expect(() => runFinanceEngine(revision(pending, invoice), pending.checkpoint)).toThrow(/来源或证据单元格|原始期末目标/);

    const targetBase = runFinanceEngine(financeRunInput());
    const partial = targetBase.output.result.reconciliation.closingItems!.find((item) => item.recordId === 'I1')!;
    const followUp = runFinanceEngine({
      operation: 'revise', requestId: 'pending-target-before-source', revision: 2,
      pendingActions: [{
        id: 'SOURCE-FOLLOW-I1', closingItemId: partial.id, kind: 'follow-up', amount: '0.00', pendingReason: 'partial-match',
        ownerId: 'OWNER', dueOn: '2026-02-05', actionOn: '2026-01-31', note: 'TEST-ONLY 跟进部分匹配',
        reviewer: 'PENDING-REVIEWER', reviewedAt: REVIEWED_AT,
        source: { sourceId: 'invoice-source', sheet: '发票', cell: 'A2', address: '发票!A2', field: 'id' },
      }],
    }, targetBase.checkpoint);
    const bank = financeChangedSource(followUp.checkpoint, 'bank-source');
    bank.table!.rows[1]![1]!.value = '100.00';
    expect(() => runFinanceEngine(revision(followUp, bank), followUp.checkpoint)).toThrow(/期末目标失效/);
  });

  it('rejects replacement of vouchers targeted by append-only close adjustments', () => {
    const first = runFinanceEngine(financeCloseRunInput());
    const voucherSource = first.checkpoint.sources.find((source) => source.kind === 'vouchers')!;
    const originals = voucherSource.normalized!.records.filter((record) => (record as FinanceVoucherLine).voucherId === 'V5') as FinanceVoucherLine[];
    const adjustment: FinanceCloseAdjustmentInput = {
      id: 'SOURCE-REVERSAL', originalVoucherId: 'V5', kind: 'reversal', reason: 'TEST-ONLY 原凭证冲销',
      reviewer: 'CLOSE-REVIEWER', reviewedAt: REVIEWED_AT,
      lines: originals.map((line) => ({
        ...structuredClone(line), voucherId: 'SOURCE-REVERSAL', date: '2026-01-31', debit: line.credit, credit: line.debit,
        ...(line.accountCode === '1001' ? { cashFlowItem: 'CF-REFUND' } : {}),
      })),
    };
    const adjusted = runFinanceEngine({
      operation: 'revise', requestId: 'close-adjusted-before-source', revision: 2, closeAdjustments: [adjustment],
    }, first.checkpoint);
    const vouchers = financeChangedSource(adjusted.checkpoint, 'vouchers-source');
    expect(() => runFinanceEngine(revision(adjusted, vouchers), adjusted.checkpoint)).toThrow(/结账调整.*原凭证或证据来源/);
  });

  it('invalidates old review and preserves old publications while rejecting stale publication receipts', () => {
    const first = runFinanceEngine(financeRunInput());
    const issue = first.output.result.issues.find((item) => item.code === 'partial-match')!;
    const reviewed = runFinanceEngine({
      operation: 'review', requestId: first.output.result.requestId, revision: 1,
      decisions: [{
        issueId: issue.id, fingerprint: issue.fingerprint, issueRevision: 1, decision: 'reviewed',
        reviewer: 'OLD-REVIEWER', reason: 'TEST-ONLY 旧 revision 已复核', decidedAt: 100,
      }],
    }, first.checkpoint);
    const revised = runFinanceEngine(revision(reviewed, financeAddedLedgerSource(), 'add'), reviewed.checkpoint);
    expect(revised.output.result.reviewDecisions).toHaveLength(1);
    expect(revised.output.result.issues.find((item) => item.id === issue.id)).toMatchObject({ revision: 2, status: 'pending' });

    const prepared = runFinanceEngine({
      operation: 'deliver', requestId: first.output.result.requestId, revision: 1,
      delivery: { generationId: 'stale-source-publication', mode: 'draft' },
    }, first.checkpoint);
    const plan = prepared.output.delivery!;
    const afterPreparation = runFinanceEngine(revision(prepared, financeAddedLedgerSource(), 'add'), prepared.checkpoint);
    expect(afterPreparation.output.result.deliveryPreparations).toEqual(prepared.output.result.deliveryPreparations);
    expect(() => runFinanceEngine({
      action: 'record-publication', published: true, externalSubmission: false,
      generationId: plan.generationId, mode: plan.mode, testDraft: plan.testDraft,
      readyForFinalDelivery: plan.review.readyForFinalDelivery,
      classification: plan.archive.manifest.content.classification, artifacts: validArtifacts(prepared.checkpoint),
    } as unknown as FinanceEngineInput, afterPreparation.checkpoint)).toThrow(/当前交付计划/);

    const recorded = runFinanceEngine({
      action: 'record-publication', published: true, externalSubmission: false,
      generationId: plan.generationId, mode: plan.mode, testDraft: plan.testDraft,
      readyForFinalDelivery: plan.review.readyForFinalDelivery,
      classification: plan.archive.manifest.content.classification, artifacts: validArtifacts(prepared.checkpoint),
    } as unknown as FinanceEngineInput, prepared.checkpoint);
    const afterPublication = runFinanceEngine(revision(recorded, financeAddedLedgerSource('ledger-after-publication'), 'add'), recorded.checkpoint);
    expect(afterPublication.output.result.publications).toEqual(recorded.output.result.publications);
    expect(recorded.output.result.publications).toHaveLength(1);
  });

  it('rematerializes actual close and fixed-assets workpapers from changed previews', () => {
    const close = runFinanceEngine(financeCloseRunInput());
    const vouchers = financeChangedSource(close.checkpoint, 'vouchers-source');
    for (const row of vouchers.table!.rows) {
      if (row[0]?.value === 'V5') {
        if (row[4]?.value === '30.00') row[4].value = '40.00';
        if (row[5]?.value === '30.00') row[5].value = '40.00';
      }
    }
    const closed = runFinanceEngine(revision(close, vouchers), close.checkpoint);
    expect(closed.output.result.accountingClose?.conserved).toBe(true);
    expect(closed.output.result.accountingClose?.voucherBalances.find((voucher) => voucher.voucherId === 'V5'))
      .toMatchObject({ debit: '40.00', credit: '40.00', balanced: true });
    expect(closed.output.result.accountingClose?.trialBalanceConservation).toMatchObject({ closingDebit: '1510.00', closingCredit: '1510.00' });
    expect(close.output.result.accountingClose?.voucherBalances.find((voucher) => voucher.voucherId === 'V5'))
      .toMatchObject({ debit: '30.00', credit: '30.00' });

    const fixed = runFinanceEngine(financeFixedCloseRunInput());
    const events = financeChangedSource(fixed.checkpoint, 'fixed-asset-events-source', '9'.repeat(64));
    events.table!.rows[2]![7]!.value = '190.00';
    const rematerialized = runFinanceEngine(revision(fixed, events), fixed.checkpoint);
    expect(rematerialized.output.result.accountingClose?.fixedAssets?.totals).toMatchObject({
      disposalProceeds: '190.00', disposalModelDifference: '-10.00',
    });
    expect(rematerialized.output.result.accountingClose?.fixedAssets?.conserved).toBe(true);
    expect(fixed.output.result.accountingClose?.fixedAssets?.totals.disposalProceeds).toBe('180.00');
  });
});
