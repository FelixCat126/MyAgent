import Decimal from 'decimal.js';
import { formatCny as fmt2 } from './tax/decimalHelpers';

export interface CfoDuPontAndWorkingCapitalInput {
  entityName: string;
  period: string;
  revenue: number;
  costOfGoodsSold: number;
  ebit: number;
  netIncome: number;
  totalAssets: number;
  currentAssets: number;
  currentLiabilities: number;
  totalLiabilities: number;
  shareholdersEquity: number;
  retainedEarnings: number;
  accountsReceivable: number;
  inventory: number;
  accountsPayable: number;
}

export interface ProjectInvestmentInput {
  projectName: string;
  /** 贴现率 / WACC（如 0.10 表示 10%） */
  discountRate: number;
  /** 各期现金流数组，t=0 为初始投资（通常为负数），t=1..N 为各年净现金流 */
  cashFlows: number[];
}

export interface CfoAdvisoryInput {
  financials?: CfoDuPontAndWorkingCapitalInput;
  investment?: ProjectInvestmentInput;
}

export interface CfoAdvisoryResult {
  schemaVersion: 1;
  dupont?: {
    netProfitMarginPct: string;
    assetTurnover: string;
    equityMultiplier: string;
    roePct: string;
    dsoDays: string;
    dioDays: string;
    dpoDays: string;
    cashConversionCycleDays: string;
    altmanZPrimeScore: string;
    distressZone: 'safe-zone' | 'grey-zone' | 'distress-zone';
  };
  investment?: {
    projectName: string;
    discountRatePct: string;
    npv: string;
    irrPct: string | null;
    staticPaybackYears: string | null;
    feasible: boolean;
  };
  reportMarkdown: string;
  disclaimer: string;
}

function solveIrr(cashFlows: number[]): number | null {
  if (cashFlows.length < 2) return null;
  const hasPos = cashFlows.some((c) => c > 0);
  const hasNeg = cashFlows.some((c) => c < 0);
  if (!hasPos || !hasNeg) return null;

  let r = 0.12;
  for (let iter = 0; iter < 60; iter += 1) {
    let npv = 0;
    let dNpv = 0;
    for (let t = 0; t < cashFlows.length; t += 1) {
      const denom = Math.pow(1 + r, t);
      if (!Number.isFinite(denom) || denom === 0) return null;
      npv += cashFlows[t] / denom;
      if (t > 0) dNpv -= (t * cashFlows[t]) / Math.pow(1 + r, t + 1);
    }
    if (Math.abs(npv) < 1e-7) return r;
    if (Math.abs(dNpv) < 1e-12) break;
    const next = r - npv / dNpv;
    if (!Number.isFinite(next) || next <= -0.95 || next > 10) break;
    r = next;
  }
  return Number.isFinite(r) ? r : null;
}

