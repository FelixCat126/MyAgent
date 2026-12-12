export interface GoldenTaxRiskInput {
  entityName: string;
  period: string;
  operatingRevenue: number;
  vatPayable: number;
  /** 行业增值税税负率参考下限（如 0.025 表示 2.5%） */
  industryVatBurdenFloor: number;
  /** 期末存货账面余额（元） */
  endingInventory: number;
  /** 其他应收款中股东个人借款且超1年未归还金额（元） */
  shareholderLoanOverOneYear: number;
  /** 本期发票作废/红冲金额占比（0~1） */
  invoiceVoidOrCreditRatio?: number;
  /** 顶额开票占比（0~1） */
  maxDenominationInvoiceRatio?: number;
  /** 进销项品名明显背离标志 */
  inputOutputCategoryMismatch?: boolean;
  /** 个税申报工资总额（元）与社保缴费基数总额（元） */
  iitDeclaredPayroll?: number;
  socialSecurityBaseTotal?: number;
}

export interface GoldenTaxAlert {
  code: string;
  severity: 'high' | 'medium' | 'low';
  title: string;
  metricSummary: string;
  taxRegulationBasis: string;
  remediation: string;
}

export interface GoldenTaxRiskResult {
  schemaVersion: 1;
  entityName: string;
  period: string;
  healthScore: number; // 0-100
  riskGrade: 'A-Healthy' | 'B-Watch' | 'C-Elevated' | 'D-Critical';
  alerts: GoldenTaxAlert[];
  reportMarkdown: string;
  disclaimer: string;
}

