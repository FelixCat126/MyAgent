import { round4, twoSidedNormalP } from './mathUtils';
import { summarizeBinaryOutcome, summarizeCohortVariable } from './stats';
import type { BinaryOutcomeSummary, CohortVariableSummary } from './types';

export interface MedicalDatasetInput {
  datasetName: string;
  rawCsv?: string;
  rows?: Array<Record<string, string | number | boolean | null | undefined>>;
  groupColumn?: string;
  treatmentGroup?: string;
  controlGroup?: string;
}

export interface ColumnProfile {
  name: string;
  inferredType: 'numeric' | 'binary' | 'categorical' | 'identifier';
  nonMissingCount: number;
  missingCount: number;
  missingRate: number;
  outlierCount: number;
  uniqueCount: number;
}

export interface ContinuousGroupTest extends CohortVariableSummary {
  treatmentSkewness: number | null;
  controlSkewness: number | null;
  recommendedTest: 'welch-t' | 'mann-whitney-u';
  welchT: number | null;
  welchDf: number | null;
  pValueApprox: number | null;
  mannWhitneyU: number | null;
  mannWhitneyZ: number | null;
  mannWhitneyP: number | null;
}

export interface BinaryGroupTest extends BinaryOutcomeSummary {
  chiSquare: number | null;
  pValueApprox: number | null;
}

export interface MultiGroupAnovaTest {
  variable: string;
  groups: Array<{ group: string; n: number; mean: number; sd: number }>;
  fStatistic: number | null;
  dfBetween: number;
  dfWithin: number;
  pValueApprox: number | null;
}

export interface CategoricalChiSquareTest {
  variable: string;
  levels: string[];
  df: number;
  chiSquare: number | null;
  pValueApprox: number | null;
}

export interface VariableCorrelationPair {
  varA: string;
  varB: string;
  n: number;
  pearsonR: number;
  pearsonP: number;
  spearmanRho: number;
}

export interface MedicalDatasetAnalysisResult {
  datasetName: string;
  rowCount: number;
  columnCount: number;
  groupColumn: string | null;
  groupLevels: string[];
  treatmentGroup: string | null;
  controlGroup: string | null;
  columns: ColumnProfile[];
  continuousComparisons: ContinuousGroupTest[];
  binaryComparisons: BinaryGroupTest[];
  multiGroupAnova: MultiGroupAnovaTest[];
  categoricalComparisons: CategoricalChiSquareTest[];
  correlations: VariableCorrelationPair[];
  dataQualityWarnings: string[];
  table1Markdown: string;
}

function parseCsvRows(rawCsv: string): Array<Record<string, string>> {
  const lines = rawCsv.replace(/\r\n?/g, '\n').split('\n').map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) throw new Error('CSV 医学数据至少需要包含表头行和 1 行数据');
  const delimiter = lines[0].includes('\t') && !lines[0].includes(',') ? '\t' : ',';
  const headers = lines[0].split(delimiter).map((h) => h.trim().replace(/^"|"$/g, ''));
  return lines.slice(1).map((line) => {
    const cells = line.split(delimiter).map((c) => c.trim().replace(/^"|"$/g, ''));
    const rec: Record<string, string> = {};
    headers.forEach((h, i) => {
      if (h) rec[h] = cells[i] ?? '';
    });
    return rec;
  });
}

function isMissing(v: unknown): boolean {
  if (v === null || v === undefined) return true;
  const s = String(v).trim().toLowerCase();
  return s === '' || s === 'na' || s === 'nan' || s === 'null' || s === '-';
}

function parseBinaryFlag(v: unknown): 0 | 1 | null {
  if (typeof v === 'boolean') return v ? 1 : 0;
  const s = String(v).trim().toLowerCase();
  if (['1', 'true', 'yes', 'y', 'positive', 'pos', '是', '阳性', '发生', '有效', '达标'].includes(s)) return 1;
  if (['0', 'false', 'no', 'n', 'negative', 'neg', '否', '阴性', '未发生', '无效', '未达标'].includes(s)) return 0;
  return null;
}

