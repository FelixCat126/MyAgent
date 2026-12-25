import ipStandards from '../../resources/ip-standards-2026.json';

export interface DefenseMatrixInput {
  industryCluster?: 'software-ai-saas' | 'hardware-medtech' | 'biopharma-health' | 'consumer-ecommerce';
  registeredClasses?: number[];
  designComparison?: {
    productName: string;
    referenceDesignId: string;
    sixViewCompleted: boolean;
    shapeDifference: 'significant' | 'moderate' | 'minimal' | 'unreviewed';
    patternDifference: 'significant' | 'moderate' | 'minimal' | 'unreviewed';
    colorDifference: 'significant' | 'moderate' | 'minimal' | 'unreviewed';
    overallVisualImpression: 'distinct' | 'similar' | 'unreviewed';
  };
}

export interface DefenseMatrixResult {
  schemaVersion: 1;
  policyRuleSetId: string;
  policyVersion: string;
  niceClassificationEdition: string;
  filingTypeRules: typeof ipStandards.filingTypes;
  recommendedCluster: (typeof ipStandards.niceDefenseClusters)[number];
  missingCoreClasses: number[];
  missingDefensiveClasses: number[];
  coveragePct: number;
  designVisualChecklist?: {
    productName: string;
    referenceDesignId: string;
    pixelSimilarityAutomated: false;
    humanVerificationRequired: true;
    dimensions: Array<{ dimension: string; status: string; note: string }>;
    riskSummary: string;
  };
  reportMarkdown: string;
  disclaimer: string;
}

const DEFENSE_DISCLAIMER = '商标尼斯分类防御矩阵与外观设计差异清单基于 CN-IP-STANDARDS-2026 基准规则生成；图像像素级近似与混淆判定必须由代理师结合实物图样人工确认，不构成官方审查或司法侵权结论。';

export interface IpStandardsOverlayInput {
  policyVersion?: string;
  niceClassificationEdition?: string;
  filingTypes?: typeof ipStandards.filingTypes;
  niceDefenseClusters?: typeof ipStandards.niceDefenseClusters;
}

export function buildIpDefenseMatrix(input: DefenseMatrixInput, overlay?: IpStandardsOverlayInput): DefenseMatrixResult {
  const activeStandards = overlay && typeof overlay === 'object' ? {
    ...ipStandards,
    policyVersion: typeof overlay.policyVersion === 'string' && overlay.policyVersion.trim() ? overlay.policyVersion.trim() : ipStandards.policyVersion,
    niceClassificationEdition: typeof overlay.niceClassificationEdition === 'string' && overlay.niceClassificationEdition.trim() ? overlay.niceClassificationEdition.trim() : ipStandards.niceClassificationEdition,
    filingTypes: overlay.filingTypes && typeof overlay.filingTypes === 'object' ? { ...ipStandards.filingTypes, ...overlay.filingTypes } : ipStandards.filingTypes,
    niceDefenseClusters: Array.isArray(overlay.niceDefenseClusters) && overlay.niceDefenseClusters.length ? overlay.niceDefenseClusters : ipStandards.niceDefenseClusters,
  } : ipStandards;
  const clusterId = input.industryCluster ?? 'software-ai-saas';
  const cluster = activeStandards.niceDefenseClusters.find((c) => c.clusterId === clusterId)
    ?? activeStandards.niceDefenseClusters[0];
  const owned = new Set(input.registeredClasses ?? []);
  const missingCoreClasses = cluster.coreClasses.filter((c) => !owned.has(c));
  const missingDefensiveClasses = cluster.defensiveClasses.filter((c) => !owned.has(c));
  const totalTargets = cluster.coreClasses.length + cluster.defensiveClasses.length;
  const hitTargets = totalTargets - missingCoreClasses.length - missingDefensiveClasses.length;
  const coveragePct = totalTargets > 0 ? Math.round((hitTargets / totalTargets) * 100) : 0;

  let designVisualChecklist: DefenseMatrixResult['designVisualChecklist'];
  if (input.designComparison) {
    const dc = input.designComparison;
    const dimensions = [
      { dimension: '六面正投影视图完整性', status: dc.sixViewCompleted ? '已齐备' : '缺失', note: dc.sixViewCompleted ? '满足视图比对基础' : '需补齐主/后/左/右/俯/仰视图及立体图' },
      { dimension: '产品外部形状与轮廓', status: dc.shapeDifference, note: '外观专利“整体观察、综合判断”中形状权重最高' },
      { dimension: '表面图案与装饰纹路', status: dc.patternDifference, note: '需关注惯常设计与显著设计特征差异' },
      { dimension: '色彩组合与配色方案', status: dc.colorDifference, note: '仅在权利人请求保护色彩时作为关键对比要素' },
      { dimension: '一般消费者整体视觉效果', status: dc.overallVisualImpression, note: '必须由人工代理师确认，引擎不作自动化像素近似判定' },
    ];
    const riskSummary = dc.overallVisualImpression === 'similar' || (dc.shapeDifference === 'minimal' && dc.patternDifference === 'minimal')
      ? '高风险：存在明显视觉近似线索，建议人工重点复核局部设计要点并评估规避改型。'
      : dc.overallVisualImpression === 'unreviewed'
        ? '待人工确认：尚未录入整体视觉观察结论，不得视为低风险。'
        : '中低风险：人工已录入显著差异，仍需留存对比图样与设计特征来源。';
    designVisualChecklist = {
      productName: dc.productName,
      referenceDesignId: dc.referenceDesignId,
      pixelSimilarityAutomated: false,
      humanVerificationRequired: true,
      dimensions,
      riskSummary,
    };
  }

  const reportMarkdown = [
    `## 知识产权防御矩阵与外观核查清单（${activeStandards.ruleSetId} v${activeStandards.policyVersion}）`,
    '',
    `- **行业布局簇**：${cluster.label}（尼斯分类 ${activeStandards.niceClassificationEdition}）`,
    `- **当前覆盖率**：${coveragePct}%（已注册 ${hitTargets}/${totalTargets} 类）`,
    `- **缺失核心类别**：${missingCoreClasses.length ? missingCoreClasses.map((c) => `第${c}类`).join('、') : '无'}`,
    `- **建议补强防御类别**：${missingDefensiveClasses.length ? missingDefensiveClasses.map((c) => `第${c}类`).join('、') : '无'}`,
    `- **布局依据**：${cluster.rationale}`,
    ...(designVisualChecklist ? [
      '',
      `### 外观设计人工比对核查：${designVisualChecklist.productName} vs ${designVisualChecklist.referenceDesignId}`,
      `- **风险评估**：${designVisualChecklist.riskSummary}`,
      ...designVisualChecklist.dimensions.map((d) => `- **${d.dimension}**：${d.status}（${d.note}）`),
    ] : []),
    '',
    `> ${DEFENSE_DISCLAIMER}`,
  ].join('\n');

  return {
    schemaVersion: 1,
    policyRuleSetId: activeStandards.ruleSetId,
    policyVersion: activeStandards.policyVersion,
    niceClassificationEdition: activeStandards.niceClassificationEdition,
    filingTypeRules: activeStandards.filingTypes,
    recommendedCluster: cluster,
    missingCoreClasses,
    missingDefensiveClasses,
    coveragePct,
    ...(designVisualChecklist ? { designVisualChecklist } : {}),
    reportMarkdown,
    disclaimer: DEFENSE_DISCLAIMER,
  };
}
