import { describe, expect, it } from 'vitest';
import { runMedicalResearchEngine } from '../src/engine';

describe('medical-research-cn 1.2.0 deep paper analysis & medical dataset parsing', () => {
  it('extracts theoretical points, research focus points, PICO and statistics from a clinical paper', () => {
    const paperText = `
Abstract
Background: We hypothesized that dual inhibition of the PCSK9 signaling pathway and SGLT2 receptor modulates vascular inflammation in high-risk diabetic patients.
Methods: In this multicenter, double-blind, randomized controlled trial (NCT05123456), eligible patients with type 2 diabetes (n = 420) received either combination therapy or placebo with ethics committee approval and informed consent.
Results: The primary endpoint of major adverse cardiovascular events was significantly reduced (HR = 0.68, 95% CI: 0.52-0.89, p = 0.004).
Discussion: This is the first to demonstrate a synergistic anti-inflammatory mechanism mediated by endothelial AMPK activation. A key limitation is the relatively short 18-month follow-up and potential residual confounding.
`;
    const out = runMedicalResearchEngine({
      operation: 'run',
      requestId: 'med-v12-paper',
      revision: 1,
      research: {
        studyTitle: '糖尿病心血管双靶点 RCT 论文解读',
        papers: [{ title: 'Dual PCSK9/SGLT2 Inhibition RCT', fullText: paperText }],
      },
    });
    const paper = out.output.result.paperAnalyses[0];
    expect(paper.detectedDesign).toBe('随机对照试验（RCT）');
    expect(paper.qualitySignals).toMatchObject({
      randomized: true,
      blinded: true,
      multicenter: true,
      ethicsMentioned: true,
      limitationsDisclosed: true,
    });
    expect(paper.qualitySignals.trialRegistrations).toContain('NCT05123456');
    expect(paper.theoreticalPoints.length).toBeGreaterThanOrEqual(2);
    expect(paper.theoreticalPoints.some((t) => t.category === 'hypothesis' || t.category === 'pathway-target')).toBe(true);
    expect(paper.researchFocusPoints.some((f) => f.category === 'primary-endpoint' || f.category === 'statistical-finding')).toBe(true);
    expect(paper.researchFocusPoints.some((f) => f.category === 'limitation')).toBe(true);
    expect(paper.extractedStatistics.some((s) => /HR\s*=\s*0\.68/i.test(s))).toBe(true);
    expect(paper.extractedStatistics.some((s) => /p\s*=\s*0\.004/i.test(s))).toBe(true);
  });

  it('parses raw CSV medical data into Table 1 continuous Welch t-tests, binary RR/OR/chi2 and quality warnings', () => {
    const csv = [
      'patient_id,group,age,sbp,event',
      'P01,试验组,54,132,1',
      'P02,试验组,58,136,1',
      'P03,试验组,52,130,1',
      'P04,试验组,60,134,0',
      'P05,试验组,56,138,1',
      'P06,对照组,55,150,0',
      'P07,对照组,59,154,1',
      'P08,对照组,53,148,0',
      'P09,对照组,61,152,0',
      'P10,对照组,57,156,0',
    ].join('\n');

    const out = runMedicalResearchEngine({
      operation: 'run',
      requestId: 'med-v12-data',
      revision: 1,
      research: {
        studyTitle: '高血压临床队列原始 CSV 解析',
        datasets: [{ datasetName: '降压队列数据', rawCsv: csv }],
      },
    });
    const ds = out.output.result.datasetAnalyses[0];
    expect(ds.rowCount).toBe(10);
    expect(ds.groupColumn).toBe('group');
    expect(ds.treatmentGroup).toBe('试验组');
    expect(ds.controlGroup).toBe('对照组');

    const sbp = ds.continuousComparisons.find((c) => c.name === 'sbp')!;
    expect(sbp.treatmentMean).toBe(134);
    expect(sbp.controlMean).toBe(152);
    expect(sbp.welchT).toBeLessThan(-5);
    expect(sbp.pValueApprox).toBeLessThan(0.01);

    const ev = ds.binaryComparisons.find((b) => b.outcomeName === 'event')!;
    expect(ev.treatmentRisk).toBe(0.8);
    expect(ev.controlRisk).toBe(0.2);
    expect(ev.riskRatio).toBe(4);
    expect(ev.chiSquare).toBeGreaterThan(3);
    expect(ds.table1Markdown).toContain('Table 1');
  });
});
