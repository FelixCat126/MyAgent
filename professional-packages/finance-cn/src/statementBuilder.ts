import type {
  FinanceAccount,
  FinanceCashFlowBalance,
  FinanceClosePolicy,
  FinancePriorPeriodActivity,
  FinanceTrialBalanceRow,
} from './accounting-types';
import type { CnyAmount, FinancePeriod, FinanceSourceRef } from './types';
import { buildStatementComparison, comparisonMetadata, type StatementComparisonCell, type StatementComparisonMetadata } from './comparison';
import { subtractCny, sumCny } from './money';
import {
  BALANCE_SHEET_LINES,
  INCOME_STATEMENT_LINES,
  CASH_FLOW_CATEGORY_LABEL,
  type BalanceSheetLineDef,
  type CashFlowCategory,
  type IncomeStatementLineDef,
} from './statementModel';

/**
 * Assemble the formal three-statement WORKPAPERS from the trial balance and the
 * explicit statement mappings, using the structural taxonomy. The existing
 * single-period workpapers are left untouched for backward compatibility; these
 * builders add comparison columns, liquidity subtotals and a multi-step income
 * statement. Output remains an internal workpaper — never a statutory statement
 * or an audit conclusion. Account assignment is never guessed: a taxonomy line
 * only aggregates the accounts the user explicitly mapped to it.
 */

export interface StatementCell {
  /** closing amount (current period-end) */
  closing: CnyAmount;
  /** opening amount (prior period-end / comparison column) */
  opening: CnyAmount;
  accountCodes: string[];
  /** Optional comparison to the prior period, never inferred from opening alone. */
  comparison?: StatementComparisonCell;
  sourceRefs: FinanceSourceRef[];
}

export interface BalanceSheetLine extends StatementCell {
  item: string;
  label: string;
  side: BalanceSheetLineDef['side'];
  liquidity: BalanceSheetLineDef['liquidity'];
  line: number;
  kind: BalanceSheetLineDef['kind'];
}

export interface BalanceSheetStatement {
  kind: 'workpaper';
  statement: 'balance-sheet';
  lines: BalanceSheetLine[];
  totalCurrentAssets: StatementCell;
  totalNonCurrentAssets: StatementCell;
  totalAssets: StatementCell;
  totalCurrentLiabilities: StatementCell;
  totalNonCurrentLiabilities: StatementCell;
  totalLiabilities: StatementCell;
  totalEquity: StatementCell;
  totalLiabilitiesAndEquity: StatementCell;
  /** closing assets − closing liabilitiesAndEquity. */
  difference: CnyAmount;
  /** opening assets − opening liabilitiesAndEquity (opening comparison column only). */
  openingDifference: CnyAmount;
  /** Comparison is available only when authoritative prior-period inputs exist. */
  comparison: StatementComparisonMetadata;
  conserved: boolean;
  /** Lines the user mapped that are absent from the taxonomy (kept visible). */
  unmappedItems: string[];
}

export interface IncomeStatementLine extends StatementCell {
  item: string;
  label: string;
  side: IncomeStatementLineDef['side'];
  line: number;
  kind: IncomeStatementLineDef['kind'];
}

export interface IncomeStatementStatement {
  kind: 'workpaper';
  statement: 'income-statement';
  lines: IncomeStatementLine[];
  operatingProfit: CnyAmount;
  totalProfit: CnyAmount;
  netProfit: CnyAmount;
  comparison: StatementComparisonMetadata;
  conserved: boolean;
}

const ZERO: CnyAmount = '0.00';

/** closing − opening net per account, signed by the account's normal direction. */
function netAmount(debit: CnyAmount, credit: CnyAmount, debitNature: boolean): CnyAmount {
  return debitNature ? subtractCny(debit, credit) : subtractCny(credit, debit);
}

