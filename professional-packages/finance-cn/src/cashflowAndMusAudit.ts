import Decimal from 'decimal.js';

export interface WeeklyCashflowRow {
  week: number;
  label?: string;
  inflow: number;
  outflow: number;
}

export interface TrialBalanceLine {
  accountCode: string;
  accountName: string;
  debit: number;
  credit: number;
}

export interface MusSamplingInput {
  bookValue: number;
  tolerableMisstatement: number;
  confidenceFactor?: number; // Default 3.0 (95% confidence, 0 expected misstatement)
  taints?: Array<{ itemId: string; bookAmount: number; auditAmount: number }>;
}

export interface CashflowAndMusInput {
  openingCash?: number;
  minimumCashBuffer?: number;
  weeks?: WeeklyCashflowRow[];
  trialBalance?: TrialBalanceLine[];
  mus?: MusSamplingInput;
}

export interface CashflowAndMusResult {
  schemaVersion: 1;
  rollingCashflow?: {
    openingCash: string;
    endingCash: string;
    minCashBalance: string;
    minCashWeek: number;
    financingGap: string;
    runwayAlert: boolean;
    weeklySchedule: Array<{
      week: number;
      label: string;
      inflow: string;
      outflow: string;
      netFlow: string;
      closingCash: string;
      belowBuffer: boolean;
    }>;
  };
  trialBalanceCheck?: {
    lineCount: number;
    totalDebit: string;
    totalCredit: string;
    difference: string;
    balanced: boolean;
  };
  musAudit?: {
    bookValue: string;
    tolerableMisstatement: string;
    confidenceFactor: string;
    sampleSize: number;
    samplingInterval: string;
    projectedMisstatement: string;
    basicPrecision: string;
    upperErrorLimit: string;
    materialityRisk: 'acceptable' | 'exceeds-tolerable';
  };
  reportMarkdown: string;
  disclaimer: string;
}

const DISCLAIMER = '13周滚动现金流、试算平衡校验及货币单元抽样（MUS）基于确定性公式与 Decimal 精度计算，仅供财务总监与审计复核参考，不构成法定审计报告。';

