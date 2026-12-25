import { round4, twoSidedNormalP } from './mathUtils';
import { runMultivariableLogisticRegression } from './regressionAndSubgroup';

export interface CoxRecordInput {
  time: number;
  event: 0 | 1 | boolean;
  x: number[];
}

export interface CoxRegressionInput {
  modelName: string;
  featureNames: string[];
  rows: CoxRecordInput[];
}

export interface CoxCoefficientRow {
  term: string;
  beta: number;
  se: number;
  adjustedHr: number;
  hrCi95: [number, number];
  waldZ: number;
  pValue: number;
}

export interface CoxRegressionResult {
  modelName: string;
  n: number;
  events: number;
  converged: boolean;
  harrellCIndex: number;
  eventsPerVariable: number;
  epvOverfittingRisk: boolean;
  coefficients: CoxCoefficientRow[];
  summaryMarkdown: string;
}

function invertMatrix(matrix: number[][]): number[][] | null {
  const n = matrix.length;
  const aug = matrix.map((row, i) => [
    ...row.slice(),
    ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)),
  ]);
  for (let col = 0; col < n; col += 1) {
    let pivotRow = col;
    for (let r = col + 1; r < n; r += 1) {
      if (Math.abs(aug[r][col]) > Math.abs(aug[pivotRow][col])) pivotRow = r;
    }
    if (Math.abs(aug[pivotRow][col]) < 1e-12) return null;
    if (pivotRow !== col) [aug[col], aug[pivotRow]] = [aug[pivotRow], aug[col]];
    const pivot = aug[col][col];
    for (let j = 0; j < 2 * n; j += 1) aug[col][j] /= pivot;
    for (let r = 0; r < n; r += 1) {
      if (r === col) continue;
      const factor = aug[r][col];
      for (let j = 0; j < 2 * n; j += 1) aug[r][j] -= factor * aug[col][j];
    }
  }
  return aug.map((row) => row.slice(n));
}

function computeHarrellC(times: number[], events: number[], riskScores: number[]): number {
  let concordant = 0;
  let tied = 0;
  let comparable = 0;
  for (let i = 0; i < times.length; i += 1) {
    if (events[i] !== 1) continue;
    for (let j = 0; j < times.length; j += 1) {
      if (i === j || times[j] <= times[i]) continue;
      comparable += 1;
      if (riskScores[i] > riskScores[j]) concordant += 1;
      else if (riskScores[i] === riskScores[j]) tied += 1;
    }
  }
  return comparable > 0 ? round4((concordant + 0.5 * tied) / comparable) : 0.5;
}

/**
 * Breslow partial-likelihood Cox Proportional Hazards regression with ridge
 * stabilization and Harrell's C-index (pure JS, safe inside QuickJS sandbox).
 */