function detectOutliers(values: number[]): number {
  if (values.length < 4) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const q1 = sorted[Math.floor((sorted.length - 1) * 0.25)];
  const q3 = sorted[Math.floor((sorted.length - 1) * 0.75)];
  const iqr = q3 - q1;
  const lo = q1 - 1.5 * iqr;
  const hi = q3 + 1.5 * iqr;
  return sorted.filter((v) => v < lo || v > hi).length;
}

function welchTest(a: number[], b: number[]): { t: number | null; df: number | null; p: number | null } {
  if (a.length < 2 || b.length < 2) return { t: null, df: null, p: null };
  const meanA = a.reduce((s, v) => s + v, 0) / a.length;
  const meanB = b.reduce((s, v) => s + v, 0) / b.length;
  const varA = a.reduce((s, v) => s + (v - meanA) ** 2, 0) / (a.length - 1);
  const varB = b.reduce((s, v) => s + (v - meanB) ** 2, 0) / (b.length - 1);
  const se2 = varA / a.length + varB / b.length;
  if (se2 <= 0) return { t: 0, df: a.length + b.length - 2, p: 1 };
  const t = (meanA - meanB) / Math.sqrt(se2);
  const df = (se2 ** 2) / (((varA / a.length) ** 2) / (a.length - 1) + ((varB / b.length) ** 2) / (b.length - 1));
  // Large-sample normal approximation with Welch-Satterthwaite finite-df adjustment
  const zAdj = t * (1 - 1 / (4 * Math.max(df, 1))) / Math.sqrt(1 + (t * t) / (2 * Math.max(df, 1)));
  return { t: round4(t), df: round4(df), p: twoSidedNormalP(zAdj) };
}

function skewness(values: number[]): number | null {
  const n = values.length;
  if (n < 3) return null;
  const mean = values.reduce((s, v) => s + v, 0) / n;
  const m2 = values.reduce((s, v) => s + (v - mean) ** 2, 0) / n;
  if (m2 <= 0) return 0;
  const m3 = values.reduce((s, v) => s + (v - mean) ** 3, 0) / n;
  return round4(m3 / (m2 ** 1.5));
}

function rankWithTies(values: number[]): { ranks: number[]; tieSum: number } {
  const indexed = values.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
  const ranks = new Array<number>(values.length).fill(0);
  let tieSum = 0;
  let i = 0;
  while (i < indexed.length) {
    let j = i + 1;
    while (j < indexed.length && indexed[j].v === indexed[i].v) j += 1;
    const count = j - i;
    const avgRank = (i + 1 + j) / 2;
    for (let k = i; k < j; k += 1) ranks[indexed[k].i] = avgRank;
    if (count > 1) tieSum += count ** 3 - count;
    i = j;
  }
  return { ranks, tieSum };
}

function mannWhitneyUTest(a: number[], b: number[]): { u: number | null; z: number | null; p: number | null } {
  const n1 = a.length;
  const n2 = b.length;
  if (n1 < 2 || n2 < 2) return { u: null, z: null, p: null };
  const combined = [...a, ...b];
  const { ranks, tieSum } = rankWithTies(combined);
  const r1 = ranks.slice(0, n1).reduce((s, r) => s + r, 0);
  const u1 = r1 - (n1 * (n1 + 1)) / 2;
  const u2 = n1 * n2 - u1;
  const u = Math.min(u1, u2);
  const n = n1 + n2;
  const mu = (n1 * n2) / 2;
  const sigma2 = ((n1 * n2) / 12) * ((n + 1) - tieSum / (n * (n - 1)));
  if (sigma2 <= 0) return { u: round4(u), z: 0, p: 1 };
  const z = (u1 - mu) / Math.sqrt(sigma2);
  return { u: round4(u), z: round4(z), p: twoSidedNormalP(z) };
}

/** Wilson-Hilferty cube-root normal approximation for chi-square upper-tail p-value. */
function chiSquareP(chi2: number, df: number): number {
  if (df <= 0 || chi2 <= 0) return 1;
  if (df === 1) return twoSidedNormalP(Math.sqrt(chi2));
  const z = ((chi2 / df) ** (1 / 3) - (1 - 2 / (9 * df))) / Math.sqrt(2 / (9 * df));
  // One-sided upper tail for chi-square
  return round4(z <= 0 ? Math.min(1, 0.5 + (1 - twoSidedNormalP(z)) / 2) : twoSidedNormalP(z) / 2);
}

