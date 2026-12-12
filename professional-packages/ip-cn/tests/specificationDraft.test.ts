import { describe, expect, it } from 'vitest';
import { generatePatentSpecification } from '../src/engine/specificationDraft';

describe('ip-cn Round 1 (1.8.0): patent specification drafting & Article 26 support/enablement audit', () => {
  it('generates full CNIPA specification, passes Rule 23 abstract check and Article 26(4) support check when embodiments cover claims', () => {
    const res = generatePatentSpecification({
      filingType: 'invention',
      title: '一种基于微通道液冷板的动力电池热管理模组',
      technicalField: '新能源汽车动力电池热管理技术领域',
      backgroundSummary: '现有液冷板流道阻力大、电芯温差超过 8℃。',
      problemToSolve: '如何在降低泵送压降的同时将电池模组温差控制在 2℃ 以内。',
      claims: [
        {
          claimNumber: 1,
          kind: 'independent',
          text: '1. 一种动力电池热管理模组，包括液冷板本体和电芯阵列，其特征在于：所述液冷板本体内部设有仿生叶脉分形微通道，且所述微通道表面涂覆氮化硼导热绝缘涂层。',
        },
      ],
      embodiments: [
        {
          title: '实施例1：仿生叶脉分形微通道液冷板',
          description: '液冷板本体采用6061铝合金钎焊成型，与电芯阵列底面贴合；液冷板本体内部设有仿生叶脉分形微通道，主通道宽2.5mm，支通道宽0.8mm；微通道表面涂覆氮化硼导热绝缘涂层，涂层厚度为80μm，导热系数达到12W/(m·K)。',
          parameters: [
            { name: '微通道深度', valueOrRange: '0.6~1.2', unit: 'mm' },
            { name: '涂层厚度', valueOrRange: '50~120', unit: 'μm' },
          ],
          effectComparison: '对比传统蛇形流道，压降降低 34%，电芯最大温差由 7.6℃ 降至 1.7℃。',
        },
      ],
    });

    expect(res.specificationMarkdown).toContain('## 一、技术领域');
    expect(res.specificationMarkdown).toContain('## 五、具体实施方式');
    expect(res.supportAudit.abstractRule23Passed).toBe(true);
    expect(res.supportAudit.abstractCharCount).toBeLessThanOrEqual(300);
    expect(res.supportAudit.article26Para4Score).toBeGreaterThanOrEqual(80);
    expect(res.supportAudit.claimSupportItems[0].status).toBe('supported');
    expect(res.supportAudit.passed).toBe(true);
  });

  it('flags Article 26(4) unsupported claim features and Rule 23 oversized abstract', () => {
    const res = generatePatentSpecification({
      filingType: 'invention',
      title: '一种量子加密路由器',
      technicalField: '通信安全技术领域',
      backgroundSummary: '传统路由器密钥易受攻击。',
      problemToSolve: '提升密钥分发安全性。',
      claims: [
        {
          claimNumber: 1,
          kind: 'independent',
          text: '1. 一种量子加密路由器，其特征在于：包括超导单光子探测器、偏振纠缠补偿腔和FPGA动态路由仲裁器。',
        },
      ],
      embodiments: [
        {
          title: '实施例1',
          description: '本路由器外壳采用铝合金散热设计，配备千兆网口和电源指示灯，工作温度0~45℃。',
        },
      ],
      abstractDraft: '本申请'.repeat(120),
    });

    expect(res.supportAudit.claimSupportItems[0].status).toBe('unsupported');
    expect(res.supportAudit.claimSupportItems[0].remediation).toContain('第26条第4款');
    expect(res.supportAudit.abstractRule23Passed).toBe(false);
    expect(res.supportAudit.passed).toBe(false);
  });
});
