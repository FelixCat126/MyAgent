import { round2 } from './shared/calcUtils';

export interface EvidenceAuditItemInput {
  evidenceId: string;
  name: string;
  category: 'documentary' | 'electronic' | 'audio-video' | 'witness' | 'appraisal' | 'physical';
  hasOriginal: boolean;
  isNotarizedOrBlockchainTimestamped?: boolean;
  obtainedLawfully: boolean;
  corroboratedByOtherEvidence: boolean;
  factToProve: string;
}

export interface LitigationBudgetAndEvidenceInput {
  caseTitle: string;
  /** 财产案件标的额（元） */
  claimAmountCny: number;
  /** 是否适用简易程序或调解/撤诉（受理费减半） */
  summaryProcedureOrMediation?: boolean;
  /** 是否申请财产保全 */
  includePreservation?: boolean;
  /** 保全金额（元，默认同 claimAmountCny） */
  preservationAmountCny?: number;
  /** 是否测算强制执行申请费 */
  includeEnforcement?: boolean;
  evidences?: EvidenceAuditItemInput[];
}

export interface EvidenceAuditFinding {
  evidenceId: string;
  name: string;
  authenticityRisk: 'low' | 'medium' | 'high';
  legalityRisk: 'low' | 'high';
  probativeStrength: 'strong' | 'moderate' | 'weak';
  warnings: string[];
}

export interface LitigationBudgetAndEvidenceResult {
  schemaVersion: 1;
  caseTitle: string;
  claimAmountCny: number;
  acceptanceFeeFullCny: number;
  acceptanceFeePayableCny: number;
  preservationFeeCny: number;
  enforcementFeeCny: number;
  totalCourtFeesCny: number;
  evidenceFindings: EvidenceAuditFinding[];
  evidenceOverallScore: number;
  reportMarkdown: string;
  disclaimer: string;
}

/** 国务院《诉讼费用交纳办法》第十三条第（一）项 财产案件受理费阶梯公式 */
export function calculatePropertyAcceptanceFee(amount: number): number {
  if (amount <= 0) return 50;
  if (amount <= 10_000) return 50;
  if (amount <= 100_000) return round2(amount * 0.025 - 200);
  if (amount <= 200_000) return round2(amount * 0.02 + 300);
  if (amount <= 500_000) return round2(amount * 0.015 + 1_300);
  if (amount <= 1_000_000) return round2(amount * 0.01 + 3_800);
  if (amount <= 2_000_000) return round2(amount * 0.009 + 4_800);
  if (amount <= 5_000_000) return round2(amount * 0.008 + 6_800);
  if (amount <= 10_000_000) return round2(amount * 0.007 + 11_800);
  if (amount <= 20_000_000) return round2(amount * 0.006 + 21_800);
  return round2(amount * 0.005 + 41_800);
}

/** 《诉讼费用交纳办法》第十四条第（二）项 财产保全申请费（最高不超过 5000 元） */
export function calculatePreservationFee(amount: number): number {
  if (amount <= 0) return 0;
  if (amount <= 1_000) return 30;
  if (amount <= 100_000) return Math.min(5_000, round2(amount * 0.01 + 20));
  return Math.min(5_000, round2(amount * 0.005 + 520));
}

/** 《诉讼费用交纳办法》第十四条第（一）项 强制执行申请费 */
export function calculateEnforcementFee(amount: number): number {
  if (amount <= 0) return 0;
  if (amount <= 10_000) return 50;
  if (amount <= 500_000) return round2(amount * 0.015 - 100);
  if (amount <= 5_000_000) return round2(amount * 0.01 + 2_400);
  if (amount <= 10_000_000) return round2(amount * 0.005 + 27_400);
  return round2(amount * 0.001 + 67_400);
}

