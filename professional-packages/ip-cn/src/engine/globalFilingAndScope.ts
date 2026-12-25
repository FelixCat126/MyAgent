export interface GlobalFilingInput {
  title: string;
  filingType: 'invention' | 'utility-model' | 'design';
  firstFilingDate: string; // YYYY-MM-DD
  sameDayDualFiling?: boolean;
  targetJurisdictions?: Array<'CN' | 'US' | 'EP' | 'JP' | 'KR'>;
}

export interface GlobalFilingMilestone {
  code: string;
  date: string;
  label: string;
  jurisdiction: string;
  legalBasis: string;
}

export interface GlobalFilingTimelineResult {
  schemaVersion: 1;
  title: string;
  filingType: GlobalFilingInput['filingType'];
  firstFilingDate: string;
  maxTermExpiryDate: string;
  milestones: GlobalFilingMilestone[];
  estimatedOfficialFeeBands: Array<{ jurisdiction: string; stage: string; note: string }>;
  reportMarkdown: string;
  disclaimer: string;
}

function addMonthsIso(iso: string, months: number): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) throw new Error(`无效日期格式（需 YYYY-MM-DD）：${iso}`);
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1 + months, Number(m[3])));
  return dt.toISOString().slice(0, 10);
}

const GLOBAL_DISCLAIMER = '本全球优先权与 PCT 期限规划按基准月数计算，未计入当地法定节假日顺延与特殊加速审查规则；正式递交前须由代理师按官方受理回执复核。';

export function buildGlobalFilingTimeline(input: GlobalFilingInput): GlobalFilingTimelineResult {
  const targets = input.targetJurisdictions?.length ? input.targetJurisdictions : ['CN', 'US', 'EP'];
  const priorityMonths = input.filingType === 'design' ? 6 : 12;
  const termYears = input.filingType === 'invention' ? 20 : input.filingType === 'design' ? 15 : 10;

  const milestones: GlobalFilingMilestone[] = [
    { code: 'CN-BASE', date: input.firstFilingDate, label: '在先申请日（优先权基准日）', jurisdiction: 'CN', legalBasis: '《专利法》第29条' },
    { code: 'PARIS-DEADLINE', date: addMonthsIso(input.firstFilingDate, priorityMonths), label: `巴黎公约优先权届满（${priorityMonths}个月）`, jurisdiction: targets.join('/'), legalBasis: '《巴黎公约》第4条' },
  ];
  if (input.filingType !== 'design') {
    milestones.push(
      { code: 'PCT-INTL-FILING', date: addMonthsIso(input.firstFilingDate, 12), label: 'PCT 国际申请最晚递交日', jurisdiction: 'WO', legalBasis: 'PCT 条约第8条' },
      { code: 'PCT-PUBLISH', date: addMonthsIso(input.firstFilingDate, 18), label: 'PCT/发明申请 18 个月公开节点', jurisdiction: 'WO/CN', legalBasis: '《专利法》第34条' },
      { code: 'PCT-30M', date: addMonthsIso(input.firstFilingDate, 30), label: 'PCT 进入 CN/US/JP 国家阶段（30个月）', jurisdiction: 'CN/US/JP', legalBasis: 'PCT 条约第22/39条' },
      { code: 'PCT-31M', date: addMonthsIso(input.firstFilingDate, 31), label: 'PCT 进入 EP 欧洲局国家阶段（31个月）', jurisdiction: 'EP', legalBasis: 'EPC Rule 159' },
      { code: 'CN-SUBSTANTIVE-REQ', date: addMonthsIso(input.firstFilingDate, 36), label: '中国发明实质审查请求最晚节点（3年）', jurisdiction: 'CN', legalBasis: '《专利法》第35条' },
    );
  }
  if (input.sameDayDualFiling && input.filingType === 'invention') {
    milestones.push({
      code: 'DUAL-FILING-ALERT',
      date: addMonthsIso(input.firstFilingDate, 24),
      label: '同日双报注意：发明获批授权前须声明放弃在先实用新型专利权',
      jurisdiction: 'CN',
      legalBasis: '《专利法》第9条',
    });
  }
  milestones.sort((a, b) => a.date.localeCompare(b.date));

  const feeMap: Record<string, string> = {
    CN: '申请/实审官费低，符合条件可申请 70%-85% 费减',
    US: 'Micro/Small/Large 实体阶梯差异大，需提前核查 IDS 披露义务',
    EP: '官费与译文/指定国成本较高，建议结合单一专利 UP 评估',
    JP: '需日语高质量翻译并注意 3 年实审请求期限',
    KR: '注意 3 年实审请求期及优先权副本 DAS 电子交换',
  };
  const estimatedOfficialFeeBands = targets.map((j) => ({ jurisdiction: j, stage: '国家阶段/巴黎直进', note: feeMap[j] ?? '按当地现行官费标准' }));

  const maxTermExpiryDate = addMonthsIso(input.firstFilingDate, termYears * 12);
  const reportMarkdown = [
    `## 全球专利布局与 PCT/巴黎公约期限表：${input.title}`,
    '',
    `- **在先申请日**：${input.firstFilingDate} ｜ **法定最长保护期至**：${maxTermExpiryDate}（${termYears}年）`,
    '',
    '| 截止日期 | 节点 | 地域 | 法规依据 |',
    '|----------|------|------|----------|',
    ...milestones.map((m) => `| ${m.date} | ${m.label} | ${m.jurisdiction} | ${m.legalBasis} |`),
    '',
    `> ${GLOBAL_DISCLAIMER}`,
  ].join('\n');

  return {
    schemaVersion: 1,
    title: input.title,
    filingType: input.filingType,
    firstFilingDate: input.firstFilingDate,
    maxTermExpiryDate,
    milestones,
    estimatedOfficialFeeBands,
    reportMarkdown,
    disclaimer: GLOBAL_DISCLAIMER,
  };
}

