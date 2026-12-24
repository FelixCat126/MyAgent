import { extractTechnicalTokens } from './textTokens';

export interface PriorArtDocInput {
  docId: string;
  title: string;
  source?: string; // e.g. 'OpenAlex' | 'EuropePMC' | 'CNIPA' | 'user'
  publicationDate?: string;
  abstractOrExcerpt: string;
  field?: string;
  teachingAwayNote?: string;
}

export interface PriorArtChartInput {
  applicationTitle: string;
  filingType?: 'invention' | 'utility-model';
  claimFeatures: Array<{ id: string; text: string; essential?: boolean; designAroundNote?: string }>;
  priorArtDocs: PriorArtDocInput[];
}

export interface PriorArtChartCell {
  docId: string;
  disclosure: 'full' | 'partial' | 'none';
  overlapRatio: number;
  matchedTerms: string[];
}

export interface PriorArtChartRow {
  featureId: string;
  featureText: string;
  essential: boolean;
  cells: PriorArtChartCell[];
  novelAgainstAll: boolean;
  designAroundHint: string;
}

export interface PriorArtChartResult {
  schemaVersion: 1;
  applicationTitle: string;
  filingType: 'invention' | 'utility-model';
  docRanking: Array<{ docId: string; title: string; source: string; fullHits: number; partialHits: number; coverageScore: number }>;
  closestPriorArtDocId: string | null;
  noveltyRisk: 'low' | 'medium' | 'high';
  distinguishingFeatureIds: string[];
  rows: PriorArtChartRow[];
  combinationWarnings: string[];
  designAroundMatrix: Array<{ featureId: string; priority: 'high' | 'medium' | 'low'; recommendation: string }>;
  reportMarkdown: string;
  disclaimer: string;
}

const CHART_DISCLAIMER = '本逐特征现有技术对照表基于输入文献摘录与词元覆盖率进行确定性比对，仅供专利代理师与研发人员进行可专利性预审及规避设计参考，不构成国知局官方审查结论或法律意见。';

/**
 * Element-by-element CNIPA-style claim-to-prior-art feature matrix builder.
 * Pairs directly with live OpenAlex / EuropePMC prior-art retrieval or user docs.
 */
