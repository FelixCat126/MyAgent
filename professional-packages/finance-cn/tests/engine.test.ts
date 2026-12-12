import { describe, expect, it } from 'vitest';
import { financeExceptionId } from '../src/checkpoint';
import { runFinanceEngine } from '../src/engine';
import type { FinanceEngineInput } from '../src/engine-types';
import { financeRunInput, financeSources } from './fixtures';
import { FINANCE_PREFLIGHT_BOUNDARY } from '../src/preflight';

function expectDecimalStrings(result: ReturnType<typeof runFinanceEngine>): void {
  const { summary } = result.output.result.reconciliation;
  for (const [key, value] of Object.entries(summary)) {
    if (/Amount|Total/.test(key)) expect(typeof value, key).toBe('string');
  }
  for (const record of [
    ...result.output.result.reconciliation.invoices,
    ...result.output.result.reconciliation.bankTransactions,
    ...result.output.result.reconciliation.ledgerEntries,
  ]) expect(typeof record.amount).toBe('string');
  for (const allocation of result.output.result.reconciliation.allocations) expect(typeof allocation.amount).toBe('string');
}

describe('independent finance-cn engine', () => {
  it('runs intake preflight without creating a delivery or publication', () => {
    const result = runFinanceEngine({ ...financeRunInput(), action: 'finance-preflight' });
    expect(result.output).toMatchObject({
      schemaVersion: 1, currentStep: 'preflight', preflightOnly: true, contentReviewRequired: true,
    });
    expect(result.output.sources).toHaveLength(3);
    expect(result.output.sources).toEqual(expect.arrayContaining([{ id: 'invoice-source', kind: 'invoice', recordCount: 2 }]));
    expect(result.output.issueCounts!.length).toBeGreaterThan(0);
    expect(result.output.counts).toMatchObject({ sources: 3, invoices: 2, bankTransactions: 2, ledgerEntries: 2 });
    expect(result.output.result).toBeUndefined();
    expect((result as unknown as { checkpoint?: unknown }).checkpoint).toBeUndefined();
    expect(result.output.delivery).toBeUndefined();
    expect(result.warnings).toContain(FINANCE_PREFLIGHT_BOUNDARY);
    const serialized = JSON.stringify(result);
    for (const forbidden of ['"published":true', 'originalPath', 'snapshotPath', 'invoiceTotal', 'requestId', 'resultFingerprint', '/host-only', 'NO-1', '甲']) {
      expect(serialized).not.toContain(forbidden);
    }
  });

  it('normalizes three host previews, reconciles, and creates report/workbook data', () => {
    const result = runFinanceEngine(financeRunInput());
    expect(result.output.result.revision).toBe(1);
    expect(result.output.result.sources).toHaveLength(3);
    expect(result.output.result.reconciliation.summary).toMatchObject({
      invoiceTotal: '109.99',
      bankTransactionTotal: '4060.00',
      matchedAmount: '60.00',
      partialInvoiceAmount: '40.00',
      unmatchedInvoiceAmount: '9.99',
      unmatchedBankTransactionAmount: '4000.00',
    });
    expect(result.output.result.reconciliation.groups[0]).toMatchObject({
      kind: 'strong-reference', status: 'partial', matchedAmount: '60.00', invoiceRemainder: '40.00',
    });
    expect(result.output.result.reconciliation.ledgerAttachments).toHaveLength(1);
    expect(result.output.result.report.markdown).toContain('## 版本与人工复核');
    expect(result.output.result.report.workbook.sheets.map((sheet) => sheet.name)).toEqual(['汇总', '匹配组', '分摊', '异常', '期间与守恒', '记录余额', '期末未决', '期间外记录', '未决处置状态', '未决处理链', '明细', '来源']);
    expect(result.output.result.publications).toEqual([]);
    expect(result.output.result.deliveryPreparations).toEqual([]);
    expectDecimalStrings(result);
  });

  it('creates an immutable amount revision without mutating v1', () => {
    const first = runFinanceEngine(financeRunInput());
    const second = runFinanceEngine({
      operation: 'revise',
      requestId: 'finance-request-v2',
      revision: 2,
      amountOverrides: [{ kind: 'bank', recordId: 'B1', amount: '100.00', reason: '人工核对冻结流水' }],
    }, first.checkpoint);
    expect(first.checkpoint.revision).toBe(1);
    expect(first.checkpoint.amountOverrides).toEqual([]);
    expect(second.output.result).toMatchObject({
      requestId: 'finance-request-v2', parentRequestId: 'finance-request-v1', lineageId: 'finance-request-v1', revision: 2,
    });
    expect(second.output.result.reconciliation.summary.matchedAmount).toBe('100.00');
    expect(second.output.result.amountOverrides[0]).toMatchObject({ amount: '100.00', revision: 2 });
    expectDecimalStrings(second);
  });

  it('supports manual partial allocation only on unoccupied records', () => {
    const first = runFinanceEngine(financeRunInput({ strongReference: false }));
    expect(first.output.result.reconciliation.allocations).toEqual([]);
    const revised = runFinanceEngine({
      operation: 'revise',
      requestId: 'finance-request-manual-v2',
      revision: 2,
      manualAllocations: [{ groupId: 'manual-partial', invoiceId: 'I1', bankTransactionId: 'B1', amount: '60.00', reason: '经办人确认部分付款' }],
    }, first.checkpoint);
    expect(revised.output.result.reconciliation.allocations).toContainEqual({ invoiceId: 'I1', bankTransactionId: 'B1', amount: '60.00' });
    expect(revised.output.result.reconciliation.groups.some((group) => group.id.startsWith('manual:') && group.status === 'partial')).toBe(true);
    expect(revised.output.result.reconciliation.summary.matchedAmount).toBe('60.00');
    expectDecimalStrings(revised);
  });

  it('records explicit review decisions and rejects duplicate decisions', () => {
    const first = runFinanceEngine(financeRunInput());
    const exception = first.output.result.reconciliation.exceptions.find((item) => item.code === 'partial-match');
    expect(exception).toBeDefined();
    const input: FinanceEngineInput = {
      operation: 'review',
      requestId: 'finance-request-v1',
      revision: 1,
      review: {
        exceptionIds: [financeExceptionId(exception!)],
        decision: 'reviewed',
        reason: '已对照发票与流水来源单元格',
        decidedAt: 1_793_568_000_000,
      },
    };
    const reviewed = runFinanceEngine(input, first.checkpoint);
    expect(reviewed.output.result.reviewDecisions).toHaveLength(1);
    expect(reviewed.output.result.reviewDecisions[0]).toMatchObject({ decision: 'reviewed', revision: 1 });
    expect(reviewed.output.result.report.markdown).toContain('已记录复核决定：1 项');
    expect(() => runFinanceEngine(input, reviewed.checkpoint)).toThrow(/已有不可变决定/);
  });

  it('prepares generic delivery requests without claiming published artifacts', () => {
    const first = runFinanceEngine(financeRunInput());
    const delivered = runFinanceEngine({
      operation: 'deliver',
      requestId: 'finance-request-v1',
      revision: 1,
      delivery: { generationId: 'generation-v1' },
    }, first.checkpoint);
    expect(delivered.output.delivery).toMatchObject({
      generationId: 'generation-v1', revision: 1, scope: 'redacted-summary',
      document: { name: '财务脱敏摘要.docx', format: 'docx' },
      pdf: { name: '财务脱敏摘要.pdf', format: 'pdf' },
      workbook: { name: '财务脱敏摘要.xlsx' },
    });
    expect(delivered.output.delivery?.archive.entries.map((entry) => entry.kind)).toEqual(['artifact-step', 'artifact-step', 'artifact-step', 'inline-json']);
    expect(JSON.stringify(delivered.output.delivery)).not.toContain('NO-1');
    expect(delivered.output.result.deliveryPreparations).toHaveLength(1);
    expect(delivered.output.result.publications).toEqual([]);
    expect(delivered.checkpoint.publications).toEqual([]);
    expect(() => runFinanceEngine({
      operation: 'deliver', requestId: 'finance-request-v1', revision: 1, delivery: { generationId: 'generation-v1' },
    }, delivered.checkpoint)).toThrow(/已使用/);
  });

  it('rejects numeric amount cells instead of trusting binary floating point', () => {
    const sources = financeSources();
    sources[0].table!.rows[1][2].value = 100;
    const result = runFinanceEngine({ ...financeRunInput(), sources });
    expect(result.output.result.reconciliation.invoices.some((invoice) => invoice.id === 'I1')).toBe(false);
    expect(result.output.result.reconciliation.exceptions).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'invalid-row', message: expect.stringContaining('must contain text') }),
    ]));
    expectDecimalStrings(result);
  });

  it('enforces explicit revisions, complete previews, and revision input rules', () => {
    const first = runFinanceEngine(financeRunInput());
    expect(() => runFinanceEngine({ ...financeRunInput(), revision: 2 })).toThrow(/revision=1/);
    expect(() => runFinanceEngine({ operation: 'revise', requestId: 'bad', revision: 3, amountOverrides: [{ kind: 'bank', recordId: 'B1', amount: '1.00', reason: '错误版本' }] }, first.checkpoint)).toThrow(/revision=2/);
    const sources = financeSources();
    sources[0].table!.truncated = true;
    expect(() => runFinanceEngine({ ...financeRunInput(), sources })).toThrow(/截断/);
    expect(() => runFinanceEngine({ ...financeRunInput(), sources: sources.map((source) => ({ ...source, table: undefined })) })).toThrow(/TablePreview/);
  });
});
