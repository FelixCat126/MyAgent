export interface MedicalPaperInput {
  title?: string;
  fullText?: string;
  abstract?: string;
  introduction?: string;
  methods?: string;
  results?: string;
  discussion?: string;
  conclusion?: string;
}

export interface TheoreticalPoint {
  category: 'hypothesis' | 'mechanism' | 'pathway-target' | 'clinical-rationale';
  section: string;
  excerpt: string;
}

export interface ResearchFocusPoint {
  category: 'primary-objective' | 'primary-endpoint' | 'statistical-finding' | 'innovation' | 'limitation';
  section: string;
  excerpt: string;
}

export interface TheoreticalLogicChain {
  backgroundGap: string[];
  coreHypothesis: string[];
  mechanismAndTargets: string[];
  evidenceVerification: string[];
  clinicalTranslation: string[];
}

export interface BiasRiskProfile {
  randomization: 'low-risk-signal' | 'not-reported';
  blinding: 'low-risk-signal' | 'not-reported';
  attritionAndItt: 'low-risk-signal' | 'not-reported';
  confoundingControl: 'low-risk-signal' | 'not-reported';
  sampleSizeMentions: string[];
  followUpMentions: string[];
}

export interface StatisticalEffectInsight {
  raw: string;
  measure: 'HR' | 'OR' | 'RR';
  estimate: number;
  ci95?: [number, number];
  statisticallySignificant?: boolean;
  directionHint: string;
}

export interface MedicalPaperAnalysisResult {
  title: string;
  detectedDesign: string;
  qualitySignals: {
    randomized: boolean;
    blinded: boolean;
    multicenter: boolean;
    trialRegistrations: string[];
    ethicsMentioned: boolean;
    limitationsDisclosed: boolean;
  };
  biasRiskProfile: BiasRiskProfile;
  pico: {
    population: string[];
    intervention: string[];
    comparator: string[];
    outcome: string[];
  };
  theoreticalLogicChain: TheoreticalLogicChain;
  theoreticalPoints: TheoreticalPoint[];
  researchFocusPoints: ResearchFocusPoint[];
  extractedStatistics: string[];
  statisticalInsights: StatisticalEffectInsight[];
  criticalAppraisalChecklist: string[];
}

function splitSentences(text: string): string[] {
  return text
    .replace(/\r\n?/g, '\n')
    .split(/(?<=[。！？.!?;；])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 6);
}

