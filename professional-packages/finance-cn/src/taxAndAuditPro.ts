import Decimal from 'decimal.js';
import { formatCny as fmt, toDecimal as d } from './tax/decimalHelpers';

export interface TemporaryDifferenceItem {
  label: string;
  /** Positive = deductible temporary difference (creates DTA); negative = taxable temporary difference (creates DTL) */
  openingDiff: number;
  closingDiff: number;
}

export interface NolLossBucket {
  originYear: number;
  remainingLoss: number;
  /** 5 years for ordinary entities, 10 years for high-tech/SME tech enterprises */
  carryforwardYears: 5 | 10;
}

export interface DeferredTaxAndEtrInput {
  entityName: string;
  taxYear: number;
  statutoryRate: number; // e.g. 0.25 or 0.15
  accountingProfit: number;
  currentTaxPayable: number;
  permanentDifferenceTaxImpact?: number;
  temporaryDifferences: TemporaryDifferenceItem[];
  nolBuckets?: NolLossBucket[];
}

export interface DeferredTaxAndEtrResult {
  schemaVersion: 1;
  entityName: string;
  taxYear: number;
  openingNetDtaOrDtl: string;
  closingNetDtaOrDtl: string;
  deferredTaxExpense: string; // positive = expense, negative = benefit
  totalIncomeTaxExpense: string;
  effectiveTaxRatePct: string;
  etrBridge: Array<{ item: string; amount: string }>;
  nolExpiryAlerts: Array<{ originYear: number; expiresYear: number; remainingLoss: string; expiringSoon: boolean }>;
  reportMarkdown: string;
  disclaimer: string;
}

const PRO_DISCLAIMER = '本递延所得税/ETR 与法证数字分析仅供企业内部财税与审计复核参考，不构成法定审计意见或鉴证报告。';

/**
 * CAS 18 / IAS 12 Deferred Tax (DTA/DTL) movement, Effective Tax Rate (ETR)
 * reconciliation bridge, and 5/10-year NOL carryforward expiration monitor.
 */
export function calculateDeferredTaxAndEtr(input: DeferredTaxAndEtrInput): DeferredTaxAndEtrResult {
  const rate = Decimal.max(0, Decimal.min(1, d(input.statutoryRate)));
  let openNet = new Decimal(0);
  let closeNet = new Decimal(0);
  for (const item of input.temporaryDifferences ?? []) {
    openNet = openNet.plus(d(item.openingDiff).mul(rate));
    closeNet = closeNet.plus(d(item.closingDiff).mul(rate));
  }
  // Decrease in net DTA creates deferred tax expense (+)
  const deferredTaxExpense = openNet.minus(closeNet);
  const currentTax = d(input.currentTaxPayable);
  const totalTaxExpense = currentTax.plus(deferredTaxExpense);
  const profit = d(input.accountingProfit);
  const etrPct = profit.abs().gt(0) ? totalTaxExpense.div(profit).mul(100) : new Decimal(0);
  const expectedTax = profit.mul(rate);
  const permImpact = d(input.permanentDifferenceTaxImpact ?? 0);
  const residual = totalTaxExpense.minus(expectedTax).minus(permImpact);

  const nolExpiryAlerts = (input.nolBuckets ?? [])
    .filter((b) => b.remainingLoss > 0)
    .sort((a, b) => a.originYear - b.originYear)
    .map((b) => {
      const expiresYear = b.originYear + b.carryforwardYears;
      return {
        originYear: b.originYear,
        expiresYear,
        remainingLoss: fmt(d(b.remainingLoss)),
        expiringSoon: expiresYear - input.taxYear <= 1,
      };
    });

  const etrBridge = [
    { item: '按法定税率计算的理论所得税', amount: fmt(expectedTax) },
    { item: '永久性差异纳税影响', amount: fmt(permImpact) },
    { item: '递延所得税变动与其他调节差', amount: fmt(residual) },
    { item: '所得税费用合计（当期+递延）', amount: fmt(totalTaxExpense) },
  ];

  const reportMarkdown = [
    `## 递延所得税（CAS 18）与有效税率调节桥：${input.entityName}（${input.taxYear}）`,
    '',
    `- **净递延所得税资产(+)/负债(-)**：期初 ${fmt(openNet)} → 期末 ${fmt(closeNet)}`,
    `- **当期所得税**：${fmt(currentTax)} ｜ **递延所得税费用**：${fmt(deferredTaxExpense)} ｜ **合计**：${fmt(totalTaxExpense)}`,
    `- **综合有效税率 ETR**：${etrPct.toFixed(2)}%（法定税率 ${rate.mul(100).toFixed(2)}%）`,
    ...(nolExpiryAlerts.length ? ['', '### 亏损弥补到期预警（FIFO）', ...nolExpiryAlerts.map((n) => `- ${n.originYear}年度亏损 ¥${n.remainingLoss} → **${n.expiresYear}年到期**${n.expiringSoon ? ' ⚠️ 临期作废！' : ''}`)] : []),
    '',
    `> ${PRO_DISCLAIMER}`,
  ].join('\n');

  return {
    schemaVersion: 1,
    entityName: input.entityName,
    taxYear: input.taxYear,
    openingNetDtaOrDtl: fmt(openNet),
    closingNetDtaOrDtl: fmt(closeNet),
    deferredTaxExpense: fmt(deferredTaxExpense),
    totalIncomeTaxExpense: fmt(totalTaxExpense),
    effectiveTaxRatePct: etrPct.toFixed(2),
    etrBridge,
    nolExpiryAlerts,
    reportMarkdown,
    disclaimer: PRO_DISCLAIMER,
  };
}

