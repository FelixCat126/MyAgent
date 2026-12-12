import { round4 } from './mathUtils';

export interface RocSampleInput {
  score: number;
  label: 0 | 1 | boolean;
}

export interface RocAnalysisInput {
  modelName: string;
  samples: RocSampleInput[];
  dcaThresholds?: number[];
}

export interface RocCurvePoint {
  threshold: number;
  sensitivity: number;
  specificity: number;
  fpr: number;
  youdenJ: number;
}

export interface DcaPoint {
  thresholdProbability: number;
  netBenefitModel: number;
  netBenefitTreatAll: number;
  netBenefitTreatNone: number;
}

export interface RocAnalysisResult {
  modelName: string;
  totalN: number;
  positiveN: number;
  negativeN: number;
  auc: number;
  aucSeHanleyMcNeil: number;
  aucCi95: [number, number];
  optimalCutoff: {
    threshold: number;
    sensitivity: number;
    specificity: number;
    youdenJ: number;
  };
  curvePoints: RocCurvePoint[];
  decisionCurve: DcaPoint[];
  summaryMarkdown: string;
}

export function analyzeRocAndDca(input: RocAnalysisInput): RocAnalysisResult {
  if (!Array.isArray(input.samples) || input.samples.length < 4) {
    throw new Error('ROC/AUC 分析至少需要 4 例样本');
  }
  const data = input.samples.map((s) => {
    const score = Number(s.score);
    if (!Number.isFinite(score)) throw new Error(`无效预测分数: ${s.score}`);
    return { score, label: s.label === true || s.label === 1 ? 1 : 0 };
  });

  const pos = data.filter((d) => d.label === 1);
  const neg = data.filter((d) => d.label === 0);
  if (pos.length === 0 || neg.length === 0) {
    throw new Error('ROC/AUC 分析必须同时包含阳性（label=1）和阴性（label=0）样本');
  }

  const uniqueThresholds = Array.from(new Set(data.map((d) => d.score))).sort((a, b) => b - a);
  const curvePoints: RocCurvePoint[] = [];

  for (const thr of uniqueThresholds) {
    const tp = pos.filter((d) => d.score >= thr).length;
    const fp = neg.filter((d) => d.score >= thr).length;
    const tn = neg.length - fp;
    const sens = tp / pos.length;
    const spec = tn / neg.length;
    const fpr = 1 - spec;
    curvePoints.push({
      threshold: round4(thr),
      sensitivity: round4(sens),
      specificity: round4(spec),
      fpr: round4(fpr),
      youdenJ: round4(sens + spec - 1),
    });
  }

  // Exact trapezoidal AUC (anchored at (0,0) and (1,1))
  const ordered = [
    { fpr: 0, sensitivity: 0 },
    ...curvePoints.map((p) => ({ fpr: p.fpr, sensitivity: p.sensitivity })),
    { fpr: 1, sensitivity: 1 },
  ].sort((a, b) => (a.fpr === b.fpr ? a.sensitivity - b.sensitivity : a.fpr - b.fpr));

  let auc = 0;
  for (let i = 1; i < ordered.length; i += 1) {
    const dx = ordered[i].fpr - ordered[i - 1].fpr;
    const avgY = (ordered[i].sensitivity + ordered[i - 1].sensitivity) / 2;
    auc += dx * avgY;
  }

  // Hanley & McNeil (1982) SE for AUC
  const n1 = pos.length;
  const n2 = neg.length;
  const q1 = auc / (2 - auc);
  const q2 = (2 * auc * auc) / (1 + auc);
  const se = Math.sqrt(Math.max(0, (auc * (1 - auc) + (n1 - 1) * (q1 - auc * auc) + (n2 - 1) * (q2 - auc * auc)) / (n1 * n2)));
  const ciLo = Math.max(0, auc - 1.96 * se);
  const ciHi = Math.min(1, auc + 1.96 * se);

  const optimal = [...curvePoints].sort((a, b) => b.youdenJ - a.youdenJ)[0];

  // Decision Curve Analysis (if scores are probabilities in [0,1], evaluate net benefit directly; else min-max normalize)
  const minScore = Math.min(...data.map((d) => d.score));
  const maxScore = Math.max(...data.map((d) => d.score));
  const isProb = minScore >= 0 && maxScore <= 1;
  const probData = data.map((d) => ({
    p: isProb ? d.score : (maxScore === minScore ? 0.5 : (d.score - minScore) / (maxScore - minScore)),
    label: d.label,
  }));
  const prevalence = pos.length / data.length;
  const thresholds = input.dcaThresholds && input.dcaThresholds.length > 0 ? input.dcaThresholds : [0.1, 0.2, 0.3, 0.4, 0.5, 0.6];
  const decisionCurve: DcaPoint[] = thresholds
    .filter((pt) => pt > 0 && pt < 1)
    .map((pt) => {
      const tp = probData.filter((d) => d.p >= pt && d.label === 1).length;
      const fp = probData.filter((d) => d.p >= pt && d.label === 0).length;
      const weight = pt / (1 - pt);
      const nbModel = tp / data.length - (fp / data.length) * weight;
      const nbAll = prevalence - (1 - prevalence) * weight;
      return {
        thresholdProbability: round4(pt),
        netBenefitModel: round4(nbModel),
        netBenefitTreatAll: round4(nbAll),
        netBenefitTreatNone: 0,
      };
    });

  const summaryMarkdown = [
    `### ROC / AUC 与临床决策曲线分析（DCA）：${input.modelName}`,
    '',
    `- **样本量**：N=${data.length}（阳性 ${n1} 例，阴性 ${n2} 例）`,
    `- **AUC（Hanley-McNeil 95% CI）**：${round4(auc)}（95% CI: ${round4(ciLo)} ~ ${round4(ciHi)}，SE=${round4(se)}）`,
    `- **Youden 最优截断值**：threshold=${optimal.threshold}（灵敏度=${optimal.sensitivity}，特异度=${optimal.specificity}，Youden J=${optimal.youdenJ}）`,
    '',
    '| 风险阈值 pt | 模型净获益 (Net Benefit) | 全部干预净获益 | 不干预净获益 |',
    '|-------------|--------------------------|----------------|--------------|',
    ...decisionCurve.map((d) => `| ${d.thresholdProbability} | ${d.netBenefitModel} | ${d.netBenefitTreatAll} | ${d.netBenefitTreatNone} |`),
  ].join('\n');

  return {
    modelName: input.modelName,
    totalN: data.length,
    positiveN: n1,
    negativeN: n2,
    auc: round4(auc),
    aucSeHanleyMcNeil: round4(se),
    aucCi95: [round4(ciLo), round4(ciHi)],
    optimalCutoff: {
      threshold: optimal.threshold,
      sensitivity: optimal.sensitivity,
      specificity: optimal.specificity,
      youdenJ: optimal.youdenJ,
    },
    curvePoints,
    decisionCurve,
    summaryMarkdown,
  };
}
