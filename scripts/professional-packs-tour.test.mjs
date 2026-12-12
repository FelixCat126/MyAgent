import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  parseProfessionalPackTourArguments,
  selectProfessionalPackTourSources,
} from './professional-packs-tour.mjs';
import {
  PROFESSIONAL_PACK_TOUR_SCENARIOS,
  licenseFeaturesForPack,
  mergePermissionExpansion,
  nextMinorVersion,
} from './professional-pack-tour-scenarios.mjs';

test('tour selection supports discovery and explicit pack lists', async () => {
  assert.deepEqual(parseProfessionalPackTourArguments([]), { packIds: undefined });
  assert.deepEqual(parseProfessionalPackTourArguments(['--packs', 'finance-cn,ip-cn']), { packIds: ['finance-cn', 'ip-cn'] });
  assert.throws(() => parseProfessionalPackTourArguments(['finance-cn', 'finance-cn']), /重复/);
  const selected = await selectProfessionalPackTourSources({ packIds: ['finance-cn', 'ip-cn', 'lawyer-cn'] });
  for (const packId of ['finance-cn', 'ip-cn', 'lawyer-cn']) {
    const source = selected.find((candidate) => candidate.packId === packId);
    assert.ok(source);
    assert.equal(source.scenario.packId, packId);
    assert.equal(source.manifest.packId, packId);
    assert.ok(source.manifest.version);
  }
});

test('a discovered future package without a real adapter fails explicitly', async (t) => {
  const packagesRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-tour-selection-'));
  t.after(() => fs.rm(packagesRoot, { recursive: true, force: true }));
  const directory = path.join(packagesRoot, 'future-cn');
  await fs.mkdir(directory);
  await fs.writeFile(path.join(directory, 'manifest.json'), JSON.stringify({ packId: 'future-cn', version: '1.0.0' }));
  await assert.rejects(selectProfessionalPackTourSources({ packagesRoot, packIds: ['future-cn'] }), /尚未注册真实业务场景适配器/);
});

test('license features are defined for new IDs and preserve lawyer compatibility', () => {
  assert.deepEqual(licenseFeaturesForPack('lawyer-cn'), ['lawyer-cn', 'legal.intake', 'legal.pleading', 'legal.case-law', 'legal.pro']);
  for (const packId of ['finance-cn', 'ip-cn', 'tax-cn', 'bid-cn', 'construction-cost-cn', 'hr-payroll-cn', 'insurance-claims-cn', 'compliance-cn']) {
    assert.deepEqual(licenseFeaturesForPack(packId), [packId]);
    assert.ok(licenseFeaturesForPack(packId).every((feature) => feature !== undefined));
  }
});

test('permission expansion merges capabilities by ID without duplicates or mutation', () => {
  const requirement = { id: 'runtime.tasks', apiVersion: '1.0.0', permission: 'tools.invoke', hosts: ['myagent:professional-pack-host'] };
  const manifest = { rolePack: { permissions: ['tools.invoke'] }, capabilities: [requirement] };
  const expanded = mergePermissionExpansion(manifest, requirement);
  assert.equal(expanded.capabilities.length, 1);
  assert.deepEqual(expanded.capabilities[0], requirement);
  assert.deepEqual(expanded.rolePack.permissions, ['tools.invoke']);
  assert.notEqual(expanded, manifest);
  const added = mergePermissionExpansion({ rolePack: { permissions: [] }, capabilities: [] }, requirement);
  assert.equal(added.capabilities.length, 1);
  assert.deepEqual(added.rolePack.permissions, ['tools.invoke']);
});

test('tour update versions come from the Manifest', () => {
  assert.equal(nextMinorVersion('1.0.0', 1), '1.1.0');
  assert.equal(nextMinorVersion('1.8.0', 2), '1.10.0');
  assert.throws(() => nextMinorVersion('1.0.0-beta.1', 1), /无法/);
});