export interface BenfordAuditResult {
  schemaVersion: 1;
  sampleSize: number;
  chiSquare: number;
  mad: number; // Mean Absolute Deviation (Nigrini thresholds: <0.006 close, <0.012 acceptable, <0.015 marginally acceptable, >=0.015 nonconformity)
  conformity: 'close' | 'acceptable' | 'marginal' | 'nonconforming';
  digits: Array<{ digit: number; count: number; observedPct: number; expectedPct: number; diffPct: number }>;
  anomalyDigits: number[];
  reportMarkdown: string;
  disclaimer: string;
}

const BENFORD_EXPECTED = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((dgt) => Math.log10(1 + 1 / dgt));

/**
 * Forensic accounting Benford's Law first-digit anomaly detector (chi-square + Nigrini MAD).
 * Flags split invoices, fabricated round numbers, or approval-limit structuring.
 */
export function runBenfordDigitAudit(amounts: number[]): BenfordAuditResult {
  const counts = Array.from({ length: 9 }, () => 0);
  let validN = 0;
  for (const raw of amounts ?? []) {
    const abs = Math.abs(Number(raw));
    if (!Number.isFinite(abs) || abs === 0) continue;
    const lead = Number(abs.toExponential()[0]);
    if (lead >= 1 && lead <= 9) {
      counts[lead - 1] += 1;
      validN += 1;
    }
  }
  if (validN < 20) throw new Error('Benford 首位数字法证分析至少需要 20 笔非零有效金额');

  let chiSquare = 0;
  let madSum = 0;
  const anomalyDigits: number[] = [];
  const digits = counts.map((count, i) => {
    const expected = BENFORD_EXPECTED[i];
    const observed = count / validN;
    const expCount = validN * expected;
    chiSquare += ((count - expCount) ** 2) / expCount;
    const diff = observed - expected;
    madSum += Math.abs(diff);
    if (Math.abs(diff) >= 0.03) anomalyDigits.push(i + 1);
    return {
      digit: i + 1,
      count,
      observedPct: Number((observed * 100).toFixed(2)),
      expectedPct: Number((expected * 100).toFixed(2)),
      diffPct: Number((diff * 100).toFixed(2)),
    };
  });

  const mad = Number((madSum / 9).toFixed(5));
  const conformity: BenfordAuditResult['conformity'] =
    mad < 0.006 ? 'close' : mad < 0.012 ? 'acceptable' : mad < 0.015 ? 'marginal' : 'nonconforming';

  const reportMarkdown = [
    `## 法证审计：Benford 首位数字异常检测（有效样本 N=${validN}）`,
    '',
    `- **χ² = ${chiSquare.toFixed(2)}**（df=8）｜ **Nigrini MAD = ${mad}** ｜ **一致性评级**：**${conformity}**`,
    ...(anomalyDigits.length ? [`- ⚠️ **显著偏离首位数字（|偏差|≥3%）**：${anomalyDigits.join('、')}（建议重点抽查审批限额拆单与人工调账凭证）`] : ['- 各首位数字分布未见显著偏离。']),
    '',
    '| 首位数字 | 实际频次 | 实际占比% | Benford理论% | 偏差% |',
    '|----------|---------:|----------:|-------------:|------:|',
    ...digits.map((r) => `| ${r.digit} | ${r.count} | ${r.observedPct} | ${r.expectedPct} | ${r.diffPct} |`),
    '',
    `> ${PRO_DISCLAIMER}`,
  ].join('\n');

  return {
    schemaVersion: 1,
    sampleSize: validN,
    chiSquare: Number(chiSquare.toFixed(4)),
    mad,
    conformity,
    digits,
    anomalyDigits,
    reportMarkdown,
    disclaimer: PRO_DISCLAIMER,
  };
}
