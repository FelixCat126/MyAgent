import { canonicalDecimal, compare } from './decimal';
import { compareText, normalizeIdentifier, normalizeSafeId, normalizeTaxCode, normalizeTaxDate } from './normalize';
import type {
  CorporateIncomeTaxRule,
  EffectiveRule,
  ExpenseDeductionRule,
  RuleContext,
  RuleProvenance,
  TaxIssue,
  TaxPeriod,
  TaxRuleSet,
  VatRateRule,
} from './types';

function normalizeEffective<T extends EffectiveRule>(rule: T, label: string): T {
  const effectiveFrom = normalizeTaxDate(rule.effectiveFrom);
  const effectiveTo = rule.effectiveTo === undefined ? undefined : normalizeTaxDate(rule.effectiveTo);
  if (effectiveTo && effectiveFrom > effectiveTo) throw new Error(`${label} 的 effectiveFrom 晚于 effectiveTo`);
  return {
    ...rule,
    id: normalizeSafeId(rule.id, `${label} ID`),
    effectiveFrom,
    ...(effectiveTo ? { effectiveTo } : {}),
  };
}

function nonNegativeRate(value: string, label: string): string {
  const rate = canonicalDecimal(value);
  if (compare(rate, '0') < 0) throw new Error(`${label}不得为负数`);
  return rate;
}

function normalizeProvenance(value: RuleProvenance | null): RuleProvenance | null {
  if (value === null) return null;
  return {
    issuer: normalizeIdentifier(value.issuer, '规则发布/来源机构'),
    citation: normalizeIdentifier(value.citation, '规则来源引文'),
    ...(value.sourceUrl ? { sourceUrl: normalizeIdentifier(value.sourceUrl, '规则来源 URL') } : {}),
    ...(value.publishedAt ? { publishedAt: normalizeTaxDate(value.publishedAt) } : {}),
    retrievedAt: normalizeTaxDate(value.retrievedAt),
  };
}

