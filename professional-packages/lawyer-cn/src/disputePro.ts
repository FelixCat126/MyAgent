import { round2 } from './shared/calcUtils';

const REPEALED_LAW_MAP: ReadonlyArray<{ name: string; regex: RegExp; replacement: string; repealedDate: string }> = [
  { name: '《合同法》', regex: /合同法/, replacement: '《中华人民共和国民法典》第三编合同编（第463–988条）', repealedDate: '2021-01-01' },
  { name: '《担保法》', regex: /担保法/, replacement: '《中华人民共和国民法典》物权编担保物权/合同编保证合同 + 担保制度司法解释', repealedDate: '2021-01-01' },
  { name: '《物权法》', regex: /物权法/, replacement: '《中华人民共和国民法典》第二编物权编（第205–462条）', repealedDate: '2021-01-01' },
  { name: '《侵权责任法》', regex: /侵权责任法/, replacement: '《中华人民共和国民法典》第七编侵权责任编（第1164–1258条）', repealedDate: '2021-01-01' },
  { name: '《婚姻法》', regex: /婚姻法/, replacement: '《中华人民共和国民法典》第五编婚姻家庭编', repealedDate: '2021-01-01' },
  { name: '《继承法》', regex: /继承法/, replacement: '《中华人民共和国民法典》第六编继承编', repealedDate: '2021-01-01' },
  { name: '《民法通则》', regex: /民法通则/, replacement: '《中华人民共和国民法典》第一编总则编', repealedDate: '2021-01-01' },
  { name: '《民法总则》', regex: /民法总则/, replacement: '《中华人民共和国民法典》第一编总则编', repealedDate: '2021-01-01' },
  { name: '《收养法》', regex: /收养法/, replacement: '《中华人民共和国民法典》第五编婚姻家庭编第五章收养', repealedDate: '2021-01-01' },
];

export interface CitationAuditResult {
  schemaVersion: 1;
  passed: boolean;
  repealedHits: Array<{ lawName: string; repealedDate: string; replacement: string }>;
  citedArticlesCount: number;
  reportMarkdown: string;
  disclaimer: string;
}

const DISPUTE_DISCLAIMER = '本法条效力核查、执行分配瀑布与构成要件举证矩阵仅供执业律师复核参考；正式递交文书前须以国家法律法规数据库现行文本为准。';

/**
 * Flags repealed pre-Civil-Code PRC statutes that generic LLMs still routinely hallucinate.
 */
export function auditRepealedStatutesAndCitations(text: string): CitationAuditResult {
  const source = String(text ?? '');
  const repealedHits = REPEALED_LAW_MAP
    .filter((entry) => entry.regex.test(source))
    .map(({ name, repealedDate, replacement }) => ({ lawName: name, repealedDate, replacement }));
  const articles = source.match(/第[零一二三四五六七八九十百千万\d]+条/g) ?? [];
  const reportMarkdown = [
    `## 法律引用与废止法条扫描报告`,
    '',
    `- **扫描状态**：${repealedHits.length === 0 ? '✅ 未检出已废止旧法引用' : `⚠️ 检出 ${repealedHits.length} 处已废止旧法引用（2021年1月1日民法典施行后已失效）`}`,
    `- **识别条文数**：${articles.length} 处`,
    ...(repealedHits.length ? [
      '',
      '| 已废止旧法 | 废止日期 | 建议替代现行法律 |',
      '|------------|----------|------------------|',
      ...repealedHits.map((h) => `| ${h.lawName} | ${h.repealedDate} | ${h.replacement} |`),
    ] : []),
    '',
    `> ${DISPUTE_DISCLAIMER}`,
  ].join('\n');
  return { schemaVersion: 1, passed: repealedHits.length === 0, repealedHits, citedArticlesCount: articles.length, reportMarkdown, disclaimer: DISPUTE_DISCLAIMER };
}

export interface EnforcementWaterfallInput {
  caseTitle: string;
  recoverablePoolCny: number;
  securedClaimCny: number;
  employeeWagesAndSocialCny: number;
  taxClaimsCny: number;
  ordinaryClaims: Array<{ creditor: string; amountCny: number }>;
  /** Optional Art. 264 Civil Procedure Law late enforcement double-interest check */
  overduePrincipalCny?: number;
  overdueDays?: number;
}

export interface EnforcementWaterfallResult {
  schemaVersion: 1;
  caseTitle: string;
  recoverablePoolCny: number;
  tiers: Array<{ priority: number; tier: string; claimed: number; paid: number; recoveryPct: number }>;
  ordinaryDistribution: Array<{ creditor: string; claimed: number; paid: number; recoveryPct: number }>;
  enforcementFeeCny: number;
  art264DoubleInterestCny: number;
  reportMarkdown: string;
  disclaimer: string;
}

function calcEnforcementFee(amount: number): number {
  if (amount <= 0) return 0;
  if (amount <= 10_000) return 50;
  if (amount <= 500_000) return round2(amount * 0.015 - 100);
  if (amount <= 5_000_000) return round2(amount * 0.01 + 2_400);
  if (amount <= 10_000_000) return round2(amount * 0.005 + 27_400);
  return round2(amount * 0.001 + 67_400);
}

/**
 * Deterministic statutory enforcement recovery waterfall + tiered enforcement fee
 * + Civil Procedure Law Art. 264 double-interest (0.0175% / day).
 */