export function runCfoAdvisoryAnalysis(input: CfoAdvisoryInput): CfoAdvisoryResult {
  if (!input.financials && !input.investment) {
    throw new Error('CFO 业财税决策分析至少需要提供 financials 或 investment 参数');
  }

  const lines: string[] = ['# 业财税一体化 CFO 财务诊断与投融资测算报告', ''];
  let dupont: CfoAdvisoryResult['dupont'];
  let investment: CfoAdvisoryResult['investment'];

  if (input.financials) {
    const f = input.financials;
    const rev = new Decimal(f.revenue);
    const cogs = new Decimal(f.costOfGoodsSold);
    const ni = new Decimal(f.netIncome);
    const assets = new Decimal(f.totalAssets);
    const equity = new Decimal(f.shareholdersEquity);
    const liab = new Decimal(f.totalLiabilities);

    if (rev.lte(0) || assets.lte(0) || equity.lte(0)) {
      throw new Error('营业收入、总资产与股东权益必须为正数');
    }

    const npm = ni.div(rev);
    const turnover = rev.div(assets);
    const em = assets.div(equity);
    const roe = npm.mul(turnover).mul(em);

    const dso = new Decimal(f.accountsReceivable).div(rev).mul(365);
    const dio = cogs.gt(0) ? new Decimal(f.inventory).div(cogs).mul(365) : new Decimal(0);
    const dpo = cogs.gt(0) ? new Decimal(f.accountsPayable).div(cogs).mul(365) : new Decimal(0);
    const ccc = dio.plus(dso).minus(dpo);

    // Altman Z'-Score for private enterprises: 0.717*X1 + 0.847*X2 + 3.107*X3 + 0.420*X4 + 0.998*X5
    const x1 = new Decimal(f.currentAssets).minus(f.currentLiabilities).div(assets);
    const x2 = new Decimal(f.retainedEarnings).div(assets);
    const x3 = new Decimal(f.ebit).div(assets);
    const x4 = liab.gt(0) ? equity.div(liab) : new Decimal(5);
    const x5 = rev.div(assets);
    const zPrime = x1.mul('0.717').plus(x2.mul('0.847')).plus(x3.mul('3.107')).plus(x4.mul('0.420')).plus(x5.mul('0.998'));
    const distressZone: 'safe-zone' | 'grey-zone' | 'distress-zone' =
      zPrime.gt('2.9') ? 'safe-zone' : zPrime.gte('1.23') ? 'grey-zone' : 'distress-zone';

    dupont = {
      netProfitMarginPct: fmt2(npm.mul(100)),
      assetTurnover: fmt2(turnover),
      equityMultiplier: fmt2(em),
      roePct: fmt2(roe.mul(100)),
      dsoDays: fmt2(dso),
      dioDays: fmt2(dio),
      dpoDays: fmt2(dpo),
      cashConversionCycleDays: fmt2(ccc),
      altmanZPrimeScore: fmt2(zPrime),
      distressZone,
    };

    lines.push(
      `## 一、杜邦分析与营运资金效率（${f.entityName} · ${f.period}）`,
      `- **ROE（净资产收益率）**：**${dupont.roePct}%** = 净利率 ${dupont.netProfitMarginPct}% × 总资产周转率 ${dupont.assetTurnover} × 权益乘数 ${dupont.equityMultiplier}`,
      `- **现金循环周期（CCC）**：**${dupont.cashConversionCycleDays} 天**（存货周转 DIO ${dupont.dioDays} 天 + 应收周转 DSO ${dupont.dsoDays} 天 - 应付周转 DPO ${dupont.dpoDays} 天）`,
      `- **Altman Z'-Score 财务安全预警**：**${dupont.altmanZPrimeScore}**（区间：${distressZone}）`,
      '',
    );
  }

  if (input.investment) {
    const inv = input.investment;
    if (!Array.isArray(inv.cashFlows) || inv.cashFlows.length < 2) {
      throw new Error('投融资测算至少需要 2 期现金流（含 t=0 初始投资）');
    }
    const rate = new Decimal(inv.discountRate);
    let npv = new Decimal(0);
    for (let t = 0; t < inv.cashFlows.length; t += 1) {
      npv = npv.plus(new Decimal(inv.cashFlows[t]).div(rate.plus(1).pow(t)));
    }
    const irr = solveIrr(inv.cashFlows);

    // Static payback period
    let cum = new Decimal(inv.cashFlows[0]);
    let payback: string | null = null;
    if (cum.gte(0)) {
      payback = '0.00';
    } else {
      for (let t = 1; t < inv.cashFlows.length; t += 1) {
        const prevCum = cum;
        const cf = new Decimal(inv.cashFlows[t]);
        cum = cum.plus(cf);
        if (cum.gte(0) && cf.gt(0)) {
          const frac = prevCum.abs().div(cf);
          payback = fmt2(new Decimal(t - 1).plus(frac));
          break;
        }
      }
    }

    const feasible = npv.gt(0) && (irr === null || irr > inv.discountRate);
    investment = {
      projectName: inv.projectName,
      discountRatePct: fmt2(rate.mul(100)),
      npv: fmt2(npv),
      irrPct: irr !== null ? fmt2(new Decimal(irr).mul(100)) : null,
      staticPaybackYears: payback,
      feasible,
    };

    lines.push(
      `## 二、投融资项目评估（${inv.projectName}）`,
      `- **折现率 / WACC**：${investment.discountRatePct}%`,
      `- **净现值（NPV）**：**¥${investment.npv}**`,
      `- **内部收益率（IRR）**：**${investment.irrPct !== null ? `${investment.irrPct}%` : '无实数解'}**`,
      `- **静态投资回收期**：${investment.staticPaybackYears !== null ? `${investment.staticPaybackYears} 年` : '未在预测期内收回'}`,
      `- **财务可行性初判**：${feasible ? 'NPV > 0 且 IRR > 折现率，具备财务可行性' : 'NPV ≤ 0 或 IRR 低于折现率，建议审慎评估或优化现金流结构'}`,
      '',
    );
  }

  return {
    schemaVersion: 1,
    ...(dupont ? { dupont } : {}),
    ...(investment ? { investment } : {}),
    reportMarkdown: lines.join('\n'),
    disclaimer: '本 CFO 财务诊断与投融资 NPV/IRR 测算仅供内部经营分析参考，不构成投资建议、审计意见或法定鉴证报告。',
  };
}
