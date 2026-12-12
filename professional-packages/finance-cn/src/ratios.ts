import type {
  FinanceBalanceSheetWorkpaper,
  FinanceIncomeStatementWorkpaper,
} from './accounting-types';
import type { FinanceSourceRef } from './types';
import { add, canonicalNumber, div, mul, sub, type Numeric } from './financialMath';

/**
 * Financial ratios derived from the accounting-close workpapers. Every ratio
 * exposes its numerator/denominator operands and source refs so each result can
 * be reconciled against the underlying statement items (including CPA formula
 * rearrangements). Ratios never invent account assignments: detail ratios read
 * only statement items the user explicitly mapped in the detail policy.
 */

export interface FinanceRatioOperand {
  label: string;
  amount: Numeric;
  /** Statement items that fed this operand. */
  items: string[];
  sourceRefs: FinanceSourceRef[];
}

export interface FinanceRatioResult {
  code: string;
  label: string;
  /** Human-readable formula, e.g. "流动资产 / 流动负债". */
  formula: string;
  /** Ratio value as a decimal string; "12.50%" is mul(result,100) at the presentation layer. */
  value: Numeric | null;
  numerator?: FinanceRatioOperand;
  denominator?: FinanceRatioOperand;
  /** Set when the ratio cannot be computed (missing mapping, zero denominator). */
  unavailableReason?: string;
  /** e.g. "平均余额" when a prior period fed an average, or "期末余额" otherwise. */
  basis?: string;
}

/** Maps a detail operand to the balance-sheet/income statement items that feed it. */
export interface FinanceRatioDetailPolicy {
  currentAssets?: readonly string[];
  currentLiabilities?: readonly string[];
  inventory?: readonly string[];
  accountsReceivable?: readonly string[];
  accountsPayable?: readonly string[];
  cashAndEquivalents?: readonly string[];
  costOfSales?: readonly string[];
  interestExpense?: readonly string[];
}

export interface FinanceRatioInput {
  balanceSheet: FinanceBalanceSheetWorkpaper;
  incomeStatement: FinanceIncomeStatementWorkpaper;
  /** Optional prior-period workpapers enable average-balance ratios. */
  priorBalanceSheet?: FinanceBalanceSheetWorkpaper;
  priorIncomeStatement?: FinanceIncomeStatementWorkpaper;
  detailPolicy?: FinanceRatioDetailPolicy;
  /** Civil days in the period, for turnover-day ratios. */
  periodDays: number;
}

function sumItems(
  workpaper: FinanceBalanceSheetWorkpaper | FinanceIncomeStatementWorkpaper,
  itemNames: readonly string[],
): FinanceRatioOperand {
  const matched = workpaper.items.filter((item) => itemNames.includes(item.item));
  const missing = itemNames.filter((name) => !matched.some((item) => item.item === name));
  if (missing.length) throw new Error(`比率取数项目在底稿中不存在：${missing.join('、')}`);
  let total: Numeric = '0';
  const sourceRefs: FinanceSourceRef[] = [];
  for (const item of matched) {
    total = add(total, item.amount);
    for (const ref of item.sourceRefs) sourceRefs.push(ref);
  }
  return { label: itemNames.join('+'), amount: canonicalNumber(total), items: [...itemNames], sourceRefs };
}

function scalarOperand(label: string, amount: Numeric, sourceRefs: FinanceSourceRef[] = []): FinanceRatioOperand {
  return { label, amount: canonicalNumber(amount), items: [label], sourceRefs };
}

function ratio(
  code: string,
  label: string,
  formula: string,
  numerator: FinanceRatioOperand | undefined,
  denominator: FinanceRatioOperand | undefined,
  basis?: string,
): FinanceRatioResult {
  if (!numerator || !denominator) {
    return { code, label, formula, value: null, numerator, denominator, basis, unavailableReason: '缺少取数映射' };
  }
  if (canonicalNumber(denominator.amount) === '0') {
    return { code, label, formula, value: null, numerator, denominator, basis, unavailableReason: '分母为零，比率无意义' };
  }
  return { code, label, formula, value: div(numerator.amount, denominator.amount, 6), numerator, denominator, basis };
}

