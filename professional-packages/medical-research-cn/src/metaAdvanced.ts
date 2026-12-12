import { round4, twoSidedNormalP } from './mathUtils';
import { runMetaAnalysis, type MetaAnalysisInput } from './metaAnalysis';

export interface LeaveOneOutRow {
  omittedStudyId: string;
  fixedPooled: number;
  randomPooled: number;
  randomCi95: [number, number];
  i2Percent: number;
  significanceFlipped: boolean;
  i2DropPoints: number;
  influential: boolean;
}

export interface EggerBiasTestResult {
  studyCount: number;
  intercept: number;
  interceptSe: number;
  slope: number;
  tStatistic: number;
  df: number;
  pValueApprox: number;
  asymmetryDetected: boolean;
  interpretation: string;
}

export interface MetaAdvancedDiagnosticsResult {
  analysisName: string;
  effectMeasure: 'RR' | 'OR';
  baselineRandomPooled: number;
  baselineI2Percent: number;
  leaveOneOut: LeaveOneOutRow[];
  influentialStudies: string[];
  eggerTest: EggerBiasTestResult | null;
  summaryMarkdown: string;
}

function isSignificantRatio(ci: [number, number]): boolean {
  return ci[0] > 1 || ci[1] < 1;
}

export function runMetaAdvancedDiagnostics(input: MetaAnalysisInput): MetaAdvancedDiagnosticsResult {
  const base = runMetaAnalysis(input);
  const baseSig = isSignificantRatio(base.randomEffect.ci95);

  const leaveOneOut: LeaveOneOutRow[] = [];
  if (input.studies.length >= 3) {
    for (let i = 0; i < input.studies.length; i += 1) {
      const subset = input.studies.filter((_, idx) => idx !== i);
      const subRes = runMetaAnalysis({
        analysisName: input.analysisName,
        effectMeasure: input.effectMeasure,
        studies: subset,
      });
      const sigFlipped = isSignificantRatio(subRes.randomEffect.ci95) !== baseSig;
      const i2Drop = round4(base.heterogeneity.i2Percent - subRes.heterogeneity.i2Percent);
      const influential = sigFlipped || i2Drop >= 25;
      leaveOneOut.push({
        omittedStudyId: input.studies[i].studyId,
        fixedPooled: subRes.fixedEffect.pooled,
        randomPooled: subRes.randomEffect.pooled,
        randomCi95: subRes.randomEffect.ci95,
        i2Percent: subRes.heterogeneity.i2Percent,
        significanceFlipped: sigFlipped,
        i2DropPoints: i2Drop,
        influential,
      });
    }
  }

  // Egger's regression test: SND_i = log(effect_i) / SE_i on precision_i = 1 / SE_i
  let eggerTest: EggerBiasTestResult | null = null;
  if (base.studies.length >= 3) {
    const pts = base.studies.map((s) => {
      const logEff = Math.log(s.effect);
      const se = Math.max(1e-6, (Math.log(s.ci95[1]) - Math.log(s.ci95[0])) / (2 * 1.96));
      const precision = 1 / se;
      const snd = logEff / se;
      return { x: precision, y: snd };
    });
    const k = pts.length;
    const meanX = pts.reduce((a, p) => a + p.x, 0) / k;
    const meanY = pts.reduce((a, p) => a + p.y, 0) / k;
    const sxx = pts.reduce((a, p) => a + (p.x - meanX) ** 2, 0);
    const sxy = pts.reduce((a, p) => a + (p.x - meanX) * (p.y - meanY), 0);
    if (sxx > 1e-12) {
      const slope = sxy / sxx;
      const intercept = meanY - slope * meanX;
      const sse = pts.reduce((a, p) => a + (p.y - (intercept + slope * p.x)) ** 2, 0);
      const df = k - 2;
      const mse = df > 0 ? sse / df : 0;
      const interceptSe = Math.sqrt(Math.max(1e-12, mse * (1 / k + (meanX * meanX) / sxx)));
      const tStat = intercept / interceptSe;
      // Normal-tail approximation (conservative for small df, adequate for screening)
      const pVal = twoSidedNormalP(tStat);
      const asymmetryDetected = pVal < 0.1;
      eggerTest = {
        studyCount: k,
        intercept: round4(intercept),
        interceptSe: round4(interceptSe),
        slope: round4(slope),
        tStatistic: round4(tStat),
        df,
        pValueApprox: pVal,
        asymmetryDetected,
        interpretation: asymmetryDetected
          ? `Egger 截距=${round4(intercept)}（t=${round4(tStat)}，p≈${pVal} < 0.10），提示存在漏斗图不对称或小样本发表偏倚风险，建议开展剪补法（Trim-and-Fill）复核。`
          : `Egger 截距=${round4(intercept)}（t=${round4(tStat)}，p≈${pVal} ≥ 0.10），未检出显著发表偏倚信号。`,
      };
    }
  }

  const influentialStudies = leaveOneOut.filter((r) => r.influential).map((r) => r.omittedStudyId);
  const lines: string[] = [
    `### Meta 分析进阶诊断（留一法敏感性 & Egger 发表偏倚）：${input.analysisName}`,
    '',
    `- **基线随机效应合并值**：${base.effectMeasure}=${base.randomEffect.pooled}（95% CI: ${base.randomEffect.ci95[0]}~${base.randomEffect.ci95[1]}），I²=${base.heterogeneity.i2Percent}%`,
    `- **高影响力研究识别**：${influentialStudies.length > 0 ? influentialStudies.join('、') : '未发现单研究主导效应或异质性的敏感项，结果稳健'}`,
  ];
  if (eggerTest) {
    lines.push(`- **Egger 发表偏倚检验**：${eggerTest.interpretation}`);
  }
  if (leaveOneOut.length > 0) {
    lines.push(
      '',
      '| 剔除研究 | 剩余随机合并效应 (95% CI) | 剩余 I² (%) | 显著性翻转 | 异质性降幅 | 是否敏感项 |',
      '|----------|---------------------------|-------------|------------|------------|------------|',
      ...leaveOneOut.map((r) => `| ${r.omittedStudyId} | ${r.randomPooled} (${r.randomCi95[0]}~${r.randomCi95[1]}) | ${r.i2Percent} | ${r.significanceFlipped ? '是' : '否'} | ${r.i2DropPoints}% | ${r.influential ? '是' : '否'} |`),
    );
  }

  return {
    analysisName: input.analysisName,
    effectMeasure: input.effectMeasure,
    baselineRandomPooled: base.randomEffect.pooled,
    baselineI2Percent: base.heterogeneity.i2Percent,
    leaveOneOut,
    influentialStudies,
    eggerTest,
    summaryMarkdown: lines.join('\n'),
  };
}
