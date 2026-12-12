import { describe, expect, it } from 'vitest';
import { analyzeSurvival } from '../src/survivalAnalysis';

describe('medical-research-cn Round 1 (1.4.0): Kaplan-Meier survival & Log-Rank test', () => {
  it('computes KM survival curve, median survival, Greenwood 95% CI, and two-group Log-Rank chi-square + HR', () => {
    const res = analyzeSurvival({
      analysisName: '肿瘤无进展生存期（PFS）对比',
      timeUnit: '月',
      treatmentGroup: '免疫联合组',
      controlGroup: '化疗对照组',
      records: [
        { time: 6, event: 1, group: '免疫联合组' },
        { time: 10, event: 0, group: '免疫联合组' },
        { time: 14, event: 1, group: '免疫联合组' },
        { time: 18, event: 1, group: '免疫联合组' },
        { time: 22, event: 0, group: '免疫联合组' },
        { time: 24, event: 0, group: '免疫联合组' },
        { time: 2, event: 1, group: '化疗对照组' },
        { time: 4, event: 1, group: '化疗对照组' },
        { time: 5, event: 1, group: '化疗对照组' },
        { time: 7, event: 1, group: '化疗对照组' },
        { time: 9, event: 1, group: '化疗对照组' },
        { time: 12, event: 1, group: '化疗对照组' },
      ],
    });

    const treat = res.groups.find((g) => g.group === '免疫联合组')!;
    const ctrl = res.groups.find((g) => g.group === '化疗对照组')!;
    expect(treat.eventsTotal).toBe(3);
    expect(ctrl.eventsTotal).toBe(6);
    expect(ctrl.medianSurvival).toBe(5);
    expect(treat.medianSurvival).toBe(18);
    expect(res.logRankTest).not.toBeNull();
    expect(res.logRankTest!.chiSquare).toBeGreaterThan(4);
    expect(res.logRankTest!.pValue).toBeLessThan(0.05);
    expect(res.logRankTest!.hazardRatioApprox).toBeLessThan(0.5);
    expect(res.summaryMarkdown).toContain('Log-Rank');
  });
});
