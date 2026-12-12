import type { IpQaIssue } from './types';

export interface ClaimDraftInput {
  claimNumber: number;
  kind: 'independent' | 'dependent';
  subjectMatter?: 'product' | 'method' | 'system' | 'device' | 'medium';
  dependsOn: number[];
  preamble?: string;
  characterizingPart?: string;
  text: string;
}

export interface ClaimQualityFinding {
  claimNumber: number;
  rule: 'PATENT_LAW_26_4_CLARITY' | 'RULE_21_TWO_PART_FORM' | 'RULE_22_MULTI_DEP' | 'ANTECEDENT_BASIS' | 'UTILITY_MODEL_SUBJECT' | 'NON_TECHNICAL_EFFECT' | 'THEME_CONSISTENCY';
  severity: 'error' | 'warning' | 'info';
  message: string;
  matchedTerm?: string;
  suggestion: string;
}

export interface ClaimQualityAuditResult {
  passed: boolean;
  errorCount: number;
  warningCount: number;
  findings: ClaimQualityFinding[];
  qaIssues: IpQaIssue[];
}

const VAGUE_TERMS: ReadonlyArray<{ term: string; pattern: RegExp; suggestion: string }> = [
  { term: '大约/约/左右/大致', pattern: /大约|左右|大致|约(?=\d|为)/u, suggestion: '删除模糊副词，改为明确的数值范围（如“10℃至30℃”）或公差范围。' },
  { term: '较佳/优选/最好/例如/等', pattern: /较佳地?|优选地?|最好|例如|等等|诸如此类/u, suggestion: '权利要求中不得使用“优选/例如/等”造成保护范围不确定，请拆分为独立的从属权利要求限定具体方案。' },
  { term: '无基准程度词（高/低/大/小/厚/薄/快/慢）', pattern: /(?:较|很|极|超)(?:高|低|大|小|厚|薄|快|慢|强|弱|长|短)/u, suggestion: '补充明确的参照基准或量化数值区间（如“厚度为0.5mm~2.0mm”）。' },
  { term: '宣传性/纯效果用语', pattern: /显著提高|大幅降低|世界领先|节能环保|极大地|完美解决|最优性能/u, suggestion: '权利要求应限定实现该效果的具体技术特征（结构/连接/步骤），不应以技术效果替代技术特征。' },
];

const UM_FORBIDDEN_PATTERNS: ReadonlyArray<{ label: string; pattern: RegExp; suggestion: string }> = [
  { label: '方法/工艺/步骤', pattern: /一种[^，。]*?(?:方法|工艺|流程)|包括以下步骤|步骤[一二三四五1-9]/u, suggestion: '实用新型不保护方法，请删除方法权利要求或改申请发明专利。' },
  { label: '软件/算法/程序/存储介质', pattern: /计算机可读存储介质|计算机程序|软件模块|算法模型|神经网络训练|数据处理方法/u, suggestion: '实用新型不保护纯软件算法或存储介质，请改写为具体硬件结构连接关系（如传感器、控制电路板、执行器及机械连接）或改申请发明专利。' },
  { label: '无固定形状物质/配方/组合物', pattern: /配方|组合物|水溶液|溶液配比|粉末混合物|气体混合|质量百分比为/u, suggestion: '实用新型仅保护具有确定形状、构造的产品，无固定形状物质或化学配方请改申请发明专利。' },
];

/** Extract noun-like terms introduced in a claim to check "所述XX" antecedent basis. */
function extractSaidReferences(text: string): string[] {
  const matches = text.match(/所述([\u4e00-\u9fffA-Za-z0-9]{2,10}?)(?=[，。；：、的与和及在被向从对由通过包括设具位连])/gu) ?? [];
  return [...new Set(matches.map((m) => m.slice(2).trim()).filter((t) => t.length >= 2))];
}

function extractSubjectTheme(text: string): string | undefined {
  const indep = /^\d+\.\s*一种([^，。；]+?)(?:，|。)/u.exec(text.trim());
  if (indep?.[1]) return indep[1].trim();
  const dep = /^\d+\.\s*根据权利要求[^，。]+?所述的([^，。；]+?)(?:，|。)/u.exec(text.trim());
  if (dep?.[1]) return dep[1].trim();
  return undefined;
}

/**
 * Patent-attorney-grade deterministic claim set audit based on:
 * - Chinese Patent Law Art. 26(4) (clarity & conciseness)
 * - Implementing Regulations Art. 20, 21 (two-part form), Art. 22 (multiple dependent claims)
 * - Examination Guidelines (antecedent basis, utility model subject matter, theme consistency)
 */
