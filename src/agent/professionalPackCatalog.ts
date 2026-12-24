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
  ],
  'medical-research-cn': [
    {
      executionId: 'medical-quick-analyze',
      purpose: '纯沙箱全栈生物统计、报告规范评分与矢量图生成（无需先读文件）：五段式理论链/多篇综合、CONSORT/STROBE/PRISMA/STARD/TRIPOD 加权核查、CSV Table 1/偏态选型/ANOVA/卡方/相关、二分类 RR/OR/RD/NNT+Fisher+Walsh脆性指数、队列SMD、GRADE、KM生存+SVG、ROC/AUC+DCA+SVG、Logistic(EPV/伪R²)、亚组交互P、Meta(Egger/留一法)+森林图SVG',
      inputHint: '{"operation":"run","requestId":"med-1","revision":1,"research":{"studyTitle":"...","binaryOutcomes":[],"papers":[],"datasets":[],"survivalAnalyses":[],"rocAnalyses":[],"logisticModels":[],"subgroupInteractions":[],"metaAnalyses":[],"reportingChecklists":[{"guideline":"CONSORT|STROBE|PRISMA|STARD|TRIPOD","paperTitle":"...","text":"..."}]}}',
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
    '如需真实医学文献（PMID/DOI/NCT）或公开科学现有技术文献，**必须先调用 `authoritative_research_search`（仅允许 `pubmed` / `europepmc` / `clinicaltrials` / `openalex`）抓取真实元数据与摘要**，严禁编造文献编号；随后将其喂入 `medical-quick-analyze` 或 `ip-cn-prior-art-chart`。',
    '调用成功后，必须在最终回答中忠实呈现引擎返回的精确数值、风险/门禁提示、校验指纹（若有）与合规免责声明；若引擎返回错误或缺少必填参数，请先修正参数重试或向用户追问缺失数值，不得编造结果。',
    ...sections,
  ].join('\n');
}
