import { auditPatentClaimSet, type ClaimDraftInput, type ClaimQualityAuditResult } from './claimQualityAudit';
import type { IpQaIssue } from './types';

export type IpFilingType =
  | 'invention'
  | 'utility-model'
  | 'design'
  | 'plant-variety'
  | 'ic-layout'
  | 'trademark'
  | 'copyright';

export interface IpPartyInfo {
  name: string;
  idNumber?: string;
  nationality?: string;
  address?: string;
  contact?: string;
}

export interface IpInnovationPoint {
  id?: string;
  title: string;
  description: string;
  /** 'structure' | 'method' | 'composition' | 'system' | 'design-feature' | 'biological' | 'layout' */
  category?: string;
  /** Defensive tier for patent claims: essential (independent) -> structural-detail -> parameter-range -> synergy */
  layer?: 'essential' | 'structural-detail' | 'parameter-range' | 'synergy';
  isCore?: boolean;
  dependsOnIndex?: number[];
  technicalEffect?: string;
}

export interface IpFilingDraftInput {
  filingType: IpFilingType;
  title: string;
  applicant?: IpPartyInfo;
  inventorsOrCreators?: string[];
  agentInfo?: string;
  technicalField?: string;
  backgroundSummary?: string;
  /** Shared essential features with closest prior art (Rule 21 preamble of independent claim) */
  priorArtSharedFeatures?: string[];
  /** Whether to generate multi-subject portfolio (method + apparatus + electronic device + storage medium) for invention patents */
  includeMultiSubjectPortfolio?: boolean;
  problemToSolve?: string;
  innovationPoints?: IpInnovationPoint[];
  drawingsList?: string[];
  embodimentNotes?: string;
  /** Design-specific */
  designUse?: string;
  designMainView?: string;
  designClaimColor?: boolean;
  /** Plant-variety-specific */
  plantSpeciesCn?: string;
  plantSpeciesLatin?: string;
  plantBreedingMethod?: string;
  plantParentage?: string;
  plantReferenceVariety?: string;
  plantDusDifferences?: Array<{ trait: string; referenceState: string; candidateState: string }>;
  /** IC-layout-specific */
  icCompletedAt?: string;
  icFirstCommercialUseAt?: string;
  icProcessNode?: string;
  icFunctionSummary?: string;
  /** Trademark-specific */
  trademarkType?: 'ordinary' | 'collective' | 'certification';
  trademarkSignText?: string;
  trademarkSignDescription?: string;
  trademarkClasses?: Array<{ classNumber: number; goodsOrServices: string[] }>;
  /** Copyright-specific */
  copyrightKind?: 'general-work' | 'software';
  workCategory?: string;
  softwareVersion?: string;
  softwareHardwareEnv?: string;
  softwareDevTools?: string;
  workCompletedAt?: string;
  workFirstPublishedAt?: string;
  workFirstPublishedPlace?: string;
  rightsAcquisition?: 'original' | 'assigned' | 'inherited';
  sourceMaterials?: string[];
}

export interface GeneratedClaimItem extends ClaimDraftInput {
  claimNumber: number;
  kind: 'independent' | 'dependent';
  dependsOn: number[];
  text: string;
}

export interface IpFilingDraftResult {
  schemaVersion: 1;
  filingType: IpFilingType;
  filingTypeLabel: string;
  title: string;
  claimsApplicable: boolean;
  applicationDocument: string;
  claimsDocument?: string;
  claims: GeneratedClaimItem[];
  claimQualityAudit?: ClaimQualityAuditResult;
  specificationOrBrief: string;
  combinedMarkdown: string;
  checklist: string[];
  missingFields: string[];
  qaIssues: IpQaIssue[];
  disclaimer: string;
}

export const IP_FILING_DISCLAIMER = '本申请书与权利要求书草稿依据用户提供材料与创新发明点生成，仅供申请人及专利/商标/版权代理师审阅、修改与补充，不构成正式法律意见或官方授权保证。';

const TYPE_LABELS: Record<IpFilingType, string> = {
  invention: '发明专利',
  'utility-model': '实用新型专利',
  design: '外观设计专利',
  'plant-variety': '植物新品种权',
  'ic-layout': '集成电路布图设计专有权',
  trademark: '商标注册',
  copyright: '著作权登记',
};

const METHOD_HINT_RE = /方法|步骤|算法|流程|软件程序|控制逻辑|数据处理|计算模型/u;

function fieldOrPlaceholder(value: string | undefined, label: string, missing: string[]): string {
  const trimmed = value?.trim();
  if (trimmed) return trimmed;
  missing.push(label);
  return `【待补充：${label}】`;
}

