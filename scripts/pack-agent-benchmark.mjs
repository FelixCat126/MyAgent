#!/usr/bin/env node
/**
 * Runs deterministic QuickJS sandbox benchmarks across all 4 signed 2.0.0 professional packs
 * (12 high-stakes cases: Big-4 finance/forensics, CNIPA/PCT IP, China litigation/repealed-law,
 * and NEJM/JAMA biostatistics/E-value/FDR/SVG plots).
 */
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { newQuickJSWASMModule } from 'quickjs-emscripten';

const PACKS = [
  ['finance-cn', 'pack.json'],
  ['ip-cn', 'manifest.json'],
  ['lawyer-cn', 'manifest.json'],
  ['medical-research-cn', 'manifest.json'],
];

const CASES = [
  { packId: 'finance-cn', name: 'CIT汇算+研发加计+小微5%', input: { action: 'tax-cit-adjustment', cit: { entityName: 'T', taxYear: 2026, regime: 'small-low-profit', accountingProfit: 1_000_000, operatingRevenue: 10_000_000, totalWages: 2_000_000, entertainmentExpense: 100_000, qualifiedRdExpense: 200_000 } }, check: (o) => o.output.citPayable === '42500.00' },
  { packId: 'finance-cn', name: 'CAS18递延税/ETR/亏损到期', input: { action: 'finance-deferred-tax-etr', etr: { entityName: 'T', taxYear: 2026, statutoryRate: 0.25, accountingProfit: 1_000_000, currentTaxPayable: 260_000, temporaryDifferences: [{ label: '坏账', openingDiff: 100_000, closingDiff: 140_000 }], nolBuckets: [{ originYear: 2022, remainingLoss: 50_000, carryforwardYears: 5 }] } }, check: (o) => o.output.deferredTaxExpense === '-10000.00' && o.output.nolExpiryAlerts[0].expiringSoon === true },
  { packId: 'finance-cn', name: 'Benford法证数字异常检测', input: { action: 'finance-benford-audit', amounts: Array.from({ length: 40 }, () => 9900) }, check: (o) => o.output.conformity === 'nonconforming' },
  { packId: 'ip-cn', name: 'PCT/巴黎公约全球期限', input: { action: 'ip-cn-global-timeline', timeline: { title: 'AI冷板', filingType: 'invention', firstFilingDate: '2026-01-15', sameDayDualFiling: true, targetJurisdictions: ['CN', 'US', 'EP'] } }, check: (o) => o.output.milestones.some((m) => m.code === 'PCT-31M') },
  { packId: 'ip-cn', name: '权利要求范围量化与扩权预警', input: { action: 'ip-cn-claim-scope', scope: { originalClaimText: '一种冷板，包括：基板及5mm流道。', amendedClaimText: '一种冷板，包括：基板。' } }, check: (o) => o.output.amendedDelta.direction === 'broadened-risk' },
  { packId: 'ip-cn', name: '细则22条依赖树SVG校验', input: { action: 'ip-cn-claim-tree', claimTree: { title: '冷板', claims: [{ claimNumber: 1, text: '独权', dependsOn: [] }, { claimNumber: 2, text: '从权2', dependsOn: [1] }, { claimNumber: 3, text: '多引3', dependsOn: [1, 2] }, { claimNumber: 4, text: '违规多引4', dependsOn: [1, 3] }] } }, check: (o) => o.output.claimTreeSvg.includes('<svg') && o.output.issues.some((i) => i.code === 'MULTI_DEP_ON_MULTI_DEP') },
  { packId: 'lawyer-cn', name: '已废止旧法引用拦截', input: { action: 'pro.citation-audit', text: '根据《合同法》第107条和《担保法》第18条。' }, check: (o) => !o.output.passed && o.output.repealedHits.length === 2 },
  { packId: 'lawyer-cn', name: '强制执行清偿瀑布+264条利息', input: { action: 'pro.enforcement-waterfall', waterfall: { caseTitle: '执行案', recoverablePoolCny: 600_000, securedClaimCny: 400_000, employeeWagesAndSocialCny: 100_000, taxClaimsCny: 50_000, ordinaryClaims: [{ creditor: '甲', amountCny: 100_000 }], overduePrincipalCny: 100_000, overdueDays: 100 } }, check: (o) => o.output.tiers[3].paid === 50_000 && o.output.art264DoubleInterestCny === 1750 },
  { packId: 'lawyer-cn', name: '构成要件举证致命断点', input: { action: 'pro.proof-matrix', elements: [{ elementId: 'E1', elementName: '合同成立', burdenOwner: 'plaintiff', supportingEvidenceIds: ['EV1'] }, { elementId: 'E2', elementName: '违约损失', burdenOwner: 'plaintiff', supportingEvidenceIds: [] }] }, check: (o) => o.output.fatalGapIds.includes('E2') },
  { packId: 'medical-research-cn', name: 'E-value未测量混杂敏感性', input: { operation: 'run', requestId: 'b1', revision: 1, research: { studyTitle: 'E-value', eValueAnalyses: [{ label: '吸烟-肺癌', measure: 'RR', estimate: 3.9, ciLower: 2.8, ciUpper: 5.4 }] } }, check: (o) => o.output.result.eValueAnalyses[0].eValuePoint > 7 },
  { packId: 'medical-research-cn', name: '整群RCT DEFF+BH-FDR多重校正', input: { operation: 'run', requestId: 'b2', revision: 1, research: { studyTitle: 'Cluster+FDR', clusterSampleSizes: [{ label: 'C1', individualSampleSizePerArm: 100, meanClusterSize: 21, icc: 0.05, dropoutRate: 0.1 }], multipleTesting: [{ pValues: [{ label: 'EP1', pValue: 0.01 }, { label: 'EP2', pValue: 0.04 }, { label: 'EP3', pValue: 0.4 }] }] } }, check: (o) => o.output.result.clusterSampleSizes[0].designEffect === 2 && o.output.result.multipleTesting[0].rows[0].bhFdrQ === 0.03 },
  { packId: 'medical-research-cn', name: 'Meta森林图+漏斗图双矢量SVG', input: { operation: 'run', requestId: 'b3', revision: 1, research: { studyTitle: 'MetaSVGs', metaAnalyses: [{ analysisName: '死亡结局', effectMeasure: 'RR', studies: [{ studyId: 'S1', treatmentEvents: 10, treatmentTotal: 100, controlEvents: 20, controlTotal: 100 }, { studyId: 'S2', treatmentEvents: 14, treatmentTotal: 120, controlEvents: 24, controlTotal: 120 }] }] } }, check: (o) => o.output.result.plots.forestPlotSvgs[0].svg.includes('<svg') && o.output.result.plots.funnelPlotSvgs[0].svg.includes('<svg') },
  { packId: 'finance-cn', name: '13周现金流缺口+试算平衡+MUS抽样', input: { action: 'finance-cashflow-mus', cashflow: { openingCash: 100_000, minimumCashBuffer: 80_000, weeks: [{ week: 1, inflow: 20_000, outflow: 60_000 }, { week: 2, inflow: 50_000, outflow: 20_000 }], trialBalance: [{ accountCode: '1001', accountName: '现金', debit: 100, credit: 0 }, { accountCode: '4001', accountName: '实收资本', debit: 0, credit: 100 }], mus: { bookValue: 1_000_000, tolerableMisstatement: 50_000, confidenceFactor: 3, taints: [{ itemId: 'I1', bookAmount: 20_000, auditAmount: 18_000 }] } } }, check: (o) => o.output.rollingCashflow.runwayAlert === true && o.output.trialBalanceCheck.balanced === true && o.output.musAudit.sampleSize === 60 },
  { packId: 'finance-cn', name: '微规则包热更新注入生效', input: { action: 'tax-policy-info', __rulepackOverlay: { policyVersion: '2026.9-hotfix', payload: {} } }, check: (o) => o.output.overlayApplied === true && o.output.policyVersion === '2026.9-hotfix' },
  { packId: 'ip-cn', name: '全面覆盖/等同打分+PCT双语一致性', input: { action: 'ip-cn-infringement-pct', infringement: { claimLabel: '权1', features: [{ featureId: 'F1', claimFeature: '基板', accusedMatch: 'literal' }, { featureId: 'F2', claimFeature: '导热槽', accusedMatch: 'equivalent', estoppelRisk: true }], bilingualClaims: [{ claimNo: 1, cnText: '一种装置，包括5mm基板。', enText: 'An apparatus comprising a 6mm substrate.' }] } }, check: (o) => o.output.infringementScorecard.estoppelBlocked === true && o.output.pctBilingualAudit.issues.some((i) => i.code === 'NUMERIC_MISMATCH') },
  { packId: 'ip-cn', name: '知产微规则包热更新注入生效', input: { action: 'ip-cn-defense-matrix', defense: { industryCluster: 'software-ai-saas', registeredClasses: [9] }, __rulepackOverlay: { policyVersion: '2026.8-hotfix', payload: { niceClassificationEdition: '12th-2026-rev2' } } }, check: (o) => o.output.policyVersion === '2026.8-hotfix' && o.output.niceClassificationEdition === '12th-2026-rev2' },
  { packId: 'lawyer-cn', name: '事实时间轴SVG+同日金额冲突标红', input: { action: 'pro.fact-timeline', title: '买卖合同时间轴', events: [{ date: '2026-03-01', actor: '甲方', summary: '付款', amount: 100_000 }, { date: '2026-03-01', actor: '乙方', summary: '收款', amount: 90_000 }] }, check: (o) => o.output.timelineSvg.includes('<svg') && o.output.conflicts.length === 1 },
  { packId: 'lawyer-cn', name: '合同或裁或审原文精确锚定+规则覆盖', input: { action: 'pro.contract-playbook-matrix', playbook: { archetype: 'tech-development', stance: 'buyer', contractText: '双方发生争议可提交北京仲裁委员会仲裁，或向原告住所地人民法院起诉。' }, __rulepackOverlay: { policyVersion: '2026.7-hotfix', payload: {} } }, check: (o) => o.output.policyVersion === '2026.7-hotfix' && o.output.findings[0].anchorKind === 'exact-span' && o.output.findings[0].anchoredOriginalSpan.includes('北京仲裁委员会') },
  { packId: 'medical-research-cn', name: 'RoB2交通灯SVG+GRADE证据升降级', input: { operation: 'run', requestId: 'b4', revision: 1, research: { studyTitle: 'RoB2+GRADE', rob2Assessments: [{ assessmentName: 'RCT偏倚', studies: [{ studyId: 'Trial-A', d1Randomization: 'low', d2Deviations: 'some-concerns', d3MissingData: 'low', d4Measurement: 'low', d5Selection: 'low' }, { studyId: 'Trial-B', d1Randomization: 'high', d2Deviations: 'low', d3MissingData: 'low', d4Measurement: 'low', d5Selection: 'low' }] }], gradeOutcomes: [{ outcomeName: '总死亡率', studyDesign: 'rct', studyCount: 2, sampleSize: 500, riskOfBias: 'serious', inconsistency: 'serious' }] } }, check: (o) => o.output.result.plots.rob2PlotSvgs[0].svg.includes('<svg') && o.output.result.rob2Assessments[0].studies[1].overall === 'high' && o.output.result.gradeTables[0].certainty === 'low' },
  { packId: 'medical-research-cn', name: '报告规范微规则包热更新注入生效', input: { operation: 'run', requestId: 'b5', revision: 1, research: { studyTitle: 'Overlay', reportingChecklists: [{ guideline: 'CONSORT', text: 'randomized placebo trial blinding allocation concealment sample size primary outcome' }] }, __rulepackOverlay: { policyVersion: '2026.6-hotfix', payload: {} } }, check: (o) => o.output.result.reportingAudits[0].policyVersion === '2026.6-hotfix' },
];

