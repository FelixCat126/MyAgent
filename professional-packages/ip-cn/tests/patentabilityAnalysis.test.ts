import { describe, expect, it } from 'vitest';
import { analyzePatentabilityThreeStep } from '../src/engine/patentabilityAnalysis';

describe('ip-cn Round 2 (1.9.0): CNIPA three-step novelty & inventive-step analysis', () => {
  it('identifies closest prior art D1, distinguishes features, detects D1+D2 teaching, and recommends un-disclosed dependent claim merger', () => {
    const res = analyzePatentabilityThreeStep({
      filingType: 'invention',
      applicationTitle: '一种固态电池界面修饰层结构',
      claim1Features: [
        { id: 'F1', text: '锂金属负极片与氧化物固态电解质片' },
        { id: 'F2', text: '设于界面处的氟化锂纳米缓冲层', technicalEffect: '抑制锂枝晶刺穿并降低界面阻抗' },
      ],
      dependentFeatures: [
        {
          claimNumber: 2,
          id: 'F3',
          text: '氟化锂缓冲层与氧化铝骨架形成梯度多孔互穿网络结构',
          technicalEffect: '循环1000次容量保持率由78%提升至94%',
          synergistic: true,
        },
      ],
      priorArtRefs: [
        { docId: 'D1', title: '氧化物固态电池', disclosedFeatures: ['锂金属负极片与氧化物固态电解质片'] },
        { docId: 'D2', title: '界面氟化锂涂层', disclosedFeatures: ['设于界面处的氟化锂纳米缓冲层'] },
      ],
    });

    expect(res.noveltyRisk).toBe('low');
    expect(res.threeStepAnalysis.step1ClosestPriorArt?.docId).toBe('D1');
    expect(res.threeStepAnalysis.step2DistinguishingFeatures.map((f) => f.id)).toEqual(['F2']);
    expect(res.threeStepAnalysis.step3TechnicalTeachingFound).toBe(true);
    expect(res.threeStepAnalysis.step3ObviousnessRisk).toBe('high');
    expect(res.amendmentRecommendations.some((r) => r.includes('从属权利要求 2') && r.includes('协同'))).toBe(true);
  });

  it('detects single-document novelty destruction and recognizes teaching-away defense', () => {
    const destroyed = analyzePatentabilityThreeStep({
      filingType: 'invention',
      applicationTitle: '测试专利',
      claim1Features: [
        { id: 'A', text: '双层真空隔热不锈钢杯体' },
        { id: 'B', text: '带硅胶密封圈的螺纹杯盖' },
      ],
      priorArtRefs: [
        { docId: 'D1', title: '保温杯', disclosedFeatures: ['双层真空隔热不锈钢杯体', '带硅胶密封圈的螺纹杯盖'] },
      ],
    });
    expect(destroyed.noveltyRisk).toBe('high');
    expect(destroyed.noveltyDestroyingDocs).toEqual(['D1']);

    const teachingAway = analyzePatentabilityThreeStep({
      filingType: 'invention',
      applicationTitle: '低温高导电解液',
      claim1Features: [
        { id: 'A', text: '碳酸酯基锂离子电池电解液' },
        { id: 'B', text: '添加质量分数3%至5%的氟代碳酸乙烯酯与二氟磷酸锂复合添加剂' },
      ],
      priorArtRefs: [
        { docId: 'D1', title: '传统电解液', disclosedFeatures: ['碳酸酯基锂离子电池电解液'], teachingAway: 'D1明确指出氟代添加剂超过2%会导致高温产气恶化' },
      ],
    });
    expect(teachingAway.threeStepAnalysis.step3ObviousnessRisk).toBe('low');
    expect(teachingAway.threeStepAnalysis.step3TeachingAwayDocs).toEqual(['D1']);
  });
});