test('only real business adapters are registered and retain file assertions', async () => {
  assert.deepEqual(Object.keys(PROFESSIONAL_PACK_TOUR_SCENARIOS).sort(), [
    'audit-assurance-cn', 'bid-cn', 'compliance-cn', 'construction-cost-cn', 'customs-trade-cn', 'finance-cn', 'forensic-accounting-cn',
    'hr-payroll-cn', 'insurance-claims-cn', 'ip-cn', 'lawyer-cn', 'tax-cn',
  ]);
  const financeScenario = PROFESSIONAL_PACK_TOUR_SCENARIOS['finance-cn'];
  const finance = await fs.readFile(new URL('./professional-pack-tour-finance-cn.mjs', import.meta.url), 'utf8');
  assert.equal(typeof financeScenario.uiSmoke, 'function');
  const ip = PROFESSIONAL_PACK_TOUR_SCENARIOS['ip-cn'].runBusiness.toString();
  // PDF page loading lives in the shared delivery reader, not the scenario body.
  const ipSource = await fs.readFile(new URL('./professional-pack-tour-ip-cn.mjs', import.meta.url), 'utf8');
  const lawyer = PROFESSIONAL_PACK_TOUR_SCENARIOS['lawyer-cn'].runBusiness.toString();
  const tax = PROFESSIONAL_PACK_TOUR_SCENARIOS['tax-cn'].runBusiness.toString();
  const construction = PROFESSIONAL_PACK_TOUR_SCENARIOS['construction-cost-cn'].runBusiness.toString();
  const bid = PROFESSIONAL_PACK_TOUR_SCENARIOS['bid-cn'].runBusiness.toString();
  const compliance = PROFESSIONAL_PACK_TOUR_SCENARIOS['compliance-cn'].runBusiness.toString();
  const insurance = PROFESSIONAL_PACK_TOUR_SCENARIOS['insurance-claims-cn'].runBusiness.toString();
  const payroll = PROFESSIONAL_PACK_TOUR_SCENARIOS['hr-payroll-cn'].runBusiness.toString();
  const audit = PROFESSIONAL_PACK_TOUR_SCENARIOS['audit-assurance-cn'].runBusiness.toString();
  const forensic = PROFESSIONAL_PACK_TOUR_SCENARIOS['forensic-accounting-cn'].runBusiness.toString();
  const customs = PROFESSIONAL_PACK_TOUR_SCENARIOS['customs-trade-cn'].runBusiness.toString();
  for (const name of ['财务脱敏摘要.docx', '财务脱敏摘要.pdf', '财务脱敏摘要.xlsx',
    '财务敏感结账底稿.docx', '财务敏感结账底稿.pdf', '财务敏感结账底稿.xlsx']) {
    assert.ok(finance.includes(name), `missing finance artifact ${name}`);
  }
  assert.match(finance, /runWorkspaceObjectSmoke/);
  assert.match(finance, /actionId: 'run-reconciliation'/);
  assert.match(finance, /actionId: 'submit-review'/);
  assert.match(finance, /actionId: 'create-revision'/);
  assert.match(finance, /actionId: 'deliver-results'/);
  assert.match(finance, /actionId: 'deliver-sensitive-results'/);
  assert.match(finance, /executionId === 'finance-deliver'/);
  assert.match(finance, /executionId === 'finance-deliver-sensitive'/);
  assert.match(finance, /input: \{ delivery: \{ mode: 'draft', scope: 'redacted-summary' \} \}/);
  assert.match(finance, /plan\?\.mode === 'draft'/);
  assert.match(finance, /manifest\.mode === 'draft'/);
  assert.match(finance, /delivery: \{ mode: 'final', scope: 'redacted-summary' \}/);
  // TEST-ONLY rule resources can only produce a marked sensitive draft; a
  // sensitive production final requires a non-testOnly signed resource.
  assert.match(finance, /mode: 'draft', scope: 'sensitive-detail'/);
  assert.match(finance, /sensitiveAuthorization: \{ detailGranted: true, scopeGranted: true \}/);
  assert.match(finance, /expectedFingerprint: reviewed\.resultFingerprint/);
  assert.match(finance, /release\.manifest\.files\.find/);
  assert.match(finance, /sha256: descriptor\.sha256/);
  assert.match(finance, /preflightNoCheckpoint: true/);
  assert.match(finance, /preflightForbiddenTexts/);
  assert.match(finance, /output\.result === undefined && finalStep && finalStep\.checkpoint === undefined/);
  assert.doesNotMatch(finance, /runPendingFinalRejection|对账说明\.docx|对账结果\.xlsx/);
  assert.match(finance, /openingEvidence/);
  assert.match(finance, /carriedFrom/);
  assert.match(finance, /closingItemId/);
  assert.match(finance, /run\.json/);
  assert.match(finance, /manifest\.artifacts/);
  assert.match(finance, /ExcelJS\.ValueType\.String/);
  assert.match(finance, /published\.generationId === generationId/);
  assert.match(finance, /publishedDiskFilesMatch/);
  assert.match(finance, /record-publication 历史成果真实存在/);
  assert.match(ip, /ipMedia\.length === 2/);
  assert.match(ipSource, /PDFDocument\.load/);
  assert.match(lawyer, /word\/document\.xml/);
  assert.match(lawyer, /远山制造有限公司/);
  assert.match(tax, /PDFDocument\.load/);
  assert.match(tax, /税务计算底稿\.xlsx/);
  assert.match(tax, /manifest\.artifacts/);
  assert.match(tax, /ValueType\.String/);
  assert.match(construction, /construction-units-csv/);
  assert.match(construction, /85\.50/);
  assert.match(construction, /manifest\.artifacts/);
  assert.match(construction, /stringAmountColumns|ValueType\.String/);
  assert.match(bid, /source\.read 冻结快照、原件与引擎 provenance 哈希一致/);
  assert.match(bid, /manifest\.artifacts/);
  assert.match(bid, /不执行平台上传、CA 签名或递交/);
  assert.match(compliance, /SENSITIVE_SENTINELS/);
  assert.match(compliance, /知悉风险不等于整改完成/);
  assert.match(compliance, /snapshotPath/);
  assert.match(insurance, /expectedTransitions/);
  assert.match(insurance, /rawMaterials/);
  assert.match(insurance, /sensitiveExport/);
  assert.match(payroll, /independentlyConserved/);
  assert.match(payroll, /redacted-summary/);
  assert.match(payroll, /sensitive-detail/);
  assert.doesNotMatch(payroll, /grantIds:\[\]/);
  assert.match(audit, /POP-RECEIVABLES/);
  assert.match(audit, /upperMisstatementBound/);
  assert.match(audit, /stringAmountColumns/);
  assert.match(forensic, /fundFlows/);
  assert.match(forensic, /sensitiveOriginalExport/);
  assert.match(forensic, /不自动作欺诈、司法鉴定、责任、诉讼/);
  assert.match(customs, /dutiableValueCny/);
  assert.match(customs, /totalTaxPayable/);
  assert.match(customs, /aggregate-and-anonymous-tax-lines/);
  for (const scenario of Object.values(PROFESSIONAL_PACK_TOUR_SCENARIOS)) {
    assert.ok(scenario.updatePlan, `${scenario.packId} must exercise update and rollback`);
    const business = scenario.runBusiness.toString();
    assert.match(business, /historyTaskId/);
    assert.match(business, /historyHashes/);
    assert.match(business, /revokeRelease/);
    assert.match(business, /expireRun/);
  }
});