function oneWayAnova(variable: string, grouped: Array<{ group: string; values: number[] }>): MultiGroupAnovaTest | null {
  const valid = grouped.filter((g) => g.values.length >= 2);
  if (valid.length < 3) return null;
  const all = valid.flatMap((g) => g.values);
  const grandMean = all.reduce((s, v) => s + v, 0) / all.length;
  let ssBetween = 0;
  let ssWithin = 0;
  const groups = valid.map((g) => {
    const mean = g.values.reduce((s, v) => s + v, 0) / g.values.length;
    const variance = g.values.reduce((s, v) => s + (v - mean) ** 2, 0) / (g.values.length - 1);
    ssBetween += g.values.length * (mean - grandMean) ** 2;
    ssWithin += g.values.reduce((s, v) => s + (v - mean) ** 2, 0);
    return { group: g.group, n: g.values.length, mean: round4(mean), sd: round4(Math.sqrt(variance)) };
  });
  const dfBetween = valid.length - 1;
  const dfWithin = all.length - valid.length;
  if (dfWithin <= 0 || ssWithin <= 0) {
    return { variable, groups, fStatistic: null, dfBetween, dfWithin, pValueApprox: null };
  }
  const f = (ssBetween / dfBetween) / (ssWithin / dfWithin);
  // Paulson-Camp-Pratt normal approximation for F-distribution upper tail
  const a1 = 2 / (9 * dfBetween);
  const a2 = 2 / (9 * dfWithin);
  const z = ((1 - a2) * (f ** (1 / 3)) - (1 - a1)) / Math.sqrt(a2 * (f ** (2 / 3)) + a1);
  const p = round4(z <= 0 ? Math.min(1, 0.5 + (1 - twoSidedNormalP(z)) / 2) : twoSidedNormalP(z) / 2);
  return { variable, groups, fStatistic: round4(f), dfBetween, dfWithin, pValueApprox: p };
}

function pearsonAndSpearman(xs: number[], ys: number[]): { r: number; p: number; rho: number } | null {
  const n = xs.length;
  if (n < 4) return null;
  const corr = (a: number[], b: number[]): number | null => {
    const ma = a.reduce((s, v) => s + v, 0) / n;
    const mb = b.reduce((s, v) => s + v, 0) / n;
    let num = 0;
    let da = 0;
    let db = 0;
    for (let i = 0; i < n; i += 1) {
      const xa = a[i] - ma;
      const yb = b[i] - mb;
      num += xa * yb;
      da += xa * xa;
      db += yb * yb;
    }
    if (da <= 0 || db <= 0) return null;
    return num / Math.sqrt(da * db);
  };
  const r = corr(xs, ys);
  const rho = corr(rankWithTies(xs).ranks, rankWithTies(ys).ranks);
  if (r === null || rho === null) return null;
  const denom = Math.max(1e-12, 1 - r * r);
  const t = r * Math.sqrt((n - 2) / denom);
  return { r: round4(r), p: twoSidedNormalP(t), rho: round4(rho) };
}

function pearsonChiSquare2x2(a: number, n1: number, c: number, n2: number): { chi2: number | null; p: number | null } {
  const b = n1 - a;
  const d = n2 - c;
  const total = n1 + n2;
  const denom = (a + b) * (c + d) * (a + c) * (b + d);
  if (denom <= 0 || total <= 0) return { chi2: null, p: null };
  const chi2 = (total * (a * d - b * c) ** 2) / denom;
  return { chi2: round4(chi2), p: twoSidedNormalP(Math.sqrt(chi2)) };
}

