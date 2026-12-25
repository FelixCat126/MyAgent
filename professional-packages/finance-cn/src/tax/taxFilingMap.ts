import taxPolicy from '../../rules/tax-policy-2026.json';
import { calculateCitAnnualAdjustment, type CitAdjustmentInput } from './citAdjustment';
import { calculateGeneralVatAndSurtaxes, type VatCalculationInput } from './vatCalculation';

export interface TaxFilingLineMapping {
  formCode: string;
  formName: string;
  lineCode: string;
  fieldLabel: string;
  amount: string;
  legalBasis?: string;
}

export interface TaxFilingMapInput {
  cit?: CitAdjustmentInput;
  vat?: VatCalculationInput;
}

export interface TaxFilingMapResult {
  schemaVersion: 1;
  policyRuleSetId: string;
  policyVersion: string;
  effectiveFrom: string;
  effectiveTo: string;
  citLines: TaxFilingLineMapping[];
  vatLines: TaxFilingLineMapping[];
  reportMarkdown: string;
  disclaimer: string;
}

const TAX_FILING_DISCLAIMER = '电子税务局申报表栏次映射基于 CN-TAX-POLICY-2026 基准规则生成，仅供申报前人工核对与底稿归档，不构成自动报税或法定鉴证意见。';

export interface TaxPolicyOverlayInput {
  policyVersion?: string;
  effectiveFrom?: string;
  effectiveTo?: string;
  cit?: Partial<typeof taxPolicy.cit>;
  vat?: Partial<typeof taxPolicy.vat>;
  iit?: Partial<typeof taxPolicy.iit>;
}

function resolveTaxPolicy(overlay?: TaxPolicyOverlayInput) {
  if (!overlay || typeof overlay !== 'object') {
    return { policy: taxPolicy, overlayApplied: false };
  }
  const policy = {
    ...taxPolicy,
    policyVersion: typeof overlay.policyVersion === 'string' && overlay.policyVersion.trim() ? overlay.policyVersion.trim() : taxPolicy.policyVersion,
    effectiveFrom: typeof overlay.effectiveFrom === 'string' && overlay.effectiveFrom.trim() ? overlay.effectiveFrom.trim() : taxPolicy.effectiveFrom,
    effectiveTo: typeof overlay.effectiveTo === 'string' && overlay.effectiveTo.trim() ? overlay.effectiveTo.trim() : taxPolicy.effectiveTo,
    cit: overlay.cit && typeof overlay.cit === 'object' ? { ...taxPolicy.cit, ...overlay.cit } : taxPolicy.cit,
    vat: overlay.vat && typeof overlay.vat === 'object' ? { ...taxPolicy.vat, ...overlay.vat } : taxPolicy.vat,
    iit: overlay.iit && typeof overlay.iit === 'object' ? { ...taxPolicy.iit, ...overlay.iit } : taxPolicy.iit,
  };
  return { policy, overlayApplied: true };
}

export function getTaxPolicyInfo(overlay?: TaxPolicyOverlayInput) {
  const { policy, overlayApplied } = resolveTaxPolicy(overlay);
  return {
    schemaVersion: 1 as const,
    ruleSetId: policy.ruleSetId,
    policyVersion: policy.policyVersion,
    jurisdiction: policy.jurisdiction,
    effectiveFrom: policy.effectiveFrom,
    effectiveTo: policy.effectiveTo,
    reviewStatus: policy.reviewStatus,
    overlayApplied,
    cit: policy.cit,
    vat: policy.vat,
    iit: policy.iit,
  };
}

