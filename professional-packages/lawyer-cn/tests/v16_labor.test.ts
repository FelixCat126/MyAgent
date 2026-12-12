import { describe, expect, it } from 'vitest';
import { calculateLaborCompensation } from '../src/laborCompensation';

describe('lawyer-cn Round 3 (1.16.0): PRC labor arbitration compensation calculator', () => {
  it('applies Art. 47(2) 3x local avg wage + 12-year cap for high earners under 2N wrongful dismissal', () => {
    const res = calculateLaborCompensation({
      employeeName: '张某',
      terminationType: '2N',
      serviceMonths: 180, // 15 years -> capped at 12 years
      avgMonthlyWage12m: 45000,
      localAvgMonthlyWage: 12000, // 3x = 36000
    });

    expect(res.highWageCapApplied).toBe(true);
    expect(res.effectiveMonthlyBase).toBe(36000);
    expect(res.countedYearsN).toBe(12);
    expect(res.severanceOrDamagesCny).toBe(36000 * 12 * 2);
    expect(res.noticePayCny).toBe(0);
  });

  it('computes N+1, unsigned contract double-wage (capped at 11m), unused annual leave & overtime accurately', () => {
    const res = calculateLaborCompensation({
      terminationType: 'N+1',
      serviceMonths: 27, // 2y 3m -> 2.5
      avgMonthlyWage12m: 10000,
      lastMonthWage: 11000,
      unsignedContractMonths: 14, // capped at 11
      unusedAnnualLeaveDays: 5,
      overtimeHours: { weekday: 10, weekend: 8, holiday: 8 },
    });

    expect(res.countedYearsN).toBe(2.5);
    expect(res.severanceOrDamagesCny).toBe(25000);
    expect(res.noticePayCny).toBe(11000);
    expect(res.doubleWageDiffCny).toBe(110000);
    expect(res.annualLeavePayCny).toBeGreaterThan(4500);
    expect(res.overtimePayCny).toBeGreaterThan(3000);
    expect(res.reportMarkdown).toContain('劳动争议仲裁赔偿精算表');
  });
});
