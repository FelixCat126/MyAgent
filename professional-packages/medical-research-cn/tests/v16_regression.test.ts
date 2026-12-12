import { describe, expect, it } from 'vitest';
import { runMultivariableLogisticRegression, runSubgroupInteractionAnalysis } from '../src/regressionAndSubgroup';

describe('medical-research-cn Round 3 (1.6.0): multivariable Logistic regression & subgroup P for interaction', () => {
  it('converges via IRLS and estimates adjusted OR (95% CI) and Wald p-value', () => {
    // Realistic overlapping clinical cohort where treatment (x0=1) lowers event probability and age (x1) increases it
    const rows: Array<{ y: 0 | 1; x: number[] }> = [
      { y: 0, x: [1, 45] }, { y: 0, x: [1, 50] }, { y: 1, x: [1, 52] }, { y: 0, x: [1, 55] },
      { y: 0, x: [1, 58] }, { y: 0, x: [1, 62] }, { y: 0, x: [1, 66] }, { y: 1, x: [1, 68] },
      { y: 0, x: [1, 71] }, { y: 1, x: [1, 75] },
      { y: 0, x: [0, 44] }, { y: 1, x: [0, 48] }, { y: 0, x: [0, 52] }, { y: 1, x: [0, 56] },
      { y: 1, x: [0, 60] }, { y: 1, x: [0, 63] }, { y: 0, x: [0, 65] }, { y: 1, x: [0, 70] },
      { y: 1, x: [0, 74] }, { y: 1, x: [0, 77] },
    ];
    const res = runMultivariableLogisticRegression({
      modelName: '心血管事件多因素 Logistic 模型',
      outcomeName: 'MACE',
      featureNames: ['干预组(vs对照)', '年龄(岁)'],
      rows,
    });

    expect(res.converged).toBe(true);
    const treatRow = res.coefficients.find((c) => c.term === '干预组(vs对照)')!;
    const ageRow = res.coefficients.find((c) => c.term === '年龄(岁)')!;
    expect(treatRow.adjustedOr).toBeLessThan(0.5);
    expect(ageRow.adjustedOr).toBeGreaterThan(1.0);
    expect(res.summaryMarkdown).toContain('多因素 Logistic 回归');
  });

  it('detects statistically significant subgroup interaction (P for interaction < 0.05)', () => {
    const res = runSubgroupInteractionAnalysis({
      analysisName: 'PD-L1 表达亚组交互作用检验',
      scale: 'ratio',
      subgroups: [
        { subgroupName: 'PD-L1 >= 50%', effect: 0.52, ciLower: 0.40, ciUpper: 0.68, n: 260 },
        { subgroupName: 'PD-L1 < 1%', effect: 1.04, ciLower: 0.82, ciUpper: 1.32, n: 240 },
      ],
    });

    expect(res.df).toBe(1);
    expect(res.qInteraction).toBeGreaterThan(10);
    expect(res.pForInteraction).toBeLessThan(0.01);
    expect(res.heterogeneityDetected).toBe(true);
  });
});
