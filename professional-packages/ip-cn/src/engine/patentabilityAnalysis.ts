export interface ClaimFeatureItem {
  id: string;
  text: string;
  technicalEffect?: string;
}

export interface DependentFeatureItem extends ClaimFeatureItem {
  claimNumber: number;
  synergistic?: boolean;
}

export interface PriorArtReferenceInput {
  docId: string;
  title: string;
  disclosedFeatures: string[];
  field?: string;
  teachingAway?: string;
}

export interface PatentabilityAnalysisInput {
  filingType: 'invention' | 'utility-model';
  applicationTitle: string;
  claim1Features: ClaimFeatureItem[];
  dependentFeatures?: DependentFeatureItem[];
  priorArtRefs: PriorArtReferenceInput[];
  commonKnowledgeHints?: string[];
}

export interface FeatureDisclosureRow {
  featureId: string;
  featureText: string;
  disclosedByClosest: boolean;
  disclosedBySecondaryDocs: string[];
  coveredByCommonKnowledge: boolean;
  isDistinguishing: boolean;
}

export interface PatentabilityAnalysisResult {
  schemaVersion: 1;
  filingType: 'invention' | 'utility-model';
  applicationTitle: string;
  noveltyRisk: 'low' | 'high';
  noveltyDestroyingDocs: string[];
  threeStepAnalysis: {
    step1ClosestPriorArt: { docId: string; title: string; overlapCount: number; overlapRatio: number } | null;
    step2DistinguishingFeatures: ClaimFeatureItem[];
    step2ActualTechnicalProblem: string;
    step3TechnicalTeachingFound: boolean;
    step3TeachingAwayDocs: string[];
    step3ObviousnessRisk: 'low' | 'medium' | 'high';
    step3Reasoning: string;
  };
  featureMatrix: FeatureDisclosureRow[];
  amendmentRecommendations: string[];
  reportMarkdown: string;
  disclaimer: string;
}

function normalizeText(text: string): string {
  return text.toLowerCase().replace(/[\s，,。；;：:（）()【】\[\]、-]+/g, '');
}

function extractBigrams(text: string): Set<string> {
  const norm = normalizeText(text);
  const set = new Set<string>();
  for (let i = 0; i < norm.length - 1; i += 1) {
    set.add(norm.slice(i, i + 2));
  }
  return set;
}

function featureMatchesCorpus(featureText: string, corpusList: string[]): boolean {
  const normFeat = normalizeText(featureText);
  if (normFeat.length < 2) return false;
  const featBigrams = extractBigrams(featureText);
  for (const doc of corpusList) {
    const normDoc = normalizeText(doc);
    if (!normDoc) continue;
    if (normDoc.includes(normFeat) || normFeat.includes(normDoc)) return true;
    if (featBigrams.size >= 3) {
      const docBigrams = extractBigrams(doc);
      let hit = 0;
      for (const bg of featBigrams) {
        if (docBigrams.has(bg)) hit += 1;
      }
      if (hit / featBigrams.size >= 0.55) return true;
    }
  }
  return false;
}