export interface ClaimScopeInput {
  originalClaimText: string;
  amendedClaimText?: string;
}

export interface ClaimScopeResult {
  schemaVersion: 1;
  breadthScore: number; // 0 (very narrow) - 100 (very broad)
  transitionType: 'open' | 'closed' | 'semi-open' | 'unknown';
  flags: string[];
  amendedDelta?: {
    amendedBreadthScore: number;
    scoreDelta: number;
    direction: 'narrowed' | 'broadened-risk' | 'unchanged';
    note: string;
  };
  reportMarkdown: string;
}

function scoreClaim(text: string): { score: number; transitionType: ClaimScopeResult['transitionType']; flags: string[] } {
  const flags: string[] = [];
  let score = 80;
  let transitionType: ClaimScopeResult['transitionType'] = 'unknown';
  if (/包括|包含|comprising/i.test(text)) transitionType = 'open';
  else if (/由.*组成|consisting of/i.test(text)) { transitionType = 'closed'; score -= 25; flags.push('封闭式措辞“由...组成”显著收窄保护范围。'); }
  else if (/基本由.*组成|consisting essentially of/i.test(text)) { transitionType = 'semi-open'; score -= 12; }

  const numericMatches = text.match(/\d+(?:\.\d+)?\s*(?:%|℃|mm|cm|nm|ms|s|Hz|kHz|MHz|W|kW|V|mV|MPa|Pa)/gi) ?? [];
  if (numericMatches.length > 0) {
    score -= Math.min(25, numericMatches.length * 6);
    flags.push(`含 ${numericMatches.length} 处数值/单位限定，缩小字面覆盖范围但增强稳定性。`);
  }
  const vagueHits = text.match(/大约|约|大致|基本|优选|例如|等|较高|较低|适当/g) ?? [];
  if (vagueHits.length > 0) flags.push(`检出模糊/非限定词（${Array.from(new Set(vagueHits)).join('、')}），易引发《专利法》第26条第4款不清楚驳回。`);
  if (text.length > 260) {
    score -= 12;
    flags.push('独立权利要求文本偏长（>260字），特征过多可能降低侵权取证与覆盖能力。');
  }
  return { score: Math.max(5, Math.min(100, score)), transitionType, flags };
}

export function auditClaimScopeBreadth(input: ClaimScopeInput): ClaimScopeResult {
  const orig = scoreClaim(input.originalClaimText);
  let amendedDelta: ClaimScopeResult['amendedDelta'];
  if (input.amendedClaimText?.trim()) {
    const amd = scoreClaim(input.amendedClaimText);
    const delta = amd.score - orig.score;
    const direction = delta < -2 ? 'narrowed' : delta > 2 ? 'broadened-risk' : 'unchanged';
    amendedDelta = {
      amendedBreadthScore: amd.score,
      scoreDelta: delta,
      direction,
      note: direction === 'narrowed'
        ? '修改后保护范围明显收窄，需同步评估禁止反悔原则对等同侵权的限制。'
        : direction === 'broadened-risk'
          ? '⚠️ 修改后范围出现扩大迹象，严禁违反《专利法》第33条修改超范围（尤其授权后无效阶段绝对禁止扩权）！'
          : '保护范围宽窄度基本持平。',
    };
  }
  const reportMarkdown = [
    `## 权利要求保护范围量化评估`,
    '',
    `- **原始范围宽窄评分**：**${orig.score}/100** ｜ **过渡语类型**：${orig.transitionType}`,
    ...(orig.flags.map((f) => `- ${f}`)),
    ...(amendedDelta ? [`- **修改后对比**：${amendedDelta.amendedBreadthScore}/100（Δ ${amendedDelta.scoreDelta >= 0 ? '+' : ''}${amendedDelta.scoreDelta}，${amendedDelta.note}）`] : []),
  ].join('\n');
  return { schemaVersion: 1, breadthScore: orig.score, transitionType: orig.transitionType, flags: orig.flags, ...(amendedDelta ? { amendedDelta } : {}), reportMarkdown };
}
