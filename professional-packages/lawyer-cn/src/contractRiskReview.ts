export type ContractReviewPartyRole = 'buyer-or-client' | 'seller-or-vendor' | 'neutral';

export interface ContractRiskReviewInput {
  contractTitle: string;
  contractType: 'sales' | 'service-or-tech' | 'lease' | 'equity' | 'employment' | 'general';
  partyRole: ContractReviewPartyRole;
  contractText: string;
}

export interface ContractRiskFinding {
  code: string;
  severity: 'high' | 'medium' | 'low';
  title: string;
  legalBasis: string;
  matchedExcerpt: string;
  riskExplanation: string;
  redlineReplacement: string;
}

export interface ContractRiskReviewResult {
  schemaVersion: 1;
  contractTitle: string;
  partyRole: ContractReviewPartyRole;
  riskScore: number; // 0-100, higher = safer
  highRiskCount: number;
  mediumRiskCount: number;
  findings: ContractRiskFinding[];
  missingEssentialClauses: string[];
  reportMarkdown: string;
  disclaimer: string;
}

export function reviewContractRedlines(input: ContractRiskReviewInput): ContractRiskReviewResult {
  const text = String(input.contractText ?? '').trim();
  if (!text) throw new Error('合同文本 contractText 不能为空');

  const findings: ContractRiskFinding[] = [];
  const sentences = text.split(/(?<=[。！？；\n])/).map((s) => s.trim()).filter(Boolean);
  const findExcerpt = (re: RegExp): string | null => sentences.find((s) => re.test(s)) ?? null;

  // 1. 格式条款排除主要权利/免除重大过失责任（民法典第497、506条）
  const exUnfair = findExcerpt(/最终解释权|概不负责|不承担任何(?:法律)?责任|免除.*(?:故意|重大过失|人身损害)/);
  if (exUnfair) {
    findings.push({
      code: 'ART497_INVALID_EXEMPTION',
      severity: 'high',
      title: '格式免责条款可能无效或存在重大失衡',
      legalBasis: '《民法典》第497条、第506条',
      matchedExcerpt: exUnfair.slice(0, 100),
      riskExplanation: '“最终解释权”“不承担任何责任”或免除故意/重大过失/人身损害责任的条款依法无效。',
      redlineReplacement: '修改建议：明确限定免责仅适用于不可抗力及非因一方故意或重大过失导致的间接损失，并删除“最终解释权”表述。',
    });
  }

  // 2. 仲裁与诉讼并存（“或裁或审”无效，仲裁法司法解释第7条）
  const exArbLit = findExcerpt(/(?:仲裁.*(?:或者|或).*法院|法院.*(?:或者|或).*仲裁|可向.*仲裁.*也可向.*起诉)/);
  if (exArbLit) {
    findings.push({
      code: 'ARB_LIT_CONFLICT',
      severity: 'high',
      title: '“或裁或审”导致仲裁条款无效',
      legalBasis: '《最高法仲裁法司法解释》第7条',
      matchedExcerpt: exArbLit.slice(0, 100),
      riskExplanation: '同时约定可申请仲裁又可向法院起诉的，仲裁协议依法无效，易在争议发生时引发管辖权异议拖延诉讼。',
      redlineReplacement: '修改建议：二选一明确约定——“因本合同引起的争议，由【XX仲裁委员会】按其仲裁规则仲裁”或“由【合同签订地/原告住所地】有管辖权的人民法院诉讼解决”。',
    });
  }

  // 3. 无限连带赔偿 / 赔偿含所有间接与商誉损失
  const exUnlimited = findExcerpt(/赔偿.*(?:一切|全部|所有).*(?:直接及间接|间接损失|预期利润|商誉)|承担无限连带/);
  if (exUnlimited) {
    findings.push({
      code: 'UNLIMITED_LIABILITY_CAP',
      severity: input.partyRole === 'seller-or-vendor' ? 'high' : 'medium',
      title: '缺乏赔偿责任上限（含间接损失/无限责任敞口）',
      legalBasis: '《民法典》第584条（可预见性规则）',
      matchedExcerpt: exUnlimited.slice(0, 100),
      riskExplanation: '未设置责任封顶且纳入间接/预期利润损失，履约方可能面临远超合同总价的巨额索赔。',
      redlineReplacement: '修改建议：增加责任上限条款——“除因一方故意、重大过失或违反保密/知识产权条款外，任何一方累计赔偿责任不超过本合同项下已支付费用总额的100%，且不包含间接损失。”',
    });
  }

  // 4. 委托开发/技术服务未约定知识产权归属（民法典第859条默认归研究开发人）
  if (input.contractType === 'service-or-tech' && !/知识产权.*归(?:甲方|委托方|双方)|著作权.*归(?:甲方|委托方)/.test(text)) {
    findings.push({
      code: 'IP_OWNERSHIP_DEFAULT_TRAP',
      severity: input.partyRole === 'buyer-or-client' ? 'high' : 'medium',
      title: '技术/服务合同未明确约定交付成果知识产权归属',
      legalBasis: '《民法典》第859条、《著作权法》第19条',
      matchedExcerpt: '（全文未检出明确的成果知识产权归属条款）',
      riskExplanation: '未约定归属时，委托开发完成的发明创造专利申请权及委托作品著作权依法默认归受托方享有，委托方付费后可能无法独占权利。',
      redlineReplacement: '修改建议：增补条款——“乙方为履行本合同所创作、开发的全部定制交付成果及其知识产权（含专利申请权、软件著作权等）自产生之日起全部归甲方独占享有。”',
    });
  }

  // 5. 默示验收通过风险（买方/委托方视角的隐藏风险）
  const exDeemedAccept = findExcerpt(/逾期未(?:提出异议|验收).*视为(?:验收)?合格|视为已验收/);
  if (exDeemedAccept) {
    findings.push({
      code: 'DEEMED_ACCEPTANCE_RISK',
      severity: input.partyRole === 'buyer-or-client' ? 'high' : 'low',
      title: '存在“逾期未回复视为验收合格”的默示验收陷阱',
      legalBasis: '《民法典》第621条',
      matchedExcerpt: exDeemedAccept.slice(0, 100),
      riskExplanation: '买方/委托方若因内部审批流程超期未书面异议，将丧失质量瑕疵抗辩权并直接触发付款义务。',
      redlineReplacement: '修改建议：改为“验收应以甲方出具书面《验收合格单》为准；如甲方逾期未验收，乙方应书面催告并给予不少于10个工作日的宽限期”。',
    });
  }

  // 6. 自动续期且解约通知期过长
  const exAutoRenew = findExcerpt(/自动续期|自动顺延/);
  if (exAutoRenew) {
    findings.push({
      code: 'AUTO_RENEWAL_LOCKIN',
      severity: 'medium',
      title: '合同包含自动续期/顺延条款',
      legalBasis: '《民法典》第465条、第562条',
      matchedExcerpt: exAutoRenew.slice(0, 100),
      riskExplanation: '容易因错过提前通知窗口而被迫锁定下一周期费用。',
      redlineReplacement: '修改建议：改为“合同期满自动终止，如需续约须经双方在期满前30日另行签署书面补充协议”。',
    });
  }

  // Check missing essential commercial clauses
  const missingEssentialClauses: string[] = [];
  if (!/违约责任|违约金/.test(text)) missingEssentialClauses.push('违约责任与违约金量化条款');
  if (!/争议解决|管辖|仲裁|人民法院/.test(text)) missingEssentialClauses.push('争议解决与管辖条款');
  if (!/送达地址|电子邮箱|通知与送达/.test(text)) missingEssentialClauses.push('司法/履约送达地址确认条款（防失联公告送达拖延）');
  if (!/保密|商业秘密/.test(text)) missingEssentialClauses.push('保密与商业秘密保护条款');
  if (!/不可抗力/.test(text)) missingEssentialClauses.push('不可抗力免责与通知条款');

  const highRiskCount = findings.filter((f) => f.severity === 'high').length;
  const mediumRiskCount = findings.filter((f) => f.severity === 'medium').length;
  const riskScore = Math.max(0, 100 - highRiskCount * 22 - mediumRiskCount * 10 - missingEssentialClauses.length * 5);

  const lines: string[] = [
    `# 合同深度红线审查与修订建议报告：${input.contractTitle}`,
    '',
    `- **审查立场**：${input.partyRole} | **合同类型**：${input.contractType}`,
    `- **合同安全度评分**：**${riskScore} / 100**（高风险 ${highRiskCount} 项，中风险 ${mediumRiskCount} 项，缺失基础条款 ${missingEssentialClauses.length} 项）`,
    '',
    '## 一、风险条款逐项红线审查',
    ...findings.flatMap((f, i) => [
      `### ${i + 1}. [${f.severity.toUpperCase()}] ${f.title}（${f.legalBasis}）`,
      `- **命中原文**：${f.matchedExcerpt}`,
      `- **风险解析**：${f.riskExplanation}`,
      `- **红线修订**：${f.redlineReplacement}`,
      '',
    ]),
  ];
  if (missingEssentialClauses.length > 0) {
    lines.push('## 二、建议补充的必备基础条款', ...missingEssentialClauses.map((c) => `- ${c}`));
  }

  return {
    schemaVersion: 1,
    contractTitle: input.contractTitle,
    partyRole: input.partyRole,
    riskScore,
    highRiskCount,
    mediumRiskCount,
    findings,
    missingEssentialClauses,
    reportMarkdown: lines.join('\n'),
    disclaimer: '本合同红线审查报告基于《民法典》及司法解释高频风险规则自动排查，仅供法务与执业律师审阅修订参考，不构成正式法律意见。',
  };
}
