import { describe, expect, it } from 'vitest';
import { reconcileFinance } from '../src/match';
import { reconciliationExceptionRows, reconciliationToMarkdown, summarizeReconciliation } from '../src/report';
import type { BankTransaction, InvoiceRecord } from '../src/types';

function invoice(id: string, amount: string, number: string, counterparty: string): InvoiceRecord {
  return { id, amount, invoiceNumber: number, direction: 'credit', counterparty, source: { sourceId: 'invoice-source', sheet: '发票', cell: 'A2', address: '发票!A2' } };
}

function bank(id: string, amount: string, counterparty: string, invoiceNumber?: string): BankTransaction {
  return { id, amount, direction: 'credit', counterparty, ...(invoiceNumber ? { invoiceNumber } : {}), source: { sourceId: 'bank-source', sheet: '银行', cell: 'B2', address: '银行!B2' } };
}

describe('financeCn reporting', () => {
  it('summarizes matched, partial and unmatched amounts from canonical records', () => {
    const result = reconcileFinance({
      invoices: [invoice('I1', '100', 'NO-1', '甲'), invoice('I2', '9.99', 'NO-2', '乙')],
      bankTransactions: [bank('B1', '60', '甲', 'NO-1'), bank('B2', '4000', '乙')],
    });
    const summary = summarizeReconciliation(result);
    expect(summary).toMatchObject({
      invoiceCount: 2, bankTransactionCount: 2, allocationGroupCount: 1,
      invoiceTotal: '109.99', bankTransactionTotal: '4060.00', matchedAmount: '60.00',
      unmatchedInvoiceAmount: '9.99', unmatchedBankTransactionAmount: '4000.00', partialInvoiceAmount: '40.00',
    });
    const rows = reconciliationExceptionRows(result);
    expect(rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'partial-match', sourceCells: ['发票!A2', '银行!B2'] }),
      expect.objectContaining({ code: 'unmatched-invoice', recordIds: ['I2'] }),
    ]));
  });

  it('renders a deterministic Markdown explanation with explicit N:M limits and source cells', () => {
    const result = reconcileFinance({
      invoices: [invoice('I1', '40', 'N1', '甲'), invoice('I2', '60', 'N2', '甲')],
      bankTransactions: [bank('B1', '30', '甲'), bank('B2', '70', '甲')],
    });
    const markdown = reconciliationToMarkdown(result);
    expect(markdown).toContain('# 财务对账说明');
    expect(markdown).toContain('N:M 仅在双侧记录均不少于两条且总额相等时建立 group-only 组');
    expect(markdown).toContain('无（group-only，不逐笔分摊）');
    expect(markdown).toContain('发票!A2');
    expect(markdown).toContain('银行!B2');
    expect(markdown).toContain('未调用模型，不执行自动核销、写回、外币换算或税务判断');
    expect(markdown).toBe(reconciliationToMarkdown(result));
  });
});
