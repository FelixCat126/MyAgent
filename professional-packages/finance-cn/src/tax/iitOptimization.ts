import Decimal from 'decimal.js';
import { formatCny as fmt } from './decimalHelpers';

export interface IitOptimizationInput {
  taxpayerLabel?: string;
  taxYear: number;
  /** 年度工资薪金收入（不含本次筹划年终奖，元） */
  annualSalary: number;
  /** 年度劳务报酬收入（按80%计入综合所得，元） */
  laborServiceIncome?: number;
  /** 年度稿酬收入（按80%×70%=56%计入综合所得，元） */
  authorRemuneration?: number;
  /** 年度特许权使用费（按80%计入综合所得，元） */
  royaltyIncome?: number;
  /** 全年一次性奖金（年终奖，元） */
  annualBonus: number;
  /** 年度个人缴纳三险一金（专项扣除，元） */
  socialSecurityAndHousingFund: number;
  /** 年度专项附加扣除总额（子女教育/赡养老人/房贷/租房等，元） */
  specialAdditionalDeductions: number;
  /** 个人养老金/商业健康险等其他依法扣除（元） */
  otherDeductions?: number;
}

export interface IitOptimizationResult {
  schemaVersion: 1;
  taxYear: number;
  comprehensiveTaxableWithoutBonus: string;
  separateSchemeTotalTax: string;
  combinedSchemeTotalTax: string;
  optimalSplitScheme: {
    bonusTaxedSeparately: string;
    bonusMergedIntoComprehensive: string;
    totalTax: string;
    taxSavedVsWorst: string;
  };
  recommendedStrategy: 'separate' | 'combined' | 'optimal-split';
  inBonusCliffTrap: boolean;
  bonusCliffWarning: string | null;
  reportMarkdown: string;
  disclaimer: string;
}

const ANNUAL_BRACKETS: Array<{ upper: number; rate: string; quick: number }> = [
  { upper: 36_000, rate: '0.03', quick: 0 },
  { upper: 144_000, rate: '0.10', quick: 2_520 },
  { upper: 300_000, rate: '0.20', quick: 16_920 },
  { upper: 420_000, rate: '0.25', quick: 31_920 },
  { upper: 660_000, rate: '0.30', quick: 52_920 },
  { upper: 960_000, rate: '0.35', quick: 85_920 },
  { upper: Number.POSITIVE_INFINITY, rate: '0.45', quick: 181_920 },
];

const MONTHLY_BONUS_BRACKETS: Array<{ upper: number; rate: string; quick: number }> = [
  { upper: 3_000, rate: '0.03', quick: 0 },
  { upper: 12_000, rate: '0.10', quick: 210 },
  { upper: 25_000, rate: '0.20', quick: 1_410 },
  { upper: 35_000, rate: '0.25', quick: 2_660 },
  { upper: 55_000, rate: '0.30', quick: 4_410 },
  { upper: 80_000, rate: '0.35', quick: 7_160 },
  { upper: Number.POSITIVE_INFINITY, rate: '0.45', quick: 15_160 },
];

/** 经典年终奖单独计税“多发1元多缴数千元税”盲区区间（元） */
const BONUS_CLIFF_RANGES: Array<[number, number, number]> = [
  [36_000.01, 38_566.67, 36_000],
  [144_000.01, 160_500.00, 144_000],
  [300_000.01, 318_333.33, 300_000],
  [420_000.01, 447_500.00, 420_000],
  [660_000.01, 706_538.46, 660_000],
  [960_000.01, 1_120_000.00, 960_000],
];

export function calcComprehensiveIit(taxableIncome: Decimal): Decimal {
  if (taxableIncome.lte(0)) return new Decimal(0);
  const val = taxableIncome.toNumber();
  const b = ANNUAL_BRACKETS.find((row) => val <= row.upper)!;
  return Decimal.max(0, taxableIncome.mul(b.rate).minus(b.quick));
}

export function calcSeparateBonusIit(bonus: Decimal): Decimal {
  if (bonus.lte(0)) return new Decimal(0);
  const monthlyAvg = bonus.div(12).toNumber();
  const b = MONTHLY_BONUS_BRACKETS.find((row) => monthlyAvg <= row.upper)!;
  return Decimal.max(0, bonus.mul(b.rate).minus(b.quick));
}

