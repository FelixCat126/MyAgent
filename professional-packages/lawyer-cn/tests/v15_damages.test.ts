import { describe, expect, it } from 'vitest';
import { calculateDamagesAndInterest } from '../src/damagesAndInterest';

describe('lawyer-cn Round 2 (1.15.0): LPR segmented interest, 4xLPR private lending cap & Art. 585 damages audit', () => {
  it('caps private lending interest at 4xLPR, computes Art. 264 doubled delay interest, and flags Art. 585 >130% excessive liquidated damages', () => {
    const res = calculateDamagesAndInterest({
      caseTitle: '民间借贷本息与违约金核算',
      principalCny: 100000,
      isPrivateLending: true,
      contractFormationLpr: 0.0345, // 4x = 13.80%
      segments: [
        { startDate: '2025-01-01', endDate: '2026-01-01', annualLprRate: 0.0345, agreedAnnualRate: 0.24 },
      ],
      agreedLiquidatedDamagesCny: 25000,
      actualLossCny: 15000, // 130% = 19500
      postJudgmentDelayDays: 100,
    });

    expect(res.segments[0].cappedBy4xLpr).toBe(true);
    expect(res.segments[0].appliedAnnualRate).toBeCloseTo(0.138, 4);
    expect(res.totalInterestCny).toBe(13800);
    expect(res.postJudgmentDoubledInterestCny).toBe(1750);
    expect(res.liquidatedDamagesExcessWarning).toContain('130%');
    expect(res.grandTotalClaimCny).toBe(140550);
  });
});
