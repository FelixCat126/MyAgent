import { add, compare, max, min, multiply, quantize, subtract, sum } from './decimal';
import { compareText } from './normalize';
import { allocateResidual, roundingComponent } from './rounding';
import { candidateMessage, contextForRule, selectCorporateIncomeTaxRule, selectEffectiveRule } from './rules';
import { TraceRecorder } from './trace';
import type {
  EnterpriseSummary,
  EnterpriseTaxInput,
  ExpenseAmounts,
  ExpenseCalculation,
  ExpenseDeductionRule,
  ExpenseInput,
  RoundingComponent,
  TaxIssue,
  TaxPeriod,
  TaxRoundingPolicy,
  TaxRuleSet,
} from './types';

interface EnterpriseResult {
  expenses: ExpenseCalculation[];
  enterprise: EnterpriseSummary;
  rounding: RoundingComponent[];
  issues: TaxIssue[];
}

const ZERO_EXPENSE: ExpenseAmounts = {
  bookAmount: '0', baseDeduction: '0', additionalDeduction: '0', totalDeduction: '0', adjustmentIncrease: '0', adjustmentDecrease: '0',
};

function expenseIssue(input: ExpenseInput, code: string, message: string): TaxIssue {
  return {
    id: `${code}:${input.id}`,
    code,
    severity: 'error',
    resolution: code === 'EXPENSE_RULE_CONFLICT' ? 'revise' : 'review',
    message,
    lineIds: [input.id],
    sourceCells: input.sourceCells,
    fingerprint: '',
  };
}

function totalRaw(lines: readonly ExpenseCalculation[], field: keyof ExpenseAmounts): string {
  return sum(lines.map((line) => line.rawAmounts?.[field] ?? '0'));
}

function totalLine(lines: readonly ExpenseCalculation[], field: keyof ExpenseAmounts): string {
  return sum(lines.map((line) => line.lineAmounts?.[field] ?? '0'));
}

function cappedRaw(
  input: ExpenseInput,
  rule: ExpenseDeductionRule,
  enterprise: EnterpriseTaxInput,
  trace: TraceRecorder,
): { base: string; increase: string } {
  const candidates = [input.bookAmount];
  if (rule.costRate !== undefined) {
    candidates.push(trace.record('multiply', [input.bookAmount, rule.costRate], multiply(input.bookAmount, rule.costRate), `规则 ${rule.id} 的成本比例限额`));
  }
  if (rule.revenueRate !== undefined) {
    candidates.push(trace.record('multiply', [enterprise.revenueAmount.amount, rule.revenueRate], multiply(enterprise.revenueAmount.amount, rule.revenueRate), `规则 ${rule.id} 的收入比例限额；收入来源于 ${enterprise.revenueAmount.sourceCell.address}`));
  }
  if (rule.fixedLimit !== undefined) candidates.push(rule.fixedLimit);
  const cap = trace.record('min', candidates, min(candidates), '限额取账面金额及所有已配置上限的最小值');
  const base = trace.record('min', [input.bookAmount, cap], min([input.bookAmount, cap]), '税前扣除不得超过账面金额');
  return {
    base,
    increase: trace.record('subtract', [input.bookAmount, base], subtract(input.bookAmount, base), '限额费用纳税调增'),
  };
}