function partyBlock(applicant: IpPartyInfo | undefined, missing: string[]): string[] {
  return [
    `- **申请人名称**：${fieldOrPlaceholder(applicant?.name, '申请人名称', missing)}`,
    `- **证件/统一社会信用代码**：${fieldOrPlaceholder(applicant?.idNumber, '申请人证件号或信用代码', missing)}`,
    `- **国籍/注册地**：${applicant?.nationality?.trim() || '中国'}`,
    `- **联系地址**：${fieldOrPlaceholder(applicant?.address, '申请人联系地址', missing)}`,
    `- **联系人及电话**：${fieldOrPlaceholder(applicant?.contact, '联系人及电话', missing)}`,
  ];
}

function buildPatentClaims(
  filingType: 'invention' | 'utility-model',
  title: string,
  points: readonly IpInnovationPoint[],
  priorArtSharedFeatures: readonly string[],
  includeMultiSubjectPortfolio: boolean,
  qaIssues: IpQaIssue[],
): GeneratedClaimItem[] {
  const normalized = points.length > 0
    ? points
    : [{ title: '核心技术方案', description: '【待补充：请提供具体技术特征与连接/步骤关系】', isCore: true, layer: 'essential' as const }];

  const corePoints = normalized.filter((p) => p.isCore || p.layer === 'essential');
  const effectiveCore = corePoints.length > 0 ? corePoints : [normalized[0]];
  const dependentPoints = normalized.filter((p) => !effectiveCore.includes(p));

  // Sort dependent points by defensive tier: structural-detail -> parameter-range -> synergy
  const tierOrder: Record<string, number> = { 'structural-detail': 1, 'parameter-range': 2, synergy: 3 };
  const sortedDependents = [...dependentPoints].sort((a, b) => (tierOrder[a.layer ?? ''] ?? 2) - (tierOrder[b.layer ?? ''] ?? 2));

  const claims: GeneratedClaimItem[] = [];
  const coreText = effectiveCore.map((p) => `${p.title}，${p.description}`).join('；');

  if (filingType === 'utility-model') {
    for (const point of normalized) {
      if (point.category === 'method' || METHOD_HINT_RE.test(`${point.title} ${point.description}`)) {
        qaIssues.push({
          id: `um-subject-matter:${point.title}`,
          code: 'UTILITY_MODEL_METHOD_RISK',
          severity: 'warning',
          message: `创新点「${point.title}」包含方法/算法/流程类描述；实用新型仅保护产品的形状、构造或其结合，建议改写为硬件结构特征（如壳体、传感器、控制电路板及其连接关系）或改申请发明专利。`,
        });
      }
    }
  }

  const bareTitle = title.replace(/^一种/u, '').trim() || title;
  const preambleText = priorArtSharedFeatures.filter((s) => s.trim()).join('；');
  const isMethodPrimary = filingType === 'invention' && (effectiveCore.every((p) => p.category === 'method') || /方法$/u.test(bareTitle));

  // Claim 1: Rule 21 Two-part Independent Claim (前序部分 + 其特征在于 + 特征部分)
  const claim1Text = preambleText
    ? `1. 一种${bareTitle}，包括${preambleText}，其特征在于，还包括：${coreText}。`
    : `1. 一种${bareTitle}，其特征在于，包括：${coreText}。`;

  claims.push({
    claimNumber: 1,
    kind: 'independent',
    subjectMatter: isMethodPrimary ? 'method' : 'product',
    dependsOn: [],
    preamble: preambleText || undefined,
    characterizingPart: coreText,
    text: claim1Text,
  });

  // Tiered Dependent Claims (逐层退守防线)
  sortedDependents.forEach((point, idx) => {
    const claimNumber = idx + 2;
    const rawDeps = (point.dependsOnIndex ?? [1]).filter((n) => Number.isInteger(n) && n >= 1 && n < claimNumber);
    const deps = rawDeps.length > 0 ? [...new Set(rawDeps)].sort((a, b) => a - b) : [1];

    // Enforce Rule 22: no multiple-dependent-on-multiple
    const parentIsMulti = deps.length > 1 && deps.some((parentNum) => {
      const parent = claims.find((c) => c.claimNumber === parentNum);
      return (parent?.dependsOn.length ?? 0) > 1;
    });
    if (parentIsMulti) {
      qaIssues.push({
        id: `claim-multi-on-multi:${claimNumber}`,
        code: 'MULTIPLE_DEPENDENT_ON_MULTIPLE',
        severity: 'warning',
        message: `权利要求 ${claimNumber} 引用了多项从属权利要求，存在违反专利法实施细则第22条风险，已自动调整为引用权利要求 1。`,
      });
    }

    const safeDeps = parentIsMulti ? [1] : deps;
    const depPhrase = safeDeps.length === 1
      ? `根据权利要求${safeDeps[0]}所述的${bareTitle}`
      : `根据权利要求${safeDeps.join('或')}中任一项所述的${bareTitle}`;

    claims.push({
      claimNumber,
      kind: 'dependent',
      subjectMatter: isMethodPrimary ? 'method' : 'product',
      dependsOn: safeDeps,
      characterizingPart: `${point.title}：${point.description}`,
      text: `${claimNumber}. ${depPhrase}，其特征在于，${point.title}，${point.description}。`,
    });
  });

  // Multi-subject portfolio for invention patents (方法 + 装置 + 电子设备 + 存储介质 立体保护布局)
  if (filingType === 'invention' && includeMultiSubjectPortfolio) {
    const methodPoints = normalized.filter((p) => p.category === 'method');
    const primaryCount = claims.length;
    if (isMethodPrimary || methodPoints.length > 0) {
      let methodRangeStart = 1;
      let methodRangeEnd = primaryCount;

      if (!isMethodPrimary && methodPoints.length > 0) {
        const methodClaimNum = claims.length + 1;
        methodRangeStart = methodClaimNum;
        methodRangeEnd = methodClaimNum;
        claims.push({
          claimNumber: methodClaimNum,
          kind: 'independent',
          subjectMatter: 'method',
          dependsOn: [],
          characterizingPart: methodPoints.map((p) => `${p.title}：${p.description}`).join('；'),
          text: `${methodClaimNum}. 一种应用于权利要求1所述${bareTitle}的工作方法，其特征在于，包括步骤：${methodPoints.map((p) => `${p.title}，${p.description}`).join('；')}。`,
        });
      }

      const rangeRef = methodRangeStart === methodRangeEnd
        ? `权利要求${methodRangeStart}`
        : `权利要求${methodRangeStart}至${methodRangeEnd}中任一项`;

      if (isMethodPrimary) {
        const apparatusNum = claims.length + 1;
        claims.push({
          claimNumber: apparatusNum,
          kind: 'independent',
          subjectMatter: 'system',
          dependsOn: [],
          text: `${apparatusNum}. 一种${bareTitle.replace(/方法$/u, '')}装置，其特征在于，包括与${rangeRef}所述方法各步骤一一对应的功能处理模块，用于执行${rangeRef}所述的方法。`,
        });
      }

      const deviceNum = claims.length + 1;
      claims.push({
        claimNumber: deviceNum,
        kind: 'independent',
        subjectMatter: 'device',
        dependsOn: [],
        text: `${deviceNum}. 一种电子设备，包括存储器和处理器，其特征在于，所述存储器存储有可在处理器上运行的计算机程序，所述处理器执行所述计算机程序时实现${rangeRef}所述的方法。`,
      });

      const mediumNum = claims.length + 1;
      claims.push({
        claimNumber: mediumNum,
        kind: 'independent',
        subjectMatter: 'medium',
        dependsOn: [],
        text: `${mediumNum}. 一种计算机可读存储介质，其特征在于，其上存储有计算机程序，所述计算机程序被处理器执行时实现${rangeRef}所述的方法。`,
      });
    }
  }

  return claims;
}