export function evaluateLitigationBudgetAndEvidence(input: LitigationBudgetAndEvidenceInput): LitigationBudgetAndEvidenceResult {
  if (!Number.isFinite(input.claimAmountCny) || input.claimAmountCny < 0) {
    throw new Error('标的额 claimAmountCny 必须为非负数');
  }
  const acceptanceFeeFullCny = calculatePropertyAcceptanceFee(input.claimAmountCny);
  const acceptanceFeePayableCny = input.summaryProcedureOrMediation
    ? round2(acceptanceFeeFullCny / 2)
    : acceptanceFeeFullCny;

  const preservationFeeCny = input.includePreservation
    ? calculatePreservationFee(input.preservationAmountCny ?? input.claimAmountCny)
    : 0;
  const enforcementFeeCny = input.includeEnforcement
    ? calculateEnforcementFee(input.claimAmountCny)
    : 0;
  const totalCourtFeesCny = round2(acceptanceFeePayableCny + preservationFeeCny + enforcementFeeCny);

  const evidenceFindings: EvidenceAuditFinding[] = (input.evidences ?? []).map((ev) => {
    const warnings: string[] = [];
    let authenticityRisk: EvidenceAuditFinding['authenticityRisk'] = 'low';
    if (!ev.hasOriginal) {
      if (ev.category === 'electronic' || ev.category === 'audio-video') {
        if (!ev.isNotarizedOrBlockchainTimestamped) {
          authenticityRisk = 'high';
          warnings.push('电子数据/视听资料无原始载体且未经公证或可信时间戳固定，真实性极易被对方否认（《民诉证据规定》第93-94条）。');
        } else {
          authenticityRisk = 'medium';
          warnings.push('已公证/区块链存证，庭审仍需备妥原始存储介质或完整哈希验证链路。');
        }
      } else {
        authenticityRisk = 'high';
        warnings.push('仅有复印件而无原件核对，单独不能作为认定案件事实的根据（《民诉证据规定》第90条）。');
      }
    }
    const legalityRisk: EvidenceAuditFinding['legalityRisk'] = ev.obtainedLawfully ? 'low' : 'high';
    if (!ev.obtainedLawfully) {
      warnings.push('取证程序存在合法性瑕疵（如侵害隐私/窃听窃录），存在被依法排除的风险（《民诉法解释》第106条）。');
    }
    if (!ev.corroboratedByOtherEvidence) {
      warnings.push('属于孤证，缺少银行流水、签收单、聊天记录等其他证据形成完整证据链相互印证。');
    }
    const probativeStrength: EvidenceAuditFinding['probativeStrength'] =
      legalityRisk === 'high' || (authenticityRisk === 'high' && !ev.corroboratedByOtherEvidence)
        ? 'weak'
        : authenticityRisk === 'low' && ev.corroboratedByOtherEvidence
          ? 'strong'
          : 'moderate';
    return {
      evidenceId: ev.evidenceId,
      name: ev.name,
      authenticityRisk,
      legalityRisk,
      probativeStrength,
      warnings,
    };
  });

  const evidenceOverallScore = evidenceFindings.length === 0
    ? 100
    : Math.round(
      (evidenceFindings.reduce((acc, f) => acc + (f.probativeStrength === 'strong' ? 100 : f.probativeStrength === 'moderate' ? 65 : 25), 0))
      / evidenceFindings.length,
    );

  const lines: string[] = [
    `# 诉讼成本预算与证据“三性”体检报告：${input.caseTitle}`,
    '',
    '## 一、法定诉讼费用测算（《诉讼费用交纳办法》）',
    `- **诉讼标的额**：¥${round2(input.claimAmountCny).toFixed(2)}`,
    `- **案件受理费（普通程序全额）**：¥${acceptanceFeeFullCny.toFixed(2)}`,
    `- **预计实缴受理费${input.summaryProcedureOrMediation ? '（简易/调解减半）' : ''}**：¥${acceptanceFeePayableCny.toFixed(2)}`,
    `- **财产保全申请费（封顶 ¥5,000）**：¥${preservationFeeCny.toFixed(2)}`,
    `- **强制执行申请费（由被执行人负担预估）**：¥${enforcementFeeCny.toFixed(2)}`,
    `- **法院规费合计参考**：**¥${totalCourtFeesCny.toFixed(2)}**`,
  ];

  if (evidenceFindings.length > 0) {
    lines.push(
      '',
      `## 二、证据“三性”（真实性 / 合法性 / 关联性）体检（综合评分：${evidenceOverallScore}/100）`,
      '| 编号 | 证据名称 | 真实性风险 | 合法性风险 | 证明力 | 补强提示 |',
      '|------|----------|------------|------------|--------|----------|',
      ...evidenceFindings.map((f) => `| ${f.evidenceId} | ${f.name} | ${f.authenticityRisk} | ${f.legalityRisk} | ${f.probativeStrength} | ${f.warnings.join('；') || '完整'} |`),
    );
  }

  return {
    schemaVersion: 1,
    caseTitle: input.caseTitle,
    claimAmountCny: round2(input.claimAmountCny),
    acceptanceFeeFullCny,
    acceptanceFeePayableCny,
    preservationFeeCny,
    enforcementFeeCny,
    totalCourtFeesCny,
    evidenceFindings,
    evidenceOverallScore,
    reportMarkdown: lines.join('\n'),
    disclaimer: '本诉讼费用按国务院《诉讼费用交纳办法》标准公式测算，实际预交金额以受案法院缴费通知书为准；证据三性体检仅供庭前质证准备，不构成司法采信结论。',
  };
}