export function analyzeMedicalDataset(input: MedicalDatasetInput): MedicalDatasetAnalysisResult {
  const datasetName = String(input.datasetName ?? '').trim() || '医学数据集';
  const rows = input.rows?.length ? input.rows : input.rawCsv?.trim() ? parseCsvRows(input.rawCsv) : [];
  if (rows.length === 0) throw new Error('请提供非空的医学数据 rows 或 rawCsv');

  const colNames = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const dataQualityWarnings: string[] = [];
  const columns: ColumnProfile[] = [];

  for (const name of colNames) {
    const rawValues = rows.map((r) => r[name]);
    const nonMissing = rawValues.filter((v) => !isMissing(v));
    const missingCount = rawValues.length - nonMissing.length;
    const missingRate = round4(missingCount / rawValues.length);
    const uniqueValues = new Set(nonMissing.map((v) => String(v).trim()));

    let inferredType: ColumnProfile['inferredType'] = 'categorical';
    const binaryFlags = nonMissing.map(parseBinaryFlag);
    const numericVals = nonMissing.map((v) => Number(String(v).trim())).filter((n) => Number.isFinite(n));

    if (/^(?:id|patient_?id|subject_?id|病例号|编号|受试者)$/i.test(name) && uniqueValues.size === nonMissing.length) {
      inferredType = 'identifier';
    } else if (nonMissing.length > 0 && binaryFlags.every((f) => f !== null)) {
      inferredType = 'binary';
    } else if (nonMissing.length > 0 && numericVals.length === nonMissing.length) {
      inferredType = 'numeric';
    }

    const outlierCount = inferredType === 'numeric' ? detectOutliers(numericVals) : 0;
    if (missingRate >= 0.1) {
      dataQualityWarnings.push(`变量「${name}」缺失率 ${(missingRate * 100).toFixed(1)}%（${missingCount}/${rawValues.length}），建议评估缺失机制及插补策略。`);
    }
    if (outlierCount > 0) {
      dataQualityWarnings.push(`变量「${name}」按 1.5×IQR 规则检出 ${outlierCount} 个潜在离群值，请核对原始病例记录。`);
    }

    columns.push({
      name,
      inferredType,
      nonMissingCount: nonMissing.length,
      missingCount,
      missingRate,
      outlierCount,
      uniqueCount: uniqueValues.size,
    });
  }

  // Detect group column
  const groupCol = input.groupColumn
    || colNames.find((c) => /^(?:group|arm|cohort|treatment|分组|组别|干预组别)$/i.test(c))
    || columns.find((c) => c.inferredType === 'categorical' && c.uniqueCount >= 2 && c.uniqueCount <= 6)?.name
    || null;

  const groupLevels = groupCol
    ? [...new Set(rows.map((r) => String(r[groupCol] ?? '').trim()).filter(Boolean))]
    : [];

  let treatmentGroup: string | null = input.treatmentGroup ?? null;
  let controlGroup: string | null = input.controlGroup ?? null;

  if (groupCol && groupLevels.length >= 2) {
    if (!treatmentGroup || !controlGroup) {
      const treatCandidate = groupLevels.find((g) => /treat|exp|intervent|case|试验|治疗|干预|观察/i.test(g)) ?? groupLevels[0];
      const ctrlCandidate = groupLevels.find((g) => g !== treatCandidate && /ctrl|control|placebo|standard|对照|安慰|常规/i.test(g))
        ?? groupLevels.find((g) => g !== treatCandidate);
      treatmentGroup = treatmentGroup ?? treatCandidate ?? null;
      controlGroup = controlGroup ?? ctrlCandidate ?? null;
    }
  }

  const continuousComparisons: ContinuousGroupTest[] = [];
  const binaryComparisons: BinaryGroupTest[] = [];
  const multiGroupAnova: MultiGroupAnovaTest[] = [];
  const categoricalComparisons: CategoricalChiSquareTest[] = [];
  const correlations: VariableCorrelationPair[] = [];

  if (groupCol && treatmentGroup && controlGroup) {
    const treatRows = rows.filter((r) => String(r[groupCol] ?? '').trim() === treatmentGroup);
    const ctrlRows = rows.filter((r) => String(r[groupCol] ?? '').trim() === controlGroup);

    for (const col of columns) {
      if (col.name === groupCol || col.inferredType === 'identifier') continue;
      if (col.inferredType === 'numeric') {
        const tVals = treatRows.map((r) => Number(String(r[col.name] ?? '').trim())).filter((n) => Number.isFinite(n));
        const cVals = ctrlRows.map((r) => Number(String(r[col.name] ?? '').trim())).filter((n) => Number.isFinite(n));
        if (tVals.length > 0 && cVals.length > 0) {
          const base = summarizeCohortVariable({ name: col.name, treatmentValues: tVals, controlValues: cVals });
          const wt = welchTest(tVals, cVals);
          const mw = mannWhitneyUTest(tVals, cVals);
          const tSkew = skewness(tVals);
          const cSkew = skewness(cVals);
          const skewed = (tSkew !== null && Math.abs(tSkew) > 1) || (cSkew !== null && Math.abs(cSkew) > 1);
          continuousComparisons.push({
            ...base,
            treatmentSkewness: tSkew,
            controlSkewness: cSkew,
            recommendedTest: skewed ? 'mann-whitney-u' : 'welch-t',
            welchT: wt.t,
            welchDf: wt.df,
            pValueApprox: wt.p,
            mannWhitneyU: mw.u,
            mannWhitneyZ: mw.z,
            mannWhitneyP: mw.p,
          });
        }
        if (groupLevels.length >= 3) {
          const grouped = groupLevels.map((g) => ({
            group: g,
            values: rows.filter((r) => String(r[groupCol] ?? '').trim() === g)
              .map((r) => Number(String(r[col.name] ?? '').trim()))
              .filter((n) => Number.isFinite(n)),
          }));
          const anova = oneWayAnova(col.name, grouped);
          if (anova) multiGroupAnova.push(anova);
        }
      } else if (col.inferredType === 'binary') {
        const tFlags = treatRows.map((r) => parseBinaryFlag(r[col.name])).filter((f): f is 0 | 1 => f !== null);
        const cFlags = ctrlRows.map((r) => parseBinaryFlag(r[col.name])).filter((f): f is 0 | 1 => f !== null);
        if (tFlags.length > 0 && cFlags.length > 0) {
          const a = tFlags.filter((f) => f === 1).length;
          const c = cFlags.filter((f) => f === 1).length;
          const base = summarizeBinaryOutcome({
            outcomeName: col.name,
            treatmentEvents: a,
            treatmentTotal: tFlags.length,
            controlEvents: c,
            controlTotal: cFlags.length,
          });
          const chi = pearsonChiSquare2x2(a, tFlags.length, c, cFlags.length);
          binaryComparisons.push({ ...base, chiSquare: chi.chi2, pValueApprox: chi.p });
        }
      } else if (col.inferredType === 'categorical' && col.uniqueCount >= 2 && col.uniqueCount <= 10) {
        const levels = [...new Set(rows.map((r) => String(r[col.name] ?? '').trim()).filter(Boolean))];
        const matrix = groupLevels.map((g) => levels.map((lvl) => rows.filter((r) => String(r[groupCol] ?? '').trim() === g && String(r[col.name] ?? '').trim() === lvl).length));
        const rowSums = matrix.map((r) => r.reduce((s, v) => s + v, 0));
        const colSums = levels.map((_, j) => matrix.reduce((s, r) => s + r[j], 0));
        const grand = rowSums.reduce((s, v) => s + v, 0);
        let chi2 = 0;
        let valid = grand > 0;
        for (let i = 0; i < matrix.length; i += 1) {
          for (let j = 0; j < levels.length; j += 1) {
            const expected = (rowSums[i] * colSums[j]) / grand;
            if (expected <= 0) { valid = false; continue; }
            chi2 += ((matrix[i][j] - expected) ** 2) / expected;
          }
        }
        const df = (groupLevels.length - 1) * (levels.length - 1);
        categoricalComparisons.push({
          variable: col.name,
          levels,
          df,
          chiSquare: valid ? round4(chi2) : null,
          pValueApprox: valid ? chiSquareP(chi2, df) : null,
        });
      }
    }
  }

  // Pairwise correlations across numeric variables
  const numericCols = columns.filter((c) => c.inferredType === 'numeric').slice(0, 8);
  for (let i = 0; i < numericCols.length; i += 1) {
    for (let j = i + 1; j < numericCols.length; j += 1) {
      const colA = numericCols[i].name;
      const colB = numericCols[j].name;
      const xs: number[] = [];
      const ys: number[] = [];
      for (const r of rows) {
        const a = Number(String(r[colA] ?? '').trim());
        const b = Number(String(r[colB] ?? '').trim());
        if (Number.isFinite(a) && Number.isFinite(b)) { xs.push(a); ys.push(b); }
      }
      const pair = pearsonAndSpearman(xs, ys);
      if (pair) {
        correlations.push({ varA: colA, varB: colB, n: xs.length, pearsonR: pair.r, pearsonP: pair.p, spearmanRho: pair.rho });
      }
    }
  }

  const mdLines: string[] = [
    `### ${datasetName} — Table 1 分组基线与结局解析`,
    '',
    `- **总样本量**：${rows.length} 行，${colNames.length} 个字段${groupCol ? `；分组列：\`${groupCol}\`（${treatmentGroup} vs ${controlGroup}）` : ''}`,
    '',
  ];
  if (continuousComparisons.length > 0) {
    mdLines.push('| 连续变量 | 试验组 (均值±SD / 中位数IQR) | 对照组 (均值±SD / 中位数IQR) | SMD | 推荐检验 | Welch t (p) | Mann-Whitney U (p) |');
    mdLines.push('|----------|------------------------------|------------------------------|-----|----------|-------------|--------------------|');
    for (const row of continuousComparisons) {
      mdLines.push(`| ${row.name} | ${row.treatmentMean}±${row.treatmentSd} / ${row.treatmentMedian}(${row.treatmentIqr}) | ${row.controlMean}±${row.controlSd} / ${row.controlMedian}(${row.controlIqr}) | ${row.standardizedMeanDifference ?? '-'} | ${row.recommendedTest === 'mann-whitney-u' ? '非参数 U 检验' : 'Welch t 检验'} | ${row.welchT ?? '-'} (${row.pValueApprox ?? '-'}) | ${row.mannWhitneyU ?? '-'} (${row.mannWhitneyP ?? '-'}) |`);
    }
    mdLines.push('');
  }
  if (multiGroupAnova.length > 0) {
    mdLines.push('#### 多组单因素方差分析（One-Way ANOVA）', '');
    mdLines.push('| 连续变量 | 组别数 | F 值 | df | 近似 p 值 |');
    mdLines.push('|----------|--------|------|----|-----------|');
    for (const a of multiGroupAnova) {
      mdLines.push(`| ${a.variable} | ${a.groups.length} | ${a.fStatistic ?? '-'} | (${a.dfBetween}, ${a.dfWithin}) | ${a.pValueApprox ?? '-'} |`);
    }
    mdLines.push('');
  }
  if (binaryComparisons.length > 0) {
    mdLines.push('| 二分类指标 | 试验组发生率 | 对照组发生率 | RR (95% CI) | OR (95% CI) | χ² | 近似 p 值 |');
    mdLines.push('|------------|--------------|--------------|-------------|-------------|----|-----------|');
    for (const row of binaryComparisons) {
      const rr = row.riskRatio !== null ? `${row.riskRatio} (${row.riskRatioCi95?.[0]}~${row.riskRatioCi95?.[1]})` : '-';
      const or = row.oddsRatio !== null ? `${row.oddsRatio} (${row.oddsRatioCi95?.[0]}~${row.oddsRatioCi95?.[1]})` : '-';
      mdLines.push(`| ${row.outcomeName} | ${(row.treatmentRisk * 100).toFixed(1)}% | ${(row.controlRisk * 100).toFixed(1)}% | ${rr} | ${or} | ${row.chiSquare ?? '-'} | ${row.pValueApprox ?? '-'} |`);
    }
    mdLines.push('');
  }
  if (correlations.length > 0) {
    mdLines.push('#### 连续变量相关性分析（Pearson r & Spearman ρ）', '');
    mdLines.push('| 变量 A | 变量 B | N | Pearson r (p) | Spearman ρ |');
    mdLines.push('|--------|--------|---|---------------|------------|');
    for (const c of correlations) {
      mdLines.push(`| ${c.varA} | ${c.varB} | ${c.n} | ${c.pearsonR} (${c.pearsonP}) | ${c.spearmanRho} |`);
    }
    mdLines.push('');
  }

  return {
    datasetName,
    rowCount: rows.length,
    columnCount: colNames.length,
    groupColumn: groupCol,
    groupLevels,
    treatmentGroup,
    controlGroup,
    columns,
    continuousComparisons,
    binaryComparisons,
    multiGroupAnova,
    categoricalComparisons,
    correlations,
    dataQualityWarnings,
    table1Markdown: mdLines.join('\n'),
  };
}