export function buildBalanceSheetStatement(input: {
  accounts: readonly FinanceAccount[];
  trialBalance: readonly FinanceTrialBalanceRow[];
  closePolicy: FinanceClosePolicy;
  period?: FinancePeriod;
  priorPeriodActivity?: FinancePriorPeriodActivity;
  /** 本期净利润，计入 currentEarningsItem（未分配利润）一次。 */
  netProfit: CnyAmount;
}): BalanceSheetStatement {
  const { accounts, trialBalance, closePolicy, netProfit, period, priorPeriodActivity } = input;
  const accountByCode = new Map(accounts.map((a) => [a.code, a]));
  const trialByCode = new Map(trialBalance.map((row) => [row.accountCode, row]));
  const mappingsByItem = new Map<string, string[]>();
  for (const mapping of closePolicy.statementMappings) {
    if (mapping.statement !== 'balance-sheet') continue;
    const list = mappingsByItem.get(mapping.item) ?? [];
    list.push(mapping.accountCode);
    mappingsByItem.set(mapping.item, list);
  }

  const cellFor = (def: BalanceSheetLineDef): StatementCell => {
    const accountCodes = mappingsByItem.get(def.item) ?? [];
    let closing = ZERO;
    let opening = ZERO;
    const sourceRefs: FinanceSourceRef[] = [];
    for (const code of accountCodes) {
      const trial = trialByCode.get(code);
      const account = accountByCode.get(code);
      if (!trial || !account) continue;
      const debitNature = account.normalDirection === 'debit';
      closing = sumCny([closing, netAmount(trial.closingDebit, trial.closingCredit, debitNature)]);
      opening = sumCny([opening, netAmount(trial.openingDebit, trial.openingCredit, debitNature)]);
      sourceRefs.push(...trial.sourceRefs);
    }
    return {
      closing, opening, accountCodes: [...accountCodes].sort(), sourceRefs,
      ...(priorPeriodActivity ? { comparison: buildStatementComparison(closing, opening, sourceRefs) } : {}),
    };
  };

  const lines: BalanceSheetLine[] = BALANCE_SHEET_LINES.map((def) => ({
    item: def.item, label: def.label, side: def.side, liquidity: def.liquidity, line: def.line, kind: def.kind,
    ...cellFor(def),
  }));
  // 本期净利润计入未分配利润（currentEarningsItem）一次，否则资产≠负债+权益。
  const earningsLine = lines.find((line) => line.item === closePolicy.currentEarningsItem);
  if (earningsLine) earningsLine.closing = sumCny([earningsLine.closing, netProfit]);
  const sumLines = (predicate: (line: BalanceSheetLine) => boolean, kind: BalanceSheetLineDef['kind']): StatementCell => {
    const matched = lines.filter((line) => line.kind === 'detail' && predicate(line));
    let closing = ZERO;
    let opening = ZERO;
    const accountCodes: string[] = [];
    const sourceRefs: FinanceSourceRef[] = [];
    for (const line of matched) {
      closing = sumCny([closing, line.closing]);
      opening = sumCny([opening, line.opening]);
      accountCodes.push(...line.accountCodes);
      sourceRefs.push(...line.sourceRefs);
    }
    void kind;
    return {
      closing, opening, accountCodes: [...new Set(accountCodes)].sort(), sourceRefs,
      ...(priorPeriodActivity ? { comparison: buildStatementComparison(closing, opening, sourceRefs) } : {}),
    };
  };

  const totalCurrentAssets = sumLines((l) => l.side === 'asset' && l.liquidity === 'current', 'subtotal');
  const totalNonCurrentAssets = sumLines((l) => l.side === 'asset' && l.liquidity === 'non-current', 'subtotal');
  const totalAssets = sumLines((l) => l.side === 'asset', 'total');
  const totalCurrentLiabilities = sumLines((l) => l.side === 'liability' && l.liquidity === 'current', 'subtotal');
  const totalNonCurrentLiabilities = sumLines((l) => l.side === 'liability' && l.liquidity === 'non-current', 'subtotal');
  const totalLiabilities = sumLines((l) => l.side === 'liability', 'total');
  const totalEquity = sumLines((l) => l.side === 'equity', 'subtotal');

  const totalLiabilitiesAndEquity: StatementCell = {
    closing: sumCny([totalLiabilities.closing, totalEquity.closing]),
    opening: sumCny([totalLiabilities.opening, totalEquity.opening]),
    accountCodes: [...new Set([...totalLiabilities.accountCodes, ...totalEquity.accountCodes])].sort(),
    sourceRefs: [...totalLiabilities.sourceRefs, ...totalEquity.sourceRefs],
    ...(priorPeriodActivity ? { comparison: buildStatementComparison(
      sumCny([totalLiabilities.closing, totalEquity.closing]),
      sumCny([totalLiabilities.opening, totalEquity.opening]),
      [...totalLiabilities.sourceRefs, ...totalEquity.sourceRefs],
    ) } : {}),
  };
  const difference = subtractCny(totalAssets.closing, totalLiabilitiesAndEquity.closing);
  const openingDifference = subtractCny(totalAssets.opening, totalLiabilitiesAndEquity.opening);

  // Aggregate cells belong in the actual statement rows too, not only in the independent
  // scalar totals. Otherwise XLSX detail rows can show 0.00 while the summary is correct.
  const aggregateByItem = new Map<string, StatementCell>([
    ['total-current-assets', totalCurrentAssets],
    ['total-non-current-assets', totalNonCurrentAssets],
    ['total-assets', totalAssets],
    ['total-current-liabilities', totalCurrentLiabilities],
    ['total-non-current-liabilities', totalNonCurrentLiabilities],
    ['total-liabilities', totalLiabilities],
    ['total-equity', totalEquity],
    ['total-liabilities-and-equity', totalLiabilitiesAndEquity],
  ]);
  for (const line of lines) {
    const aggregate = aggregateByItem.get(line.item);
    if (line.kind !== 'detail' && aggregate) Object.assign(line, aggregate);
  }

  const taxonomyItems = new Set(BALANCE_SHEET_LINES.map((line) => line.item));
  const unmappedItems = [...mappingsByItem.keys()].filter((item) => !taxonomyItems.has(item)).sort();

  return {
    kind: 'workpaper', statement: 'balance-sheet', lines,
    totalCurrentAssets, totalNonCurrentAssets, totalAssets,
    totalCurrentLiabilities, totalNonCurrentLiabilities, totalLiabilities,
    totalEquity, totalLiabilitiesAndEquity, difference, openingDifference,
    comparison: comparisonMetadata(period, priorPeriodActivity?.period),
    conserved: difference === ZERO && openingDifference === ZERO, unmappedItems,
  };
}

