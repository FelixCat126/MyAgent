import type {
  BinaryOutcomeInput,
  BinaryOutcomeSummary,
  CohortVariableInput,
  CohortVariableSummary,
  EvidenceAppraisalInput,
  EvidenceAppraisalSummary,
} from './types';

function roundTo(value: number, digits = 4): number {
  const factor = 10 ** digits;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

function assertFiniteArray(values: number[], label: string): number[] {
  if (!Array.isArray(values) || values.length === 0) {
    throw new Error(`${label} 必须包含至少一个数值`);
  }
  for (const v of values) {
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      throw new Error(`${label} 包含非有限数值`);
    }
  }
  return [...values].sort((a, b) => a - b);
}

function quantile(sorted: number[], p: number): number {
  if (sorted.length === 1) return sorted[0];
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

function meanAndSd(values: number[]): { mean: number; sd: number } {
  const n = values.length;
  const mean = values.reduce((acc, v) => acc + v, 0) / n;
  if (n < 2) return { mean, sd: 0 };
  const variance = values.reduce((acc, v) => acc + (v - mean) ** 2, 0) / (n - 1);
  return { mean, sd: Math.sqrt(variance) };
}

export function summarizeCohortVariable(input: CohortVariableInput): CohortVariableSummary {
  const name = String(input.name ?? '').trim();
  if (!name) throw new Error('队列变量名称不能为空');
  const treat = assertFiniteArray(input.treatmentValues, `${name} 试验组`);
  const ctrl = assertFiniteArray(input.controlValues, `${name} 对照组`);
  const tStats = meanAndSd(treat);
  const cStats = meanAndSd(ctrl);
  const pooledSd = treat.length > 1 && ctrl.length > 1
    ? Math.sqrt((((treat.length - 1) * tStats.sd ** 2) + ((ctrl.length - 1) * cStats.sd ** 2)) / (treat.length + ctrl.length - 2))
    : 0;
  const smd = pooledSd > 0 ? roundTo((tStats.mean - cStats.mean) / pooledSd) : null;
  return {
    name,
    unit: String(input.unit ?? '').trim(),
    treatmentN: treat.length,
    controlN: ctrl.length,
    treatmentMean: roundTo(tStats.mean),
    treatmentSd: roundTo(tStats.sd),
    treatmentMedian: roundTo(quantile(treat, 0.5)),
    treatmentIqr: roundTo(quantile(treat, 0.75) - quantile(treat, 0.25)),
    controlMean: roundTo(cStats.mean),
    controlSd: roundTo(cStats.sd),
    controlMedian: roundTo(quantile(ctrl, 0.5)),
    controlIqr: roundTo(quantile(ctrl, 0.75) - quantile(ctrl, 0.25)),
    standardizedMeanDifference: smd,
  };
}

function logFactorial(n: number): number {
  let acc = 0;
  for (let i = 2; i <= n; i += 1) acc += Math.log(i);
  return acc;
}

function fisherExactTwoSidedP(a: number, b: number, c: number, d: number): number {
  const n = a + b + c + d;
  if (n === 0) return 1;
  const r1 = a + b;
  const r2 = c + d;
  const c1 = a + c;
  const c2 = b + d;
  const logDenom = logFactorial(n);
  const logConst = logFactorial(r1) + logFactorial(r2) + logFactorial(c1) + logFactorial(c2) - logDenom;
  const hyperProb = (x: number): number => Math.exp(
    logConst - logFactorial(x) - logFactorial(r1 - x) - logFactorial(c1 - x) - logFactorial(r2 - (c1 - x)),
  );
  const minX = Math.max(0, c1 - r2);
  const maxX = Math.min(r1, c1);
  const pObs = hyperProb(a);
  let pTwo = 0;
  for (let x = minX; x <= maxX; x += 1) {
    const p = hyperProb(x);
    if (p <= pObs * (1 + 1e-12)) pTwo += p;
  }
  return Math.min(1, roundTo(pTwo, 6));
}

function computeFragilityIndex(a: number, n1: number, c: number, n2: number, pObs: number): number | null {
  if (pObs >= 0.05) return null;
  const b = n1 - a;
  const d = n2 - c;
  const flipTreatment = a <= c;
  const maxFlips = Math.min(500, flipTreatment ? b : d);
  for (let f = 1; f <= maxFlips; f += 1) {
    const nextP = flipTreatment
      ? fisherExactTwoSidedP(a + f, b - f, c, d)
      : fisherExactTwoSidedP(a, b, c + f, d - f);
    if (nextP >= 0.05) return f;
  }
  return null;
}

export function summarizeBinaryOutcome(input: BinaryOutcomeInput): BinaryOutcomeSummary {
  const outcomeName = String(input.outcomeName ?? '').trim();
  if (!outcomeName) throw new Error('结局指标名称不能为空');
  const { treatmentEvents: a, treatmentTotal: n1, controlEvents: c, controlTotal: n2 } = input;
  if (!Number.isInteger(n1) || n1 <= 0 || !Number.isInteger(n2) || n2 <= 0) {
    throw new Error(`${outcomeName} 组别总样本量必须为正整数`);
  }
  if (!Number.isInteger(a) || a < 0 || a > n1 || !Number.isInteger(c) || c < 0 || c > n2) {
    throw new Error(`${outcomeName} 事件数必须为 0 到总样本量之间的整数`);
  }
  const r1 = a / n1;
  const r2 = c / n2;
  const rd = roundTo(r1 - r2);
  const nnt = rd !== 0 ? roundTo(1 / Math.abs(rd), 2) : null;

  let riskRatio: number | null = null;
  let riskRatioCi95: [number, number] | null = null;
  if (a > 0 && c > 0) {
    const rr = r1 / r2;
    const seLogRr = Math.sqrt((1 / a) - (1 / n1) + (1 / c) - (1 / n2));
    riskRatio = roundTo(rr);
    riskRatioCi95 = [
      roundTo(Math.exp(Math.log(rr) - 1.96 * seLogRr)),
      roundTo(Math.exp(Math.log(rr) + 1.96 * seLogRr)),
    ];
  }

  const b = n1 - a;
  const d = n2 - c;
  let oddsRatio: number | null = null;
  let oddsRatioCi95: [number, number] | null = null;
  if (a > 0 && b > 0 && c > 0 && d > 0) {
    const or = (a * d) / (b * c);
    const seLogOr = Math.sqrt((1 / a) + (1 / b) + (1 / c) + (1 / d));
    oddsRatio = roundTo(or);
    oddsRatioCi95 = [
      roundTo(Math.exp(Math.log(or) - 1.96 * seLogOr)),
      roundTo(Math.exp(Math.log(or) + 1.96 * seLogOr)),
    ];
  }

  const fisherPValue = fisherExactTwoSidedP(a, b, c, d);
  const fragilityIndex = computeFragilityIndex(a, n1, c, n2, fisherPValue);
  const fragilityQuotient = fragilityIndex !== null ? roundTo(fragilityIndex / (n1 + n2), 4) : null;

  return {
    outcomeName,
    treatmentRisk: roundTo(r1),
    controlRisk: roundTo(r2),
    riskRatio,
    riskRatioCi95,
    oddsRatio,
    oddsRatioCi95,
    riskDifference: rd,
    nnt,
    fisherPValue,
    fragilityIndex,
    fragilityQuotient,
  };
}

export function appraiseEvidence(input: EvidenceAppraisalInput): EvidenceAppraisalSummary {
  const studyId = String(input.studyId ?? '').trim();
  if (!studyId) throw new Error('文献研究 ID 不能为空');
  if (!Number.isInteger(input.sampleSize) || input.sampleSize <= 0) {
    throw new Error(`${studyId} 样本量必须为正整数`);
  }
  let score = input.design === 'rct' || input.design === 'meta-analysis' ? 4 : 2;
  if (input.riskOfBias === 'high') score -= 2;
  else if (input.riskOfBias === 'moderate' || input.riskOfBias === 'unclear') score -= 1;
  if (input.inconsistency === 'very-serious') score -= 2;
  else if (input.inconsistency === 'serious') score -= 1;
  if (input.indirectness === 'serious') score -= 1;
  if (input.imprecision === 'serious') score -= 1;

  const gradeCertainty: EvidenceAppraisalSummary['gradeCertainty'] =
    score >= 4 ? 'high' : score === 3 ? 'moderate' : score === 2 ? 'low' : 'very-low';

  return {
    studyId,
    design: input.design,
    sampleSize: input.sampleSize,
    riskOfBias: input.riskOfBias,
    gradeCertainty,
    notes: String(input.notes ?? '').trim(),
  };
}
