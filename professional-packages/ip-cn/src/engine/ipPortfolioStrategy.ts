import type { IpFilingType } from './ipFilingDraft';

export interface IpPortfolioStrategyInput {
  projectName: string;
  industry: 'hardware-iot' | 'software-ai' | 'biopharma' | 'semiconductor' | 'agriculture' | 'consumer-product';
  hasHardwareStructure: boolean;
  hasSoftwareOrAlgorithm: boolean;
  hasDistinctiveAppearance: boolean;
  hasBackendTradeSecrets: boolean;
  isTimeToMarketUrgent: boolean;
  targetOverseasMarkets?: string[];
  firstFilingDate?: string; // YYYY-MM-DD
  brandNames?: string[];
  existingFilings?: Array<{ type: IpFilingType; count: number }>;
}

export interface PortfolioActionItem {
  priority: 'P0-Immediate' | 'P1-NearTerm' | 'P2-Defensive';
  ipType: IpFilingType | 'trade-secret' | 'pct-overseas';
  title: string;
  rationale: string;
  deadlineOrWindow?: string;
}

export interface IpPortfolioStrategyResult {
  schemaVersion: 1;
  projectName: string;
  dualFilingRecommended: boolean;
  moatScore: number;
  trademarkMatrix: {
    coreClasses: number[];
    defensiveClasses: number[];
    notes: string;
  };
  overseasDeadlines: Array<{ milestone: string; dueDate: string; legalBasis: string }>;
  tradeSecretRecommendations: string[];
  actionPlan: PortfolioActionItem[];
  reportMarkdown: string;
  disclaimer: string;
}

function addMonthsIso(isoDate: string, months: number): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]) - 1;
  const day = Number(m[3]);
  const d = new Date(Date.UTC(year, month + months, day));
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

const INDUSTRY_TRADEMARK_MAP: Record<IpPortfolioStrategyInput['industry'], { core: number[]; defensive: number[]; note: string }> = {
  'hardware-iot': { core: [9, 42], defensive: [7, 11, 35, 37, 38], note: '硬件终端核心保护第9类（智能设备/软件）与第42类（研发云服务），防御延伸至第35类电商与第37类维修。' },
  'software-ai': { core: [9, 42], defensive: [35, 38, 41, 45], note: 'AI/SaaS 核心锁定第9类（可下载软件）与第42类（SaaS/算法服务），防御覆盖第35类商业数据与第38类通信。' },
  'biopharma': { core: [5, 42, 44], defensive: [1, 10, 35], note: '医药研发核心保护第5类（药品/制剂）、第42类（医药研发）与第44类（医疗服务），防御第10类器械与第1类原料。' },
  'semiconductor': { core: [9, 42], defensive: [7, 40, 35], note: '芯片半导体核心保护第9类（集成电路/芯片）与第42类（芯片设计），防御第40类晶圆代工加工与第7类半导体设备。' },
  'agriculture': { core: [31, 44], defensive: [1, 5, 29, 30, 35], note: '育种农业核心保护第31类（种子/活植物）与第44类（农业种植服务），防御加工食品类与农资类。' },
  'consumer-product': { core: [35], defensive: [9, 21, 25, 42], note: '消费品需结合具体品类主类并同步布局第35类（线上线下销售推广）。' },
};

