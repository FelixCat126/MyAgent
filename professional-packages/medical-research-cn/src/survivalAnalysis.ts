import { round4, twoSidedNormalP } from './mathUtils';

export interface SurvivalRecordInput {
  time: number;
  event: 0 | 1 | boolean;
  group?: string;
}

export interface SurvivalAnalysisInput {
  analysisName: string;
  timeUnit?: string;
  records: SurvivalRecordInput[];
  treatmentGroup?: string;
  controlGroup?: string;
}

export interface KmStepPoint {
  time: number;
  atRisk: number;
  events: number;
  censored: number;
  survivalProb: number;
  greenwoodSe: number;
  ci95: [number, number];
}

export interface GroupSurvivalSummary {
  group: string;
  n: number;
  eventsTotal: number;
  censoredTotal: number;
  medianSurvival: number | null;
  restrictedMeanSurvival: number;
  curve: KmStepPoint[];
}

export interface LogRankTestResult {
  treatmentGroup: string;
  controlGroup: string;
  observedTreatment: number;
  expectedTreatment: number;
  observedControl: number;
  expectedControl: number;
  variance: number;
  chiSquare: number | null;
  pValue: number | null;
  hazardRatioApprox: number | null;
}

export interface SurvivalAnalysisResult {
  analysisName: string;
  timeUnit: string;
  groups: GroupSurvivalSummary[];
  logRankTest: LogRankTestResult | null;
  summaryMarkdown: string;
}

function computeKmForGroup(group: string, recs: Array<{ time: number; event: number }>): GroupSurvivalSummary {
  const sorted = [...recs].sort((a, b) => a.time - b.time);
  const times = Array.from(new Set(sorted.map((r) => r.time))).sort((a, b) => a - b);
  let atRisk = sorted.length;
  let survival = 1.0;
  let greenwoodSum = 0;
  const curve: KmStepPoint[] = [];
  let prevTime = 0;
  let prevSurv = 1.0;
  let rmst = 0;

  for (const t of times) {
    rmst += prevSurv * (t - prevTime);
    const atT = sorted.filter((r) => r.time === t);
    const events = atT.filter((r) => r.event === 1).length;
    const censored = atT.length - events;

    if (events > 0 && atRisk > 0) {
      survival *= 1 - events / atRisk;
      if (atRisk > events) {
        greenwoodSum += events / (atRisk * (atRisk - events));
      }
      const se = survival * Math.sqrt(greenwoodSum);
      const lo = Math.max(0, survival - 1.96 * se);
      const hi = Math.min(1, survival + 1.96 * se);
      curve.push({
        time: round4(t),
        atRisk,
        events,
        censored,
        survivalProb: round4(survival),
        greenwoodSe: round4(se),
        ci95: [round4(lo), round4(hi)],
      });
    }
    prevTime = t;
    prevSurv = survival;
    atRisk -= atT.length;
  }

  const medianPoint = curve.find((pt) => pt.survivalProb <= 0.5);
  return {
    group,
    n: sorted.length,
    eventsTotal: sorted.filter((r) => r.event === 1).length,
    censoredTotal: sorted.filter((r) => r.event === 0).length,
    medianSurvival: medianPoint ? medianPoint.time : null,
    restrictedMeanSurvival: round4(rmst),
    curve,
  };
}

export function analyzeSurvival(input: SurvivalAnalysisInput): SurvivalAnalysisResult {
  if (!Array.isArray(input.records) || input.records.length < 2) {
    throw new Error('生存分析至少需要 2 条患者随访记录');
  }
  const timeUnit = input.timeUnit?.trim() || '月';
  const normalized = input.records.map((r) => {
    const time = Number(r.time);
    if (!Number.isFinite(time) || time < 0) throw new Error(`无效随访时间: ${r.time}`);
    const event = r.event === true || r.event === 1 ? 1 : 0;
    const group = String(r.group ?? '总队列').trim() || '总队列';
    return { time, event, group };
  });

  const groupNames = Array.from(new Set(normalized.map((r) => r.group)));
  const groups = groupNames.map((g) => computeKmForGroup(g, normalized.filter((r) => r.group === g)));

  let logRankTest: LogRankTestResult | null = null;
  if (groupNames.length === 2) {
    const tGroup = input.treatmentGroup && groupNames.includes(input.treatmentGroup) ? input.treatmentGroup : groupNames[0];
    const cGroup = input.controlGroup && groupNames.includes(input.controlGroup) && input.controlGroup !== tGroup
      ? input.controlGroup
      : groupNames.find((g) => g !== tGroup)!;

    const eventTimes = Array.from(new Set(normalized.filter((r) => r.event === 1).map((r) => r.time))).sort((a, b) => a - b);
    let o1 = 0;
    let e1 = 0;
    let o2 = 0;
    let e2 = 0;
    let variance = 0;

    for (const t of eventTimes) {
      const n1 = normalized.filter((r) => r.group === tGroup && r.time >= t).length;
      const n2 = normalized.filter((r) => r.group === cGroup && r.time >= t).length;
      const n = n1 + n2;
      if (n <= 1) continue;
      const d1 = normalized.filter((r) => r.group === tGroup && r.time === t && r.event === 1).length;
      const d2 = normalized.filter((r) => r.group === cGroup && r.time === t && r.event === 1).length;
      const d = d1 + d2;
      const exp1 = (n1 * d) / n;
      const exp2 = (n2 * d) / n;
      o1 += d1;
      e1 += exp1;
      o2 += d2;
      e2 += exp2;
      variance += (n1 * n2 * d * (n - d)) / (n * n * (n - 1));
    }

    const chiSquare = variance > 0 ? round4(((o1 - e1) ** 2) / variance) : null;
    const pValue = chiSquare !== null ? twoSidedNormalP(Math.sqrt(chiSquare)) : null;
    const hazardRatioApprox = e1 > 0 && e2 > 0 && o2 > 0 ? round4((o1 / e1) / (o2 / e2)) : null;

    logRankTest = {
      treatmentGroup: tGroup,
      controlGroup: cGroup,
      observedTreatment: o1,
      expectedTreatment: round4(e1),
      observedControl: o2,
      expectedControl: round4(e2),
      variance: round4(variance),
      chiSquare,
      pValue,
      hazardRatioApprox,
    };
  }

  const lines: string[] = [
    `### Kaplan-Meier 生存分析：${input.analysisName}`,
    '',
    `| 分组 | 样本量 N | 终点事件数 | 删失数 | 中位生存时间 (${timeUnit}) | 限制性平均生存时间 RMST (${timeUnit}) |`,
    '|------|----------|------------|--------|---------------------------|--------------------------------------|',
    ...groups.map((g) => `| ${g.group} | ${g.n} | ${g.eventsTotal} | ${g.censoredTotal} | ${g.medianSurvival ?? '未达到'} | ${g.restrictedMeanSurvival} |`),
  ];
  if (logRankTest) {
    lines.push(
      '',
      `- **Log-Rank 检验（${logRankTest.treatmentGroup} vs ${logRankTest.controlGroup}）**：χ² = ${logRankTest.chiSquare ?? '-'}，p = ${logRankTest.pValue ?? '-'}，Mantel-Haenszel 近似 HR = ${logRankTest.hazardRatioApprox ?? '-'}（O1=${logRankTest.observedTreatment}/E1=${logRankTest.expectedTreatment}，O2=${logRankTest.observedControl}/E2=${logRankTest.expectedControl}）。`,
    );
  }

  return {
    analysisName: input.analysisName,
    timeUnit,
    groups,
    logRankTest,
    summaryMarkdown: lines.join('\n'),
  };
}
