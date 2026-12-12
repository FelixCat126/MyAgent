import { describe, expect, it } from 'vitest';
import { generateOaResponse } from '../src/engine/oaResponseDraft';

describe('ip-cn Round 3 (1.10.0): OA response drafting, Article 33 out-of-scope audit & estoppel warnings', () => {
  it('passes Article 33 check when merged features exist in original specification and raises prosecution history estoppel warning', () => {
    const res = generateOaResponse({
      applicationNumber: '202510123456.7',
      applicationTitle: '一种双层仿生微通道液冷板',
      officeActionRound: '第一次审查意见通知书',
      originalSpecificationText: '具体实施方式：本液冷板采用仿生叶脉分形微通道，并在微通道内壁设置梯度亲水微柱阵列，有效降低流阻35%。',
      originalClaims: [
        { claimNumber: 1, text: '1. 一种液冷板，其特征在于：包括仿生叶脉分形微通道。' },
        { claimNumber: 2, text: '2. 根据权利要求1所述的液冷板，其特征在于：微通道内壁设置梯度亲水微柱阵列。' },
      ],
      amendedClaims: [
        { claimNumber: 1, text: '1. 一种液冷板，其特征在于：包括仿生叶脉分形微通道，且微通道内壁设置梯度亲水微柱阵列。' },
      ],
      rejections: [
        {
          id: 'OA-1',
          article: 'A22.3',
          targetClaims: [1],
          citedDocs: ['D1', 'D2'],
          examinerReasoning: 'D1公开了仿生微通道，结合D2易得权利要求1。',
          proposedArgument: '已将原权利要求2的梯度亲水微柱阵列特征并入权利要求1，D1和D2均未公开该协同防结垢减阻结构。',
          amendmentAction: 'merge-dependent',
          specificationBasisRef: '原权利要求2及说明书第[0028]段',
        },
      ],
    });

    expect(res.article33Passed).toBe(true);
    expect(res.estoppelWarnings.length).toBe(1);
    expect(res.estoppelWarnings[0]).toContain('禁止反悔原则');
    expect(res.claimDiffTable.find((r) => r.claimNumber === 1)?.changeType).toBe('amended');
    expect(res.claimDiffTable.find((r) => r.claimNumber === 2)?.changeType).toBe('deleted');
    expect(res.opinionStatementMarkdown).toContain('意见陈述书');
  });

  it('catches Article 33 out-of-scope risk when amended claim introduces features never disclosed in original application', () => {
    const res = generateOaResponse({
      applicationNumber: '202510999999.X',
      applicationTitle: '一种散热模组',
      officeActionRound: '第二次审查意见通知书',
      originalSpecificationText: '本发明采用铝合金翅片与轴流风扇进行强制对流散热。',
      originalClaims: [
        { claimNumber: 1, text: '1. 一种散热模组，其特征在于：包括铝合金翅片和轴流风扇。' },
      ],
      amendedClaims: [
        { claimNumber: 1, text: '1. 一种散热模组，其特征在于：包括铝合金翅片、轴流风扇和石墨烯相变超导热管。' },
      ],
      rejections: [
        {
          id: 'OA-2',
          article: 'A22.3',
          targetClaims: [1],
          examinerReasoning: '缺乏创造性。',
          proposedArgument: '增加了石墨烯相变超导热管特征。',
          amendmentAction: 'narrow-feature',
        },
      ],
    });

    expect(res.article33Passed).toBe(false);
    expect(res.article33Checks[0].status).toBe('out-of-scope-risk');
    expect(res.article33Checks[0].unsupportedTokens.some((t) => t.includes('石墨烯'))).toBe(true);
  });
});
