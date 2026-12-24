import { chiSquarePApprox, round4, twoSidedNormalP } from './mathUtils';

export interface LogisticRegressionInput {
  modelName: string;
  outcomeName: string;
  featureNames: string[];
  rows: Array<{ y: 0 | 1 | boolean; x: number[] }>;
}

export interface LogisticCoefficientRow {
  term: string;
  beta: number;
  se: number;
  adjustedOr: number;
  orCi95: [number, number];
  waldZ: number;
  pValue: number;
}

export interface LogisticRegressionResult {
  modelName: string;
  outcomeName: string;
  n: number;
  events: number;
  converged: boolean;
  iterations: number;
  logLikelihood: number;
  nullLogLikelihood: number;
  mcfaddenR2: number;
  eventsPerVariable: number;
  epvOverfittingRisk: boolean;
  aic: number;
  coefficients: LogisticCoefficientRow[];
  summaryMarkdown: string;
}

export interface SubgroupEffectInput {
  subgroupName: string;
  effect: number;
  ciLower: number;
  ciUpper: number;
  n?: number;
}

export interface SubgroupInteractionInput {
  analysisName: string;
  scale: 'ratio' | 'difference';
  subgroups: SubgroupEffectInput[];
}

export interface SubgroupInteractionResult {
  analysisName: string;
  scale: 'ratio' | 'difference';
  pooledEffect: number;
  pooledCi95: [number, number];
  qInteraction: number;
  df: number;
  pForInteraction: number;
  heterogeneityDetected: boolean;
  summaryMarkdown: string;
}

