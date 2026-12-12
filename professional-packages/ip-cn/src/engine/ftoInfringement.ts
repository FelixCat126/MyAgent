export interface FtoClaimElementComparison {
  elementId: string;
  claimFeature: string;
  productFeature: string;
  literalMatch: boolean;
  equivalentAssessment?: {
    sameMeans: boolean;
    sameFunction: boolean;
    sameEffect: boolean;
    obviousToSkilledPerson: boolean;
  };
  /** 说明书中公开但未写入权利要求（捐献原则阻却等同） */
  disclosedInSpecButUnclaimed?: boolean;
  /** 审查/无效阶段限缩放弃（禁止反悔原则阻却等同） */
  surrenderedInProsecution?: boolean;
  designAroundDifficulty?: 'easy' | 'moderate' | 'hard';
  designAroundIdea?: string;
}

export interface FtoPriorArtDefenseInput {
  priorArtDocId: string;
  publicationDate: string;
  targetPatentFilingDate: string;
  coversAccusedProduct: boolean;
  notes?: string;
}

export interface FtoInfringementInput {
  productName: string;
  targetPatentNumber: string;
  targetPatentTitle: string;
  claimNumber?: number;
  elements: FtoClaimElementComparison[];
  priorArtDefense?: FtoPriorArtDefenseInput;
}

export interface FtoElementVerdict {
  elementId: string;
  claimFeature: string;
  productFeature: string;
  matchStatus: 'literal' | 'equivalent' | 'equivalent-blocked-dedication' | 'equivalent-blocked-estoppel' | 'missing';
  reasoning: string;
}

export interface FtoInfringementResult {
  schemaVersion: 1;
  productName: string;
  targetPatentNumber: string;
  targetPatentTitle: string;
  claimNumber: number;
  allElementsCovered: boolean;
  riskLevel: 'literal-high-risk' | 'equivalent-medium-high-risk' | 'non-infringement-low-risk';
  priorArtDefenseAvailable: boolean;
  priorArtDefenseNote: string;
  elementVerdicts: FtoElementVerdict[];
  designAroundRecommendations: string[];
  reportMarkdown: string;
  disclaimer: string;
}