test('1.3.0 adapters exercise real preflights and domain loops with actual artifact assertions', async () => {
  const [ui, ip, bid, compliance, generic] = await Promise.all([
    fs.readFile(new URL('./professional-pack-tour-ui.mjs', import.meta.url), 'utf8'),
    fs.readFile(new URL('./professional-pack-tour-ip-cn.mjs', import.meta.url), 'utf8'),
    fs.readFile(new URL('./professional-pack-tour-bid-cn.mjs', import.meta.url), 'utf8'),
    fs.readFile(new URL('./professional-pack-tour-compliance-cn.mjs', import.meta.url), 'utf8'),
    fs.readFile(new URL('./professional-packs-tour.mjs', import.meta.url), 'utf8'),
  ]);
  assert.match(ui, /preflightInput = input/);
  assert.match(ui, /if \(preflightInput !== input\) await fillInput\(preflightInput\)/);
  assert.match(ui, /if \(preflightInput !== input\) await fillInput\(input\)/);
  assert.match(ui, /preflightResultViewLabel/);
  assert.match(ui, /preflightAction\.viewId/);
  assert.match(ui, /preflightNoCheckpoint/);

  for (const expected of [
    "preflightActionId: 'preflight-trademark'", 'preflightInput', 'preflightNoCheckpoint: true', 'preflightOutputForbiddenTexts',
    'imageMaterialFiles', "actionId:'record-response-delivery'", "actionId:'register-subsequent-notice'",
    'responseBinding', 'currentResponseDelivery', 'subsequentNotices', 'ipSubsequentNoticeArchive',
    'publishedFileHashesMatch(noticeDelivery.result.outputs.publication',
  ]) assert.ok(ip.includes(expected), `missing IP 1.3.0 adapter contract ${expected}`);

  for (const expected of [
    "preflightActionId: 'preflight-bid-quotation'", 'preflightInput', 'preflightNoCheckpoint: true', 'preflightOutputForbiddenTexts',
    '报价预检', 'Q-PREFLIGHT-SECRET', "actionId: 'review-bid-opening'", "actionId:'review-bid-opening'",
    'openingReconciliationReview', 'opening-reconciliation.json', 'uiOpeningWorkpaper', 'openingJson', '开标行勾稽',
  ]) assert.ok(bid.includes(expected), `missing bid 1.3.0 adapter contract ${expected}`);
  assert.match(generic, /独立开标记录\.md/);
  assert.match(generic, /报价预检/);
  assert.match(generic, /Q-PREFLIGHT-SECRET/);

  for (const expected of [
    "preflightActionId: 'preflight-compliance-dsr'", 'preflightInput', 'preflightNoCheckpoint: true', 'preflightOutputForbiddenTexts',
    'dsrMappings', 'retentionDispositionForTour', 'EV-RETENTION-COMPLETE', 'RET-DISP-ANON-TOUR',
    '保存到处置关闭', 'uiResultJson.result.retentionDispositions', 'completedDisposition',
    'currentRetentionDispositionComplete',
  ]) assert.ok(compliance.includes(expected), `missing compliance 1.3.0 adapter contract ${expected}`);
});