export function calculateEnforcementWaterfall(input: EnforcementWaterfallInput): EnforcementWaterfallResult {
  let remaining = Math.max(0, input.recoverablePoolCny);
  const allocate = (priority: number, tier: string, claimedRaw: number) => {
    const claimed = Math.max(0, claimedRaw);
    const paid = round2(Math.min(remaining, claimed));
    remaining = round2(remaining - paid);
    return { priority, tier, claimed: round2(claimed), paid, recoveryPct: claimed > 0 ? round2((paid / claimed) * 100) : 100 };
  };

  const t1 = allocate(1, '担保物权优先受偿（抵押/质押/留置）', input.securedClaimCny);
  const t2 = allocate(2, '职工工资与社会保险费用', input.employeeWagesAndSocialCny);
  const t3 = allocate(3, '所欠税款', input.taxClaimsCny);
  const ordinaryTotal = input.ordinaryClaims.reduce((s, c) => s + Math.max(0, c.amountCny), 0);
  const t4 = allocate(4, '普通无担保债权（按比例受偿）', ordinaryTotal);
  const ordinaryRatio = ordinaryTotal > 0 ? t4.paid / ordinaryTotal : 0;
  const ordinaryDistribution = input.ordinaryClaims.map((c) => {
    const claimed = round2(Math.max(0, c.amountCny));
    const paid = round2(claimed * ordinaryRatio);
    return { creditor: c.creditor, claimed, paid, recoveryPct: claimed > 0 ? round2((paid / claimed) * 100) : 0 };
  });

  const totalClaim = input.securedClaimCny + input.employeeWagesAndSocialCny + input.taxClaimsCny + ordinaryTotal;
  const enforcementFeeCny = calcEnforcementFee(totalClaim);
  const art264DoubleInterestCny = round2(
    Math.max(0, input.overduePrincipalCny ?? 0) * Math.max(0, input.overdueDays ?? 0) * 0.000175,
  );

  const reportMarkdown = [
    `## 强制执行分配瀑布与迟延履行利息测算：${input.caseTitle}`,
    '',
    `- **可供分配资产池**：¥${round2(input.recoverablePoolCny).toFixed(2)} ｜ **阶梯执行费**：¥${enforcementFeeCny.toFixed(2)} ｜ **民诉法第264条加倍利息（日万分之1.75）**：¥${art264DoubleInterestCny.toFixed(2)}`,
    '',
    '| 顺位 | 债权类别 | 申报额 | 实收额 | 清偿率% |',
    '|------|----------|-------:|-------:|--------:|',
    ...[t1, t2, t3, t4].map((t) => `| ${t.priority} | ${t.tier} | ${t.claimed.toFixed(2)} | ${t.paid.toFixed(2)} | ${t.recoveryPct.toFixed(2)}% |`),
    '',
    `> ${DISPUTE_DISCLAIMER}`,
  ].join('\n');

  return {
    schemaVersion: 1,
    caseTitle: input.caseTitle,
    recoverablePoolCny: round2(input.recoverablePoolCny),
    tiers: [t1, t2, t3, t4],
    ordinaryDistribution,
    enforcementFeeCny,
    art264DoubleInterestCny,
    reportMarkdown,
    disclaimer: DISPUTE_DISCLAIMER,
  };
}

export interface ProofElementItemInput {
  elementId: string;
  elementName: string;
  burdenOwner: 'plaintiff' | 'defendant' | 'reversed';
  supportingEvidenceIds: string[];
  hasRebuttal?: boolean;
}

export interface ProofElementMatrixResult {
  schemaVersion: 1;
  totalElements: number;
  coveredCount: number;
  fatalGapIds: string[];
  winReadinessPct: number;
  rows: Array<{ elementId: string; elementName: string; burdenOwner: string; status: 'supported' | 'contested' | 'fatal-gap'; action: string }>;
  reportMarkdown: string;
  disclaimer: string;
}

export function buildProofElementMatrix(elements: ProofElementItemInput[]): ProofElementMatrixResult {
  if (!Array.isArray(elements) || elements.length === 0) throw new Error('构成要件举证矩阵至少需要 1 项要件');
  const fatalGapIds: string[] = [];
  let coveredCount = 0;
  const rows = elements.map((el) => {
    if (!el.supportingEvidenceIds?.length) {
      fatalGapIds.push(el.elementId);
      return { elementId: el.elementId, elementName: el.elementName, burdenOwner: el.burdenOwner, status: 'fatal-gap' as const, action: '🚨 致命断点：立即申请证据保全/调查令或补充原始书证' };
    }
    coveredCount += 1;
    if (el.hasRebuttal) {
      return { elementId: el.elementId, elementName: el.elementName, burdenOwner: el.burdenOwner, status: 'contested' as const, action: '准备质证反驳意见、补强印证证据或申请鉴定' };
    }
    return { elementId: el.elementId, elementName: el.elementName, burdenOwner: el.burdenOwner, status: 'supported' as const, action: '要件已覆盖，庭前核对原件与证据编号' };
  });
  const winReadinessPct = Math.round((coveredCount / elements.length) * 100);
  const reportMarkdown = [
    `## 构成要件与举证责任断点矩阵（要件覆盖率 ${winReadinessPct}%）`,
    '',
    '| 要件ID | 构成要件 | 举证责任 | 状态 | 行动建议 |',
    '|--------|----------|----------|------|----------|',
    ...rows.map((r) => `| ${r.elementId} | ${r.elementName} | ${r.burdenOwner} | ${r.status} | ${r.action} |`),
    '',
    `> ${DISPUTE_DISCLAIMER}`,
  ].join('\n');
  return { schemaVersion: 1, totalElements: elements.length, coveredCount, fatalGapIds, winReadinessPct, rows, reportMarkdown, disclaimer: DISPUTE_DISCLAIMER };
}
