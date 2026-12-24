import type { MetaAnalysisResult } from './metaAnalysis';
import type { RocAnalysisResult } from './rocAnalysis';
import type { SurvivalAnalysisResult } from './survivalAnalysis';

function esc(raw: string): string {
  return String(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Deterministic, XML-escaped SVG Meta-analysis Forest Plot generated purely inside QuickJS.
 */
export function renderMetaForestPlotSvg(meta: MetaAnalysisResult): string {
  const width = 680;
  const rowH = 26;
  const topPad = 48;
  const bottomPad = 56;
  const height = topPad + (meta.studies.length + 2) * rowH + bottomPad;
  const plotLeft = 210;
  const plotRight = 510;
  const plotW = plotRight - plotLeft;

  const allVals = [
    ...meta.studies.flatMap((s) => [s.effect, s.ci95[0], s.ci95[1]]),
    meta.fixedEffect.pooled, meta.fixedEffect.ci95[0], meta.fixedEffect.ci95[1],
    meta.randomEffect.pooled, meta.randomEffect.ci95[0], meta.randomEffect.ci95[1],
    1,
  ].filter((v) => Number.isFinite(v) && v > 0);
  const logMin = Math.floor(Math.min(...allVals.map(Math.log)) * 2) / 2 - 0.1;
  const logMax = Math.ceil(Math.max(...allVals.map(Math.log)) * 2) / 2 + 0.1;
  const span = Math.max(0.5, logMax - logMin);
  const xOf = (val: number) => plotLeft + ((Math.log(Math.max(1e-4, val)) - logMin) / span) * plotW;
  const nullX = xOf(1);

  const studyRows = meta.studies.map((s, idx) => {
    const y = topPad + idx * rowH + rowH / 2;
    const xLo = Math.max(plotLeft, Math.min(plotRight, xOf(s.ci95[0])));
    const xHi = Math.max(plotLeft, Math.min(plotRight, xOf(s.ci95[1])));
    const xMid = Math.max(plotLeft, Math.min(plotRight, xOf(s.effect)));
    const box = Math.max(5, Math.min(13, 4 + Math.sqrt(s.randomWeightPct) * 1.1));
    return [
      `<text x="14" y="${y + 4}" font-size="11" fill="#1e293b">${esc(s.studyId.slice(0, 26))}</text>`,
      `<line x1="${xLo.toFixed(1)}" y1="${y}" x2="${xHi.toFixed(1)}" y2="${y}" stroke="#475569" stroke-width="1.5"/>`,
      `<rect x="${(xMid - box / 2).toFixed(1)}" y="${(y - box / 2).toFixed(1)}" width="${box.toFixed(1)}" height="${box.toFixed(1)}" fill="#0284c7"/>`,
      `<text x="524" y="${y + 4}" font-size="10.5" fill="#334155">${s.effect.toFixed(2)} (${s.ci95[0].toFixed(2)}-${s.ci95[1].toFixed(2)}) ${s.randomWeightPct.toFixed(1)}%</text>`,
    ].join('');
  });

  const diamond = (label: string, eff: { pooled: number; ci95: [number, number] }, rowIdx: number, color: string) => {
    const y = topPad + rowIdx * rowH + rowH / 2;
    const xLo = Math.max(plotLeft, Math.min(plotRight, xOf(eff.ci95[0])));
    const xHi = Math.max(plotLeft, Math.min(plotRight, xOf(eff.ci95[1])));
    const xMid = Math.max(plotLeft, Math.min(plotRight, xOf(eff.pooled)));
    return [
      `<text x="14" y="${y + 4}" font-size="11" font-weight="600" fill="#0f172a">${esc(label)}</text>`,
      `<polygon points="${xLo.toFixed(1)},${y} ${xMid.toFixed(1)},${y - 6} ${xHi.toFixed(1)},${y} ${xMid.toFixed(1)},${y + 6}" fill="${color}" opacity="0.9"/>`,
      `<text x="524" y="${y + 4}" font-size="10.5" font-weight="600" fill="#0f172a">${eff.pooled.toFixed(2)} (${eff.ci95[0].toFixed(2)}-${eff.ci95[1].toFixed(2)})</text>`,
    ].join('');
  };

  const footerY = height - 20;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="Meta森林图">`,
    `<rect width="${width}" height="${height}" fill="#ffffff" rx="8"/>`,
    `<text x="14" y="24" font-size="13" font-weight="700" fill="#0f172a">Meta 森林图：${esc(meta.analysisName)} (${meta.effectMeasure})</text>`,
    `<text x="524" y="38" font-size="10" fill="#64748b">${meta.effectMeasure} (95% CI) · 权重</text>`,
    `<line x1="${nullX.toFixed(1)}" y1="${topPad - 4}" x2="${nullX.toFixed(1)}" y2="${height - bottomPad + 4}" stroke="#ef4444" stroke-width="1" stroke-dasharray="4 3"/>`,
    ...studyRows,
    diamond('固定效应 (FE)', meta.fixedEffect, meta.studies.length, '#0d9488'),
    diamond('随机效应 (DL RE)', meta.randomEffect, meta.studies.length + 1, '#7c3aed'),
    `<text x="14" y="${footerY}" font-size="10.5" fill="#475569">异质性：Q = ${meta.heterogeneity.q.toFixed(2)} (df=${meta.heterogeneity.df}) · I² = ${meta.heterogeneity.i2Percent.toFixed(1)}% · τ² = ${meta.heterogeneity.tau2.toFixed(4)} ｜ 无效线 ${meta.effectMeasure} = 1.0</text>`,
    `</svg>`,
  ].join('');
}

/**
 * Deterministic SVG Kaplan-Meier Step Survival Plot.
 */
export function renderKmCurveSvg(survival: SurvivalAnalysisResult): string {
  const width = 560;
  const height = 300;
  const left = 56;
  const right = width - 24;
  const top = 40;
  const bottom = height - 46;
  const maxTime = Math.max(1, ...survival.groups.flatMap((g) => g.curve.map((p) => p.time)));
  const xOf = (t: number) => left + (t / maxTime) * (right - left);
  const yOf = (s: number) => bottom - Math.max(0, Math.min(1, s)) * (bottom - top);
  const colors = ['#0284c7', '#dc2626', '#16a34a', '#9333ea'];

  const paths = survival.groups.map((g, idx) => {
    const col = colors[idx % colors.length];
    let d = `M ${xOf(0).toFixed(1)} ${yOf(1).toFixed(1)}`;
    let prevProb = 1;
    for (const pt of g.curve) {
      d += ` L ${xOf(pt.time).toFixed(1)} ${yOf(prevProb).toFixed(1)} L ${xOf(pt.time).toFixed(1)} ${yOf(pt.survivalProb).toFixed(1)}`;
      prevProb = pt.survivalProb;
    }
    return `<path d="${d}" fill="none" stroke="${col}" stroke-width="2.2"/><text x="${left + idx * 145}" y="${height - 14}" font-size="11" fill="${col}">■ ${esc(g.group)} (n=${g.n})</text>`;
  });

  const pText = survival.logRankTest?.pValue != null ? `Log-Rank p = ${survival.logRankTest.pValue}` : '单组/描述性分析';
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="Kaplan-Meier生存曲线">`,
    `<rect width="${width}" height="${height}" fill="#ffffff" rx="8"/>`,
    `<text x="${left}" y="22" font-size="13" font-weight="700" fill="#0f172a">KM 生存曲线：${esc(survival.analysisName)}（${esc(pText)}）</text>`,
    `<line x1="${left}" y1="${top}" x2="${left}" y2="${bottom}" stroke="#94a3b8"/>`,
    `<line x1="${left}" y1="${bottom}" x2="${right}" y2="${bottom}" stroke="#94a3b8"/>`,
    `<text x="16" y="${top + 6}" font-size="10" fill="#64748b">1.0</text>`,
    `<text x="16" y="${yOf(0.5) + 4}" font-size="10" fill="#64748b">0.5</text>`,
    `<text x="16" y="${bottom + 4}" font-size="10" fill="#64748b">0.0</text>`,
    `<text x="${right - 40}" y="${bottom + 18}" font-size="10" fill="#64748b">${maxTime} ${esc(survival.timeUnit)}</text>`,
    ...paths,
    `</svg>`,
  ].join('');
}

/**
 * Deterministic SVG ROC Curve with chance diagonal and optimal Youden cutoff marker.
 */
export function renderRocCurveSvg(roc: RocAnalysisResult): string {
  const width = 420;
  const height = 340;
  const left = 52;
  const right = width - 24;
  const top = 40;
  const bottom = height - 48;
  const xOf = (fpr: number) => left + fpr * (right - left);
  const yOf = (tpr: number) => bottom - tpr * (bottom - top);
  const sorted = [...roc.curvePoints].sort((a, b) => a.fpr - b.fpr || a.sensitivity - b.sensitivity);
  let d = `M ${xOf(0).toFixed(1)} ${yOf(0).toFixed(1)}`;
  for (const pt of sorted) d += ` L ${xOf(pt.fpr).toFixed(1)} ${yOf(pt.sensitivity).toFixed(1)}`;
  d += ` L ${xOf(1).toFixed(1)} ${yOf(1).toFixed(1)}`;
  const optX = xOf(1 - roc.optimalCutoff.specificity);
  const optY = yOf(roc.optimalCutoff.sensitivity);

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="ROC曲线">`,
    `<rect width="${width}" height="${height}" fill="#ffffff" rx="8"/>`,
    `<text x="${left}" y="22" font-size="13" font-weight="700" fill="#0f172a">ROC：${esc(roc.modelName)} · AUC=${roc.auc.toFixed(3)}</text>`,
    `<line x1="${left}" y1="${top}" x2="${left}" y2="${bottom}" stroke="#94a3b8"/>`,
    `<line x1="${left}" y1="${bottom}" x2="${right}" y2="${bottom}" stroke="#94a3b8"/>`,
    `<line x1="${left}" y1="${bottom}" x2="${right}" y2="${top}" stroke="#cbd5e1" stroke-dasharray="4 3"/>`,
    `<path d="${d}" fill="none" stroke="#0284c7" stroke-width="2.4"/>`,
    `<circle cx="${optX.toFixed(1)}" cy="${optY.toFixed(1)}" r="4.5" fill="#dc2626"/>`,
    `<text x="${left}" y="${height - 14}" font-size="10.5" fill="#334155">95% CI: ${roc.aucCi95[0].toFixed(3)}–${roc.aucCi95[1].toFixed(3)} ｜ Youden 最优截断=${roc.optimalCutoff.threshold} (Se=${roc.optimalCutoff.sensitivity.toFixed(2)}, Sp=${roc.optimalCutoff.specificity.toFixed(2)})</text>`,
    `</svg>`,
  ].join('');
}