export function buildIncomeStatementStatement(input: {
  accounts: readonly FinanceAccount[];
  trialBalance: readonly FinanceTrialBalanceRow[];
  closePolicy: FinanceClosePolicy;
  period?: FinancePeriod;
  priorPeriodActivity?: FinancePriorPeriodActivity;
}): IncomeStatementStatement {
  const { accounts, trialBalance, closePolicy, period, priorPeriodActivity } = input;
  const accountByCode = new Map(accounts.map((a) => [a.code, a]));
  const trialByCode = new Map(trialBalance.map((row) => [row.accountCode, row]));
  const mappingsByItem = new Map<string, string[]>();
  for (const mapping of closePolicy.statementMappings) {
    if (mapping.statement !== 'income-statement') continue;
    const list = mappingsByItem.get(mapping.item) ?? [];
    list.push(mapping.accountCode);
    mappingsByItem.set(mapping.item, list);
  }

  const priorByItem = new Map((priorPeriodActivity?.incomeItems ?? []).map((item) => [item.item, item]));

  const lines: IncomeStatementLine[] = INCOME_STATEMENT_LINES.map((def) => {
    const accountCodes = mappingsByItem.get(def.item) ?? [];
    let closing = ZERO;
    let opening = ZERO;
    const sourceRefs: FinanceSourceRef[] = [];
    for (const code of accountCodes) {
      const trial = trialByCode.get(code);
      const account = accountByCode.get(code);
      if (!trial || !account) continue;
      // Income statement uses period activity, not balances.
      const debitNature = account.normalDirection === 'debit';
      closing = sumCny([closing, netAmount(trial.periodDebit, trial.periodCredit, debitNature)]);
      opening = sumCny([opening, netAmount(trial.openingDebit, trial.openingCredit, debitNature)]);
      sourceRefs.push(...trial.sourceRefs);
    }
    const prior = priorByItem.get(def.item);
    if (priorPeriodActivity && def.kind === 'detail' && !prior) throw new Error(`比较期利润表缺少项目 ${def.item}`);
    return {
      item: def.item, label: def.label, side: def.side, line: def.line, kind: def.kind,
      closing, opening, accountCodes: [...accountCodes].sort(), sourceRefs,
      ...(prior ? { comparison: buildStatementComparison(closing, prior.amount, [prior.source]) } : {}),
    };
  });

  const sumItems = (items: readonly string[], side: IncomeStatementLineDef['side']): CnyAmount => {
    const matched = lines.filter((line) => items.includes(line.item) && line.side === side);
    return sumCny(matched.map((line) => line.closing));
  };
  // 营业利润 = 营业收入 − 营业成本 − 税金及附加 − 销售/管理/研发/财务费用 + 其他收益 + 投资收益
  const operatingRevenue = sumItems(['operating-revenue', 'other-income', 'investment-income'], 'income');
  const operatingExpense = sumItems(['operating-cost', 'taxes-and-surcharges', 'selling-expenses', 'admin-expenses', 'rd-expenses', 'financial-expenses'], 'expense');
  const operatingProfit = subtractCny(operatingRevenue, operatingExpense);
  // 利润总额 = 营业利润 + 营业外收入 − 营业外支出
  const nonOperatingIncome = sumItems(['non-operating-income'], 'income');
  const nonOperatingExpense = sumItems(['non-operating-expense'], 'expense');
  const totalProfit = subtractCny(sumCny([operatingProfit, nonOperatingIncome]), nonOperatingExpense);
  // 净利润 = 利润总额 − 所得税费用
  const incomeTax = sumItems(['income-tax-expense'], 'expense');
  const netProfit = subtractCny(totalProfit, incomeTax);

  const sumOpeningItems = (items: readonly string[], side: IncomeStatementLineDef['side']): CnyAmount => {
    const matched = lines.filter((line) => items.includes(line.item) && line.side === side);
    return sumCny(matched.map((line) => line.opening));
  };
  const sumPriorItems = (items: readonly string[]): CnyAmount => priorPeriodActivity ? sumCny(items.map((item) => priorByItem.get(item)!.amount)) : ZERO;
  const openingOperatingRevenue = sumOpeningItems(['operating-revenue', 'other-income', 'investment-income'], 'income');
  const openingOperatingExpense = sumOpeningItems(['operating-cost', 'taxes-and-surcharges', 'selling-expenses', 'admin-expenses', 'rd-expenses', 'financial-expenses'], 'expense');
  const openingOperatingProfit = subtractCny(openingOperatingRevenue, openingOperatingExpense);
  const openingTotalProfit = subtractCny(
    sumCny([openingOperatingProfit, sumOpeningItems(['non-operating-income'], 'income')]),
    sumOpeningItems(['non-operating-expense'], 'expense'),
  );
  const openingNetProfit = subtractCny(openingTotalProfit, sumOpeningItems(['income-tax-expense'], 'expense'));
  const priorOperatingRevenue = sumPriorItems(['operating-revenue', 'other-income', 'investment-income']);
  const priorOperatingExpense = sumPriorItems(['operating-cost', 'taxes-and-surcharges', 'selling-expenses', 'admin-expenses', 'rd-expenses', 'financial-expenses']);
  const priorOperatingProfit = subtractCny(priorOperatingRevenue, priorOperatingExpense);
  const priorTotalProfit = subtractCny(
    sumCny([priorOperatingProfit, sumPriorItems(['non-operating-income'])]),
    sumPriorItems(['non-operating-expense']),
  );
  const priorNetProfit = subtractCny(priorTotalProfit, sumPriorItems(['income-tax-expense']));
  const assignComputed = (item: string, closing: CnyAmount, opening: CnyAmount, detailItems: readonly string[], prior?: CnyAmount): void => {
    const target = lines.find((line) => line.item === item);
    if (!target) return;
    const details = lines.filter((line) => line.kind === 'detail' && detailItems.includes(line.item));
    const comparison = priorPeriodActivity && prior !== undefined ? buildStatementComparison(
      closing, prior, details.map((line) => priorByItem.get(line.item)!.source),
    ) : undefined;
    Object.assign(target, {
      closing, opening,
      accountCodes: [...new Set(details.flatMap((line) => line.accountCodes))].sort(),
      sourceRefs: details.flatMap((line) => line.sourceRefs),
      ...(comparison ? { comparison } : {}),
    });
  };
  assignComputed('operating-profit', operatingProfit, openingOperatingProfit, [
    'operating-revenue', 'other-income', 'investment-income', 'operating-cost', 'taxes-and-surcharges',
    'selling-expenses', 'admin-expenses', 'rd-expenses', 'financial-expenses',
  ], priorOperatingProfit);
  assignComputed('total-profit', totalProfit, openingTotalProfit, [
    'operating-revenue', 'other-income', 'investment-income', 'operating-cost', 'taxes-and-surcharges',
    'selling-expenses', 'admin-expenses', 'rd-expenses', 'financial-expenses', 'non-operating-income', 'non-operating-expense',
  ], priorTotalProfit);
  assignComputed('net-profit', netProfit, openingNetProfit, INCOME_STATEMENT_LINES.filter((line) => line.kind === 'detail').map((line) => line.item), priorNetProfit);

  return {
    kind: 'workpaper', statement: 'income-statement', lines,
    operatingProfit, totalProfit, netProfit,
    comparison: comparisonMetadata(period, priorPeriodActivity?.period),
    conserved: netProfit === subtractCny(totalProfit, incomeTax),
  };
}

