import { round4 } from './mathUtils';
import type { MetaAnalysisResult } from './metaAnalysis';

export interface EValueInput {
  label: string;
  measure: 'RR' | 'OR' | 'HR';
  estimate: number;
  ciLower: number;
  ciUpper: number;
}

export interface EValueResult {
  label: string;
  measure: EValueInput['measure'];
  pointEstimate: number;
  eValuePoint: number;
  eValueCiBound: number;
  robustnessNote: string;
}

function eValueFormula(rr: number): number {
  const safe = rr < 1 ? 1 / Math.max(1e-6, rr) : rr;
  return round4(safe + Math.sqrt(Math.max(0, safe * (safe - 1))));
}

/**
 * VanderWeele & Ding (2017) E-value sensitivity analysis for unmeasured confounding.
 */
export function calculateEValue(input: EValueInput): EValueResult {
  const est = Math.max(1e-6, Number(input.estimate));
  const lo = Math.max(1e-6, Number(input.ciLower));
  const hi = Math.max(1e-6, Number(input.ciUpper));
  const eValuePoint = eValueFormula(est);
  const crossesNull = lo <= 1 && hi >= 1;
  const bound = crossesNull ? 1 : est < 1 ? hi : lo;
  const eValueCiBound = crossesNull ? 1 : eValueFormula(bound);
  const robustnessNote = crossesNull
    ? '95% CI 跨越无效值 1，E-value 下界=1.0（无需未测量混杂即可使结果不再显著）。'
    : eValueCiBound >= 2
      ? `较稳健：未测量混杂需同时与暴露和结局达到 ≥${eValueCiBound} 倍关联才可使 CI 跨越 1。`
      : `混杂敏感：仅需约 ${eValueCiBound} 倍强度的未测量混杂即可抵消当前显著性。`;
  return { label: input.label, measure: input.measure, pointEstimate: round4(est), eValuePoint, eValueCiBound, robustnessNote };
}

export interface ClusterSampleSizeInput {
  label: string;
  individualSampleSizePerArm: number;
  meanClusterSize: number;
  icc: number; // intracluster correlation coefficient (0..1)
  dropoutRate?: number; // 0..0.5
}

export interface ClusterSampleSizeResult {
  label: string;
  designEffect: number;
  requiredPerArm: number;
  requiredTotal: number;
  clustersPerArm: number;
}

/**
 * Cluster RCT sample size inflation via ICC Design Effect DEFF = 1 + (m - 1) * ICC.
 */
export function calculateClusterSampleSize(input: ClusterSampleSizeInput): ClusterSampleSizeResult {
  const m = Math.max(1, Number(input.meanClusterSize));
  const icc = Math.max(0, Math.min(1, Number(input.icc)));
  const dropout = Math.max(0, Math.min(0.6, Number(input.dropoutRate ?? 0)));
  const deff = 1 + (m - 1) * icc;
  const requiredPerArm = Math.ceil((Math.max(1, input.individualSampleSizePerArm) * deff) / (1 - dropout));
  const clustersPerArm = Math.ceil(requiredPerArm / m);
  return {
    label: input.label,
    designEffect: round4(deff),
    requiredPerArm,
    requiredTotal: requiredPerArm * 2,
    clustersPerArm,
  };
}

export interface MultipleTestingInput {
  pValues: Array<{ label: string; pValue: number }>;
  alpha?: number;
}

export interface MultipleTestingResult {
  alpha: number;
  bonferroniThreshold: number;
  rows: Array<{ label: string; rawP: number; bonferroniP: number; bhFdrQ: number; significantFdr: boolean }>;
}

/**
 * Bonferroni & Benjamini-Hochberg FDR (q-value) multiplicity guardrails.
 */
