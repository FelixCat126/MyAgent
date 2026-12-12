import { describe, expect, it } from 'vitest';
import { runMedicalResearchEngine } from '../src/engine';

describe('medical-research-cn 1.1.0 meta-analysis, diagnostic test, sample size & PRISMA', () => {
  it('computes fixed/random meta-analysis, diagnostic accuracy, sample size and PRISMA consistency', () => {
    const out = runMedicalResearchEngine({
      operation: 'run',
      requestId: 'med-v11-1',
      revision: 1,
      research: {
        studyTitle: '循证医学综合演进验证',
        metaAnalyses: [
          {
            analysisName: '联合治疗心血管事件',
            effectMeasure: 'RR',
            studies: [
              { studyId: 'Trial-A', treatmentEvents: 20, treatmentTotal: 100, controlEvents: 40, controlTotal: 100 },
              { studyId: 'Trial-B', treatmentEvents: 15, treatmentTotal: 80, controlEvents: 32, controlTotal: 80 },
              { studyId: 'Trial-C', treatmentEvents: 10, treatmentTotal: 50, controlEvents: 22, controlTotal: 50 },
            ],
          },
        ],
        diagnosticTests: [
          { testName: '新型生物标志物快检', tp: 90, fp: 10, fn: 10, tn: 90 },
        ],
        sampleSizePlans: [
          { design: 'two-proportions', pTreatment: 0.7, pControl: 0.5, alpha: 0.05, power: 0.8, dropoutRate: 0.1 },
          { design: 'two-means', meanDiff: 5, commonSd: 10, alpha: 0.05, power: 0.8 },
        ],
        prismaFlow: {
          identified: 500,
          duplicatesRemoved: 120,
          screened: 380,
          excludedAtScreening: 300,
          fullTextAssessed: 80,
          excludedAtFullText: 65,
          included: 12, // intentional mismatch (80 - 65 = 15 != 12)
        },
      },
    });

    const result = out.output.result;
    expect(result.metaAnalyses).toHaveLength(1);
    expect(result.metaAnalyses[0].fixedEffect.pooled).toBeCloseTo(0.479, 2);
    expect(result.metaAnalyses[0].fixedEffect.pValue).toBeLessThan(0.01);
    expect(result.metaAnalyses[0].heterogeneity.i2Percent).toBe(0);

    expect(result.diagnosticTests[0]).toMatchObject({
      sensitivity: 0.9,
      specificity: 0.9,
      ppv: 0.9,
      npv: 0.9,
      youdenIndex: 0.8,
      positiveLikelihoodRatio: 9,
      diagnosticOddsRatio: 81,
    });

    expect(result.sampleSizePlans[0].treatmentN).toBeGreaterThan(80);
    expect(result.sampleSizePlans[0].adjustedTotalN).toBeGreaterThan(result.sampleSizePlans[0].totalN);
    expect(result.sampleSizePlans[1].treatmentN).toBe(63);

    expect(result.prismaFlow?.consistent).toBe(false);
    expect(result.issues.some((i) => i.code === 'PRISMA_FLOW_INCONSISTENT')).toBe(true);
  });
});
