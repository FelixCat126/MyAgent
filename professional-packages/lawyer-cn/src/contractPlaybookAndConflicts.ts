import legalStandards from '../resources/legal-standards-2026.json';

export type ContractArchetype = 'sales-purchase' | 'tech-development' | 'saas-subscription' | 'lease' | 'labor';
export type ContractStance = 'buyer' | 'seller';

interface PlaybookRule {
  id: string;
  clauseTopic: string;
  stance: ContractStance | 'both';
  severity: 'high' | 'medium';
  detectRegex: RegExp;
  riskIfMissing: string;
  redlineTemplate: string;
  legalBasis: string;
}

const PLAYBOOK_RULES: Record<ContractArchetype, PlaybookRule[]> = {
  'sales-purchase': [
    { id: 'sp-acceptance', clauseTopic: '验收异议期', stance: 'buyer', severity: 'high', detectRegex: /验收|异议期|质检/, riskIfMissing: '未明确到货验收与隐蔽瑕疵异议期，买方易丧失质量追责权利。', redlineTemplate: '买方于到货后15个工作日内完成初步验收；隐蔽质量瑕疵异议期为交付后12个月（不受初验合格免责限制）。', legalBasis: '《民法典》第620–621条' },
    { id: 'sp-title-risk', clauseTopic: '所有权与风险转移', stance: 'both', severity: 'high', detectRegex: /风险转移|所有权|毁损灭失/, riskIfMissing: '标的物毁损灭失风险转移节点不清。', redlineTemplate: '标的物毁损、灭失风险自卖方完成合同约定地点交付并由买方签收时转移至买方。', legalBasis: '《民法典》第604条' },
    { id: 'sp-liability-cap', clauseTopic: '违约金与责任上限', stance: 'seller', severity: 'high', detectRegex: /责任上限|最高不超过|违约金.*%/, riskIfMissing: '缺乏违约赔偿上限，卖方可能面临远超合同金额的间接损失敞口。', redlineTemplate: '除故意、重大过失及人身伤害外，卖方累计违约赔偿责任以本合同已收款总额100%为限，不包含间接损失。', legalBasis: '《民法典》第584–585条' },
    { id: 'sp-dispute', clauseTopic: '明确唯一争议解决', stance: 'both', severity: 'high', detectRegex: /仲裁委员会|人民法院/, riskIfMissing: '缺少合法有效的管辖法院或唯一仲裁条款，或存在“或裁或审”无效风险。', redlineTemplate: '因本合同引发的争议，提交【明确唯一】仲裁委员会按届时有效规则仲裁（或由合同履行地/原告住所地人民法院管辖，二者严禁并列）。', legalBasis: '《仲裁法》第16条 / 《民诉法》第35条' },
  ],
  'tech-development': [
    { id: 'td-ip', clauseTopic: '委托开发知识产权归属', stance: 'buyer', severity: 'high', detectRegex: /知识产权归|专利申请权归|著作权归|归委托方/, riskIfMissing: '《民法典》第859条默认未约定时专利申请权归研究开发人（乙方）！', redlineTemplate: '本项目产生的所有源代码、文档、技术秘密及专利申请权均归委托方（甲方）独占享有；受托方背景知识产权仅授予甲方永久免费实施许可。', legalBasis: '《民法典》第859条' },
    { id: 'td-source', clauseTopic: '源码与文档交付义务', stance: 'buyer', severity: 'high', detectRegex: /源代码|源码|架构文档|部署手册/, riskIfMissing: '只交付可执行文件将导致后期无法自主维护与二次开发。', redlineTemplate: '每阶段里程碑验收须同步交付完整无混淆源代码、编译脚本、数据库结构及运维部署文档。', legalBasis: '《民法典》第843条' },
    { id: 'td-bg-ip', clauseTopic: '背景知识产权保留', stance: 'seller', severity: 'high', detectRegex: /背景知识产权|已有技术|预存工具/, riskIfMissing: '未剥离自有底层框架/工具库，可能被解释为随项目一并转让。', redlineTemplate: '受托方在合同签署前已拥有的通用组件与工具库属背景知识产权，权属仍归受托方，仅向委托方授予本系统范围内非排他许可。', legalBasis: '《民法典》第859条' },
    { id: 'td-deemed-accept', clauseTopic: '默示验收防陷阱', stance: 'seller', severity: 'medium', detectRegex: /视为验收|默示合格|逾期未反馈/, riskIfMissing: '甲方无限期拖延验收会导致尾款无法回款。', redlineTemplate: '受托方提交交付物后10个工作日内，委托方未出具具体书面缺陷清单的，视为验收合格。', legalBasis: '《民法典》第509条' },
  ],
  'saas-subscription': [
    { id: 'sa-sla', clauseTopic: 'SLA 可用性与赔付', stance: 'buyer', severity: 'high', detectRegex: /SLA|可用性|99\.\d%|服务等级/, riskIfMissing: '缺乏量化停机赔付与持续不可用解约权。', redlineTemplate: '服务月度可用率不低于99.9%；连续故障超24小时或季度达标率低于99%，客户有权按比例抵扣费用或无责解除并退还剩余预付款。', legalBasis: '《民法典》第563条' },
    { id: 'sa-data', clauseTopic: '数据所有权与退场导出', stance: 'buyer', severity: 'high', detectRegex: /数据导出|数据归属|数据删除|个人信息/, riskIfMissing: '合同终止后数据被锁死或违规留存。', redlineTemplate: '客户数据归客户所有；合同终止后30日内供应商应免费提供标准格式（CSV/JSON）全量导出，并于客户确认后15日内彻底删除并出具证明。', legalBasis: '《个人信息保护法》 / 《数据安全法》' },
    { id: 'sa-cap', clauseTopic: '年度订阅费责任封顶', stance: 'seller', severity: 'high', detectRegex: /过去12个月|责任上限|累计赔偿/, riskIfMissing: '云服务中断或数据争议易产生无上限索赔敞口。', redlineTemplate: '双方在本协议项下累计赔偿责任上限为争议发生前12个月内客户实际支付的订阅费用总额。', legalBasis: '《民法典》第584条' },
  ],
  lease: [
    { id: 'ls-sublease', clauseTopic: '转租权与解除条件', stance: 'both', severity: 'medium', detectRegex: /转租|分租/, riskIfMissing: '擅自转租易触发出租人法定解除权。', redlineTemplate: '未经出租人书面同意不得转租；关联公司共享办公除外但承租人仍承担全部连带责任。', legalBasis: '《民法典》第716条' },
    { id: 'ls-deposit', clauseTopic: '押金退还时限', stance: 'buyer', severity: 'high', detectRegex: /押金|保证金.*退还/, riskIfMissing: '未明确退租后押金退还期限与逾期利息。', redlineTemplate: '交房验收合格后15个工作日内无息全额退还押金；逾期按日万分之五支付违约金。', legalBasis: '《民法典》第577条' },
    { id: 'ls-restore', clauseTopic: '装修折价与恢复原状', stance: 'both', severity: 'medium', detectRegex: /恢复原状|装修|添附/, riskIfMissing: '退租时易就不可移动装修归属与拆除费用产生争议。', redlineTemplate: '合同到期不续租时，除双方另行确认留用外，承租人按交付时现状移交，正常损耗除外。', legalBasis: '《民法典》第715条' },
  ],
  labor: [
    { id: 'lb-noncompete', clauseTopic: '竞业限制补偿金', stance: 'both', severity: 'high', detectRegex: /竞业限制|补偿金/, riskIfMissing: '约定竞业限制但未约定经济补偿，或逾期3个月未付可致劳动者请求解除。', redlineTemplate: '竞业限制期不超过2年，按月支付离职前12个月平均工资的30%作为经济补偿，且不低于当地最低工资标准。', legalBasis: '《劳动合同法》第23–24条' },
    { id: 'lb-probation', clauseTopic: '试用期期限与工资红线', stance: 'both', severity: 'high', detectRegex: /试用期/, riskIfMissing: '试用期超法定期限或工资低于转正工资80%属于违法约定。', redlineTemplate: '3年以上固定期限合同试用期≤6个月；试用期工资不得低于同岗位最低档或约定工资的80%且不低于当地最低工资。', legalBasis: '《劳动合同法》第19–20条' },
    { id: 'lb-ip', clauseTopic: '职务发明与作品归属', stance: 'seller', severity: 'medium', detectRegex: /职务发明|职务作品|保密/, riskIfMissing: '缺乏清晰保密与职务成果权属确认。', redlineTemplate: '履行本职工作或主要利用公司物质技术条件完成的发明创造/软件作品属职务成果，专利申请权/著作权归用人单位。', legalBasis: '《专利法》第6条 / 《著作权法》第18条' },
  ],
};

