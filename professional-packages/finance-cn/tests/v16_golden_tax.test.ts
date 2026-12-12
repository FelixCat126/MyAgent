import { describe, expect, it } from 'vitest';
import { evaluateGoldenTaxRiskRadar } from '../src/tax/goldenTaxRisk';

describe('finance-cn Round 4 (1.16.0): Golden Tax Phase IV audit risk radar', () => {
  it('flags low VAT burden, shareholder loan >1y 20% dividend IIT risk, payroll/SS mismatch & invoice mismatch', () => {
    const res = evaluateGoldenTaxRiskRadar({
      entityName: '宏远商贸有限公司',
      period: '2025年度',
      operatingRevenue: 10_000_000,
      vatPayable: 80_000, // 0.8% vs floor 3.0%
      industryVatBurdenFloor: 0.03,
      endingInventory: 9_000_000, // 90% of revenue
      shareholderLoanOverOneYear: 1_500_000,
      inputOutputCategoryMismatch: true,
      iitDeclaredPayroll: 3_000_000,
      socialSecurityBaseTotal: 1_500_000, // 50%
    });

    const codes = res.alerts.map((a) => a.code);
    expect(codes).toContain('GT4_LOW_VAT_BURDEN');
    expect(codes).toContain('GT4_SHAREHOLDER_LOAN_DIVIDEND');
    expect(codes).toContain('GT4_INVENTORY_REVENUE_IMBALANCE');
    expect(codes).toContain('GT4_INVOICE_ANOMALY_PATTERN');
    expect(codes).toContain('GT4_PAYROLL_SS_MISMATCH');
    expect(res.riskGrade).toBe('D-Critical');
    expect(res.healthScore).toBeLessThan(30);
  });
});
