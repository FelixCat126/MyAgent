import { parseIsoDate } from './shared/calcUtils';

export type LegalDeadlineCategory =
  | 'ordinary-limitation' // 民法典第188条 普通诉讼时效3年
  | 'international-sale-limitation' // 民法典第594条 国际货物买卖/技术进出口4年
  | 'max-protection-20y' // 民法典第188条 最长权利保护期20年
  | 'revocation-right-1y' // 民法典第152条 撤销权除斥期间1年（重大误解90日另计）
  | 'rescission-right-1y' // 民法典第564条 合同解除权除斥期间1年
  | 'guarantee-period-6m' // 民法典第692条 未约定保证期间6个月
  | 'appeal-judgment-15d' // 民诉法第171条 一审判决上诉期15日
  | 'appeal-ruling-10d' // 民诉法第171条 一审裁定上诉期10日
  | 'appeal-foreign-30d' // 民诉法第280条 涉外上诉期30日
  | 'retrial-6m' // 民诉法第212条 申请再审6个月
  | 'enforcement-2y'; // 民诉法第250条 申请强制执行2年

export interface LimitationInterruptionEvent {
  date: string; // YYYY-MM-DD
  kind: 'demand' | 'lawsuit-or-arbitration' | 'debtor-acknowledgment';
  description?: string;
}

export interface LimitationSuspensionEvent {
  obstacleStartDate: string; // YYYY-MM-DD
  obstacleEndDate: string; // YYYY-MM-DD
  reason: string;
}

export interface LegalDeadlineCalcInput {
  caseTitle: string;
  category: LegalDeadlineCategory;
  /** 起算日（知道或应当知道权利受损日 / 判决送达日 / 债务履行期届满日），YYYY-MM-DD */
  startDate: string;
  /** 权利实际受到损害之日（用于校验20年最长保护期），YYYY-MM-DD */
  actualDamageDate?: string;
  /** 评估基准日（默认需显式传入以保证确定性），YYYY-MM-DD */
  asOfDate: string;
  interruptions?: LimitationInterruptionEvent[];
  suspensions?: LimitationSuspensionEvent[];
}

export interface LegalDeadlineCalcResult {
  schemaVersion: 1;
  caseTitle: string;
  category: LegalDeadlineCategory;
  legalBasis: string;
  isExclusionPeriod: boolean;
  initialExpiryDate: string;
  effectiveExpiryDate: string;
  max20YearCapDate?: string;
  daysRemaining: number;
  status: 'expired' | 'urgent-within-30d' | 'active';
  timelineNotes: string[];
  reportMarkdown: string;
  disclaimer: string;
}

function formatIsoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function addYears(d: Date, years: number): Date {
  return new Date(Date.UTC(d.getUTCFullYear() + years, d.getUTCMonth(), d.getUTCDate()));
}

function addMonths(d: Date, months: number): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, d.getUTCDate()));
}

function addDays(d: Date, days: number): Date {
  return new Date(d.getTime() + days * 86_400_000);
}

function diffDays(from: Date, to: Date): number {
  return Math.round((to.getTime() - from.getTime()) / 86_400_000);
}

const META: Record<LegalDeadlineCategory, { label: string; basis: string; exclusion: boolean; compute: (start: Date) => Date }> = {
  'ordinary-limitation': { label: '普通诉讼时效（3年）', basis: '《民法典》第188条', exclusion: false, compute: (s) => addYears(s, 3) },
  'international-sale-limitation': { label: '国际货物买卖/技术进出口合同诉讼时效（4年）', basis: '《民法典》第594条', exclusion: false, compute: (s) => addYears(s, 4) },
  'max-protection-20y': { label: '最长权利保护期（20年）', basis: '《民法典》第188条第2款', exclusion: true, compute: (s) => addYears(s, 20) },
  'revocation-right-1y': { label: '撤销权除斥期间（1年）', basis: '《民法典》第152条', exclusion: true, compute: (s) => addYears(s, 1) },
  'rescission-right-1y': { label: '合同解除权除斥期间（1年）', basis: '《民法典》第564条', exclusion: true, compute: (s) => addYears(s, 1) },
  'guarantee-period-6m': { label: '法定保证期间（6个月）', basis: '《民法典》第692条', exclusion: true, compute: (s) => addMonths(s, 6) },
  'appeal-judgment-15d': { label: '一审判决上诉期（15日）', basis: '《民事诉讼法》第171条', exclusion: true, compute: (s) => addDays(s, 15) },
  'appeal-ruling-10d': { label: '一审裁定上诉期（10日）', basis: '《民事诉讼法》第171条', exclusion: true, compute: (s) => addDays(s, 10) },
  'appeal-foreign-30d': { label: '涉外民事上诉期（30日）', basis: '《民事诉讼法》第280条', exclusion: true, compute: (s) => addDays(s, 30) },
  'retrial-6m': { label: '申请再审期间（6个月）', basis: '《民事诉讼法》第212条', exclusion: true, compute: (s) => addMonths(s, 6) },
  'enforcement-2y': { label: '申请强制执行期间（2年）', basis: '《民事诉讼法》第250条', exclusion: false, compute: (s) => addYears(s, 2) },
};

