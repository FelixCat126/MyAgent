export type Rob2Judgment = 'low' | 'some-concerns' | 'high';

export interface Rob2StudyInput {
  studyId: string;
  d1Randomization: Rob2Judgment;
  d2Deviations: Rob2Judgment;
  d3MissingData: Rob2Judgment;
  d4Measurement: Rob2Judgment;
  d5Selection: Rob2Judgment;
}

export interface Rob2StudyResult extends Rob2StudyInput {
  overall: Rob2Judgment;
}

export interface Rob2AssessmentInput {
  assessmentName?: string;
  studies: Rob2StudyInput[];
}

export interface GradeOutcomeInput {
  outcomeName: string;
  studyDesign: 'rct' | 'observational';
  studyCount: number;
  sampleSize: number;
  riskOfBias?: 'none' | 'serious' | 'very-serious';
  inconsistency?: 'none' | 'serious' | 'very-serious';
  indirectness?: 'none' | 'serious' | 'very-serious';
  imprecision?: 'none' | 'serious' | 'very-serious';
  publicationBias?: 'none' | 'suspected';
  largeEffect?: 'none' | 'large' | 'very-large';
  doseResponse?: boolean;
}

export interface GradeOutcomeResult {
  outcomeName: string;
  startingLevel: 'high' | 'low';
  score: number;
  certainty: 'high' | 'moderate' | 'low' | 'very-low';
  reasons: string[];
}

function escapeXml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function computeOverallRob2(s: Rob2StudyInput): Rob2Judgment {
  const domains = [s.d1Randomization, s.d2Deviations, s.d3MissingData, s.d4Measurement, s.d5Selection];
  if (domains.includes('high')) return 'high';
  const concerns = domains.filter((d) => d === 'some-concerns').length;
  if (concerns >= 2) return 'high';
  if (concerns >= 1) return 'some-concerns';
  return 'low';
}

export function renderRob2TrafficLightSvg(input: Rob2AssessmentInput): { assessmentName: string; studies: Rob2StudyResult[]; svg: string } {
  if (!Array.isArray(input.studies) || input.studies.length === 0) {
    throw new Error('RoB 2 偏倚风险图至少需要 1 项研究');
  }
  const assessmentName = input.assessmentName?.trim() || 'RoB 2 偏倚风险评估';
  const studies: Rob2StudyResult[] = input.studies.map((s) => ({ ...s, overall: computeOverallRob2(s) }));
  const cols = ['D1', 'D2', 'D3', 'D4', 'D5', 'Overall'];
  const colorMap: Record<Rob2Judgment, { fill: string; glyph: string }> = {
    low: { fill: '#16a34a', glyph: '+' },
    'some-concerns': { fill: '#eab308', glyph: '!' },
    high: { fill: '#dc2626', glyph: '×' },
  };
  const width = 560;
  const rowH = 38;
  const topY = 74;
  const height = topY + studies.length * rowH + 42;

  const header = cols.map((c, idx) =>
    `<text x="${210 + idx * 54}" y="58" text-anchor="middle" font-size="11" font-weight="700" font-family="system-ui, sans-serif" fill="#334155">${c}</text>`,
  ).join('');

  const rows = studies.map((s, rIdx) => {
    const y = topY + rIdx * rowH;
    const vals: Rob2Judgment[] = [s.d1Randomization, s.d2Deviations, s.d3MissingData, s.d4Measurement, s.d5Selection, s.overall];
    const dots = vals.map((v, cIdx) => {
      const style = colorMap[v];
      const cx = 210 + cIdx * 54;
      return `<circle cx="${cx}" cy="${y}" r="11" fill="${style.fill}"/><text x="${cx}" y="${y + 4}" text-anchor="middle" font-size="13" font-weight="700" font-family="system-ui, sans-serif" fill="#ffffff">${style.glyph}</text>`;
    }).join('');
    return `<text x="16" y="${y + 4}" font-size="11" font-family="system-ui, sans-serif" fill="#0f172a">${escapeXml(s.studyId.slice(0, 26))}</text>${dots}`;
  }).join('\n  ');

  const legendY = height - 18;
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">`,
    `  <rect x="0" y="0" width="${width}" height="${height}" fill="#ffffff" rx="12"/>`,
    `  <text x="16" y="30" font-size="15" font-weight="700" font-family="system-ui, sans-serif" fill="#0f172a">${escapeXml(assessmentName)}</text>`,
    `  ${header}`,
    `  ${rows}`,
    `  <circle cx="24" cy="${legendY}" r="6" fill="#16a34a"/><text x="36" y="${legendY + 4}" font-size="10" font-family="system-ui, sans-serif" fill="#334155">低风险 (+)</text>`,
    `  <circle cx="114" cy="${legendY}" r="6" fill="#eab308"/><text x="126" y="${legendY + 4}" font-size="10" font-family="system-ui, sans-serif" fill="#334155">存在担忧 (!)</text>`,
    `  <circle cx="220" cy="${legendY}" r="6" fill="#dc2626"/><text x="232" y="${legendY + 4}" font-size="10" font-family="system-ui, sans-serif" fill="#334155">高风险 (×)</text>`,
    `</svg>`,
  ].join('\n');

  return { assessmentName, studies, svg };
}

export function evaluateGradeOutcome(input: GradeOutcomeInput): GradeOutcomeResult {
  const startingLevel = input.studyDesign === 'rct' ? 'high' : 'low';
  let score = startingLevel === 'high' ? 4 : 2;
  const reasons: string[] = [];

  const applyDown = (label: string, level: 'none' | 'serious' | 'very-serious' | undefined) => {
    if (level === 'serious') { score -= 1; reasons.push(`-1 ${label}（严重）`); }
    if (level === 'very-serious') { score -= 2; reasons.push(`-2 ${label}（非常严重）`); }
  };
  applyDown('偏倚风险', input.riskOfBias);
  applyDown('不一致性', input.inconsistency);
  applyDown('间接性', input.indirectness);
  applyDown('不精确性', input.imprecision);
  if (input.publicationBias === 'suspected') { score -= 1; reasons.push('-1 怀疑发表偏倚'); }
  if (input.studyDesign === 'observational') {
    if (input.largeEffect === 'large') { score += 1; reasons.push('+1 大效应量'); }
    if (input.largeEffect === 'very-large') { score += 2; reasons.push('+2 极大效应量'); }
    if (input.doseResponse) { score += 1; reasons.push('+1 存在剂量-反应关系'); }
  }
  const clamped = Math.max(1, Math.min(4, score));
  const certainty: GradeOutcomeResult['certainty'] =
    clamped === 4 ? 'high' : clamped === 3 ? 'moderate' : clamped === 2 ? 'low' : 'very-low';
  return {
    outcomeName: input.outcomeName,
    startingLevel,
    score: clamped,
    certainty,
    reasons,
  };
}
