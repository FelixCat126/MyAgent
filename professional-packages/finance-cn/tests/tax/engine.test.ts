import { describe, expect, it } from 'vitest';
import { runTaxEngine } from '../../src/tax/engine';
import { TAX_DISCLAIMERS } from '../../src/tax/types';
import type { TaxCaseData } from '../../src/tax/types';
import { line, runInput, reviewedRunInput } from './fixtures';

describe('tax-cn engine VAT and enterprise calculations', () => {
  it('runs intake preflight without creating a delivery or publication', () => {
    const input = reviewedRunInput();
    input.sources = [{
      id: 'tax-table', name: '税务交易台账.xlsx', sheet: '台账', range: 'A1:G2', hasHeader: true,
      mapping: { columns: { id: 'A', direction: 'B', date: 'C', amountKind: 'D', amount: 'E', taxCode: 'F', documentKind: 'G' } },
      table: {
        sheet: '台账', range: 'A1:G2', columns: ['A', 'B', 'C', 'D', 'E', 'F', 'G'], totalRows: 2, truncated: false, warnings: [],
        rows: [
          ['ID', '方向', '日期', '金额口径', '金额', '税码', '类型'].map((value, index) => ({ address: `${String.fromCharCode(65 + index)}1`, value })),
          ['OUT-TABLE', 'output', '2099-06-15', 'gross', '110.00', 'TEST-A', 'invoice'].map((value, index) => ({ address: `${String.fromCharCode(65 + index)}2`, value })),
        ],
      },
    }];
    const result = runTaxEngine({ ...input, action: 'tax-cn-preflight' });
    expect(result.output).toMatchObject({ schemaVersion: 1, revision: 1, currentStep: 'preflight' });
    expect(result.output.result.preflightOnly).toBe(true);
    expect(result.output.result.issues.length).toBeGreaterThan(0);
    expect(result.output.result.sources.length).toBeGreaterThan(0);
    expect(result.output.result.deliveryPreparations).toEqual([]);
    expect(result.output.result.publications).toEqual([]);
    expect(result.output.delivery).toBeUndefined();
    expect(result.warnings).toContain('受理预检只检查规则、来源、行级异常与守恒，不表示申报、付款、人工复核或交付许可。');
    expect(JSON.stringify(result.output)).not.toContain('"published":true');
  });

  it('separates input treatments and preserves VAT credit and enterprise adjustments', () => {
    const { output, checkpoint } = runTaxEngine(runInput());
    expect(output.result.calculation.vat).toMatchObject({
      outputTax: '10.00', inputTax: '55.00', deductibleInputTax: '40.00',
      pendingReviewInputTax: '5.00', nonDeductibleInputTax: '10.00',
      openingCredit: '5.00', payableBeforeCredit: '-30.00', currentPayable: '0.00', vatPayable: '0.00',
      currentCredit: '35.00', closingCredit: '35.00', endingCredit: '35.00', nextPeriodCarryforward: '35.00', conserved: true,
    });
    expect(output.result.calculation.enterprise).toMatchObject({
      bookExpenses: '1320.00', baseDeduction: '400.00', additionalDeduction: '50.00',
      totalDeduction: '450.00', adjustmentIncrease: '920.00', adjustmentDecrease: '50.00',
      accountingProfit: '1000.00', adjustedIncome: '1870.00', taxableIncome: '1870.00', incomeTaxAmount: '374.00', conserved: true,
    });
    expect(output.result.review.readyForDelivery).toBe(false);
    expect(output.result.review.revisionRequiredIssueIds).toContain('SYNTHETIC_RULES');
    expect(output.result.calculation.lines.find((line) => line.id === 'IN-PENDING')?.summaryContribution?.taxAmount).toBe('5.00');
    expect(output.result.calculation.lines.find((line) => line.id === 'IN-NON')?.summaryContribution?.grossAmount).toBe('110.00');
    expect(checkpoint.deliveryPreparations).toEqual([]);
  });

  it('preserves signed negative rows, unique effective rules and deterministic ordering', () => {
    const input = runInput();
    input.lines!.push(line({ id: 'NEG', amount: '-20.00', taxCode: 'TEST-B', direction: 'input', inputTreatment: 'deductible' }));
    input.lines!.push(line({ id: 'UNKNOWN', amount: '10.00', taxCode: 'UNKNOWN' }));
    const first = runTaxEngine(input).output;
    expect(first.result.calculation.lines.find((line) => line.id === 'NEG')?.summaryContribution?.taxAmount).toBe('-4.00');
    const issue = first.result.calculation.issues.find((item) => item.id === 'VAT_RULE_NOT_FOUND:UNKNOWN');
    expect(issue?.resolution).toBe('review');
    const shuffled = { ...input, lines: [...input.lines!].reverse(), expenses: [...input.expenses!].reverse() };
    expect(runTaxEngine(shuffled).output).toEqual(first);
  });

  it('rejects conflicting effective rates and out-of-period corporate rates without inventing a fallback', () => {
    const input = runInput();
    input.rules!.vatRates.push({ id: 'vat-test-a-conflict', taxCode: 'TEST-A', rate: '0.15', effectiveFrom: '2099-01-01', effectiveTo: '2099-12-31' });
    input.rules!.corporateIncomeTaxRates[0]!.effectiveTo = '2099-06-30';
    const result = runTaxEngine(input).output.result;
    expect(result.calculation.issues.map((issue) => issue.id)).toContain('VAT_RULE_CONFLICT:OUT-A');
    expect(result.calculation.issues.map((issue) => issue.id)).toContain('CIT_RULE_CROSS_PERIOD:test-period-2099');
    expect(result.calculation.enterprise.incomeTaxAmount).toBeNull();
    expect(result.review.readyForDelivery).toBe(false);
  });

  it('creates host-only marked test-draft DOCX/PDF/XLSX/JSON delivery plans without fake file facts', () => {
    const first = runTaxEngine(reviewedRunInput());
    const delivered = runTaxEngine({ ...reviewedRunInput(), operation: 'deliver', delivery: { generationId: 'tax-gen-1', mode: 'draft' } }, first.checkpoint);
    expect(delivered.output.delivery?.document).toMatchObject({ name: '税务计算复核说明.docx', format: 'docx' });
    expect(delivered.output.delivery?.pdf).toMatchObject({ name: '税务计算复核说明.pdf', format: 'pdf' });
    expect(delivered.output.delivery?.workbook.name).toBe('税务计算底稿.xlsx');
    expect(delivered.output.delivery?.archive.manifest.content.externalSubmission).toBe(false);
    expect(delivered.output.delivery).toMatchObject({ mode: 'draft', draft: true, testDraft: true });
    expect(delivered.output.delivery?.document.content.text).toContain('测试草稿 TEST DRAFT');
    expect(delivered.output.delivery?.archive.entries.map((entry) => entry.kind)).toEqual(expect.arrayContaining(['artifact-step', 'inline-json']));
    expect(delivered.output.delivery?.archive.entries.map((entry) => entry.kind === 'artifact-step' ? entry.stepId : '')).toEqual(expect.arrayContaining(['render-document', 'render-pdf', 'render-workbook']));
    expect(delivered.output.result.report.markdown).toContain('发票交易!A2:G2');
    expect(delivered.output.result.report.markdown).toContain('费用!A4:D4');
    expect(delivered.output.result.report.markdown).not.toContain('amountKind=发票交易');
    const markdown = delivered.output.result.report.markdown;
    const openingBoundary = [
      `# ${delivered.output.result.report.visibleMark}税务计算与人工复核底稿`,
      '',
      ...TAX_DISCLAIMERS.map((item) => `> ${item}`),
      '',
      '## 版本、辖区与规则',
    ].join('\n');
    expect(markdown.startsWith(openingBoundary)).toBe(true);
    expect(openingBoundary).toContain('> 本包不自动申报、不缴税、不退款、不申请退税、不写回账簿、不生成真实文件；taxRefund=false，文件与哈希仅由宿主能力真实生成。');
    expect(markdown).not.toContain('本报告不是申报表、缴税凭证或账簿写回指令。DOCX/XLSX/ZIP 和真实哈希只能由已授权宿主能力生成。');
    expect(delivered.output.delivery?.document.content.text).toBe(markdown);
    const dispositionSheet = delivered.output.delivery?.workbook.sheets.find((sheet) => sheet.name === '人工处置与结转');
    expect(delivered.output.result.filing.dispositions).toEqual([]);
    expect(dispositionSheet?.columns).toEqual(['requestId', 'revision', 'periodId', '类型', '金额', '理由', '记录人', '记录时间', '用户提供处置回执引用', '关联有效付款回执', 'sourceId+Sheet!Cell', '边界']);
    expect(dispositionSheet?.rows).toEqual([
      ['-', '-', '-', '-', '-', '无付款/处置回执记录（不表示已付款、已退款或已申报）', '-', '-', '-', '-', '-', '仅用户记录；非银行结果/非自动付款或退款'],
    ]);
    expect(delivered.output.delivery?.workbook.sheets.find((sheet) => sheet.name === '发票交易明细')?.rows[0]?.[18]).toContain('amountKind=发票交易');
    expect(delivered.output.delivery).not.toHaveProperty('bytes');
    expect(delivered.output.delivery).not.toHaveProperty('sha256');
    expect(delivered.checkpoint.deliveryPreparations).toHaveLength(1);
    expect(delivered.checkpoint.publications).toEqual([]);
    expect(() => runTaxEngine({ ...reviewedRunInput(), operation: 'deliver', delivery: { generationId: 'tax-gen-1', mode: 'draft' } }, delivered.checkpoint)).toThrow('generationId 已使用');
  });

  it('accepts a declarative caseData JSON draft with explicit top-level overrides', () => {
    const full = reviewedRunInput();
    const { operation, requestId, revision, ...caseData } = full;
    const { output } = runTaxEngine({ operation, requestId, revision, caseData: caseData as TaxCaseData, title: '界面 JSON 税务草稿' });
    expect(output.result.title).toBe('界面 JSON 税务草稿');
    expect(output.result.calculation.vat.outputTax).toBe('10.00');
    expect(output.result.calculation.enterprise.incomeTaxAmount).toBe('374.00');
    expect(output.result.review.readyForDelivery).toBe(false);
    expect(output.result.review.productionEligible).toBe(false);
    expect(output.result.filing.schedule.status).toBe('blocked');
  });

  it('rejects non-finite amounts and an existing checkpoint on run', () => {
    expect(() => runTaxEngine({ ...runInput(), lines: [line({ id: 'BAD', amount: 'NaN' })] })).toThrow();
    const first = runTaxEngine(runInput());
    expect(() => runTaxEngine({ ...runInput(), requestId: 'another', operation: 'run' }, first.checkpoint)).toThrow('run 不接受已有检查点');
  });
});
