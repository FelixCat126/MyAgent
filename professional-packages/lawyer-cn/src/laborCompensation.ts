import { round2 } from './shared/calcUtils';

export type TerminationType = 'N' | 'N+1' | '2N';

export interface LaborCompensationInput {
  employeeName?: string;
  terminationType: TerminationType;
  /** 实际工作年限（月数，如 42 个月 = 3 年 6 个月） */
  serviceMonths: number;
  /** 离职前 12 个月税前月平均工资（元） */
  avgMonthlyWage12m: number;
  /** 离职前最后一个月工资（元，用于计算代通知金 +1，默认同 avgMonthlyWage12m） */
  lastMonthWage?: number;
  /** 当地上年度职工月平均工资（元，用于劳动合同法第47条第2款三倍封顶判断） */
  localAvgMonthlyWage?: number;
  /** 未签书面劳动合同月数（自入职满1个月次日起至满1年止，法定最多 11 个月） */
  unsignedContractMonths?: number;
  /** 未休法定带薪年休假天数（按日工资 200% 差额另行支付，含正常工资共 300%） */
  unusedAnnualLeaveDays?: number;
  /** 加班小时数（工作日 150%、休息日 200%、法定节假日 300%） */
  overtimeHours?: {
    weekday?: number;
    weekend?: number;
    holiday?: number;
  };
}

export interface LaborCompensationResult {
  schemaVersion: 1;
  terminationType: TerminationType;
  countedYearsN: number;
  effectiveMonthlyBase: number;
  highWageCapApplied: boolean;
  severanceOrDamagesCny: number;
  noticePayCny: number;
  doubleWageDiffCny: number;
  annualLeavePayCny: number;
  overtimePayCny: number;
  totalClaimCny: number;
  legalBasisNotes: string[];
  reportMarkdown: string;
  disclaimer: string;
}

