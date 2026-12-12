import Decimal from 'decimal.js';
import { formatCny as fmt, toDecimal as d } from './decimalHelpers';

export type EnterpriseTaxRegime = 'small-low-profit' | 'high-tech' | 'standard';

export interface CitAdjustmentInput {
  entityName: string;
  taxYear: number;
  regime: EnterpriseTaxRegime;
  /** 会计利润总额（元） */
  accountingProfit: number;
  /** 销售（营业）收入（元，业务招待费与广宣费扣除基数） */
  operatingRevenue: number;
  /** 合理工资薪金总额（元，三项经费扣除基数） */
  totalWages: number;
  /** 业务招待费发生额（元） */
  entertainmentExpense?: number;
  /** 广告费和业务宣传费发生额（元） */
  advertisingExpense?: number;
  /** 是否属于化妆品制造/销售、医药制造或饮料制造行业（广宣费 30% 限额） */
  isSpecialAdIndustry?: boolean;
  /** 职工福利费发生额（元，限额14%） */
  welfareExpense?: number;
  /** 工会经费发生额（元，限额2%） */
  unionExpense?: number;
  /** 职工教育经费发生额（元，限额8%，超标结转） */
  educationExpense?: number;
  /** 公益性捐赠支出（元，限额利润总额12%，超标3年结转） */
  charityDonation?: number;
  /** 行政罚款/税收滞纳金等不得税前扣除支出（元） */
  nonDeductiblePenalties?: number;
  /** 符合条件的研发费用发生额（元，按2023年第7号公告 100% 加计扣除） */
  qualifiedRdExpense?: number;
  /** 以前年度待弥补亏损（元） */
  priorYearLossCarryforward?: number;
  /** 当年已预缴企业所得税（元） */
  prepaidCit?: number;
}

export interface CitAdjustmentRow {
  item: string;
  bookAmount: string;
  taxLimit: string;
  adjustment: string; // positive = 调增, negative = 调减
  carryforward: string;
  legalBasis: string;
}

export interface CitAdjustmentResult {
  schemaVersion: 1;
  entityName: string;
  taxYear: number;
  regime: EnterpriseTaxRegime;
  accountingProfit: string;
  totalAdditions: string;
  totalDeductions: string;
  taxableIncomeBeforeLoss: string;
  lossUsed: string;
  finalTaxableIncome: string;
  effectiveTaxRatePct: string;
  citPayable: string;
  citRefundOrDue: string;
  adjustments: CitAdjustmentRow[];
  reportMarkdown: string;
  disclaimer: string;
}