export function analyzePatentabilityThreeStep(input: PatentabilityAnalysisInput): PatentabilityAnalysisResult {
  if (!input.claim1Features || input.claim1Features.length === 0) {
    throw new Error('新颖性与创造性分析必须提供至少 1 项独立权利要求技术特征');
  }
  const refs = input.priorArtRefs ?? [];
  const commonHints = input.commonKnowledgeHints ?? [];

  // 1. Novelty: single-document comparison (单独对比原则)
  const docOverlaps = refs.map((ref) => {
    let overlapCount = 0;
    for (const f of input.claim1Features) {
      if (featureMatchesCorpus(f.text, ref.disclosedFeatures)) overlapCount += 1;
    }
    return {
      ref,
      overlapCount,
      overlapRatio: Math.round((overlapCount / input.claim1Features.length) * 1000) / 1000,
    };
  });

  const noveltyDestroyingDocs = docOverlaps
    .filter((d) => d.overlapCount === input.claim1Features.length)
    .map((d) => d.ref.docId);
  const noveltyRisk: 'low' | 'high' = noveltyDestroyingDocs.length > 0 ? 'high' : 'low';

  // 2. Step 1: Closest prior art (highest feature overlap)
  const sortedDocs = [...docOverlaps].sort((a, b) => b.overlapCount - a.overlapCount);
  const closest = sortedDocs.length > 0 && sortedDocs[0].overlapCount > 0 ? sortedDocs[0] : (sortedDocs[0] ?? null);
  const secondaryDocs = closest ? refs.filter((r) => r.docId !== closest.ref.docId) : [];

  // 3. Step 2: Distinguishing features & actual technical problem
  const featureMatrix: FeatureDisclosureRow[] = input.claim1Features.map((f) => {
    const disclosedByClosest = closest ? featureMatchesCorpus(f.text, closest.ref.disclosedFeatures) : false;
    const disclosedBySecondaryDocs = secondaryDocs
      .filter((r) => featureMatchesCorpus(f.text, r.disclosedFeatures))
      .map((r) => r.docId);
    const coveredByCommonKnowledge = featureMatchesCorpus(f.text, commonHints);
    return {
      featureId: f.id,
      featureText: f.text,
      disclosedByClosest,
      disclosedBySecondaryDocs,
      coveredByCommonKnowledge,
      isDistinguishing: !disclosedByClosest,
    };
  });

  const distinguishingFeatures = input.claim1Features.filter((f) =>
    featureMatrix.find((row) => row.featureId === f.id)?.isDistinguishing,
  );

  const problemEffects = distinguishingFeatures
    .map((f) => f.technicalEffect)
    .filter((e): e is string => Boolean(e && e.trim()));
  const step2ActualTechnicalProblem = problemEffects.length > 0
    ? `相对于最接近现有技术 ${closest?.ref.docId ?? '无'}，通过区别特征实现：${problemEffects.join('；')}`
    : distinguishingFeatures.length > 0
      ? `相对于 ${closest?.ref.docId ?? '现有技术'}，解决与区别特征【${distinguishingFeatures.map((f) => f.id).join('、')}】对应的具体技术问题（建议补充量化技术效果）`
      : '权利要求 1 相对于最接近现有技术无区别技术特征，需重构独立权利要求。';

  // 4. Step 3: Technical teaching & obviousness assessment
  const teachingAwayDocs = refs.filter((r) => r.teachingAway && r.teachingAway.trim().length > 0).map((r) => r.docId);
  const allDistinguishingCoveredByOtherDocsOrCommon = distinguishingFeatures.length > 0 && distinguishingFeatures.every((f) => {
    const row = featureMatrix.find((r) => r.featureId === f.id)!;
    return row.disclosedBySecondaryDocs.length > 0 || row.coveredByCommonKnowledge;
  });
  const someDistinguishingCovered = distinguishingFeatures.some((f) => {
    const row = featureMatrix.find((r) => r.featureId === f.id)!;
    return row.disclosedBySecondaryDocs.length > 0 || row.coveredByCommonKnowledge;
  });

  const step3TechnicalTeachingFound = allDistinguishingCoveredByOtherDocsOrCommon && teachingAwayDocs.length === 0;
  let step3ObviousnessRisk: 'low' | 'medium' | 'high';
  let step3Reasoning: string;

  if (noveltyRisk === 'high') {
    step3ObviousnessRisk = 'high';
    step3Reasoning = `对比文件 ${noveltyDestroyingDocs.join('、')} 单独公开了权利要求 1 的全部技术特征，存在极高新颖性（第22条第2款）与创造性风险。`;
  } else if (step3TechnicalTeachingFound) {
    step3ObviousnessRisk = input.filingType === 'utility-model' ? 'medium' : 'high';
    step3Reasoning = `全部区别技术特征均在其他对比文件或公知常识中被检出，且未发现明确反向教导；审查员较可能以“${closest?.ref.docId}+其他对比文件/公知常识”结合评述创造性${input.filingType === 'utility-model' ? '（实用新型审查标准相对宽松，仍需强化结构协同效果）' : ''}。`;
  } else if (teachingAwayDocs.length > 0) {
    step3ObviousnessRisk = 'low';
    step3Reasoning = `存在未被最接近现有技术公开的区别特征，且对比文件 ${teachingAwayDocs.join('、')} 存在反向教导（Teaching Away），本领域技术人员无动机进行结合，创造性抗辩空间强。`;
  } else if (someDistinguishingCovered) {
    step3ObviousnessRisk = 'medium';
    step3Reasoning = '部分区别特征在其他对比文件或公知常识中出现，但仍有核心区别特征未被现有技术公开，需重点论证特征间的协同配合关系及预料不到的技术效果。';
  } else {
    step3ObviousnessRisk = 'low';
    step3Reasoning = '区别技术特征在全部检索对比文件及公知常识中均未公开，现有技术整体未给出将其结合至最接近现有技术的技术启示。';
  }

  // 5. Amendment recommendations from dependent claims
  const amendmentRecommendations: string[] = [];
  const allPriorArtCorpus = refs.flatMap((r) => r.disclosedFeatures);
  for (const dep of input.dependentFeatures ?? []) {
    const disclosed = featureMatchesCorpus(dep.text, allPriorArtCorpus) || featureMatchesCorpus(dep.text, commonHints);
    if (!disclosed) {
      amendmentRecommendations.push(
        `【优先并入独权】从属权利要求 ${dep.claimNumber}（${dep.id}）未被现有对比文件公开${dep.synergistic ? '且具备协同技术效果' : ''}，建议将其并入独立权利要求 1 以强化创造性：${dep.text}`,
      );
    }
  }
  if (amendmentRecommendations.length === 0 && (noveltyRisk === 'high' || step3ObviousnessRisk === 'high')) {
    amendmentRecommendations.push('当前从属特征均可能被对比文件覆盖，建议从说明书具体实施方式中挖掘更精细的结构连接关系、工艺参数阈值或意料不到的实验效果，重新界定独立权利要求。');
  }

  const lines: string[] = [
    `# ${input.applicationTitle} — 新颖性与创造性“三步法”预审评估报告`,
    '',
    `- **专利类型**：${input.filingType === 'invention' ? '发明专利（突出的实质性特点和显著的进步）' : '实用新型专利（实质性特点和进步）'}`,
    `- **新颖性风险（第22条第2款）**：${noveltyRisk === 'high' ? `高风险（${noveltyDestroyingDocs.join('、')} 单独覆盖全部特征）` : '低风险（未见单篇对比文件完全覆盖）'}`,
    `- **创造性风险（第22条第3款）**：${step3ObviousnessRisk.toUpperCase()}`,
    '',
    '## 一、独立权利要求特征对比矩阵',
    '| 特征编号 | 技术特征 | 最接近现有技术公开 | 其他对比文件公开 | 公知常识 | 是否区别特征 |',
    '|----------|----------|--------------------|------------------|----------|--------------|',
    ...featureMatrix.map((r) => `| ${r.featureId} | ${r.featureText} | ${r.disclosedByClosest ? '是' : '否'} | ${r.disclosedBySecondaryDocs.join('、') || '-'} | ${r.coveredByCommonKnowledge ? '是' : '否'} | ${r.isDistinguishing ? '是' : '否'} |`),
    '',
    '## 二、创造性“三步法”推演',
    `1. **第一步（最接近现有技术）**：${closest ? `${closest.ref.docId}（${closest.ref.title}），重合特征 ${closest.overlapCount}/${input.claim1Features.length}（${Math.round(closest.overlapRatio * 100)}%）` : '无匹配对比文件'}`,
    `2. **第二步（区别特征与实际解决的技术问题）**：${step2ActualTechnicalProblem}`,
    `3. **第三步（技术启示与显而易见性判断）**：${step3Reasoning}`,
  ];
  if (amendmentRecommendations.length > 0) {
    lines.push('', '## 三、权利要求修改与答辩建议', ...amendmentRecommendations.map((r) => `- ${r}`));
  }

  return {
    schemaVersion: 1,
    filingType: input.filingType,
    applicationTitle: input.applicationTitle,
    noveltyRisk,
    noveltyDestroyingDocs,
    threeStepAnalysis: {
      step1ClosestPriorArt: closest ? { docId: closest.ref.docId, title: closest.ref.title, overlapCount: closest.overlapCount, overlapRatio: closest.overlapRatio } : null,
      step2DistinguishingFeatures: distinguishingFeatures,
      step2ActualTechnicalProblem,
      step3TechnicalTeachingFound,
      step3TeachingAwayDocs: teachingAwayDocs,
      step3ObviousnessRisk,
      step3Reasoning,
    },
    featureMatrix,
    amendmentRecommendations,
    reportMarkdown: lines.join('\n'),
    disclaimer: '本新颖性与创造性“三步法”分析基于用户提供的对比文件特征摘要生成，仅作专利挖掘与预审参考，不构成国知局官方审查结论或法律意见。',
  };
}
