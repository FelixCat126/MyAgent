import {
  add,
  compare,
  divide,
  max,
  multiply,
  quantize,
  subtract,
  sum,
} from './decimal';
import { compareText } from './normalize';
import { allocateResidual, roundingComponent } from './rounding';
import { candidateMessage, contextForRule, selectEffectiveRule } from './rules';
import { TraceRecorder } from './trace';
import type {
  RoundingComponent,
  RuleContext,
  TaxIssue,
  TaxLineAmounts,
  TaxLineCalculation,
  TaxLineInput,
  TaxPeriod,
  TaxRoundingPolicy,
  TaxRuleSet,
  VatSummary,
} from './types';

interface VatResult {
  lines: TaxLineCalculation[];
  vat: VatSummary;
  rounding: RoundingComponent[];
  issues: TaxIssue[];
}

function issueForLine(line: TaxLineInput, code: string, message: string): TaxIssue {
  const revisionOnly = code === 'VAT_RULE_CONFLICT';
  return {
    id: `${code}:${line.id}`,
    code,
    severity: 'error',
    resolution: revisionOnly ? 'revise' : 'review',
    message,
    lineIds: [line.id],
    sourceCells: line.sourceCells,
    fingerprint: '',
  };
}

function zeroAmounts(scale: number): TaxLineAmounts {
  const zero = quantize('0', scale, 'ROUND_HALF_UP');
  return { netAmount: zero, taxAmount: zero, grossAmount: zero };
}

function rawTotal(lines: readonly TaxLineCalculation[], field: keyof TaxLineAmounts): string {
  return sum(lines.map((line) => line.rawAmounts?.[field] ?? '0'));
}

function lineTotal(lines: readonly TaxLineCalculation[], field: keyof TaxLineAmounts): string {
  return sum(lines.map((line) => line.lineAmounts?.[field] ?? '0'));
}

function contributionTotal(lines: readonly TaxLineCalculation[], direction: TaxLineInput['direction'], treatment?: string): string {
  return sum(lines.filter((line) => line.status === 'calculated' && line.direction === direction
    && (treatment === undefined || line.inputTreatment === treatment))
  .map((line) => line.summaryContribution?.taxAmount ?? '0'));
}

