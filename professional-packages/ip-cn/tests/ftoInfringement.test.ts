import { describe, expect, it } from 'vitest';
import { evaluateFtoInfringement } from '../src/engine/ftoInfringement';

describe('ip-cn Round 4 (1.11.0): FTO infringement, equivalence, dedication rule, estoppel & prior art defense', () => {
  it('blocks equivalent infringement under Dedication Rule when unclaimed alternative was disclosed in specification', () => {
    const res = evaluateFtoInfringement({
      productName: '第二代磁悬浮散热器',
      targetPatentNumber: 'ZL202110888888.8',
      targetPatentTitle: '一种流体轴承散热器',
      elements: [
        { elementId: 'E1', claimFeature: '铝合金散热底座', productFeature: '铝合金散热底座', literalMatch: true },
        {
          elementId: 'E2',
          claimFeature: '含油滑动轴承',
          productFeature: '磁悬浮轴承',
          literalMatch: false,
          equivalentAssessment: { sameMeans: true, sameFunction: true, sameEffect: true, obviousToSkilledPerson: true },
          disclosedInSpecButUnclaimed: true,
        },
      ],
    });

    expect(res.elementVerdicts[1].matchStatus).toBe('equivalent-blocked-dedication');
    expect(res.allElementsCovered).toBe(false);
    expect(res.riskLevel).toBe('non-infringement-low-risk');
  });

  it('flags equivalent infringement risk, validates Article 67 prior art defense and ranks design-around targets', () => {
    const res = evaluateFtoInfringement({
      productName: '智能网关 X2',
      targetPatentNumber: 'ZL202210555555.2',
      targetPatentTitle: '一种双频 Mesh 组网路由器',
      elements: [
        { elementId: 'E1', claimFeature: '双频射频前端', productFeature: '双频射频前端', literalMatch: true, designAroundDifficulty: 'hard' },
        {
          elementId: 'E2',
          claimFeature: '螺旋弹簧卡扣固定结构',
          productFeature: '弹性片簧卡扣固定结构',
          literalMatch: false,
          equivalentAssessment: { sameMeans: true, sameFunction: true, sameEffect: true, obviousToSkilledPerson: true },
          designAroundDifficulty: 'easy',
          designAroundIdea: '改用一体注塑不可拆卸超声焊接外壳，彻底省略卡扣连接结构。',
        },
      ],
      priorArtDefense: {
        priorArtDocId: 'CN109000001A',
        publicationDate: '2019-06-15',
        targetPatentFilingDate: '2022-03-01',
        coversAccusedProduct: true,
      },
    });

    expect(res.allElementsCovered).toBe(true);
    expect(res.riskLevel).toBe('equivalent-medium-high-risk');
    expect(res.priorArtDefenseAvailable).toBe(true);
    expect(res.designAroundRecommendations[0]).toContain('E2');
    expect(res.designAroundRecommendations[0]).toContain('超声焊接');
  });
});