export function buildIpPortfolioStrategy(input: IpPortfolioStrategyInput): IpPortfolioStrategyResult {
  const projectName = String(input.projectName ?? '').trim();
  if (!projectName) throw new Error('知识产权组合战略评估必须提供项目名称（projectName）');

  const actionPlan: PortfolioActionItem[] = [];
  const dualFilingRecommended = input.hasHardwareStructure && input.isTimeToMarketUrgent;

  if (dualFilingRecommended) {
    actionPlan.push({
      priority: 'P0-Immediate',
      ipType: 'invention',
      title: '发明专利 + 实用新型「同日双报」（《专利法》第9条）',
      rationale: '产品含实体硬件结构且上市紧迫：同日就同一技术方案分别提交发明与实用新型，先在6~8个月获得实用新型快速确权维权，待发明实审授权时放弃实用新型无缝衔接20年长保护期。',
      deadlineOrWindow: '产品公开发布/参展/销售前完成同日提交',
    });
  } else {
    actionPlan.push({
      priority: 'P0-Immediate',
      ipType: 'invention',
      title: '核心发明专利多主题布局（方法 + 装置 + 设备 + 存储介质）',
      rationale: '围绕核心创新点构筑高壁垒20年发明专利保护网，防范竞争对手仅规避单一主体侵权。',
      deadlineOrWindow: '技术公开或论文发表前提交',
    });
  }

  if (input.hasDistinctiveAppearance) {
    actionPlan.push({
      priority: 'P0-Immediate',
      ipType: 'design',
      title: '外观设计专利（含局部外观设计 / GUI 界面保护）',
      rationale: '保护产品工业外观与核心交互界面，阻断抄袭仿冒与电商渠道侵权。',
      deadlineOrWindow: '产品渲染图/样机公开前提交',
    });
  }

  if (input.industry === 'semiconductor') {
    actionPlan.push({
      priority: 'P0-Immediate',
      ipType: 'ic-layout',
      title: '集成电路布图设计专有权登记',
      rationale: '针对芯片物理版图独创性申请10年布图专有权，严格守住首次商业利用起2年法定登记红线。',
      deadlineOrWindow: '首次商业利用之日起2年内',
    });
  }

  if (input.industry === 'agriculture') {
    actionPlan.push({
      priority: 'P0-Immediate',
      ipType: 'plant-variety',
      title: '植物新品种权申请（DUS 特性对比与亲本系谱固定）',
      rationale: '对具备特异性、一致性、稳定性的新品种依法申请品种权，建立种业核心壁垒。',
      deadlineOrWindow: '国内销售满1年前提交（避免丧失新颖性）',
    });
  }

  if (input.hasSoftwareOrAlgorithm) {
    actionPlan.push({
      priority: 'P1-NearTerm',
      ipType: 'copyright',
      title: '计算机软件著作权登记 + 源代码时间戳存证',
      rationale: '快速确权软件代码表达，满足高企/软著资质、招投标及应用商店上架与维权举证需求。',
      deadlineOrWindow: '首个稳定版本发布后30日内',
    });
  }

  const tmMap = INDUSTRY_TRADEMARK_MAP[input.industry];
  if ((input.brandNames?.length ?? 0) > 0 || input.industry === 'consumer-product') {
    actionPlan.push({
      priority: 'P0-Immediate',
      ipType: 'trademark',
      title: `品牌商标注册矩阵（核心类：${tmMap.core.join('、')}；防御类：${tmMap.defensive.join('、')}）`,
      rationale: `市场未动商标先行，防范恶意抢注与品牌稀释。品牌清单：${input.brandNames?.join('、') || '主品牌/产品子品牌'}。`,
      deadlineOrWindow: '品牌官宣或产品上线前',
    });
  }

  // Trade secret vs patent binary decision
  const tradeSecretRecommendations: string[] = [];
  if (input.hasBackendTradeSecrets) {
    tradeSecretRecommendations.push(
      '【商业秘密优先保留】对部署在云端服务器、竞品无法通过反向工程获知的训练超参、后台风控权重、配方工艺微调参数，建议保留为商业秘密（而非公开写进专利说明书），并建立分级加密、NDA、访问审计与区块链时间戳存证体系。',
    );
    actionPlan.push({
      priority: 'P1-NearTerm',
      ipType: 'trade-secret',
      title: '核心黑盒工艺/后台算法商业秘密保护与存证',
      rationale: '防止专利申请18个月公开后“教会对手却难以取证侵权”，与外围专利形成互补护城河。',
      deadlineOrWindow: '持续执行（研发节点定期存证）',
    });
  }

  // Overseas PCT / Paris Convention timeline
  const overseasDeadlines: Array<{ milestone: string; dueDate: string; legalBasis: string }> = [];
  if ((input.targetOverseasMarkets?.length ?? 0) > 0 && input.firstFilingDate) {
    const m6 = addMonthsIso(input.firstFilingDate, 6);
    const m12 = addMonthsIso(input.firstFilingDate, 12);
    const m30 = addMonthsIso(input.firstFilingDate, 30);
    if (input.hasDistinctiveAppearance && m6) {
      overseasDeadlines.push({ milestone: '外观设计海外优先权截止日', dueDate: m6, legalBasis: '《巴黎公约》第4条（6个月优先权）' });
    }
    if (m12) {
      overseasDeadlines.push({ milestone: '发明/实用新型 PCT 国际申请或巴黎公约优先权截止日', dueDate: m12, legalBasis: '《巴黎公约》第4条 / PCT 条约（12个月优先权）' });
    }
    if (m30) {
      overseasDeadlines.push({ milestone: `PCT 进入目标国家阶段截止日（${input.targetOverseasMarkets!.join('、')}）`, dueDate: m30, legalBasis: 'PCT 第22/39条（优先权日起30个月）' });
    }
    actionPlan.push({
      priority: 'P1-NearTerm',
      ipType: 'pct-overseas',
      title: `海外专利布局（目标市场：${input.targetOverseasMarkets!.join('、')}）`,
      rationale: '在12个月优先权窗口内提交 PCT 国际申请，争取30个月缓冲期评估海外商业化与FTO风险。',
      deadlineOrWindow: m12 ? `优先权截止日 ${m12}` : '首次申请日起12个月内',
    });
  }

  // Compute IP Moat Score (0-100) based on existing coverage vs recommended dimensions
  const existingMap = new Map<IpFilingType, number>();
  for (const e of input.existingFilings ?? []) {
    existingMap.set(e.type, (existingMap.get(e.type) ?? 0) + e.count);
  }
  let score = 20; // baseline for conducting systematic IP strategy
  if ((existingMap.get('invention') ?? 0) > 0) score += 25;
  if ((existingMap.get('utility-model') ?? 0) > 0) score += 10;
  if ((existingMap.get('design') ?? 0) > 0 || !input.hasDistinctiveAppearance) score += 10;
  if ((existingMap.get('trademark') ?? 0) > 0) score += 15;
  if ((existingMap.get('copyright') ?? 0) > 0 || !input.hasSoftwareOrAlgorithm) score += 10;
  if (input.hasBackendTradeSecrets) score += 10;
  const moatScore = Math.min(100, score);

  const lines: string[] = [
    `# ${projectName} — 知识产权全生命周期组合战略与护城河体检报告`,
    '',
    `- **所属行业**：${input.industry}`,
    `- **当前 IP 护城河健康度评分**：${moatScore} / 100`,
    `- **发明+实用新型同日双报建议**：${dualFilingRecommended ? '强烈推荐（《专利法》第9条）' : '按常规发明为主路线'}`,
    `- **商标防御矩阵**：核心类 [${tmMap.core.join('、')}] + 防御类 [${tmMap.defensive.join('、')}]（${tmMap.note}）`,
    '',
    '## 一、分阶段 IP 申报与确权路线图',
    '| 优先级 | 知产类型 | 核心动作 | 建议时间窗口 | 战略理由 |',
    '|--------|----------|----------|--------------|----------|',
    ...actionPlan.map((a) => `| ${a.priority} | ${a.ipType} | ${a.title} | ${a.deadlineOrWindow ?? '-'} | ${a.rationale} |`),
  ];

  if (overseasDeadlines.length > 0) {
    lines.push('', '## 二、海外布局关键法定期限（优先权与 PCT）', '| 里程碑 | 截止日期 | 法律依据 |', '|--------|----------|----------|');
    for (const od of overseasDeadlines) lines.push(`| ${od.milestone} | ${od.dueDate} | ${od.legalBasis} |`);
  }

  if (tradeSecretRecommendations.length > 0) {
    lines.push('', '## 三、商业秘密与专利协同边界', ...tradeSecretRecommendations.map((r) => `- ${r}`));
  }

  return {
    schemaVersion: 1,
    projectName,
    dualFilingRecommended,
    moatScore,
    trademarkMatrix: {
      coreClasses: tmMap.core,
      defensiveClasses: tmMap.defensive,
      notes: tmMap.note,
    },
    overseasDeadlines,
    tradeSecretRecommendations,
    actionPlan,
    reportMarkdown: lines.join('\n'),
    disclaimer: '本知识产权组合战略与期限测算仅供参考，具体海外国家阶段期限与官费减缴政策请以提交时各国官方最新规定及执业代理师复核为准。',
  };
}