export function evaluateFtoInfringement(input: FtoInfringementInput): FtoInfringementResult {
  if (!input.elements || input.elements.length === 0) {
    throw new Error('FTO 侵权分析必须提供至少 1 项权利要求技术特征比对（elements）');
  }
  const claimNumber = input.claimNumber ?? 1;

  const elementVerdicts: FtoElementVerdict[] = input.elements.map((el) => {
    if (el.literalMatch) {
      return {
        elementId: el.elementId,
        claimFeature: el.claimFeature,
        productFeature: el.productFeature,
        matchStatus: 'literal',
        reasoning: '被控产品技术特征与权利要求特征字面相同（字面落入）。',
      };
    }
    const eq = el.equivalentAssessment;
    const isEquivalent = Boolean(eq && eq.sameMeans && eq.sameFunction && eq.sameEffect && eq.obviousToSkilledPerson);
    if (isEquivalent) {
      if (el.disclosedInSpecButUnclaimed) {
        return {
          elementId: el.elementId,
          claimFeature: el.claimFeature,
          productFeature: el.productFeature,
          matchStatus: 'equivalent-blocked-dedication',
          reasoning: '虽满足“三基本一无需创造性劳动”等同要件，但该替代方案已在原说明书公开而未写入权利要求，依据《最高法专利侵权解释（一）》第5条【捐献原则】阻却等同侵权。',
        };
      }
      if (el.surrenderedInProsecution) {
        return {
          elementId: el.elementId,
          claimFeature: el.claimFeature,
          productFeature: el.productFeature,
          matchStatus: 'equivalent-blocked-estoppel',
          reasoning: '虽满足等同要件，但专利权人在授权/无效程序中曾通过修改或意见陈述放弃该方案，依据《最高法专利侵权解释（一）》第6条【禁止反悔原则】阻却等同侵权。',
        };
      }
      return {
        elementId: el.elementId,
        claimFeature: el.claimFeature,
        productFeature: el.productFeature,
        matchStatus: 'equivalent',
        reasoning: '采用基本相同的手段、实现基本相同的功能、达到基本相同的效果且本领域技术人员无需创造性劳动即可联想，构成等同落入（《最高法专利纠纷规定》第17条）。',
      };
    }
    return {
      elementId: el.elementId,
      claimFeature: el.claimFeature,
      productFeature: el.productFeature,
      matchStatus: 'missing',
      reasoning: '既不构成字面相同，也不构成等同特征（缺少必要技术特征或手段/功能/效果存在实质性差异）。',
    };
  });

  const allElementsCovered = elementVerdicts.every((v) => v.matchStatus === 'literal' || v.matchStatus === 'equivalent');
  const hasEquivalent = elementVerdicts.some((v) => v.matchStatus === 'equivalent');

  let riskLevel: FtoInfringementResult['riskLevel'];
  if (!allElementsCovered) {
    riskLevel = 'non-infringement-low-risk';
  } else if (hasEquivalent) {
    riskLevel = 'equivalent-medium-high-risk';
  } else {
    riskLevel = 'literal-high-risk';
  }

  // Article 67 Prior Art Defense (现有技术抗辩)
  let priorArtDefenseAvailable = false;
  let priorArtDefenseNote = '未提供现有技术抗辩对比文件。';
  if (input.priorArtDefense) {
    const pad = input.priorArtDefense;
    const isPrior = pad.publicationDate < pad.targetPatentFilingDate;
    if (isPrior && pad.coversAccusedProduct) {
      priorArtDefenseAvailable = true;
      priorArtDefenseNote = `现有技术抗辩成立路径明确（《专利法》第67条）：对比文件 ${pad.priorArtDocId} 公开日（${pad.publicationDate}）早于目标专利申请日（${pad.targetPatentFilingDate}），且完整覆盖被控产品对应技术方案。`;
    } else if (!isPrior) {
      priorArtDefenseNote = `对比文件 ${pad.priorArtDocId} 公开日（${pad.publicationDate}）不早于目标专利申请日（${pad.targetPatentFilingDate}），不构成法定现有技术抗辩。`;
    } else {
      priorArtDefenseNote = `对比文件 ${pad.priorArtDocId} 未完整覆盖被控产品对应方案，现有技术抗辩存在缺口，建议联合无效宣告程序评估。`;
    }
  }

  // Design-around recommendations
  const designAroundRecommendations: string[] = [];
  if (allElementsCovered) {
    const ranked = [...input.elements]
      .sort((a, b) => {
        const score = (d?: string) => (d === 'easy' ? 0 : d === 'moderate' ? 1 : 2);
        return score(a.designAroundDifficulty) - score(b.designAroundDifficulty);
      })
      .slice(0, 3);
    for (const el of ranked) {
      designAroundRecommendations.push(
        `【规避靶点 ${el.elementId}（难度：${el.designAroundDifficulty ?? 'moderate'}）】${el.designAroundIdea || `尝试省略特征「${el.claimFeature}」或采用机理/效果存在实质性差异的替代技术路线，打破全面覆盖原则。`}`,
      );
    }
    if (priorArtDefenseAvailable) {
      designAroundRecommendations.push('【并行抗辩】保留并公证固定现有技术抗辩证据链，同时评估提起专利权无效宣告作为防御筹码。');
    }
  } else {
    const missingIds = elementVerdicts.filter((v) => v.matchStatus !== 'literal' && v.matchStatus !== 'equivalent').map((v) => v.elementId);
    designAroundRecommendations.push(`依据全面覆盖原则，被控产品未落入特征【${missingIds.join('、')}】，当前不侵权抗辩基础较强；建议在研发迭代中严格锁定该差异特征不被后续版本消除。`);
  }

  const lines: string[] = [
    `# FTO 专利侵权风险与规避设计评估报告`,
    '',
    `- **评估产品**：${input.productName}`,
    `- **目标专利**：${input.targetPatentNumber}（${input.targetPatentTitle}，权利要求 ${claimNumber}）`,
    `- **全面覆盖原则判定**：${allElementsCovered ? '全部特征落入（存在较高侵权风险）' : '未全面覆盖（不侵权风险较低）'}`,
    `- **综合风险等级**：${riskLevel}`,
    `- **现有技术抗辩（专利法第67条）**：${priorArtDefenseNote}`,
    '',
    '## 一、逐特征比对表（字面 / 等同 / 捐献 / 禁止反悔）',
    '| 特征 | 权利要求特征 | 产品特征 | 比对结论 | 法律依据与说明 |',
    '|------|--------------|----------|----------|----------------|',
    ...elementVerdicts.map((v) => `| ${v.elementId} | ${v.claimFeature} | ${v.productFeature} | ${v.matchStatus} | ${v.reasoning} |`),
    '',
    '## 二、规避设计（Design-Around）与抗辩建议',
    ...designAroundRecommendations.map((r) => `- ${r}`),
  ];

  return {
    schemaVersion: 1,
    productName: input.productName,
    targetPatentNumber: input.targetPatentNumber,
    targetPatentTitle: input.targetPatentTitle,
    claimNumber,
    allElementsCovered,
    riskLevel,
    priorArtDefenseAvailable,
    priorArtDefenseNote,
    elementVerdicts,
    designAroundRecommendations,
    reportMarkdown: lines.join('\n'),
    disclaimer: '本 FTO 自由实施、等同/捐献/禁止反悔分析与规避设计建议仅供企业研发与法务内部风险排查参考，不构成正式法律意见或司法侵权认定。',
  };
}
