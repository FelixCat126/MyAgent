import { describe, expect, it } from 'vitest';
import { MEDICAL_RESEARCH_DISCLAIMER, runMedicalResearchEngine } from '../src/engine';

const sampleResearch = {
  studyTitle: '某降压方案临床队列循证分析',
  researchQuestion: 'P: 高血压患者; I: 联合方案; C: 标准单药; O: 达标率与不良事件',
  cohortVariables: [
    {
      name: '基线收缩压',
      unit: 'mmHg',
      treatmentValues: [148, 152, 150, 154, 151],
      controlValues: [140, 142, 138, 141, 139],
    },
  ],
  binaryOutcomes: [
    {
      outcomeName: '血压达标率',
      treatmentEvents: 40,
      treatmentTotal: 50,
      controlEvents: 25,
      controlTotal: 50,
    },
  ],
  evidenceAppraisals: [
    {
      studyId: 'RCT-2025-A',
      design: 'rct' as const,
      sampleSize: 200,
      riskOfBias: 'low' as const,
      notes: '多中心双盲随机对照试验',
    },
    {
      studyId: 'OBS-2024-B',
      design: 'cohort' as const,
      sampleSize: 120,
      riskOfBias: 'high' as const,
      notes: '存在混杂偏倚',
    },
  ],
};

describe('medical-research-cn deterministic engine', () => {
  it('computes cohort SMD, 2x2 RR/OR/NNT, GRADE certainty and enforces review gate before final delivery', () => {
    const runOut = runMedicalResearchEngine({
      operation: 'run',
      requestId: 'med-req-1',
      revision: 1,
      research: sampleResearch,
    });
    expect(runOut.output.result.clinicalAdvice).toBe(false);
    expect(runOut.output.result.disclaimer).toBe(MEDICAL_RESEARCH_DISCLAIMER);
    expect(runOut.output.result.cohortSummaries[0].treatmentMean).toBe(151);
    expect(runOut.output.result.cohortSummaries[0].standardizedMeanDifference).toBeGreaterThan(1);
    expect(runOut.output.result.binaryOutcomes[0].riskRatio).toBe(1.6);
    expect(runOut.output.result.binaryOutcomes[0].oddsRatio).toBe(4);
    expect(runOut.output.result.binaryOutcomes[0].nnt).toBe(3.33);
    expect(runOut.output.result.evidenceAppraisals.map((item) => item.gradeCertainty)).toEqual(['high', 'very-low']);
    expect(runOut.output.result.readyForFinalDelivery).toBe(false);

    // Draft delivery succeeds even with pending issues
    const draft = runMedicalResearchEngine({
      operation: 'deliver',
      requestId: 'med-req-1',
      revision: 1,
      delivery: { mode: 'draft', generationId: 'gen-draft-1' },
    }, runOut.checkpoint);
    expect(draft.output.delivery?.document.fileName).toBe('medical-research-r1-draft.docx');

    // Final delivery blocked before review
    expect(() => runMedicalResearchEngine({
      operation: 'deliver',
      requestId: 'med-req-1',
      revision: 1,
      delivery: { mode: 'final', generationId: 'gen-final-1' },
      expectedFingerprint: runOut.output.result.resultFingerprint,
    }, runOut.checkpoint)).toThrow(/仅允许生成草稿/);

    // Accept all pending issues
    const reviewed = runMedicalResearchEngine({
      operation: 'review',
      requestId: 'med-req-1',
      revision: 1,
      review: {
        reviewer: 'Dr. Zhang',
        reviewedAt: 1700000000,
        decisions: runOut.output.result.issues.map((issue) => ({
          issueId: issue.id,
          decision: 'accept' as const,
          reason: '已纳入敏感性分析并披露基线差异',
        })),
      },
    }, runOut.checkpoint);
    expect(reviewed.output.result.readyForFinalDelivery).toBe(true);

    const finalOut = runMedicalResearchEngine({
      operation: 'deliver',
      requestId: 'med-req-1',
      revision: 1,
      delivery: { mode: 'final', generationId: 'gen-final-1' },
      expectedFingerprint: reviewed.output.result.resultFingerprint,
    }, reviewed.checkpoint);
    expect(finalOut.output.delivery?.document.fileName).toBe('medical-research-r1-final.docx');
  });
});
