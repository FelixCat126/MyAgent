export interface SampleSizeInput {
  design: 'two-proportions' | 'two-means';
  alpha?: number;
  power?: number;
  allocationRatio?: number;
  dropoutRate?: number;
  pTreatment?: number;
  pControl?: number;
  meanDiff?: number;
  commonSd?: number;
}

export interface SampleSizeResult {
  design: SampleSizeInput['design'];
  alpha: number;
  power: number;
  allocationRatio: number;
  dropoutRate: number;
  treatmentN: number;
  controlN: number;
  totalN: number;
  adjustedTreatmentN: number;
  adjustedControlN: number;
  adjustedTotalN: number;
}

/** Rational approximation for inverse standard normal CDF (Acklam). */
function normInv(p: number): number {
  if (p <= 0 || p >= 1) throw new Error('分位概率必须在 (0, 1) 内');
  const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.383577518672690e2, -3.066479806614716e1, 2.506628277459239];
  const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
  const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
  const pLow = 0.02425;
  const pHigh = 1 - pLow;
  if (p < pLow) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (p <= pHigh) {
    const q = p - 0.5;
    const r = q * q;
    return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  }
  const q = Math.sqrt(-2 * Math.log(1 - p));
  return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
}

export function estimateSampleSize(input: SampleSizeInput): SampleSizeResult {
  const alpha = input.alpha ?? 0.05;
  const power = input.power ?? 0.8;
  const k = input.allocationRatio ?? 1;
  const dropoutRate = input.dropoutRate ?? 0;
  if (alpha <= 0 || alpha >= 0.5) throw new Error('显著性水平 alpha 必须在 (0, 0.5) 内');
  if (power <= 0.5 || power >= 1) throw new Error('检验效能 power 必须在 (0.5, 1) 内');
  if (k <= 0) throw new Error('分配比例 allocationRatio 必须大于 0');
  if (dropoutRate < 0 || dropoutRate >= 0.8) throw new Error('脱落率 dropoutRate 必须在 [0, 0.8) 内');

  const zAlpha = normInv(1 - alpha / 2);
  const zBeta = normInv(power);

  let controlN: number;
  if (input.design === 'two-proportions') {
    const p1 = input.pTreatment;
    const p2 = input.pControl;
    if (p1 === undefined || p2 === undefined || p1 <= 0 || p1 >= 1 || p2 <= 0 || p2 >= 1 || p1 === p2) {
      throw new Error('两比例样本量估算需要不同的有效率 pTreatment 与 pControl ∈ (0, 1)');
    }
    const pBar = (k * p1 + p2) / (1 + k);
    const num = (zAlpha * Math.sqrt((1 + 1 / k) * pBar * (1 - pBar)) + zBeta * Math.sqrt((p1 * (1 - p1)) / k + p2 * (1 - p2))) ** 2;
    controlN = Math.ceil(num / ((p1 - p2) ** 2));
  } else {
    const diff = input.meanDiff;
    const sd = input.commonSd;
    if (diff === undefined || sd === undefined || diff === 0 || sd <= 0) {
      throw new Error('两均值样本量估算需要非零 meanDiff 与正数 commonSd');
    }
    controlN = Math.ceil(((1 + 1 / k) * ((zAlpha + zBeta) * sd / diff) ** 2));
  }

  const treatmentN = Math.ceil(controlN * k);
  const totalN = treatmentN + controlN;
  const adjTreatment = Math.ceil(treatmentN / (1 - dropoutRate));
  const adjControl = Math.ceil(controlN / (1 - dropoutRate));

  return {
    design: input.design,
    alpha,
    power,
    allocationRatio: k,
    dropoutRate,
    treatmentN,
    controlN,
    totalN,
    adjustedTreatmentN: adjTreatment,
    adjustedControlN: adjControl,
    adjustedTotalN: adjTreatment + adjControl,
  };
}
