import { describe, expect, it } from 'vitest';
import { calculateStatuteAndDeadlines } from '../src/statuteAndDeadlines';

describe('lawyer-cn Round 1 (1.14.0): PRC statute of limitations & procedural deadline engine', () => {
  it('restarts 3-year limitation upon valid demand interruption and extends 6 months on last-6m suspension', () => {
    const res = calculateStatuteAndDeadlines({
      caseTitle: '某设备买卖合同货款追索案',
      category: 'ordinary-limitation',
      startDate: '2021-06-01',
      asOfDate: '2026-04-01',
      interruptions: [
        { date: '2023-05-10', kind: 'demand', description: 'EMS 催款函签收' },
      ],
      suspensions: [
        { obstacleStartDate: '2026-02-01', obstacleEndDate: '2026-04-20', reason: '不可抗力障碍' },
      ],
    });

    expect(res.isExclusionPeriod).toBe(false);
    expect(res.initialExpiryDate).toBe('2024-06-01');
    expect(res.effectiveExpiryDate).toBe('2026-10-20');
    expect(res.status).toBe('active');
  });

  it('refuses interruption on exclusion periods (guarantee period 6m) and flags expired appeal deadlines', () => {
    const guarantee = calculateStatuteAndDeadlines({
      caseTitle: '保证责任除斥期间核查',
      category: 'guarantee-period-6m',
      startDate: '2025-01-01',
      asOfDate: '2025-08-01',
      interruptions: [{ date: '2025-04-01', kind: 'demand' }],
    });
    expect(guarantee.isExclusionPeriod).toBe(true);
    expect(guarantee.effectiveExpiryDate).toBe('2025-07-01');
    expect(guarantee.status).toBe('expired');

    const appeal = calculateStatuteAndDeadlines({
      caseTitle: '一审判决上诉期预警',
      category: 'appeal-judgment-15d',
      startDate: '2026-12-01',
      asOfDate: '2026-12-10',
    });
    expect(appeal.effectiveExpiryDate).toBe('2026-12-16');
    expect(appeal.daysRemaining).toBe(6);
    expect(appeal.status).toBe('urgent-within-30d');
  });
});
