import { describe, expect, it } from 'vitest';
import { analyzeRocAndDca } from '../src/rocAnalysis';

describe('medical-research-cn Round 2 (1.5.0): ROC/AUC, Hanley-McNeil CI, Youden optimal cutoff & DCA', () => {
  it('computes exact trapezoidal AUC, Hanley-McNeil 95% CI, optimal Youden threshold and positive DCA net benefit', () => {
    const res = analyzeRocAndDca({
      modelName: '脓毒症早期预警生物标志物模型',
      samples: [
        { score: 0.92, label: 1 },
        { score: 0.85, label: 1 },
        { score: 0.78, label: 1 },
        { score: 0.65, label: 1 },
        { score: 0.42, label: 1 },
        { score: 0.55, label: 0 },
        { score: 0.31, label: 0 },
        { score: 0.22, label: 0 },
        { score: 0.14, label: 0 },
        { score: 0.08, label: 0 },
      ],
    });

    expect(res.auc).toBeGreaterThan(0.9);
    expect(res.aucCi95[0]).toBeLessThan(res.auc);
    expect(res.aucCi95[1]).toBeGreaterThanOrEqual(res.auc);
    expect(res.optimalCutoff.threshold).toBe(0.65);
    expect(res.optimalCutoff.sensitivity).toBe(0.8);
    expect(res.optimalCutoff.specificity).toBe(1);
    expect(res.optimalCutoff.youdenJ).toBe(0.8);
    const dca30 = res.decisionCurve.find((d) => d.thresholdProbability === 0.3)!;
    expect(dca30.netBenefitModel).toBeGreaterThan(dca30.netBenefitTreatAll);
    expect(res.summaryMarkdown).toContain('ROC / AUC');
  });
});