export function calculateVat(
  inputs: readonly TaxLineInput[],
  rules: TaxRuleSet,
  period: TaxPeriod,
  policy: TaxRoundingPolicy,
  openingCredit: string,
): VatResult {
  const issues: TaxIssue[] = [];
  const lines: TaxLineCalculation[] = [];
  for (const input of inputs) {
    const trace = new TraceRecorder();
    const base: TaxLineCalculation = {
      id: input.id,
      documentKind: input.documentKind,
      ...(input.documentNumber ? { documentNumber: input.documentNumber } : {}),
      ...(input.businessKey ? { businessKey: input.businessKey } : {}),
      direction: input.direction,
      date: input.date,
      taxCode: input.taxCode,
      inputTreatment: input.inputTreatment ?? null,
      status: 'review-required',
      sourceCells: input.sourceCells,
      issueIds: [],
      trace: [],
    };
    if (input.date < period.start || input.date > period.end) {
      const issue = issueForLine(input, 'LINE_OUTSIDE_PERIOD', `${input.id}: 交易日 ${input.date} 不在期间 ${period.start}..${period.end}，未纳入汇总`);
      issues.push(issue);
      base.issueIds = [issue.id];
      base.trace = trace.finish();
      lines.push(base);
      continue;
    }
    const selection = selectEffectiveRule(rules.vatRates.filter((rule) => rule.taxCode === input.taxCode), input.date);
    if (!selection.rule) {
      const code = selection.issueCode === 'RULE_CONFLICT' ? 'VAT_RULE_CONFLICT' : 'VAT_RULE_NOT_FOUND';
      const issue = issueForLine(input, code, `${input.id}: ${input.taxCode} 在 ${input.date} 无唯一有效税率；候选：${candidateMessage(selection.candidates)}`);
      issues.push(issue);
      base.issueIds = [issue.id];
      base.trace = trace.finish();
      lines.push(base);
      continue;
    }
    const rule = selection.rule;
    const ruleContext: RuleContext = contextForRule(rule, rules, period);
    trace.record('parse', [input.amount], input.amount, '解析权威含税或不含税金额字符串');
    trace.record('parse', [rule.rate], rule.rate, `采用规则 ${rule.id} 的 Decimal 税率`);
    let rawNet: string;
    let rawTax: string;
    let rawGross: string;
    let lineNet: string;
    let lineTax: string;
    let lineGross: string;
    if (input.amountKind === 'gross') {
      rawGross = input.amount;
      const divisor = trace.record('add', ['1', rule.rate], add('1', rule.rate), '价税分离除数 1+税率');
      rawNet = trace.record('divide', [rawGross, divisor], divide(rawGross, divisor, policy.calculationScale, policy.lineMode), '含税金额价税分离；中间除法显式舍入', { scale: policy.calculationScale, roundingMode: policy.lineMode });
      rawTax = trace.record('subtract', [rawGross, rawNet], subtract(rawGross, rawNet), '未舍入税额由价税合计减不含税金额得出');
      lineGross = trace.record('quantize', [rawGross], quantize(rawGross, policy.lineScale, policy.lineMode), '分行价税合计舍入', { scale: policy.lineScale, roundingMode: policy.lineMode });
      lineNet = trace.record('quantize', [rawNet], quantize(rawNet, policy.lineScale, policy.lineMode), '分行不含税金额舍入', { scale: policy.lineScale, roundingMode: policy.lineMode });
      lineTax = trace.record('quantize', [subtract(lineGross, lineNet)], quantize(subtract(lineGross, lineNet), policy.lineScale, policy.lineMode), '分行税额取价税合计与不含税金额之差以保持守恒', { scale: policy.lineScale, roundingMode: policy.lineMode });
    } else {
      rawNet = input.amount;
      rawTax = trace.record('multiply', [rawNet, rule.rate], multiply(rawNet, rule.rate), '不含税金额乘 Decimal 税率');
      rawGross = trace.record('add', [rawNet, rawTax], add(rawNet, rawTax), '未舍入价税合计');
      lineNet = trace.record('quantize', [rawNet], quantize(rawNet, policy.lineScale, policy.lineMode), '分行不含税金额舍入', { scale: policy.lineScale, roundingMode: policy.lineMode });
      lineTax = trace.record('quantize', [rawTax], quantize(rawTax, policy.lineScale, policy.lineMode), '分行税额舍入', { scale: policy.lineScale, roundingMode: policy.lineMode });
      lineGross = trace.record('quantize', [add(lineNet, lineTax)], quantize(add(lineNet, lineTax), policy.lineScale, policy.lineMode), '分行价税合计由分行净额与税额相加', { scale: policy.lineScale, roundingMode: policy.lineMode });
    }
    base.status = 'calculated';
    base.ruleContext = ruleContext;
    base.rate = rule.rate;
    base.inputAmount = input.amount;
    base.amountKind = input.amountKind;
    base.rawAmounts = { netAmount: rawNet, taxAmount: rawTax, grossAmount: rawGross };
    base.lineAmounts = { netAmount: lineNet, taxAmount: lineTax, grossAmount: lineGross };
    base.trace = trace.finish();
    lines.push(base);
  }

  const calculated = lines.filter((line) => line.status === 'calculated');
  const targetNet = quantize(rawTotal(calculated, 'netAmount'), policy.summaryScale, policy.summaryMode);
  const targetGross = quantize(rawTotal(calculated, 'grossAmount'), policy.summaryScale, policy.summaryMode);
  const netAllocation = allocateResidual(calculated.map((line) => ({
    id: line.id,
    rawAmount: line.rawAmounts?.netAmount ?? '0',
    lineAmount: line.lineAmounts?.netAmount ?? '0',
  })), targetNet, policy);
  const grossAllocation = allocateResidual(calculated.map((line) => ({
    id: line.id,
    rawAmount: line.rawAmounts?.grossAmount ?? '0',
    lineAmount: line.lineAmounts?.grossAmount ?? '0',
  })), targetGross, policy);
  for (const line of calculated) {
    const lineAmounts = line.lineAmounts ?? zeroAmounts(policy.lineScale);
    const scaledNet = netAllocation.scaledByLine.get(line.id) ?? quantize('0', policy.summaryScale, policy.summaryMode);
    const scaledGross = grossAllocation.scaledByLine.get(line.id) ?? quantize('0', policy.summaryScale, policy.summaryMode);
    const scaledTax = quantize(subtract(scaledGross, scaledNet), policy.summaryScale, policy.summaryMode);
    const summaryNet = netAllocation.values.get(line.id) ?? scaledNet;
    const summaryGross = grossAllocation.values.get(line.id) ?? scaledGross;
    const summaryTax = quantize(subtract(summaryGross, summaryNet), policy.summaryScale, policy.summaryMode);
    line.scaleAdjustment = {
      netAmount: quantize(subtract(scaledNet, lineAmounts.netAmount), policy.summaryScale, policy.summaryMode),
      taxAmount: quantize(subtract(scaledTax, lineAmounts.taxAmount), policy.summaryScale, policy.summaryMode),
      grossAmount: quantize(subtract(scaledGross, lineAmounts.grossAmount), policy.summaryScale, policy.summaryMode),
    };
    line.residualAdjustment = {
      netAmount: netAllocation.residualByLine.get(line.id) ?? '0',
      taxAmount: quantize(subtract(summaryTax, scaledTax), policy.summaryScale, policy.summaryMode),
      grossAmount: grossAllocation.residualByLine.get(line.id) ?? '0',
    };
    line.summaryContribution = { netAmount: summaryNet, taxAmount: summaryTax, grossAmount: summaryGross };
    const trace = new TraceRecorder(line.trace);
    trace.record('quantize', [lineAmounts.netAmount, lineAmounts.grossAmount], `${scaledNet}|${scaledGross}`, '分行金额转换到汇总精度', { scale: policy.summaryScale, roundingMode: policy.summaryMode });
    trace.record('allocate-residual', [netAllocation.residual, grossAllocation.residual], `${line.residualAdjustment.netAmount}|${line.residualAdjustment.grossAmount}`, '按绝对未舍入金额降序、ID 决胜分配汇总尾差');
    trace.record('derive', [summaryGross, summaryNet], summaryTax, '汇总分摊税额由价税合计减不含税金额保持逐行守恒');
    line.trace = trace.finish();
  }
  const targetTax = quantize(subtract(targetGross, targetNet), policy.summaryScale, policy.summaryMode);
  const scaledNetTotal = sum([...netAllocation.scaledByLine.values()]);
  const scaledGrossTotal = sum([...grossAllocation.scaledByLine.values()]);
  const scaledTaxTotal = quantize(subtract(scaledGrossTotal, scaledNetTotal), policy.summaryScale, policy.summaryMode);
  const rounding = [
    roundingComponent('vat-net', rawTotal(calculated, 'netAmount'), lineTotal(calculated, 'netAmount'), scaledNetTotal, targetNet, policy),
    roundingComponent('vat-gross', rawTotal(calculated, 'grossAmount'), lineTotal(calculated, 'grossAmount'), scaledGrossTotal, targetGross, policy),
    roundingComponent('vat-tax', rawTotal(calculated, 'taxAmount'), lineTotal(calculated, 'taxAmount'), scaledTaxTotal, targetTax, policy),
  ];
  const outputTax = quantize(contributionTotal(lines, 'output'), policy.summaryScale, policy.summaryMode);
  const inputTax = quantize(contributionTotal(lines, 'input'), policy.summaryScale, policy.summaryMode);
  const deductibleInputTax = quantize(contributionTotal(lines, 'input', 'deductible'), policy.summaryScale, policy.summaryMode);
  const pendingReviewInputTax = quantize(contributionTotal(lines, 'input', 'pending-review'), policy.summaryScale, policy.summaryMode);
  const nonDeductibleInputTax = quantize(contributionTotal(lines, 'input', 'non-deductible'), policy.summaryScale, policy.summaryMode);
  const opening = quantize(openingCredit, policy.summaryScale, policy.summaryMode);
  const payableBeforeCredit = quantize(subtract(outputTax, deductibleInputTax), policy.summaryScale, policy.summaryMode);
  const currentPayable = quantize(max(subtract(payableBeforeCredit, opening), '0'), policy.summaryScale, policy.summaryMode);
  const currentCredit = quantize(max(subtract(add(opening, deductibleInputTax), outputTax), '0'), policy.summaryScale, policy.summaryMode);
  const left = quantize(subtract(add(opening, deductibleInputTax), outputTax), policy.summaryScale, policy.summaryMode);
  const right = quantize(subtract(currentCredit, currentPayable), policy.summaryScale, policy.summaryMode);
  const inputConserved = compare(inputTax, quantize(add(add(deductibleInputTax, pendingReviewInputTax), nonDeductibleInputTax), policy.summaryScale, policy.summaryMode)) === 0;
  const contributionNet = quantize(sum(calculated.map((line) => line.summaryContribution?.netAmount ?? '0')), policy.summaryScale, policy.summaryMode);
  const contributionGross = quantize(sum(calculated.map((line) => line.summaryContribution?.grossAmount ?? '0')), policy.summaryScale, policy.summaryMode);
  const contributionTax = quantize(sum(calculated.map((line) => line.summaryContribution?.taxAmount ?? '0')), policy.summaryScale, policy.summaryMode);
  const vat: VatSummary = {
    outputTax,
    inputTax,
    deductibleInputTax,
    pendingReviewInputTax,
    nonDeductibleInputTax,
    openingCredit: opening,
    payableBeforeCredit,
    currentPayable,
    vatPayable: currentPayable,
    currentCredit,
    closingCredit: currentCredit,
    endingCredit: currentCredit,
    nextPeriodCarryforward: currentCredit,
    conserved: compare(left, right) === 0 && inputConserved && compare(contributionNet, targetNet) === 0
      && compare(contributionGross, targetGross) === 0 && compare(contributionTax, targetTax) === 0,
  };
  return {
    lines: lines.sort((leftLine, rightLine) => compareText(leftLine.id, rightLine.id)),
    vat,
    rounding,
    issues: issues.sort((leftIssue, rightIssue) => compareText(leftIssue.id, rightIssue.id)),
  };
}