/** 现金流量表明细行（带三分类）。 */
export interface CashFlowStatementLine extends FinanceCashFlowBalance {
  category: CashFlowCategory;
}

export interface CashFlowCategoryTotal {
  category: CashFlowCategory;
  label: string;
  inflow: CnyAmount;
  outflow: CnyAmount;
  net: CnyAmount;
  prior?: { inflow: CnyAmount; outflow: CnyAmount; net: CnyAmount };
  comparison?: StatementComparisonCell;
  priorSourceRefs?: FinanceSourceRef[];
}

/** 间接法调整项（用户显式提供来源，引擎不虚构折旧/往来变动）。 */
export interface CashFlowIndirectAdjustment {
  label: string;
  amount: CnyAmount;
  sourceRefs: FinanceSourceRef[];
}

export interface CashFlowStatement {
  kind: 'workpaper';
  statement: 'cash-flow';
  lines: CashFlowStatementLine[];
  categoryTotals: CashFlowCategoryTotal[];
  /** 经营+投资+筹资净额合计 = 现金及现金等价物净增加额。 */
  netIncrease: CnyAmount;
  comparison: StatementComparisonMetadata;
  netIncreaseComparison?: StatementComparisonCell;
  /** 间接法补充资料：净利润调节为经营活动现金流量。 */
  indirect?: {
    netProfit: CnyAmount;
    adjustments: CashFlowIndirectAdjustment[];
    operatingCashFlow: CnyAmount;
    /** 间接法经营现金流 − 直接法经营现金流净额。 */
    difference: CnyAmount;
    conserved: boolean;
  };
  conserved: boolean;
}

