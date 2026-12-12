import { auditPatentClaimSet, type ClaimDraftInput, type ClaimQualityAuditResult } from './claimQualityAudit';
import {
  renderCopyrightDraft,
  renderDesignDraft,
  renderIcLayoutDraft,
  renderPlantVarietyDraft,
  renderTrademarkDraft,
} from './ipSpecialFilingRenderers';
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

export const TYPE_LABELS: Record<IpFilingType, string> = {
  invention: '发明专利',
  'utility-model': '实用新型专利',
  design: '外观设计专利',
  'plant-variety': '植物新品种权',
  'ic-layout': '集成电路布图设计专有权',
  trademark: '商标注册',
  copyright: '著作权登记',
};

const METHOD_HINT_RE = /方法|步骤|算法|流程|软件程序|控制逻辑|数据处理|计算模型/u;

export function fieldOrPlaceholder(value: string | undefined, label: string, missing: string[]): string {
  const trimmed = value?.trim();
  if (trimmed) return trimmed;
  missing.push(label);
  return `【待补充：${label}】`;
}

export function partyBlock(applicant: IpPartyInfo | undefined, missing: string[]): string[] {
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