export function applyMultipleTestingCorrection(input: MultipleTestingInput): MultipleTestingResult {
  const m = input.pValues.length;
  if (m === 0) throw new Error('多重检验校正至少需要 1 个 p 值');
  const alpha = input.alpha ?? 0.05;
  const indexed = input.pValues.map((item, idx) => ({ ...item, idx, rawP: Math.max(0, Math.min(1, Number(item.pValue))) }));
  const sorted = [...indexed].sort((a, b) => a.rawP - b.rawP);
  const qByIdx = new Map<number, number>();
  let runningMin = 1;
  for (let rank = m; rank >= 1; rank -= 1) {
    const item = sorted[rank - 1];
    const q = Math.min(runningMin, (item.rawP * m) / rank);
    runningMin = q;
    qByIdx.set(item.idx, round4(q));
  }
  return {
    alpha,
    bonferroniThreshold: round4(alpha / m),
    rows: indexed.map((item) => {
      const bhFdrQ = qByIdx.get(item.idx) ?? 1;
      return {
        label: item.label,
        rawP: round4(item.rawP),
        bonferroniP: round4(Math.min(1, item.rawP * m)),
        bhFdrQ,
        significantFdr: bhFdrQ < alpha,
      };
    }),
  };
}

function esc(raw: string): string {
  return String(raw).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * Publication-grade pure SVG Meta-analysis Funnel Plot (log effect vs SE + 95% pseudo-CI triangle).
 */
export function renderFunnelPlotSvg(meta: MetaAnalysisResult): string {
  const width = 460;
  const height = 340;
  const left = 56;
  const right = width - 24;
  const top = 40;
  const bottom = height - 48;
  const pooledLog = Math.log(Math.max(1e-4, meta.fixedEffect.pooled));
  const pts = meta.studies.map((s) => {
    const logEff = Math.log(Math.max(1e-4, s.effect));
    const se = Math.max(0.02, (Math.log(Math.max(1e-4, s.ci95[1])) - Math.log(Math.max(1e-4, s.ci95[0]))) / (2 * 1.96));
    return { studyId: s.studyId, logEff, se };
  });
  const maxSe = Math.max(0.3, ...pts.map((p) => p.se)) * 1.15;
  const halfSpan = Math.max(0.8, 1.96 * maxSe, ...pts.map((p) => Math.abs(p.logEff - pooledLog))) * 1.15;
  const xOf = (logEff: number) => left + ((logEff - (pooledLog - halfSpan)) / (2 * halfSpan)) * (right - left);
  const yOf = (se: number) => top + (se / maxSe) * (bottom - top);
  const cx = xOf(pooledLog);

  const circles = pts.map((p) => `<circle cx="${xOf(p.logEff).toFixed(1)}" cy="${yOf(p.se).toFixed(1)}" r="4.5" fill="#0284c7" opacity="0.85"><title>${esc(p.studyId)}</title></circle>`);
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="Meta漏斗图">`,
    `<rect width="${width}" height="${height}" fill="#ffffff" rx="8"/>`,
    `<text x="${left}" y="22" font-size="13" font-weight="700" fill="#0f172a">发表偏倚漏斗图：${esc(meta.analysisName)}</text>`,
    `<polygon points="${cx.toFixed(1)},${top} ${xOf(pooledLog - 1.96 * maxSe).toFixed(1)},${bottom} ${xOf(pooledLog + 1.96 * maxSe).toFixed(1)},${bottom}" fill="#f1f5f9" stroke="#94a3b8" stroke-dasharray="4 3"/>`,
    `<line x1="${cx.toFixed(1)}" y1="${top}" x2="${cx.toFixed(1)}" y2="${bottom}" stroke="#0d9488" stroke-width="1.5"/>`,
    ...circles,
    `<line x1="${left}" y1="${bottom}" x2="${right}" y2="${bottom}" stroke="#64748b"/>`,
    `<text x="${left}" y="${height - 14}" font-size="10.5" fill="#475569">纵轴为标准误 SE（顶=0，下=精确度低）｜ 横轴为 log(${meta.effectMeasure}) ｜ N=${meta.studies.length}</text>`,
    `</svg>`,
  ].join('');
}
