import { describe, expect, it } from 'vitest';
import { optimizeAnnualIitAndBonus } from '../src/tax/iitOptimization';

describe('finance-cn Round 3 (1.15.0): PRC IIT reconciliation & annual bonus cliff-trap optimization', () => {
  it('detects the 36,001-38,566 annual bonus cliff trap and finds the exact optimal split saving thousands of CNY', () => {
    const res = optimizeAnnualIitAndBonus({
      taxpayerLabel: '研发工程师',
      taxYear: 2025,
      annualSalary: 200_000,
      annualBonus: 38_000, // classic cliff trap!
      socialSecurityAndHousingFund: 36_000,
      specialAdditionalDeductions: 24_000,
    });

    expect(res.inBonusCliffTrap).toBe(true);
    expect(res.bonusCliffWarning).toContain('盲区');
    expect(res.recommendedStrategy).toBe('optimal-split');
    expect(res.optimalSplitScheme.bonusTaxedSeparately).toBe('36000.00');
    expect(res.optimalSplitScheme.bonusMergedIntoComprehensive).toBe('2000.00');
    expect(Number(res.optimalSplitScheme.totalTax)).toBeLessThan(Number(res.separateSchemeTotalTax));
    expect(Number(res.optimalSplitScheme.totalTax)).toBeLessThan(Number(res.combinedSchemeTotalTax));
  });
});