test('third-round compliance, customs and IP adapters exercise recovery loops', async () => {
  const [compliance, ip, customs] = await Promise.all([
    fs.readFile(new URL('./professional-pack-tour-compliance-cn.mjs', import.meta.url), 'utf8'),
    fs.readFile(new URL('./professional-pack-tour-ip-cn.mjs', import.meta.url), 'utf8'),
    fs.readFile(new URL('./professional-pack-tour-customs-trade-cn.mjs', import.meta.url), 'utf8'),
  ]);
  for (const expected of [
    'noRouteAssessmentFromSources', "input: { deliveryMode: 'final' }", 'not-required-no-active-route',
    'productionRuleRequirementMet', "noRoutePublished.ruleBasis?.kind === 'no-cross-border-rule-required'",
    'noRouteManifest?.classification?.ruleBasis?.kind', 'compliance-cn-ui-no-route-final-completed',
  ]) assert.ok(compliance.includes(expected), `missing compliance no-route tour contract ${expected}`);
  for (const expected of [
    'UI-PATENT-RESTORATION', "status: 'missed'", "outcome: 'granted'", 'RESTORATION_NOT_GRANTED:deadline-1',
    'ip-cn-ui-restoration-review-completed', 'ip-cn-ui-restoration-final-completed', "sheet.name === '权利恢复'",
    'restorationArchive?.json?.result?.procedure?.proceduralDeadlines',
  ]) assert.ok(ip.includes(expected), `missing IP restoration tour contract ${expected}`);
  for (const expected of [
    'ui-customs-late-lineage', 'UI-LATE-CORRECTION-RECEIPT-A', 'UI-RVC-SUPERSESSION-V1-V2',
    'CORRECTED_DECLARATION_REFERENCE_UNKNOWN', 'CORRECTION_CUSTOMS_RECEIPT_UNKNOWN', 'productionReady === true',
    "getWorksheet('更正回执匿名投影')", 'customs-trade-cn-ui-late-evidence-delivery-completed',
  ]) assert.ok(customs.includes(expected), `missing customs late-evidence tour contract ${expected}`);
});

test('third-round funds recovery adapters exercise balance, bank retry and settlement returns', async () => {
  const [forensic, payroll, insurance] = await Promise.all([
    fs.readFile(new URL('./professional-pack-tour-forensic-accounting-cn.mjs', import.meta.url), 'utf8'),
    fs.readFile(new URL('./professional-pack-tour-hr-payroll-cn.mjs', import.meta.url), 'utf8'),
    fs.readFile(new URL('./professional-pack-tour-insurance-claims-cn.mjs', import.meta.url), 'utf8'),
  ]);
  for (const expected of [
    'T-UI-BALANCE-LATE', 'appendBalanceAdjustments', 'appendBalanceClosures', 'expectedBalanceFingerprint',
    'forensicBalanceRecoveryArchive', '法证会计 UI 按新 fingerprint 重关', 'TOUR-CLOSE-R3-',
  ]) assert.ok(forensic.includes(expected), `missing forensic balance tour contract ${expected}`);
  for (const expected of [
    'HR-TOUR-BANK-ROOT-PARTIAL', 'HR-TOUR-BANK-RETRY-FINAL', 'rowResults', 'supersedesPlanId', 'retryOfPlanId',
    'hrPayrollBankRetryArchive', '银行核对安全计数', '18211.00',
  ]) assert.ok(payroll.includes(expected), `missing payroll retry tour contract ${expected}`);
  for (const expected of [
    'AD-UI-E2', 'AD-UI-E3', 'PR-UI-1', 'RR-UI-1', 'PAY-UI-2', 'claimantNetPaid', 'netRecovery',
    'insuranceSettlementReturnsArchive', 'CLOSE-UI-RETURNS', 'decidedResult.revision',
  ]) assert.ok(insurance.includes(expected), `missing insurance returns tour contract ${expected}`);
});