export function buildTaxFilingMap(input: TaxFilingMapInput, overlay?: TaxPolicyOverlayInput): TaxFilingMapResult {
  const { policy } = resolveTaxPolicy(overlay);
  const citLines: TaxFilingLineMapping[] = [];
  const vatLines: TaxFilingLineMapping[] = [];
  const formsCit = policy.cit.filingForms;
  const formsVat = policy.vat.filingForms;

  if (input.cit) {
    const cit = calculateCitAnnualAdjustment(input.cit);
    citLines.push(
      { formCode: 'A100000', formName: formsCit.A100000, lineCode: 'L13', fieldLabel: '利润总额', amount: cit.accountingProfit },
      { formCode: 'A105000', formName: formsCit.A105000, lineCode: 'L13-调增', fieldLabel: '纳税调整增加额合计', amount: cit.totalAdditions },
      { formCode: 'A105000', formName: formsCit.A105000, lineCode: 'L13-调减', fieldLabel: '纳税调整减少额合计', amount: cit.totalDeductions },
      { formCode: 'A100000', formName: formsCit.A100000, lineCode: 'L19', fieldLabel: '纳税调整后所得', amount: cit.taxableIncomeBeforeLoss },
      { formCode: 'A100000', formName: formsCit.A100000, lineCode: 'L22', fieldLabel: '弥补以前年度亏损', amount: cit.lossUsed },
      { formCode: 'A100000', formName: formsCit.A100000, lineCode: 'L23', fieldLabel: '应纳税所得额', amount: cit.finalTaxableIncome },
      { formCode: 'A100000', formName: formsCit.A100000, lineCode: 'L25', fieldLabel: '应纳所得税额', amount: cit.citPayable },
      { formCode: 'A100000', formName: formsCit.A100000, lineCode: 'L33', fieldLabel: '本年应补（退）所得税额', amount: cit.citRefundOrDue },
    );
    for (const adj of cit.adjustments) {
      let formCode = 'A105000';
      let lineCode = 'L15';
      if (adj.item.includes('业务招待费')) { lineCode = 'L15'; }
      else if (adj.item.includes('广宣费')) { formCode = 'A105060'; lineCode = 'L11'; }
      else if (adj.item.includes('福利') || adj.item.includes('工会') || adj.item.includes('教育')) { formCode = 'A105050'; lineCode = 'L1'; }
      else if (adj.item.includes('捐赠')) { formCode = 'A105070'; lineCode = 'L10'; }
      else if (adj.item.includes('研发')) { formCode = 'A107012'; lineCode = 'L50'; }
      else if (adj.item.includes('罚款')) { formCode = 'A105000'; lineCode = 'L19'; }
      citLines.push({
        formCode,
        formName: formsCit[formCode as keyof typeof formsCit] ?? formCode,
        lineCode,
        fieldLabel: adj.item,
        amount: adj.adjustment,
        legalBasis: adj.legalBasis,
      });
    }
  }

  if (input.vat) {
    const vat = calculateGeneralVatAndSurtaxes(input.vat);
    vatLines.push(
      { formCode: 'ATT1', formName: formsVat.ATT1, lineCode: '合计', fieldLabel: '不含税销售额合计', amount: vat.totalTaxExclusiveRevenue },
      { formCode: 'MAIN', formName: formsVat.MAIN, lineCode: 'L11', fieldLabel: '销项税额', amount: vat.totalOutputVat },
      { formCode: 'ATT2', formName: formsVat.ATT2, lineCode: 'L12', fieldLabel: '当期可抵扣进项税额（含期初留抵、扣转出）', amount: vat.netDeductibleInputVat },
      { formCode: 'ATT4', formName: formsVat.ATT4, lineCode: 'L8', fieldLabel: '先进制造业加计抵减本期抵减额', amount: vat.superCreditUsed },
      { formCode: 'MAIN', formName: formsVat.MAIN, lineCode: 'L19', fieldLabel: '应纳税额合计', amount: vat.vatPayable },
      { formCode: 'MAIN', formName: formsVat.MAIN, lineCode: 'L20', fieldLabel: '期末留抵税额', amount: vat.endingCreditCarryforward },
      { formCode: 'MAIN', formName: formsVat.MAIN, lineCode: '附加合计', fieldLabel: '城建税+教育费附加+地方教育附加', amount: vat.surtaxes.totalSurtaxes },
    );
  }

  if (!citLines.length && !vatLines.length) {
    throw new Error('电子税务局栏次映射至少需要提供 cit 或 vat 测算输入');
  }

  const lines = [
    `## 电子税务局申报表栏次映射（规则包：${policy.ruleSetId} v${policy.policyVersion}）`,
    '',
    ...(citLines.length ? [
      '### 企业所得税汇算清缴（A类）',
      '| 表单 | 栏次 | 项目 | 金额（元） | 依据 |',
      '|------|------|------|-----------:|------|',
      ...citLines.map((l) => `| ${l.formCode} | ${l.lineCode} | ${l.fieldLabel} | ${l.amount} | ${l.legalBasis ?? '-'} |`),
      '',
    ] : []),
    ...(vatLines.length ? [
      '### 增值税及附加税费（一般纳税人）',
      '| 表单 | 栏次 | 项目 | 金额（元） |',
      '|------|------|------|-----------:|',
      ...vatLines.map((l) => `| ${l.formCode} | ${l.lineCode} | ${l.fieldLabel} | ${l.amount} |`),
      '',
    ] : []),
    `> ${TAX_FILING_DISCLAIMER}`,
  ];

  return {
    schemaVersion: 1,
    policyRuleSetId: policy.ruleSetId,
    policyVersion: policy.policyVersion,
    effectiveFrom: policy.effectiveFrom,
    effectiveTo: policy.effectiveTo,
    citLines,
    vatLines,
    reportMarkdown: lines.join('\n'),
    disclaimer: TAX_FILING_DISCLAIMER,
  };
}
