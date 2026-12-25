/**
 * Compact, host-owned catalog describing chat-ready pure-engine QuickJS executions
 * for each official 2.0 professional pack. Keeps pack internals decoupled from the
 * host while preventing the Agent LLM from blindly guessing executionId/input shapes.
 */

export interface PackToolCatalogEntry {
  executionId: string;
  purpose: string;
  inputHint: string;
}

export const PROFESSIONAL_PACK_LABELS: Record<string, string> = {
  'finance-cn': '中国财税与业财一体化专家',
  'ip-cn': '知识产权全生命周期专家',
  'lawyer-cn': '中国律师全流程专家',
  'medical-research-cn': '医学循证与全栈生物统计专家',
};

const PACK_TOOL_CATALOG: Record<string, readonly PackToolCatalogEntry[]> = {
  'finance-cn': [
    {
      executionId: 'finance-tax-cit-adjustment',
      purpose: '企业所得税汇算清缴精确 Decimal 调增/调减/研发100%加计扣除/小微5%与高新15%测算',
      inputHint: '{"action":"tax-cit-adjustment","cit":{"entityName":"...","taxYear":2026,"regime":"small-low-profit|high-tech|standard","accountingProfit":0,"operatingRevenue":0,"totalWages":0,"entertainmentExpense":0,"advertisingExpense":0,"welfareExpense":0,"unionExpense":0,"educationExpense":0,"charityDonation":0,"nonDeductiblePenalties":0,"qualifiedRdExpense":0,"priorYearLossCarryforward":0,"prepaidCit":0}}',
    },
    {
      executionId: 'finance-tax-vat-calc',
      purpose: '一般纳税人多税率增值税、进项转出、先进制造业5%加计抵减及六税两费减半附加税',
      inputHint: '{"action":"tax-vat-calc","vat":{"entityName":"...","period":"2026-Q1","salesBuckets":[{"label":"销售","taxExclusiveRevenue":0,"rate":0.13}],"currentInputVat":0,"openingCreditCarryforward":0,"inputVatTransferOut":0,"isAdvancedManufacturing":false,"smallMicroHalfSurtax":false}}',
    },
    {
      executionId: 'finance-tax-iit-optimize',
      purpose: '个人所得税汇算与年终奖单独计税/并入综合所得对比、盲区断崖检测与最优拆分',
      inputHint: '{"action":"tax-iit-optimize","iit":{"taxYear":2026,"annualSalary":0,"annualBonus":0,"socialSecurityAndHousingFund":0,"specialAdditionalDeductions":0}}',
    },
    {
      executionId: 'finance-tax-golden-radar',
      purpose: '金税四期稽查风险体检（税负率偏离/股东借款超1年20%视同分红/存货倒挂/发票红冲/社保背离）',
      inputHint: '{"action":"tax-golden-radar","radar":{"entityName":"...","period":"2026-Q1","operatingRevenue":0,"vatPayable":0,"industryVatBurdenFloor":0.025,"endingInventory":0,"shareholderLoanOverOneYear":0}}',
    },
    {
      executionId: 'finance-cfo-advisory',
      purpose: 'CFO 杜邦 ROE 分解、现金循环周期 CCC、Altman Z-Score 及投融资 NPV/IRR/回收期',
      inputHint: '{"action":"cfo-advisory","advisory":{"financials":{...},"investment":{"projectName":"...","discountRate":0.1,"cashFlows":[-1000,400,500,600]}}}',
    },
    {
      executionId: 'finance-workbench-direct',
      purpose: 'CPA 财管工作台（CVP 本量利、DOL/DFL/DTL 杠杆反求、CAPM/WACC、投融资、股债估值）及残差回代',
      inputHint: '{"operation":"run","requestId":"wb-1","revision":1,"action":"run-financial-workbench","workbench":{"calculator":"cvp|leverage|capital-cost|investment|valuation","input":{...},"solve":{"output":"...","target":"...","parameter":"..."}}}',
    },
    {
      executionId: 'finance-consolidation',
      purpose: '多主体集团合并与内部交易/往来/未实现存货毛利/少数股东权益 Decimal 抵销及平衡校验',
      inputHint: '{"action":"finance-consolidation","consolidation":{"groupName":"...","period":"2026","entities":[{"entityId":"P","name":"母公司","ownershipPct":100,"revenue":0,"costOfGoodsSold":0,"netIncome":0,"totalAssets":0,"accountsReceivable":0,"inventory":0,"totalLiabilities":0,"accountsPayable":0,"equity":0}],"eliminations":[{"id":"E1","kind":"revenue-cogs|ar-ap|unrealized-inventory-profit","sellerEntityId":"P","buyerEntityId":"S","amount":0}]}}',
    },
    {
      executionId: 'finance-tax-filing-map',
      purpose: '按 CN-TAX-POLICY-2026 将企业所得税/增值税测算映射至电子税务局标准栏次（A100000–A107040 / 附表一二四）',
      inputHint: '{"action":"finance-tax-filing-map","filing":{"cit":{...},"vat":{...}}}',
    },
    {
      executionId: 'finance-variance-bridge',
      purpose: '量/价/单位成本/费用 Decimal 预算差异桥分解及 12 期滚存现金流最低谷值预警',
      inputHint: '{"action":"finance-variance-bridge","variance":{"entityName":"...","period":"2026","budgetVolume":100,"actualVolume":110,"budgetUnitPrice":50,"actualUnitPrice":48,"budgetUnitCost":30,"actualUnitCost":29,"budgetOpex":500,"actualOpex":520,"openingCash":200,"monthlyNetCashFlows":[{"month":"M1","netCashFlow":-250}]}}',
    },
    {
      executionId: 'finance-deferred-tax-etr',
      purpose: 'CAS 18 递延所得税（DTA/DTL）、有效税率 ETR 调节桥与 5/10 年亏损弥补 FIFO 到期预警',
      inputHint: '{"action":"finance-deferred-tax-etr","etr":{"entityName":"...","taxYear":2026,"statutoryRate":0.25,"accountingProfit":1000000,"currentTaxPayable":260000,"temporaryDifferences":[{"label":"坏账准备","openingDiff":100000,"closingDiff":140000}],"nolBuckets":[{"originYear":2022,"remainingLoss":50000,"carryforwardYears":5}]}}',
    },
    {
      executionId: 'finance-benford-audit',
      purpose: '法证会计 Benford 首位数字异常检测（χ² 与 Nigrini MAD，识别拆单/伪造金额）',
      inputHint: '{"action":"finance-benford-audit","amounts":[123,234,...]}',
    },
    {
      executionId: 'finance-cashflow-mus',
      purpose: '13 周滚动现金流缺口预测、科目试算平衡校验及货币单元抽样（MUS 样本量/推断错报/UEL）',
      inputHint: '{"action":"finance-cashflow-mus","cashflow":{"openingCash":500000,"minimumCashBuffer":100000,"weeks":[{"week":1,"inflow":80000,"outflow":120000}],"trialBalance":[],"mus":{"bookValue":1000000,"tolerableMisstatement":50000}}}',
    },
  ],
  'ip-cn': [
    {
      executionId: 'ip-cn-draft-filing',
      purpose: '7 类知产申请书与权利要求书起草（发明/实用新型/外观/植物新品种/集成电路布图/商标/著作权）+ 法条质检',
      inputHint: '{"action":"ip-cn-draft-filing","draft":{"filingType":"invention|utility-model|design|plant-variety|ic-layout|trademark|copyright","title":"...","innovationPoints":[{"title":"...","description":"...","isCore":true}],"priorArtSharedFeatures":[]}}',
    },
    {
      executionId: 'ip-cn-draft-specification',
      purpose: '规范说明书+≤300字摘要生成与专利法第26条第3/4款支持度及充分公开核查',
      inputHint: '{"action":"ip-cn-draft-specification","specification":{"filingType":"invention|utility-model","title":"...","technicalField":"...","backgroundText":"...","claims":[],"embodiments":[]}}',
    },
    {
      executionId: 'ip-cn-patentability-check',
      purpose: '新颖性单独对比与创造性“三步法”（最接近现有技术→区别特征与实际问题→技术启示/反向教导）预审',
      inputHint: '{"action":"ip-cn-patentability-check","patentability":{"filingType":"invention|utility-model","applicationTitle":"...","claim1Features":[{"id":"F1","text":"..."}],"priorArtRefs":[{"docId":"D1","title":"...","disclosedFeatures":["..."]}]}}',
    },
    {
      executionId: 'ip-cn-oa-response',
      purpose: '审查意见（OA）意见陈述书起草、修改对照表及专利法第33条超范围/禁止反悔风控',
      inputHint: '{"action":"ip-cn-oa-response","oa":{"applicationNumber":"...","applicationTitle":"...","officeActionRound":"OA1","originalSpecificationText":"...","originalClaims":[],"amendedClaims":[],"rejections":[]}}',
    },
    {
      executionId: 'ip-cn-fto-analysis',
      purpose: 'FTO 自由实施（全面覆盖/等同三要素/捐献/禁止反悔/现有技术抗辩）与规避设计建议',
      inputHint: '{"action":"ip-cn-fto-analysis","fto":{"productName":"...","targetPatentNumber":"...","targetPatentTitle":"...","elements":[{"elementId":"A","claimFeature":"...","productFeature":"...","literalMatch":true}]}}',
    },
    {
      executionId: 'ip-cn-portfolio-strategy',
      purpose: '企业 IP 组合战略体检（发明+实用新型同日双报、优先权布局、商标防御矩阵与护城河评分）',
      inputHint: '{"action":"ip-cn-portfolio-strategy","strategy":{...}}',
    },
    {
      executionId: 'ip-cn-prior-art-chart',
      purpose: 'CNIPA 逐特征现有技术对照表（Claim Chart，可配合 authoritative_research_search 的 OpenAlex/EuropePMC 检索结果）、最接近对比文件排序与规避设计矩阵',
      inputHint: '{"action":"ip-cn-prior-art-chart","chart":{"applicationTitle":"...","claimFeatures":[{"id":"F1","text":"..."}],"priorArtDocs":[{"docId":"D1","title":"...","source":"OpenAlex","abstractOrExcerpt":"..."}]}}',
    },
    {
      executionId: 'ip-cn-defense-matrix',
      purpose: '按 CN-IP-STANDARDS-2026 生成尼斯分类第12版跨类防御矩阵与外观设计六面视图人工核查清单',
      inputHint: '{"action":"ip-cn-defense-matrix","defense":{"industryCluster":"software-ai-saas|hardware-medtech|biopharma-health|consumer-ecommerce","registeredClasses":[9,42],"designComparison":null}}',
    },
    {
      executionId: 'ip-cn-claim-tree',
      purpose: '校验权利要求依赖树（缺失/循环/反向/细则第22条多引多）并自动输出可内嵌预览的 SVG 拓扑图',
      inputHint: '{"action":"ip-cn-claim-tree","claimTree":{"title":"...","claims":[{"claimNumber":1,"text":"一种装置...","dependsOn":[]}]}}',
    },
    {
      executionId: 'ip-cn-global-timeline',
      purpose: '巴黎公约/PCT 全球优先权与 30/31 月国家阶段期限表及同日双报放弃节点规划',
      inputHint: '{"action":"ip-cn-global-timeline","timeline":{"title":"...","filingType":"invention|utility-model|design","firstFilingDate":"YYYY-MM-DD","sameDayDualFiling":false,"targetJurisdictions":["CN","US","EP"]}}',
    },
    {
      executionId: 'ip-cn-claim-scope',
      purpose: '权利要求保护范围宽窄度量化评分与修改前后扩缩/第33条超范围风险对比',
      inputHint: '{"action":"ip-cn-claim-scope","scope":{"originalClaimText":"...","amendedClaimText":"..."}}',
    },
    {
      executionId: 'ip-cn-infringement-pct',
      purpose: '专利全面覆盖/等同原则侵权打分卡（含禁止反悔检查）与 PCT 中英双语权利要求一致性核查',
      inputHint: '{"action":"ip-cn-infringement-pct","infringement":{"claimLabel":"权1","features":[{"featureId":"F1","claimFeature":"...","accusedMatch":"literal|equivalent|missing|unreviewed","estoppelRisk":false}],"bilingualClaims":[{"claimNo":1,"cnText":"...","enText":"..."}]}}',
    },
  ],
  'lawyer-cn': [
    {
      executionId: 'pro.statute-deadlines',
      purpose: '诉讼时效/除斥期间/保证期间/上诉期/执行期确定性测算（含中断、中止、20年最长保护期）',
      inputHint: '{"action":"pro.statute-deadlines","statute":{"caseTitle":"...","category":"ordinary-limitation|international-sale-limitation|max-protection-20y|revocation-right-1y|rescission-right-1y|guarantee-period-6m|appeal-judgment-15d|appeal-ruling-10d|appeal-foreign-30d|retrial-6m|enforcement-2y","startDate":"YYYY-MM-DD","asOfDate":"YYYY-MM-DD","interruptions":[],"suspensions":[]}}',
    },
    {
      executionId: 'pro.damages-interest',
      purpose: '违约金超实际损失130%调减预警、LPR 分段利息、民间借贷 4×LPR 上限与迟延履行日万分之1.75双倍利息测算',
      inputHint: '{"action":"pro.damages-interest","damages":{...}}',
    },
    {
      executionId: 'pro.labor-compensation',
      purpose: '劳动争议精算（工龄折算、高薪3倍社平+12年双封顶、N/N+1/2N、二倍工资上限11个月、未休年假200%差额与加班费）',
      inputHint: '{"action":"pro.labor-compensation","labor":{...}}',
    },
    {
      executionId: 'pro.contract-redlines',
      purpose: '合同条款红线风险扫描与修订建议矩阵（区分审查立场）',
      inputHint: '{"action":"pro.contract-redlines","contract":{...}}',
    },
    {
      executionId: 'pro.litigation-budget-evidence',
      purpose: '《诉讼费用交纳办法》阶梯受理费/保全费/执行费测算及证据三性评分',
      inputHint: '{"action":"pro.litigation-budget-evidence","litigation":{"caseTitle":"...","claimAmountCny":100000,"includePreservation":true,"evidences":[]}}',
    },
    {
      executionId: 'pro.calculate-loss',
      purpose: '保守/预期/最佳三情景 Decimal 损失主张测算（本金/利息/违约金/减损扣减）',
      inputHint: '{"action":"pro.calculate-loss","loss":{"items":[{"label":"本金","kind":"principal","amount":"100000.00"}]}}',
    },
    {
      executionId: 'pro.deadline',
      purpose: '工作日/日历日期限起算与顺延计算',
      inputHint: '{"action":"pro.deadline","deadline":{...}}',
    },
    {
      executionId: 'pro.analyze',
      purpose: '争议焦点与证据支撑矩阵分析',
      inputHint: '{"action":"pro.analyze","issues":[],"evidence":[]}',
    },
    {
      executionId: 'pro.contract-playbook-matrix',
      purpose: '5 大行业（买卖/技术开发/SaaS/租赁/劳动）× 甲方/乙方双立场 Playbook 审查、红线替换条款与“或裁或审”预警',
      inputHint: '{"action":"pro.contract-playbook-matrix","playbook":{"archetype":"sales-purchase|tech-development|saas-subscription|lease|labor","stance":"buyer|seller","contractText":"..."}}',
    },
    {
      executionId: 'pro.multi-contract-conflicts',
      purpose: '扫描多份关联协议间准据法、管辖、责任上限、IP归属、付款账期冲突与文件效力顺位条款缺失',
      inputHint: '{"action":"pro.multi-contract-conflicts","contracts":[{"docId":"M1","title":"主合同","disputeForum":"...","paymentDays":30,"liabilityCapPct":100},{"docId":"S1","title":"补充协议","disputeForum":"...","paymentDays":60}]}',
    },
    {
      executionId: 'pro.lpr-standards',
      purpose: '查询 CN-LEGAL-STANDARDS-2026 基准 LPR 历史表与法定封顶标准',
      inputHint: '{"action":"pro.lpr-standards"}',
    },
    {
      executionId: 'pro.citation-audit',
      purpose: '扫描文书中的已废止旧法（合同法/担保法/物权法/侵权责任法/婚姻法等）并映射《民法典》现行条款',
      inputHint: '{"action":"pro.citation-audit","text":"..."}',
    },
    {
      executionId: 'pro.enforcement-waterfall',
      purpose: '测算强制执行法定清偿瀑布（担保→工资社保→税款→普通按比例）、阶梯执行费及民诉法第264条加倍利息',
      inputHint: '{"action":"pro.enforcement-waterfall","waterfall":{"caseTitle":"...","recoverablePoolCny":0,"securedClaimCny":0,"employeeWagesAndSocialCny":0,"taxClaimsCny":0,"ordinaryClaims":[]}}',
    },
    {
      executionId: 'pro.proof-matrix',
      purpose: '构成要件×举证责任×现有证据矩阵，精准标红败诉致命断点与保全优先级',
      inputHint: '{"action":"pro.proof-matrix","elements":[{"elementId":"E1","elementName":"...","burdenOwner":"plaintiff|defendant|reversed","supportingEvidenceIds":[]}]}',
    },
    {
      executionId: 'pro.fact-timeline',
      purpose: '按时间顺序生成案件关键事实时间轴矢量 SVG，并自动标红同日金额/标签冲突',
      inputHint: '{"action":"pro.fact-timeline","title":"案件时间轴","events":[{"date":"2026-01-10","actor":"甲方","summary":"签署协议","amount":100000}]}',
    },
  ],
  'medical-research-cn': [
    {
      executionId: 'medical-quick-analyze',
      purpose: '纯沙箱全栈生统、因果推断、敏感性分析与矢量绘图（SVG自动预览）：五段式理论链、五规范评分、CSV Table 1/ANOVA/卡方/相关、二分类RR/OR/RD/NNT+Fisher+脆性指数、Cox回归(C-index/EPV)、1:1卡钳PSM、E-value未测量混杂、整群RCT样本量DEFF、Bonferroni/BH-FDR多重校正、RoB 2偏倚交通灯SVG、GRADE证据升降级表、文献PMID核真、森林/漏斗/KM/ROC矢量SVG',
      inputHint: '{"operation":"run","requestId":"med-1","revision":1,"research":{"studyTitle":"...","binaryOutcomes":[],"coxModels":[],"psmAnalyses":[],"eValueAnalyses":[],"clusterSampleSizes":[],"multipleTesting":[],"rob2Assessments":[],"gradeOutcomes":[],"referenceAudits":[],"metaAnalyses":[],"survivalAnalyses":[],"rocAnalyses":[],"reportingChecklists":[]}}',
    },
  ],
};