export function buildPriorArtFeatureChart(input: PriorArtChartInput): PriorArtChartResult {
  if (!input.claimFeatures?.length) throw new Error('逐特征对比表至少需要 1 项权利要求技术特征');
  if (!input.priorArtDocs?.length) throw new Error('逐特征对比表至少需要 1 篇对比文件');

  const docTokens = input.priorArtDocs.map((doc) => ({
    doc,
    tokens: new Set(extractTechnicalTokens(`${doc.title} ${doc.abstractOrExcerpt}`)),
    lowerText: `${doc.title} ${doc.abstractOrExcerpt}`.toLowerCase(),
  }));

  const rows: PriorArtChartRow[] = input.claimFeatures.map((feat) => {
    const fTokens = Array.from(new Set(extractTechnicalTokens(feat.text)));
    const cells: PriorArtChartCell[] = docTokens.map(({ doc, tokens, lowerText }) => {
      if (fTokens.length === 0) {
        const direct = feat.text.trim().length >= 2 && lowerText.includes(feat.text.trim().toLowerCase());
        return { docId: doc.docId, disclosure: direct ? 'full' : 'none', overlapRatio: direct ? 1 : 0, matchedTerms: direct ? [feat.text.trim()] : [] };
      }
      const matched = fTokens.filter((tok) => tokens.has(tok) || lowerText.includes(tok.toLowerCase()));
      const ratio = Number((matched.length / fTokens.length).toFixed(3));
      const disclosure: PriorArtChartCell['disclosure'] = ratio >= 0.65 ? 'full' : ratio >= 0.25 ? 'partial' : 'none';
      return { docId: doc.docId, disclosure, overlapRatio: ratio, matchedTerms: matched };
    });
    const novelAgainstAll = cells.every((c) => c.disclosure === 'none');
    const designAroundHint = feat.designAroundNote?.trim()
      || (novelAgainstAll
        ? '当前对比文件未披露该特征，建议在权利要求1中强化其与协同效果的绑定关系。'
        : '已被现有技术部分或全部公开，建议下沉至限定范围/结构细节并补充未披露协同特征。');
    return {
      featureId: feat.id,
      featureText: feat.text,
      essential: feat.essential !== false,
      cells,
      novelAgainstAll,
      designAroundHint,
    };
  });

  const docRanking = input.priorArtDocs.map((doc) => {
    let fullHits = 0;
    let partialHits = 0;
    let scoreSum = 0;
    for (const row of rows) {
      const cell = row.cells.find((c) => c.docId === doc.docId)!;
      if (cell.disclosure === 'full') fullHits += 1;
      else if (cell.disclosure === 'partial') partialHits += 1;
      scoreSum += cell.overlapRatio;
    }
    return {
      docId: doc.docId,
      title: doc.title,
      source: doc.source || 'user',
      fullHits,
      partialHits,
      coverageScore: Number((scoreSum / rows.length).toFixed(3)),
    };
  }).sort((a, b) => b.coverageScore - a.coverageScore);

  const closest = docRanking[0] ?? null;
  const fullCoverBySingleDoc = closest && closest.fullHits === rows.length;
  const distinguishingFeatureIds = rows
    .filter((row) => !closest || row.cells.find((c) => c.docId === closest.docId)?.disclosure !== 'full')
    .map((row) => row.featureId);

  const noveltyRisk: PriorArtChartResult['noveltyRisk'] = fullCoverBySingleDoc
    ? 'high'
    : (closest && closest.coverageScore >= 0.6) ? 'medium' : 'low';

  const combinationWarnings: string[] = [];
  if (distinguishingFeatureIds.length > 0 && docRanking.length >= 2) {
    const coveredBySecondary = distinguishingFeatureIds.filter((fid) => {
      const row = rows.find((r) => r.featureId === fid)!;
      return row.cells.some((c) => c.docId !== closest?.docId && c.disclosure !== 'none');
    });
    if (coveredBySecondary.length === distinguishingFeatureIds.length) {
      combinationWarnings.push(`全部区别特征（${coveredBySecondary.join(', ')}）均在其他对比文件中出现线索，需重点论证缺乏“结合启示”或存在“反向教导”。`);
    }
  }
  for (const doc of input.priorArtDocs) {
    if (doc.teachingAwayNote?.trim()) {
      combinationWarnings.push(`反向教导线索（${doc.docId}）：${doc.teachingAwayNote.trim()}`);
    }
  }

  const designAroundMatrix = rows.map((r) => ({
    featureId: r.featureId,
    priority: r.novelAgainstAll ? 'low' : r.cells.some((c) => c.disclosure === 'full') ? 'high' : 'medium' as 'high' | 'medium' | 'low',
    recommendation: r.designAroundHint,
  }));

  const headerDocs = input.priorArtDocs.map((d) => d.docId).join(' | ');
  const sepDocs = input.priorArtDocs.map(() => '---').join(' | ');
  const reportMarkdown = [
    `## 现有技术逐特征对照表（Claim Chart）：${input.applicationTitle}`,
    '',
    `- **最接近现有技术**：${closest ? `${closest.docId}《${closest.title}》（综合覆盖率 ${(closest.coverageScore * 100).toFixed(1)}%）` : '无'}`,
    `- **新颖性风险**：${noveltyRisk.toUpperCase()} ｜ **区别技术特征**：${distinguishingFeatureIds.join(', ') || '无'}`,
    '',
    `| 特征ID | 权利要求技术特征 | ${headerDocs} | 新颖性 |`,
    `|--------|------------------| ${sepDocs} |--------|`,
    ...rows.map((r) => `| ${r.featureId} | ${r.featureText} | ${r.cells.map((c) => `${c.disclosure}(${Math.round(c.overlapRatio * 100)}%)`).join(' | ')} | ${r.novelAgainstAll ? '未披露' : '存在线索'} |`),
    ...(combinationWarnings.length ? ['', '### 创造性结合启示与反向教导提示', ...combinationWarnings.map((w) => `- ${w}`)] : []),
    '',
    `> ${CHART_DISCLAIMER}`,
  ].join('\n');

  return {
    schemaVersion: 1,
    applicationTitle: input.applicationTitle,
    filingType: input.filingType ?? 'invention',
    docRanking,
    closestPriorArtDocId: closest?.docId ?? null,
    noveltyRisk,
    distinguishingFeatureIds,
    rows,
    combinationWarnings,
    designAroundMatrix,
    reportMarkdown,
    disclaimer: CHART_DISCLAIMER,
  };
}