function renderPatentDraft(input: IpFilingDraftInput, missing: string[], qaIssues: IpQaIssue[]): IpFilingDraftResult {
  const filingType = input.filingType as 'invention' | 'utility-model';
  const label = TYPE_LABELS[filingType];
  const points = input.innovationPoints ?? [];
  if (points.length === 0) {
    missing.push('创新发明点列表（innovationPoints）');
    qaIssues.push({
      id: 'patent:no-points',
      code: 'INNOVATION_POINTS_MISSING',
      severity: 'warning',
      message: '未提供具体创新发明点，已生成占位框架，请补充核心技术特征。',
    });
  }

  const claims = buildPatentClaims(
    filingType,
    input.title,
    points,
    input.priorArtSharedFeatures ?? [],
    input.includeMultiSubjectPortfolio !== false,
    qaIssues,
  );
  const claimQualityAudit = auditPatentClaimSet(filingType, claims);
  qaIssues.push(...claimQualityAudit.qaIssues);
  const inventors = input.inventorsOrCreators?.filter((s) => s.trim()) ?? [];

  const applicationDocument = [
    `# ${label}请求书（草稿）`,
    '',
    '## 一、发明创造名称',
    `- **名称**：${input.title}`,
    '',
    '## 二、申请人信息',
    ...partyBlock(input.applicant, missing),
    '',
    '## 三、发明人信息',
    `- **发明人**：${inventors.length ? inventors.join('、') : fieldOrPlaceholder(undefined, '发明人姓名', missing)}`,
    '',
    '## 四、代理与审查声明',
    `- **专利代理机构**：${input.agentInfo?.trim() || '自行办理 / 【待补充：代理机构名称及代码】'}`,
    ...(filingType === 'invention'
      ? ['- **实质审查请求**：建议在申请同时或自申请日起 3 年内提出实质审查请求', '- **提前公布声明**：【待确认：是否请求提前公布】']
      : ['- **客体确认**：仅就产品形状、构造或其结合提出实用新型保护请求']),
  ].join('\n');

  const claimsDocument = [
    `# 权利要求书（${label}）`,
    '',
    ...claims.map((c) => `${c.text}\n`),
  ].join('\n');

  const effects = points
    .filter((p) => p.technicalEffect?.trim())
    .map((p, i) => `${i + 1}. 针对「${p.title}」：${p.technicalEffect!.trim()}`);

  const specificationOrBrief = [
    `# 说明书（${label}）`,
    '',
    '## 技术领域',
    input.technicalField?.trim() || `本发明创造涉及【待补充：所属技术领域】，具体涉及一种${input.title}。`,
    '',
    '## 背景技术',
    input.backgroundSummary?.trim() || '【待补充：现有技术方案及存在的具体缺陷】',
    '',
    '## 发明内容',
    `### 要解决的技术问题`,
    input.problemToSolve?.trim() || '【待补充：针对上述现有技术不足，本发明创造旨在解决的技术问题】',
    '',
    '### 技术方案',
    ...points.map((p, i) => `${i + 1}. **${p.title}**：${p.description}`),
    '',
    '### 有益效果',
    ...(effects.length ? effects : ['【待补充：结合各技术特征说明相对于现有技术的有益技术效果】']),
    '',
    '## 附图说明',
    ...(input.drawingsList?.length
      ? input.drawingsList.map((d, i) => `- 图${i + 1}：${d}`)
      : ['- 【待补充：各附图名称及附图标记说明】']),
    '',
    '## 具体实施方式',
    input.embodimentNotes?.trim() || '【待补充：结合附图详细描述至少一个完整可实施的具体实施例】',
    '',
    '## 说明书摘要',
    `本申请公开了一种${input.title}，包括${points.map((p) => p.title).join('、') || '核心技术方案'}，能够有效解决${input.problemToSolve?.trim() || '现有技术问题'}。`,
  ].join('\n');

  const checklist = [
    `${label}请求书`,
    '权利要求书（独立权利要求 + 从属权利要求）',
    '说明书及说明书摘要',
    filingType === 'utility-model' ? '说明书附图（实用新型必须提交）及摘要附图' : '说明书附图（如有）及摘要附图',
    '费用减缴请求书及证明（如适用）',
    '专利代理委托书（如委托代理机构）',
  ];

  const auditReportLines = [
    '## 权利要求书代理师级质检摘要',
    `- **法条合规状态**：${claimQualityAudit.passed ? '无阻断性法条错误' : `发现 ${claimQualityAudit.errorCount} 项阻断性错误`}（提示/警告 ${claimQualityAudit.warningCount} 项）`,
    ...(claimQualityAudit.findings.length
      ? claimQualityAudit.findings.map((f) => `- [权利要求 ${f.claimNumber} · ${f.rule} · ${f.severity}] ${f.message}（修改建议：${f.suggestion}）`)
      : ['- 未检出专利法第26条第4款模糊用语、细则第21条划界缺陷、细则第22条多引多、引用基础缺失或客体违规问题。']),
  ];

  const combinedMarkdown = [
    `> **免责声明**：${IP_FILING_DISCLAIMER}`,
    '',
    applicationDocument,
    '',
    '---',
    '',
    claimsDocument,
    '',
    ...auditReportLines,
    '',
    '---',
    '',
    specificationOrBrief,
  ].join('\n');

  return {
    schemaVersion: 1,
    filingType,
    filingTypeLabel: label,
    title: input.title,
    claimsApplicable: true,
    applicationDocument,
    claimsDocument,
    claims,
    claimQualityAudit,
    specificationOrBrief,
    combinedMarkdown,
    checklist,
    missingFields: [...new Set(missing)],
    qaIssues,
    disclaimer: IP_FILING_DISCLAIMER,
  };
}