export function calculateFinancialRatios(input: FinanceRatioInput): FinanceRatioResult[] {
  const { balanceSheet: bs, incomeStatement: is, priorBalanceSheet: pbs, detailPolicy = {}, periodDays } = input;
  if (!Number.isInteger(periodDays) || periodDays <= 0) throw new Error(`期间天数必须是正整数：${periodDays}`);
  const results: FinanceRatioResult[] = [];

  // --- Zero-configuration ratios from workpaper aggregates ---
  const assets = scalarOperand('资产总计', bs.assets);
  const liabilities = scalarOperand('负债合计', bs.liabilities);
  const equity = scalarOperand('所有者权益合计', bs.equity);
  const income = scalarOperand('收入合计', is.income);
  const profit = scalarOperand('净利润', is.profit);

  results.push(ratio('debt-to-assets', '资产负债率', '负债合计 / 资产总计', liabilities, assets));
  results.push(ratio('equity-multiplier', '权益乘数', '资产总计 / 所有者权益合计', assets, equity));
  results.push(ratio('debt-to-equity', '产权比率', '负债合计 / 所有者权益合计', liabilities, equity));
  results.push(ratio('net-profit-margin', '营业净利率', '净利润 / 收入合计', profit, income));

  // Average-balance profitability ratios (ROA / ROE) use the mean when a prior period exists.
  const avgAssets = pbs
    ? scalarOperand('平均资产总计', div(add(bs.assets, pbs.assets), '2', 6))
    : assets;
  const avgEquity = pbs
    ? scalarOperand('平均所有者权益', div(add(bs.equity, pbs.equity), '2', 6))
    : equity;
  const avgBasis = pbs ? '平均余额' : '期末余额';
  results.push(ratio('return-on-assets', '总资产净利率', '净利润 / 平均资产总计', profit, avgAssets, avgBasis));
  results.push(ratio('return-on-equity', '权益净利率(ROE)', '净利润 / 平均所有者权益', profit, avgEquity, avgBasis));

  // DuPont three-factor decomposition: ROE = net margin × total-asset turnover × equity multiplier.
  const assetTurnover = ratio('total-asset-turnover', '总资产周转率', '收入合计 / 平均资产总计', income, avgAssets, avgBasis);
  results.push(assetTurnover);
  const margin = results.find((r) => r.code === 'net-profit-margin');
  const multiplier = results.find((r) => r.code === 'equity-multiplier');
  if (margin?.value != null && assetTurnover.value != null && multiplier?.value != null) {
    const dupont = mul(mul(margin.value, assetTurnover.value), multiplier.value);
    results.push({
      code: 'dupont-roe', label: '杜邦分解 ROE', formula: '营业净利率 × 总资产周转率 × 权益乘数',
      value: canonicalNumber(dupont), basis: avgBasis,
      numerator: scalarOperand('三因子乘积', dupont),
    });
  }

  // --- Detail ratios requiring explicit item mappings ---
  const detail = (
    code: string, label: string, formula: string,
    numKey: keyof FinanceRatioDetailPolicy, denKey: keyof FinanceRatioDetailPolicy,
  ): void => {
    const numItems = detailPolicy[numKey];
    const denItems = detailPolicy[denKey];
    if (!numItems?.length || !denItems?.length) {
      results.push({ code, label, formula, value: null, unavailableReason: '未配置取数映射' });
      return;
    }
    results.push(ratio(code, label, formula, sumItems(bs, numItems), sumItems(bs, denItems)));
  };

  detail('current-ratio', '流动比率', '流动资产 / 流动负债', 'currentAssets', 'currentLiabilities');
  // Quick ratio = (current assets − inventory) / current liabilities.
  if (detailPolicy.currentAssets?.length && detailPolicy.currentLiabilities?.length && detailPolicy.inventory?.length) {
    const quickAssets = sub(sumItems(bs, detailPolicy.currentAssets).amount, sumItems(bs, detailPolicy.inventory).amount);
    results.push(ratio('quick-ratio', '速动比率', '(流动资产 − 存货) / 流动负债',
      scalarOperand('速动资产', quickAssets), sumItems(bs, detailPolicy.currentLiabilities)));
  } else {
    results.push({ code: 'quick-ratio', label: '速动比率', formula: '(流动资产 − 存货) / 流动负债', value: null, unavailableReason: '未配置取数映射' });
  }
  if (detailPolicy.cashAndEquivalents?.length && detailPolicy.currentLiabilities?.length) {
    results.push(ratio('cash-ratio', '现金比率', '货币资金 / 流动负债',
      sumItems(bs, detailPolicy.cashAndEquivalents), sumItems(bs, detailPolicy.currentLiabilities)));
  } else {
    results.push({ code: 'cash-ratio', label: '现金比率', formula: '货币资金 / 流动负债', value: null, unavailableReason: '未配置取数映射' });
  }

  // Turnover ratios with days. Average balances used when a prior period exists.
  const turnover = (
    code: string, label: string, itemKey: keyof FinanceRatioDetailPolicy, flowOperand: FinanceRatioOperand,
  ): void => {
    const itemNames = detailPolicy[itemKey];
    if (!itemNames?.length) {
      results.push({ code, label, formula: `${flowOperand.label} / 平均${label.replace(/周转率$/, '')}`, value: null, unavailableReason: '未配置取数映射' });
      return;
    }
    const current = sumItems(bs, itemNames);
    const prior = pbs ? sumItems(pbs, itemNames) : undefined;
    const avg = prior
      ? scalarOperand(`平均${current.label}`, div(add(current.amount, prior.amount), '2', 6))
      : current;
    const rate = ratio(code, label, `${flowOperand.label} / ${avg.label}`, flowOperand, avg, pbs ? '平均余额' : '期末余额');
    results.push(rate);
    if (rate.value != null && canonicalNumber(rate.value) !== '0') {
      results.push({
        code: `${code}-days`, label: `${label.replace(/周转率$/, '')}周转天数`, formula: `${periodDays} / ${label}`,
        value: div(String(periodDays), rate.value, 2), numerator: scalarOperand('期间天数', String(periodDays)), denominator: avg,
      });
    }
  };
  turnover('receivables-turnover', '应收账款周转率', 'accountsReceivable', income);
  turnover('inventory-turnover', '存货周转率', 'inventory',
    detailPolicy.costOfSales?.length ? sumItems(is, detailPolicy.costOfSales) : income);
  turnover('payables-turnover', '应付账款周转率', 'accountsPayable',
    detailPolicy.costOfSales?.length ? sumItems(is, detailPolicy.costOfSales) : income);

  // Interest coverage = EBIT / interest expense; EBIT approximated as profit + interest.
  if (detailPolicy.interestExpense?.length) {
    const interest = sumItems(is, detailPolicy.interestExpense);
    const ebit = add(profit.amount, interest.amount);
    results.push(ratio('interest-coverage', '利息保障倍数', '息税前利润 / 利息费用',
      scalarOperand('息税前利润(净利润+利息)', ebit), interest));
  } else {
    results.push({ code: 'interest-coverage', label: '利息保障倍数', formula: '息税前利润 / 利息费用', value: null, unavailableReason: '未配置取数映射' });
  }

  return results;
}