function calculateExpenseLine(
  input: ExpenseInput,
  rule: ExpenseDeductionRule,
  rules: TaxRuleSet,
  period: TaxPeriod,
  policy: TaxRoundingPolicy,
  enterprise: EnterpriseTaxInput,
): ExpenseCalculation {
  const trace = new TraceRecorder();
  trace.record('parse', [input.bookAmount], input.bookAmount, '解析费用账面金额 Decimal 字符串');
  let rawBase = '0';
  let rawAdditional = '0';
  let rawIncrease = '0';
  let rawDecrease = '0';
  if (rule.mode === 'full') {
    rawBase = trace.record('derive', [input.bookAmount], input.bookAmount, '规则声明全额扣除');
  } else if (rule.mode === 'none') {
    rawIncrease = trace.record('derive', [input.bookAmount], input.bookAmount, '规则声明不可扣除，全额调增');
  } else if (rule.mode === 'capped') {
    const capped = cappedRaw(input, rule, enterprise, trace);
    rawBase = capped.base;
    rawIncrease = capped.increase;
  } else {
    rawBase = trace.record('derive', [input.bookAmount], input.bookAmount, '加计扣除先保留基础扣除');
    rawAdditional = trace.record('multiply', [input.bookAmount, rule.additionalRate ?? '0'], multiply(input.bookAmount, rule.additionalRate ?? '0'), '按明确规则计算加计扣除并形成纳税调减');
    rawDecrease = rawAdditional;
  }
  const rawTotal = trace.record('add', [rawBase, rawAdditional], add(rawBase, rawAdditional), '税前扣除总额为基础扣除与加计扣除之和');
  const bookAmount = trace.record('quantize', [input.bookAmount], quantize(input.bookAmount, policy.lineScale, policy.lineMode), '费用分行账面金额舍入', { scale: policy.lineScale, roundingMode: policy.lineMode });
  const roundedBase = quantize(rawBase, policy.lineScale, policy.lineMode);
  const baseDeduction = trace.record('quantize', [rawBase], quantize(rule.mode === 'capped' ? min([bookAmount, roundedBase]) : roundedBase, policy.lineScale, policy.lineMode), '费用分行基础扣除舍入；限额扣除不超过分行账面金额', { scale: policy.lineScale, roundingMode: policy.lineMode });
  const additionalDeduction = trace.record('quantize', [rawAdditional], quantize(rawAdditional, policy.lineScale, policy.lineMode), '费用分行加计扣除舍入', { scale: policy.lineScale, roundingMode: policy.lineMode });
  const totalDeduction = trace.record('quantize', [add(baseDeduction, additionalDeduction)], quantize(add(baseDeduction, additionalDeduction), policy.lineScale, policy.lineMode), '费用分行扣除总额守恒', { scale: policy.lineScale, roundingMode: policy.lineMode });
  const adjustmentIncrease = rule.mode === 'super' ? quantize('0', policy.lineScale, policy.lineMode)
    : trace.record('quantize', [subtract(bookAmount, baseDeduction)], quantize(subtract(bookAmount, baseDeduction), policy.lineScale, policy.lineMode), '由分行账面金额与基础扣除差额形成调增', { scale: policy.lineScale, roundingMode: policy.lineMode });
  const adjustmentDecrease = rule.mode === 'super' ? additionalDeduction : quantize('0', policy.lineScale, policy.lineMode);
  return {
    id: input.id,
    date: input.date,
    category: input.category,
    status: 'calculated',
    sourceCells: input.sourceCells,
    issueIds: [],
    ruleContext: contextForRule(rule, rules, period),
    rawAmounts: {
      bookAmount: input.bookAmount,
      baseDeduction: rawBase,
      additionalDeduction: rawAdditional,
      totalDeduction: rawTotal,
      adjustmentIncrease: rawIncrease,
      adjustmentDecrease: rawDecrease,
    },
    lineAmounts: { bookAmount, baseDeduction, additionalDeduction, totalDeduction, adjustmentIncrease, adjustmentDecrease },
    trace: trace.finish(),
  };
}