export function calculateCitAnnualAdjustment(input: CitAdjustmentInput): CitAdjustmentResult {
  const profit = d(input.accountingProfit);
  const revenue = Decimal.max(0, d(input.operatingRevenue));
  const wages = Decimal.max(0, d(input.totalWages));
  const adjustments: CitAdjustmentRow[] = [];

  let totalAdditions = new Decimal(0);
  let totalDeductions = new Decimal(0);

  // 1. 业务招待费：发生额60% 与 营业收入5‰ 孰低（实施条例第43条）
  const ent = Decimal.max(0, d(input.entertainmentExpense));
  if (ent.gt(0)) {
    const limit = Decimal.min(ent.mul('0.6'), revenue.mul('0.005'));
    const add = Decimal.max(0, ent.minus(limit));
    totalAdditions = totalAdditions.plus(add);
    adjustments.push({
      item: '业务招待费',
      bookAmount: fmt(ent),
      taxLimit: fmt(limit),
      adjustment: fmt(add),
      carryforward: '0.00',
      legalBasis: '《企业所得税法实施条例》第43条（发生额60%与营收5‰孰低）',
    });
  }

  // 2. 广宣费：营收15%（特殊行业30%），超标结转以后年度（实施条例第44条）
  const ad = Decimal.max(0, d(input.advertisingExpense));
  if (ad.gt(0)) {
    const ratio = input.isSpecialAdIndustry ? '0.30' : '0.15';
    const limit = revenue.mul(ratio);
    const add = Decimal.max(0, ad.minus(limit));
    totalAdditions = totalAdditions.plus(add);
    adjustments.push({
      item: '广告费与业务宣传费',
      bookAmount: fmt(ad),
      taxLimit: fmt(limit),
      adjustment: fmt(add),
      carryforward: fmt(add),
      legalBasis: `《企业所得税法实施条例》第44条（营收${input.isSpecialAdIndustry ? '30%' : '15%'}限额，超额结转）`,
    });
  }

  // 3. 三项经费：福利14%、工会2%、教育8%（教育超额结转）
  const welfare = Decimal.max(0, d(input.welfareExpense));
  if (welfare.gt(0)) {
    const limit = wages.mul('0.14');
    const add = Decimal.max(0, welfare.minus(limit));
    totalAdditions = totalAdditions.plus(add);
    adjustments.push({ item: '职工福利费', bookAmount: fmt(welfare), taxLimit: fmt(limit), adjustment: fmt(add), carryforward: '0.00', legalBasis: '实施条例第40条（工资总额14%）' });
  }
  const union = Decimal.max(0, d(input.unionExpense));
  if (union.gt(0)) {
    const limit = wages.mul('0.02');
    const add = Decimal.max(0, union.minus(limit));
    totalAdditions = totalAdditions.plus(add);
    adjustments.push({ item: '工会经费', bookAmount: fmt(union), taxLimit: fmt(limit), adjustment: fmt(add), carryforward: '0.00', legalBasis: '实施条例第41条（工资总额2%）' });
  }
  const edu = Decimal.max(0, d(input.educationExpense));
  if (edu.gt(0)) {
    const limit = wages.mul('0.08');
    const add = Decimal.max(0, edu.minus(limit));
    totalAdditions = totalAdditions.plus(add);
    adjustments.push({ item: '职工教育经费', bookAmount: fmt(edu), taxLimit: fmt(limit), adjustment: fmt(add), carryforward: fmt(add), legalBasis: '财税〔2018〕51号（工资总额8%，超额结转）' });
  }

  // 4. 公益性捐赠：利润总额12%，超标结转3年（企业所得税法第9条）
  const charity = Decimal.max(0, d(input.charityDonation));
  if (charity.gt(0)) {
    const limit = Decimal.max(0, profit.mul('0.12'));
    const add = Decimal.max(0, charity.minus(limit));
    totalAdditions = totalAdditions.plus(add);
    adjustments.push({ item: '公益性捐赠支出', bookAmount: fmt(charity), taxLimit: fmt(limit), adjustment: fmt(add), carryforward: fmt(add), legalBasis: '《企业所得税法》第9条（年度利润总额12%，超额3年结转）' });
  }

  // 5. 行政罚款与滞纳金：全额调增（企业所得税法第10条）
  const penalty = Decimal.max(0, d(input.nonDeductiblePenalties));
  if (penalty.gt(0)) {
    totalAdditions = totalAdditions.plus(penalty);
    adjustments.push({ item: '行政罚款/税收滞纳金', bookAmount: fmt(penalty), taxLimit: '0.00', adjustment: fmt(penalty), carryforward: '0.00', legalBasis: '《企业所得税法》第10条（不得税前扣除）' });
  }

  // 6. 研发费用加计扣除 100%（财政部税务总局2023年第7号公告）
  const rd = Decimal.max(0, d(input.qualifiedRdExpense));
  if (rd.gt(0)) {
    totalDeductions = totalDeductions.plus(rd);
    adjustments.push({ item: '研发费用 100% 加计扣除', bookAmount: fmt(rd), taxLimit: fmt(rd.mul(2)), adjustment: fmt(rd.neg()), carryforward: '0.00', legalBasis: '财政部税务总局公告2023年第7号（未形成无形资产100%加计扣除）' });
  }

  const taxableBeforeLoss = profit.plus(totalAdditions).minus(totalDeductions);
  const priorLoss = Decimal.max(0, d(input.priorYearLossCarryforward));
  const lossUsed = taxableBeforeLoss.gt(0) ? Decimal.min(taxableBeforeLoss, priorLoss) : new Decimal(0);
  const finalTaxable = Decimal.max(0, taxableBeforeLoss.minus(lossUsed));

  // Compute CIT payable by regime
  let effectiveRate: Decimal;
  if (input.regime === 'small-low-profit' && finalTaxable.lte(3_000_000)) {
    // 财政部税务总局公告2023年第12号：小微企业应纳税所得额<=300万，减按25%计入，按20%税率 => 实际税负 5%
    effectiveRate = new Decimal('0.05');
  } else if (input.regime === 'high-tech') {
    effectiveRate = new Decimal('0.15');
  } else {
    effectiveRate = new Decimal('0.25');
  }

  const citPayable = finalTaxable.mul(effectiveRate);
  const prepaid = Decimal.max(0, d(input.prepaidCit));
  const citRefundOrDue = citPayable.minus(prepaid);

  const reportMarkdown = [
    `# ${input.taxYear} 年度企业所得税汇算清缴纳税调整测算表（${input.entityName}）`,
    '',
    `- **适用税制**：${input.regime}（实际适用税率 ${effectiveRate.mul(100).toFixed(2)}%）`,
    `- **会计利润总额**：¥${fmt(profit)} | **纳税调增合计**：+¥${fmt(totalAdditions)} | **纳税调减合计**：-¥${fmt(totalDeductions)}`,
    `- **弥补以前年度亏损**：-¥${fmt(lossUsed)} | **最终应纳税所得额**：¥${fmt(finalTaxable)}`,
    `- **全年应纳企业所得税**：**¥${fmt(citPayable)}** | **已预缴**：¥${fmt(prepaid)} | **汇算应补(退)税额**：**¥${fmt(citRefundOrDue)}**`,
    '',
    '| 调整项目 | 账载金额 | 税收限额 | 纳税调增(+)/调减(-) | 结转以后年度 | 政策依据 |',
    '|----------|----------|----------|---------------------|--------------|----------|',
    ...adjustments.map((a) => `| ${a.item} | ${a.bookAmount} | ${a.taxLimit} | ${a.adjustment} | ${a.carryforward} | ${a.legalBasis} |`),
  ].join('\n');

  return {
    schemaVersion: 1,
    entityName: input.entityName,
    taxYear: input.taxYear,
    regime: input.regime,
    accountingProfit: fmt(profit),
    totalAdditions: fmt(totalAdditions),
    totalDeductions: fmt(totalDeductions),
    taxableIncomeBeforeLoss: fmt(taxableBeforeLoss),
    lossUsed: fmt(lossUsed),
    finalTaxableIncome: fmt(finalTaxable),
    effectiveTaxRatePct: effectiveRate.mul(100).toFixed(2),
    citPayable: fmt(citPayable),
    citRefundOrDue: fmt(citRefundOrDue),
    adjustments,
    reportMarkdown,
    disclaimer: '本企业所得税汇算清缴测算仅供财务内部复核与申报底稿准备，具体优惠资格（小微企业资产/人数标准、高新研发比例）请以电子税务局正式申报口径为准。',
  };
}
