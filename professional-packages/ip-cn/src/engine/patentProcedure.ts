import { buildPatentAmendmentVersions, fingerprintPatentResponse } from './amendmentVersions';
import { ipEvidenceDateBounds } from './evidenceTimeline';
import { fingerprintReviewSubject, fingerprintSourceInput } from './fingerprint';
import { segmentPatentClaim } from './patentClaims';
import type {
  IpQaIssue,
  IpSourceRef,
  PatentAmendmentVersionResult,
  PatentClaimCombinationInput,
  PatentClaimCombinationResult,
  PatentClaimConstructionResult,
  PatentCurrentQaIssue,
  PatentDeadlineResult,
  PatentEvidenceItem,
  PatentEvidenceResult,
  PatentFeatureContentMappingResult,
  PatentIssueMappingResult,
  PatentProcedureInput,
  PatentProcedureResult,
  PatentPublicationDateRelation,
  PatentReviewDecision,
  PatentReviewItem,
  PatentReviewSummary,
  PatentSourceIdentity,
  PatentSourceLocator,
  PatentClaimChartInput,
  PatentClaimChartResult,
  PatentCurrentResponseDelivery,
  PatentResponseDeliveryReceipt,
  PatentSubsequentNoticeRecord,
  PatentSubsequentNoticeResult,
} from './types';

interface RawQaIssue extends IpQaIssue {
  resolution: 'acknowledge' | 'revise';
}

interface DateBounds {
  start?: number;
  end?: number;
}

const SHA256 = /^[a-f0-9]{64}$/i;

function unique<T>(values: readonly T[]): T[] {
  return [...new Set(values)];
}

function rawIssue(
  target: RawQaIssue[],
  id: string,
  code: string,
  severity: IpQaIssue['severity'],
  message: string,
  relatedIds: readonly string[] = [],
  resolution: 'acknowledge' | 'revise' = severity === 'error' ? 'revise' : 'acknowledge',
  sourceIds: readonly string[] = [],
): void {
  if (target.some((issue) => issue.id === id)) return;
  target.push({
    id, code, severity, message, resolution,
    ...(relatedIds.length ? { relatedIds: [...relatedIds] } : {}),
    ...(sourceIds.length ? { sourceIds: [...sourceIds] } : {}),
  });
}

function sourceRegistry(input: PatentClaimChartInput): Map<string, IpSourceRef[]> {
  const registry = new Map<string, IpSourceRef[]>();
  for (const source of [...input.claims.map((claim) => claim.source), ...input.materials.map((material) => material.source)]) {
    const entries = registry.get(source.id) ?? [];
    if (!entries.some((candidate) => candidate === source)) entries.push(source);
    registry.set(source.id, entries);
  }
  return registry;
}

function identityFromSource(source: IpSourceRef, locator?: PatentSourceLocator): PatentSourceIdentity | undefined {
  if (!SHA256.test(source.sha256 ?? '')) return undefined;
  const actualLocator = locator?.locator ?? source.locator ?? '';
  if (!actualLocator.trim()) return undefined;
  return {
    sourceId: source.id,
    locator: actualLocator,
    ...(locator?.excerpt !== undefined || source.excerpt !== undefined ? { excerpt: locator?.excerpt ?? source.excerpt } : {}),
    sha256: source.sha256!.toLowerCase(),
    source: {
      ...source,
      locator: actualLocator,
      ...(locator?.excerpt !== undefined ? { excerpt: locator.excerpt } : {}),
      sha256: source.sha256!.toLowerCase(),
    },
  };
}

function resolveSources(
  refs: readonly PatentSourceLocator[] | undefined,
  ownerId: string,
  registry: ReadonlyMap<string, IpSourceRef[]>,
  rawIssues: RawQaIssue[],
): PatentSourceIdentity[] {
  const output: PatentSourceIdentity[] = [];
  for (const [index, ref] of (refs ?? []).entries()) {
    const sourceId = typeof ref?.sourceId === 'string' ? ref.sourceId.trim() : '';
    const locator = typeof ref?.locator === 'string' ? ref.locator.trim() : '';
    if (!sourceId || !locator) {
      rawIssue(rawIssues, `procedure:${ownerId}:source-ref:${index}`, 'SOURCE_ID_AND_LOCATOR_REQUIRED', 'error',
        '证据/意见来源必须同时包含 sourceId 和可人工核对的 locator。', [ownerId], 'revise');
      continue;
    }
    const candidates = registry.get(sourceId) ?? [];
    if (!candidates.length) {
      rawIssue(rawIssues, `procedure:${ownerId}:source-not-frozen:${sourceId}:${index}`, 'SOURCE_NOT_FROZEN', 'error',
        'sourceId 未绑定本核查中由宿主冻结的权利要求或对照材料来源。', [ownerId, sourceId], 'revise', [sourceId]);
      continue;
    }
    const hashes = unique(candidates.map((source) => source.sha256?.toLowerCase() ?? ''));
    if (hashes.length !== 1 || !SHA256.test(hashes[0])) {
      rawIssue(rawIssues, `procedure:${ownerId}:source-hash:${sourceId}:${index}`, 'FROZEN_SOURCE_SHA256_REQUIRED', 'error',
        '来源必须解析到唯一、真实冻结的 SHA-256；不接受计划值、空值或冲突哈希。', [ownerId, sourceId], 'revise', [sourceId]);
      continue;
    }
    const identity = identityFromSource(candidates[0], ref);
    if (!identity) {
      rawIssue(rawIssues, `procedure:${ownerId}:source-identity:${sourceId}:${index}`, 'SOURCE_IDENTITY_REQUIRED', 'error',
        '无法形成 sourceId + locator + 冻结 SHA-256 的完整来源身份。', [ownerId, sourceId], 'revise', [sourceId]);
      continue;
    }
    if (!output.some((candidate) => candidate.sourceId === identity.sourceId
      && candidate.locator === identity.locator && candidate.sha256 === identity.sha256)) output.push(identity);
  }
  return output;
}