export function optimizeAnnualIitAndBonus(input: IitOptimizationInput): IitOptimizationResult {
  const salary = Decimal.max(0, new Decimal(input.annualSalary));
  const labor = Decimal.max(0, new Decimal(input.laborServiceIncome ?? 0)).mul('0.8');
  const author = Decimal.max(0, new Decimal(input.authorRemuneration ?? 0)).mul('0.56');
  const royalty = Decimal.max(0, new Decimal(input.royaltyIncome ?? 0)).mul('0.8');
  const bonus = Decimal.max(0, new Decimal(input.annualBonus));

  const totalDeductions = new Decimal(60_000)
    .plus(Decimal.max(0, new Decimal(input.socialSecurityAndHousingFund)))
    .plus(Decimal.max(0, new Decimal(input.specialAdditionalDeductions)))
    .plus(Decimal.max(0, new Decimal(input.otherDeductions ?? 0)));

  const baseCompIncome = salary.plus(labor).plus(author).plus(royalty);
  const taxableWithoutBonus = baseCompIncome.minus(totalDeductions);

  // Scheme 1: Separate bonus
  const separateTax = calcComprehensiveIit(Decimal.max(0, taxableWithoutBonus)).plus(calcSeparateBonusIit(bonus));

  // Scheme 2: Fully combined into comprehensive income
  const combinedTax = calcComprehensiveIit(Decimal.max(0, taxableWithoutBonus.plus(bonus)));

  // Scheme 3: Optimal split at critical bonus thresholds (0, bonus, and all cliff ceiling nodes)
  const candidates = new Set<number>([0, bonus.toNumber()]);
  for (const [, , safeCap] of BONUS_CLIFF_RANGES) {
    if (safeCap < bonus.toNumber()) candidates.add(safeCap);
  }
  // Also consider absorbing negative taxableWithoutBonus into comprehensive income first
  if (taxableWithoutBonus.lt(0)) {
    const gap = taxableWithoutBonus.abs().toNumber();
    if (gap < bonus.toNumber()) candidates.add(bonus.toNumber() - gap);
  }

  let bestSepBonus = bonus;
  let bestTax = separateTax;
  for (const sepNum of candidates) {
    const sep = new Decimal(sepNum);
    const merged = bonus.minus(sep);
    const total = calcComprehensiveIit(Decimal.max(0, taxableWithoutBonus.plus(merged))).plus(calcSeparateBonusIit(sep));
    if (total.lt(bestTax)) {
      bestTax = total;
      bestSepBonus = sep;
    }
  }

  const bestMergedBonus = bonus.minus(bestSepBonus);
  const worstTax = Decimal.max(separateTax, combinedTax);
  const taxSavedVsWorst = Decimal.max(0, worstTax.minus(bestTax));

  let recommendedStrategy: IitOptimizationResult['recommendedStrategy'];
  if (bestSepBonus.eq(bonus)) recommendedStrategy = 'separate';
  else if (bestSepBonus.eq(0)) recommendedStrategy = 'combined';
  else recommendedStrategy = 'optimal-split';

  const bonusNum = bonus.toNumber();
  const cliffHit = BONUS_CLIFF_RANGES.find(([lo, hi]) => bonusNum >= lo && bonusNum <= hi);
  const inBonusCliffTrap = Boolean(cliffHit);
  const bonusCliffWarning = cliffHit
    ? `【年终奖盲区断崖预警】当前年终奖 ¥${fmt(bonus)} 落入单独计税盲区（¥${cliffHit[0]} ~ ¥${cliffHit[1]}），多发少量奖金会导致税率跳档使税后实得反降！建议将单独计税年终奖精准控制在 ¥${cliffHit[2].toFixed(2)}，超出部分 ¥${fmt(bonus.minus(cliffHit[2]))} 并入平时工资/综合所得发放。`
    : null;

  const reportMarkdown = [
    `# ${input.taxYear} 年度个人所得税汇算清缴与年终奖筹划方案${input.taxpayerLabel ? `（${input.taxpayerLabel}）` : ''}`,
    '',
    `- **不含年终奖综合应纳税所得额**：¥${fmt(Decimal.max(0, taxableWithoutBonus))}`,
    `- **方案一（年终奖全额单独计税）**：总个税 ¥${fmt(separateTax)}`,
    `- **方案二（年终奖全额并入综合所得）**：总个税 ¥${fmt(combinedTax)}`,
    `- **方案三（最优拆分方案 — 推荐：${recommendedStrategy}）**：单独计税年终奖 ¥${fmt(bestSepBonus)} + 并入综合所得 ¥${fmt(bestMergedBonus)} → **最优总个税 ¥${fmt(bestTax)}**（较最差方案节税 **¥${fmt(taxSavedVsWorst)}**）`,
    ...(bonusCliffWarning ? ['', `> ${bonusCliffWarning}`] : []),
  ].join('\n');

  return {
    schemaVersion: 1,
    taxYear: input.taxYear,
    comprehensiveTaxableWithoutBonus: fmt(Decimal.max(0, taxableWithoutBonus)),
    separateSchemeTotalTax: fmt(separateTax),
    combinedSchemeTotalTax: fmt(combinedTax),
    optimalSplitScheme: {
      bonusTaxedSeparately: fmt(bestSepBonus),
      bonusMergedIntoComprehensive: fmt(bestMergedBonus),
      totalTax: fmt(bestTax),
      taxSavedVsWorst: fmt(taxSavedVsWorst),
    },
    recommendedStrategy,
    inBonusCliffTrap,
    bonusCliffWarning,
    reportMarkdown,
    disclaimer: '本个人所得税与全年一次性奖金筹划测算依据《个人所得税法》及财政部税务总局公告2023年第30号（延续至2027年底）测算，实际退补税以个人所得税 APP 汇算申报结果为准。',
  };
}