function renderDesignDraft(input: IpFilingDraftInput, missing: string[], qaIssues: IpQaIssue[]): IpFilingDraftResult {
  const creators = input.inventorsOrCreators?.filter((s) => s.trim()) ?? [];
  const points = input.innovationPoints ?? [];
  const views = input.drawingsList?.length
    ? input.drawingsList
    : ['主视图', '后视图', '左视图', '右视图', '俯视图', '仰视图', '立体图'];

  const applicationDocument = [
    '# 外观设计专利请求书（草稿）',
    '',
    '> 注：外观设计专利不适用权利要求书，保护范围以表示在图片或者照片中的该产品的外观设计为准，简要说明用于解释图片或者照片。',
    '',
    '## 一、使用外观设计的产品名称',
    `- **产品名称**：${input.title}`,
    '',
    '## 二、申请人与设计人',
    ...partyBlock(input.applicant, missing),
    `- **设计人**：${creators.length ? creators.join('、') : fieldOrPlaceholder(undefined, '设计人姓名', missing)}`,
  ].join('\n');

  const specificationOrBrief = [
    '# 外观设计简要说明',
    '',
    `1. **本外观设计产品的名称**：${input.title}。`,
    `2. **本外观设计产品的用途**：${fieldOrPlaceholder(input.designUse, '外观设计产品用途', missing)}。`,
    `3. **本外观设计产品的设计要点**：${points.length ? points.map((p) => `${p.title}（${p.description}）`).join('；') : fieldOrPlaceholder(undefined, '设计要点（形状/图案/色彩结合）', missing)}。`,
    `4. **最能表明设计要点的图片或照片**：${input.designMainView?.trim() || '立体图（【待核对】）'}。`,
    `5. **色彩保护声明**：${input.designClaimColor ? '请求保护色彩。' : '未单独声明请求保护色彩（如需保护请勾选）。'}`,
    '',
    '## 视图清单核查',
    ...views.map((v, i) => `- 视图 ${i + 1}：${v}`),
  ].join('\n');

  const checklist = [
    '外观设计专利请求书',
    '外观设计图片或照片（六面正投影视图 + 立体图/使用状态参考图，尺寸 3cm×8cm 至 15cm×22cm）',
    '外观设计简要说明',
    '专利代理委托书（如委托代理机构）',
  ];

  return {
    schemaVersion: 1,
    filingType: 'design',
    filingTypeLabel: TYPE_LABELS.design,
    title: input.title,
    claimsApplicable: false,
    applicationDocument,
    claims: [],
    specificationOrBrief,
    combinedMarkdown: `> **免责声明**：${IP_FILING_DISCLAIMER}\n\n${applicationDocument}\n\n---\n\n${specificationOrBrief}`,
    checklist,
    missingFields: [...new Set(missing)],
    qaIssues,
    disclaimer: IP_FILING_DISCLAIMER,
  };
}

