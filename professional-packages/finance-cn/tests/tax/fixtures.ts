import type {
  ExpenseInput,
  SourceCell,
  TaxCaseData,
  TaxEngineInput,
  TaxLineInput,
  TaxRuleBasis,
  TaxRuleSet,
} from '../../src/tax/types';

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function cells(sheet: string, row: number, fields: string[], sourceId = 'fixture-source'): SourceCell[] {
  return fields.map((field, index) => ({
    sourceId,
    sheet,
    cell: `${String.fromCharCode(65 + index)}${row}`,
    address: `${sheet}!${String.fromCharCode(65 + index)}${row}`,
    field,
  }));
}

export function line(input: Partial<TaxLineInput> & Pick<TaxLineInput, 'id'>): TaxLineInput {
  const direction = input.direction ?? 'output';
  const fields = ['id', 'direction', 'date', 'amountKind', 'amount', 'taxCode', 'documentKind'];
  if (direction === 'input') fields.push('inputTreatment');
  return {
    id: input.id,
    documentKind: input.documentKind ?? 'invoice',
    ...(input.documentNumber ? { documentNumber: input.documentNumber } : {}),
    ...(input.businessKey ? { businessKey: input.businessKey } : {}),
    direction,
    date: input.date ?? '2099-06-15',
    amountKind: input.amountKind ?? 'net',
    amount: input.amount ?? '100.00',
    taxCode: input.taxCode ?? 'TEST-A',
    ...(input.inputTreatment ? { inputTreatment: input.inputTreatment } : {}),
    ...(input.description ? { description: input.description } : {}),
    sourceCells: input.sourceCells ?? cells('发票交易', fields.length + 1, fields),
  };
}

export function expense(input: Partial<ExpenseInput> & Pick<ExpenseInput, 'id'>): ExpenseInput {
  return {
    id: input.id,
    date: input.date ?? '2099-06-30',
    category: input.category ?? 'FULL',
    bookAmount: input.bookAmount ?? '100.00',
    ...(input.description ? { description: input.description } : {}),
    sourceCells: input.sourceCells ?? cells('费用', 2, ['id', 'date', 'category', 'bookAmount']),
  };
}

export function syntheticRules(): TaxRuleSet {
  return {
    id: 'synthetic-tax-rules-v1',
    version: 'synthetic-test-version-1',
    jurisdiction: 'TEST-JURISDICTION',
    synthetic: true,
    testOnly: true,
    provenance: null,
    review: { status: 'pending' },
    verification: { status: 'unverified' },
    vatRates: [
      { id: 'vat-test-a-2099', taxCode: 'TEST-A', rate: '0.10', effectiveFrom: '2099-01-01', effectiveTo: '2099-12-31' },
      { id: 'vat-test-b-2099', taxCode: 'TEST-B', rate: '0.20', effectiveFrom: '2099-01-01', effectiveTo: '2099-12-31' },
    ],
    corporateIncomeTaxRates: [
      { id: 'cit-test-2099', rate: '0.20', effectiveFrom: '2099-01-01', effectiveTo: '2099-12-31' },
    ],
    expenseDeductions: [
      { id: 'expense-full-2099', category: 'FULL', mode: 'full', effectiveFrom: '2099-01-01', effectiveTo: '2099-12-31' },
      { id: 'expense-none-2099', category: 'NONE', mode: 'none', effectiveFrom: '2099-01-01', effectiveTo: '2099-12-31' },
      { id: 'expense-capped-2099', category: 'CAPPED', mode: 'capped', costRate: '0.50', revenueRate: '0.01', effectiveFrom: '2099-01-01', effectiveTo: '2099-12-31' },
      { id: 'expense-super-2099', category: 'SUPER', mode: 'super', additionalRate: '0.25', effectiveFrom: '2099-01-01', effectiveTo: '2099-12-31' },
    ],
  };
}

/** Existing non-authoritative fixture: testOnly is explicit and only marked test drafts are allowed. */
export function reviewedTestRules(): TaxRuleSet {
  return {
    ...syntheticRules(),
    id: 'reviewed-test-only-rules-v1',
    version: 'reviewed-test-only-version-1',
    synthetic: false,
    testOnly: true,
    provenance: {
      issuer: 'tax-cn test fixture — not a legal authority',
      citation: 'TEST-ONLY-RULESET; no legal effect and no current-law claim',
      sourceUrl: 'https://example.invalid/tax-cn-test-only-rules',
      publishedAt: '2098-11-01',
      retrievedAt: '2098-12-01',
    },
    review: { status: 'reviewed', reviewer: 'TEST-REVIEWER', reviewedAt: '2098-12-15' },
    verification: { status: 'unverified' },
  };
}

