import type { MedicalPaperAnalysisResult } from './paperAnalysis';

export interface PaperReportingCompliance {
  title: string;
  guideline: 'CONSORT-2010' | 'STROBE' | 'PRISMA-2020' | 'GENERAL-MEDICAL';
  complianceScore: number;
  metItems: string[];
  missingItems: string[];
}

export interface MultiPaperSynthesisResult {
  paperCount: number;
  designDistribution: Record<string, number>;
  sharedTheoreticalThemes: string[];
  effectDirectionConsistency: 'consistent-benefit' | 'consistent-harm' | 'mixed-or-conflicting' | 'inconclusive';
  reportingCompliance: PaperReportingCompliance[];
  synthesisMarkdown: string;
}

const KEY_THEMES = [
  'NLRP3', 'AMPK', 'NF-kB', 'PCSK9', 'SGLT2', 'PD-L1', 'PD-1', 'VEGF', 'IL-1', 'IL-6', 'TNF', 'mTOR', 'PI3K', 'JAK-STAT',
  '炎症', '免疫', '氧化应激', '凋亡', '自噬', '内皮', '纤维化', '微环境', '肠道菌群', '代谢重编程',
];

function evaluateReportingCompliance(paper: MedicalPaperAnalysisResult): PaperReportingCompliance {
  const isRct = paper.detectedDesign.includes('RCT');
  const isMeta = paper.detectedDesign.includes('Meta');
  const isObs = paper.detectedDesign.includes('队列') || paper.detectedDesign.includes('病例对照') || paper.detectedDesign.includes('横断面');
  const guideline: PaperReportingCompliance['guideline'] = isRct
    ? 'CONSORT-2010'
    : isMeta
      ? 'PRISMA-2020'
      : isObs
        ? 'STROBE'
        : 'GENERAL-MEDICAL';

  const checks: Array<{ label: string; met: boolean }> = [
    { label: '样本量明确报告', met: paper.biasRiskProfile.sampleSizeMentions.length > 0 },
    { label: '伦理与知情同意声明', met: paper.qualitySignals.ethicsMentioned },
    { label: '研究局限性披露', met: paper.qualitySignals.limitationsDisclosed },
    { label: '主要终点/效应量统计报告', met: paper.extractedStatistics.length > 0 },
  ];

  if (guideline === 'CONSORT-2010') {
    checks.push(
      { label: '随机化/分配隐藏说明', met: paper.biasRiskProfile.randomization === 'low-risk-signal' },
      { label: '盲法实施说明', met: paper.biasRiskProfile.blinding === 'low-risk-signal' },
      { label: 'ITT 意向性分析/失访处理', met: paper.biasRiskProfile.attritionAndItt === 'low-risk-signal' },
      { label: '临床试验注册号（NCT/ChiCTR 等）', met: paper.qualitySignals.trialRegistrations.length > 0 },
    );
  } else if (guideline === 'STROBE') {
    checks.push(
      { label: '多因素/倾向性评分混杂因素控制', met: paper.biasRiskProfile.confoundingControl === 'low-risk-signal' },
      { label: '随访周期明确报告', met: paper.biasRiskProfile.followUpMentions.length > 0 },
    );
  }

  const metItems = checks.filter((c) => c.met).map((c) => c.label);
  const missingItems = checks.filter((c) => !c.met).map((c) => c.label);
  const complianceScore = Math.round((metItems.length / checks.length) * 100);
  return { title: paper.title, guideline, complianceScore, metItems, missingItems };
}

export function synthesizeMultiPaperEvidence(papers: MedicalPaperAnalysisResult[]): MultiPaperSynthesisResult | undefined {
  if (!papers || papers.length === 0) return undefined;

  const designDistribution: Record<string, number> = {};
  const themeCounts = new Map<string, number>();
  let sigBenefit = 0;
  let sigHarm = 0;
  let nonSig = 0;

  for (const p of papers) {
    designDistribution[p.detectedDesign] = (designDistribution[p.detectedDesign] ?? 0) + 1;
    const corpus = [
      ...p.theoreticalPoints.map((t) => t.excerpt),
      ...p.researchFocusPoints.map((f) => f.excerpt),
    ].join(' ');
    for (const theme of KEY_THEMES) {
      if (new RegExp(theme, 'i').test(corpus)) {
        themeCounts.set(theme, (themeCounts.get(theme) ?? 0) + 1);
      }
    }
    for (const st of p.statisticalInsights) {
      if (st.statisticallySignificant === true) {
        if (st.estimate < 1) sigBenefit += 1;
        else if (st.estimate > 1) sigHarm += 1;
      } else {
        nonSig += 1;
      }
    }
  }

  const minCount = papers.length >= 2 ? 2 : 1;
  const sharedTheoreticalThemes = Array.from(themeCounts.entries())
    .filter(([, count]) => count >= minCount)
    .sort((a, b) => b[1] - a[1])
    .map(([theme, count]) => `${theme}（${count}/${papers.length} 篇）`);

  let effectDirectionConsistency: MultiPaperSynthesisResult['effectDirectionConsistency'];
  if (sigBenefit > 0 && sigHarm > 0) {
    effectDirectionConsistency = 'mixed-or-conflicting';
  } else if (sigBenefit > 0 && nonSig === 0) {
    effectDirectionConsistency = 'consistent-benefit';
  } else if (sigHarm > 0 && nonSig === 0) {
    effectDirectionConsistency = 'consistent-harm';
  } else if (sigBenefit > 0 || sigHarm > 0) {
    effectDirectionConsistency = 'mixed-or-conflicting';
  } else {
    effectDirectionConsistency = 'inconclusive';
  }

  const reportingCompliance = papers.map(evaluateReportingCompliance);

  const lines: string[] = [
    `### 多文献跨研究理论综合与 CONSORT/STROBE 报告规范评价（共 ${papers.length} 篇）`,
    '',
    `- **研究设计分布**：${Object.entries(designDistribution).map(([k, v]) => `${k}×${v}`).join('；')}`,
    `- **跨文献共同理论/机制靶点**：${sharedTheoreticalThemes.length > 0 ? sharedTheoreticalThemes.join('、') : '各文献机制主题较为分散'}`,
    `- **主要效应量方向一致性**：${effectDirectionConsistency}（显著获益=${sigBenefit}，显著风险升高=${sigHarm}，未达显著=${nonSig}）`,
    '',
    '| 论文标题 | 适用规范 | 规范完整度评分 | 缺失规范项 |',
    '|----------|----------|----------------|------------|',
    ...reportingCompliance.map((rc) => `| ${rc.title} | ${rc.guideline} | ${rc.complianceScore}% | ${rc.missingItems.join('、') || '全部达标'} |`),
  ];

  return {
    paperCount: papers.length,
    designDistribution,
    sharedTheoreticalThemes,
    effectDirectionConsistency,
    reportingCompliance,
    synthesisMarkdown: lines.join('\n'),
  };
}