function renderPlantVarietyDraft(input: IpFilingDraftInput, missing: string[], qaIssues: IpQaIssue[]): IpFilingDraftResult {
  const breeders = input.inventorsOrCreators?.filter((s) => s.trim()) ?? [];
  const dusRows = input.plantDusDifferences ?? [];
  if (dusRows.length === 0) {
    qaIssues.push({
      id: 'plant:missing-dus',
      code: 'DUS_COMPARISON_MISSING',
      severity: 'warning',
      message: '未提供与近似品种的 DUS（特异性、一致性、稳定性）性状对比数据，请补充至少一项明显区别性状。',
    });
  }

  const applicationDocument = [
    '# 植物新品种权申请书（草稿）',
    '',
    '> 注：植物新品种权不适用专利权利要求书，审查核心为新颖性、特异性（D）、一致性（U）、稳定性（S）及适当命名。',
    '',
    '## 一、品种基本信息',
    `- **申请品种暂定名称**：${input.title}`,
    `- **所属属或者种（中文名）**：${fieldOrPlaceholder(input.plantSpeciesCn, '植物属/种中文名', missing)}`,
    `- **所属属或者种（拉丁学名）**：${fieldOrPlaceholder(input.plantSpeciesLatin, '植物属/种拉丁学名', missing)}`,
    `- **培育人**：${breeders.length ? breeders.join('、') : fieldOrPlaceholder(undefined, '培育人姓名', missing)}`,
    '',
    '## 二、申请人信息',
    ...partyBlock(input.applicant, missing),
  ].join('\n');

  const specificationOrBrief = [
    '# 植物新品种说明书与技术问卷摘要',
    '',
    '## 一、育种过程与亲本系谱',
    `- **育种方法**：${fieldOrPlaceholder(input.plantBreedingMethod, '育种方法（杂交/诱变/选择等）', missing)}`,
    `- **亲本来源及系谱**：${fieldOrPlaceholder(input.plantParentage, '亲本系谱与选育世代', missing)}`,
    '',
    '## 二、特异性、一致性与稳定性（DUS）对比说明',
    `- **对照近似品种**：${fieldOrPlaceholder(input.plantReferenceVariety, '对照近似品种名称', missing)}`,
    '',
    '| 对比性状 | 近似品种表达状态 | 申请品种表达状态 |',
    '|----------|------------------|------------------|',
    ...(dusRows.length
      ? dusRows.map((r) => `| ${r.trait} | ${r.referenceState} | ${r.candidateState} |`)
      : ['| 【待补充：关键形态/生理性状】 | 【待补充】 | 【待补充】 |']),
    '',
    '## 三、主要创新特征与适应区域',
    ...(input.innovationPoints?.length
      ? input.innovationPoints.map((p, i) => `${i + 1}. **${p.title}**：${p.description}`)
      : ['【待补充：品种主要农艺/林艺特征及适宜种植区域】']),
  ].join('\n');

  return {
    schemaVersion: 1,
    filingType: 'plant-variety',
    filingTypeLabel: TYPE_LABELS['plant-variety'],
    title: input.title,
    claimsApplicable: false,
    applicationDocument,
    claims: [],
    specificationOrBrief,
    combinedMarkdown: `> **免责声明**：${IP_FILING_DISCLAIMER}\n\n${applicationDocument}\n\n---\n\n${specificationOrBrief}`,
    checklist: [
      '植物新品种权申请书',
      '植物新品种说明书（含育种过程、系谱、DUS 对比）',
      '对应属/种的官方技术问卷',
      '品种彩色照片（植株、花/果/穗及与近似品种对照图）',
      '按审批机关通知提交繁殖材料用于 DUS 测试',
    ],
    missingFields: [...new Set(missing)],
    qaIssues,
    disclaimer: IP_FILING_DISCLAIMER,
  };
}

