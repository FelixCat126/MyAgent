import { parseIsoDate, round2 } from './shared/calcUtils';

export interface InterestSegmentInput {
  startDate: string; // YYYY-MM-DD (inclusive)
  endDate: string; // YYYY-MM-DD (exclusive or inclusive per day count: end - start)
  /** 基准年化利率（如 1年期 LPR 0.0345 表示 3.45%） */
  annualLprRate: number;
  /** 约定年利率（若提供，将与民间借贷4倍LPR上限校验） */
  agreedAnnualRate?: number;
  /** 逾期罚息倍数（如 1.3 或 1.5，默认 1.0） */
  multiplier?: number;
}

export interface DamagesAndInterestInput {
  caseTitle: string;
  principalCny: number;
  isPrivateLending?: boolean;
  /** 适用 4×LPR 红线检验的基准 LPR（如合同成立时 1 年期 LPR，例如 0.0345） */
  contractFormationLpr?: number;
  segments: InterestSegmentInput[];
  /** 约定违约金总额（元） */
  agreedLiquidatedDamagesCny?: number;
  /** 可举证的实际损失总额（元，用于民法典第585条 130% 调减预警） */
  actualLossCny?: number;
  /** 生效判决确定履行期届满后的迟延履行天数（民诉法第264条，日万分之1.75） */
  postJudgmentDelayDays?: number;
}

export interface InterestSegmentRow {
  startDate: string;
  endDate: string;
  days: number;
  appliedAnnualRate: number;
  cappedBy4xLpr: boolean;
  interestCny: number;
}

export interface DamagesAndInterestResult {
  schemaVersion: 1;
  caseTitle: string;
  principalCny: number;
  totalInterestCny: number;
  postJudgmentDoubledInterestCny: number;
  agreedLiquidatedDamagesCny: number;
  liquidatedDamagesExcessWarning: string | null;
  grandTotalClaimCny: number;
  segments: InterestSegmentRow[];
  reportMarkdown: string;
  disclaimer: string;
}

export function calculateDamagesAndInterest(input: DamagesAndInterestInput): DamagesAndInterestResult {
  if (!Number.isFinite(input.principalCny) || input.principalCny <= 0) {
    throw new Error('本金 principalCny 必须为正数');
  }
  const lprCap = input.isPrivateLending
    ? (input.contractFormationLpr ?? input.segments[0]?.annualLprRate ?? 0.0345) * 4
    : null;

  const segments: InterestSegmentRow[] = [];
  let totalInterest = 0;

  for (const seg of input.segments ?? []) {
    const start = parseIsoDate(seg.startDate, 'seg.startDate');
    const end = parseIsoDate(seg.endDate, 'seg.endDate');
    const days = Math.max(0, Math.round((end.getTime() - start.getTime()) / 86_400_000));
    const baseRate = seg.agreedAnnualRate !== undefined
      ? seg.agreedAnnualRate
      : seg.annualLprRate * (seg.multiplier ?? 1);

    let appliedRate = baseRate;
    let capped = false;
    if (lprCap !== null && appliedRate > lprCap) {
      appliedRate = lprCap;
      capped = true;
    }

    const interest = round2((input.principalCny * appliedRate * days) / 365);
    totalInterest += interest;
    segments.push({
      startDate: seg.startDate,
      endDate: seg.endDate,
      days,
      appliedAnnualRate: Math.round(appliedRate * 100000) / 100000,
      cappedBy4xLpr: capped,
      interestCny: interest,
    });
  }

  // Civil Procedure Law Art. 264: 0.000175 per day (日万分之1.75)
  const delayDays = Math.max(0, Math.floor(input.postJudgmentDelayDays ?? 0));
  const postJudgmentDoubledInterestCny = round2(input.principalCny * 0.000175 * delayDays);

  // Civil Code Art. 585 & Judicial Interpretation Art. 65: > 130% of actual loss
  const agreedLd = round2(Math.max(0, input.agreedLiquidatedDamagesCny ?? 0));
  let liquidatedDamagesExcessWarning: string | null = null;
  if (agreedLd > 0 && input.actualLossCny !== undefined && input.actualLossCny > 0) {
    const threshold130 = round2(input.actualLossCny * 1.3);
    if (agreedLd > threshold130) {
      liquidatedDamagesExcessWarning = `【违约金过高调减预警（《民法典》第585条 & 合同编通则司法解释第65条）】约定违约金 ¥${agreedLd} 超过实际损失（¥${round2(input.actualLossCny)}）的 130%（即 ¥${threshold130}），对方请求法院酌减时存在约 ¥${round2(agreedLd - threshold130)} 被调减的风险。`;
    }
  }

  const grandTotalClaimCny = round2(input.principalCny + totalInterest + postJudgmentDoubledInterestCny + agreedLd);

  const lines: string[] = [
    `# 利息、违约金与迟延履行债务核算表：${input.caseTitle}`,
    '',
    `- **欠付本金**：¥${round2(input.principalCny).toFixed(2)}`,
    `- **一般/逾期利息合计**：¥${round2(totalInterest).toFixed(2)}${lprCap !== null ? `（已按民间借贷 4×LPR=${(lprCap * 100).toFixed(2)}% 司法上限校验）` : ''}`,
    `- **迟延履行期间加倍部分债务利息（民诉法第264条，日万分之1.75）**：¥${postJudgmentDoubledInterestCny.toFixed(2)}（${delayDays} 天）`,
    `- **约定违约金**：¥${agreedLd.toFixed(2)}`,
    `- **诉请主张总额合计**：**¥${grandTotalClaimCny.toFixed(2)}**`,
    ...(liquidatedDamagesExcessWarning ? ['', `> ${liquidatedDamagesExcessWarning}`] : []),
    '',
    '| 计息起日 | 计息止日 | 天数 | 适用年利率 | 触发4×LPR封顶 | 利息（元） |',
    '|----------|----------|------|------------|---------------|------------|',
    ...segments.map((s) => `| ${s.startDate} | ${s.endDate} | ${s.days} | ${(s.appliedAnnualRate * 100).toFixed(2)}% | ${s.cappedBy4xLpr ? '是' : '否'} | ${s.interestCny.toFixed(2)} |`),
  ];

  return {
    schemaVersion: 1,
    caseTitle: input.caseTitle,
    principalCny: round2(input.principalCny),
    totalInterestCny: round2(totalInterest),
    postJudgmentDoubledInterestCny,
    agreedLiquidatedDamagesCny: agreedLd,
    liquidatedDamagesExcessWarning,
    grandTotalClaimCny,
    segments,
    reportMarkdown: lines.join('\n'),
    disclaimer: '本金额核算按 365 日/年确定性计算，仅供起诉状/仲裁申请书及谈判测算参考，具体计息基数与违约金调减幅度以受案法院或仲裁庭最终裁判为准。',
  };
}
