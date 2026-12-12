import { describe, expect, it } from 'vitest';
import { buildMedicalMarkdownReport } from '../src/delivery';
import { runMedicalResearchEngine } from '../src/engine';

describe('medical-research-cn 1.3.0 deep paper logic chain, RoB2/NOS bias & advanced biostatistics', () => {
  it('builds theoretical logic chain, RoB2/NOS bias risk signals, and HR/OR 95% CI statistical insights', () => {
    const paperText = `
Abstract
Background: Despite statin therapy, residual inflammatory risk remains poorly understood in patients with coronary artery disease. We hypothesized that inhibiting the NLRP3 inflammasome signaling pathway reduces recurrent ischemic events.
Methods: In this multicenter, double-blind, randomized controlled trial (NCT06009988) with allocation concealment and intention-to-treat (ITT) analysis, 640 patients (n = 640) were followed for 24 months after multivariable Cox adjustment for confounding factors. Ethics approval was obtained.
Results: The primary endpoint of MACE was significantly lowered (HR = 0.72, 95% CI: 0.58-0.90, p = 0.003), while all-cause mortality showed no significant difference (OR = 0.94, 95% CI: 0.71-1.24, p = 0.65).
Discussion: Mechanistically, suppression of IL-1beta and NF-kB activation attenuates plaque vulnerability, supporting clinical translation into secondary prevention guidelines. Limitations include single-region enrollment.
`;
    const out = runMedicalResearchEngine({
      operation: 'run',
      requestId: 'med-v13-paper',
      revision: 1,
      research: {
        studyTitle: '冠心病 NLRP3 炎症小体靶向 RCT 深度解读',
        papers: [{ title: 'NLRP3 Inhibition in CAD', fullText: paperText }],
      },
    });
    const paper = out.output.result.paperAnalyses[0];

    expect(paper.theoreticalLogicChain.backgroundGap.length).toBeGreaterThanOrEqual(1);
    expect(paper.theoreticalLogicChain.coreHypothesis.length).toBeGreaterThanOrEqual(1);
    expect(paper.theoreticalLogicChain.mechanismAndTargets.length).toBeGreaterThanOrEqual(1);
    expect(paper.theoreticalLogicChain.evidenceVerification.length).toBeGreaterThanOrEqual(1);
    expect(paper.theoreticalLogicChain.clinicalTranslation.length).toBeGreaterThanOrEqual(1);

    expect(paper.biasRiskProfile.randomization).toBe('low-risk-signal');
    expect(paper.biasRiskProfile.blinding).toBe('low-risk-signal');
    expect(paper.biasRiskProfile.attritionAndItt).toBe('low-risk-signal');
    expect(paper.biasRiskProfile.confoundingControl).toBe('low-risk-signal');
    expect(paper.biasRiskProfile.sampleSizeMentions.some((m) => /640/.test(m))).toBe(true);
    expect(paper.biasRiskProfile.followUpMentions.some((m) => /24\s*months/i.test(m))).toBe(true);

    expect(paper.statisticalInsights.length).toBeGreaterThanOrEqual(2);
    const hr = paper.statisticalInsights.find((s) => s.measure === 'HR')!;
    expect(hr.estimate).toBe(0.72);
    expect(hr.ci95).toEqual([0.58, 0.9]);
    expect(hr.statisticallySignificant).toBe(true);
    expect(hr.directionHint).toContain('风险降低');

    const or = paper.statisticalInsights.find((s) => s.measure === 'OR')!;
    expect(or.estimate).toBe(0.94);
    expect(or.statisticallySignificant).toBe(false);
    expect(or.directionHint).toContain('跨越 1.0');

    const report = buildMedicalMarkdownReport(out.output.result, 'draft');
    expect(report).toContain('理论逻辑链');
    expect(report).toContain('RoB2 / NOS 偏倚风险信号');
    expect(report).toContain('关键效应量与 95% CI 解读');
  });

  it('recommends Mann-Whitney U for skewed continuous data and computes correlations + R×C chi-square', () => {
    const csv = [
      'id,group,crp,bmi,stage',
      'P1,试验组,1.2,22.0,I',
      'P2,试验组,1.5,23.1,I',
      'P3,试验组,1.8,24.0,I',
      'P4,试验组,2.0,24.8,II',
      'P5,试验组,2.1,25.5,II',
      'P6,试验组,18.5,26.2,III',
      'P7,对照组,6.0,27.0,II',
      'P8,对照组,6.5,28.1,III',
      'P9,对照组,7.0,29.0,III',
      'P10,对照组,7.2,30.2,III',
      'P11,对照组,7.5,31.0,III',
      'P12,对照组,8.0,32.5,III',
    ].join('\n');

    const out = runMedicalResearchEngine({
      operation: 'run',
      requestId: 'med-v13-skew-corr',
      revision: 1,
      research: {
        studyTitle: '偏态炎症指标与相关性及 R×C 卡方检验',
        datasets: [{ datasetName: '炎症队列', rawCsv: csv }],
      },
    });
    const ds = out.output.result.datasetAnalyses[0];

    const crp = ds.continuousComparisons.find((c) => c.name === 'crp')!;
    expect(crp.recommendedTest).toBe('mann-whitney-u');
    expect(crp.mannWhitneyU).not.toBeNull();
    expect(crp.mannWhitneyP).not.toBeNull();

    const stageChi2 = ds.categoricalComparisons.find((c) => c.variable === 'stage')!;
    expect(stageChi2.levels.length).toBe(3);
    expect(stageChi2.df).toBe(2);
    expect(stageChi2.chiSquare).toBeGreaterThan(4);

    const corr = ds.correlations.find((c) => (c.varA === 'crp' && c.varB === 'bmi') || (c.varA === 'bmi' && c.varB === 'crp'))!;
    expect(corr.n).toBe(12);
    expect(corr.spearmanRho).toBeGreaterThan(0.7);
    expect(ds.table1Markdown).toContain('Mann-Whitney U');
    expect(ds.table1Markdown).toContain('相关性分析');
  });

  it('automatically performs One-Way ANOVA when dataset has 3 or more groups', () => {
    const csv = [
      'id,arm,hba1c',
      'S1,低剂量,7.8',
      'S2,低剂量,8.0',
      'S3,低剂量,7.9',
      'S4,低剂量,8.1',
      'S5,中剂量,7.0',
      'S6,中剂量,7.1',
      'S7,中剂量,6.9',
      'S8,中剂量,7.2',
      'S9,高剂量,6.1',
      'S10,高剂量,6.2',
      'S11,高剂量,6.0',
      'S12,高剂量,6.3',
    ].join('\n');

    const out = runMedicalResearchEngine({
      operation: 'run',
      requestId: 'med-v13-anova',
      revision: 1,
      research: {
        studyTitle: '三剂量组糖化血红蛋白单因素方差分析',
        datasets: [{ datasetName: '剂量探索队列', rawCsv: csv, groupColumn: 'arm' }],
      },
    });
    const ds = out.output.result.datasetAnalyses[0];
    expect(ds.groupLevels.length).toBe(3);
    expect(ds.multiGroupAnova.length).toBe(1);
    const anova = ds.multiGroupAnova[0];
    expect(anova.variable).toBe('hba1c');
    expect(anova.dfBetween).toBe(2);
    expect(anova.dfWithin).toBe(9);
    expect(anova.fStatistic).toBeGreaterThan(100);
    expect(anova.pValueApprox).toBeLessThan(0.01);
    expect(ds.table1Markdown).toContain('单因素方差分析');
  });
});
