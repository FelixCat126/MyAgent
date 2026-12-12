import { describe, expect, it } from 'vitest';
import { runFinanceEngine } from '../src/engine';
import { financeCloseRunInput } from './fixtures';

describe('纯期末结账输入扩展（不强制 invoice+bank）', () => {
  it('只提供 accounts/opening-balances/vouchers 即可完成结账', () => {
    const input = financeCloseRunInput();
    const closeOnlySources = input.sources.filter((source) => source.kind !== 'invoice' && source.kind !== 'bank');
    expect(closeOnlySources.length).toBeGreaterThanOrEqual(3);
    const result = runFinanceEngine({ ...input, sources: closeOnlySources }).output.result;
    expect(result.accountingClose).toBeDefined();
    expect(result.accountingClose!.conserved).toBe(true);
    expect(result.accountingClose!.balanceSheetWorkpaper.kind).toBe('workpaper');
  });

  it('对账场景（无完整结账来源）仍强制 invoice+bank', () => {
    const input = financeCloseRunInput();
    const invoice = input.sources.find((source) => source.kind === 'invoice')!;
    // 两个 invoice 来源、无 bank、无结账来源：必须失败关闭。
    const sources = [invoice, { ...invoice, id: 'INVOICE-CLONE' }];
    expect(() => runFinanceEngine({ ...input, closePolicy: undefined, sources })).toThrow('bank');
  });
});
