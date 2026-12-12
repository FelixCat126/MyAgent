import type { CaseLawDocument, CaseLawMatch, CaseLawScoreBreakdown, CaseResearchProfile, ExcludedCase } from './types';
import { conceptsOf, transactionGroup } from './caseProfile';
import { buildArgumentMatrix } from './argumentMatrix';
import type { LegalMatterContext } from '../legalIntake/types';

const DOCUMENT_FREQUENCY = new Map<string, number>();
let documentCount = 0;

function terms(text: string): string[] {
  const output = new Set<string>();
  const compact = text.replace(/\s+/g, '');
  for (const concept of conceptsOf(text)) output.add(concept);
  for (const token of compact.match(/[a-zA-Z][a-zA-Z0-9_.-]{1,}|\d+(?:\.\d+)?/g) ?? []) output.add(token.toLowerCase());
  for (let index = 0; index < compact.length - 1; index += 1) {
    const pair = compact.slice(index, index + 2);
    if (/^[一-龥]{2}$/.test(pair)) output.add(pair);
  }
  return [...output];
}

function bm25(profile: CaseResearchProfile, document: CaseLawDocument, corpus: CaseLawDocument[]): number {
  const queryTerms = new Set(terms([...profile.issues, ...profile.facts, ...profile.concepts].join(' ')));
  const documentTerms = terms(document.fullText);
  if (!queryTerms.size || !documentTerms.length) return 0;
  const frequencies = new Map<string, number>();
  for (const term of documentTerms) frequencies.set(term, (frequencies.get(term) ?? 0) + 1);
  const averageLength = corpus.reduce((sum, item) => sum + terms(item.fullText).length, 0) / Math.max(1, corpus.length);
  documentCount = corpus.length;
  DOCUMENT_FREQUENCY.clear();
  for (const item of corpus) for (const term of new Set(terms(item.fullText))) DOCUMENT_FREQUENCY.set(term, (DOCUMENT_FREQUENCY.get(term) ?? 0) + 1);
  const k1 = 1.5;
  const b = 0.75;
  let raw = 0;
  for (const term of queryTerms) {
    const frequency = frequencies.get(term) ?? 0;
    if (!frequency) continue;
    const df = DOCUMENT_FREQUENCY.get(term) ?? 0;
    const idf = Math.log(1 + (documentCount - df + 0.5) / (df + 0.5));
    raw += idf * (frequency * (k1 + 1)) / (frequency + k1 * (1 - b + b * documentTerms.length / Math.max(1, averageLength)));
  }
  return Math.min(1, raw / Math.max(1, queryTerms.size * 1.8));
}

