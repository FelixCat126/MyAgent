import type { GeneratedClaimItem, IpInnovationPoint } from './ipFilingDraft';
import { extractTechnicalTokens } from './textTokens';

export interface PatentSpecificationEmbodiment {
  title: string;
  description: string;
  parameters?: Array<{ name: string; valueOrRange: string; unit?: string }>;
  effectComparison?: string;
}

export interface PatentSpecificationInput {
  filingType: 'invention' | 'utility-model';
  title: string;
  technicalField: string;
  backgroundSummary: string;
  problemToSolve: string;
  claims: ReadonlyArray<Pick<GeneratedClaimItem, 'claimNumber' | 'kind' | 'text'>>;
  innovationPoints?: ReadonlyArray<IpInnovationPoint>;
  drawings?: ReadonlyArray<{ figureNo: string; description: string }>;
  embodiments?: ReadonlyArray<PatentSpecificationEmbodiment>;
  abstractDraft?: string;
}

export interface ClaimSupportCheckItem {
  claimNumber: number;
  featureExcerpt: string;
  status: 'supported' | 'partial' | 'unsupported';
  matchedTokens: string[];
  missingTokens: string[];
  remediation?: string;
}

export interface SpecificationSupportAudit {
  passed: boolean;
  article26Para4Score: number;
  article26Para3EnablementPassed: boolean;
  abstractCharCount: number;
  abstractRule23Passed: boolean;
  claimSupportItems: ClaimSupportCheckItem[];
  enablementFindings: string[];
}

export interface PatentSpecificationResult {
  schemaVersion: 1;
  filingType: 'invention' | 'utility-model';
  title: string;
  specificationMarkdown: string;
  abstractText: string;
  supportAudit: SpecificationSupportAudit;
  disclaimer: string;
}

function countAbstractChars(text: string): number {
  return text.replace(/\s+/g, '').length;
}

