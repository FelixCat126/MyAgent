export type ProfessionalPackId = 'finance-cn' | 'ip-cn' | 'lawyer-cn' | 'medical-research-cn';

export interface DomainIntentMatch {
  packId: ProfessionalPackId;
  packLabel: string;
  confidence: 'high' | 'medium';
  matchedKeywords: string[];
  suggestedSlashCommand: string;
}

const DOMAIN_RULES: ReadonlyArray<{
  packId: ProfessionalPackId;
  packLabel: string;
  keywords: RegExp[];
  slash: string;
}> = [
  {
    packId: 'ip-cn',
    packLabel: '知识产权全生命周期专家 2.0',
    keywords: [
      /发明专利|实用新型|外观设计|权利要求书|独立权利要求|从属权利要求|其特征在于/i,
      /植物新品种|集成电路布图|软著|著作权登记|商标注册|尼斯分类/i,
      /创造性|三步法|对比文件|审查意见|意见陈述书|第33条|超范围|FTO|等同侵权|捐献原则|规避设计/i,
    ],
    slash: '/专利',
  },
  {
    packId: 'medical-research-cn',
    packLabel: '医学循证与全栈生统专家 2.0',
    keywords: [
      /医学论文|随机对照|RCT|队列研究|PICO|RoB2|CONSORT|STROBE|PRISMA|GRADE/i,
      /Table\s*1|Welch|Mann-Whitney|ANOVA|卡方检验|Spearman|Pearson/i,
      /Kaplan-?Meier|Log-?Rank|生存分析|ROC|AUC|Youden|Logistic\s*回归|Meta\s*分析|Egger|发表偏倚|HR\s*=|95%\s*CI/i,
    ],
    slash: '/论文',
  },
  {
    packId: 'lawyer-cn',
    packLabel: '中国律师全流程专家 2.0',
    keywords: [
      /诉讼时效|除斥期间|保证期间|上诉期|强制执行|民法典|民事诉讼法/i,
      /违约金|LPR|民间借贷|迟延履行|起诉状|类案检索|开庭|代理词|证据三性|诉讼费|保全费/i,
      /劳动仲裁|违法解除|经济补偿|2N|N\+1|代通知金|二倍工资|加班费|合同审查|红线/i,
    ],
    slash: '/合同审查',
  },
  {
    packId: 'finance-cn',
    packLabel: '财税与业财一体化专家 2.0',
    keywords: [
      /企业所得税|汇算清缴|纳税调增|业务招待费|广宣费|研发费用|加计扣除|小微企业/i,
      /增值税|进项税|销项税|留抵退税|加计抵减|附加税|六税两费/i,
      /个人所得税|年终奖|单独计税|金税四期|税负率|视同分红|杜邦分析|NPV|IRR|现金循环周期|期末结账|对账|分录/i,
    ],
    slash: '/汇算',
  },
];

/**
 * Local zero-latency deterministic router that detects which of the 4 official 2.0 packs
 * best matches a user query and suggests the relevant slash command.
 */
export function detectProfessionalDomainIntent(query: string): DomainIntentMatch | null {
  const text = String(query ?? '').trim();
  if (text.length < 4) return null;

  let best: { rule: (typeof DOMAIN_RULES)[number]; hits: string[] } | null = null;
  for (const rule of DOMAIN_RULES) {
    const hits: string[] = [];
    for (const re of rule.keywords) {
      const m = text.match(re);
      if (m) hits.push(m[0]);
    }
    if (hits.length > 0 && (!best || hits.length > best.hits.length)) {
      best = { rule, hits };
    }
  }
  if (!best) return null;
  return {
    packId: best.rule.packId,
    packLabel: best.rule.packLabel,
    confidence: best.hits.length >= 2 ? 'high' : 'medium',
    matchedKeywords: best.hits,
    suggestedSlashCommand: best.rule.slash,
  };
}

/**
 * Infers the highest-value professional workflow when the user drops attachments
 * (CSV/XLSX tables, multiple contracts, patent disclosures, or clinical papers).
 */
export function detectAttachmentDomainHint(
  files: ReadonlyArray<{ name: string }>,
  query = '',
): DomainIntentMatch | null {
  if (!files.length) return null;
  const names = files.map((f) => f.name.toLowerCase()).join(' ');
  const combined = `${names} ${query}`.toLowerCase();
  const docCount = files.filter((f) => /\.(pdf|docx?|txt|md)$/i.test(f.name)).length;

  if (/\.(csv|tsv|xlsx?)$/i.test(names)) {
    if (/survival|cohort|rct|clinical|patient|meta|roc|table1|生存|临床|队列|病例|随访|基因|样本/.test(combined)) {
      return {
        packId: 'medical-research-cn',
        packLabel: '医学循证专家（Table 1 + 生存/ROC/森林图）',
        confidence: 'high',
        matchedKeywords: ['临床数据表'],
        suggestedSlashCommand: '/论文',
      };
    }
    return {
      packId: 'finance-cn',
      packLabel: '财税专家（对账/合并/汇算/栏次映射）',
      confidence: 'high',
      matchedKeywords: ['财务表格附件'],
      suggestedSlashCommand: '/汇算',
    };
  }
  if (/patent|claim|invention|专利|权利要求|交底|外观|商标|著作权|软著|fto|oa/.test(combined)) {
    return {
      packId: 'ip-cn',
      packLabel: '知识产权专家（申请起草/Claim Chart/依赖树）',
      confidence: 'high',
      matchedKeywords: ['知产材料附件'],
      suggestedSlashCommand: '/专利',
    };
  }
  if (docCount >= 2 && /合同|协议|msa|sow|nda|contract|agreement|补充/.test(combined)) {
    return {
      packId: 'lawyer-cn',
      packLabel: '中国律师专家（多合同冲突矩阵 + Word 真修订）',
      confidence: 'high',
      matchedKeywords: [`${docCount} 份合同附件`],
      suggestedSlashCommand: '/合同审查',
    };
  }
  if (/合同|协议|起诉|仲裁|违约|劳动|contract|agreement/.test(combined)) {
    return {
      packId: 'lawyer-cn',
      packLabel: '中国律师专家（双立场 Playbook + Word 真修订）',
      confidence: 'medium',
      matchedKeywords: ['法律文书附件'],
      suggestedSlashCommand: '/合同审查',
    };
  }
  if (/paper|trial|nejm|lancet|jama|nature|pubmed|pmid|论文|循证/.test(combined)) {
    return {
      packId: 'medical-research-cn',
      packLabel: '医学循证专家（五段式解读 + 五规范评分 + 核真）',
      confidence: 'medium',
      matchedKeywords: ['医学论文附件'],
      suggestedSlashCommand: '/论文',
    };
  }
  return null;
}