function invertMatrix(matrix: number[][]): number[][] | null {
  const n = matrix.length;
  const aug = matrix.map((row, i) => [
    ...row.map((v) => v),
    ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)),
  ]);

  for (let col = 0; col < n; col += 1) {
    let pivotRow = col;
    for (let r = col + 1; r < n; r += 1) {
      if (Math.abs(aug[r][col]) > Math.abs(aug[pivotRow][col])) pivotRow = r;
    }
    if (Math.abs(aug[pivotRow][col]) < 1e-12) return null;
    if (pivotRow !== col) {
      const tmp = aug[col];
      aug[col] = aug[pivotRow];
      aug[pivotRow] = tmp;
    }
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

export function runMultivariableLogisticRegression(input: LogisticRegressionInput): LogisticRegressionResult {
  const p = input.featureNames.length;
  if (p === 0) throw new Error('多因素 Logistic 回归至少需要 1 个协变量');
  if (!Array.isArray(input.rows) || input.rows.length < p + 3) {
    throw new Error('多因素 Logistic 回归样本量不足');
  }

  const n = input.rows.length;
  const k = p + 1; // intercept + features
  const X: number[][] = input.rows.map((r) => {
    if (r.x.length !== p) throw new Error(`特征维度不匹配：期望 ${p}，实际 ${r.x.length}`);
    return [1, ...r.x.map(Number)];
  });
  const y: number[] = input.rows.map((r) => (r.y === true || r.y === 1 ? 1 : 0));
  const events = y.reduce((a, b) => a + b, 0);
  if (events === 0 || events === n) {
    throw new Error('Logistic 回归结局必须同时包含事件(1)与非事件(0)');
  }

  const beta = Array.from({ length: k }, () => 0);
  let converged = false;
  let iterations = 0;
  let covMatrix: number[][] | null = null;

  for (let iter = 1; iter <= 30; iter += 1) {
    iterations = iter;
    const grad = Array.from({ length: k }, () => 0);
    const hess = Array.from({ length: k }, () => Array.from({ length: k }, () => 0));

    for (let i = 0; i < n; i += 1) {
      let eta = 0;
      for (let j = 0; j < k; j += 1) eta += X[i][j] * beta[j];
      const clampedEta = Math.max(-25, Math.min(25, eta));
      const prob = 1 / (1 + Math.exp(-clampedEta));
      const w = Math.max(1e-7, prob * (1 - prob));
      const diff = y[i] - prob;
      for (let j = 0; j < k; j += 1) {
        grad[j] += X[i][j] * diff;
        for (let l = 0; l < k; l += 1) {
          hess[j][l] += X[i][j] * X[i][l] * w;
        }
      }
    }

    // Tiny ridge stabilization on diagonal for numerical robustness
    for (let j = 0; j < k; j += 1) hess[j][j] += 1e-6;
    const invH = invertMatrix(hess);
    if (!invH) break;
    covMatrix = invH;

    let maxStep = 0;
    for (let j = 0; j < k; j += 1) {
      let step = 0;
      for (let l = 0; l < k; l += 1) step += invH[j][l] * grad[l];
      beta[j] += step;
      maxStep = Math.max(maxStep, Math.abs(step));
    }
    if (maxStep < 1e-6) {
      converged = true;
      break;
    }
  }

  if (!covMatrix) throw new Error('Logistic 回归设计矩阵奇异，存在完全多重共线性');

  let logLikelihood = 0;
  for (let i = 0; i < n; i += 1) {
    let eta = 0;
    for (let j = 0; j < k; j += 1) eta += X[i][j] * beta[j];
    const prob = Math.max(1e-12, Math.min(1 - 1e-12, 1 / (1 + Math.exp(-eta))));
    logLikelihood += y[i] * Math.log(prob) + (1 - y[i]) * Math.log(1 - prob);
  }
  const pNull = Math.max(1e-12, Math.min(1 - 1e-12, events / n));
  const nullLogLikelihood = events * Math.log(pNull) + (n - events) * Math.log(1 - pNull);
  const mcfaddenR2 = nullLogLikelihood !== 0 ? Math.max(0, 1 - (logLikelihood / nullLogLikelihood)) : 0;
  const minOutcomeCount = Math.min(events, n - events);
  const eventsPerVariable = minOutcomeCount / p;
  const epvOverfittingRisk = eventsPerVariable < 10;
  const aic = 2 * k - 2 * logLikelihood;

  const termNames = ['(截距 Intercept)', ...input.featureNames];
  const coefficients: LogisticCoefficientRow[] = termNames.map((term, j) => {
    const b = beta[j];
    const se = Math.sqrt(Math.max(1e-12, covMatrix![j][j]));
    const waldZ = b / se;
    const pVal = twoSidedNormalP(waldZ);
    const aOr = Math.exp(b);
    const ciLo = Math.exp(b - 1.96 * se);
    const ciHi = Math.exp(b + 1.96 * se);
    return {
      term,
      beta: round4(b),
      se: round4(se),
      adjustedOr: round4(aOr),
      orCi95: [round4(ciLo), round4(ciHi)],
      waldZ: round4(waldZ),
      pValue: pVal,
    };
  });

  const summaryMarkdown = [
    `### 多因素 Logistic 回归模型：${input.modelName}（结局：${input.outcomeName}）`,
    '',
    `- **样本量**：N=${n}（阳性事件 ${events} 例，非事件 ${n - events} 例），EPV=${round4(eventsPerVariable)}${epvOverfittingRisk ? '（⚠️ EPV < 10，存在明显过拟合与稀疏数据偏倚风险，建议减少协变量或采用惩罚回归）' : '（满足经验十倍原则）'}`,
    `- **拟合度**：收敛状态=${converged ? `已收敛（${iterations} 次迭代）` : '达最大迭代'}，Log-Likelihood=${round4(logLikelihood)}，McFadden 伪 R²=${round4(mcfaddenR2)}，AIC=${round4(aic)}`,
    '',
    '| 变量 | 回归系数 β | 标准误 SE | 校正比值比 aOR (95% CI) | Wald Z | p 值 |',
    '|------|------------|-----------|--------------------------|--------|------|',
    ...coefficients.map((c) => `| ${c.term} | ${c.beta} | ${c.se} | ${c.adjustedOr} (${c.orCi95[0]}~${c.orCi95[1]}) | ${c.waldZ} | ${c.pValue} |`),
  ].join('\n');

  return {
    modelName: input.modelName,
    outcomeName: input.outcomeName,
    n,
    events,
    converged,
    iterations,
    logLikelihood: round4(logLikelihood),
    nullLogLikelihood: round4(nullLogLikelihood),
    mcfaddenR2: round4(mcfaddenR2),
    eventsPerVariable: round4(eventsPerVariable),
    epvOverfittingRisk,
    aic: round4(aic),
    coefficients,
    summaryMarkdown,
  };
}

export function runSubgroupInteractionAnalysis(input: SubgroupInteractionInput): SubgroupInteractionResult {
  if (!Array.isArray(input.subgroups) || input.subgroups.length < 2) {
    throw new Error('亚组交互作用检验至少需要 2 个亚组');
  }
  const items = input.subgroups.map((sg) => {
    const theta = input.scale === 'ratio' ? Math.log(sg.effect) : sg.effect;
    const lo = input.scale === 'ratio' ? Math.log(sg.ciLower) : sg.ciLower;
    const hi = input.scale === 'ratio' ? Math.log(sg.ciUpper) : sg.ciUpper;
    const se = Math.max(1e-6, (hi - lo) / (2 * 1.96));
    const w = 1 / (se * se);
    return { ...sg, theta, se, w };
  });

  const sumW = items.reduce((acc, s) => acc + s.w, 0);
  const pooledTheta = items.reduce((acc, s) => acc + s.w * s.theta, 0) / sumW;
  const pooledSe = Math.sqrt(1 / sumW);
  const qInteraction = items.reduce((acc, s) => acc + s.w * ((s.theta - pooledTheta) ** 2), 0);
  const df = items.length - 1;
  const pForInteraction = chiSquarePApprox(qInteraction, df);

  const pooledEffect = input.scale === 'ratio' ? Math.exp(pooledTheta) : pooledTheta;
  const pooledCi95: [number, number] = input.scale === 'ratio'
    ? [round4(Math.exp(pooledTheta - 1.96 * pooledSe)), round4(Math.exp(pooledTheta + 1.96 * pooledSe))]
    : [round4(pooledTheta - 1.96 * pooledSe), round4(pooledTheta + 1.96 * pooledSe)];
  const heterogeneityDetected = pForInteraction < 0.05;

  const summaryMarkdown = [
    `### 亚组交互作用检验（P for interaction）：${input.analysisName}`,
    '',
    `- **合并效应量**：${round4(pooledEffect)}（95% CI: ${pooledCi95[0]} ~ ${pooledCi95[1]}）`,
    `- **亚组间异质性/交互检验**：Q_interaction = ${round4(qInteraction)}（df=${df}），**P for interaction = ${pForInteraction}**（${heterogeneityDetected ? '存在显著亚组效应修饰，需分层解释治疗获益' : '未见显著亚组交互作用，各亚组疗效方向一致'}）`,
    '',
    '| 亚组 | 效应量 | 95% CI | 样本量 |',
    '|------|--------|--------|--------|',
    ...input.subgroups.map((s) => `| ${s.subgroupName} | ${s.effect} | ${s.ciLower}~${s.ciUpper} | ${s.n ?? '-'} |`),
  ].join('\n');

  return {
    analysisName: input.analysisName,
    scale: input.scale,
    pooledEffect: round4(pooledEffect),
    pooledCi95,
    qInteraction: round4(qInteraction),
    df,
    pForInteraction,
    heterogeneityDetected,
    summaryMarkdown,
  };
}