function parseImradFromFullText(fullText: string): Record<string, string> {
  const sections: Record<string, string> = {
    abstract: '',
    introduction: '',
    methods: '',
    results: '',
    discussion: '',
    conclusion: '',
  };
  const lines = fullText.replace(/\r\n?/g, '\n').split('\n');
  let current = 'abstract';
  const headingRules: Array<[string, RegExp]> = [
    ['abstract', /^(?:#+\s*)?(?:abstract|摘要|background\s*and\s*objectives)\b[:：]?/i],
    ['introduction', /^(?:#+\s*)?(?:introduction|background|引言|背景|前言)\b[:：]?/i],
    ['methods', /^(?:#+\s*)?(?:methods?|materials?\s+and\s+methods?|patients?\s+and\s+methods?|方法|研究方法|资料与方法|对象与方法)\b[:：]?/i],
    ['results', /^(?:#+\s*)?(?:results?|findings?|结果|研究结果)\b[:：]?/i],
    ['discussion', /^(?:#+\s*)?(?:discussion|讨论)\b[:：]?/i],
    ['conclusion', /^(?:#+\s*)?(?:conclusions?|summary|结论|小结)\b[:：]?/i],
  ];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    let matched = false;
    for (const [key, pattern] of headingRules) {
      if (pattern.test(line)) {
        current = key;
        const remainder = line.replace(pattern, '').trim();
        if (remainder) sections[current] += `${remainder}\n`;
        matched = true;
        break;
      }
    }
    if (!matched) {
      sections[current] += `${line}\n`;
    }
  }
  return sections;
}

function detectStudyDesign(allText: string): string {
  if (/meta-?analysis|systematic\s+review|系统综述|荟萃分析|meta\s*分析/i.test(allText)) return '系统综述 / Meta 分析';
  if (/randomized\s+controlled|randomised\s+controlled|\bRCT\b|随机对照试验|双盲随机/i.test(allText)) return '随机对照试验（RCT）';
  if (/diagnostic\s+accuracy|sensitivity.*specificity|ROC|AUC|诊断试验|灵敏度.*特异度/i.test(allText)) return '诊断准确性研究';
  if (/prospective\s+cohort|前瞻性队列/i.test(allText)) return '前瞻性队列研究';
  if (/retrospective\s+cohort|回顾性队列/i.test(allText)) return '回顾性队列研究';
  if (/case-?control|病例对照/i.test(allText)) return '病例对照研究';
  if (/cross-?sectional|横断面研究/i.test(allText)) return '横断面研究';
  if (/in\s+vitro|in\s+vivo|mice|mouse|rat|cell\s+line|小鼠|大鼠|体外实验|动物实验/i.test(allText)) return '基础/动物实验研究';
  return '临床/医学观察性研究（待人工确认具体设计）';
}

function uniqueTop(items: string[], limit = 6): string[] {
  return [...new Set(items)].slice(0, limit);
}

export function analyzeMedicalPaper(input: MedicalPaperInput): MedicalPaperAnalysisResult {
  if (!input || typeof input !== 'object') throw new Error('医学论文解读输入必须是对象');
  const parsed = input.fullText?.trim() ? parseImradFromFullText(input.fullText) : {};
  const sections: Record<string, string> = {
    abstract: input.abstract?.trim() || parsed.abstract || '',
    introduction: input.introduction?.trim() || parsed.introduction || '',
    methods: input.methods?.trim() || parsed.methods || '',
    results: input.results?.trim() || parsed.results || '',
    discussion: input.discussion?.trim() || parsed.discussion || '',
    conclusion: input.conclusion?.trim() || parsed.conclusion || '',
  };
  const allText = [input.title ?? '', ...Object.values(sections)].join('\n').trim();
  if (!allText) throw new Error('请至少提供论文全文（fullText）或摘要/章节内容');

  const title = input.title?.trim() || splitSentences(allText)[0]?.slice(0, 120) || '未命名医学论文';
  const detectedDesign = detectStudyDesign(allText);

  const registrations = [...new Set(allText.match(/\b(?:NCT\d{6,10}|ChiCTR[A-Za-z0-9-]{6,20}|ISRCTN\d{6,10}|PROSPERO\s*CRD\d{8,14})\b/gi) ?? [])];
  const qualitySignals = {
    randomized: /randomiz|randomis|随机分组|随机分配|随机对照/i.test(allText),
    blinded: /double-?blind|single-?blind|masked|双盲|单盲|设盲/i.test(allText),
    multicenter: /multicent|multi-cent|多中心/i.test(allText),
    trialRegistrations: registrations,
    ethicsMentioned: /ethics\s+committee|institutional\s+review\s+board|\bIRB\b|informed\s+consent|伦理委员会|伦理审批|知情同意/i.test(allText),
    limitationsDisclosed: /limitation|局限性|不足之处|偏倚/i.test(allText),
  };

  const pico = {
    population: [] as string[],
    intervention: [] as string[],
    comparator: [] as string[],
    outcome: [] as string[],
  };
  const theoreticalPoints: TheoreticalPoint[] = [];
  const researchFocusPoints: ResearchFocusPoint[] = [];
  const extractedStatistics: string[] = [];

  const statRegex = /(?:[pP]\s*[<=>≤≥]\s*0?\.\d+|\b(?:HR|OR|RR|aOR|aHR|SMD|MD|AUC)\s*[=:：]?\s*\d+(?:\.\d+)?|95%\s*CI\s*[:：]?\s*[\[(]?\s*\d+(?:\.\d+)?\s*[-–~,至]\s*\d+(?:\.\d+)?|\b[nN]\s*=\s*\d+)/g;

  for (const [secName, secText] of Object.entries(sections)) {
    if (!secText) continue;
    const sentences = splitSentences(secText);
    for (const s of sentences) {
      // PICO extraction
      if (/纳入|患者|受试者|队列|participants?|patients?\s+with|enrolled|eligible/i.test(s)) {
        pico.population.push(s);
      }
      if (/干预|治疗组|试验组|给药|联合方案|administered|received|treated\s+with|intervention/i.test(s)) {
        pico.intervention.push(s);
      }
      if (/对照组|安慰剂|标准治疗|常规治疗|placebo|control\s+group|standard\s+of\s+care|usual\s+care|compared\s+with/i.test(s)) {
        pico.comparator.push(s);
      }
      if (/主要终点|次要终点|结局|达标率|生存率|死亡率|primary\s+endpoint|primary\s+outcome|secondary\s+outcome|incidence\s+of|mortality/i.test(s)) {
        pico.outcome.push(s);
      }

      // Theoretical points (hypothesis, mechanism, pathway/target, clinical rationale)
      if (/假设|假说|hypothesi[sz]|theoretical|理论框架|理论基础/i.test(s)) {
        theoreticalPoints.push({ category: 'hypothesis', section: secName, excerpt: s });
      }
      if (/通路|靶点|受体|信号|基因|表达|抑制|激活|pathway|signaling|receptor|target|axis|upregulat|downregulat|biomarker|inflammasome|cytokine|activation|suppression/i.test(s)) {
        theoreticalPoints.push({ category: 'pathway-target', section: secName, excerpt: s });
      } else if (/机制|病理生理|通过.*调节|介导|mechanism|mechanistic|pathophysiology|mediated\s+by|modulat/i.test(s)) {
        theoreticalPoints.push({ category: 'mechanism', section: secName, excerpt: s });
      }
      if ((secName === 'introduction' || secName === 'discussion') && /临床意义|转化|指南|clinical\s+translation|clinical\s+implication|rationale|guideline/i.test(s)) {
        theoreticalPoints.push({ category: 'clinical-rationale', section: secName, excerpt: s });
      }

      // Research focus points (objective, endpoint, statistical finding, innovation, limitation)
      if (/目的|旨在|探讨|评估.*疗效|to\s+evaluate|to\s+investigate|we\s+aimed\s+to|objective\s+of/i.test(s)) {
        researchFocusPoints.push({ category: 'primary-objective', section: secName, excerpt: s });
      }
      if (/主要终点|主要结局|primary\s+endpoint|primary\s+outcome/i.test(s)) {
        researchFocusPoints.push({ category: 'primary-endpoint', section: secName, excerpt: s });
      }
      if (/首次|创新|新策略|novel|first\s+to\s+demonstrate|breakthrough/i.test(s)) {
        researchFocusPoints.push({ category: 'innovation', section: secName, excerpt: s });
      }
      if (/局限|不足|样本量较?小|单中心|偏倚|混杂|limitation|small\s+sample|single-?center|confound|bias/i.test(s)) {
        researchFocusPoints.push({ category: 'limitation', section: secName, excerpt: s });
      }

      const statMatches = s.match(statRegex);
      if (statMatches && statMatches.length > 0) {
        for (const m of statMatches) extractedStatistics.push(m.trim());
        if (secName === 'results' || secName === 'abstract' || secName === 'conclusion') {
          researchFocusPoints.push({ category: 'statistical-finding', section: secName, excerpt: s });
        }
      }
    }
  }

  const criticalAppraisalChecklist = [
    `研究设计识别：${detectedDesign}`,
    `随机与盲法：${qualitySignals.randomized ? '提及随机化' : '未见明确随机化说明'}；${qualitySignals.blinded ? '提及盲法' : '未见明确盲法说明'}`,
    `多中心与注册：${qualitySignals.multicenter ? '多中心研究' : '未提及多中心'}；注册号：${qualitySignals.trialRegistrations.length ? qualitySignals.trialRegistrations.join('、') : '未检出'}`,
    `伦理与局限性披露：${qualitySignals.ethicsMentioned ? '已提及伦理/知情同意' : '未见伦理声明'}；${qualitySignals.limitationsDisclosed ? '已披露研究局限性' : '未见局限性讨论'}`,
  ];

  const biasRiskProfile: BiasRiskProfile = {
    randomization: qualitySignals.randomized || /allocation\s+concealment|分配隐藏|随机数字表|分层随机/i.test(allText) ? 'low-risk-signal' : 'not-reported',
    blinding: qualitySignals.blinded ? 'low-risk-signal' : 'not-reported',
    attritionAndItt: /intention-?to-?treat|\bITT\b|意向性分析|失访率|敏感性分析/i.test(allText) ? 'low-risk-signal' : 'not-reported',
    confoundingControl: /multivariate|multivariable|propensity\s+score|\bPSM\b|cox\s+regression|logistic\s+regression|多因素回归|倾向性评分|混杂因素校正/i.test(allText) ? 'low-risk-signal' : 'not-reported',
    sampleSizeMentions: uniqueTop(allText.match(/(?:\b[nN]\s*=\s*\d+|纳入\s*\d+\s*例|样本量[为共约]?\s*\d+)/g) ?? [], 6),
    followUpMentions: uniqueTop(
      allText.match(/(?:随访\s*\d+(?:\.\d+)?\s*(?:天|周|个?月|年)|\d+(?:\.\d+)?-?(?:day|week|month|year)s?\s+follow-?up|followed(?:\s+up)?\s+for\s+\d+(?:\.\d+)?\s*(?:days?|weeks?|months?|years?)|follow-?up\s+of\s+\d+(?:\.\d+)?\s*(?:days?|weeks?|months?|years?))/gi) ?? [],
      6,
    ),
  };

  const theoreticalLogicChain: TheoreticalLogicChain = {
    backgroundGap: uniqueTop(
      splitSentences(`${sections.introduction}\n${sections.abstract}`).filter((s) => /尚不清楚|缺乏|争议|有限|未知|remains?\s+(?:unclear|unknown|poorly\s+understood)|poorly\s+understood|limited\s+evidence|unmet\s+need|controversial|knowledge\s+gap/i.test(s)),
      3,
    ),
    coreHypothesis: uniqueTop(theoreticalPoints.filter((p) => p.category === 'hypothesis').map((p) => p.excerpt), 4),
    mechanismAndTargets: uniqueTop(theoreticalPoints.filter((p) => p.category === 'mechanism' || p.category === 'pathway-target').map((p) => p.excerpt), 5),
    evidenceVerification: uniqueTop(researchFocusPoints.filter((p) => p.category === 'statistical-finding' || p.category === 'primary-endpoint').map((p) => p.excerpt), 4),
    clinicalTranslation: uniqueTop(
      [
        ...theoreticalPoints.filter((p) => p.category === 'clinical-rationale').map((p) => p.excerpt),
        ...splitSentences(`${sections.discussion}\n${sections.conclusion}`).filter((s) => /临床意义|临床转化|转化|指南|clinical\s+translation|clinical\s+implication|guideline|secondary\s+prevention/i.test(s)),
        ...splitSentences(sections.conclusion).slice(0, 2),
      ],
      4,
    ),
  };

  const statisticalInsights: StatisticalEffectInsight[] = [];
  const effectCiRegex = /\b(HR|OR|RR)\s*[=:：]?\s*(\d+(?:\.\d+)?)(?:[^.;。\n]{0,30}?95%\s*CI\s*[:：]?\s*[\[(]?\s*(\d+(?:\.\d+)?)\s*[-–~,至]\s*(\d+(?:\.\d+)?))?/gi;
  let match: RegExpExecArray | null;
  while ((match = effectCiRegex.exec(allText)) !== null) {
    const measure = match[1].toUpperCase() as 'HR' | 'OR' | 'RR';
    const estimate = Number(match[2]);
    if (!Number.isFinite(estimate) || estimate <= 0) continue;
    const lo = match[3] ? Number(match[3]) : undefined;
    const hi = match[4] ? Number(match[4]) : undefined;
    const ci95: [number, number] | undefined = lo !== undefined && hi !== undefined && Number.isFinite(lo) && Number.isFinite(hi) ? [lo, hi] : undefined;
    const statisticallySignificant = ci95 ? (ci95[0] > 1 || ci95[1] < 1) : undefined;
    const directionHint = estimate < 1
      ? (statisticallySignificant === true
        ? '风险降低（95% CI 未跨越 1.0，具统计学意义）'
        : statisticallySignificant === false
          ? '点估计提示风险降低趋势（95% CI 跨越 1.0，未达统计学意义）'
          : '点估计提示风险降低趋势')
      : estimate > 1
        ? (statisticallySignificant === true
          ? '风险升高（95% CI 未跨越 1.0，具统计学意义）'
          : statisticallySignificant === false
            ? '点估计提示风险升高趋势（95% CI 跨越 1.0，未达统计学意义）'
            : '点估计提示风险升高趋势')
        : '无明显方向差异（点估计 = 1）';
    statisticalInsights.push({ raw: match[0].trim(), measure, estimate, ...(ci95 ? { ci95 } : {}), ...(statisticallySignificant !== undefined ? { statisticallySignificant } : {}), directionHint });
    if (statisticalInsights.length >= 12) break;
  }

  return {
    title,
    detectedDesign,
    qualitySignals,
    biasRiskProfile,
    pico: {
      population: uniqueTop(pico.population, 4),
      intervention: uniqueTop(pico.intervention, 4),
      comparator: uniqueTop(pico.comparator, 4),
      outcome: uniqueTop(pico.outcome, 4),
    },
    theoreticalLogicChain,
    theoreticalPoints: theoreticalPoints.slice(0, 12),
    researchFocusPoints: researchFocusPoints.slice(0, 16),
    extractedStatistics: uniqueTop(extractedStatistics, 24),
    statisticalInsights,
    criticalAppraisalChecklist,
  };
}
