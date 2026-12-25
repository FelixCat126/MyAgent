// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { newQuickJSWASMModule } from 'quickjs-emscripten';
import { getPackToolCatalog } from './professionalPackCatalog';

type PackManifest = {
  packId: string;
  version: string;
  runtime: { entry: string };
  rolePack: { instructions: { system: string; guidelines: string[]; outputContract?: string } };
  executions: Array<{ id: string; operation: string; steps: Array<{ kind: string; capabilityId?: string }> }>;
};

const PACK_FILES = [
  ['finance-cn', 'pack.json'],
  ['ip-cn', 'manifest.json'],
  ['lawyer-cn', 'manifest.json'],
  ['medical-research-cn', 'manifest.json'],
] as const;

function readPack(packId: string, manifestFile: string) {
  const dir = path.join(process.cwd(), 'professional-packages', packId);
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, manifestFile), 'utf8')) as PackManifest;
  const engineCode = fs.readFileSync(path.join(dir, manifest.runtime.entry), 'utf8');
  return { manifest, engineCode };
}

async function runInQuickJs(engineCode: string, input: unknown): Promise<Record<string, unknown>> {
  const quickJS = await newQuickJSWASMModule();
  const vm = quickJS.newContext();
  try {
    const evalRes = vm.evalCode(engineCode);
    if (evalRes.error) {
      const err = vm.dump(evalRes.error);
      evalRes.error.dispose();
      throw new Error(`QuickJS bundle load failed: ${JSON.stringify(err)}`);
    }
    evalRes.value.dispose();
    const callRes = vm.evalCode(`JSON.stringify(globalThis.run(${JSON.stringify(input)}))`);
    if (callRes.error) {
      const err = vm.dump(callRes.error);
      callRes.error.dispose();
      throw new Error(`QuickJS execution failed: ${JSON.stringify(err)}`);
    }
    const raw = vm.getString(callRes.value);
    callRes.value.dispose();
    return JSON.parse(raw) as Record<string, unknown>;
  } finally {
    vm.dispose();
  }
}