function sourcesFullyResolved(
  refs: readonly PatentSourceLocator[] | undefined,
  resolved: readonly PatentSourceIdentity[],
): boolean {
  return Boolean(refs?.length) && refs!.every((ref) => {
    const sourceId = typeof ref?.sourceId === 'string' ? ref.sourceId.trim() : '';
    const locator = typeof ref?.locator === 'string' ? ref.locator.trim() : '';
    return Boolean(sourceId && locator) && resolved.some((identity) =>
      identity.sourceId === sourceId && identity.locator.trim() === locator && SHA256.test(identity.sha256));
  });
}

function restorationGrantedQaId(deadlineId: string): string {
  return `procedure:${deadlineId}:restoration-granted`;
}

function definitelyInverted(
  earlier: { start?: number },
  later: { end?: number },
): boolean {
  return earlier.start !== undefined && later.end !== undefined && earlier.start > later.end;
}

/** Structural/evidentiary eligibility only; this is not a statutory restoration decision. */
function restorationGrantEvidenceComplete(deadline: PatentDeadlineResult): boolean {
  const restoration = deadline.restoration;
  if (deadline.status !== 'missed' || restoration?.outcome !== 'granted'
    || !deadline.resolvedDueAt.orderable
    || !sourcesFullyResolved(deadline.sourceRefs, deadline.resolvedSources)
    || !sourcesFullyResolved(restoration.sourceRefs, restoration.resolvedSources)
    || !restoration.resolvedRequestedAt.orderable || !restoration.resolvedOutcomeAt.orderable) return false;
  const requestedAt = ipEvidenceDateBounds(restoration.requestedAt);
  const requestDueAt = ipEvidenceDateBounds(restoration.requestDueAt);
  const outcomeAt = ipEvidenceDateBounds(restoration.outcomeAt);
  if (restoration.requestDueAt !== undefined && !requestDueAt.resolved.orderable) return false;
  return !definitelyInverted(requestedAt, requestDueAt) && !definitelyInverted(requestedAt, outcomeAt);
}

function mergeCombination(
  combination: PatentClaimCombinationInput,
  input: PatentClaimChartInput,
  rawIssues: RawQaIssue[],
): PatentClaimCombinationResult {
  const features: PatentClaimCombinationResult['features'][number][] = [];
  const missingClaimIds: string[] = [];
  const cyclicClaimIds: string[] = [];
  const visited = new Set<string>();
  const visiting = new Set<string>();
  const claimById = new Map(input.claims.map((claim) => [claim.id, claim] as const));

  const visit = (claimId: string, path: readonly string[]): void => {
    if (visited.has(claimId)) return;
    const claim = claimById.get(claimId);
    if (!claim || claim.patentId !== input.patentId) {
      if (!missingClaimIds.includes(claimId)) missingClaimIds.push(claimId);
      return;
    }
    if (visiting.has(claimId)) {
      if (!cyclicClaimIds.includes(claimId)) cyclicClaimIds.push(claimId);
      return;
    }
    visiting.add(claimId);
    for (const number of claim.references ?? []) {
      const targets = input.claims.filter((candidate) => candidate.patentId === claim.patentId && candidate.claimNumber === number);
      if (!targets.length) {
        rawIssue(rawIssues, `procedure:${combination.id}:${claim.id}:missing-reference:${number}`, 'CITED_CLAIM_REFERENCE_NOT_FOUND', 'error',
          '引用权利要求编号无法在同一专利内解析，未补齐或猜测其技术特征。', [combination.id, claim.id, number], 'revise');
      }
      for (const target of targets) visit(target.id, [...path, claim.id]);
    }
    visiting.delete(claimId);
    visited.add(claimId);
    for (const element of segmentPatentClaim(claim).candidates) {
      features.push({
        id: `${combination.id}:${element.id}`,
        sourceElementId: element.id,
        claimId: claim.id,
        claimNumber: claim.claimNumber,
        text: element.text,
        start: element.start,
        end: element.end,
        dependencyPath: [...path, claim.id],
        source: claim.source,
      });
    }
  };

  for (const claimId of combination.citedClaimIds ?? []) visit(claimId, []);
  if (!combination.citedClaimIds?.length) {
    rawIssue(rawIssues, `procedure:${combination.id}:claims-empty`, 'CITED_CLAIMS_REQUIRED', 'error',
      '特征组合必须显式列出一项或多项引用权利要求。', [combination.id], 'revise');
  }
  for (const claimId of missingClaimIds) {
    rawIssue(rawIssues, `procedure:${combination.id}:missing-claim:${claimId}`, 'CITED_CLAIM_NOT_FOUND', 'error',
      '组合引用的权利要求 ID 不存在或不属于当前专利。', [combination.id, claimId], 'revise');
  }
  for (const claimId of cyclicClaimIds) {
    rawIssue(rawIssues, `procedure:${combination.id}:cycle:${claimId}`, 'CITED_CLAIM_CYCLE', 'error',
      '权利要求引用存在循环；已保留可确定分段但不推断循环内容。', [combination.id, claimId], 'revise');
  }
  return { ...combination, citedClaimIds: [...(combination.citedClaimIds ?? [])], features, missingClaimIds, cyclicClaimIds };
}

function dateRelation(
  evidence: DateBounds,
  reference: DateBounds,
  evidenceKind: string,
  referenceKind: string,
): PatentPublicationDateRelation {
  if (evidence.start === undefined || evidence.end === undefined || reference.start === undefined || reference.end === undefined) return 'unknown';
  if (evidence.end < reference.start) return 'before';
  if (evidence.start > reference.end) return 'after';
  if (evidence.start === reference.start && evidence.end === reference.end && evidenceKind === 'day' && referenceKind === 'day') return 'same-day';
  return 'overlapping';
}

function currentDecision(
  history: readonly PatentReviewDecision[],
  targetType: 'qa' | 'analysis',
  targetId: string,
  revision: number,
  fingerprint: string,
): PatentReviewDecision | undefined {
  const matches = history.filter((decision) => decision.targetType === targetType && decision.targetId === targetId
    && decision.revision === revision && decision.fingerprint === fingerprint);
  if (matches.length > 1) throw new Error(`当前 fingerprint 存在重复复核决定：${targetId}`);
  const decision = matches[0];
  if (!decision) return undefined;
  if (!decision.reviewer?.trim() || !decision.reason?.trim() || !Number.isSafeInteger(decision.lineageRevision)) {
    throw new Error(`复核历史缺少 reviewer/reason/lineageRevision：${targetId}`);
  }
  return decision;
}