export function getPackToolCatalog(packId: string): readonly PackToolCatalogEntry[] {
  return PACK_TOOL_CATALOG[packId] ?? [];
}

/**
 * Builds a concise, grounded QuickJS execution guide restricted to mounted (and
 * entitled) packs and only executionIds confirmed present in the active manifest.
 */
export function buildProfessionalPackToolGuide(
  packs: ReadonlyArray<{ packId: string; packName?: string; version?: string; availableRunExecutionIds?: ReadonlySet<string> }>,
): string {
  const sections: string[] = [];
  for (const pack of packs) {
    const entries = getPackToolCatalog(pack.packId).filter((entry) =>
      !pack.availableRunExecutionIds || pack.availableRunExecutionIds.has(entry.executionId),
    );
    if (!entries.length) continue;
    const label = pack.packName || PROFESSIONAL_PACK_LABELS[pack.packId] || pack.packId;
    const header = `### ${pack.packId}（${label}${pack.version ? ` v${pack.version}` : ''}）`;
    const lines = entries.map((entry) =>
      `- \`${entry.executionId}\`：${entry.purpose}\n  示例 input：${entry.inputHint}`,
    );
    sections.push([header, ...lines].join('\n'));
  }
  if (!sections.length) return '';
  return [
    '【已挂载签名职业包 — 强制确定性执行契约】',
    '只要当前问题涉及以下任意计算、电子税务局映射、集团合并、法条/时效/违约金/劳动赔偿/诉讼费/双立场Playbook/多合同冲突、7类知产申请起草/说明书/三步法/逐特征Claim Chart/OA/FTO/防御矩阵、或医学论文解读/五大规范评分/统计/脆性指数/EPV/矢量SVG绘图，**必须优先调用 `professional_pack_run` 在本机 QuickJS 沙箱中执行确定性计算**，严禁跳过引擎凭空心算。',
    '如需真实医学文献（PMID/DOI/NCT）、公开科学/预印本现有技术或 DOI 元数据，**必须先调用 `authoritative_research_search`（支持 `pubmed` / `europepmc` / `clinicaltrials` / `openalex` / `crossref` / `arxiv`）抓取真实数据**，严禁编造编号；随后喂入 `medical-quick-analyze` 或 `ip-cn-prior-art-chart`。',
    '调用成功后，必须在最终回答中忠实呈现引擎返回的精确数值、风险/门禁提示、校验指纹（若有）与合规免责声明；若引擎返回错误或缺少必填参数，请先修正参数重试或向用户追问缺失数值，不得编造结果。',
    ...sections,
  ].join('\n');
}
