import { describe, expect, it } from 'vitest';
import { auditPatentClaimSet } from './claimQualityAudit';
import { generateIpFilingDraft } from './ipFilingDraft';

describe('ip-cn 1.7.0 attorney-grade patent claim drafting & seven-type IP filings', () => {
  it('drafts Rule 21 two-part invention claims with multi-subject portfolio and quality audit', () => {
    const out = generateIpFilingDraft({
      filingType: 'invention',
      title: '面向边缘设备的低功耗神经网络推理加速器',
      applicant: { name: '星辰科技有限公司', idNumber: '91110000MA0000000X', address: '北京市海淀区中关村', contact: '李明 13800000000' },
      inventorsOrCreators: ['张伟', '王芳'],
      technicalField: '人工智能芯片与边缘计算硬件架构领域',
      priorArtSharedFeatures: ['片上输入缓存单元', '乘加计算阵列'],
      problemToSolve: '现有边缘推理芯片在稀疏矩阵乘法中功耗过高且片上缓存利用率低',
      innovationPoints: [
        { title: '动态稀疏压缩计算单元', description: '包括零值跳过电路与可重构脉动阵列', isCore: true, layer: 'essential', technicalEffect: '降低无效乘加运算能耗 42%' },
        { title: '双缓冲片上权重缓存', description: '包括交替读写控制电路与低电压保持电路', layer: 'structural-detail', dependsOnIndex: [1], technicalEffect: '减少片外 DRAM 访问次数' },
        { title: '自适应量化调度方法', description: '根据输入张量动态范围切换 INT4/INT8 精度', category: 'method', layer: 'synergy', dependsOnIndex: [1] },
      ],
    });
    expect(out.claimsApplicable).toBe(true);
    expect(out.claims[0].text).toContain('包括片上输入缓存单元；乘加计算阵列，其特征在于，还包括：');
    expect(out.claims.some((c) => c.subjectMatter === 'device' && c.text.includes('电子设备'))).toBe(true);
    expect(out.claims.some((c) => c.subjectMatter === 'medium' && c.text.includes('计算机可读存储介质'))).toBe(true);
    expect(out.claimQualityAudit?.passed).toBe(true);
    expect(out.combinedMarkdown).toContain('权利要求书代理师级质检摘要');
  });

  it('audits Patent Law 26(4) vague terms, antecedent basis, Rule 22 multi-on-multi and UM forbidden subject matter', () => {
    const audit = auditPatentClaimSet('utility-model', [
      { claimNumber: 1, kind: 'independent', dependsOn: [], text: '1. 一种便携采样箱，其特征在于，所述未引入阀门连接箱体，壁厚大约2mm，可显著提高保温效果。' },
      { claimNumber: 2, kind: 'dependent', dependsOn: [1], text: '2. 根据权利要求1所述的便携采样箱，其特征在于，优选采用铝合金壳体。' },
      { claimNumber: 3, kind: 'dependent', dependsOn: [1, 2], text: '3. 根据权利要求1或2中任一项所述的便携采样箱，其特征在于，设有制冷片。' },
      { claimNumber: 4, kind: 'dependent', dependsOn: [2, 3], text: '4. 根据权利要求2或3中任一项所述的便携采样箱，其特征在于，还包括温控数据处理方法。' },
    ]);
    expect(audit.passed).toBe(false);
    expect(audit.findings.some((f) => f.rule === 'ANTECEDENT_BASIS' && f.matchedTerm === '所述未引入阀门')).toBe(true);
    expect(audit.findings.some((f) => f.rule === 'PATENT_LAW_26_4_CLARITY')).toBe(true);
    expect(audit.findings.some((f) => f.rule === 'NON_TECHNICAL_EFFECT')).toBe(true);
    expect(audit.findings.some((f) => f.rule === 'RULE_22_MULTI_DEP' && f.severity === 'error')).toBe(true);
    expect(audit.findings.some((f) => f.rule === 'UTILITY_MODEL_SUBJECT' && f.severity === 'error')).toBe(true);
  });

  it('flags method subject-matter risks in utility-model claims', () => {
    const out = generateIpFilingDraft({
      filingType: 'utility-model',
      title: '便携式折叠医疗采样箱',
      innovationPoints: [
        { title: '折叠箱体结构', description: '由铰接底板与卡扣侧壁构成', isCore: true },
        { title: '样本温控算法流程', description: '通过动态调度算法控制制冷步骤', category: 'method' },
      ],
    });
    expect(out.claimsApplicable).toBe(true);
    expect(out.qaIssues.some((i) => i.code === 'UTILITY_MODEL_METHOD_RISK')).toBe(true);
    expect(out.applicationDocument).toContain('实用新型专利请求书');
  });

  it('drafts design, plant-variety, ic-layout, trademark and copyright filings with claimsApplicable=false', () => {
    const design = generateIpFilingDraft({
      filingType: 'design',
      title: '手持超声探头',
      designUse: '用于床旁医学超声影像采集',
      designMainView: '立体图',
      designClaimColor: true,
      innovationPoints: [{ title: '流线型握柄', description: '人体工学弧面与防滑纹理结合' }],
    });
    expect(design.claimsApplicable).toBe(false);
    expect(design.claimsDocument).toBeUndefined();
    expect(design.specificationOrBrief).toContain('外观设计简要说明');

    const plant = generateIpFilingDraft({
      filingType: 'plant-variety',
      title: '星禾1号',
      plantSpeciesCn: '水稻',
      plantSpeciesLatin: 'Oryza sativa L.',
      plantBreedingMethod: '常规杂交系谱选育',
      plantParentage: '母本A × 父本B',
      plantReferenceVariety: '对照品种甲',
      plantDusDifferences: [{ trait: '剑叶姿态', referenceState: '半直立', candidateState: '直立' }],
    });
    expect(plant.claimsApplicable).toBe(false);
    expect(plant.specificationOrBrief).toContain('剑叶姿态');

    const ic = generateIpFilingDraft({
      filingType: 'ic-layout',
      title: '高集成度电源管理芯片布图',
      icCompletedAt: '2026-01-10',
      icFirstCommercialUseAt: '2026-06-01',
      icProcessNode: 'BCD 180nm',
      icFunctionSummary: '多路降压稳压与过流保护',
    });
    expect(ic.claimsApplicable).toBe(false);
    expect(ic.applicationDocument).toContain('集成电路布图设计登记申请表');

    const tm = generateIpFilingDraft({
      filingType: 'trademark',
      title: '星辰智算',
      trademarkType: 'ordinary',
      trademarkSignDescription: '由中文“星辰智算”标准字体构成',
      trademarkClasses: [{ classNumber: 9, goodsOrServices: ['已录制的计算机程序', '集成电路'] }],
    });
    expect(tm.claimsApplicable).toBe(false);
    expect(tm.specificationOrBrief).toContain('第 9 类');

    const sw = generateIpFilingDraft({
      filingType: 'copyright',
      copyrightKind: 'software',
      title: '医学影像辅助分析系统',
      softwareVersion: 'V2.0',
      workCompletedAt: '2026-08-01',
      softwareHardwareEnv: 'macOS / Linux x64/ARM64',
      softwareDevTools: 'TypeScript / Electron / Python',
    });
    expect(sw.claimsApplicable).toBe(false);
    expect(sw.applicationDocument).toContain('计算机软件著作权登记申请表');
    expect(sw.checklist.some((c) => c.includes('源程序前 30 页'))).toBe(true);
  });
});