function qaStatus(decision: PatentReviewDecision | undefined): PatentCurrentQaIssue['status'] {
  if (decision?.decision === 'acknowledge') return 'acknowledged';
  if (decision?.decision === 'reject') return 'rejected';
  if (decision?.decision === 'revise-required') return 'revise-required';
  return 'pending';
}

function adoptionStatus(decision: PatentReviewDecision | undefined): PatentReviewItem['status'] {
  if (decision?.decision === 'adopt') return 'adopted';
  if (decision?.decision === 'not-adopt') return 'not-adopted';
  return 'pending';
}

function subjectSources(combinations: readonly PatentClaimCombinationResult[], combination: PatentClaimCombinationResult): PatentSourceIdentity[] {
  void combinations;
  return combination.features.map((feature) => identityFromSource(feature.source, {
    sourceId: feature.source.id,
    locator: feature.source.locator ?? `权利要求${feature.claimNumber} / ${feature.sourceElementId}`,
    excerpt: feature.text,
  })).filter((source): source is PatentSourceIdentity => source !== undefined)
    .filter((source, index, all) => all.findIndex((candidate) => candidate.sourceId === source.sourceId
      && candidate.locator === source.locator && candidate.sha256 === source.sha256) === index);
}

function summarize(
  revision: number,
  sourceFingerprint: string,
  qaIssues: readonly PatentCurrentQaIssue[],
  reviewItems: readonly PatentReviewItem[],
  evidence: readonly PatentEvidenceResult[],
  opinions: PatentProcedureResult['responseOpinions'],
  chart: PatentClaimChartResult,
  amendmentVersions: readonly PatentAmendmentVersionResult[],
  responseFingerprint: string,
  currentResponseDelivery: PatentCurrentResponseDelivery,
  proceduralDeadlines: readonly PatentDeadlineResult[],
): PatentReviewSummary {
  const pendingIssueCount = qaIssues.filter((issue) => issue.status === 'pending').length;
  const rejectedIssueCount = qaIssues.filter((issue) => issue.status === 'rejected').length;
  const reviseRequiredIssueCount = qaIssues.filter((issue) => issue.status === 'revise-required').length;
  const pendingAdoptionCount = reviewItems.filter((item) => item.status === 'pending').length;
  const blockers: string[] = [];
  if (pendingIssueCount) blockers.push('QA_PENDING');
  if (rejectedIssueCount) blockers.push('QA_REJECTED');
  if (reviseRequiredIssueCount) blockers.push('QA_REVISE_REQUIRED');
  if (pendingAdoptionCount) blockers.push('HUMAN_ADOPTION_PENDING');
  if (chart.rows.some((row) => row.review.status === 'pending')) blockers.push('CLAIM_ROW_REVIEW_PENDING');
  if (chart.rows.some((row) => row.review.status === 'rejected')) blockers.push('CLAIM_ROW_REVIEW_REJECTED');
  for (const item of evidence.filter((candidate) => candidate.decisive)) {
    const review = reviewItems.find((candidate) => candidate.id === `evidence:${item.id}`);
    if (item.availability.status !== 'available') blockers.push(`DECISIVE_EVIDENCE_UNAVAILABLE:${item.id}`);
    if (!review || review.status === 'pending') blockers.push(`DECISIVE_EVIDENCE_UNREVIEWED:${item.id}`);
    if (review?.status === 'not-adopted') blockers.push(`DECISIVE_EVIDENCE_NOT_ADOPTED:${item.id}`);
    if (!item.resolvedPublicationDate.orderable || item.relationToReferenceDate === 'unknown') {
      blockers.push(`DECISIVE_EVIDENCE_DATE_UNKNOWN:${item.id}`);
    }
  }
  if (!opinions.length || !opinions.some((opinion) => reviewItems.find((item) => item.id === `response-opinion:${opinion.id}`)?.status === 'adopted')) {
    blockers.push('ADOPTED_RESPONSE_OPINION_REQUIRED');
  }
  const adoptedVersionIds = unique(reviewItems
    .filter((item) => item.subjectType === 'amendment-version' && item.status === 'adopted')
    .map((item) => item.subjectId));
  if (amendmentVersions.length) {
    if (!adoptedVersionIds.length) blockers.push('ADOPTED_AMENDMENT_VERSION_REQUIRED');
    if (adoptedVersionIds.length > 1) blockers.push('MULTIPLE_ADOPTED_AMENDMENT_VERSIONS');
    for (const version of amendmentVersions.filter((candidate) => !candidate.valid)) {
      blockers.push(`AMENDMENT_VERSION_INVALID:${version.id}`);
    }
  }
  const unclosedResponseDeadlineIds = currentResponseDelivery.status === 'matched'
    ? proceduralDeadlines.filter((deadline) => deadline.responseClosureStatus === 'open').map((deadline) => deadline.id)
    : [];
  for (const deadlineId of unclosedResponseDeadlineIds) blockers.push(`RESPONSE_DEADLINE_UNCLOSED:${deadlineId}`);
  for (const deadline of proceduralDeadlines) {
    if (deadline.status !== 'missed') continue;
    const grantReview = qaIssues.find((issue) => issue.id === restorationGrantedQaId(deadline.id));
    if (!restorationGrantEvidenceComplete(deadline) || grantReview?.status !== 'acknowledged') {
      blockers.push(`RESTORATION_NOT_GRANTED:${deadline.id}`);
    }
  }
  return {
    revision,
    sourceFingerprint,
    pendingIssueCount,
    acknowledgedIssueCount: qaIssues.filter((issue) => issue.status === 'acknowledged').length,
    rejectedIssueCount,
    reviseRequiredIssueCount,
    pendingAdoptionCount,
    adoptedCount: reviewItems.filter((item) => item.status === 'adopted').length,
    notAdoptedCount: reviewItems.filter((item) => item.status === 'not-adopted').length,
    amendmentVersionCount: amendmentVersions.length,
    ...(amendmentVersions.length && adoptedVersionIds.length === 1 ? { adoptedAmendmentVersionId: adoptedVersionIds[0] } : {}),
    responseFingerprint,
    responseDeliveryStatus: currentResponseDelivery.status,
    ...(currentResponseDelivery.receiptId ? { responseDeliveryReceiptId: currentResponseDelivery.receiptId } : {}),
    unclosedResponseDeadlineIds,
    readyForFinalDelivery: blockers.length === 0,
    finalDeliveryBlockers: unique(blockers),
  };
}