function renderIcLayoutDraft(input: IpFilingDraftInput, missing: string[], qaIssues: IpQaIssue[]): IpFilingDraftResult {
  const creators = input.inventorsOrCreators?.filter((s) => s.trim()) ?? [];
  if (input.icFirstCommercialUseAt && input.icCompletedAt && input.icFirstCommercialUseAt < input.icCompletedAt) {
    qaIssues.push({
      id: 'ic:commercial-before-complete',
      code: 'IC_COMMERCIAL_USE_BEFORE_COMPLETION',
      severity: 'error',
      message: `首次商业利用日（${input.icFirstCommercialUseAt}）早于创作完成日（${input.icCompletedAt}），请核对日期。`,
    });
  }

  const applicationDocument = [
    '# 集成电路布图设计登记申请表（草稿）',
    '',
    '> 注：集成电路布图设计专有权不适用权利要求书；须在世界任何地方首次商业利用之日起 **2 年内** 提出登记申请。',
    '',
    '## 一、布图设计基本信息',
    `- **布图设计名称**：${input.title}`,
    `- **创作者**：${creators.length ? creators.join('、') : fieldOrPlaceholder(undefined, '创作者姓名', missing)}`,
    `- **创作完成日**：${fieldOrPlaceholder(input.icCompletedAt, '创作完成日期（YYYY-MM-DD）', missing)}`,
    `- **首次商业利用日**：${input.icFirstCommercialUseAt?.trim() || '尚未商业利用 / 【待核对】'}`,
    '',
    '## 二、申请人信息',
    ...partyBlock(input.applicant, missing),
  ].join('\n');

  const specificationOrBrief = [
    '# 集成电路布图设计简要说明',
    '',
    `- **采用工艺/技术节点**：${fieldOrPlaceholder(input.icProcessNode, '制造工艺与节点（如 CMOS 28nm）', missing)}`,
    `- **集成电路结构与功能**：${fieldOrPlaceholder(input.icFunctionSummary, '芯片结构与主要电子功能说明', missing)}`,
    '',
    '## 独创性设计要点',
    ...(input.innovationPoints?.length
      ? input.innovationPoints.map((p, i) => `${i + 1}. **${p.title}**：${p.description}`)
      : ['【待补充：布图设计的三维配置独创性说明】']),
  ].join('\n');

  return {
    schemaVersion: 1,
    filingType: 'ic-layout',
    filingTypeLabel: TYPE_LABELS['ic-layout'],
    title: input.title,
    claimsApplicable: false,
    applicationDocument,
    claims: [],
    specificationOrBrief,
    combinedMarkdown: `> **免责声明**：${IP_FILING_DISCLAIMER}\n\n${applicationDocument}\n\n---\n\n${specificationOrBrief}`,
    checklist: [
      '集成电路布图设计登记申请表',
      '布图设计复制件或图样（至少放大 20 倍的纸件或 GDSII/OASIS 电子文件）',
      '布图设计简要说明',
      '若已投入商业利用，须提交含有该布图设计的集成电路样品 4 件',
    ],
    missingFields: [...new Set(missing)],
    qaIssues,
    disclaimer: IP_FILING_DISCLAIMER,
  };
}