export function calculateStatuteAndDeadlines(input: LegalDeadlineCalcInput): LegalDeadlineCalcResult {
  const meta = META[input.category];
  if (!meta) throw new Error(`不支持的法律期限类型: ${input.category}`);

  const start = parseIsoDate(input.startDate, 'startDate');
  const asOf = parseIsoDate(input.asOfDate, 'asOfDate');
  const initialExpiry = meta.compute(start);
  let effectiveExpiry = initialExpiry;
  const timelineNotes: string[] = [
    `起算日：${formatIsoDate(start)} → 初始届满日：${formatIsoDate(initialExpiry)}（${meta.basis}）`,
  ];

  // Interruptions (only for non-exclusion periods, e.g., 诉讼时效 / 申请执行时效)
  const interruptions = [...(input.interruptions ?? [])].sort((a, b) => a.date.localeCompare(b.date));
  if (interruptions.length > 0) {
    if (meta.exclusion) {
      timelineNotes.push(`【法理提示】${meta.label}属于不变期间/除斥期间（《民法典》第199条），不适用诉讼时效中断，已忽略 ${interruptions.length} 条中断事件。`);
    } else {
      for (const evt of interruptions) {
        const evtDate = parseIsoDate(evt.date, 'interruption.date');
        if (evtDate.getTime() >= start.getTime() && evtDate.getTime() <= effectiveExpiry.getTime()) {
          effectiveExpiry = meta.compute(evtDate);
          timelineNotes.push(`【诉讼时效中断】${formatIsoDate(evtDate)} 发生 ${evt.kind}${evt.description ? `（${evt.description}）` : ''}，依据《民法典》第195条重新起算至 ${formatIsoDate(effectiveExpiry)}。`);
        } else {
          timelineNotes.push(`【无效中断提示】${formatIsoDate(evtDate)} 不在有效时效期间内（当时届满日 ${formatIsoDate(effectiveExpiry)}），未能触发中断。`);
        }
      }
    }
  }

  // Suspensions (民法典第194条：最后6个月内存在不可抗力等障碍，障碍消除之日起满6个月届满)
  const suspensions = [...(input.suspensions ?? [])].sort((a, b) => a.obstacleEndDate.localeCompare(b.obstacleEndDate));
  if (suspensions.length > 0) {
    if (meta.exclusion) {
      timelineNotes.push(`【法理提示】${meta.label}属于除斥/不变期间，不适用诉讼时效中止。`);
    } else {
      for (const sus of suspensions) {
        const sStart = parseIsoDate(sus.obstacleStartDate, 'suspension.obstacleStartDate');
        const sEnd = parseIsoDate(sus.obstacleEndDate, 'suspension.obstacleEndDate');
        const last6MonthsStart = addMonths(effectiveExpiry, -6);
        if (sEnd.getTime() >= last6MonthsStart.getTime() && sStart.getTime() <= effectiveExpiry.getTime()) {
          const extended = addMonths(sEnd, 6);
          if (extended.getTime() > effectiveExpiry.getTime()) {
            effectiveExpiry = extended;
            timelineNotes.push(`【诉讼时效中止】障碍期 ${formatIsoDate(sStart)}~${formatIsoDate(sEnd)}（${sus.reason}）落入最后6个月，依据《民法典》第194条自障碍消除日起满6个月届满 → ${formatIsoDate(effectiveExpiry)}。`);
          }
        }
      }
    }
  }

  // 20-year absolute cap (民法典第188条第2款)
  let max20YearCapDate: string | undefined;
  if (input.actualDamageDate) {
    const dmg = parseIsoDate(input.actualDamageDate, 'actualDamageDate');
    const cap = addYears(dmg, 20);
    max20YearCapDate = formatIsoDate(cap);
    if (cap.getTime() < effectiveExpiry.getTime()) {
      effectiveExpiry = cap;
      timelineNotes.push(`【20年最长保护期截断】自权利实际受损日 ${formatIsoDate(dmg)} 起已受20年最长保护期（${max20YearCapDate}）限制。`);
    }
  }

  const daysRemaining = diffDays(asOf, effectiveExpiry);
  const status: LegalDeadlineCalcResult['status'] = daysRemaining < 0
    ? 'expired'
    : daysRemaining <= 30
      ? 'urgent-within-30d'
      : 'active';

  const reportMarkdown = [
    `# 法律期限与诉讼时效核查报告：${input.caseTitle}`,
    '',
    `- **期限类型**：${meta.label}（${meta.basis}）`,
    `- **期间性质**：${meta.exclusion ? '除斥期间/法定不变期间（不可中止/中断）' : '诉讼时效/执行时效（可依法中止/中断）'}`,
    `- **评估基准日**：${formatIsoDate(asOf)}`,
    `- **最终届满日**：**${formatIsoDate(effectiveExpiry)}**（剩余 ${daysRemaining} 天，状态：${status}）`,
    ...(max20YearCapDate ? [`- **20年最长保护期红线**：${max20YearCapDate}`] : []),
    '',
    '## 推演明细',
    ...timelineNotes.map((n) => `- ${n}`),
  ].join('\n');

  return {
    schemaVersion: 1,
    caseTitle: input.caseTitle,
    category: input.category,
    legalBasis: meta.basis,
    isExclusionPeriod: meta.exclusion,
    initialExpiryDate: formatIsoDate(initialExpiry),
    effectiveExpiryDate: formatIsoDate(effectiveExpiry),
    ...(max20YearCapDate ? { max20YearCapDate } : {}),
    daysRemaining,
    status,
    timelineNotes,
    reportMarkdown,
    disclaimer: '本期限与诉讼时效测算基于《民法典》与《民事诉讼法》一般规定计算，未自动处理法定节假日顺延（遇节假日顺延至节后首日），请由执业律师结合送达回证与管辖法院实务复核。',
  };
}
