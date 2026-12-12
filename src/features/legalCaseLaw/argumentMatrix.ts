import type { LegalMatterContext } from '../legalIntake/types';
import type { CaseLawMatch } from './types';
import { conceptsOf } from './caseProfile';

export interface ArgumentMatrixEntry {
  issueId: string;
  issue: string;
  elementId: string;
  element: string;
  position: string;
  status: 'supported-candidate' | 'distinguishable' | 'unresolved';
  supportingCaseIds: string[];
  distinguishingCaseIds: string[];
  evidenceIds: string[];
  unresolvedFacts: string[];
  ruleCandidates: string[];
}

export function buildArgumentMatrix(matter: LegalMatterContext | undefined, matches: CaseLawMatch[]): ArgumentMatrixEntry[] {
  if (!matter) return [];
  return matter.issues.flatMap((issue) => issue.paths.flatMap((path) => path.elements.map((element) => {
    const elementConcepts = conceptsOf(`${element.title}\n${element.rule}\n${element.factsToProve.join('\n')}`);
    const relevant = matches.filter((match) => {
      const shared = elementConcepts.filter((concept) => match.case.concepts.includes(concept));
      return shared.length > 0 || match.materialDifferences.length > 0;
    }).sort((a, b) => b.score.total - a.score.total);
    const supporting = relevant.filter((match) => !match.materialDifferences.length && match.score.total >= 40).slice(0, 3);
    const distinguishing = relevant.filter((match) => match.materialDifferences.length > 0).slice(0, 3);
    const unverifiedEvidence = matter.evidence.filter((item) => element.requiredEvidenceIds.includes(item.id) && item.status !== 'verified').map((item) => item.id);
    return {
      issueId: issue.id,
      issue: issue.question,
      elementId: element.id,
      element: element.title,
      position: path.position,
      status: distinguishing.length ? 'distinguishable' : supporting.length ? 'supported-candidate' : 'unresolved',
      supportingCaseIds: supporting.map((match) => match.case.id),
      distinguishingCaseIds: distinguishing.map((match) => match.case.id),
      evidenceIds: [...element.requiredEvidenceIds],
      unresolvedFacts: [
        ...unverifiedEvidence.map((id) => `${id} 尚未完成人工复核`),
        ...(element.counterEvidenceIds ?? []).map((id) => `${id} 可能构成相反证据，需正面分析`),
      ],
      ruleCandidates: supporting[0]?.ruleCandidates.slice(0, 2) ?? [],
    };
  })));
}

export function argumentMatrixMarkdown(entries: ArgumentMatrixEntry[]): string[] {
  if (!entries.length) return [];
  return ['## 诉辩对照矩阵', '', '> 本矩阵只用于定位支持和可区分材料，不自动认定要件成立或裁判结果。', ...entries.flatMap((entry) => [
    `### ${entry.issue} / ${entry.element}`, '',
    `- 处理状态：${entry.status === 'supported-candidate' ? '存在支持性候选规则' : entry.status === 'distinguishable' ? '存在需要区分的案例' : '要件与案例关联不足'}`,
    `- 支持候选：${entry.supportingCaseIds.join('、') || '无'}`,
    `- 可区分候选：${entry.distinguishingCaseIds.join('、') || '无'}`,
    `- 关联证据：${entry.evidenceIds.join('、') || '无'}`,
    `- 未决事项：${entry.unresolvedFacts.join('；') || '无'}`,
    ...entry.ruleCandidates.map((rule) => `> ${rule}`),
  ])];
}
