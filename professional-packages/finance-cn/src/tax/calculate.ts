import { canonicalDecimal, compare, quantize, ROUNDING_MODES } from './decimal';
import { taxFingerprint } from './fingerprint';
import { calculateEnterprise } from './enterprise';
import {
  cloneTaxJson,
  compareText,
  materializeLines,
  normalizeExpense,
  normalizeIdentifier,
  normalizeSafeId,
  normalizeSourceRefs,
  normalizeTaxDate,
  normalizeTaxLine,
  sourceCell,
} from './normalize';
import { normalizeRuleSet, ruleAuthorityIssues } from './rules';
import type {
  AmountWithSource,
  TaxCalculation,
  TaxCaseData,
  TaxRoundingPolicy,
  TaxSourceAudit,
  TaxTableSource,
} from './types';
import { calculateVat } from './vat';

function normalizeAmountWithSource(input: AmountWithSource, label: string, nonNegative = false): AmountWithSource {
  const amount = canonicalDecimal(input.amount);
  if (nonNegative && compare(amount, '0') < 0) throw new Error(`${label}不得为负数`);
  return {
    amount,
    sourceCell: sourceCell(input.sourceCell.sourceId, input.sourceCell.sheet, input.sourceCell.cell, input.sourceCell.field, input.sourceCell.address),
  };
}

function normalizeRounding(input: TaxRoundingPolicy): TaxRoundingPolicy {
  for (const [label, scale] of [
    ['calculationScale', input.calculationScale],
    ['lineScale', input.lineScale],
    ['summaryScale', input.summaryScale],
  ] as const) {
    quantize('0', scale, 'ROUND_HALF_UP');
    if (!Number.isSafeInteger(scale)) throw new Error(`${label} 必须是整数`);
  }
  if (input.calculationScale < input.lineScale) throw new Error('calculationScale 不得低于 lineScale，避免中间除法先行丢失精度');
  if (!ROUNDING_MODES.includes(input.lineMode) || !ROUNDING_MODES.includes(input.summaryMode)) throw new Error('舍入模式不在明确白名单内');
  return {
    calculationScale: input.calculationScale,
    lineScale: input.lineScale,
    summaryScale: input.summaryScale,
    lineMode: input.lineMode,
    summaryMode: input.summaryMode,
  };
}

function normalizeSource(input: TaxTableSource): TaxTableSource {
  return {
    id: normalizeSafeId(input.id, '来源 ID'),
    ...(input.name ? { name: normalizeIdentifier(input.name, '来源名称') } : {}),
    ...(input.path ? { path: normalizeIdentifier(input.path, '来源路径') } : {}),
    sheet: normalizeIdentifier(input.sheet, '来源 Sheet'),
    range: normalizeIdentifier(input.range, '来源范围'),
    hasHeader: input.hasHeader === true,
    mapping: cloneTaxJson(input.mapping),
    ...(input.table ? { table: cloneTaxJson(input.table) } : {}),
    ...(input.provenance ? { provenance: cloneTaxJson(input.provenance) } : {}),
  };
}

export function normalizeCaseData(input: TaxCaseData): TaxCaseData {
  if (input.currency !== 'CNY') throw new Error('v1 仅支持 CNY，且不提供外币换算');
  const period = {
    id: normalizeSafeId(input.period.id, '期间 ID'),
    start: normalizeTaxDate(input.period.start),
    end: normalizeTaxDate(input.period.end),
  };
  if (period.start > period.end) throw new Error('期间 start 不得晚于 end');
  const lines = input.lines.map(normalizeTaxLine).sort((left, right) => compareText(left.id, right.id));
  const expenses = input.expenses.map(normalizeExpense).sort((left, right) => compareText(left.id, right.id));
  const lineIds = new Set<string>();
  for (const line of lines) {
    if (lineIds.has(line.id)) throw new Error(`发票/交易行 ID 重复：${line.id}`);
    lineIds.add(line.id);
  }
  const expenseIds = new Set<string>();
  for (const expense of expenses) {
    if (expenseIds.has(expense.id)) throw new Error(`费用行 ID 重复：${expense.id}`);
    expenseIds.add(expense.id);
  }
  const filingSchedule = {
    id: normalizeSafeId(input.filingSchedule.id, '申报复核计划 ID'),
    reviewDueDate: normalizeTaxDate(input.filingSchedule.reviewDueDate),
    filingDueDate: normalizeTaxDate(input.filingSchedule.filingDueDate),
    sourceRefs: normalizeSourceRefs(input.filingSchedule.sourceRefs, 'filingSchedule.sourceRefs'),
  };
  if (filingSchedule.reviewDueDate > filingSchedule.filingDueDate) throw new Error('复核计划日期不得晚于申报计划日期');
  return {
    title: normalizeIdentifier(input.title, '任务标题'),
    currency: 'CNY',
    jurisdiction: normalizeIdentifier(input.jurisdiction, '案件辖区'),
    period,
    rules: normalizeRuleSet(input.rules),
    rounding: normalizeRounding(input.rounding),
    openingCredit: normalizeAmountWithSource(input.openingCredit, '期初留抵', true),
    filingSchedule,
    enterprise: {
      accountingProfit: normalizeAmountWithSource(input.enterprise.accountingProfit, '会计利润'),
      revenueAmount: normalizeAmountWithSource(input.enterprise.revenueAmount, '收入限额基数', true),
    },
    lines,
    expenses,
    sources: input.sources.map(normalizeSource).sort((left, right) => compareText(left.id, right.id)),
    allowSyntheticRules: input.allowSyntheticRules === true,
  };
}

export interface CalculatedCase {
  calculation: TaxCalculation;
  audits: TaxSourceAudit[];
  warnings: string[];
}

export function calculateTaxCase(rawCaseData: TaxCaseData): CalculatedCase {
  const caseData = normalizeCaseData(rawCaseData);
  const materialized = materializeLines(caseData);
  const authority = ruleAuthorityIssues(caseData.rules, caseData.jurisdiction, caseData.allowSyntheticRules);
  const vat = calculateVat(materialized.lines, caseData.rules, caseData.period, caseData.rounding, caseData.openingCredit.amount);
  const enterprise = calculateEnterprise(caseData.expenses, caseData.rules, caseData.period, caseData.rounding, caseData.enterprise);
  const issues = [...authority, ...materialized.issues, ...vat.issues, ...enterprise.issues]
    .sort((left, right) => compareText(left.id, right.id))
    .map((issue) => ({
      ...issue,
      fingerprint: taxFingerprint('issue', {
        id: issue.id, code: issue.code, resolution: issue.resolution, message: issue.message,
        lineIds: issue.lineIds, sourceCells: issue.sourceCells,
      }),
    }));
  const rounding = [...vat.rounding, ...enterprise.rounding]
    .sort((left, right) => compareText(left.component, right.component));
  const calculation: TaxCalculation = {
    lines: vat.lines,
    expenses: enterprise.expenses,
    vat: vat.vat,
    enterprise: enterprise.enterprise,
    rounding,
    issues,
    conserved: vat.vat.conserved && enterprise.enterprise.conserved && rounding.every((component) => component.conserved),
  };
  if (!calculation.conserved) throw new Error('Decimal 计算或尾差分摊未通过守恒校验');
  return { calculation, audits: materialized.audits, warnings: materialized.warnings };
}