export function buildCashFlowStatement(input: {
  cashFlows: readonly FinanceCashFlowBalance[];
  closePolicy: FinanceClosePolicy;
  netProfit: CnyAmount;
  period?: FinancePeriod;
  priorPeriodActivity?: FinancePriorPeriodActivity;
  /** 间接法调整项须用户显式提供并带来源；缺省则不生成间接法补充资料。 */
  indirectAdjustments?: readonly CashFlowIndirectAdjustment[];
}): CashFlowStatement {
  const { cashFlows, closePolicy, netProfit, indirectAdjustments, period, priorPeriodActivity } = input;
  const categoryByCode = new Map(closePolicy.cashFlowItems.map((item) => [item.code, item.category ?? 'operating']));
  const lines: CashFlowStatementLine[] = cashFlows.map((flow) => ({
    ...flow, category: categoryByCode.get(flow.code) ?? 'operating',
  }));
  const categoryTotals: CashFlowCategoryTotal[] = (['operating', 'investing', 'financing'] as const).map((category) => {
    const matched = lines.filter((line) => line.category === category);
    const inflow = sumCny(matched.map((line) => line.inflow));
    const outflow = sumCny(matched.map((line) => line.outflow));
    const net = subtractCny(inflow, outflow);
    const priorLines = (priorPeriodActivity?.cashFlowItems ?? []).filter((item) => categoryByCode.get(item.code) === category);
    const priorInflow = sumCny(priorLines.filter((line) => closePolicy.cashFlowItems.find((item) => item.code === line.code)?.direction === 'inflow').map((line) => line.amount));
    const priorOutflow = sumCny(priorLines.filter((line) => closePolicy.cashFlowItems.find((item) => item.code === line.code)?.direction === 'outflow').map((line) => line.amount));
    const priorNet = subtractCny(priorInflow, priorOutflow);
    const comparison = priorPeriodActivity
      ? buildStatementComparison(net, priorNet, priorLines.map((line) => line.source))
      : undefined;
    return {
      category, label: CASH_FLOW_CATEGORY_LABEL[category], inflow, outflow, net,
      ...(priorPeriodActivity ? {
        prior: { inflow: priorInflow, outflow: priorOutflow, net: priorNet },
        comparison, priorSourceRefs: priorLines.map((line) => line.source),
      } : {}),
    };
  });
  const netIncrease = sumCny(categoryTotals.map((total) => total.net));
  const priorNetIncrease = priorPeriodActivity ? sumCny(categoryTotals.map((total) => total.prior!.net)) : undefined;
  const netIncreaseComparison = priorNetIncrease === undefined ? undefined : buildStatementComparison(
    netIncrease, priorNetIncrease, priorPeriodActivity!.cashFlowItems.map((item) => item.source),
  );

  let indirect: CashFlowStatement['indirect'];
  if (indirectAdjustments) {
    const adjustmentTotal = sumCny(indirectAdjustments.map((item) => item.amount));
    const operatingCashFlow = sumCny([netProfit, adjustmentTotal]);
    const directOperating = categoryTotals.find((total) => total.category === 'operating')!.net;
    const difference = subtractCny(operatingCashFlow, directOperating);
    indirect = {
      netProfit, adjustments: [...indirectAdjustments], operatingCashFlow,
      difference, conserved: difference === '0.00',
    };
  }
  return {
    kind: 'workpaper', statement: 'cash-flow', lines, categoryTotals, netIncrease,
    comparison: comparisonMetadata(period, priorPeriodActivity?.period),
    ...(netIncreaseComparison ? { netIncreaseComparison } : {}),
    ...(indirect ? { indirect } : {}),
    conserved: netIncrease === sumCny(categoryTotals.map((total) => total.net)),
  };
}