export function calculateLaborCompensation(input: LaborCompensationInput): LaborCompensationResult {
  if (!Number.isFinite(input.serviceMonths) || input.serviceMonths < 0) {
    throw new Error('工作月数 serviceMonths 必须为非负数');
  }
  if (!Number.isFinite(input.avgMonthlyWage12m) || input.avgMonthlyWage12m <= 0) {
    throw new Error('离职前12个月平均工资 avgMonthlyWage12m 必须为正数');
  }

  // PRC Labor Contract Law Art. 47: < 6 months -> 0.5 month, >= 6 months -> 1 month
  const fullYears = Math.floor(input.serviceMonths / 12);
  const remMonths = input.serviceMonths % 12;
  const rawN = fullYears + (remMonths === 0 ? 0 : remMonths < 6 ? 0.5 : 1);

  const localAvg = input.localAvgMonthlyWage;
  const threeTimesCap = localAvg && localAvg > 0 ? round2(localAvg * 3) : null;
  const highWageCapApplied = threeTimesCap !== null && input.avgMonthlyWage12m > threeTimesCap;

  // High-wage cap (Art. 47(2)): both 3x local avg wage AND 12 years cap apply to N (and base of 2N per Art. 87)
  const effectiveMonthlyBase = highWageCapApplied ? threeTimesCap! : round2(input.avgMonthlyWage12m);
  const countedYearsN = highWageCapApplied ? Math.min(12, rawN) : rawN;

  const baseN = round2(effectiveMonthlyBase * countedYearsN);
  const severanceOrDamagesCny = input.terminationType === '2N' ? round2(baseN * 2) : baseN;

  // Notice pay (+1, Art. 40 & Implementation Regulation Art. 20: based on last month's wage, NOT capped at 3x)
  const noticePayCny = input.terminationType === 'N+1'
    ? round2(input.lastMonthWage ?? input.avgMonthlyWage12m)
    : 0;

  // Unsigned written contract double wage difference (Art. 82: max 11 months, 1x additional wage)
  const unsignedMonths = Math.min(11, Math.max(0, input.unsignedContractMonths ?? 0));
  const doubleWageDiffCny = round2(input.avgMonthlyWage12m * unsignedMonths);

  // Daily wage = monthly / 21.75; hourly = daily / 8
  const dailyWage = input.avgMonthlyWage12m / 21.75;
  const hourlyWage = dailyWage / 8;

  // Unused annual leave: 200% extra pay (since 100% normal wage already paid)
  const unusedDays = Math.max(0, input.unusedAnnualLeaveDays ?? 0);
  const annualLeavePayCny = round2(dailyWage * 2 * unusedDays);

  // Overtime pay (Labor Law Art. 44: 150% / 200% / 300%)
  const otWeekday = Math.max(0, input.overtimeHours?.weekday ?? 0) * hourlyWage * 1.5;
  const otWeekend = Math.max(0, input.overtimeHours?.weekend ?? 0) * hourlyWage * 2.0;
  const otHoliday = Math.max(0, input.overtimeHours?.holiday ?? 0) * hourlyWage * 3.0;
  const overtimePayCny = round2(otWeekday + otWeekend + otHoliday);

  const totalClaimCny = round2(
    severanceOrDamagesCny + noticePayCny + doubleWageDiffCny + annualLeavePayCny + overtimePayCny,
  );

  const legalBasisNotes: string[] = [
    `工龄折算 N = ${countedYearsN} 个月（实际在职 ${input.serviceMonths} 个月${highWageCapApplied ? '，触发《劳动合同法》第47条第2款高薪三倍封顶与12年封顶' : ''}）。`,
    input.terminationType === '2N'
      ? '违法解除赔偿金按《劳动合同法》第87条以经济补偿标准的二倍（2N）计算，不再重复主张代通知金。'
      : input.terminationType === 'N+1'
        ? '无过失性辞退未提前30日书面通知的，依《劳动合同法》第40条及实施条例第20条按上一月工资标准另行支付1个月代通知金。'
        : '合法协商解除/经济性裁员等情形按《劳动合同法》第47条支付经济补偿（N）。',
  ];
  if (unsignedMonths > 0) {
    legalBasisNotes.push(`未签书面劳动合同二倍工资差额按《劳动合同法》第82条核算 ${unsignedMonths} 个月（法定上限11个月）。`);
  }
  if (unusedDays > 0) {
    legalBasisNotes.push(`未休年休假按《企业职工带薪年休假实施办法》第10条按日工资（月薪/21.75）的 200% 另行补发（含已发正常工资共 300%）。`);
  }

  const reportMarkdown = [
    `# 劳动争议仲裁赔偿精算表${input.employeeName ? `（${input.employeeName}）` : ''}`,
    '',
    `- **解除/终止类型**：${input.terminationType}`,
    `- **核算工龄 N**：${countedYearsN} 个月（基数：¥${effectiveMonthlyBase.toFixed(2)}/月${highWageCapApplied ? `，已按3倍社平 ¥${threeTimesCap!.toFixed(2)} 封顶` : ''}）`,
    '',
    '| 仲裁请求项目 | 法律依据 | 金额（元） |',
    '|--------------|----------|------------|',
    `| ${input.terminationType === '2N' ? '违法解除赔偿金 (2N)' : '经济补偿金 (N)'} | 《劳动合同法》第47/87条 | ${severanceOrDamagesCny.toFixed(2)} |`,
    `| 代通知金 (+1) | 《劳动合同法》第40条 | ${noticePayCny.toFixed(2)} |`,
    `| 未签书面劳动合同二倍工资差额 | 《劳动合同法》第82条 | ${doubleWageDiffCny.toFixed(2)} |`,
    `| 未休法定年休假工资差额 (200%) | 《带薪年休假实施办法》第10条 | ${annualLeavePayCny.toFixed(2)} |`,
    `| 加班费（150%/200%/300%） | 《劳动法》第44条 | ${overtimePayCny.toFixed(2)} |`,
    `| **仲裁主张总额合计** | — | **¥${totalClaimCny.toFixed(2)}** |`,
    '',
    '## 法律依据与核查说明',
    ...legalBasisNotes.map((n) => `- ${n}`),
  ].join('\n');

  return {
    schemaVersion: 1,
    terminationType: input.terminationType,
    countedYearsN,
    effectiveMonthlyBase,
    highWageCapApplied,
    severanceOrDamagesCny,
    noticePayCny,
    doubleWageDiffCny,
    annualLeavePayCny,
    overtimePayCny,
    totalClaimCny,
    legalBasisNotes,
    reportMarkdown,
    disclaimer: '本劳动争议赔偿测算依据全国统一《劳动法》《劳动合同法》规则计算，各地对高薪封顶与二倍工资仲裁时效的司法口径可能存在差异，请结合当地仲裁委/法院实务复核。',
  };
}