/** Structurally valid gate fixture only; future test ratios are not current law or tax-rate claims. */
export function verifiedGateRules(): TaxRuleSet {
  return {
    ...syntheticRules(),
    id: 'verified-gate-structure-v1',
    version: 'verified-gate-structure-version-1',
    synthetic: false,
    testOnly: false,
    provenance: {
      issuer: 'tax-cn structural gate fixture (not a legal authority)',
      citation: 'STRUCTURAL-GATE-FIXTURE-ONLY; hypothetical future ratios; no current-law claim',
      sourceUrl: 'https://example.invalid/tax-cn-structural-gate',
      publishedAt: '2098-11-01',
      retrievedAt: '2098-12-01',
    },
    review: { status: 'reviewed', reviewer: 'GATE-STRUCTURE-REVIEWER', reviewedAt: '2098-12-15' },
    verification: { status: 'verified', verifier: 'GATE-STRUCTURE-VERIFIER', verifiedAt: '2098-12-16' },
  };
}

export function verifiedGateDeliveryBasis(): TaxRuleBasis {
  return {
    kind: 'signed-rule-resources',
    asOf: '2099-06-30',
    resources: [{
      ruleSetId: verifiedGateRules().id,
      relativePath: 'rules/structural-gate-only.json',
      sha256: 'a'.repeat(64),
    }],
  };
}

export function testCaseData(): TaxCaseData {
  return {
    title: 'synthetic 税务计算测试',
    currency: 'CNY',
    jurisdiction: 'TEST-JURISDICTION',
    period: { id: 'test-period-2099', start: '2099-01-01', end: '2099-12-31' },
    rules: syntheticRules(),
    rounding: { calculationScale: 12, lineScale: 2, summaryScale: 2, lineMode: 'ROUND_HALF_UP', summaryMode: 'ROUND_HALF_UP' },
    openingCredit: {
      amount: '5.00',
      sourceCell: { sourceId: 'fixture-vat', sheet: '增值税', cell: 'B2', address: '增值税!B2', field: 'openingCredit' },
    },
    enterprise: {
      accountingProfit: {
        amount: '1000.00',
        sourceCell: { sourceId: 'fixture-cit', sheet: '企税', cell: 'B2', address: '企税!B2', field: 'accountingProfit' },
      },
      revenueAmount: {
        amount: '10000.00',
        sourceCell: { sourceId: 'fixture-cit', sheet: '企税', cell: 'B3', address: '企税!B3', field: 'revenueAmount' },
      },
    },
    filingSchedule: {
      id: 'fixture-filing-schedule',
      reviewDueDate: '2100-01-10',
      filingDueDate: '2100-01-15',
      sourceRefs: cells('申报计划', 2, ['reviewDueDate'], 'fixture-schedule'),
    },
    lines: [
      line({ id: 'OUT-A', amountKind: 'gross', amount: '110.00', taxCode: 'TEST-A', sourceCells: cells('发票交易', 2, ['id', 'direction', 'date', 'amountKind', 'amount', 'taxCode', 'documentKind']) }),
      line({ id: 'IN-DED', direction: 'input', inputTreatment: 'deductible', amount: '200.00', taxCode: 'TEST-B', sourceCells: cells('发票交易', 3, ['id', 'direction', 'date', 'amountKind', 'amount', 'taxCode', 'documentKind', 'inputTreatment']) }),
      line({ id: 'IN-PENDING', direction: 'input', inputTreatment: 'pending-review', amountKind: 'gross', amount: '55.00', taxCode: 'TEST-A', sourceCells: cells('发票交易', 4, ['id', 'direction', 'date', 'amountKind', 'amount', 'taxCode', 'documentKind', 'inputTreatment']) }),
      line({ id: 'IN-NON', direction: 'input', inputTreatment: 'non-deductible', amount: '100.00', taxCode: 'TEST-A', sourceCells: cells('发票交易', 5, ['id', 'direction', 'date', 'amountKind', 'amount', 'taxCode', 'documentKind', 'inputTreatment']) }),
    ],
    expenses: [
      expense({ id: 'E-FULL', category: 'FULL', bookAmount: '100.00', sourceCells: cells('费用', 2, ['id', 'date', 'category', 'bookAmount']) }),
      expense({ id: 'E-NONE', category: 'NONE', bookAmount: '20.00', sourceCells: cells('费用', 3, ['id', 'date', 'category', 'bookAmount']) }),
      expense({ id: 'E-CAPPED', category: 'CAPPED', bookAmount: '1000.00', sourceCells: cells('费用', 4, ['id', 'date', 'category', 'bookAmount']) }),
      expense({ id: 'E-SUPER', category: 'SUPER', bookAmount: '200.00', sourceCells: cells('费用', 5, ['id', 'date', 'category', 'bookAmount']) }),
    ],
    sources: [],
    allowSyntheticRules: true,
  };
}

export function runInput(): TaxEngineInput {
  return {
    operation: 'run',
    requestId: 'tax-test-r1',
    revision: 1,
    ...clone(testCaseData()),
  };
}

export function reviewedRunInput(): TaxEngineInput {
  return {
    ...runInput(),
    requestId: 'tax-reviewed-r1',
    title: 'test-only 已复核规则工作流',
    rules: reviewedTestRules(),
    allowSyntheticRules: false,
  };
}

export function verifiedRunInput(): TaxEngineInput {
  return {
    ...runInput(),
    requestId: 'tax-gate-r1',
    title: '仅用于交付门槛的结构化验证案例',
    rules: verifiedGateRules(),
    allowSyntheticRules: false,
  };
}