export function calculateEnterprise(
  inputs: readonly ExpenseInput[],
  rules: TaxRuleSet,
  period: TaxPeriod,
  policy: TaxRoundingPolicy,
  enterpriseInput: EnterpriseTaxInput,
): EnterpriseResult {
  const issues: TaxIssue[] = [];
  const expenses: ExpenseCalculation[] = [];
  for (const input of inputs) {
    if (input.date < period.start || input.date > period.end) {
      const issue = expenseIssue(input, 'EXPENSE_OUTSIDE_PERIOD', `${input.id}: 费用日期 ${input.date} 不在期间 ${period.start}..${period.end}，未纳入汇总`);
      issues.push(issue);
      expenses.push({
        id: input.id, date: input.date, category: input.category, status: 'review-required', sourceCells: input.sourceCells,
        issueIds: [issue.id], trace: [],
      });
      continue;
    }
    const selection = selectEffectiveRule(rules.expenseDeductions.filter((rule) => rule.category === input.category), input.date);
    if (!selection.rule) {
      const code = selection.issueCode === 'RULE_CONFLICT' ? 'EXPENSE_RULE_CONFLICT' : 'EXPENSE_RULE_NOT_FOUND';
      const issue = expenseIssue(input, code, `${input.id}: ${input.category} 在 ${input.date} 无唯一有效费用规则；候选：${candidateMessage(selection.candidates)}`);
      issues.push(issue);
      expenses.push({
        id: input.id, date: input.date, category: input.category, status: 'review-required', sourceCells: input.sourceCells,
        issueIds: [issue.id], trace: [],
      });
      continue;
    }
    expenses.push(calculateExpenseLine(input, selection.rule, rules, period, policy, enterpriseInput));
  }

  const calculated = expenses.filter((line) => line.status === 'calculated');
  const targetBook = quantize(totalRaw(calculated, 'bookAmount'), policy.summaryScale, policy.summaryMode);
  const targetBase = quantize(totalRaw(calculated, 'baseDeduction'), policy.summaryScale, policy.summaryMode);
  const targetAdditional = quantize(totalRaw(calculated, 'additionalDeduction'), policy.summaryScale, policy.summaryMode);
  const entries = (field: 'bookAmount' | 'baseDeduction' | 'additionalDeduction') => calculated.map((line) => ({
    id: line.id,
    rawAmount: line.rawAmounts?.[field] ?? '0',
    lineAmount: line.lineAmounts?.[field] ?? '0',
  }));
  const bookAllocation = allocateResidual(entries('bookAmount'), targetBook, policy);
  const baseAllocation = allocateResidual(entries('baseDeduction'), targetBase, policy);
  const additionalAllocation = allocateResidual(entries('additionalDeduction'), targetAdditional, policy);
  for (const line of calculated) {
    const amounts = line.lineAmounts ?? ZERO_EXPENSE;
    const scaledBook = bookAllocation.scaledByLine.get(line.id) ?? '0';
    const scaledBase = baseAllocation.scaledByLine.get(line.id) ?? '0';
    const scaledAdditional = additionalAllocation.scaledByLine.get(line.id) ?? '0';
    const bookAmount = bookAllocation.values.get(line.id) ?? scaledBook;
    const baseDeduction = baseAllocation.values.get(line.id) ?? scaledBase;
    const additionalDeduction = additionalAllocation.values.get(line.id) ?? scaledAdditional;
    const totalDeduction = quantize(add(baseDeduction, additionalDeduction), policy.summaryScale, policy.summaryMode);
    const isSuper = compare(additionalDeduction, '0') !== 0 || compare(line.rawAmounts?.adjustmentDecrease ?? '0', '0') !== 0;
    const adjustmentIncrease = isSuper ? quantize('0', policy.summaryScale, policy.summaryMode)
      : quantize(subtract(bookAmount, baseDeduction), policy.summaryScale, policy.summaryMode);
    const adjustmentDecrease = isSuper ? additionalDeduction : quantize('0', policy.summaryScale, policy.summaryMode);
    const scaledTotal = quantize(add(scaledBase, scaledAdditional), policy.summaryScale, policy.summaryMode);
    const scaledIncrease = isSuper ? quantize('0', policy.summaryScale, policy.summaryMode)
      : quantize(subtract(scaledBook, scaledBase), policy.summaryScale, policy.summaryMode);
    const scaledDecrease = isSuper ? scaledAdditional : quantize('0', policy.summaryScale, policy.summaryMode);
    line.scaleAdjustment = {
      bookAmount: quantize(subtract(scaledBook, amounts.bookAmount), policy.summaryScale, policy.summaryMode),
      baseDeduction: quantize(subtract(scaledBase, amounts.baseDeduction), policy.summaryScale, policy.summaryMode),
      additionalDeduction: quantize(subtract(scaledAdditional, amounts.additionalDeduction), policy.summaryScale, policy.summaryMode),
      totalDeduction: quantize(subtract(scaledTotal, amounts.totalDeduction), policy.summaryScale, policy.summaryMode),
      adjustmentIncrease: quantize(subtract(scaledIncrease, amounts.adjustmentIncrease), policy.summaryScale, policy.summaryMode),
      adjustmentDecrease: quantize(subtract(scaledDecrease, amounts.adjustmentDecrease), policy.summaryScale, policy.summaryMode),
    };
    line.residualAdjustment = {
      bookAmount: bookAllocation.residualByLine.get(line.id) ?? '0',
      baseDeduction: baseAllocation.residualByLine.get(line.id) ?? '0',
      additionalDeduction: additionalAllocation.residualByLine.get(line.id) ?? '0',
      totalDeduction: quantize(subtract(totalDeduction, scaledTotal), policy.summaryScale, policy.summaryMode),
      adjustmentIncrease: quantize(subtract(adjustmentIncrease, scaledIncrease), policy.summaryScale, policy.summaryMode),
      adjustmentDecrease: quantize(subtract(adjustmentDecrease, scaledDecrease), policy.summaryScale, policy.summaryMode),
    };
    line.summaryContribution = { bookAmount, baseDeduction, additionalDeduction, totalDeduction, adjustmentIncrease, adjustmentDecrease };
    const trace = new TraceRecorder(line.trace);
    trace.record('quantize', [amounts.bookAmount, amounts.baseDeduction, amounts.additionalDeduction], `${scaledBook}|${scaledBase}|${scaledAdditional}`, '费用分行金额转换到汇总精度', { scale: policy.summaryScale, roundingMode: policy.summaryMode });
    trace.record('allocate-residual', [bookAllocation.residual, baseAllocation.residual, additionalAllocation.residual], `${line.residualAdjustment.bookAmount}|${line.residualAdjustment.baseDeduction}|${line.residualAdjustment.additionalDeduction}`, '费用汇总尾差按绝对金额与 ID 确定性分摊');
    trace.record('derive', [baseDeduction, additionalDeduction, bookAmount], `${totalDeduction}|${adjustmentIncrease}|${adjustmentDecrease}`, '汇总费用扣除、调增和调减逐行守恒');
    line.trace = trace.finish();
  }
  const scaledBook = sum([...bookAllocation.scaledByLine.values()]);
  const scaledBase = sum([...baseAllocation.scaledByLine.values()]);
  const scaledAdditional = sum([...additionalAllocation.scaledByLine.values()]);
  const targetTotal = quantize(add(targetBase, targetAdditional), policy.summaryScale, policy.summaryMode);
  const rawTotal = sum([totalRaw(calculated, 'baseDeduction'), totalRaw(calculated, 'additionalDeduction')]);
  const rounding = [
    roundingComponent('expense-book', totalRaw(calculated, 'bookAmount'), totalLine(calculated, 'bookAmount'), scaledBook, targetBook, policy),
    roundingComponent('expense-base-deduction', totalRaw(calculated, 'baseDeduction'), totalLine(calculated, 'baseDeduction'), scaledBase, targetBase, policy),
    roundingComponent('expense-additional-deduction', totalRaw(calculated, 'additionalDeduction'), totalLine(calculated, 'additionalDeduction'), scaledAdditional, targetAdditional, policy),
    roundingComponent('expense-total-deduction', rawTotal, totalLine(calculated, 'totalDeduction'), add(scaledBase, scaledAdditional), targetTotal, policy),
  ];
  const bookExpenses = quantize(sum(calculated.map((line) => line.summaryContribution?.bookAmount ?? '0')), policy.summaryScale, policy.summaryMode);
  const baseDeduction = quantize(sum(calculated.map((line) => line.summaryContribution?.baseDeduction ?? '0')), policy.summaryScale, policy.summaryMode);
  const additionalDeduction = quantize(sum(calculated.map((line) => line.summaryContribution?.additionalDeduction ?? '0')), policy.summaryScale, policy.summaryMode);
  const totalDeduction = quantize(sum(calculated.map((line) => line.summaryContribution?.totalDeduction ?? '0')), policy.summaryScale, policy.summaryMode);
  const adjustmentIncrease = quantize(sum(calculated.map((line) => line.summaryContribution?.adjustmentIncrease ?? '0')), policy.summaryScale, policy.summaryMode);
  const adjustmentDecrease = quantize(sum(calculated.map((line) => line.summaryContribution?.adjustmentDecrease ?? '0')), policy.summaryScale, policy.summaryMode);
  const accountingProfit = quantize(enterpriseInput.accountingProfit.amount, policy.summaryScale, policy.summaryMode);
  const adjustedIncome = quantize(subtract(add(accountingProfit, adjustmentIncrease), adjustmentDecrease), policy.summaryScale, policy.summaryMode);
  const taxableIncome = quantize(max(adjustedIncome, '0'), policy.summaryScale, policy.summaryMode);
  const selection = selectCorporateIncomeTaxRule(rules.corporateIncomeTaxRates, period);
  let ruleContext: EnterpriseSummary['ruleContext'] = null;
  let incomeTaxAmount: string | null = null;
  if (selection.rule) {
    ruleContext = contextForRule(selection.rule, rules, period);
    incomeTaxAmount = quantize(multiply(taxableIncome, selection.rule.rate), policy.summaryScale, policy.summaryMode);
  } else {
    const code = selection.issueCode ?? 'CIT_RULE_NOT_FOUND';
    issues.push({
      id: `${code}:${period.id}`,
      code,
      severity: 'error',
      resolution: code === 'CIT_RULE_CONFLICT' || code === 'CIT_RULE_CROSS_PERIOD' ? 'revise' : 'review',
      message: `企业所得税税率不能唯一覆盖整个期间 ${period.start}..${period.end}；候选：${candidateMessage(selection.candidates)}`,
      lineIds: [],
      sourceCells: [enterpriseInput.accountingProfit.sourceCell, enterpriseInput.revenueAmount.sourceCell],
      fingerprint: '',
    });
  }
  const expenseIdentityLeft = quantize(add(bookExpenses, adjustmentDecrease), policy.summaryScale, policy.summaryMode);
  const expenseIdentityRight = quantize(add(totalDeduction, adjustmentIncrease), policy.summaryScale, policy.summaryMode);
  const enterprise: EnterpriseSummary = {
    bookExpenses,
    baseDeduction,
    additionalDeduction,
    totalDeduction,
    adjustmentIncrease,
    adjustmentDecrease,
    accountingProfit,
    adjustedIncome,
    taxableIncome,
    incomeTaxAmount,
    ruleContext,
    conserved: compare(expenseIdentityLeft, expenseIdentityRight) === 0
      && compare(adjustedIncome, quantize(subtract(add(accountingProfit, adjustmentIncrease), adjustmentDecrease), policy.summaryScale, policy.summaryMode)) === 0
      && compare(totalDeduction, quantize(add(baseDeduction, additionalDeduction), policy.summaryScale, policy.summaryMode)) === 0,
  };
  return {
    expenses: expenses.sort((left, right) => compareText(left.id, right.id)),
    enterprise,
    rounding,
    issues: issues.sort((left, right) => compareText(left.id, right.id)),
  };
}