const quickJS = await newQuickJSWASMModule();
const loaded = new Map();
for (const [id, file] of PACKS) {
  const dir = path.join(process.cwd(), 'professional-packages', id);
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
  const code = fs.readFileSync(path.join(dir, manifest.runtime.entry), 'utf8');
  loaded.set(id, { manifest, code });
}

const rows = [];
for (const tc of CASES) {
  const { code } = loaded.get(tc.packId);
  const t0 = performance.now();
  const vm = quickJS.newContext();
  try {
    const loadRes = vm.evalCode(code);
    if (loadRes.error) { const e = vm.dump(loadRes.error); loadRes.error.dispose(); throw new Error(JSON.stringify(e)); }
    loadRes.value.dispose();
    const callRes = vm.evalCode(`JSON.stringify(globalThis.run(${JSON.stringify(tc.input)}))`);
    if (callRes.error) { const e = vm.dump(callRes.error); callRes.error.dispose(); throw new Error(JSON.stringify(e)); }
    const out = JSON.parse(vm.getString(callRes.value));
    callRes.value.dispose();
    const ms = Number((performance.now() - t0).toFixed(1));
    const passed = Boolean(tc.check(out));
    rows.push({ packId: tc.packId, case: tc.name, passed, ms });
  } finally {
    vm.dispose();
  }
}

const passedCount = rows.filter((r) => r.passed).length;
console.log(JSON.stringify({ total: rows.length, passed: passedCount, failed: rows.length - passedCount, rows }, null, 2));
if (passedCount !== rows.length) process.exit(1);
