import checklistsData from '../resources/reporting-checklists-2026.json';

export type ReportingGuidelineId = 'CONSORT' | 'STROBE' | 'PRISMA' | 'STARD' | 'TRIPOD';

export interface ReportingAuditInput {
  guideline: ReportingGuidelineId;
  paperTitle?: string;
  text: string;
}

export interface ReportingAuditItemResult {
  id: string;
  section: string;
  label: string;
  weight: number;
  status: 'reported' | 'missing';
  matchedKeyword: string | null;
}

export interface ReportingAuditResult {
  schemaVersion: 1;
  policyRuleSetId: string;
  policyVersion: string;
  guideline: ReportingGuidelineId;
  guidelineLabel: string;
  paperTitle: string;
  weightedScorePct: number;
  readinessGrade: 'A' | 'B' | 'C' | 'D';
  reportedCount: number;
  totalCount: number;
  items: ReportingAuditItemResult[];
  missingCriticalLabels: string[];
  reportMarkdown: string;
}

export interface ReportingChecklistOverlayInput {
  policyVersion?: string;
  guidelines?: Partial<typeof checklistsData.guidelines>;
}

/**
 * Deterministic completeness auditor over CONSORT 2010 / STROBE / PRISMA 2020 /
 * STARD 2015 / TRIPOD+AI checklists driven by reporting-checklists-2026.json.
 */
export function auditReportingGuideline(
  input: ReportingAuditInput,
  overlay?: ReportingChecklistOverlayInput,
): ReportingAuditResult {
  const activeVersion = typeof overlay?.policyVersion === 'string' && overlay.policyVersion.trim()
    ? overlay.policyVersion.trim()
    : checklistsData.policyVersion;
  const activeGuidelines = overlay?.guidelines && typeof overlay.guidelines === 'object'
    ? { ...checklistsData.guidelines, ...overlay.guidelines }
    : checklistsData.guidelines;
  const def = activeGuidelines[input.guideline];
  if (!def) throw new Error(`不支持的医学报告规范：${input.guideline}`);
  const lower = String(input.text ?? '').toLowerCase();
  if (!lower.trim()) throw new Error('报告规范核查需要非空论文正文或摘要文本');

  let totalWeight = 0;
  let earnedWeight = 0;
  const items: ReportingAuditItemResult[] = def.items.map((item) => {
    totalWeight += item.weight;
    const hit = item.keywords.find((kw) => lower.includes(kw.toLowerCase())) ?? null;
    if (hit) earnedWeight += item.weight;
    return {
      id: item.id,
      section: item.section,
      label: item.label,
      weight: item.weight,
      status: hit ? 'reported' : 'missing',
      matchedKeyword: hit,
    };
  });

  const weightedScorePct = totalWeight > 0 ? Math.round((earnedWeight / totalWeight) * 100) : 0;
  const readinessGrade: ReportingAuditResult['readinessGrade'] =
    weightedScorePct >= 85 ? 'A' : weightedScorePct >= 70 ? 'B' : weightedScorePct >= 50 ? 'C' : 'D';
  const reportedCount = items.filter((i) => i.status === 'reported').length;
  const missingCriticalLabels = items.filter((i) => i.status === 'missing' && i.weight >= 3).map((i) => `${i.id}: ${i.label}`);

  const reportMarkdown = [
    `### ${def.label} 报告规范自动核查${input.paperTitle ? `：《${input.paperTitle}》` : ''}`,
    '',
    `- **规则库**：${checklistsData.ruleSetId} v${activeVersion}`,
    `- **加权完整度**：${weightedScorePct}%（评级 **${readinessGrade}**，命中 ${reportedCount}/${items.length} 项）`,
    ...(missingCriticalLabels.length ? [`- **高权重缺失项**：${missingCriticalLabels.join('；')}`] : ['- 未检出高权重关键条目缺失。']),
    '',
    '| 条目 | 章节 | 核查内容 | 权重 | 状态 | 命中线索 |',
    '|------|------|----------|-----:|------|----------|',
    ...items.map((i) => `| ${i.id} | ${i.section} | ${i.label} | ${i.weight} | ${i.status === 'reported' ? '已报告' : '缺失'} | ${i.matchedKeyword ?? '-'} |`),
  ].join('\n');

  return {
    schemaVersion: 1,
    policyRuleSetId: checklistsData.ruleSetId,
    policyVersion: activeVersion,
    guideline: input.guideline,
    guidelineLabel: def.label,
    paperTitle: String(input.paperTitle ?? '').trim() || '未命名文献',
    weightedScorePct,
    readinessGrade,
    reportedCount,
    totalCount: items.length,
    items,
    missingCriticalLabels,
    reportMarkdown,
  };
}