test('third-round deep workflow adapters exercise construction, audit and lawyer recovery', async () => {
  const [construction, audit, lawyer] = await Promise.all([
    fs.readFile(new URL('./professional-pack-tour-construction-cost-cn.mjs', import.meta.url), 'utf8'),
    fs.readFile(new URL('./professional-pack-tour-audit-assurance-cn.mjs', import.meta.url), 'utf8'),
    fs.readFile(new URL('./professional-pack-tour-lawyer-cn.mjs', import.meta.url), 'utf8'),
  ]);
  for (const expected of [
    'CERT-UI-DIFF', 'RELEASE-UI-4', 'RECON-UI-FINAL', 'settlementReconciliations', 'retentionOutstandingAmount',
    'constructionRecoveryArchive', 'PROGRESS_CERTIFICATE_DIFFERENCE',
  ]) assert.ok(construction.includes(expected), `missing construction recovery tour contract ${expected}`);
  for (const expected of [
    'carryForward', 'TEST-ONLY-UI-CARRY-REVIEWER-SECRET', 'carriedForward', 'completionRecords: [], signOffs: []',
    'auditCarryForwardArchive', '本代 current',
  ]) assert.ok(audit.includes(expected), `missing audit carry-forward tour contract ${expected}`);
  for (const expected of [
    'lossClaim', 'lost-profit-ui', "scenarioId: 'conservative'", '2500.00', 'lossScenarioId',
    'lawyerLossClaimArchive', '不与维修估算混合',
  ]) assert.ok(lawyer.includes(expected), `missing lawyer loss tour contract ${expected}`);
});

test('finance six-source UI final requires independent accounting, dual authorization and drift non-publication', async () => {
  const finance = await fs.readFile(new URL('./professional-pack-tour-finance-cn.mjs', import.meta.url), 'utf8');
  assert.match(finance, /independentlyRecalculatedClose/);
  assert.match(finance, /previewRecords\(byKind\.get\('accounts'\)\)/);
  assert.match(finance, /previewRecords\(byKind\.get\('opening-balances'\)\)/);
  assert.match(finance, /previewRecords\(byKind\.get\('vouchers'\)\)/);
  for (const field of ['trialMatches', 'agingMatches', 'cashMatches', 'incomeMatches', 'balanceMatches']) {
    assert.ok(finance.includes(field), `missing independent ${field}`);
  }
  for (const amount of ['1520.00', '10.00', '170.00', '1390.00']) {
    assert.ok(finance.includes(amount), `missing authoritative close amount ${amount}`);
  }
  assert.match(finance, /driftPolicy\.cashFlowItems\[0\]\.label = 'DRIFT-SAME-ID-CASH-LABEL'/);
  assert.match(finance, /完整计算语义不一致/);
  assert.match(finance, /driftTask\?\.status === 'failed'/);
  assert.match(finance, /pathMissing\(path\.join\(publishedRoot, driftGeneration\)\)/);
  assert.match(finance, /!driftTask\.result\?\.outputs\?\.prepared/);
  assert.match(finance, /!driftTask\.result\?\.outputs\?\.published/);
  for (const sentinel of ['客户甲', '供应商乙', 'INV-002', 'AP-002', 'POSTED', '300.00', 'CLOSE_REVIEWER', 'CLOSE_REVIEW_REASON']) {
    assert.ok(finance.includes(sentinel), `missing sensitive/redaction sentinel ${sentinel}`);
  }
  assert.match(finance, /sha256\(await fs\.readFile\(ordinaryArchivePath\)\) === ordinaryArchiveHash/);
});
test('finance UI preparation authorizes six base workbooks plus an isolated source-revision workbook before launch', async () => {
  const source = await fs.readFile(new URL('./professional-packs-tour.mjs', import.meta.url), 'utf8');
  for (const fixture of ['professional-ui-source.xlsx', 'professional-ui-source.txt',
    '财务巡游-发票-2026-01.xlsx', '财务巡游-银行-2026-01.xlsx', '财务巡游-账簿-2026-01.xlsx',
    '财务巡游-科目-2026-01.xlsx', '财务巡游-期初-2026-01.xlsx', '财务巡游-凭证-2026-01.xlsx', '财务巡游-来源修订-2026-01.xlsx']) {
    assert.ok(source.includes(fixture), `missing fixture ${fixture}`);
  }
  for (const expected of [
    "['I1', 'NO-1', '100.00'", "['I2', 'NO-2', '20.00'", "['I2', 'NO-2', '9.99'",
    "['B1', '60.00', 'NO-1'", "['B1', '60.00', 'NO1'", "['B2', '40.00', ''", "['B2', '4000.00', ''",
    "['L1', '60.00', 'I1', 'B1'", "['L2', '20.00', ''",
    "['1122', '200.00', '0.00', '客户甲', 'INV-OPEN'", "['2202', '0.00', '300.00', '供应商乙', 'AP-OPEN'",
    "['V1', '1', '2026-01-05', '1122', '300.00'", "['V5', '2', '2026-01-25', '1001', '0.00', '30.00'",
  ]) assert.ok(source.includes(expected), `missing finance fixture row ${expected}`);
  assert.match(source, /financeTestSources\.push\(target\)/);
  assert.match(source, /source\.packId === 'finance-cn'\s*\? financeTestSources/);
  assert.match(source, /testSources\.filter\(\(filePath\) => !financeTestSources\.includes\(filePath\)\)/);
  assert.match(source, /MYAGENT_PROFESSIONAL_PACK_TEST_SOURCES: JSON\.stringify\(testSources\)/);
  assert.match(source, /MYAGENT_PROFESSIONAL_PACK_TEST_SOURCES_BY_PACK: JSON\.stringify\(testSourcesByPack\)/);
  assert.match(source, /source\.packId === 'lawyer-cn'/);
});