export interface DualStancePlaybookInput {
  archetype: ContractArchetype;
  stance: ContractStance;
  contractText: string;
}

export interface DualStancePlaybookResult {
  schemaVersion: 1;
  policyVersion: string;
  archetype: ContractArchetype;
  stance: ContractStance;
  readinessScore: number;
  coveredClauses: string[];
  findings: Array<{
    ruleId: string;
    clauseTopic: string;
    severity: 'high' | 'medium';
    status: 'missing' | 'warning';
    riskDetail: string;
    redlineTemplate: string;
    legalBasis: string;
    anchorKind: 'exact-span' | 'missing-insertion';
    anchoredOriginalSpan?: string;
  }>;
  orArbitrationOrCourtDetected: boolean;
  reportMarkdown: string;
  disclaimer: string;
}

export interface LegalStandardsOverlayInput {
  policyVersion?: string;
  lprReference?: typeof legalStandards.lprReference;
  caps?: Partial<typeof legalStandards.statutoryCaps>;
}

function findMatchingClauseSpan(contractText: string, matcher: RegExp): string | undefined {
  const sentences = contractText
    .split(/[。；;\r\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 4);
  const hit = sentences.find((s) => matcher.test(s));
  return hit ? hit.slice(0, 260) : undefined;
}

const LEGAL_PLAYBOOK_DISCLAIMER = '本合同立场 Playbook 审查结果基于 CN-LEGAL-STANDARDS-2026 与关键词规则库生成，仅供执业律师人工复核，不构成正式法律意见。';

export function evaluateDualStancePlaybook(
  input: DualStancePlaybookInput,
  overlay?: LegalStandardsOverlayInput,
): DualStancePlaybookResult {
  const activeVersion = typeof overlay?.policyVersion === 'string' && overlay.policyVersion.trim()
    ? overlay.policyVersion.trim()
    : legalStandards.policyVersion;
  const rules = PLAYBOOK_RULES[input.archetype];
  if (!rules) throw new Error(`不支持的合同类型：${input.archetype}`);
  const text = String(input.contractText ?? '');
  const applicable = rules.filter((r) => r.stance === 'both' || r.stance === input.stance);
  const coveredClauses: string[] = [];
  const findings: DualStancePlaybookResult['findings'] = [];

  for (const rule of applicable) {
    if (rule.detectRegex.test(text)) coveredClauses.push(rule.clauseTopic);
    else {
      findings.push({
        ruleId: rule.id,
        clauseTopic: rule.clauseTopic,
        severity: rule.severity,
        status: 'missing',
        riskDetail: rule.riskIfMissing,
        redlineTemplate: rule.redlineTemplate,
        legalBasis: rule.legalBasis,
        anchorKind: 'missing-insertion',
      });
    }
  }

  const orArbitrationOrCourtDetected = /仲裁/.test(text) && /人民法院|诉讼/.test(text) && /或|或者/.test(text);
  if (orArbitrationOrCourtDetected) {
    const exactClause = findMatchingClauseSpan(text, /仲裁.*(?:人民法院|诉讼)|(?:人民法院|诉讼).*仲裁/);
    findings.unshift({
      ruleId: 'invalid-or-arb-or-court',
      clauseTopic: '“或裁或审”无效仲裁条款预警',
      severity: 'high',
      status: 'warning',
      riskDetail: '文本同时包含仲裁与法院诉讼选择措辞，依据《仲裁法解释》第7条极易被认定为仲裁协议无效！',
      redlineTemplate: '仅保留单一确定途径（例如仅提交XX仲裁委员会仲裁，删除“或向人民法院起诉”）。',
      legalBasis: '《最高人民法院关于适用〈仲裁法〉若干问题的解释》第7条',
      anchorKind: exactClause ? 'exact-span' : 'missing-insertion',
      ...(exactClause ? { anchoredOriginalSpan: exactClause } : {}),
    });
  }

  const penalty = findings.reduce((sum, f) => sum + (f.severity === 'high' ? 25 : 12), 0);
  const readinessScore = Math.max(0, 100 - penalty);
  const stanceLabel = input.stance === 'buyer' ? '甲方 / 采购 / 客户 / 委托方' : '乙方 / 供应 / 服务商 / 受托方';

  const reportMarkdown = [
    `## 行业合同双立场 Playbook 审查（${input.archetype} · ${stanceLabel}）`,
    '',
    `- **基准规则包**：${legalStandards.ruleSetId} v${activeVersion}`,
    `- **保护完整度评分**：${readinessScore} / 100（命中保护 ${coveredClauses.length}/${applicable.length}，发现缺口/风险 ${findings.length} 项）`,
    '',
    ...(findings.length ? [
      '| 严重度 | 条款主题 | 风险说明 | 建议替换红线条款 | 法条锚点 |',
      '|--------|----------|----------|------------------|----------|',
      ...findings.map((f) => `| ${f.severity} | ${f.clauseTopic} | ${f.riskDetail} | ${f.redlineTemplate} | ${f.legalBasis} |`),
    ] : ['- 未检出本立场预设高频缺失项；仍需律师通读全文复核具体商务数字与例外条款。']),
    '',
    `> ${LEGAL_PLAYBOOK_DISCLAIMER}`,
  ].join('\n');

  return {
    schemaVersion: 1,
    policyVersion: activeVersion,
    archetype: input.archetype,
    stance: input.stance,
    readinessScore,
    coveredClauses,
    findings,
    orArbitrationOrCourtDetected,
    reportMarkdown,
    disclaimer: LEGAL_PLAYBOOK_DISCLAIMER,
  };
}

export interface ContractDocSnapshot {
  docId: string;
  title: string;
  governingLaw?: string;
  disputeForum?: string;
  paymentDays?: number;
  warrantyMonths?: number;
  liabilityCapPct?: number;
  ipOwner?: string;
  terminationNoticeDays?: number;
  hasPrecedenceClause?: boolean;
}

export interface MultiContractConflictResult {
  schemaVersion: 1;
  docCount: number;
  precedenceClauseMissing: boolean;
  conflicts: Array<{
    field: string;
    severity: 'high' | 'medium';
    valuesByDoc: Array<{ docId: string; title: string; value: string }>;
    recommendation: string;
  }>;
  reportMarkdown: string;
  disclaimer: string;
}

export function analyzeMultiContractConflicts(docs: ContractDocSnapshot[]): MultiContractConflictResult {
  if (!Array.isArray(docs) || docs.length < 2) {
    throw new Error('多合同冲突矩阵至少需要 2 份关联协议');
  }
  const fields: Array<{ key: keyof ContractDocSnapshot; label: string; severity: 'high' | 'medium'; advice: string }> = [
    { key: 'governingLaw', label: '适用法律', severity: 'high', advice: '统一主协议与附件/补充协议的准据法，避免法律适用分裂。' },
    { key: 'disputeForum', label: '争议解决机构/管辖地', severity: 'high', advice: '必须统一管辖法院或唯一仲裁机构，防止出现“或裁或审”或平行诉讼。' },
    { key: 'ipOwner', label: '知识产权归属', severity: 'high', advice: '明确主协议与 SOW/委托开发附件中背景 IP 与前景 IP 权属顺位。' },
    { key: 'liabilityCapPct', label: '责任上限比例(%)', severity: 'high', advice: '消除多份文件之间的赔付封顶冲突，明示除外情形。' },
    { key: 'paymentDays', label: '付款账期(天)', severity: 'medium', advice: '确认补充协议或订单是否明确替代主协议账期。' },
    { key: 'warrantyMonths', label: '质保期(月)', severity: 'medium', advice: '统一验收后质保周期及响应义务。' },
    { key: 'terminationNoticeDays', label: '单方解除通知期(天)', severity: 'medium', advice: '统一解除/不续约通知期限及退费机制。' },
  ];

  const conflicts: MultiContractConflictResult['conflicts'] = [];
  for (const field of fields) {
    const present = docs
      .filter((doc) => doc[field.key] !== undefined && doc[field.key] !== null && String(doc[field.key]).trim() !== '')
      .map((doc) => ({ docId: doc.docId, title: doc.title, value: String(doc[field.key]).trim() }));
    const distinct = new Set(present.map((p) => p.value.toLowerCase()));
    if (distinct.size > 1) {
      conflicts.push({ field: field.label, severity: field.severity, valuesByDoc: present, recommendation: field.advice });
    }
  }

  const precedenceClauseMissing = !docs.some((d) => d.hasPrecedenceClause === true);
  const reportMarkdown = [
    `## 多合同条款冲突矩阵（共对比 ${docs.length} 份协议）`,
    '',
    `- **冲突总数**：${conflicts.length} 项 ｜ **文件效力顺位条款（Precedence）**：${precedenceClauseMissing ? '⚠️ 缺失（强烈建议补充）' : '已约定'}`,
    '',
    ...(conflicts.length ? [
      '| 严重度 | 冲突维度 | 各文件约定 | 修正建议 |',
      '|--------|----------|------------|----------|',
      ...conflicts.map((c) => `| ${c.severity} | ${c.field} | ${c.valuesByDoc.map((v) => `${v.docId}:${v.value}`).join(' vs ')} | ${c.recommendation} |`),
    ] : ['- 所录入结构化核心条款未见明显冲突。']),
    '',
    `> ${LEGAL_PLAYBOOK_DISCLAIMER}`,
  ].join('\n');

  return { schemaVersion: 1, docCount: docs.length, precedenceClauseMissing, conflicts, reportMarkdown, disclaimer: LEGAL_PLAYBOOK_DISCLAIMER };
}

export function lookupLegalStandards(overlay?: LegalStandardsOverlayInput) {
  if (!overlay || typeof overlay !== 'object') {
    return { schemaVersion: 1 as const, overlayApplied: false, ...legalStandards };
  }
  return {
    schemaVersion: 1 as const,
    overlayApplied: true,
    ...legalStandards,
    policyVersion: typeof overlay.policyVersion === 'string' && overlay.policyVersion.trim() ? overlay.policyVersion.trim() : legalStandards.policyVersion,
    lprReference: Array.isArray(overlay.lprReference) && overlay.lprReference.length ? overlay.lprReference : legalStandards.lprReference,
    statutoryCaps: overlay.caps && typeof overlay.caps === 'object' ? { ...legalStandards.statutoryCaps, ...overlay.caps } : legalStandards.statutoryCaps,
  };
}