export function normalizeRuleSet(input: TaxRuleSet): TaxRuleSet {
  if (typeof input.synthetic !== 'boolean' || typeof input.testOnly !== 'boolean') {
    throw new Error('规则必须显式提供 boolean synthetic 和 testOnly；缺失不得按 production false 处理');
  }
  const ruleIds = new Set<string>();
  const vatRates = input.vatRates.map((item) => {
    const rule = normalizeEffective(item, '增值税税率规则');
    const normalized: VatRateRule = {
      ...rule,
      taxCode: normalizeTaxCode(item.taxCode),
      rate: nonNegativeRate(item.rate, `${item.id} 税率`),
    };
    const key = `vat|${normalized.id}`;
    if (ruleIds.has(key)) throw new Error(`规则 ID 重复：${normalized.id}`);
    ruleIds.add(key);
    return normalized;
  }).sort((left, right) => compareText(`${left.taxCode}|${left.effectiveFrom}|${left.id}`, `${right.taxCode}|${right.effectiveFrom}|${right.id}`));
  const corporateIncomeTaxRates = input.corporateIncomeTaxRates.map((item) => {
    const normalized = normalizeEffective(item, '企业所得税税率规则');
    normalized.rate = nonNegativeRate(item.rate, `${item.id} 企业所得税税率`);
    const key = `cit|${normalized.id}`;
    if (ruleIds.has(key)) throw new Error(`规则 ID 重复：${normalized.id}`);
    ruleIds.add(key);
    return normalized;
  }).sort((left, right) => compareText(`${left.effectiveFrom}|${left.id}`, `${right.effectiveFrom}|${right.id}`));
  const expenseDeductions = input.expenseDeductions.map((item) => {
    const rule = normalizeEffective(item, '费用扣除规则');
    const normalized: ExpenseDeductionRule = {
      ...rule,
      category: normalizeTaxCode(item.category),
      ...(item.costRate !== undefined ? { costRate: nonNegativeRate(item.costRate, `${item.id} 成本比例`) } : {}),
      ...(item.revenueRate !== undefined ? { revenueRate: nonNegativeRate(item.revenueRate, `${item.id} 收入限额比例`) } : {}),
      ...(item.fixedLimit !== undefined ? { fixedLimit: nonNegativeRate(item.fixedLimit, `${item.id} 固定限额`) } : {}),
      ...(item.additionalRate !== undefined ? { additionalRate: nonNegativeRate(item.additionalRate, `${item.id} 加计扣除比例`) } : {}),
    };
    if (!['full', 'none', 'capped', 'super'].includes(normalized.mode)) throw new Error(`${normalized.id} 的扣除模式无效`);
    if (normalized.mode === 'capped' && normalized.costRate === undefined && normalized.revenueRate === undefined && normalized.fixedLimit === undefined) {
      throw new Error(`${normalized.id}: capped 至少需要一个成本、收入或固定限额`);
    }
    if (normalized.mode === 'super' && normalized.additionalRate === undefined) throw new Error(`${normalized.id}: super 必须提供 additionalRate`);
    if (normalized.mode !== 'super' && normalized.additionalRate !== undefined) throw new Error(`${normalized.id}: 仅 super 可提供 additionalRate`);
    const key = `expense|${normalized.id}`;
    if (ruleIds.has(key)) throw new Error(`规则 ID 重复：${normalized.id}`);
    ruleIds.add(key);
    return normalized;
  }).sort((left, right) => compareText(`${left.category}|${left.effectiveFrom}|${left.id}`, `${right.category}|${right.effectiveFrom}|${right.id}`));
  const verification = input.verification ?? { status: 'unverified' as const };
  if (!['unverified', 'verified'].includes(verification.status)) throw new Error('规则 verification.status 必须为 unverified 或 verified');
  if (!['pending', 'reviewed'].includes(input.review?.status)) throw new Error('规则 review.status 必须为 pending 或 reviewed');
  return {
    id: normalizeSafeId(input.id, '规则集 ID'),
    version: normalizeIdentifier(input.version, '规则版本'),
    jurisdiction: normalizeIdentifier(input.jurisdiction, '规则辖区'),
    synthetic: input.synthetic,
    testOnly: input.testOnly,
    provenance: normalizeProvenance(input.provenance),
    review: {
      status: input.review.status,
      ...(input.review.reviewer ? { reviewer: normalizeIdentifier(input.review.reviewer, '规则复核人') } : {}),
      ...(input.review.reviewedAt ? { reviewedAt: normalizeTaxDate(input.review.reviewedAt) } : {}),
    },
    verification: {
      status: verification.status,
      ...(verification.verifier ? { verifier: normalizeIdentifier(verification.verifier, '规则验证人') } : {}),
      ...(verification.verifiedAt ? { verifiedAt: normalizeTaxDate(verification.verifiedAt) } : {}),
    },
    vatRates,
    corporateIncomeTaxRates,
    expenseDeductions,
  };
}

function globalIssue(id: string, code: string, message: string, severity: TaxIssue['severity'] = 'error'): TaxIssue {
  return { id, code, severity, resolution: 'revise', message, lineIds: [], sourceCells: [], fingerprint: '' };
}

export function ruleAuthorityIssues(rules: TaxRuleSet, jurisdiction: string, allowSyntheticRules: boolean): TaxIssue[] {
  const issues: TaxIssue[] = [];
  if (rules.jurisdiction !== jurisdiction) {
    issues.push(globalIssue('RULE_JURISDICTION_MISMATCH', 'RULE_JURISDICTION_MISMATCH', `规则辖区 ${rules.jurisdiction} 与案件辖区 ${jurisdiction} 不一致`));
  }
  if (rules.synthetic) {
    if (!allowSyntheticRules) throw new Error('synthetic 规则仅可在 allowSyntheticRules=true 的显式测试中使用');
    issues.push(globalIssue('SYNTHETIC_RULES', 'SYNTHETIC_RULES', '当前使用 synthetic 测试规则；不是法定政策，只能形成测试草稿', 'warning'));
  }
  if (rules.testOnly) {
    issues.push(globalIssue('TEST_ONLY_RULES', 'TEST_ONLY_RULES', '当前规则明确标记 testOnly；只能形成测试草稿，不能 final 交付', 'warning'));
  }
  if (!rules.synthetic && !rules.testOnly) {
    if (!rules.provenance) {
      issues.push(globalIssue('RULE_SOURCE_MISSING', 'RULE_SOURCE_MISSING', '非测试规则缺少来源机构、引文和取得日期'));
    }
    if (rules.review.status !== 'reviewed' || !rules.review.reviewer || !rules.review.reviewedAt) {
      issues.push(globalIssue('RULE_REVIEW_PENDING', 'RULE_REVIEW_PENDING', '非测试规则尚未由明确复核人完成复核'));
    }
  }
  if (rules.verification.status !== 'verified' || (rules.verification.status === 'verified'
    && (!rules.verification.verifier || !rules.verification.verifiedAt))) {
    issues.push(globalIssue('RULE_UNVERIFIED', 'RULE_UNVERIFIED', '规则未形成带验证人和日期的 verified 记录；必须修订，不能复核绕过'));
  }
  return issues.sort((left, right) => compareText(left.id, right.id));
}