export function auditPatentClaimSet(
  filingType: 'invention' | 'utility-model',
  claims: readonly ClaimDraftInput[],
): ClaimQualityAuditResult {
  const findings: ClaimQualityFinding[] = [];
  const byNum = new Map<number, ClaimDraftInput>();
  for (const c of claims) byNum.set(c.claimNumber, c);

  const multiDepNumbers = new Set(claims.filter((c) => c.dependsOn.length > 1).map((c) => c.claimNumber));

  // Collect transitive ancestor text for antecedent basis checks
  const ancestorTextFor = (claim: ClaimDraftInput): string => {
    const visited = new Set<number>();
    const stack = [...claim.dependsOn];
    const parts: string[] = [];
    while (stack.length > 0) {
      const n = stack.pop()!;
      if (visited.has(n)) continue;
      visited.add(n);
      const parent = byNum.get(n);
      if (parent) {
        parts.push(parent.text);
        for (const grand of parent.dependsOn) stack.push(grand);
      }
    }
    return parts.join('\n');
  };

  for (const claim of claims) {
    const text = claim.text.trim();

    // 1. Two-part form check on independent claims (Rule 21)
    if (claim.kind === 'independent' && !/其特征在于/u.test(text)) {
      findings.push({
        claimNumber: claim.claimNumber,
        rule: 'RULE_21_TWO_PART_FORM',
        severity: 'warning',
        message: `独立权利要求 ${claim.claimNumber} 未使用“其特征在于”划界，缺少前序部分与特征部分的区分。`,
        suggestion: '按专利法实施细则第21条，将与最接近现有技术共有的必要技术特征写入前序部分，将区别技术特征写入“其特征在于”之后的特征部分。',
      });
    }

    // 2. Clarity & non-technical terms (Patent Law Art. 26(4))
    for (const rule of VAGUE_TERMS) {
      const m = rule.pattern.exec(text);
      if (m) {
        findings.push({
          claimNumber: claim.claimNumber,
          rule: rule.term.includes('宣传') ? 'NON_TECHNICAL_EFFECT' : 'PATENT_LAW_26_4_CLARITY',
          severity: 'warning',
          matchedTerm: m[0],
          message: `权利要求 ${claim.claimNumber} 包含不规范或模糊用语「${m[0]}」（${rule.term}），可能引发专利法第26条第4款审查意见。`,
          suggestion: rule.suggestion,
        });
      }
    }

    // 3. Multiple dependent on multiple (Rule 22)
    if (claim.kind === 'dependent' && claim.dependsOn.length > 1) {
      const hitsMulti = claim.dependsOn.filter((n) => multiDepNumbers.has(n));
      if (hitsMulti.length > 0) {
        findings.push({
          claimNumber: claim.claimNumber,
          rule: 'RULE_22_MULTI_DEP',
          severity: 'error',
          message: `多项从属权利要求 ${claim.claimNumber} 引用了多项从属权利要求 ${hitsMulti.join('、')}，违反专利法实施细则第22条。`,
          suggestion: '修改引用关系，使多项从属权利要求仅择一引用在先的独立权利要求或单项从属权利要求。',
        });
      }
      if (!/任一项/u.test(text) && !/或/u.test(text)) {
        findings.push({
          claimNumber: claim.claimNumber,
          rule: 'RULE_22_MULTI_DEP',
          severity: 'warning',
          message: `多项从属权利要求 ${claim.claimNumber} 应以择一方式引用（如“权利要求1或2中任一项”）。`,
          suggestion: '将引用语规范为“根据权利要求X或Y中任一项所述的……”。',
        });
      }
    }

    // 4. Subject theme consistency for dependent claims
    if (claim.kind === 'dependent' && claim.dependsOn.length > 0) {
      const parent = byNum.get(claim.dependsOn[0]);
      const parentTheme = parent ? extractSubjectTheme(parent.text) : undefined;
      const currentTheme = extractSubjectTheme(text);
      if (parentTheme && currentTheme && parentTheme !== currentTheme) {
        findings.push({
          claimNumber: claim.claimNumber,
          rule: 'THEME_CONSISTENCY',
          severity: 'warning',
          message: `从属权利要求 ${claim.claimNumber} 主题名称「${currentTheme}」与所引用权利要求 ${parent!.claimNumber} 主题名称「${parentTheme}」不一致。`,
          suggestion: `将权利要求 ${claim.claimNumber} 的主题名称统一为「${parentTheme}」。`,
        });
      }
    }

    // 5. Antecedent basis ("所述XX") check
    const priorContext = ancestorTextFor(claim);
    for (const refTerm of extractSaidReferences(text)) {
      const firstSaidPos = text.indexOf(`所述${refTerm}`);
      const beforeSaid = firstSaidPos >= 0 ? text.slice(0, firstSaidPos) : '';
      const introducedInPrior = priorContext.includes(refTerm);
      const introducedEarlierInSame = beforeSaid.includes(refTerm);
      if (!introducedInPrior && !introducedEarlierInSame) {
        findings.push({
          claimNumber: claim.claimNumber,
          rule: 'ANTECEDENT_BASIS',
          severity: 'warning',
          matchedTerm: `所述${refTerm}`,
          message: `权利要求 ${claim.claimNumber} 中的「所述${refTerm}」在当前权利要求前文及所引用的在先权利要求中未见引入，存在缺乏引用基础（专利法第26条第4款）风险。`,
          suggestion: `请先在独立权利要求或前文中引入「${refTerm}」，或去掉首次出现处的“所述”。`,
        });
      }
    }

    // 6. Utility model subject matter check (Patent Law Art. 2(3))
    if (filingType === 'utility-model') {
      for (const forbidden of UM_FORBIDDEN_PATTERNS) {
        const m = forbidden.pattern.exec(text);
        if (m) {
          findings.push({
            claimNumber: claim.claimNumber,
            rule: 'UTILITY_MODEL_SUBJECT',
            severity: 'error',
            matchedTerm: m[0],
            message: `实用新型权利要求 ${claim.claimNumber} 命中非适格客体特征「${m[0]}」（${forbidden.label}），不符合专利法第2条第3款关于产品形状、构造的规定。`,
            suggestion: forbidden.suggestion,
          });
        }
      }
    }
  }

  const errorCount = findings.filter((f) => f.severity === 'error').length;
  const warningCount = findings.filter((f) => f.severity === 'warning').length;
  const qaIssues: IpQaIssue[] = findings.map((f, idx) => ({
    id: `claim-audit:${f.claimNumber}:${f.rule}:${idx}`,
    code: f.rule,
    severity: f.severity,
    message: `${f.message} 建议：${f.suggestion}`,
  }));

  return {
    passed: errorCount === 0,
    errorCount,
    warningCount,
    findings,
    qaIssues,
  };
}