function overlap(left: string[], right: string[]): string[] {
  const rightSet = new Set(right);
  return left.filter((item) => rightSet.has(item));
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

export function scoreCaseLaw(profile: CaseResearchProfile, document: CaseLawDocument, corpus: CaseLawDocument[]): CaseLawMatch {
  const sharedConcepts = overlap(profile.concepts, document.concepts);
  const sharedIssues = overlap(profile.concepts, document.issues);
  const sharedAuthorities = profile.authorities.filter((authority) => {
    const article = authority.match(/第[一二三四五六七八九十百千零〇]+条$/)?.[0];
    return article ? document.fullText.includes(article) : false;
  });
  const profileGroup = transactionGroup(profile);
  const transactionConflict = profileGroup !== 'unknown' && document.transactionType !== 'unknown' && profileGroup !== document.transactionType;
  const causeScore = profile.causeOfAction === document.causeOfAction ? 20 : document.causeOfAction === 'unknown' ? 4 : 0;
  const issueScore = Math.min(25, sharedIssues.length * 8 + sharedConcepts.filter((concept) => ['quality', 'acceptance', 'quality-objection', 'termination', 'payment', 'damages'].includes(concept)).length * 3);
  const factScore = Math.min(20, sharedConcepts.length * 3);
  const authorityScore = Math.min(10, sharedAuthorities.length * 5);
  const transactionScore = transactionConflict ? 0 : profileGroup === document.transactionType && profileGroup !== 'unknown' ? 10 : 3;
  const lexical = bm25(profile, document, corpus) * 15;
  const penalty = transactionConflict ? 45 : 0;
  const score: CaseLawScoreBreakdown = {
    lexical: round(lexical), cause: causeScore, issues: issueScore, facts: factScore, authorities: authorityScore, transaction: transactionScore, penalty,
    total: round(Math.max(0, lexical + causeScore + issueScore + factScore + authorityScore + transactionScore - penalty)),
  };
  const caseOnly = document.concepts.filter((concept) => !profile.concepts.includes(concept) && !['quality', 'acceptance', 'payment', 'invoice', 'damages'].includes(concept));
  const unknownFacts = caseOnly.slice(0, 6).map((concept) => `本案材料未显示案例中的“${concept}”事实，不能据此认定与本案相同`);
  const materialDifferences = transactionConflict ? [`交易结构不同：本案为${profileGroup}，案例为${document.transactionType}`] : [];
  const excerpts = (['headnotes', 'facts', 'reasoning'] as const).flatMap((section) =>
    document.sections[section]
      .filter((text) => sharedConcepts.some((concept) => text.includes(concept) || conceptsOf(text).some((item) => sharedConcepts.includes(item))))
      .slice(0, 2)
      .map((text) => ({ section, text, concepts: sharedConcepts.filter((concept) => text.includes(concept) || conceptsOf(text).includes(concept)) })),
  ).slice(0, 5);
  const ruleCandidates = document.sections.headnotes.slice(0, 3);
  const cautions = [
    '案例相似性仅用于律师检索，不等于当前案件必然获得相同裁判结果。',
    ...(document.concepts.includes('international-sale') ? ['该案涉及国际货物买卖及 CISG/法律适用问题，不能直接替代国内设备买卖规则分析。'] : []),
    ...(document.concepts.includes('consumer-vehicle') ? ['该案涉及生活消费购车和消费者权益保护，不能直接套用于一般商事设备采购。'] : []),
    ...(document.concepts.includes('historical-law') ? ['案例包含历史时期法律文本及裁判规则，引用前必须核对现行法律和司法解释。'] : []),
    ...unknownFacts,
    ...materialDifferences,
    ...(document.kind === 'guiding' ? [] : ['该材料不属于最高人民法院指导案例，不得按指导案例效力引用。']),
  ];
  return { case: document, score, sharedConcepts, unknownFacts, materialDifferences, excerpts, ruleCandidates, cautions };
}

export function searchCaseLaw(profile: CaseResearchProfile, cases: CaseLawDocument[], libraryVersion: string, searchedAt = Date.now(), matter?: LegalMatterContext) {
  const verified = cases.filter((item) => item.sourceVerified && item.fullText.trim());
  const matches = verified.map((item) => scoreCaseLaw(profile, item, verified));
  const guidingCases = matches.filter((match) => match.case.kind === 'guiding' && match.score.total >= 60 && !match.materialDifferences.length).sort((a, b) => b.score.total - a.score.total).slice(0, 5);
  const extendedCases = matches.filter((match) => match.case.kind !== 'guiding' && match.score.total >= 60 && !match.materialDifferences.length).sort((a, b) => b.score.total - a.score.total).slice(0, 5);
  const included = new Set([...guidingCases, ...extendedCases].map((match) => match.case.id));
  const excluded: ExcludedCase[] = matches.filter((match) => !included.has(match.case.id)).sort((a, b) => b.score.total - a.score.total).slice(0, 5).map((match) => ({
    case: match.case,
    score: match.score.total,
    reason: match.materialDifferences.length ? match.materialDifferences.join('；') : match.score.total < 60 ? '结构相关性分数未达到纳入阈值，不作为相似案例推荐' : '已有相关性更高的同类型候选',
  }));
  const warnings = [
    ...(cases.some((item) => !item.sourceVerified) ? ['部分案例未完成官方正文核验，已排除在正式结果之外。'] : []),
    ...(guidingCases.length ? [] : ['未找到达到阈值的最高人民法院指导案例；不会用其他案例冒充指导案例。']),
    ...(extendedCases.length ? ['扩展结果与指导案例分开展示，其案例类型和效力不得混同。'] : ['未找到达到阈值的公报、典型案例或其他裁判文书。']),
  ];
  return { profile, libraryVersion, searchedAt, guidingCases, extendedCases, excluded, warnings, argumentMatrix: buildArgumentMatrix(matter, matches) };
}