export function rulesProductionEligible(rules: TaxRuleSet, jurisdiction: string): boolean {
  return !rules.synthetic && !rules.testOnly && rules.jurisdiction === jurisdiction && Boolean(rules.provenance)
    && rules.review.status === 'reviewed' && Boolean(rules.review.reviewer && rules.review.reviewedAt)
    && rules.verification.status === 'verified' && Boolean(rules.verification.verifier && rules.verification.verifiedAt);
}

export function effectiveOn<T extends EffectiveRule>(rule: T, date: string): boolean {
  return rule.effectiveFrom <= date && (rule.effectiveTo === undefined || rule.effectiveTo >= date);
}

export interface RuleSelection<T extends EffectiveRule> {
  rule?: T;
  candidates: T[];
  issueCode?: 'RULE_NOT_FOUND' | 'RULE_CONFLICT';
}

export function selectEffectiveRule<T extends EffectiveRule>(rules: readonly T[], date: string): RuleSelection<T> {
  const candidates = rules.filter((rule) => effectiveOn(rule, date)).sort((left, right) => compareText(left.id, right.id));
  if (!candidates.length) return { candidates, issueCode: 'RULE_NOT_FOUND' };
  if (candidates.length > 1) return { candidates, issueCode: 'RULE_CONFLICT' };
  return { rule: candidates[0]!, candidates };
}

export interface PeriodRuleSelection {
  rule?: CorporateIncomeTaxRule;
  candidates: CorporateIncomeTaxRule[];
  issueCode?: 'CIT_RULE_NOT_FOUND' | 'CIT_RULE_CONFLICT' | 'CIT_RULE_CROSS_PERIOD';
}

function coversPeriod(rule: CorporateIncomeTaxRule, period: TaxPeriod): boolean {
  return rule.effectiveFrom <= period.start && (rule.effectiveTo === undefined || rule.effectiveTo >= period.end);
}

export function selectCorporateIncomeTaxRule(rules: readonly CorporateIncomeTaxRule[], period: TaxPeriod): PeriodRuleSelection {
  const candidates = rules.filter((rule) => rule.effectiveFrom <= period.end && (rule.effectiveTo === undefined || rule.effectiveTo >= period.start))
    .sort((left, right) => compareText(left.id, right.id));
  if (!candidates.length) return { candidates, issueCode: 'CIT_RULE_NOT_FOUND' };
  if (candidates.length > 1) {
    return {
      candidates,
      issueCode: candidates.every((rule) => coversPeriod(rule, period)) ? 'CIT_RULE_CONFLICT' : 'CIT_RULE_CROSS_PERIOD',
    };
  }
  const only = candidates[0]!;
  if (!coversPeriod(only, period)) return { candidates, issueCode: 'CIT_RULE_CROSS_PERIOD' };
  return { rule: only, candidates };
}

export function contextForRule(rule: EffectiveRule, rules: TaxRuleSet, period: TaxPeriod): RuleContext {
  return {
    ruleSetId: rules.id,
    ruleVersion: rules.version,
    ruleId: rule.id,
    jurisdiction: rules.jurisdiction,
    period: { ...period },
    effectiveFrom: rule.effectiveFrom,
    effectiveTo: rule.effectiveTo ?? null,
  };
}

export function candidateMessage(candidates: readonly EffectiveRule[]): string {
  return candidates.length ? candidates.map((rule) => `${rule.id}[${rule.effectiveFrom}..${rule.effectiveTo ?? 'open'}]`).join(', ') : '无候选规则';
}