export function generatePatentSpecification(input: PatentSpecificationInput): PatentSpecificationResult {
  const title = String(input.title ?? '').trim();
  if (!title) throw new Error('说明书起草必须提供发明或实用新型名称（title）');
  if (!Array.isArray(input.claims) || input.claims.length === 0) {
    throw new Error('说明书起草与支持度核查必须提供至少 1 项权利要求（claims）');
  }

  const label = input.filingType === 'invention' ? '发明' : '实用新型';
  const drawings = input.drawings && input.drawings.length > 0
    ? input.drawings
    : [{ figureNo: '图1', description: `为本${label}一实施例的整体结构或流程示意图。` }];

  const embodiments: PatentSpecificationEmbodiment[] = input.embodiments && input.embodiments.length > 0
    ? [...input.embodiments]
    : (input.innovationPoints ?? []).map((pt, idx) => ({
      title: `实施例${idx + 1}：${pt.title}`,
      description: `${pt.description}${pt.technicalEffect ? `。通过该技术手段，实现了${pt.technicalEffect}` : ''}。`,
    }));

  if (embodiments.length === 0) {
    embodiments.push({
      title: '实施例1（待补充具体结构/步骤与实验参数）',
      description: `结合附图对本${label}的技术方案进行说明：${input.claims.map((c) => c.text).join(' ')}`,
    });
  }

  const specLines: string[] = [
    `# ${title}（说明书草稿）`,
    '',
    '## 一、技术领域',
    `本${label}涉及${input.technicalField || '【待补充 IPC 对应技术领域】'}，具体涉及${title}。`,
    '',
    '## 二、背景技术',
    input.backgroundSummary || '【待补充现有技术现状及其存在的具体技术缺陷】',
    '',
    `综上所述，现有技术亟需解决如下技术问题：${input.problemToSolve || '【待补充本申请实际解决的技术问题】'}。`,
    '',
    `## 三、${label}内容`,
    `### （一）所要解决的技术问题`,
    input.problemToSolve || '【待补充技术问题】',
    '',
    '### （二）技术方案',
    `为解决上述技术问题，本${label}提供如下技术方案：`,
    ...input.claims.map((c) => `- **对应权利要求 ${c.claimNumber}**：${c.text}`),
    '',
    '### （三）有益效果',
    `与现有技术相比，本${label}具有以下有益效果：`,
  ];

  const effects = (input.innovationPoints ?? [])
    .filter((p) => p.technicalEffect)
    .map((p, i) => `${i + 1}. 针对「${p.title}」，${p.technicalEffect}。`);
  if (effects.length > 0) {
    specLines.push(...effects);
  } else {
    specLines.push(`1. 有效解决了${input.problemToSolve || '背景技术中的缺陷'}，提升了整体技术性能与可靠性（请补充量化对比实验数据）。`);
  }

  specLines.push('', '## 四、附图说明');
  for (const d of drawings) {
    specLines.push(`- **${d.figureNo}**：${d.description}`);
  }

  specLines.push('', '## 五、具体实施方式');
  specLines.push(`下面结合附图和具体实施例对本${label}作进一步详细说明，但本${label}的保护范围不限于以下实施例。`);
  for (const emb of embodiments) {
    specLines.push('', `### ${emb.title}`, emb.description);
    if (emb.parameters && emb.parameters.length > 0) {
      specLines.push('', '**关键参数与取值范围**：');
      for (const p of emb.parameters) {
        specLines.push(`- ${p.name}：${p.valueOrRange}${p.unit ? ` ${p.unit}` : ''}`);
      }
    }
    if (emb.effectComparison) {
      specLines.push('', `**对比例/效果验证**：${emb.effectComparison}`);
    }
  }

  const specificationMarkdown = specLines.join('\n');

  // Build or validate abstract (Rule 23: <= 300 Chinese characters)
  const rawAbstract = (input.abstractDraft ?? '').trim()
    || `本${label}公开了${title}，属于${input.technicalField || '相关技术'}领域。针对${input.problemToSolve || '现有技术缺陷'}，本${label}采用${(input.innovationPoints ?? []).slice(0, 2).map((p) => p.title).join('、') || '核心改进结构与方法'}，实现了${(input.innovationPoints ?? []).find((p) => p.technicalEffect)?.technicalEffect || '显著提升技术性能与稳定性'}的有益效果。`;
  const abstractCharCount = countAbstractChars(rawAbstract);
  const abstractRule23Passed = abstractCharCount > 0 && abstractCharCount <= 300;

  // Article 26(4) Support Audit: check every claim's technical tokens against embodiments text
  const embodimentsCorpus = embodiments
    .map((e) => `${e.title} ${e.description} ${(e.parameters ?? []).map((p) => `${p.name} ${p.valueOrRange}`).join(' ')} ${e.effectComparison ?? ''}`)
    .join('\n');

  const claimSupportItems: ClaimSupportCheckItem[] = [];
  let totalTokens = 0;
  let totalMatched = 0;

  for (const claim of input.claims) {
    const tokens = extractTechnicalTokens(claim.text, 14);
    const matchedTokens: string[] = [];
    const missingTokens: string[] = [];
    for (const tok of tokens) {
      if (embodimentsCorpus.includes(tok)) {
        matchedTokens.push(tok);
      } else {
        missingTokens.push(tok);
      }
    }
    totalTokens += tokens.length;
    totalMatched += matchedTokens.length;
    const ratio = tokens.length === 0 ? 1 : matchedTokens.length / tokens.length;
    const status: ClaimSupportCheckItem['status'] = ratio >= 0.8 ? 'supported' : ratio >= 0.45 ? 'partial' : 'unsupported';
    claimSupportItems.push({
      claimNumber: claim.claimNumber,
      featureExcerpt: claim.text.slice(0, 60) + (claim.text.length > 60 ? '...' : ''),
      status,
      matchedTokens,
      missingTokens,
      ...(status !== 'supported'
        ? { remediation: `《专利法》第26条第4款风险：权利要求 ${claim.claimNumber} 中的特征词【${missingTokens.slice(0, 5).join('、')}】在具体实施方式中缺少对应实施例展开，请补充具体结构/步骤及参数范围。` }
        : {}),
    });
  }

  // Article 26(3) Enablement Audit
  const enablementFindings: string[] = [];
  if (embodiments.every((e) => e.description.length < 30)) {
    enablementFindings.push('《专利法》第26条第3款充分公开预警：具体实施方式描述过短，本领域技术人员可能无法据以实施。');
  }
  if (input.filingType === 'utility-model' && drawings.length === 0) {
    enablementFindings.push('实用新型专利必须提交说明书附图（《专利法实施细则》第17条）。');
  }
  if (!embodiments.some((e) => (e.parameters && e.parameters.length > 0) || /\d+(?:\.\d+)?\s*(?:%|mm|cm|℃|MPa|ms|Hz|kHz|MHz|V|A|W|Ω|kg|g|ml|L|小时|分钟|秒)/i.test(e.description))) {
    enablementFindings.push('建议在具体实施方式中补充具体数值参数、对比例或实验测试数据，以增强充分公开与创造性说服力。');
  }
  if (!abstractRule23Passed) {
    enablementFindings.push(`《专利法实施细则》第23条：说明书摘要当前 ${abstractCharCount} 字，超过 300 字法定上限，请精简。`);
  }

  const article26Para4Score = totalTokens === 0 ? 100 : Math.round((totalMatched / totalTokens) * 100);
  const article26Para3EnablementPassed = !enablementFindings.some((f) => f.includes('充分公开预警') || f.includes('必须提交说明书附图'));
  const passed = claimSupportItems.every((i) => i.status !== 'unsupported') && article26Para3EnablementPassed && abstractRule23Passed;

  return {
    schemaVersion: 1,
    filingType: input.filingType,
    title,
    specificationMarkdown,
    abstractText: rawAbstract,
    supportAudit: {
      passed,
      article26Para4Score,
      article26Para3EnablementPassed,
      abstractCharCount,
      abstractRule23Passed,
      claimSupportItems,
      enablementFindings,
    },
    disclaimer: '本说明书与第26条支持度/充分公开核查报告为辅助撰写草稿，请结合技术交底书与代理师复核意见定稿，不构成官方授权保证。',
  };
}