describe('Professional Pack Milestone: Catalog Parity & Live QuickJS Verification', () => {
  it('preserves host 1.5.0 and all four pack versions at 2.0.0', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8')) as { version: string };
    expect(pkg.version).toBe('1.5.0');
    for (const [packId, file] of PACK_FILES) {
      const { manifest } = readPack(packId, file);
      expect(manifest.version).toBe('2.0.0');
    }
  });

  it('guarantees every catalog executionId exists as a single-step pure-engine run execution', () => {
    for (const [packId, file] of PACK_FILES) {
      const { manifest } = readPack(packId, file);
      const entries = getPackToolCatalog(packId);
      expect(entries.length).toBeGreaterThan(0);
      for (const entry of entries) {
        const found = manifest.executions.find((exec) => exec.id === entry.executionId);
        expect(found, `${packId} missing execution ${entry.executionId}`).toBeDefined();
        expect(found!.operation).toBe('run');
        expect(found!.steps).toHaveLength(1);
        expect(found!.steps[0].kind).toBe('engine');
      }
    }
  });

  it('keeps finance-cn guidelines lean and free of internal changelog noise', () => {
    const { manifest } = readPack('finance-cn', 'pack.json');
    expect(manifest.rolePack.instructions.guidelines.every((line) => !/^\d+\.\d+\.\d+\s/.test(line))).toBe(true);
    const totalChars = manifest.rolePack.instructions.guidelines.join('').length;
    expect(totalChars).toBeLessThan(1500);
  });

  it('upgrades medical-research-cn with rich peer-reviewer guidelines and outputContract', () => {
    const { manifest } = readPack('medical-research-cn', 'manifest.json');
    expect(manifest.rolePack.instructions.guidelines.length).toBeGreaterThanOrEqual(10);
    expect(manifest.rolePack.instructions.outputContract).toContain('resultFingerprint');
  });

  it('finance-cn QuickJS catches CIT caps, IIT bonus cliff trap, and Golden Tax IV shareholder loan risk', async () => {
    const { engineCode } = readPack('finance-cn', 'pack.json');
    const cit = await runInQuickJs(engineCode, {
      action: 'tax-cit-adjustment',
      cit: {
        entityName: '示例科技',
        taxYear: 2026,
        regime: 'small-low-profit',
        accountingProfit: 1_000_000,
        operatingRevenue: 10_000_000,
        totalWages: 2_000_000,
        entertainmentExpense: 100_000, // 60% = 60k, 5‰ = 50k -> limit 50k -> add 50k
        qualifiedRdExpense: 200_000, // 100% super-deduction = -200k
      },
    });
    const citOut = cit.output as { adjustments: Array<{ item: string; adjustment: string }>; taxableIncomeBeforeLoss: string; citPayable: string };
    expect(citOut.adjustments.find((a) => a.item === '业务招待费')?.adjustment).toBe('50000.00');
    expect(citOut.taxableIncomeBeforeLoss).toBe('850000.00');
    expect(citOut.citPayable).toBe('42500.00'); // 5% small low profit

    const iit = await runInQuickJs(engineCode, {
      action: 'tax-iit-optimize',
      iit: {
        taxYear: 2026,
        annualSalary: 200_000,
        annualBonus: 36_001, // classic cliff trap: 1 yuan over 36,000 triggers huge jump!
        socialSecurityAndHousingFund: 30_000,
        specialAdditionalDeductions: 24_000,
      },
    });
    const iitOut = iit.output as { inBonusCliffTrap: boolean; bonusCliffWarning: string | null };
    expect(iitOut.inBonusCliffTrap).toBe(true);
    expect(iitOut.bonusCliffWarning).toBeTruthy();

    const radar = await runInQuickJs(engineCode, {
      action: 'tax-golden-radar',
      radar: {
        entityName: '示例科技',
        period: '2026-Q4',
        operatingRevenue: 5_000_000,
        vatPayable: 150_000,
        industryVatBurdenFloor: 0.025,
        endingInventory: 500_000,
        shareholderLoanOverOneYear: 500_000,
      },
    });
    const radarOut = radar.output as { alerts: Array<{ code: string }> };
    expect(radarOut.alerts.some((a) => a.code === 'GT4_SHAREHOLDER_LOAN_DIVIDEND')).toBe(true);
  });

  it('ip-cn QuickJS drafts multi-type filings and blocks equivalents under dedication doctrine', async () => {
    const { engineCode } = readPack('ip-cn', 'manifest.json');
    const draft = await runInQuickJs(engineCode, {
      action: 'ip-cn-draft-filing',
      draft: {
        filingType: 'design',
        title: '液冷散热模组外观',
        designUse: '服务器机柜散热',
      },
    });
    const draftOut = draft.output as { filingType: string; claimsApplicable?: boolean; checklist: string[]; combinedMarkdown: string };
    expect(draftOut.filingType).toBe('design');
    expect(draftOut.claimsApplicable).toBe(false);
    expect(draftOut.combinedMarkdown).toContain('外观设计简要说明');
    expect(draftOut.checklist.some((item) => item.includes('六面正投影视图'))).toBe(true);

    const fto = await runInQuickJs(engineCode, {
      action: 'ip-cn-fto-analysis',
      fto: {
        productName: '新一代冷板',
        targetPatentNumber: 'CN123456789B',
        targetPatentTitle: '双流道散热板',
        elements: [{
          elementId: 'F1',
          claimFeature: '锯齿状导流肋',
          productFeature: '波浪形导流肋',
          literalMatch: false,
          disclosedInSpecButUnclaimed: true,
          equivalentAssessment: { sameMeans: true, sameFunction: true, sameEffect: true, obviousToSkilledPerson: true },
        }],
      },
    });
    const ftoOut = fto.output as { allElementsCovered: boolean; elementVerdicts: Array<{ matchStatus: string }> };
    expect(ftoOut.allElementsCovered).toBe(false);
    expect(ftoOut.elementVerdicts[0].matchStatus).toBe('equivalent-blocked-dedication');
  });

  it('lawyer-cn QuickJS calculates tiered litigation fees and exact appeal/statute deadlines', async () => {
    const { engineCode } = readPack('lawyer-cn', 'manifest.json');
    const lit = await runInQuickJs(engineCode, {
      action: 'pro.litigation-budget-evidence',
      litigation: {
        caseTitle: '买卖合同纠纷',
        claimAmountCny: 500_000,
        includePreservation: true,
        evidences: [],
      },
    });
    const litOut = lit.output as { acceptanceFeeFullCny: number; preservationFeeCny: number };
    expect(litOut.acceptanceFeeFullCny).toBe(8800); // 500k * 0.015 + 1300 = 8800
    expect(litOut.preservationFeeCny).toBeLessThanOrEqual(5000);

    const statute = await runInQuickJs(engineCode, {
      action: 'pro.statute-deadlines',
      statute: {
        caseTitle: '货款逾期案',
        category: 'ordinary-limitation',
        startDate: '2023-01-10',
        asOfDate: '2026-06-01',
        interruptions: [{ date: '2025-05-01', kind: 'demand', description: '发律师函催收' }],
      },
    });
    const statuteOut = statute.output as { status: string; effectiveExpiryDate: string };
    expect(statuteOut.status).toBe('active');
    expect(statuteOut.effectiveExpiryDate).toBe('2028-05-01');
  });

  it('medical-research-cn QuickJS flags Walsh Fragility Index <= 3 and Logistic EPV < 10 overfitting', async () => {
    const { engineCode } = readPack('medical-research-cn', 'manifest.json');
    const out = await runInQuickJs(engineCode, {
      operation: 'run',
      requestId: 'milestone-med-1',
      revision: 1,
      research: {
        studyTitle: '临床干预RCT批判性评价',
        binaryOutcomes: [{
          outcomeName: '30天死亡',
          treatmentEvents: 1,
          treatmentTotal: 50,
          controlEvents: 9,
          controlTotal: 50,
        }],
        logisticModels: [{
          modelName: '并发症多因素模型',
          outcomeName: '并发症',
          featureNames: ['age', 'bmi'],
          rows: [
            { y: 1, x: [70, 29] }, { y: 1, x: [68, 28] }, { y: 1, x: [72, 31] },
            { y: 0, x: [45, 22] }, { y: 0, x: [50, 23] }, { y: 0, x: [48, 21] },
            { y: 0, x: [52, 24] }, { y: 0, x: [42, 20] }, { y: 0, x: [55, 25] },
          ],
        }],
      },
    });
    const res = (out.output as { result: {
      clinicalAdvice: boolean;
      resultFingerprint: string;
      binaryOutcomes: Array<{ fisherPValue: number; fragilityIndex: number | null; fragilityQuotient: number | null }>;
      logisticModels: Array<{ eventsPerVariable: number; epvOverfittingRisk: boolean; mcfaddenR2: number }>;
      issues: Array<{ code: string }>;
    } }).result;
    expect(res.clinicalAdvice).toBe(false);
    expect(res.resultFingerprint).toMatch(/^[a-f0-9]{16}$/);
    expect(res.binaryOutcomes[0].fisherPValue).toBeLessThan(0.05);
    expect(res.binaryOutcomes[0].fragilityIndex).toBeLessThanOrEqual(3);
    expect(res.binaryOutcomes[0].fragilityQuotient).toBeGreaterThan(0);
    expect(res.logisticModels[0].epvOverfittingRisk).toBe(true);
    expect(res.logisticModels[0].eventsPerVariable).toBe(1.5);
    expect(res.logisticModels[0].mcfaddenR2).toBeGreaterThan(0);
    expect(res.issues.some((i) => i.code === 'FRAGILE_SIGNIFICANCE')).toBe(true);
    expect(res.issues.some((i) => i.code === 'LOGISTIC_LOW_EPV')).toBe(true);
  });

  it('Wave 2: verifies finance consolidation & e-tax filing map in QuickJS', async () => {
    const { engineCode } = readPack('finance-cn', 'pack.json');
    const cons = await runInQuickJs(engineCode, {
      action: 'finance-consolidation',
      consolidation: {
        groupName: '示例集团',
        period: '2026',
        entities: [
          { entityId: 'P', name: '母公司', ownershipPct: 100, revenue: 1000, costOfGoodsSold: 600, netIncome: 200, totalAssets: 2000, accountsReceivable: 300, inventory: 200, totalLiabilities: 800, accountsPayable: 100, equity: 1200 },
          { entityId: 'S', name: '子公司', ownershipPct: 80, revenue: 500, costOfGoodsSold: 300, netIncome: 100, totalAssets: 1000, accountsReceivable: 100, inventory: 300, totalLiabilities: 400, accountsPayable: 150, equity: 600 },
        ],
        eliminations: [
          { id: 'E1', kind: 'revenue-cogs', sellerEntityId: 'P', buyerEntityId: 'S', amount: 200 },
          { id: 'E2', kind: 'ar-ap', sellerEntityId: 'P', buyerEntityId: 'S', amount: 100 },
          { id: 'E3', kind: 'unrealized-inventory-profit', sellerEntityId: 'P', buyerEntityId: 'S', amount: 100, unsoldRatio: 0.5, sellerGrossMargin: 0.4 },
        ],
      },
    });
    const consOut = cons.output as { consolidated: { revenue: string; netIncome: string; balanced: boolean; nciEquity: string } };
    expect(consOut.consolidated.revenue).toBe('1300.00');
    expect(consOut.consolidated.netIncome).toBe('280.00'); // 300 - 20 unrealized
    expect(consOut.consolidated.nciEquity).toBe('120.00'); // 20% of 600
    expect(consOut.consolidated.balanced).toBe(true);

    const filing = await runInQuickJs(engineCode, {
      action: 'finance-tax-filing-map',
      filing: {
        cit: { entityName: '示例科技', taxYear: 2026, regime: 'small-low-profit', accountingProfit: 1_000_000, operatingRevenue: 10_000_000, totalWages: 2_000_000, entertainmentExpense: 100_000, qualifiedRdExpense: 200_000 },
      },
    });
    const filingOut = filing.output as { policyRuleSetId: string; citLines: Array<{ formCode: string }> };
    expect(filingOut.policyRuleSetId).toBe('CN-TAX-POLICY-2026');
    expect(filingOut.citLines.some((l) => l.formCode === 'A107012')).toBe(true);
    expect(filingOut.citLines.some((l) => l.formCode === 'A100000')).toBe(true);
  });

  it('Wave 2: verifies ip-cn claim chart & Nice/design defense matrix in QuickJS', async () => {
    const { engineCode } = readPack('ip-cn', 'manifest.json');
    const chart = await runInQuickJs(engineCode, {
      action: 'ip-cn-prior-art-chart',
      chart: {
        applicationTitle: '液冷散热板',
        claimFeatures: [
          { id: 'F1', text: '双层微通道冷板结构' },
          { id: 'F2', text: '非对称湍流导流肋阵列' },
        ],
        priorArtDocs: [
          { docId: 'D1', title: '双层冷板', source: 'OpenAlex', abstractOrExcerpt: '公开了一种双层微通道冷板结构用于服务器散热' },
          { docId: 'D2', title: '导流肋研究', source: 'OpenAlex', abstractOrExcerpt: '讨论非对称湍流导流肋阵列在航空换热中的效应', teachingAwayNote: '高阻力场景下不适用于微通道液冷' },
        ],
      },
    });
    const chartOut = chart.output as { closestPriorArtDocId: string; combinationWarnings: string[] };
    expect(chartOut.closestPriorArtDocId).toBe('D1');
    expect(chartOut.combinationWarnings.some((w) => w.includes('反向教导'))).toBe(true);

    const defense = await runInQuickJs(engineCode, {
      action: 'ip-cn-defense-matrix',
      defense: {
        industryCluster: 'software-ai-saas',
        registeredClasses: [9],
        designComparison: {
          productName: '手持终端A', referenceDesignId: 'ZL-OLD', sixViewCompleted: false,
          shapeDifference: 'minimal', patternDifference: 'minimal', colorDifference: 'moderate', overallVisualImpression: 'similar',
        },
      },
    });
    const defOut = defense.output as { policyRuleSetId: string; missingCoreClasses: number[]; designVisualChecklist: { humanVerificationRequired: boolean; riskSummary: string } };
    expect(defOut.policyRuleSetId).toBe('CN-IP-STANDARDS-2026');
    expect(defOut.missingCoreClasses).toEqual([42]);
    expect(defOut.designVisualChecklist.humanVerificationRequired).toBe(true);
    expect(defOut.designVisualChecklist.riskSummary).toContain('高风险');
  });

  it('Wave 2: verifies lawyer-cn dual-stance playbook, multi-contract conflict matrix & LPR standards in QuickJS', async () => {
    const { engineCode } = readPack('lawyer-cn', 'manifest.json');
    const pb = await runInQuickJs(engineCode, {
      action: 'pro.contract-playbook-matrix',
      playbook: { archetype: 'tech-development', stance: 'buyer', contractText: '本合同争议可提交北京仲裁委员会仲裁或向人民法院起诉。' },
    });
    const pbOut = pb.output as { orArbitrationOrCourtDetected: boolean; findings: Array<{ ruleId: string }> };
    expect(pbOut.orArbitrationOrCourtDetected).toBe(true);
    expect(pbOut.findings.some((f) => f.ruleId === 'td-ip')).toBe(true);

    const mc = await runInQuickJs(engineCode, {
      action: 'pro.multi-contract-conflicts',
      contracts: [
        { docId: 'MSA', title: '主协议', disputeForum: '北京仲裁委', paymentDays: 30, liabilityCapPct: 100 },
        { docId: 'SOW', title: '补充协议', disputeForum: '上海法院', paymentDays: 60, liabilityCapPct: 200 },
      ],
    });
    const mcOut = mc.output as { precedenceClauseMissing: boolean; conflicts: Array<{ field: string }> };
    expect(mcOut.precedenceClauseMissing).toBe(true);
    expect(mcOut.conflicts.length).toBeGreaterThanOrEqual(3);

    const std = await runInQuickJs(engineCode, { action: 'pro.lpr-standards' });
    const stdOut = std.output as { ruleSetId: string; lprReference: unknown[] };
    expect(stdOut.ruleSetId).toBe('CN-LEGAL-STANDARDS-2026');
    expect(stdOut.lprReference.length).toBeGreaterThan(0);
  });

  it('Wave 2: verifies medical-research-cn CONSORT/PRISMA checklist auditor & pure SVG plots in QuickJS', async () => {
    const { engineCode } = readPack('medical-research-cn', 'manifest.json');
    const out = await runInQuickJs(engineCode, {
      operation: 'run',
      requestId: 'wave2-med-1',
      revision: 1,
      research: {
        studyTitle: 'Wave 2 循证绘图与五规范评分',
        metaAnalyses: [{
          analysisName: '主要死亡结局',
          effectMeasure: 'RR',
          studies: [
            { studyId: 'Trial-A', treatmentEvents: 10, treatmentTotal: 100, controlEvents: 18, controlTotal: 100 },
            { studyId: 'Trial-B', treatmentEvents: 12, treatmentTotal: 120, controlEvents: 22, controlTotal: 120 },
          ],
        }],
        survivalAnalyses: [{
          analysisName: '总生存期 OS',
          timeUnit: '月',
          records: [
            { time: 3, event: 1, group: '治疗组' }, { time: 8, event: 0, group: '治疗组' }, { time: 14, event: 1, group: '治疗组' },
            { time: 2, event: 1, group: '对照组' }, { time: 5, event: 1, group: '对照组' }, { time: 10, event: 1, group: '对照组' },
          ],
        }],
        rocAnalyses: [{
          modelName: '生物标志物诊断',
          samples: [
            { score: 0.9, label: 1 }, { score: 0.8, label: 1 }, { score: 0.7, label: 1 },
            { score: 0.3, label: 0 }, { score: 0.2, label: 0 }, { score: 0.1, label: 0 },
          ],
        }],
        reportingChecklists: [{
          guideline: 'CONSORT',
          paperTitle: 'Example RCT',
          text: 'A randomized double-blind trial with allocation concealment, sample size power calculation, NCT01234567, 95% CI primary endpoint, and adverse events.',
        }],
      },
    });
    const res = (out.output as { result: {
      reportingAudits: Array<{ readinessGrade: string; weightedScorePct: number }>;
      plots: { forestPlotSvgs: Array<{ svg: string }>; kmCurveSvgs: Array<{ svg: string }>; rocCurveSvgs: Array<{ svg: string }> };
    } }).result;
    expect(res.reportingAudits[0].weightedScorePct).toBeGreaterThanOrEqual(80);
    expect(res.plots.forestPlotSvgs[0].svg).toContain('<svg');
    expect(res.plots.forestPlotSvgs[0].svg).toContain('随机效应');
    expect(res.plots.kmCurveSvgs[0].svg).toContain('<svg');
    expect(res.plots.rocCurveSvgs[0].svg).toContain('<svg');
  });

  it('Phase 3: verifies variance bridge, IP Rule-22 claim tree SVG, and medical Cox/PSM/reference audit in QuickJS', async () => {
    const fin = readPack('finance-cn', 'pack.json');
    const vb = await runInQuickJs(fin.engineCode, {
      action: 'finance-variance-bridge',
      variance: {
        entityName: '示例科技', period: '2026-H1',
        budgetVolume: 100, actualVolume: 110,
        budgetUnitPrice: 50, actualUnitPrice: 48,
        budgetUnitCost: 30, actualUnitCost: 29,
        budgetOpex: 500, actualOpex: 520,
        openingCash: 100, monthlyNetCashFlows: [{ month: '2026-07', netCashFlow: -160 }, { month: '2026-08', netCashFlow: 90 }],
      },
    });
    const vbOut = vb.output as { reconciled: boolean; totalProfitVariance: string; cashForecast: { negativeCashAlert: boolean; minCashMonth: string } };
    expect(vbOut.reconciled).toBe(true);
    expect(vbOut.cashForecast.negativeCashAlert).toBe(true);
    expect(vbOut.cashForecast.minCashMonth).toBe('2026-07');

    const ip = readPack('ip-cn', 'manifest.json');
    const tree = await runInQuickJs(ip.engineCode, {
      action: 'ip-cn-claim-tree',
      claimTree: {
        title: '双流道冷板',
        claims: [
          { claimNumber: 1, text: '一种双流道液冷板', dependsOn: [] },
          { claimNumber: 2, text: '根据权利要求1所述的冷板', dependsOn: [1] },
          { claimNumber: 3, text: '根据权利要求1或2所述的冷板', dependsOn: [1, 2] },
          { claimNumber: 4, text: '根据权利要求1或3所述的冷板', dependsOn: [1, 3] },
        ],
      },
    });
    const treeOut = tree.output as { claimTreeSvg: string; issues: Array<{ code: string }> };
    expect(treeOut.claimTreeSvg).toContain('<svg');
    expect(treeOut.issues.some((i) => i.code === 'MULTI_DEP_ON_MULTI_DEP')).toBe(true);

    const med = readPack('medical-research-cn', 'manifest.json');
    const out = await runInQuickJs(med.engineCode, {
      operation: 'run', requestId: 'phase3-med', revision: 1,
      research: {
        studyTitle: 'Phase 3 Cox+PSM+文献核真',
        coxModels: [{
          modelName: 'OS Cox 模型', featureNames: ['arm', 'age'],
          rows: [
            { time: 2, event: 1, x: [0, 72] }, { time: 4, event: 1, x: [0, 68] }, { time: 6, event: 1, x: [0, 65] },
            { time: 8, event: 1, x: [1, 60] }, { time: 11, event: 0, x: [1, 55] }, { time: 15, event: 1, x: [1, 52] },
          ],
        }],
        psmAnalyses: [{
          analysisName: '队列 PSM', covariateNames: ['age'],
          rows: [
            { treated: 1, covariates: [50] }, { treated: 1, covariates: [58] }, { treated: 1, covariates: [60] },
            { treated: 1, covariates: [62] }, { treated: 1, covariates: [70] },
            { treated: 0, covariates: [50.5] }, { treated: 0, covariates: [58.2] }, { treated: 0, covariates: [60.1] },
            { treated: 0, covariates: [62.3] }, { treated: 0, covariates: [69.8] },
          ],
        }],
        referenceAudits: [{
          claims: [
            { claimLabel: '主张1', claimedPmid: '12345', claimedYear: '2024', claimedTitleKeywords: ['sepsis'] },
            { claimLabel: '主张2', claimedPmid: '99999999', claimedYear: '2025' },
          ],
          verifiedRecords: [{ id: 'PMID:12345', title: 'Sepsis RCT Trial', year: '2025' }],
        }],
      },
    });
    const res = (out.output as { result: {
      coxModels: Array<{ harrellCIndex: number; epvOverfittingRisk: boolean }>;
      psmAnalyses: Array<{ matchedPairs: number }>;
      referenceAudits: Array<{ verifiedCount: number; issueCount: number }>;
      issues: Array<{ code: string }>;
    } }).result;
    expect(res.coxModels[0].harrellCIndex).toBeGreaterThanOrEqual(0);
    expect(res.coxModels[0].epvOverfittingRisk).toBe(true);
    expect(res.psmAnalyses[0].matchedPairs).toBeGreaterThan(0);
    expect(res.referenceAudits[0].issueCount).toBe(2);
    expect(res.issues.some((i) => i.code === 'COX_LOW_EPV')).toBe(true);
    expect(res.issues.some((i) => i.code === 'REFERENCE_METADATA_MISMATCH')).toBe(true);
  });
});