function renderTrademarkDraft(input: IpFilingDraftInput, missing: string[], qaIssues: IpQaIssue[]): IpFilingDraftResult {
  const classes = input.trademarkClasses ?? [];
  if (classes.length === 0) {
    missing.push('尼斯分类类别及商品/服务项目');
    qaIssues.push({
      id: 'tm:no-classes',
      code: 'TRADEMARK_CLASSES_MISSING',
      severity: 'warning',
      message: '未指定尼斯分类（1-45类）及规范商品/服务项目，请补充后提交。',
    });
  }
  const typeText = input.trademarkType === 'collective' ? '集体商标' : input.trademarkType === 'certification' ? '证明商标' : '普通商标';

  const applicationDocument = [
    '# 商标注册申请书（草稿）',
    '',
    '> 注：商标注册申请不适用专利权利要求书，核心为显著性标志、申请人主体资格及《类似商品和服务区分表》规范项目。',
    '',
    '## 一、申请人信息',
    ...partyBlock(input.applicant, missing),
    '',
    '## 二、商标标志信息',
    `- **商标类型**：${typeText}`,
    `- **商标名称/文字要素**：${input.trademarkSignText?.trim() || input.title}`,
    `- **商标说明（构成要素/设计含义/是否指定颜色）**：${fieldOrPlaceholder(input.trademarkSignDescription, '商标构成要素及含义说明', missing)}`,
  ].join('\n');

  const specificationOrBrief = [
    '# 指定商品/服务项目清单（尼斯分类）',
    '',
    '| 类别 | 规范商品/服务项目 |',
    '|------|-------------------|',
    ...(classes.length
      ? classes.map((c) => `| 第 ${c.classNumber} 类 | ${c.goodsOrServices.join('；')} |`)
      : ['| 【待补充：1-45类】 | 【待补充：按《类似商品和服务区分表》填写，每类默认 10 项】 |']),
  ].join('\n');

  return {
    schemaVersion: 1,
    filingType: 'trademark',
    filingTypeLabel: TYPE_LABELS.trademark,
    title: input.title,
    claimsApplicable: false,
    applicationDocument,
    claims: [],
    specificationOrBrief,
    combinedMarkdown: `> **免责声明**：${IP_FILING_DISCLAIMER}\n\n${applicationDocument}\n\n---\n\n${specificationOrBrief}`,
    checklist: [
      '商标注册申请书',
      '清晰商标图样（JPG，400×400 至 1500×1500 像素；指定颜色须提交彩色图样）',
      '申请人主体资格证明文件（营业执照/身份证复印件）',
      '商标代理委托书（如委托代理机构）',
      '优先权证明文件（如主张优先权）',
    ],
    missingFields: [...new Set(missing)],
    qaIssues,
    disclaimer: IP_FILING_DISCLAIMER,
  };
}

