import { plainMarkdownToDocxBuffer } from '../../../electron/utils/markdownExport';
import type { CaseLawMatch, CaseLawSearchResult } from './types';
import { argumentMatrixMarkdown } from './argumentMatrix';

function kindLabel(kind: CaseLawMatch['case']['kind']): string {
  return kind === 'guiding' ? '最高人民法院指导案例' : kind === 'gazette' ? '最高人民法院公报案例' : kind === 'typical' ? '典型案例' : '其他裁判文书';
}

function matchMarkdown(match: CaseLawMatch): string[] {
  const { case: item, score } = match;
  return [
    `### ${item.caseNumber ? `${item.caseNumber}：` : ''}${item.title}`, '',
    `- 案例类型：${kindLabel(item.kind)}`,
    `- 案由：${item.causeOfAction}`,
    `- 法院：${item.court}`,
    `- 官方来源：${item.officialUrl}`,
    `- 正文 SHA-256：${item.contentHash}`,
    `- 相关性评分：${score.total}（词法 ${score.lexical}；案由 ${score.cause}；争点 ${score.issues}；事实 ${score.facts}；法条 ${score.authorities}；交易结构 ${score.transaction}；扣减 ${score.penalty}）`,
    '', '#### 相同或相近要素', `- ${match.sharedConcepts.join('、') || '未形成足够明确的共同要素'}`,
    '', '#### 裁判规则候选原文', ...match.ruleCandidates.map((rule) => `> ${rule}`),
    '', '#### 匹配原文', ...match.excerpts.map((excerpt) => `> [${excerpt.section}] ${excerpt.text}`),
    '', '#### 未查明事实与边界', ...[...match.unknownFacts, ...match.materialDifferences, ...match.cautions].map((caution) => `- ${caution}`),
  ];
}

export function caseLawReportMarkdown(result: CaseLawSearchResult): string {
  const { profile } = result;
  return [
    '# 类案检索与裁判规则核查报告', '',
    `> 本报告由本地规则排序生成，只用于律师检索与复核，不预测裁判结果，不构成法律意见。`, '',
    '## 检索画像', '',
    `- 案由：${profile.causeOfAction}`,
    `- 交易结构：${profile.transactionType}`,
    `- 争议焦点：${profile.issues.join('；') || '未识别'}`,
    `- 法律概念：${profile.concepts.join('、')}`,
    `- 已列法条：${profile.authorities.join('；') || '未提供'}`,
    `- 案件指纹：${profile.fingerprint}`,
    `- 案例库版本：${result.libraryVersion}`,
    `- 检索时间：${new Date(result.searchedAt).toISOString()}`,
    '', ...argumentMatrixMarkdown(result.argumentMatrix),
    '', '## 最高人民法院指导案例',
    ...(result.guidingCases.length ? result.guidingCases.flatMap(matchMarkdown) : ['未达到纳入阈值的指导案例。']),
    '', '## 公报、典型案例及其他裁判文书（扩展结果）',
    ...(result.extendedCases.length ? result.extendedCases.flatMap(matchMarkdown) : ['未达到纳入阈值的扩展案例。']),
    '', '## 候选排除与不得混同说明',
    ...result.excluded.map((item) => `- ${item.case.title}：${item.reason}（相关性分数 ${item.score}）`),
    ...result.warnings.map((warning) => `- ${warning}`),
    '- 扩展案例不得冒充最高人民法院指导案例；相似事实不等于相同裁判结果，裁判规则仍须结合本案证据、诉辩主张和现行法律复核。',
  ].join('\n');
}

export async function caseLawReportDocxBuffer(result: CaseLawSearchResult): Promise<Uint8Array> {
  return plainMarkdownToDocxBuffer(caseLawReportMarkdown(result));
}
