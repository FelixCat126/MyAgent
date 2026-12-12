import { describe, expect, it } from 'vitest';
import { buildMedicalMarkdownReport } from '../src/delivery';
import { runMedicalResearchEngine } from '../src/engine';

describe('medical-research-cn Round 5 (2.0.0): multi-paper synthesis, CONSORT/STROBE compliance & full 2.0 integration', () => {
  it('synthesizes shared theoretical themes across multiple papers, scores CONSORT/STROBE compliance and renders all 2.0 report sections', () => {
    const out = runMedicalResearchEngine({
      operation: 'run',
      requestId: 'med-v20-full',
      revision: 1,
      research: {
        studyTitle: 'NLRP3 靶向抗炎治疗心血管疾病多维循证与生物统计综合评估',
        papers: [
          {
            title: 'CANTOS-Like RCT 1',
            fullText: 'Background: We hypothesized that blocking the NLRP3 inflammasome signaling pathway reduces MACE. Methods: Multicenter double-blind randomized controlled trial (NCT05551111, n = 800, ITT analysis, ethics approval). Results: Primary endpoint HR = 0.74 (95% CI: 0.61-0.89, p = 0.002). Discussion: Limitations include short follow-up.',
          },
          {
            title: 'NLRP3 Prospective Cohort 2',
            fullText: 'Background: Prospective cohort study investigating NLRP3 inflammasome activation in CAD patients (n = 1200, followed for 36 months, multivariable Cox regression, ethics approval). Results: High NLRP3 expression associated with lower risk after blockade HR = 0.78 (95% CI: 0.64-0.95). Discussion: Limitations include observational confounding.',
          },
        ],
        survivalAnalyses: [
          {
            analysisName: 'MACE 无事件生存期',
            timeUnit: '月',
            records: [
              { time: 12, event: 1, group: '治疗组' }, { time: 24, event: 0, group: '治疗组' }, { time: 30, event: 0, group: '治疗组' },
              { time: 6, event: 1, group: '对照组' }, { time: 10, event: 1, group: '对照组' }, { time: 15, event: 1, group: '对照组' },
            ],
          },
        ],
        rocAnalyses: [
          {
            modelName: '炎症评分模型',
            samples: [
              { score: 0.9, label: 1 }, { score: 0.8, label: 1 }, { score: 0.2, label: 0 }, { score: 0.1, label: 0 },
            ],
          },
        ],
        subgroupInteractions: [
          {
            analysisName: 'hsCRP 亚组交互',
            scale: 'ratio',
            subgroups: [
              { subgroupName: 'hsCRP >= 2', effect: 0.62, ciLower: 0.48, ciUpper: 0.80 },
              { subgroupName: 'hsCRP < 2', effect: 0.98, ciLower: 0.78, ciUpper: 1.24 },
            ],
          },
        ],
        metaAnalyses: [
          {
            analysisName: 'NLRP3 抑制剂 Meta',
            effectMeasure: 'RR',
            studies: [
              { studyId: 'S1', treatmentEvents: 20, treatmentTotal: 200, controlEvents: 38, controlTotal: 200 },
              { studyId: 'S2', treatmentEvents: 25, treatmentTotal: 250, controlEvents: 45, controlTotal: 250 },
              { studyId: 'S3', treatmentEvents: 15, treatmentTotal: 150, controlEvents: 28, controlTotal: 150 },
            ],
          },
        ],
      },
    });

    const result = out.output.result;
    expect(result.multiPaperSynthesis).toBeDefined();
    expect(result.multiPaperSynthesis!.paperCount).toBe(2);
    expect(result.multiPaperSynthesis!.sharedTheoreticalThemes.some((t) => t.includes('NLRP3'))).toBe(true);
    expect(result.multiPaperSynthesis!.effectDirectionConsistency).toBe('consistent-benefit');
    expect(result.multiPaperSynthesis!.reportingCompliance[0].guideline).toBe('CONSORT-2010');
    expect(result.multiPaperSynthesis!.reportingCompliance[0].complianceScore).toBeGreaterThanOrEqual(85);
    expect(result.multiPaperSynthesis!.reportingCompliance[1].guideline).toBe('STROBE');
    expect(result.survivalAnalyses.length).toBe(1);
    expect(result.rocAnalyses.length).toBe(1);
    expect(result.subgroupInteractions.length).toBe(1);
    expect(result.metaDiagnostics.length).toBe(1);

    const report = buildMedicalMarkdownReport(result, 'draft');
    expect(report).toContain('Kaplan-Meier 生存分析');
    expect(report).toContain('ROC / AUC');
    expect(report).toContain('Meta 分析敏感性');
    expect(report).toContain('多文献跨研究理论综合');
  });
});