function renderCopyrightDraft(input: IpFilingDraftInput, missing: string[], qaIssues: IpQaIssue[]): IpFilingDraftResult {
  const isSoftware = input.copyrightKind === 'software';
  const creators = input.inventorsOrCreators?.filter((s) => s.trim()) ?? [];
  const acqLabel = input.rightsAcquisition === 'assigned' ? '受让取得' : input.rightsAcquisition === 'inherited' ? '继承取得' : '原始取得';

  const applicationDocument = [
    `# ${isSoftware ? '计算机软件著作权登记申请表' : '作品著作权登记申请表'}（草稿）`,
    '',
    '> 注：著作权自创作完成之日起自动产生，登记不适用专利权利要求书，核心为独创性表达、权属证明与鉴别材料。',
    '',
    '## 一、作品/软件基本信息',
    `- **${isSoftware ? '软件全称' : '作品名称'}**：${input.title}`,
    ...(isSoftware
      ? [`- **版本号**：${input.softwareVersion?.trim() || 'V1.0'}`]
      : [`- **作品类别**：${fieldOrPlaceholder(input.workCategory, '作品类别（文字/美术/摄影/视听/图形等）', missing)}`]),
    `- **创作/开发完成日期**：${fieldOrPlaceholder(input.workCompletedAt, '创作完成日期（YYYY-MM-DD）', missing)}`,
    `- **首次发表状态与日期**：${input.workFirstPublishedAt?.trim() ? `已发表（${input.workFirstPublishedAt}，${input.workFirstPublishedPlace?.trim() || '地点待补充'}）` : '未发表 / 【待确认】'}`,
    `- **作者/开发者**：${creators.length ? creators.join('、') : fieldOrPlaceholder(undefined, '作者/开发者名称', missing)}`,
    `- **权利取得方式**：${acqLabel}`,
    '',
    '## 二、著作权人信息',
    ...partyBlock(input.applicant, missing),
  ].join('\n');

  const specificationOrBrief = isSoftware
    ? [
        '# 软件鉴别材料与技术特点说明',
        '',
        `- **开发硬件与运行环境**：${fieldOrPlaceholder(input.softwareHardwareEnv, '开发/运行硬件及操作系统环境', missing)}`,
        `- **开发工具与编程语言**：${fieldOrPlaceholder(input.softwareDevTools, '编程语言与开发工具', missing)}`,
        '',
        '## 主要功能与技术特点',
        ...(input.innovationPoints?.length
          ? input.innovationPoints.map((p, i) => `${i + 1}. **${p.title}**：${p.description}`)
          : ['【待补充：软件核心功能模块及技术特点】']),
      ].join('\n')
    : [
        '# 作品创作说明书',
        '',
        '## 创作目的、过程与独创性说明',
        ...(input.innovationPoints?.length
          ? input.innovationPoints.map((p, i) => `${i + 1}. **${p.title}**：${p.description}`)
          : ['【待补充：作品创作背景、过程及独创性表达说明】']),
      ].join('\n');

  return {
    schemaVersion: 1,
    filingType: 'copyright',
    filingTypeLabel: TYPE_LABELS.copyright,
    title: input.title,
    claimsApplicable: false,
    applicationDocument,
    claims: [],
    specificationOrBrief,
    combinedMarkdown: `> **免责声明**：${IP_FILING_DISCLAIMER}\n\n${applicationDocument}\n\n---\n\n${specificationOrBrief}`,
    checklist: isSoftware
      ? [
          '计算机软件著作权登记申请表',
          '程序鉴别材料（源程序前 30 页与后 30 页，每页不少于 50 行；不足 60 页提交全部）',
          '文档鉴别材料（用户手册/设计说明书前 30 页与后 30 页）',
          '著作权人身份证明及权属证明（合作/委托开发协议，如适用）',
        ]
      : [
          '作品著作权登记申请表',
          '作品样本（电子件或纸件）',
          '作品说明书（阐述创作目的、过程、独创性）',
          '权利归属证明及申请人身份证明',
        ],
    missingFields: [...new Set(missing)],
    qaIssues,
    disclaimer: IP_FILING_DISCLAIMER,
  };
}

export function generateIpFilingDraft(raw: IpFilingDraftInput): IpFilingDraftResult {
  if (!raw || typeof raw !== 'object') throw new Error('知识产权申请起草输入必须是对象');
  const title = String(raw.title ?? '').trim();
  if (!title) throw new Error('申请名称（title）不能为空');
  if (!(raw.filingType in TYPE_LABELS)) {
    throw new Error(`不支持的知识产权申请类型：${String(raw.filingType)}`);
  }

  const input: IpFilingDraftInput = { ...raw, title };
  const missing: string[] = [];
  const qaIssues: IpQaIssue[] = [];

  switch (input.filingType) {
    case 'invention':
    case 'utility-model':
      return renderPatentDraft(input, missing, qaIssues);
    case 'design':
      return renderDesignDraft(input, missing, qaIssues);
    case 'plant-variety':
      return renderPlantVarietyDraft(input, missing, qaIssues);
    case 'ic-layout':
      return renderIcLayoutDraft(input, missing, qaIssues);
    case 'trademark':
      return renderTrademarkDraft(input, missing, qaIssues);
    case 'copyright':
      return renderCopyrightDraft(input, missing, qaIssues);
  }
}