/** Build the traceable attorney work-product lifecycle from original source/content input only. */
export function buildPatentProcedure(
  input: PatentClaimChartInput,
  chart: PatentClaimChartResult,
  contentRevision: number,
  decisionHistory: readonly PatentReviewDecision[] = [],
  responseDeliveries: readonly PatentResponseDeliveryReceipt[] = [],
  subsequentNoticeRecords: readonly PatentSubsequentNoticeRecord[] = [],
): PatentProcedureResult {
  const procedure = input.procedure as PatentProcedureInput;
  const rawIssues: RawQaIssue[] = [];
  const registry = sourceRegistry(input);
  const sourceFingerprint = fingerprintSourceInput(input);

  for (const issue of chart.issues) {
    rawIssues.push({ ...issue, resolution: issue.severity === 'error' ? 'revise' : 'acknowledge' });
  }
  for (const row of chart.rows.filter((candidate) => candidate.status === 'unlocated')) {
    rawIssue(rawIssues, `unlocated:${row.id}`, 'ELEMENT_UNLOCATED', 'info',
      '该候选要素未在此材料中定位；未定位不等于未具备该特征。', [row.element.id, row.materialId], 'acknowledge');
  }

  const combinationIds = new Set<string>();
  for (const combination of procedure.claimCombinations ?? []) {
    if (combinationIds.has(combination.id)) {
      rawIssue(rawIssues, `procedure:combination:duplicate:${combination.id}`, 'DUPLICATE_CLAIM_COMBINATION_ID', 'error',
        '权利要求特征组合 ID 重复；未自动合并同 ID 记录。', [combination.id], 'revise');
    }
    combinationIds.add(combination.id);
  }
  const claimCombinations = (procedure.claimCombinations ?? []).map((combination) => mergeCombination(combination, input, rawIssues));
  const combinationById = new Map(claimCombinations.map((combination) => [combination.id, combination] as const));
  const allFeatureIds = new Set(claimCombinations.flatMap((combination) => combination.features.flatMap((feature) => [feature.id, feature.sourceElementId])));

  const claimConstructions: PatentClaimConstructionResult[] = (procedure.claimConstructions ?? []).map((construction) => {
    const interpretations = (construction.interpretations ?? []).map((interpretation) => ({
      ...interpretation,
      sourceRefs: [...(interpretation.sourceRefs ?? [])],
      resolvedSources: resolveSources(interpretation.sourceRefs, `${construction.id}:${interpretation.side}`, registry, rawIssues),
    }));
    const competing = new Set(interpretations.map((interpretation) => interpretation.side)).size >= 2;
    if (!competing) {
      rawIssue(rawIssues, `procedure:${construction.id}:competing`, 'COMPETING_INTERPRETATIONS_REQUIRED', 'error',
        '权利要求解释必须并列保留至少两方来源解释；不得只留单方口径。', [construction.id], 'revise');
    }
    for (const featureId of construction.featureIds ?? []) {
      if (!allFeatureIds.has(featureId)) {
        rawIssue(rawIssues, `procedure:${construction.id}:feature:${featureId}`, 'CONSTRUCTION_FEATURE_NOT_FOUND', 'error',
          '权利要求解释关联的技术特征不在任何显式组合中。', [construction.id, featureId], 'revise');
      }
    }
    if (!interpretations.length || interpretations.some((interpretation) => !interpretation.text?.trim() || !interpretation.sourceRefs?.length)) {
      rawIssue(rawIssues, `procedure:${construction.id}:interpretation-content`, 'INTERPRETATION_SOURCE_REQUIRED', 'error',
        '每一方解释均需保留原文意见及至少一项 sourceRef/locator。', [construction.id], 'revise');
    }
    return { ...construction, featureIds: [...(construction.featureIds ?? [])], interpretations, competing };
  });
  const constructionIds = new Set(claimConstructions.map((construction) => construction.id));

  const reference = ipEvidenceDateBounds(procedure.referenceDate);
  const evidence: PatentEvidenceResult[] = (procedure.evidence ?? []).map((item: PatentEvidenceItem) => {
    const publication = ipEvidenceDateBounds(item.publicationDate);
    const relationToReferenceDate = dateRelation(publication, reference, publication.resolved.date.kind, reference.resolved.date.kind);
    const resolvedSources = resolveSources(item.sourceRefs, item.id, registry, rawIssues);
    if (!item.sourceRefs?.length) {
      rawIssue(rawIssues, `procedure:${item.id}:sources-empty`, 'EVIDENCE_SOURCE_REQUIRED', 'error',
        '证据及反证均必须保留 sourceRefs/locators；无来源内容不得作为可追溯证据。', [item.id], 'revise');
    }
    if (item.availability?.status !== 'available') {
      rawIssue(rawIssues, `procedure:${item.id}:availability`, 'EVIDENCE_NOT_AVAILABLE', item.decisive ? 'error' : 'warning',
        `证据可获得性为 ${item.availability?.status ?? 'unknown'}；原因：${item.availability?.reason || '未说明'}。`,
        [item.id], item.decisive ? 'revise' : 'acknowledge');
    }
    if (!publication.resolved.orderable) {
      rawIssue(rawIssues, `procedure:${item.id}:publication-unknown`, 'PUBLICATION_DATE_UNKNOWN', item.decisive ? 'error' : 'warning',
        '公开日期缺失、无效或精度/时区不足；unknown/pending 不得被自动补齐。', [item.id], item.decisive ? 'revise' : 'acknowledge');
    } else if (relationToReferenceDate === 'after') {
      rawIssue(rawIssues, `procedure:${item.id}:publication-after`, 'PUBLICATION_AFTER_REFERENCE_DATE', 'info',
        '公开日期晚于显式参考日期边界；仅记录日期关系，不形成任何法律结论。', [item.id], 'acknowledge');
    } else if (relationToReferenceDate === 'overlapping') {
      rawIssue(rawIssues, `procedure:${item.id}:publication-overlap`, 'PUBLICATION_DATE_OVERLAPS_REFERENCE', 'info',
        '公开日期精度范围与参考日期边界重叠，不能据此自动认定先后。', [item.id], 'acknowledge');
    }
    return {
      ...item,
      sourceRefs: [...(item.sourceRefs ?? [])],
      resolvedSources,
      resolvedPublicationDate: publication.resolved,
      relationToReferenceDate,
    };
  });
  const evidenceById = new Map(evidence.map((item) => [item.id, item] as const));

  const issues: PatentIssueMappingResult[] = (procedure.issues ?? []).map((issue) => {
    const combination = combinationById.get(issue.combinationId);
    if (!combination) {
      rawIssue(rawIssues, `procedure:${issue.id}:combination`, 'ISSUE_CLAIM_COMBINATION_NOT_FOUND', 'error',
        '争点必须关联一项明确的引用权利要求特征组合。', [issue.id, issue.combinationId], 'revise');
    }
    for (const constructionId of issue.constructionIds ?? []) {
      if (!constructionIds.has(constructionId)) {
        rawIssue(rawIssues, `procedure:${issue.id}:construction:${constructionId}`, 'ISSUE_CONSTRUCTION_NOT_FOUND', 'error',
          '争点关联的权利要求解释不存在。', [issue.id, constructionId], 'revise');
      }
    }
    const featureMappings: PatentFeatureContentMappingResult[] = (issue.featureMappings ?? []).map((mapping) => {
      const feature = combination?.features.find((candidate) => candidate.id === mapping.featureId || candidate.sourceElementId === mapping.featureId);
      if (!feature) {
        rawIssue(rawIssues, `procedure:${issue.id}:${mapping.id}:feature`, 'MAPPED_FEATURE_NOT_FOUND', 'error',
          '逐项内容映射未能绑定该争点组合中的技术特征。', [issue.id, mapping.id, mapping.featureId], 'revise');
      }
      if (!(mapping.evidenceIds?.length || mapping.counterEvidenceIds?.length)) {
        rawIssue(rawIssues, `procedure:${issue.id}:${mapping.id}:evidence`, 'MAPPING_EVIDENCE_REQUIRED', 'error',
          '每个特征/内容映射必须至少关联一项证据或反证。', [issue.id, mapping.id], 'revise');
      }
      for (const evidenceId of mapping.evidenceIds ?? []) {
        const linked = evidenceById.get(evidenceId);
        if (!linked || linked.side !== 'evidence') {
          rawIssue(rawIssues, `procedure:${issue.id}:${mapping.id}:evidence:${evidenceId}`, 'MAPPING_EVIDENCE_NOT_FOUND', 'error',
            '映射的证据 ID 不存在或证据/反证方向不匹配。', [issue.id, mapping.id, evidenceId], 'revise');
        }
      }
      for (const evidenceId of mapping.counterEvidenceIds ?? []) {
        const linked = evidenceById.get(evidenceId);
        if (!linked || linked.side !== 'counter-evidence') {
          rawIssue(rawIssues, `procedure:${issue.id}:${mapping.id}:counter:${evidenceId}`, 'MAPPING_COUNTER_EVIDENCE_NOT_FOUND', 'error',
            '映射的反证 ID 不存在或证据/反证方向不匹配。', [issue.id, mapping.id, evidenceId], 'revise');
        }
      }
      return {
        ...mapping,
        evidenceIds: [...(mapping.evidenceIds ?? [])],
        counterEvidenceIds: [...(mapping.counterEvidenceIds ?? [])],
        ...(feature ? { combinedFeatureId: feature.id, sourceElementId: feature.sourceElementId, featureText: feature.text } : {}),
      };
    });
    return { ...issue, constructionIds: [...(issue.constructionIds ?? [])], featureMappings };
  });
  const issueIds = new Set(issues.map((issue) => issue.id));

  const invalidityGrounds = (procedure.invalidityGrounds ?? []).map((ground) => ({
    ...ground,
    sourceRefs: [...(ground.sourceRefs ?? [])],
    resolvedSources: resolveSources(ground.sourceRefs, ground.id, registry, rawIssues),
  }));
  const amendments = (procedure.amendments ?? []).map((amendment) => ({
    ...amendment,
    basisClaimIds: [...(amendment.basisClaimIds ?? [])],
    sourceRefs: [...(amendment.sourceRefs ?? [])],
    resolvedSources: resolveSources(amendment.sourceRefs, amendment.id, registry, rawIssues),
  }));
  const amendmentIds = new Set(amendments.map((amendment) => amendment.id));
  const responseOpinions = (procedure.responseOpinions ?? []).map((opinion) => ({
    ...opinion,
    sourceRefs: [...(opinion.sourceRefs ?? [])],
    amendmentIds: [...(opinion.amendmentIds ?? [])],
    resolvedSources: resolveSources(opinion.sourceRefs, opinion.id, registry, rawIssues),
  }));

  if (procedure.mode === 'invalidity' && !invalidityGrounds.length) {
    rawIssue(rawIssues, 'procedure:invalidity-grounds-empty', 'INVALIDITY_GROUND_REQUIRED', 'error',
      '无效工作流必须记录至少一项人工提出的无效理由；引擎不自动创造理由。', [], 'revise');
  }
  if (!responseOpinions.length) {
    rawIssue(rawIssues, 'procedure:response-opinions-empty', 'RESPONSE_OPINION_REQUIRED', 'error',
      '正式答复前必须录入至少一项人工答复意见；引擎不自动代写法律结论。', [], 'revise');
  }
  for (const ground of invalidityGrounds) {
    if (!issueIds.has(ground.issueId) || !ground.statement?.trim() || !ground.sourceRefs?.length) {
      rawIssue(rawIssues, `procedure:${ground.id}:ground-link`, 'INVALIDITY_GROUND_TRACE_REQUIRED', 'error',
        '无效理由必须关联现有争点、保留人工陈述并附来源。', [ground.id, ground.issueId], 'revise');
    }
  }
  for (const opinion of responseOpinions) {
    if (!issueIds.has(opinion.issueId) || !opinion.text?.trim() || !opinion.sourceRefs?.length) {
      rawIssue(rawIssues, `procedure:${opinion.id}:opinion-link`, 'RESPONSE_OPINION_TRACE_REQUIRED', 'error',
        '答复意见必须关联现有争点、保留人工原文并附来源。', [opinion.id, opinion.issueId], 'revise');
    }
    for (const amendmentId of opinion.amendmentIds) {
      if (!amendmentIds.has(amendmentId)) {
        rawIssue(rawIssues, `procedure:${opinion.id}:amendment:${amendmentId}`, 'OPINION_AMENDMENT_NOT_FOUND', 'error',
          '答复意见关联的修改方案不存在。', [opinion.id, amendmentId], 'revise');
      }
    }
  }
  const claimIds = new Set(input.claims.map((claim) => claim.id));
  for (const amendment of amendments) {
    const missing = [amendment.claimId, ...amendment.basisClaimIds].filter((claimId) => !claimIds.has(claimId));
    if (missing.length || !amendment.amendedText?.trim() || !amendment.reason?.trim() || !amendment.sourceRefs?.length) {
      rawIssue(rawIssues, `procedure:${amendment.id}:amendment-trace`, 'AMENDMENT_TRACE_REQUIRED', 'error',
        '修改方案必须保留目标/依据权利要求、修改原文、人工理由和来源；不作可修改性法律结论。', [amendment.id, ...missing], 'revise');
    }
  }

  const amendmentBuild = buildPatentAmendmentVersions({
    patentId: input.patentId,
    originalClaims: input.claims,
    versions: procedure.amendmentVersions ?? [],
    responseOpinions,
    evidence,
    contentRevision,
    resolveSources: (refs, ownerId) => resolveSources(refs, ownerId, registry, rawIssues),
  });
  const amendmentVersions = amendmentBuild.versions;
  for (const issue of amendmentBuild.issues) {
    rawIssue(rawIssues, issue.id, issue.code, issue.severity, issue.message, issue.relatedIds ?? [],
      issue.severity === 'error' ? 'revise' : 'acknowledge', issue.sourceIds ?? []);
  }

  const baseProceduralDeadlines: PatentDeadlineResult[] = (procedure.proceduralDeadlines ?? []).map((deadline) => {
    const { restoration: restorationInput, ...deadlineWithoutRestoration } = deadline;
    const due = ipEvidenceDateBounds(deadline.dueAt);
    const resolvedSources = resolveSources(deadline.sourceRefs, deadline.id, registry, rawIssues);
    const restoration = restorationInput === undefined ? undefined : (() => {
      const requestedAt = ipEvidenceDateBounds(restorationInput.requestedAt);
      const requestDueAt = ipEvidenceDateBounds(restorationInput.requestDueAt);
      const outcomeAt = ipEvidenceDateBounds(restorationInput.outcomeAt);
      const sourceRefs = [...(restorationInput.sourceRefs ?? [])];
      const restorationSources = resolveSources(sourceRefs, `${deadline.id}:restoration`, registry, rawIssues);
      if (deadline.status !== 'missed') {
        rawIssue(rawIssues, `procedure:${deadline.id}:restoration-status`, 'RESTORATION_REQUIRES_MISSED_DEADLINE', 'error',
          '权利恢复记录只能附着于人工明确标记为 missed 的期限；不得借恢复配置改写其他期限状态。', [deadline.id], 'revise');
      }
      if (!['pending', 'granted', 'rejected'].includes(restorationInput.outcome)) {
        rawIssue(rawIssues, `procedure:${deadline.id}:restoration-outcome`, 'RESTORATION_OUTCOME_INVALID', 'error',
          '权利恢复 outcome 必须为人工记录的 pending、granted 或 rejected。', [deadline.id], 'revise');
      }
      if (!requestedAt.resolved.orderable) {
        rawIssue(rawIssues, `procedure:${deadline.id}:restoration-requested-at`, 'RESTORATION_REQUEST_DATE_REQUIRED', 'error',
          '恢复申请必须保留可排序的 requestedAt；缺失、无效或时区不足的日期不得补齐。', [deadline.id], 'revise');
      }
      if (restorationInput.requestDueAt !== undefined && !requestDueAt.resolved.orderable) {
        rawIssue(rawIssues, `procedure:${deadline.id}:restoration-request-due-at`, 'RESTORATION_REQUEST_DUE_DATE_INVALID', 'error',
          '人工提供的 requestDueAt 必须可排序；引擎不推定两个月或任何其他法定期限。', [deadline.id], 'revise');
      }
      if (restorationInput.outcome === 'granted' && !outcomeAt.resolved.orderable) {
        rawIssue(rawIssues, `procedure:${deadline.id}:restoration-outcome-at`, 'RESTORATION_OUTCOME_DATE_REQUIRED', 'error',
          'granted 恢复记录必须提供可排序的 outcomeAt；pending/rejected 不得被改写为已获准。', [deadline.id], 'revise');
      } else if (restorationInput.outcomeAt !== undefined && !outcomeAt.resolved.orderable) {
        rawIssue(rawIssues, `procedure:${deadline.id}:restoration-outcome-at-invalid`, 'RESTORATION_OUTCOME_DATE_INVALID', 'error',
          '人工提供的 outcomeAt 必须保留可排序日期及必要精度/时区。', [deadline.id], 'revise');
      }
      if (!sourceRefs.length) {
        rawIssue(rawIssues, `procedure:${deadline.id}:restoration-sources`, 'RESTORATION_SOURCE_REQUIRED', 'error',
          '恢复申请及结果必须至少绑定一项 sourceId + locator，并解析到本核查的真实冻结来源。', [deadline.id], 'revise');
      }
      if (definitelyInverted(requestedAt, requestDueAt)) {
        rawIssue(rawIssues, `procedure:${deadline.id}:restoration-request-order`, 'RESTORATION_DATE_ORDER_INVALID', 'error',
          'requestedAt 晚于人工提供的 requestDueAt，日期倒置；引擎不自行修正或推断期限。', [deadline.id], 'revise');
      }
      if (definitelyInverted(requestedAt, outcomeAt)) {
        rawIssue(rawIssues, `procedure:${deadline.id}:restoration-outcome-order`, 'RESTORATION_DATE_ORDER_INVALID', 'error',
          'outcomeAt 早于 requestedAt，恢复结果日期倒置；不得据此解除恢复阻断。', [deadline.id], 'revise');
      }
      return {
        ...restorationInput, sourceRefs, resolvedRequestedAt: requestedAt.resolved,
        resolvedRequestDueAt: requestDueAt.resolved, resolvedOutcomeAt: outcomeAt.resolved,
        resolvedSources: restorationSources,
      };
    })();
    const deadlineSourcesComplete = sourcesFullyResolved(deadline.sourceRefs, resolvedSources);
    if (!due.resolved.orderable || deadline.status === 'unknown' || !deadlineSourcesComplete) {
      rawIssue(rawIssues, `procedure:${deadline.id}:deadline`, 'PROCEDURAL_DEADLINE_UNRESOLVED', 'error',
        `程序期限需人工核对明确日期和完整冻结来源；当前状态 ${deadline.status}，不得由引擎读取时钟推断。`, [deadline.id], 'revise');
    } else if (deadline.status === 'missed') {
      rawIssue(rawIssues, `procedure:${deadline.id}:deadline`, 'PROCEDURAL_DEADLINE_MISSED', 'warning',
        '已按人工输入记录原期限 missed；这是需当前复核 acknowledge 的负面事实，不是引擎读取时钟作出的推断。',
        [deadline.id], 'acknowledge');
    }
    if (deadline.status === 'missed' && restoration?.outcome === 'granted') {
      rawIssue(rawIssues, restorationGrantedQaId(deadline.id), 'RESTORATION_GRANTED', 'warning',
        '人工记录恢复结果为 granted；必须核对当前日期、真实冻结来源并 acknowledge，且不代表官方受理或实体结果。',
        [deadline.id], 'acknowledge', unique(restoration.resolvedSources.map((source) => source.sourceId)));
    }
    return {
      ...deadlineWithoutRestoration, sourceRefs: [...(deadline.sourceRefs ?? [])],
      ...(restoration ? { restoration } : {}),
      resolvedDueAt: due.resolved, resolvedSources,
      responseClosureStatus: deadline.status === 'completed' ? 'completed' : 'open',
    };
  });

  const reviewSeeds: Array<Omit<PatentReviewItem, 'fingerprint' | 'revision' | 'status' | 'decision'> & { subject: unknown }> = [];
  for (const combination of claimCombinations) reviewSeeds.push({
    id: `claim-combination:${combination.id}`, subjectId: combination.id, subjectType: 'claim-combination',
    label: `引用权利要求特征组合 ${combination.id}`, sourceRefs: subjectSources(claimCombinations, combination), subject: combination,
  });
  for (const construction of claimConstructions) reviewSeeds.push({
    id: `claim-construction:${construction.id}`, subjectId: construction.id, subjectType: 'claim-construction',
    label: `双方权利要求解释 ${construction.term}`, sourceRefs: construction.interpretations.flatMap((item) => item.resolvedSources), subject: construction,
  });
  for (const issue of issues) reviewSeeds.push({
    id: `issue-mapping:${issue.id}`, subjectId: issue.id, subjectType: 'issue-mapping', label: `争点逐项映射 ${issue.title}`,
    sourceRefs: issue.featureMappings.flatMap((mapping) => [...mapping.evidenceIds, ...mapping.counterEvidenceIds]
      .flatMap((id) => evidenceById.get(id)?.resolvedSources ?? [])), subject: issue,
  });
  for (const item of evidence) reviewSeeds.push({
    id: `evidence:${item.id}`, subjectId: item.id, subjectType: 'evidence', label: `${item.side === 'evidence' ? '证据' : '反证'} ${item.title}`,
    sourceRefs: item.resolvedSources, subject: item,
  });
  for (const ground of invalidityGrounds) reviewSeeds.push({
    id: `invalidity-ground:${ground.id}`, subjectId: ground.id, subjectType: 'invalidity-ground', label: `人工无效理由 ${ground.id}`,
    sourceRefs: ground.resolvedSources, subject: ground,
  });
  for (const opinion of responseOpinions) reviewSeeds.push({
    id: `response-opinion:${opinion.id}`, subjectId: opinion.id, subjectType: 'response-opinion', label: `人工答复意见 ${opinion.id}`,
    sourceRefs: opinion.resolvedSources, subject: opinion,
  });
  for (const amendment of amendments) reviewSeeds.push({
    id: `amendment:${amendment.id}`, subjectId: amendment.id, subjectType: 'amendment', label: `人工修改方案 ${amendment.id}`,
    sourceRefs: amendment.resolvedSources, subject: amendment,
  });
  for (const version of amendmentVersions) reviewSeeds.push({
    id: `amendment-version:${version.id}`, subjectId: version.id, subjectType: 'amendment-version',
    label: `代理师确认采用候选完整权项版本 ${version.title}`,
    sourceRefs: unique([
      ...version.resolvedSources,
      ...version.responseImpacts.flatMap((impact) => {
        const opinion = responseOpinions.find((candidate) => candidate.id === impact.opinionId);
        return opinion?.resolvedSources ?? [];
      }),
    ].filter((source, index, all) => all.findIndex((candidate) => candidate.sourceId === source.sourceId
      && candidate.locator === source.locator && candidate.sha256 === source.sha256) === index)),
    subject: version,
  });
  const reviewItems: PatentReviewItem[] = reviewSeeds.map((seed) => {
    const fingerprint = fingerprintReviewSubject(sourceFingerprint, contentRevision, seed.subject);
    const decision = currentDecision(decisionHistory, 'analysis', seed.id, contentRevision, fingerprint);
    if (decision && !['adopt', 'not-adopt'].includes(decision.decision)) throw new Error(`分析事项只能 adopt/not-adopt：${seed.id}`);
    return {
      id: seed.id, subjectId: seed.subjectId, subjectType: seed.subjectType, label: seed.label,
      fingerprint, revision: contentRevision, status: adoptionStatus(decision),
      ...(decision ? { decision } : {}), sourceRefs: seed.sourceRefs,
    };
  }).sort((left, right) => left.id.localeCompare(right.id));

  const adoptedVersionIds = unique(reviewItems
    .filter((item) => item.subjectType === 'amendment-version' && item.status === 'adopted')
    .map((item) => item.subjectId));
  const adoptedVersion = adoptedVersionIds.length === 1
    ? amendmentVersions.find((version) => version.id === adoptedVersionIds[0]) : undefined;
  const adoptedOpinionIds = reviewItems
    .filter((item) => item.subjectType === 'response-opinion' && item.status === 'adopted')
    .map((item) => item.subjectId).sort();
  const responseFingerprint = fingerprintPatentResponse(
    sourceFingerprint, contentRevision, adoptedOpinionIds, adoptedVersion, subsequentNoticeRecords,
  );
  const responseAdoptedVersionId = adoptedVersion?.id ?? null;
  const receiptIds = new Set<string>();
  const responseBindings = new Set<string>();
  for (const receipt of responseDeliveries) {
    const binding = `${receipt.responseFingerprint}\0${receipt.generationId}`;
    if (receiptIds.has(receipt.id) || responseBindings.has(binding)) {
      throw new Error(`专利答复送达回执重复：${receipt.id}`);
    }
    receiptIds.add(receipt.id);
    responseBindings.add(binding);
  }
  const matchingReceipts = responseDeliveries.filter((receipt) => receipt.contentRevision === contentRevision
    && receipt.responseFingerprint === responseFingerprint && receipt.adoptedAmendmentVersionId === responseAdoptedVersionId);
  if (matchingReceipts.length > 1) throw new Error('同一答复 fingerprint 存在多份当前送达回执');
  const currentReceipt = matchingReceipts[0];
  const currentResponseDelivery: PatentCurrentResponseDelivery = {
    status: currentReceipt ? 'matched' : 'not-recorded',
    responseFingerprint, contentRevision, adoptedAmendmentVersionId: responseAdoptedVersionId,
    ...(currentReceipt ? { receiptId: currentReceipt.id, generationId: currentReceipt.generationId } : {}),
    historicalReceiptIds: responseDeliveries.filter((receipt) => receipt !== currentReceipt).map((receipt) => receipt.id),
    officialAcceptanceInferred: false, patentabilityInferred: false, validityInferred: false,
    infringementInferred: false, proceduralOutcomeInferred: false, externalSubmissionByPack: false,
  };
  const subsequentNotices: PatentSubsequentNoticeResult[] = subsequentNoticeRecords.map((notice) => {
    if (!Number.isSafeInteger(notice.contentRevision) || notice.contentRevision < 1 || notice.contentRevision > contentRevision
      || !Number.isSafeInteger(notice.lineageRevision) || notice.lineageRevision < 1) {
      throw new Error(`后续通知的 content/lineage revision 无效：${notice.id}`);
    }
    return { ...notice, sourceRefs: [...notice.sourceRefs], resolvedSources: resolveSources(notice.sourceRefs, notice.id, registry, rawIssues) };
  });
  if (new Set(subsequentNotices.map((notice) => notice.id)).size !== subsequentNotices.length) {
    throw new Error('后续通知 ID 不得重复');
  }
  const closedDeadlineIds = new Set(currentReceipt?.closesDeadlineIds ?? []);
  for (const deadlineId of closedDeadlineIds) {
    if (!baseProceduralDeadlines.some((deadline) => deadline.id === deadlineId)) {
      throw new Error(`答复送达回执关闭了不存在的期限：${deadlineId}`);
    }
  }
  const proceduralDeadlines = baseProceduralDeadlines.map((deadline) => {
    if (deadline.status === 'completed') return deadline;
    if (currentReceipt && closedDeadlineIds.has(deadline.id)) {
      return {
        ...deadline, responseClosureStatus: 'closed-by-response-delivery' as const,
        closedByResponseDeliveryId: currentReceipt.id,
      };
    }
    if (currentReceipt) {
      rawIssue(rawIssues, `procedure:${deadline.id}:response-unclosed`, 'RESPONSE_DEADLINE_UNCLOSED', 'error',
        '当前答复已有送达回执，但该期限未被回执明确关闭；不得推断官方受理或程序结果。', [deadline.id, currentReceipt.id], 'revise');
    }
    return deadline;
  });

  const qaIssues: PatentCurrentQaIssue[] = rawIssues.map((issue) => {
    const fingerprint = fingerprintReviewSubject(sourceFingerprint, contentRevision, issue);
    const decision = currentDecision(decisionHistory, 'qa', issue.id, contentRevision, fingerprint);
    if (decision && !['acknowledge', 'reject', 'revise-required'].includes(decision.decision)) {
      throw new Error(`QA 决定类型无效：${issue.id}`);
    }
    if (decision?.decision === 'acknowledge' && issue.resolution === 'revise') {
      throw new Error(`必须修订的 QA 不可 acknowledge：${issue.id}`);
    }
    return {
      ...issue,
      fingerprint,
      revision: contentRevision,
      status: qaStatus(decision),
      ...(decision ? { decision } : {}),
    };
  }).sort((left, right) => left.id.localeCompare(right.id));

  const currentReview = summarize(
    contentRevision, sourceFingerprint, qaIssues, reviewItems, evidence, responseOpinions, chart, amendmentVersions,
    responseFingerprint, currentResponseDelivery, proceduralDeadlines,
  );
  return {
    kind: 'patent-procedure', mode: procedure.mode, caseId: procedure.caseId,
    referenceDate: reference.resolved,
    claimCombinations, claimConstructions, issues, evidence, invalidityGrounds, responseOpinions, amendments,
    amendmentVersions,
    ...(currentReview.adoptedAmendmentVersionId ? { adoptedAmendmentVersionId: currentReview.adoptedAmendmentVersionId } : {}),
    responseFingerprint, currentResponseDelivery, responseDeliveries: [...responseDeliveries], subsequentNotices,
    proceduralDeadlines,
    qaIssues, reviewItems, currentReview, decisionHistory: [...decisionHistory],
    disclaimer: '仅合并明确权利要求特征、保留双方解释与人工意见；不自动形成侵权、无效或其他法律结论，不对外提交。',
  };
}