export function runCoxRegression(input: CoxRegressionInput): CoxRegressionResult {
  const p = input.featureNames.length;
  if (p === 0) throw new Error('Cox 回归至少需要 1 个协变量');
  if (!Array.isArray(input.rows) || input.rows.length < p + 3) {
    throw new Error('Cox 回归样本量不足');
  }
  const n = input.rows.length;
  const times = input.rows.map((r) => Number(r.time));
  const events = input.rows.map((r) => (r.event === true || r.event === 1 ? 1 : 0));
  const X = input.rows.map((r) => {
    if (r.x.length !== p) throw new Error(`Cox 特征维度不匹配：期望 ${p}`);
    return r.x.map(Number);
  });
  const totalEvents = events.reduce<number>((a, b) => a + b, 0);
  if (totalEvents === 0) throw new Error('Cox 回归必须至少包含 1 例结局事件');

  const beta = Array.from({ length: p }, () => 0);
  let converged = false;
  let cov: number[][] | null = null;

  for (let iter = 0; iter < 30; iter += 1) {
    const grad = Array.from({ length: p }, () => 0);
    const info = Array.from({ length: p }, () => Array.from({ length: p }, () => 0));
    const expEta = X.map((xi) => Math.exp(Math.max(-20, Math.min(20, xi.reduce((s, v, j) => s + v * beta[j], 0)))));

    for (let i = 0; i < n; i += 1) {
      if (events[i] !== 1) continue;
      let s0 = 0;
      const s1 = Array.from({ length: p }, () => 0);
      const s2 = Array.from({ length: p }, () => Array.from({ length: p }, () => 0));
      for (let r = 0; r < n; r += 1) {
        if (times[r] < times[i]) continue;
        const w = expEta[r];
        s0 += w;
        for (let j = 0; j < p; j += 1) {
          s1[j] += w * X[r][j];
          for (let l = 0; l < p; l += 1) s2[j][l] += w * X[r][j] * X[r][l];
        }
      }
      if (s0 <= 0) continue;
      for (let j = 0; j < p; j += 1) {
        const meanJ = s1[j] / s0;
        grad[j] += X[i][j] - meanJ;
        for (let l = 0; l < p; l += 1) {
          info[j][l] += (s2[j][l] / s0) - meanJ * (s1[l] / s0);
        }
      }
    }

    for (let j = 0; j < p; j += 1) info[j][j] += 1e-4;
    const invInfo = invertMatrix(info);
    if (!invInfo) break;
    cov = invInfo;

    let maxStep = 0;
    for (let j = 0; j < p; j += 1) {
      let step = 0;
      for (let l = 0; l < p; l += 1) step += invInfo[j][l] * grad[l];
      beta[j] += step;
      maxStep = Math.max(maxStep, Math.abs(step));
    }
    if (maxStep < 1e-5) {
      converged = true;
      break;
    }
  }

  if (!cov) throw new Error('Cox 回归信息矩阵奇异，存在多重共线性');
  const riskScores = X.map((xi) => xi.reduce((s, v, j) => s + v * beta[j], 0));
  const harrellCIndex = computeHarrellC(times, events, riskScores);
  const eventsPerVariable = round4(totalEvents / p);
  const epvOverfittingRisk = eventsPerVariable < 10;

  const coefficients: CoxCoefficientRow[] = input.featureNames.map((term, j) => {
    const b = beta[j];
    const se = Math.sqrt(Math.max(1e-12, cov![j][j]));
    const waldZ = b / se;
    return {
      term,
      beta: round4(b),
      se: round4(se),
      adjustedHr: round4(Math.exp(b)),
      hrCi95: [round4(Math.exp(b - 1.96 * se)), round4(Math.exp(b + 1.96 * se))],
      waldZ: round4(waldZ),
      pValue: twoSidedNormalP(waldZ),
    };
  });

  const summaryMarkdown = [
    `### Cox 比例风险回归模型：${input.modelName}`,
    '',
    `- **样本与事件**：N=${n}，事件数=${totalEvents}，EPV=${eventsPerVariable}${epvOverfittingRisk ? '（⚠️ EPV < 10，存在过拟合风险）' : ''}，Harrell's C-index=${harrellCIndex}，收敛=${converged ? '是' : '达最大迭代'}`,
    '',
    '| 协变量 | β | SE | aHR (95% CI) | Wald Z | p 值 |',
    '|--------|---:|---:|--------------|--------|------|',
    ...coefficients.map((c) => `| ${c.term} | ${c.beta} | ${c.se} | ${c.adjustedHr} (${c.hrCi95[0]}~${c.hrCi95[1]}) | ${c.waldZ} | ${c.pValue} |`),
  ].join('\n');

  return {
    modelName: input.modelName,
    n,
    events: totalEvents,
    converged,
    harrellCIndex,
    eventsPerVariable,
    epvOverfittingRisk,
    coefficients,
    summaryMarkdown,
  };
}

export interface PsmInput {
  analysisName: string;
  covariateNames: string[];
  rows: Array<{ id?: string; treated: 0 | 1 | boolean; covariates: number[] }>;
  /** Caliper width in SD units of logit(PS); defaults to 0.2 (Austin 2011 standard). */
  caliperSd?: number;
}

export interface PsmBalanceRow {
  covariate: string;
  preSmd: number;
  postSmd: number | null;
  balancedPostMatch: boolean;
}

export interface PsmResult {
  analysisName: string;
  totalN: number;
  treatedN: number;
  controlN: number;
  matchedPairs: number;
  unmatchedTreated: number;
  caliperLogitWidth: number;
  balanceTable: PsmBalanceRow[];
  summaryMarkdown: string;
}

