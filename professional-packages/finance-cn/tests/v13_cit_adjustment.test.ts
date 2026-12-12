import { describe, expect, it } from 'vitest';
import { calculateCitAnnualAdjustment } from '../src/tax/citAdjustment';

describe('finance-cn Round 1 (1.13.0): CIT annual reconciliation adjustments & R&D 100% super-deduction', () => {
  it('computes entertainment 60% vs 0.5% cap, advertising 15% carryforward, R&D 100% deduction and small-low-profit 5% CIT', () => {
    const res = calculateCitAnnualAdjustment({
      entityName: '星辰智造科技有限公司',
      taxYear: 2025,
      regime: 'small-low-profit',
      accountingProfit: 2_000_000,
      operatingRevenue: 10_000_000,
      totalWages: 2_000_000,
      entertainmentExpense: 100_000, // 60%=60k, 0.5%=50k -> limit 50k, add 50k
      advertisingExpense: 1_800_000, // 15%=1.5M -> add 300k & carryforward 300k
      welfareExpense: 300_000, // 14%=280k -> add 20k
      nonDeductiblePenalties: 10_000, // add 10k
      qualifiedRdExpense: 500_000, // deduct 500k
      priorYearLossCarryforward: 100_000,
      prepaidCit: 60_000,
    });

    expect(res.totalAdditions).toBe('380000.00');
    expect(res.totalDeductions).toBe('500000.00');
    expect(res.taxableIncomeBeforeLoss).toBe('1880000.00');
    expect(res.finalTaxableIncome).toBe('1780000.00');
    expect(res.effectiveTaxRatePct).toBe('5.00');
    expect(res.citPayable).toBe('89000.00');
    expect(res.citRefundOrDue).toBe('29000.00');
  });
});
