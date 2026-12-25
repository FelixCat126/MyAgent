/**
 * Gentle, fail-closed normalizer & repair hint builder for small/fast LLMs invoking
 * `professional_pack_run`. Wraps flat objects into the exact `{ action, <key>: payload }`
 * contract expected by each pure-engine QuickJS execution WITHOUT fabricating values.
 */

interface WrapperSpec {
  action: string;
  payloadKey?: string;
  example: string;
}

const WRAPPER_SPECS: Record<string, WrapperSpec> = {
  // finance-cn
  'finance-tax-cit-adjustment': { action: 'tax-cit-adjustment', payloadKey: 'cit', example: '{"action":"tax-cit-adjustment","cit":{"entityName":"示例","taxYear":2026,"regime":"small-low-profit","accountingProfit":1000000,"operatingRevenue":10000000,"totalWages":2000000}}' },
  'finance-tax-vat-calc': { action: 'tax-vat-calc', payloadKey: 'vat', example: '{"action":"tax-vat-calc","vat":{"entityName":"示例","period":"2026-Q1","salesBuckets":[{"label":"销售","taxExclusiveRevenue":100000,"rate":0.13}],"currentInputVat":5000}}' },
  'finance-tax-iit-optimize': { action: 'tax-iit-optimize', payloadKey: 'iit', example: '{"action":"tax-iit-optimize","iit":{"taxYear":2026,"annualSalary":200000,"annualBonus":36001,"socialSecurityAndHousingFund":30000,"specialAdditionalDeductions":24000}}' },
  'finance-tax-golden-radar': { action: 'tax-golden-radar', payloadKey: 'radar', example: '{"action":"tax-golden-radar","radar":{"entityName":"示例","period":"2026-Q1","operatingRevenue":5000000,"vatPayable":100000,"industryVatBurdenFloor":0.025,"endingInventory":500000,"shareholderLoanOverOneYear":0}}' },
  'finance-cfo-advisory': { action: 'cfo-advisory', payloadKey: 'advisory', example: '{"action":"cfo-advisory","advisory":{"investment":{"projectName":"项目A","discountRate":0.1,"cashFlows":[-1000,400,500,600]}}}' },
  'finance-consolidation': { action: 'finance-consolidation', payloadKey: 'consolidation', example: '{"action":"finance-consolidation","consolidation":{"groupName":"集团","period":"2026","entities":[...],"eliminations":[...]}}' },
  'finance-tax-filing-map': { action: 'finance-tax-filing-map', payloadKey: 'filing', example: '{"action":"finance-tax-filing-map","filing":{"cit":{...},"vat":{...}}}' },
  'finance-variance-bridge': { action: 'finance-variance-bridge', payloadKey: 'variance', example: '{"action":"finance-variance-bridge","variance":{"entityName":"示例","period":"2026","budgetVolume":100,"actualVolume":105,"budgetUnitPrice":50,"actualUnitPrice":48,"budgetUnitCost":30,"actualUnitCost":29,"budgetOpex":500,"actualOpex":520}}' },
  'finance-deferred-tax-etr': { action: 'finance-deferred-tax-etr', payloadKey: 'etr', example: '{"action":"finance-deferred-tax-etr","etr":{"entityName":"示例","taxYear":2026,"statutoryRate":0.25,"accountingProfit":1000000,"currentTaxPayable":260000,"temporaryDifferences":[{"label":"坏账准备","openingDiff":100000,"closingDiff":140000}]}}' },
  'finance-benford-audit': { action: 'finance-benford-audit', payloadKey: 'amounts', example: '{"action":"finance-benford-audit","amounts":[123,234,...]}' },
  'finance-cashflow-mus': { action: 'finance-cashflow-mus', payloadKey: 'cashflow', example: '{"action":"finance-cashflow-mus","cashflow":{"openingCash":500000,"minimumCashBuffer":100000,"weeks":[{"week":1,"inflow":80000,"outflow":120000}],"trialBalance":[],"mus":{"bookValue":1000000,"tolerableMisstatement":50000}}}' },
  // ip-cn
  'ip-cn-draft-filing': { action: 'ip-cn-draft-filing', payloadKey: 'draft', example: '{"action":"ip-cn-draft-filing","draft":{"filingType":"invention","title":"...","innovationPoints":[{"title":"...","description":"...","isCore":true}]}}' },
  'ip-cn-draft-specification': { action: 'ip-cn-draft-specification', payloadKey: 'specification', example: '{"action":"ip-cn-draft-specification","specification":{"filingType":"invention","title":"...","claims":[],"embodiments":[]}}' },
  'ip-cn-patentability-check': { action: 'ip-cn-patentability-check', payloadKey: 'patentability', example: '{"action":"ip-cn-patentability-check","patentability":{"filingType":"invention","applicationTitle":"...","claim1Features":[],"priorArtRefs":[]}}' },
  'ip-cn-oa-response': { action: 'ip-cn-oa-response', payloadKey: 'oa', example: '{"action":"ip-cn-oa-response","oa":{"applicationNumber":"CN...","applicationTitle":"...","officeActionRound":"OA1","originalSpecificationText":"...","originalClaims":[],"amendedClaims":[],"rejections":[]}}' },
  'ip-cn-fto-analysis': { action: 'ip-cn-fto-analysis', payloadKey: 'fto', example: '{"action":"ip-cn-fto-analysis","fto":{"productName":"...","targetPatentNumber":"CN...","targetPatentTitle":"...","elements":[]}}' },
  'ip-cn-portfolio-strategy': { action: 'ip-cn-portfolio-strategy', payloadKey: 'strategy', example: '{"action":"ip-cn-portfolio-strategy","strategy":{...}}' },
  'ip-cn-prior-art-chart': { action: 'ip-cn-prior-art-chart', payloadKey: 'chart', example: '{"action":"ip-cn-prior-art-chart","chart":{"applicationTitle":"...","claimFeatures":[],"priorArtDocs":[]}}' },
  'ip-cn-defense-matrix': { action: 'ip-cn-defense-matrix', payloadKey: 'defense', example: '{"action":"ip-cn-defense-matrix","defense":{"industryCluster":"software-ai-saas","registeredClasses":[9]}}' },
  'ip-cn-claim-tree': { action: 'ip-cn-claim-tree', payloadKey: 'claimTree', example: '{"action":"ip-cn-claim-tree","claimTree":{"title":"...","claims":[{"claimNumber":1,"text":"一种装置...","dependsOn":[]}]}}' },
  'ip-cn-global-timeline': { action: 'ip-cn-global-timeline', payloadKey: 'timeline', example: '{"action":"ip-cn-global-timeline","timeline":{"title":"...","filingType":"invention","firstFilingDate":"2026-01-15","targetJurisdictions":["CN","US","EP"]}}' },
  'ip-cn-claim-scope': { action: 'ip-cn-claim-scope', payloadKey: 'scope', example: '{"action":"ip-cn-claim-scope","scope":{"originalClaimText":"一种装置，包括...","amendedClaimText":"..."}}' },
  'ip-cn-infringement-pct': { action: 'ip-cn-infringement-pct', payloadKey: 'infringement', example: '{"action":"ip-cn-infringement-pct","infringement":{"claimLabel":"权1","features":[{"featureId":"F1","claimFeature":"...","accusedMatch":"literal"}],"bilingualClaims":[{"claimNo":1,"cnText":"...","enText":"..."}]}}' },
  // lawyer-cn
  'pro.statute-deadlines': { action: 'pro.statute-deadlines', payloadKey: 'statute', example: '{"action":"pro.statute-deadlines","statute":{"caseTitle":"...","category":"ordinary-limitation","startDate":"2023-01-10","asOfDate":"2026-06-01"}}' },
  'pro.damages-interest': { action: 'pro.damages-interest', payloadKey: 'damages', example: '{"action":"pro.damages-interest","damages":{...}}' },
  'pro.labor-compensation': { action: 'pro.labor-compensation', payloadKey: 'labor', example: '{"action":"pro.labor-compensation","labor":{...}}' },
  'pro.contract-redlines': { action: 'pro.contract-redlines', payloadKey: 'contract', example: '{"action":"pro.contract-redlines","contract":{...}}' },
  'pro.litigation-budget-evidence': { action: 'pro.litigation-budget-evidence', payloadKey: 'litigation', example: '{"action":"pro.litigation-budget-evidence","litigation":{"caseTitle":"...","claimAmountCny":500000,"includePreservation":true,"evidences":[]}}' },
  'pro.contract-playbook-matrix': { action: 'pro.contract-playbook-matrix', payloadKey: 'playbook', example: '{"action":"pro.contract-playbook-matrix","playbook":{"archetype":"tech-development","stance":"buyer","contractText":"..."}}' },
  'pro.multi-contract-conflicts': { action: 'pro.multi-contract-conflicts', payloadKey: 'contracts', example: '{"action":"pro.multi-contract-conflicts","contracts":[{"docId":"M1","title":"主协议"},{"docId":"S1","title":"补充协议"}]}' },
  'pro.lpr-standards': { action: 'pro.lpr-standards', example: '{"action":"pro.lpr-standards"}' },
  'pro.citation-audit': { action: 'pro.citation-audit', payloadKey: 'text', example: '{"action":"pro.citation-audit","text":"根据《合同法》第107条..."}' },
  'pro.enforcement-waterfall': { action: 'pro.enforcement-waterfall', payloadKey: 'waterfall', example: '{"action":"pro.enforcement-waterfall","waterfall":{"caseTitle":"执行案","recoverablePoolCny":1000000,"securedClaimCny":400000,"employeeWagesAndSocialCny":100000,"taxClaimsCny":50000,"ordinaryClaims":[{"creditor":"甲","amountCny":600000}]}}' },
  'pro.proof-matrix': { action: 'pro.proof-matrix', payloadKey: 'elements', example: '{"action":"pro.proof-matrix","elements":[{"elementId":"E1","elementName":"合同成立","burdenOwner":"plaintiff","supportingEvidenceIds":["EV1"]}]}' },
  'pro.fact-timeline': { action: 'pro.fact-timeline', payloadKey: 'events', example: '{"action":"pro.fact-timeline","events":[{"date":"2026-01-10","actor":"甲方","summary":"签署主合同","amount":100000}]}' },
};