function calcSmd(a: number[], b: number[]): number {
  if (a.length < 2 || b.length < 2) return 0;
  const mean = (arr: number[]) => arr.reduce((s, v) => s + v, 0) / arr.length;
  const variance = (arr: number[], m: number) => arr.reduce((s, v) => s + (v - m) ** 2, 0) / (arr.length - 1);
  const ma = mean(a);
  const mb = mean(b);
  const pooled = Math.sqrt((variance(a, ma) + variance(b, mb)) / 2);
  return pooled > 0 ? round4(Math.abs(ma - mb) / pooled) : 0;
}

/**
 * 1:1 nearest-neighbor caliper Propensity Score Matching (Austin 2011: 0.2*SD(logit PS))
 * with pre/post standardized mean difference (SMD) balance audit.
 */
export function runPropensityScoreMatching(input: PsmInput): PsmResult {
  const p = input.covariateNames.length;
  if (p === 0) throw new Error('PSM 至少需要 1 个混杂协变量');
  const lr = runMultivariableLogisticRegression({
    modelName: `${input.analysisName}-PS`,
    outcomeName: 'treatment',
    featureNames: input.covariateNames,
    rows: input.rows.map((r) => ({ y: r.treated ? 1 : 0, x: r.covariates })),
  });
  const betas = lr.coefficients.map((c) => c.beta);
  const logits = input.rows.map((r) => betas[0] + r.covariates.reduce((s, v, j) => s + v * betas[j + 1], 0));
  const meanLogit = logits.reduce((s, v) => s + v, 0) / logits.length;
  const sdLogit = Math.sqrt(logits.reduce((s, v) => s + (v - meanLogit) ** 2, 0) / Math.max(1, logits.length - 1));
  const caliperWidth = (input.caliperSd ?? 0.2) * Math.max(1e-6, sdLogit);

  const treatedIdx: number[] = [];
  const controlIdx: number[] = [];
  input.rows.forEach((r, i) => ((r.treated === true || r.treated === 1) ? treatedIdx : controlIdx).push(i));

  const usedControl = new Set<number>();
  const matchedT: number[] = [];
  const matchedC: number[] = [];
  const sortedT = [...treatedIdx].sort((a, b) => logits[b] - logits[a]);

  for (const ti of sortedT) {
    let bestC = -1;
    let bestDist = Infinity;
    for (const ci of controlIdx) {
      if (usedControl.has(ci)) continue;
      const dist = Math.abs(logits[ti] - logits[ci]);
      if (dist <= caliperWidth && dist < bestDist) {
        bestDist = dist;
        bestC = ci;
      }
    }
    if (bestC >= 0) {
      usedControl.add(bestC);
      matchedT.push(ti);
      matchedC.push(bestC);
    }
  }

  const balanceTable: PsmBalanceRow[] = input.covariateNames.map((covName, j) => {
    const preSmd = calcSmd(treatedIdx.map((i) => input.rows[i].covariates[j]), controlIdx.map((i) => input.rows[i].covariates[j]));
    const postSmd = matchedT.length >= 2
      ? calcSmd(matchedT.map((i) => input.rows[i].covariates[j]), matchedC.map((i) => input.rows[i].covariates[j]))
      : null;
    return {
      covariate: covName,
      preSmd,
      postSmd,
      balancedPostMatch: postSmd !== null && postSmd < 0.1,
    };
  });

  const summaryMarkdown = [
    `### 倾向评分匹配（1:1 卡钳匹配）：${input.analysisName}`,
    '',
    `- **匹配概览**：处理组 ${treatedIdx.length} / 对照组 ${controlIdx.length} → 成功匹配 **${matchedT.length} 对**（未匹配处理组 ${treatedIdx.length - matchedT.length} 例，卡钳宽度 ${round4(caliperWidth)} logit SD）`,
    '',
    '| 协变量 | 匹配前 |SMD| | 匹配后 |SMD| | 均衡 (<0.1) |',
    '|--------|------------:|------------:|-------------|',
    ...balanceTable.map((b) => `| ${b.covariate} | ${b.preSmd} | ${b.postSmd ?? '-'} | ${b.balancedPostMatch ? '是' : '需复核'} |`),
  ].join('\n');

  return {
    analysisName: input.analysisName,
    totalN: input.rows.length,
    treatedN: treatedIdx.length,
    controlN: controlIdx.length,
    matchedPairs: matchedT.length,
    unmatchedTreated: treatedIdx.length - matchedT.length,
    caliperLogitWidth: round4(caliperWidth),
    balanceTable,
    summaryMarkdown,
  };
}
