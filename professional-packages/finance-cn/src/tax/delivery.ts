import { normalizeTaxDate } from './normalize';
import type { TaxDeliveryClassification, TaxDeliveryMode, TaxDeliveryPlan, TaxRuleBasis, TaxRunResult } from './types';

const SHA256 = /^[a-f0-9]{64}$/;

function signedRuleBasis(result: TaxRunResult, value: TaxRuleBasis | undefined): TaxRuleBasis & { kind: 'signed-rule-resources' } {
  if (!value || value.kind !== 'signed-rule-resources') {
    throw new Error('final 必须绑定签名包内的生产规则资源；用户填写的 verified 状态不能替代签名资源');
  }
  const asOf = normalizeTaxDate(value.asOf);
  if (!Array.isArray(value.resources) || !value.resources.length) throw new Error('签名规则资源不能为空');
  const resources = value.resources.map((resource) => {
    if (!resource || resource.ruleSetId !== result.ruleSet.id || typeof resource.relativePath !== 'string'
      || !resource.relativePath || resource.relativePath.includes('\\') || resource.relativePath.startsWith('/')
      || resource.relativePath.split('/').some((segment) => !segment || segment === '.' || segment === '..')
      || typeof resource.sha256 !== 'string' || !SHA256.test(resource.sha256)) {
      throw new Error('签名规则资源的 ruleSetId、相对路径或 SHA-256 无效');
    }
    return { ruleSetId: resource.ruleSetId, relativePath: resource.relativePath, sha256: resource.sha256 };
  });
  return { kind: 'signed-rule-resources', asOf, resources };
}

function classificationFor(result: TaxRunResult, mode: TaxDeliveryMode, basis: TaxRuleBasis | undefined): TaxDeliveryClassification {
  if (mode === 'final') {
    return { mode, testDraft: false, readyForFinalDelivery: true, ruleBasis: signedRuleBasis(result, basis) };
  }
  if (basis !== undefined) {
    const testDraft = result.ruleSet.synthetic || result.ruleSet.testOnly;
    return {
      mode, testDraft,
      readyForFinalDelivery: result.review.readyForDelivery && result.review.productionEligible && !testDraft,
      ruleBasis: signedRuleBasis(result, basis),
    };
  }
  return {
    mode, testDraft: true, readyForFinalDelivery: false,
    ruleBasis: { kind: 'legacy-unclassified', reason: '未绑定签名生产规则资源；本地计算仅作为测试/工作草稿，不作为正式申报成果。' },
  };
}

/** Build host requests only. No artifact path, file byte, payment, filing result, or digest is invented here. */
export function prepareTaxDelivery(result: TaxRunResult, generationId: string, mode: TaxDeliveryMode, basis?: TaxRuleBasis): TaxDeliveryPlan {
  const classification = classificationFor(result, mode, basis);
  const testDraft = classification.testDraft;
  return {
    generationId,
    lineageId: result.lineageId,
    requestId: result.requestId,
    revision: result.revision,
    periodId: result.period.id,
    ...(result.periodCascade ? { cascadeId: result.periodCascade.id } : {}),
    staleArtifacts: result.staleArtifacts,
    mode,
    draft: mode === 'draft',
    testDraft,
    readyForFinalDelivery: classification.readyForFinalDelivery,
    ruleBasis: classification.ruleBasis,
    classification,
    filingFingerprint: result.filing.current.fingerprint,
    document: {
      name: '税务计算复核说明.docx',
      format: 'docx',
      content: { format: 'markdown', text: result.report.markdown },
    },
    pdf: {
      name: '税务计算复核说明.pdf',
      format: 'pdf',
      content: { format: 'markdown', text: result.report.markdown },
    },
    workbook: result.report.workbook,
    archive: {
      name: `tax-cn-${generationId}.zip`,
      entries: [
        { kind: 'artifact-step', stepId: 'render-document', path: 'artifact', name: '税务计算复核说明.docx' },
        { kind: 'artifact-step', stepId: 'render-pdf', path: 'artifact', name: '税务计算复核说明.pdf' },
        { kind: 'artifact-step', stepId: 'render-workbook', path: 'artifact', name: '税务计算底稿.xlsx' },
        {
          kind: 'inline-json',
          name: 'tax-calculation.json',
          content: {
            schemaVersion: 2,
            kind: 'tax-cn-calculation',
            requestId: result.requestId,
            lineageId: result.lineageId,
            revision: result.revision,
            deliveryMode: mode,
            draft: mode === 'draft',
            testDraft,
            jurisdiction: result.jurisdiction,
            period: result.period,
            ruleSet: result.ruleSet,
            calculation: result.calculation,
            ...(result.periodCascade ? { periodCascade: result.periodCascade } : {}),
            staleArtifacts: result.staleArtifacts,
            filing: result.filing,
            review: result.review,
            reviewDecisions: result.reviewDecisions,
            sources: result.sources,
            markdown: result.report.markdown,
            disclaimers: result.disclaimers,
          },
        },
        {
          kind: 'inline-json',
          name: 'calculation-traces.json',
          content: {
            schemaVersion: 2,
            generationId,
            filingFingerprint: result.filing.current.fingerprint,
            vatLines: result.calculation.lines.map((line) => ({ id: line.id, ruleContext: line.ruleContext, sourceCells: line.sourceCells, trace: line.trace })),
            expenseLines: result.calculation.expenses.map((line) => ({ id: line.id, ruleContext: line.ruleContext, sourceCells: line.sourceCells, trace: line.trace })),
            correctedDeltas: result.filing.current.deltaByTaxLine,
            rounding: result.calculation.rounding,
          },
        },
        ...(result.periodCascade ? [{
          kind: 'inline-json' as const,
          name: 'period-cascade.json' as const,
          content: {
            schemaVersion: 1,
            generationId,
            cascade: result.periodCascade,
            staleArtifacts: result.staleArtifacts,
            externalSubmission: false,
            filingDeclared: false,
            taxPayment: false,
            taxRefund: false,
          },
        }] : []),
      ],
      manifest: {
        name: 'manifest.json',
        content: {
          schemaVersion: 2,
          generationId,
          lineageId: result.lineageId,
          requestId: result.requestId,
          revision: result.revision,
          generatorVersion: 'tax-cn-1.4.0',
          mode,
          draft: mode === 'draft',
          testDraft,
          readyForFinalDelivery: classification.readyForFinalDelivery,
          ruleBasis: classification.ruleBasis,
          classification,
          filingFingerprint: result.filing.current.fingerprint,
          dispositionSummary: result.filing.dispositionSummary,
          periodId: result.period.id,
          ...(result.periodCascade ? { cascadeId: result.periodCascade.id } : {}),
          staleArtifacts: result.staleArtifacts,
          ruleSetId: result.ruleSet.id,
          ruleVersion: result.ruleSet.version,
          synthetic: result.ruleSet.synthetic,
          testOnly: result.ruleSet.testOnly,
          sources: result.sources,
          issueIds: result.calculation.issues.map((issue) => issue.id),
          externalSubmission: false,
          filingDeclared: false,
          ledgerWriteback: false,
          taxPayment: false,
          taxRefund: false,
        },
      },
    },
  };
}
