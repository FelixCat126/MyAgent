export interface DesktopSlashCommand {
  id: string;
  trigger: string;
  aliases: string[];
  label: string;
  description: string;
  category: '知识产权' | '医学循证' | '法律实务' | '财税专家' | '工作区';
  packId?: 'ip-cn' | 'medical-research-cn' | 'lawyer-cn' | 'finance-cn';
  action?: 'open-workspace';
  promptTemplate?: string;
}

export const DESKTOP_SLASH_COMMANDS: readonly DesktopSlashCommand[] = [
  // 知识产权 2.0
  {
    id: 'ip-patent-draft',
    trigger: '/专利',
    aliases: ['/zl', '/patent', '/权利要求'],
    label: '起草专利申请书与权利要求书',
    description: '按交底材料起草发明/实用新型/外观等7类申请文件与细则21条权利要求书（含质检）',
    category: '知识产权',
    packId: 'ip-cn',
    promptTemplate: '请按专利代理师实务标准为以下技术方案起草【发明/实用新型】专利申请书、两段式独立权利要求、分层防御从属权利要求及第26条第4款质检报告：\n- 技术领域：\n- 现有技术缺陷：\n- 核心创新点与技术效果：\n',
  },
  {
    id: 'ip-three-step',
    trigger: '/三步法',
    aliases: ['/sbf', '/patentability', '/创造性'],
    label: '新颖性与创造性“三步法”预审',
    description: '定位最接近现有技术 D1、提取区别特征与技术启示、推荐从属特征并入策略',
    category: '知识产权',
    packId: 'ip-cn',
    promptTemplate: '请按国知局审查指南“三步法”对以下独立权利要求与对比文件（D1/D2）进行新颖性及创造性对比分析，并给出权利要求修改建议：\n- 权利要求1特征：\n- 对比文件摘要：\n',
  },
  {
    id: 'ip-oa-response',
    trigger: '/OA',
    aliases: ['/oa', '/审查意见', '/答复'],
    label: 'OA 审查意见答复与第33条超范围自检',
    description: '生成正式意见陈述书、修改对照表，自动排查修改超范围与禁止反悔风险',
    category: '知识产权',
    packId: 'ip-cn',
    promptTemplate: '请针对以下国知局审查意见通知书起草《意见陈述书》与权利要求修改对照表，并执行《专利法》第33条修改超范围核查与禁止反悔原则预警：\n- 申请号与驳回条款：\n- 审查员意见要点：\n- 拟修改内容：\n',
  },
  {
    id: 'ip-fto',
    trigger: '/FTO',
    aliases: ['/fto', '/侵权', '/规避设计'],
    label: 'FTO 侵权比对与规避设计',
    description: '全面覆盖、等同三要素、捐献原则、第67条现有技术抗辩与研发规避设计',
    category: '知识产权',
    packId: 'ip-cn',
    promptTemplate: '请对以下我方产品与目标专利独立权利要求开展 FTO 自由实施比对（字面/等同/捐献/禁止反悔/现有技术抗辩），并提出研发规避设计方案：\n- 目标专利权利要求：\n- 我方产品方案：\n',
  },
  // 医学循证 2.0
  {
    id: 'med-paper-read',
    trigger: '/论文',
    aliases: ['/paper', '/医学论文', '/精读'],
    label: '医学论文深度解读（理论点与研究聚焦点）',
    description: '拆解五段式理论逻辑链、PICO、RoB2/NOS 偏倚风险与 HR/OR/RR 95% CI 解读',
    category: '医学循证',
    packId: 'medical-research-cn',
    promptTemplate: '请深度解读以下医学论文，重点提炼【五段式理论逻辑链（背景缺口→假说→机制靶点→证据验证→临床转化）】、【研究聚焦点】、【RoB2/NOS 偏倚风险】及【关键统计量解读】：\n',
  },
  {
    id: 'med-data-parse',
    trigger: '/医学数据',
    aliases: ['/data', '/table1', '/生统', '/生存分析'],
    label: '原始医学数据统计解析',
    description: 'Table 1 基线、偏态推荐 Welch t/Mann-Whitney U、ANOVA、KM 生存、ROC/AUC 与多因素 Logistic',
    category: '医学循证',
    packId: 'medical-research-cn',
    promptTemplate: '请对以下医学研究数据进行生物统计解析（缺失/离群值诊断、Table 1 基线均衡性、组间检验与效应量/回归/生存/ROC分析）：\n',
  },
  // 法律实务 2.0
  {
    id: 'law-contract-review',
    trigger: '/合同审查',
    aliases: ['/ht', '/contract', '/红线'],
    label: '合同深度红线审查与条款修订',
    description: '排查民法典格式免责、或裁或审无效、知产归属空白、默示验收与无限赔偿敞口',
    category: '法律实务',
    packId: 'lawyer-cn',
    promptTemplate: '请以【买方/委托方 或 卖方/受托方】立场对以下合同开展深度红线审查，标注风险等级、法律依据并给出可直接替换的修订条款：\n',
  },
  {
    id: 'law-labor',
    trigger: '/劳动仲裁',
    aliases: ['/labor', '/补偿', '/2N'],
    label: '劳动争议 N/N+1/2N 与加班费精算',
    description: '自动核定工龄折算、高薪三倍社平+12年双封顶、二倍工资差额与未休年假',
    category: '法律实务',
    packId: 'lawyer-cn',
    promptTemplate: '请按《劳动合同法》精算以下劳动争议仲裁赔偿（N / N+1 / 2N、高薪封顶、未签合同二倍工资、未休年假与加班费）：\n- 入离职时间与离职原因：\n- 离职前12个月平均工资与当地社平工资：\n',
  },
  {
    id: 'law-statute',
    trigger: '/时效',
    aliases: ['/deadline', '/诉讼时效', '/上诉期'],
    label: '诉讼时效、除斥期间与诉讼费测算',
    description: '推算时效中断/中止/20年红线、除斥期间及《诉讼费用交纳办法》阶梯费率',
    category: '法律实务',
    packId: 'lawyer-cn',
    promptTemplate: '请核查以下案件的诉讼时效/除斥期间/法定程序期限，并测算对应标的额的法院受理费与保全费：\n- 案由与标的额：\n- 关键时间节点（起算日/催告日/送达日）：\n',
  },
  // 财税专家 2.0
  {
    id: 'fin-cit',
    trigger: '/汇算',
    aliases: ['/cit', '/企税', '/研发加计'],
    label: '企业所得税汇算清缴纳税调整',
    description: '精准核算业务招待费、广宣费、三项经费、研发100%加计扣除与小微/高新税负',
    category: '财税专家',
    packId: 'finance-cn',
    promptTemplate: '请按中国企业所得税法核算以下企业年度汇算清缴纳税调增/调减明细、研发费用100%加计扣除及应补（退）税额：\n- 适用税制（小微/高新/标准）：\n- 会计利润、营业收入与工资总额：\n- 业务招待费/广宣费/三项经费/研发费：\n',
  },
  {
    id: 'fin-iit',
    trigger: '/个税',
    aliases: ['/iit', '/年终奖', '/筹划'],
    label: '个税汇算与年终奖盲区最优拆分',
    description: '对比单独计税与并入综合所得，避开年终奖跳档盲区并输出最优节税拆分方案',
    category: '财税专家',
    packId: 'finance-cn',
    promptTemplate: '请测算以下年度个人所得税汇算清缴方案，对比年终奖单独计税与并入综合所得，并检查是否落入年终奖盲区给出最优拆分方案：\n- 年度工资薪金（不含年终奖）：\n- 全年一次性奖金：\n- 年度三险一金与专项附加扣除：\n',
  },
  {
    id: 'fin-golden-tax',
    trigger: '/金税',
    aliases: ['/gt4', '/税务风险', '/稽查'],
    label: '金税四期税务稽查风险体检',
    description: '排查税负率偏离、股东超1年借款20%个税、存货营收倒挂、发票与社保工资背离',
    category: '财税专家',
    packId: 'finance-cn',
    promptTemplate: '请按金税四期风控指标对以下企业数据进行税务稽查风险体检，给出健康评分与整改建议：\n- 营业收入与应纳增值税：\n- 期末存货与股东超1年借款挂账：\n- 个税工资总额与社保缴费基数：\n',
  },
  // 工作区快捷入口
  {
    id: 'open-pack-workspace',
    trigger: '/工作区',
    aliases: ['/workspace', '/pack', '/职业包'],
    label: '打开已选职业包专业工作区',
    description: '直接跳转至当前激活的签名职业包交互式工作台',
    category: '工作区',
    action: 'open-workspace',
  },
  {
    id: 'privacy-redact',
    trigger: '/脱敏',
    aliases: ['/redact', '/privacy', '/隐私'],
    label: '一键本地隐私脱敏（身份证/手机/银行卡/密钥）',
    description: '在本地自动遮蔽常见个人身份、银行卡与 API 密钥，保护客户数据安全',
    category: '工作区',
    promptTemplate: '请先将以下文本中的敏感信息粘贴在下方，点击输入框右侧「脱敏」盾牌图标即可一键本地遮蔽身份证/手机号/银行卡/密钥：\n',
  },
];

/**
 * Matches slash commands when input starts with `/` (single-line prefix before space/newline).
 * Returns empty array if input is not an active slash command query.
 */
export function matchDesktopSlashCommands(input: string): DesktopSlashCommand[] {
  if (!input.startsWith('/')) return [];
  if (input.includes('\n') || input.includes(' ')) return [];
  const q = input.trim().toLowerCase();
  if (q === '/') return [...DESKTOP_SLASH_COMMANDS];
  return DESKTOP_SLASH_COMMANDS.filter((cmd) => (
    cmd.trigger.toLowerCase().includes(q)
    || cmd.aliases.some((a) => a.toLowerCase().includes(q))
    || cmd.label.toLowerCase().includes(q)
    || cmd.category.toLowerCase().includes(q.slice(1))
  ));
}