test('finance 1.6-1.9, tax 1.4 and bid 1.4 adapters exercise the new real host loops and artifacts', async () => {
  const [finance, tax, bid, generic] = await Promise.all([
    fs.readFile(new URL('./professional-pack-tour-finance-cn.mjs', import.meta.url), 'utf8'),
    fs.readFile(new URL('./professional-pack-tour-tax-cn.mjs', import.meta.url), 'utf8'),
    fs.readFile(new URL('./professional-pack-tour-bid-cn.mjs', import.meta.url), 'utf8'),
    fs.readFile(new URL('./professional-packs-tour.mjs', import.meta.url), 'utf8'),
  ]);
  for (const expected of [
    "actionId: 'create-source-revision'", "viewIds: ['source-revision']", "operation: 'replace'", "operation: 'add'",
    "'source-revision-sourced'", "'source-revision-previewed'", 'sourceRevisionSha', 'sourceRevisedGrants.length > taskGrantIds(calculated).length',
    'currentReviewMatches(sourceReviewed, 2)', 'generatorVersion === `finance-cn-${release.manifest.version}`', 'financeSourceRevisionArchive',
    'runTaxonomyUnverifiedMonthEndTour', 'UNVERIFIED_MATERIAL', 'TEST-ONLY-财务未验真月结三表-draft.zip',
    'runFinancialWorkbenchTour', 'run-financial-workbench', 'finance-workbench', 'financeWorkbenchWorkbook',
    "FINANCE_FILES.sourceRevision", "'更正当期账簿'", "'新增账簿'", 'sourceArtifactsVerified',
  ]) assert.ok(finance.includes(expected), `missing finance 1.6 adapter contract ${expected}`);
  assert.ok(generic.includes("'finance-cn:source-revision-path': path.join(directory, '财务巡游-来源修订-2026-01.xlsx')"));
  assert.ok(generic.includes('财务巡游-来源修订-2026-01.xlsx'));

  for (const expected of [
    'portal-tax-overpayment-downward-r2', "amount: '99.00'", 'overpaymentAmount', 'unresolvedOverpaymentAmount',
    "kind: 'refund'", "kind: 'other-disposition'", 'paymentReceiptReference', 'TOUR-USER-REFUND-040', 'TOUR-USER-OTHER-060',
    'UNRELATED-PAYMENT-RECEIPT', 'portal-tax-overpayment-next-r3', 'portal-tax-overpayment-archive-v1',
    'overpaymentArtifactsVerified', 'overpaymentDispositionRows', 'taxOverpaymentArchive', 'trustedNextPeriodOpening',
  ]) assert.ok(tax.includes(expected), `missing tax 1.4 adapter contract ${expected}`);
  assert.match(tax, /overpaymentManifest\.taxRefund === false/);
  assert.match(tax, /overpaymentPdf\.getPageCount\(\) > 0/);

  for (const expected of [
    'portal-bid-final-source-r2', "actionId:'revise-bid-review'", 'revise-read-sources', 'BID-TOUR-REVISED-FINAL-FREEZE',
    "mode: 'final-freeze'", 'portal-bid-final-source-complete-v1', 'finalFrozenEntries', 'frozen-manifest.json',
    'Buffer.from(zipped).equals(snapshot)', 'Buffer.from(zipped).equals(original)', 'finalPublishedByName',
    'canonical(finalPublication.artifacts) === canonical(finalPublished.artifacts)', 'bidFinalSourceArchive',
    'postFreezeSourceIds', 'sourceReadStepId', 'finalRuleBasis',
  ]) assert.ok(bid.includes(expected), `missing bid 1.4 adapter contract ${expected}`);
  assert.match(bid, /finalPublication\.mode === 'final-freeze'/);
  assert.match(bid, /finalPublished\.mode === 'final'/);

  const { productionRuleFixture } = await import('./professional-pack-tour-bid-cn.mjs');
  const fixture = productionRuleFixture();
  const resource = JSON.parse(await fs.readFile(new URL('../professional-packages/bid-cn/rules/local-tour-methodology.json', import.meta.url), 'utf8'));
  assert.deepEqual(resource, fixture);
  assert.equal(resource.reviewStatus, 'verified');
  assert.equal(resource.synthetic, false);
  assert.equal(resource.testOnly, false);
  assert.ok(resource.effectiveFrom && resource.retrievedAt);
});
test('generic tour applies expiry and revocation to every registered lifecycle', async () => {
  const source = await fs.readFile(new URL('./professional-packs-tour.mjs', import.meta.url), 'utf8');
  assert.match(source, /for \(const lifecycleSource of lifecycleSources\)/);
  assert.match(source, /expiryAndRevocationPacks\.push\(packId\)/);
  assert.match(source, /revokedPackIds\.add\(packId\)/);
  assert.doesNotMatch(source, /selected\.find\(\(source\) => \{\s*const state = scenarioStates/);
  assert.match(source, /Promise\.all\(updateSources\.map/);
  assert.match(source, /tour-missing-release/);
  assert.match(source, /并发更新中单包失败保留旧版/);
});

test('payroll and insurance UI workbooks are isolated from the shared tax fixture', async () => {
  for (const [file, uniqueName] of [
    ['professional-pack-tour-hr-payroll-cn.mjs', 'hr-payroll-ui-source.xlsx'],
    ['professional-pack-tour-insurance-claims-cn.mjs', 'insurance-claims-ui-source.xlsx'],
  ]) {
    const source = await fs.readFile(new URL(`./${file}`, import.meta.url), 'utf8');
    assert.ok(source.includes(uniqueName), `${file} must use ${uniqueName}`);
    assert.doesNotMatch(source, /documentsDir, 'professional-ui-source\.xlsx'/);
    assert.ok(source.includes(`sourceFileName: '${uniqueName}'`));
    assert.match(source, /async prepareUiSources\(/);
  }
});

test('finance 1.7 discovery confirms drafts before running and covers real three-statement artifacts', async () => {
  const [tour, ui, e2e] = await Promise.all([
    fs.readFile(new URL('./professional-pack-tour-finance-cn.mjs', import.meta.url), 'utf8'),
    fs.readFile(new URL('./professional-pack-tour-ui.mjs', import.meta.url), 'utf8'),
    fs.readFile(new URL('../electron/pack-service/realProfessionalPacks.e2e.test.ts', import.meta.url), 'utf8'),
  ]);
  assert.match(tour, /discoveryCheck: true/);
  assert.match(ui, /真实工作簿发现逐 Sheet 给出建议且不创建任务/);
  assert.match(ui, /人工确认只回填来源草稿且不自动运行/);
  assert.match(ui, /未验真建议回填为来源草稿/);
  for (const expected of [
    'finance-preflight-identify-sources', 'workbook.discover', 'discoverySha256', 'discoverySize',
    'balanceSheetStatement', 'incomeStatementStatement', 'cashFlowStatement',
    '财务敏感结账底稿.xlsx', 'MYAGENT_FINANCE_DISCOVERY_ARTIFACT_DIR',
  ]) assert.ok(e2e.includes(expected), `missing real discovery artifact contract ${expected}`);
});

test('lawyer 1.12 contract disposition tour keeps source, revision, minimization and final gates', async () => {
  const [tour, generic, e2e] = await Promise.all([
    fs.readFile(new URL('./professional-pack-tour-lawyer-cn.mjs', import.meta.url), 'utf8'),
    fs.readFile(new URL('./professional-packs-tour.mjs', import.meta.url), 'utf8'),
    fs.readFile(new URL('../electron/pack-service/realProfessionalPacks.e2e.test.ts', import.meta.url), 'utf8'),
  ]);
  for (const expected of [
    'contract-disposition.run', 'contract-disposition.revise', 'contract-disposition.review', 'contract-disposition.deliver',
    'lawyerContractDispositionDraftArchive', 'lawyerContractDispositionFinalArchive', 'invalidatedReviewCount',
    'CD_ITEM_DEFERRED', '部分处置 final 在文件 staging 前失败且零发布', 'TOUR-CONTRACT-ORIGINAL-SECRET',
    '律师逐项合同处置工作底稿.docx', '律师逐项合同处置工作底稿.xlsx', 'effectiveContractGenerated',
  ]) assert.ok(tour.includes(expected), `missing lawyer contract disposition tour contract ${expected}`);
  assert.ok(generic.includes("'lawyer-cn:contract-left-source'"));
  assert.ok(generic.includes("'lawyer-cn:contract-right-source'"));
  for (const expected of [
    'runs lawyer contract dispositions from real DOCX sources through immutable final artifacts',
    'contract-disposition-left.docx', 'selected-documents.parse', 'selected-semantic.diff',
    'lawyer-contract-disposition-defer-final', 'HOST-LAWYER-AMENDED-1', 'draftHashes', 'manifest.artifacts',
  ]) assert.ok(e2e.includes(expected), `missing lawyer real host contract ${expected}`);
});

test('audit 1.5 source revisions replay real add/replace sources with redacted immutable receipts', async () => {
  const [tour, generic, e2e, quickjs] = await Promise.all([
    fs.readFile(new URL('./professional-pack-tour-audit-assurance-cn.mjs', import.meta.url), 'utf8'),
    fs.readFile(new URL('./professional-packs-tour.mjs', import.meta.url), 'utf8'),
    fs.readFile(new URL('../electron/pack-service/realProfessionalPacks.e2e.test.ts', import.meta.url), 'utf8'),
    fs.readFile(new URL('../professional-packages/audit-assurance-cn/tests/artifact/quickjs.test.ts', import.meta.url), 'utf8'),
  ]);
  for (const expected of [
    'audit-assurance-cn-revise-sources', 'revise-audit-sources', 'source-late-workpapers',
    'auditSourceRevisionArchive', 'expectedPreviousSha256', 'newSha256', 'source-revision-previewed',
    'AUDIT-SOURCE-REVISION-REASON-SECRET', 'AUDIT-SOURCE-REVIEWER-SECRET',
  ]) assert.ok(tour.includes(expected), `missing audit source revision tour contract ${expected}`);
  assert.ok(generic.includes('audit-ui-source-revised.xlsx'));
  for (const expected of [
    'replays audit source additions and replacements with real hashes and immutable old delivery',
    'audit-source-wrong-hash-r2', 'audit-source-wrong-grant-r2', 'audit-source-valid-r2',
    'source-late-workpapers', 'oldArchiveSha', '来源修订回执',
  ]) assert.ok(e2e.includes(expected), `missing audit real source revision contract ${expected}`);
  for (const expected of ['replays added and replaced sources with safe immutable receipts in built QuickJS', 'source-quickjs-late', '可重放来源基线']) {
    assert.ok(quickjs.includes(expected), `missing audit QuickJS source revision contract ${expected}`);
  }
});

test('encrypted professional drafts preserve raw JSON and clear without effect replay', async () => {
  const [tour, host, declarative, service] = await Promise.all([
    fs.readFile(new URL('./professional-pack-draft-tour.mjs', import.meta.url), 'utf8'),
    fs.readFile(new URL('../src/features/packWorkspace/ProfessionalPackWorkspaceHost.tsx', import.meta.url), 'utf8'),
    fs.readFile(new URL('../src/features/packWorkspace/DeclarativePackWorkspace.tsx', import.meta.url), 'utf8'),
    fs.readFile(new URL('../electron/pack-service/draftService.ts', import.meta.url), 'utf8'),
  ]);
  for (const expected of [
    'encrypted-drafts.json', 'professionalPackDraftGet',
    '重开恢复未解析 JSON 原文和来源描述', '恢复过程不创建任务或自动执行', '接受任务后精确清除对应草稿',
    '错误 origin 不能恢复执行入口', '新选择的来源需重新选择授权',
  ]) assert.ok(tour.includes(expected), `missing encrypted draft tour contract ${expected}`);
  for (const expected of ['draftClearRequested', 'pendingActionRequest.current?.draftKey', 'draftScopeKeyRef', 'draftNeedsSourceReauthorization']) {
    assert.ok(host.includes(expected), `missing host draft lifecycle guard ${expected}`);
  }
  for (const expected of ['rawDraft', 'onDraftChange', 'onDraftClear', 'jsonDrafts', 'draftEditVersion']) {
    assert.ok(declarative.includes(expected), `missing raw JSON draft support ${expected}`);
  }
  for (const expected of ['safeStorage', 'MAX_DRAFT_BYTES', 'O_NOFOLLOW', 'handle.sync()', 'fs.rename', 'getPersistEncryptionStatus']) {
    assert.ok(service.includes(expected), `missing encrypted atomic draft store ${expected}`);
  }
});
