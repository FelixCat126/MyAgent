import { describe, expect, it } from 'vitest';
import { runMetaAdvancedDiagnostics } from '../src/metaAdvanced';

describe('medical-research-cn Round 4 (1.7.0): Leave-One-Out sensitivity & Egger publication bias test', () => {
  it('identifies influential outlier study driving high I² in leave-one-out sensitivity analysis and runs Egger regression', () => {
    const res = runMetaAdvancedDiagnostics({
      analysisName: '新型降糖药心血管结局 Meta 诊断',
      effectMeasure: 'RR',
      studies: [
        { studyId: 'Trial-A', treatmentEvents: 20, treatmentTotal: 200, controlEvents: 40, controlTotal: 200 },
        { studyId: 'Trial-B', treatmentEvents: 25, treatmentTotal: 250, controlEvents: 48, controlTotal: 250 },
        { studyId: 'Trial-C', treatmentEvents: 18, treatmentTotal: 180, controlEvents: 36, controlTotal: 180 },
        // Deliberate extreme outlier study with opposite direction
        { studyId: 'Outlier-D', treatmentEvents: 70, treatmentTotal: 100, controlEvents: 20, controlTotal: 100 },
      ],
    });

    expect(res.baselineI2Percent).toBeGreaterThan(80);
    expect(res.leaveOneOut.length).toBe(4);
    expect(res.influentialStudies).toContain('Outlier-D');
    const omittedOutlier = res.leaveOneOut.find((r) => r.omittedStudyId === 'Outlier-D')!;
    expect(omittedOutlier.i2Percent).toBe(0);
    expect(omittedOutlier.i2DropPoints).toBeGreaterThan(80);
    expect(res.eggerTest).not.toBeNull();
    expect(res.eggerTest!.studyCount).toBe(4);
    expect(res.summaryMarkdown).toContain('Egger');
  });
});
