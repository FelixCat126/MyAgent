import { round4, twoSidedNormalP } from './mathUtils';

export interface MetaStudyInput {
  studyId: string;
  treatmentEvents: number;
  treatmentTotal: number;
  controlEvents: number;
  controlTotal: number;
}

export interface MetaAnalysisInput {
  analysisName: string;
  effectMeasure: 'RR' | 'OR';
  studies: MetaStudyInput[];
}

export interface MetaStudyRow {
  studyId: string;
  effect: number;
  ci95: [number, number];
  fixedWeightPct: number;
  randomWeightPct: number;
  continuityCorrected: boolean;
}

export interface MetaAnalysisResult {
  analysisName: string;
  effectMeasure: 'RR' | 'OR';
  studyCount: number;
  studies: MetaStudyRow[];
  fixedEffect: { pooled: number; ci95: [number, number]; z: number; pValue: number };
  randomEffect: { pooled: number; ci95: [number, number]; z: number; pValue: number };
  heterogeneity: { q: number; df: number; i2Percent: number; tau2: number };
}

export function runMetaAnalysis(input: MetaAnalysisInput): MetaAnalysisResult {
  const analysisName = String(input.analysisName ?? '').trim();
  if (!analysisName) throw new Error('Meta 分析名称不能为空');
  if (input.effectMeasure !== 'RR' && input.effectMeasure !== 'OR') {
    throw new Error('effectMeasure 必须为 RR 或 OR');
  }
  if (!Array.isArray(input.studies) || input.studies.length < 2) {
    throw new Error(`${analysisName} 至少需要纳入 2 项独立研究`);
  }

  const prepared = input.studies.map((s) => {
    const studyId = String(s.studyId ?? '').trim();
    if (!studyId) throw new Error('Meta 分析研究 ID 不能为空');
    const { treatmentEvents: a0, treatmentTotal: n10, controlEvents: c0, controlTotal: n20 } = s;
    if (!Number.isInteger(n10) || n10 <= 0 || !Number.isInteger(n20) || n20 <= 0) {
      throw new Error(`${studyId} 总样本量必须为正整数`);
    }
    if (!Number.isInteger(a0) || a0 < 0 || a0 > n10 || !Number.isInteger(c0) || c0 < 0 || c0 > n20) {
      throw new Error(`${studyId} 事件数必须在 0 到样本量之间`);
    }
    const b0 = n10 - a0;
    const d0 = n20 - c0;
    const needsCorrection = a0 === 0 || b0 === 0 || c0 === 0 || d0 === 0;
    const a = needsCorrection ? a0 + 0.5 : a0;
    const b = needsCorrection ? b0 + 0.5 : b0;
    const c = needsCorrection ? c0 + 0.5 : c0;
    const d = needsCorrection ? d0 + 0.5 : d0;
    const n1 = a + b;
    const n2 = c + d;

    const logEffect = input.effectMeasure === 'RR'
      ? Math.log((a / n1) / (c / n2))
      : Math.log((a * d) / (b * c));
    const variance = input.effectMeasure === 'RR'
      ? (1 / a) - (1 / n1) + (1 / c) - (1 / n2)
      : (1 / a) + (1 / b) + (1 / c) + (1 / d);
    const weightFixed = 1 / variance;

    return { studyId, logEffect, variance, weightFixed, continuityCorrected: needsCorrection };
  });

  const sumW = prepared.reduce((acc, s) => acc + s.weightFixed, 0);
  const sumW2 = prepared.reduce((acc, s) => acc + s.weightFixed * s.weightFixed, 0);
  const fixedLog = prepared.reduce((acc, s) => acc + s.weightFixed * s.logEffect, 0) / sumW;
  const fixedSe = Math.sqrt(1 / sumW);
  const fixedZ = fixedLog / fixedSe;

  const q = prepared.reduce((acc, s) => acc + s.weightFixed * (s.logEffect - fixedLog) ** 2, 0);
  const df = prepared.length - 1;
  const i2 = q > df && q > 0 ? ((q - df) / q) * 100 : 0;
  const cConst = sumW - sumW2 / sumW;
  const tau2 = cConst > 0 && q > df ? (q - df) / cConst : 0;

  const randomWeights = prepared.map((s) => 1 / (s.variance + tau2));
  const sumWR = randomWeights.reduce((acc, w) => acc + w, 0);
  const randomLog = prepared.reduce((acc, s, idx) => acc + randomWeights[idx] * s.logEffect, 0) / sumWR;
  const randomSe = Math.sqrt(1 / sumWR);
  const randomZ = randomLog / randomSe;

  const studies: MetaStudyRow[] = prepared.map((s, idx) => {
    const se = Math.sqrt(s.variance);
    return {
      studyId: s.studyId,
      effect: round4(Math.exp(s.logEffect)),
      ci95: [round4(Math.exp(s.logEffect - 1.96 * se)), round4(Math.exp(s.logEffect + 1.96 * se))],
      fixedWeightPct: round4((s.weightFixed / sumW) * 100),
      randomWeightPct: round4((randomWeights[idx] / sumWR) * 100),
      continuityCorrected: s.continuityCorrected,
    };
  });

  return {
    analysisName,
    effectMeasure: input.effectMeasure,
    studyCount: studies.length,
    studies,
    fixedEffect: {
      pooled: round4(Math.exp(fixedLog)),
      ci95: [round4(Math.exp(fixedLog - 1.96 * fixedSe)), round4(Math.exp(fixedLog + 1.96 * fixedSe))],
      z: round4(fixedZ),
      pValue: twoSidedNormalP(fixedZ),
    },
    randomEffect: {
      pooled: round4(Math.exp(randomLog)),
      ci95: [round4(Math.exp(randomLog - 1.96 * randomSe)), round4(Math.exp(randomLog + 1.96 * randomSe))],
      z: round4(randomZ),
      pValue: twoSidedNormalP(randomZ),
    },
    heterogeneity: {
      q: round4(q),
      df,
      i2Percent: round4(i2),
      tau2: round4(tau2),
    },
  };
}