export function evaluateGoldenTaxRiskRadar(input: GoldenTaxRiskInput): GoldenTaxRiskResult {
  const alerts: GoldenTaxAlert[] = [];
  const rev = Math.max(0, input.operatingRevenue);

  // 1. VAT burden rate vs industry floor
  const vatBurden = rev > 0 ? input.vatPayable / rev : 0;
  if (rev > 0 && vatBurden < input.industryVatBurdenFloor * 0.7) {
    alerts.push({
      code: 'GT4_LOW_VAT_BURDEN',
      severity: 'high',
      title: '增值税税负率显著低于行业预警下限',
      metricSummary: `企业税负率 ${(vatBurden * 100).toFixed(2)}% vs 行业参考下限 ${(input.industryVatBurdenFloor * 100).toFixed(2)}%`,
      taxRegulationBasis: '金税四期纳税评估指标体系（税负率变动率与行业偏离度监控）',
      remediation: '核查是否存在未开票收入漏报、前期大额固定资产/存货集中采购留抵或出口退税影响，并留存书面情况说明及采购合同备查。',
    });
  }

  // 2. Shareholder loan > 1 tax year (财税〔2003〕158号 视同分红 20% 个税)
  if (input.shareholderLoanOverOneYear > 0) {
    const potentialIit = (input.shareholderLoanOverOneYear * 0.2).toFixed(2);
    alerts.push({
      code: 'GT4_SHAREHOLDER_LOAN_DIVIDEND',
      severity: 'high',
      title: '股东个人借款超1年未归还（视同分红 20% 个税高危）',
      metricSummary: `长期挂账金额 ¥${input.shareholderLoanOverOneYear.toFixed(2)}，潜在补缴个税风险 ¥${potentialIit}`,
      taxRegulationBasis: '财税〔2003〕158号第2条（纳税年度终了既不归还又未用于企业生产经营的，按“利息、股息、红利所得”计征20%个税）',
      remediation: '尽快督促股东通过银行转账归还借款本金，或依法召开股东会决议利润分配并代扣代缴20%个人所得税。',
    });
  }

  // 3. Bloated inventory vs revenue (隐匿收入/账实不符)
  if (rev > 0 && input.endingInventory / rev > 0.8) {
    alerts.push({
      code: 'GT4_INVENTORY_REVENUE_IMBALANCE',
      severity: 'medium',
      title: '期末存货占营业收入比例畸高（隐匿收入/账实不符预警）',
      metricSummary: `期末存货 ¥${input.endingInventory.toFixed(2)}，占营收 ${((input.endingInventory / rev) * 100).toFixed(1)}%`,
      taxRegulationBasis: '金税四期产销存比对及“账面大存货+微利”稽查模型',
      remediation: '开展实物盘点，核查是否已实际出库销售但未确认无票收入，或存在未及时结转成本/滞销跌价情形。',
    });
  }

  // 4. Invoice void/credit ratio or max-denomination invoicing
  if ((input.invoiceVoidOrCreditRatio ?? 0) >= 0.25) {
    alerts.push({
      code: 'GT4_HIGH_INVOICE_VOID_RATIO',
      severity: 'medium',
      title: '数电票作废/红冲比例偏高',
      metricSummary: `红冲/作废占比 ${((input.invoiceVoidOrCreditRatio ?? 0) * 100).toFixed(1)}%（预警阈值 25%）`,
      taxRegulationBasis: '全电发票风控系统异常开票监控',
      remediation: '规范开票审批与退货红字信息表留痕，防范触发授信额度下调或纳税信用降级。',
    });
  }
  if ((input.maxDenominationInvoiceRatio ?? 0) >= 0.6 || input.inputOutputCategoryMismatch) {
    alerts.push({
      code: 'GT4_INVOICE_ANOMALY_PATTERN',
      severity: 'high',
      title: '进销项品名背离或顶额开票占比异常（虚开监控红线）',
      metricSummary: `品名背离=${Boolean(input.inputOutputCategoryMismatch)}，顶额开票占比=${((input.maxDenominationInvoiceRatio ?? 0) * 100).toFixed(1)}%`,
      taxRegulationBasis: '金税四期进销项商品编码匹配与“暴力虚开”特征模型',
      remediation: '逐笔核查税收分类编码准确性及“合同流、资金流、货物流、发票流”四流合一证据链。',
    });
  }

  // 5. Payroll vs Social Security base mismatch (税费同管)
  if (input.iitDeclaredPayroll && input.socialSecurityBaseTotal && input.iitDeclaredPayroll > 0) {
    const ratio = input.socialSecurityBaseTotal / input.iitDeclaredPayroll;
    if (ratio < 0.75) {
      alerts.push({
        code: 'GT4_PAYROLL_SS_MISMATCH',
        severity: 'high',
        title: '社保缴费基数与个税申报工资总额严重背离',
        metricSummary: `社保基数总额 / 个税工资总额 = ${(ratio * 100).toFixed(1)}%（低于75%合规警戒线）`,
        taxRegulationBasis: '税务机关统一征收社保费“税费同管”数据比对机制',
        remediation: '核查是否按最低基数申报社保或存在补贴未并入基数情形，评估补缴与滞纳金敞口并制定合规过渡方案。',
      });
    }
  }

  const highCount = alerts.filter((a) => a.severity === 'high').length;
  const medCount = alerts.filter((a) => a.severity === 'medium').length;
  const healthScore = Math.max(0, 100 - highCount * 22 - medCount * 10);
  const riskGrade: GoldenTaxRiskResult['riskGrade'] =
    healthScore >= 85 ? 'A-Healthy' : healthScore >= 65 ? 'B-Watch' : healthScore >= 40 ? 'C-Elevated' : 'D-Critical';

  const reportMarkdown = [
    `# 金税四期税务稽查风险体检报告（${input.entityName} · ${input.period}）`,
    '',
    `- **税务合规健康评分**：**${healthScore} / 100**（风险评级：${riskGrade}，高危 ${highCount} 项，中危 ${medCount} 项）`,
    '',
    ...alerts.flatMap((a, idx) => [
      `### ${idx + 1}. [${a.severity.toUpperCase()}] ${a.title}`,
      `- **量化指标**：${a.metricSummary}`,
      `- **监管依据**：${a.taxRegulationBasis}`,
      `- **自查整改建议**：${a.remediation}`,
      '',
    ]),
  ].join('\n');

  return {
    schemaVersion: 1,
    entityName: input.entityName,
    period: input.period,
    healthScore,
    riskGrade,
    alerts,
    reportMarkdown,
    disclaimer: '本金税四期风险体检基于公开税收征管规则与财务比率阈值生成，仅供企业内部税务自查参考，不构成税务机关稽查结论或正式鉴证报告。',
  };
}
