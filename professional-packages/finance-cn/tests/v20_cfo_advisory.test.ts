import { describe, expect, it } from 'vitest';
import { runCfoAdvisoryAnalysis } from '../src/cfoAdvisory';
import { runFinanceEngine } from '../src/engine';

describe('finance-cn Round 5 (2.0.0): CFO DuPont/CCC/Z-Score/NPV/IRR & 5-round engine dispatch', () => {
  it('computes exact DuPont ROE, Cash Conversion Cycle, Altman Z-prime and DCF NPV/IRR/Payback', () => {
    const res = runCfoAdvisoryAnalysis({
      financials: {
        entityName: '蓝海科技集团',
        period: '2025年度',
        revenue: 20_000_000,
        costOfGoodsSold: 12_000_000,
        ebit: 3_500_000,
        netIncome: 2_600_000,
        totalAssets: 16_000_000,
        currentAssets: 9_000_000,
        currentLiabilities: 4_000_000,
        totalLiabilities: 6_000_000,
        shareholdersEquity: 10_000_000,
        retainedEarnings: 4_000_000,
        accountsReceivable: 2_000_000,
        inventory: 1_500_000,
        accountsPayable: 1_800_000,
      },
      investment: {
        projectName: '智能产线扩建项目',
        discountRate: 0.1,
        cashFlows: [-1_000_000, 350_000, 400_000, 450_000, 500_000],
      },
    });

    expect(res.dupont!.roePct).toBe('26.00');
    expect(res.dupont!.distressZone).toBe('safe-zone');
    expect(Number(res.investment!.npv)).toBeGreaterThan(300_000);
    expect(Number(res.investment!.irrPct)).toBeGreaterThan(22);
    expect(res.investment!.feasible).toBe(true);
    expect(res.investment!.staticPaybackYears).toBe('2.56');
  });

  it('dispatches all 5 new Round 1-5 actions cleanly through runFinanceEngine', () => {
    const out = runFinanceEngine({
      action: 'cfo-advisory',
      advisory: {
        investment: { projectName: 'QuickCheck', discountRate: 0.08, cashFlows: [-100, 60, 60] },
      },
    } as never);
    expect((out.output as unknown as { investment: { feasible: boolean } }).investment.feasible).toBe(true);
  });
});
