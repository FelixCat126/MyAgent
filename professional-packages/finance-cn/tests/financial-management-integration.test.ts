import { describe, expect, it } from 'vitest';
import { runFinanceEngine } from '../src/engine';
import { financeCloseRunInput } from './fixtures';

describe('finance-cn 财管计算接入 run→结果→交付全链路', () => {
  it('从 run 输入计算比率/本量利/投资/估值并进入结果、指纹与工作簿', () => {
    const input = {
      ...financeCloseRunInput(),
      financialManagement: {
        ratios: true,
        cvp: { unitPrice: '10', unitVariableCost: '6', fixedCosts: '4000', volume: '1500', targetProfit: '2000' },
        investment: { discountRate: '0.1', cashflows: ['-1000', '500', '600'] },
        valuation: { bond: { faceValue: '1000', couponRate: '0.05', yearsToMaturity: 3, yieldRate: '0.05' } },
      },
    };
    const result = runFinanceEngine(input).output.result;
    const close = result.accountingClose!;
    const fm = result.financialManagement!;

    // 比率从三表底稿取数：分母即资产总计。
    const debtToAssets = fm.ratios!.find((r) => r.code === 'debt-to-assets')!;
    expect(Number(debtToAssets.denominator!.amount)).toBe(Number(close.balanceSheetWorkpaper.assets));
    expect(Number(debtToAssets.numerator!.amount)).toBe(Number(close.balanceSheetWorkpaper.liabilities));
    expect(debtToAssets.value).not.toBeNull();

    // 杜邦分解自洽：ROE = 净利率 × 周转率 × 权益乘数。
    const roe = fm.ratios!.find((r) => r.code === 'return-on-equity')!.value!;
    const dupont = fm.ratios!.find((r) => r.code === 'dupont-roe')!.value!;
    expect(Math.abs(Number(roe) - Number(dupont))).toBeLessThan(0.000001);

    // 独立参数工具。
    expect(fm.cvp!.breakEvenUnits).toBe('1000.0000');
    expect(fm.investment!.npv).toBe('-49.59');
    expect(fm.investment!.irrConverged).toBe(true);
    expect(fm.valuation!.bond!.value).toBe('1000');

    // 交付：工作簿含财管表，markdown 含财管章节。
    const sheetNames = result.report.workbook.sheets.map((s) => s.name);
    expect(sheetNames).toContain('财管比率');
    expect(sheetNames).toContain('财管计算明细');
    expect(result.report.markdown).toContain('财管');

    // 指纹确定性：同输入同指纹。
    const again = runFinanceEngine(input).output.result;
    expect(again.resultFingerprint).toBe(result.resultFingerprint);
  }, 30000);

  it('无财管输入时结果不含 financialManagement，比率需要结账结果', () => {
    const plain = runFinanceEngine(financeCloseRunInput()).output.result;
    expect(plain.financialManagement).toBeUndefined();

    // 比率在无结账来源时必须失败关闭，而不是凭空产出。
    expect(() => runFinanceEngine({
      ...financeCloseRunInput(),
      closePolicy: undefined,
      financialManagement: { ratios: true },
    })).toThrow();
  });
});