export function normalizePackExecutionInput(
  executionId: string,
  rawInput: Record<string, unknown>,
): { input: Record<string, unknown>; normalized: boolean } {
  const spec = WRAPPER_SPECS[executionId];
  if (!spec) {
    // medical-quick-analyze: fill missing boilerplate envelope fields if LLM sent raw research object
    if (executionId === 'medical-quick-analyze' && !('research' in rawInput) && !('operation' in rawInput)) {
      return {
        normalized: true,
        input: {
          operation: 'run',
          requestId: `med-${Date.now()}`,
          revision: 1,
          research: { studyTitle: String(rawInput.studyTitle ?? '医学循证分析'), ...rawInput },
        },
      };
    }
    if (executionId === 'medical-quick-analyze' && 'research' in rawInput) {
      return {
        normalized: !('operation' in rawInput) || !('requestId' in rawInput) || !('revision' in rawInput),
        input: {
          operation: 'run',
          requestId: `med-${Date.now()}`,
          revision: 1,
          ...rawInput,
        },
      };
    }
    return { input: rawInput, normalized: false };
  }

  if (!spec.payloadKey) {
    return rawInput.action === spec.action
      ? { input: rawInput, normalized: false }
      : { input: { action: spec.action, ...rawInput }, normalized: true };
  }

  if (rawInput.action === spec.action && spec.payloadKey in rawInput) {
    return { input: rawInput, normalized: false };
  }

  // Case A: LLM sent { [payloadKey]: {...} } without `action`
  if (spec.payloadKey in rawInput) {
    return { input: { ...rawInput, action: spec.action }, normalized: true };
  }

  // Case B: LLM sent flat fields directly without wrapping under `payloadKey`
  const stripped = { ...rawInput };
  delete stripped.action;
  if (Object.keys(stripped).length > 0) {
    return {
      input: { action: spec.action, [spec.payloadKey]: stripped },
      normalized: true,
    };
  }
  return { input: rawInput, normalized: false };
}

export function buildPackSchemaRepairHint(executionId: string): string {
  const spec = WRAPPER_SPECS[executionId];
  if (spec) return `参数格式参考：${spec.example}`;
  if (executionId === 'medical-quick-analyze') {
    return '参数格式参考：{"operation":"run","requestId":"med-1","revision":1,"research":{"studyTitle":"...","binaryOutcomes":[...]}}';
  }
  return '';
}