export function runCashflowTrialAndMus(input: CashflowAndMusInput): CashflowAndMusResult {
  const sections: string[] = ['## 现金流预测、试算平衡与货币单元抽样（MUS）工作底稿', ''];
  let rollingCashflow: CashflowAndMusResult['rollingCashflow'];
  let trialBalanceCheck: CashflowAndMusResult['trialBalanceCheck'];
  let musAudit: CashflowAndMusResult['musAudit'];

  if (Array.isArray(input.weeks) && input.weeks.length > 0) {
    let cash = new Decimal(input.openingCash ?? 0);
    const buffer = new Decimal(input.minimumCashBuffer ?? 0);
    let minBalance = cash;
    let minWeek = 0;
    const weeklySchedule = input.weeks.slice(0, 13).map((row, idx) => {
      const inflow = new Decimal(Number.isFinite(row.inflow) ? row.inflow : 0);
      const outflow = new Decimal(Number.isFinite(row.outflow) ? row.outflow : 0);
      const net = inflow.minus(outflow);
      cash = cash.plus(net);
      const weekNum = Number.isSafeInteger(row.week) && row.week > 0 ? row.week : idx + 1;
      if (cash.lessThan(minBalance)) {
        minBalance = cash;
        minWeek = weekNum;
      }
      return {
        week: weekNum,
        label: row.label?.trim() || `第${weekNum}周`,
        inflow: inflow.toFixed(2),
        outflow: outflow.toFixed(2),
        netFlow: net.toFixed(2),
        closingCash: cash.toFixed(2),
        belowBuffer: cash.lessThan(buffer),
      };
    });
    const gap = minBalance.lessThan(buffer) ? buffer.minus(minBalance) : new Decimal(0);
    rollingCashflow = {
      openingCash: new Decimal(input.openingCash ?? 0).toFixed(2),
      endingCash: cash.toFixed(2),
      minCashBalance: minBalance.toFixed(2),
      minCashWeek: minWeek,
      financingGap: gap.toFixed(2),
      runwayAlert: gap.greaterThan(0),
      weeklySchedule,
    };
    sections.push(
      `### ${weeklySchedule.length} 周滚动现金流预测`,
      `- 期初现金：**${rollingCashflow.openingCash}** ｜ 期末现金：**${rollingCashflow.endingCash}** ｜ 最低现金点：第 ${minWeek} 周（**${rollingCashflow.minCashBalance}**）`,
      `- 资金缺口（低于安全缓冲 ${buffer.toFixed(2)}）：**${rollingCashflow.financingGap}**${rollingCashflow.runwayAlert ? ' ⚠️' : ''}`,
      '',
      '| 周次 | 流入 | 流出 | 净流 | 期末现金 | 状态 |',
      '|------|-----:|-----:|-----:|---------:|------|',
      ...weeklySchedule.map((w) => `| ${w.label} | ${w.inflow} | ${w.outflow} | ${w.netFlow} | ${w.closingCash} | ${w.belowBuffer ? '低于缓冲' : '安全'} |`),
      '',
    );
  }

  if (Array.isArray(input.trialBalance) && input.trialBalance.length > 0) {
    let debit = new Decimal(0);
    let credit = new Decimal(0);
    for (const row of input.trialBalance) {
      debit = debit.plus(Number.isFinite(row.debit) ? row.debit : 0);
      credit = credit.plus(Number.isFinite(row.credit) ? row.credit : 0);
    }
    const diff = debit.minus(credit);
    trialBalanceCheck = {
      lineCount: input.trialBalance.length,
      totalDebit: debit.toFixed(2),
      totalCredit: credit.toFixed(2),
      difference: diff.toFixed(2),
      balanced: diff.abs().lessThanOrEqualTo('0.01'),
    };
    sections.push(
      '### 科目试算平衡校验',
      `- 科目行数：${trialBalanceCheck.lineCount} ｜ 借方合计：**${trialBalanceCheck.totalDebit}** ｜ 贷方合计：**${trialBalanceCheck.totalCredit}** ｜ 差额：**${trialBalanceCheck.difference}**（${trialBalanceCheck.balanced ? '已平衡' : '⚠️ 借贷不平'}）`,
      '',
    );
  }

  if (input.mus) {
    const bv = new Decimal(input.mus.bookValue);
    const tm = new Decimal(input.mus.tolerableMisstatement);
    const rf = new Decimal(input.mus.confidenceFactor ?? 3.0);
    if (bv.lessThanOrEqualTo(0) || tm.lessThanOrEqualTo(0) || rf.lessThanOrEqualTo(0)) {
      throw new Error('MUS 抽样要求 bookValue、tolerableMisstatement、confidenceFactor 均为正数');
    }
    const sampleSize = Math.max(1, bv.mul(rf).div(tm).ceil().toNumber());
    const interval = bv.div(sampleSize);
    let projected = new Decimal(0);
    for (const t of input.mus.taints ?? []) {
      const book = new Decimal(t.bookAmount);
      const audit = new Decimal(t.auditAmount);
      if (book.lessThanOrEqualTo(0)) continue;
      if (book.greaterThanOrEqualTo(interval)) {
        projected = projected.plus(book.minus(audit).abs());
      } else {
        const taintRatio = book.minus(audit).abs().div(book);
        projected = projected.plus(taintRatio.mul(interval));
      }
    }
    const basicPrecision = interval.mul(rf);
    const uel = basicPrecision.plus(projected);
    const risk: 'acceptable' | 'exceeds-tolerable' = uel.greaterThan(tm) ? 'exceeds-tolerable' : 'acceptable';
    musAudit = {
      bookValue: bv.toFixed(2),
      tolerableMisstatement: tm.toFixed(2),
      confidenceFactor: rf.toFixed(2),
      sampleSize,
      samplingInterval: interval.toFixed(2),
      projectedMisstatement: projected.toFixed(2),
      basicPrecision: basicPrecision.toFixed(2),
      upperErrorLimit: uel.toFixed(2),
      materialityRisk: risk,
    };
    sections.push(
      '### 货币单元抽样（MUS）计算',
      `- 账面总体：**${musAudit.bookValue}** ｜ 可容忍错报（TM）：**${musAudit.tolerableMisstatement}** ｜ 置信系数：**${musAudit.confidenceFactor}**`,
      `- 样本量：**${musAudit.sampleSize}** ｜ 抽样间距：**${musAudit.samplingInterval}**`,
      `- 推断错报：**${musAudit.projectedMisstatement}** ｜ 基础精确度：**${musAudit.basicPrecision}** ｜ 错报上限（UEL）：**${musAudit.upperErrorLimit}**（${risk === 'exceeds-tolerable' ? '⚠️ 超出可容忍错报' : '在可容忍范围内'}）`,
      '',
    );
  }

  if (!rollingCashflow && !trialBalanceCheck && !musAudit) {
    throw new Error('请至少提供 weeks（现金流）、trialBalance（试算平衡）或 mus（审计抽样）中的一项输入');
  }

  sections.push(`> ${DISCLAIMER}`);
  return {
    schemaVersion: 1,
    ...(rollingCashflow ? { rollingCashflow } : {}),
    ...(trialBalanceCheck ? { trialBalanceCheck } : {}),
    ...(musAudit ? { musAudit } : {}),
    reportMarkdown: sections.join('\n'),
    disclaimer: DISCLAIMER,
  };
}
