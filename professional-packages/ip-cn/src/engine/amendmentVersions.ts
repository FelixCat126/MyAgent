import { fingerprintReviewSubject } from './fingerprint';
import { segmentPatentClaim } from './patentClaims';
import { isEffectiveConfirmation } from './review';
import type {
  IpQaIssue,
  PatentAmendmentCandidateClaim,
  PatentAmendmentClaimClassification,
  PatentAmendmentClaimSet,
  PatentAmendmentClaimStatus,
  PatentAmendmentFeature,
  PatentAmendmentFeatureChangeResult,
  PatentAmendmentOpinionClassificationResult,
  PatentAmendmentOpinionDisposition,
  PatentAmendmentResponseImpact,
  PatentAmendmentVersionInput,
  PatentAmendmentVersionResult,
  PatentClaim,
  PatentClaimDependencyGraph,
  PatentClaimDependencyNode,
  PatentEvidenceResult,
  PatentResponseOpinion,
  PatentSubsequentNoticeRecord,
  PatentSourceIdentity,
  PatentSourceLocator,
} from './types';

type AmendmentClaim = PatentClaim | PatentAmendmentCandidateClaim;

type SourceResolver = (
  refs: readonly PatentSourceLocator[],
  ownerId: string,
) => PatentSourceIdentity[];

export interface BuildPatentAmendmentVersionsOptions {
  patentId: string;
  originalClaims: readonly PatentClaim[];
  versions: readonly PatentAmendmentVersionInput[];
  responseOpinions: readonly PatentResponseOpinion[];
  evidence: readonly PatentEvidenceResult[];
  contentRevision: number;
  /** Supplied by patentProcedure so basis locators resolve only to its frozen source registry. */
  resolveSources: SourceResolver;
}

export interface PatentAmendmentVersionsBuildResult {
  versions: PatentAmendmentVersionResult[];
  issues: IpQaIssue[];
}

/** Bind delivery evidence to the exact substantive response, never to a report or local artifact hash. */
export function fingerprintPatentResponse(
  sourceFingerprint: string,
  contentRevision: number,
  adoptedOpinionIds: readonly string[],
  adoptedVersion: PatentAmendmentVersionResult | undefined,
  subsequentNotices: readonly PatentSubsequentNoticeRecord[],
): string {
  return fingerprintReviewSubject(sourceFingerprint, contentRevision, {
    schema: 'ip-cn-patent-response-v1',
    adoptedOpinionIds: [...adoptedOpinionIds].sort(),
    adoptedAmendmentVersion: adoptedVersion ?? null,
    subsequentNotices: subsequentNotices.map((notice) => ({
      id: notice.id, title: notice.title, receivedAt: notice.receivedAt, registeredAt: notice.registeredAt,
      sourceRefs: notice.sourceRefs, note: notice.note, contentRevision: notice.contentRevision,
      lineageRevision: notice.lineageRevision,
    })),
  });
}

const DISPOSITIONS: readonly PatentAmendmentOpinionDisposition[] = [
  'retained', 'revise-required', 'withdrawn', 'not-applicable',
];

function unique<T>(values: readonly T[]): T[] {
  return [...new Set(values)];
}

function duplicates(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const output = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) output.add(value);
    seen.add(value);
  }
  return [...output];
}

function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const source = value as Record<string, unknown>;
  return `{${Object.keys(source).filter((key) => source[key] !== undefined).sort()
    .map((key) => `${JSON.stringify(key)}:${canonical(source[key])}`).join(',')}}`;
}

function claimContent(claim: AmendmentClaim): string {
  // Claim status describes claim content, not source metadata. The host enriches original
  // claims while nested candidate sources are resolved separately; comparing those objects
  // would falsely mark an unchanged claim as modified after sha256/mimeType/uri enrichment.
  return canonical({
    patentId: claim.patentId,
    claimNumber: claim.claimNumber,
    text: claim.text,
    kind: claim.kind,
    references: [...(claim.references ?? [])],
  });
}

function segment(claim: AmendmentClaim) {
  return segmentPatentClaim({
    ...claim,
    revision: 'revision' in claim ? claim.revision : 1,
  });
}

/**
 * Rebuild a complete claim DAG from explicitly supplied claim numbers. Duplicate numbers,
 * unknown kinds, missing references and cycles make the whole graph invalid; no dependency
 * text is guessed and no partial topological order is presented as authoritative.
 */
export function rebuildPatentClaimDependencyGraph(
  claims: readonly AmendmentClaim[],
  patentId: string,
  claimSet: PatentAmendmentClaimSet,
): PatentClaimDependencyGraph {
  const duplicateClaimIds = duplicates(claims.map((claim) => claim.id));
  const duplicateClaimNumbers = duplicates(claims.map((claim) => claim.claimNumber));
  const foreignClaimIds = claims.filter((claim) => claim.patentId !== patentId).map((claim) => claim.id);
  const unknownClaimIds = claims.filter((claim) => claim.kind === 'unknown').map((claim) => claim.id);
  const uniqueClaims = claims.filter((claim, index) => claims.findIndex((candidate) => candidate.id === claim.id) === index);
  const byNumber = new Map<string, AmendmentClaim[]>();
  for (const claim of uniqueClaims) byNumber.set(claim.claimNumber, [...(byNumber.get(claim.claimNumber) ?? []), claim]);

  const missingReferences: PatentClaimDependencyGraph['missingReferences'][number][] = [];
  const dependencies = new Map<string, string[]>();
  const dependents = new Map<string, string[]>();
  for (const claim of uniqueClaims) {
    const resolved: string[] = [];
    for (const reference of claim.references ?? []) {
      const targets = byNumber.get(reference) ?? [];
      if (targets.length !== 1) {
        missingReferences.push({ claimId: claim.id, reference, reason: targets.length ? 'ambiguous' : 'missing' });
        continue;
      }
      resolved.push(targets[0].id);
      dependents.set(targets[0].id, [...(dependents.get(targets[0].id) ?? []), claim.id]);
    }
    dependencies.set(claim.id, unique(resolved));
  }

  const state = new Map<string, 'visiting' | 'visited'>();
  const stack: string[] = [];
  const cyclic = new Set<string>();
  const order: string[] = [];
  const visit = (claimId: string): void => {
    if (state.get(claimId) === 'visited') return;
    if (state.get(claimId) === 'visiting') {
      const start = stack.indexOf(claimId);
      for (const id of stack.slice(Math.max(0, start))) cyclic.add(id);
      cyclic.add(claimId);
      return;
    }
    state.set(claimId, 'visiting');
    stack.push(claimId);
    for (const dependency of dependencies.get(claimId) ?? []) visit(dependency);
    stack.pop();
    state.set(claimId, 'visited');
    order.push(claimId);
  };
  for (const claim of uniqueClaims) visit(claim.id);

  const cyclicClaimIds = uniqueClaims.map((claim) => claim.id).filter((id) => cyclic.has(id));
  const valid = claims.length > 0 && !duplicateClaimIds.length && !duplicateClaimNumbers.length
    && !foreignClaimIds.length && !unknownClaimIds.length && !missingReferences.length && !cyclicClaimIds.length;
  const resolvedDependencies = new Map<string, string[]>();
  if (valid) {
    const resolve = (claimId: string): string[] => {
      const cached = resolvedDependencies.get(claimId);
      if (cached) return cached;
      resolvedDependencies.set(claimId, []);
      const resolved = unique((dependencies.get(claimId) ?? []).flatMap((dependency) => [dependency, ...resolve(dependency)]));
      resolvedDependencies.set(claimId, resolved);
      return resolved;
    };
    for (const claim of uniqueClaims) resolve(claim.id);
  }

  const nodes: PatentClaimDependencyNode[] = uniqueClaims.map((claim) => ({
    claimId: claim.id,
    claimNumber: claim.claimNumber,
    kind: claim.kind,
    referenceNumbers: [...(claim.references ?? [])],
    dependencyClaimIds: [...(dependencies.get(claim.id) ?? [])],
    dependentClaimIds: unique(dependents.get(claim.id) ?? []),
    resolvedDependencyClaimIds: valid ? [...(resolvedDependencies.get(claim.id) ?? [])] : [],
    ownElementIds: segment(claim).candidates.map((element) => element.id),
  }));
  return {
    claimSet,
    patentId,
    nodes,
    topologicalOrder: valid ? order : [],
    cyclicClaimIds,
    unknownClaimIds: unique(unknownClaimIds),
    foreignClaimIds: unique(foreignClaimIds),
    duplicateClaimIds,
    duplicateClaimNumbers,
    missingReferences,
    valid,
  };
}

function features(
  versionId: string,
  claimSet: PatentAmendmentClaimSet,
  claims: readonly AmendmentClaim[],
  graph: PatentClaimDependencyGraph,
): PatentAmendmentFeature[] {
  const byId = new Map(claims.map((claim) => [claim.id, claim] as const));
  const order = graph.valid ? graph.topologicalOrder : claims.map((claim) => claim.id);
  return order.flatMap((claimId) => {
    const claim = byId.get(claimId);
    return claim ? segment(claim).candidates.map((element): PatentAmendmentFeature => ({
      id: `${versionId}:${claimSet}:${element.id}`,
      elementId: element.id,
      claimSet,
      claimId: claim.id,
      claimNumber: claim.claimNumber,
      index: element.index,
      text: element.text,
      start: element.start,
      end: element.end,
      source: claim.source,
    })) : [];
  });
}

function sourceKey(source: PatentSourceIdentity): string {
  return `${source.sourceId}\0${source.locator}\0${source.sha256}`;
}

function locatorKey(source: PatentSourceLocator): string {
  return `${source.sourceId}\0${source.locator}`;
}

function uniqueSources(sources: readonly PatentSourceIdentity[]): PatentSourceIdentity[] {
  return sources.filter((source, index) => sources.findIndex((candidate) => sourceKey(candidate) === sourceKey(source)) === index);
}

function dispositionCounts(): Record<PatentAmendmentOpinionDisposition, number> {
  return { retained: 0, 'revise-required': 0, withdrawn: 0, 'not-applicable': 0 };
}

/** Build and validate each candidate independently, then deterministically recalculate response impacts. */
export function buildPatentAmendmentVersions(
  options: BuildPatentAmendmentVersionsOptions,
): PatentAmendmentVersionsBuildResult {
  const issues: IpQaIssue[] = [];
  const versions: PatentAmendmentVersionResult[] = [];
  const seenVersionIds = new Set<string>();

  for (const version of options.versions) {
    if (!version.id?.trim()) {
      issues.push({
        id: `amendment:invalid-version-id:${versions.length}`,
        code: 'AMENDMENT_VERSION_ID_REQUIRED',
        severity: 'error',
        message: '修改版本必须有明确 ID；空 ID 版本未生成，不能进入采用或交付。',
      });
      continue;
    }
    if (seenVersionIds.has(version.id)) {
      issues.push({
        id: `amendment:duplicate-version:${version.id}`,
        code: 'DUPLICATE_AMENDMENT_VERSION_ID',
        severity: 'error',
        message: '修改版本 ID 重复；重复版本未合并或自动覆盖，整个版本集失败关闭。',
        relatedIds: [version.id],
      });
      continue;
    }
    seenVersionIds.add(version.id);
    const issueStart = issues.length;
    const addIssue = (code: string, suffix: string, message: string, relatedIds: readonly string[] = []): void => {
      issues.push({
        id: `amendment:${version.id}:${suffix}`,
        code,
        severity: 'error',
        message,
        relatedIds: [version.id, ...relatedIds],
      });
    };
    if (!version.title?.trim()) addIssue('AMENDMENT_VERSION_TITLE_REQUIRED', 'title', '修改版本必须保留人工填写的标题或方案名。');

    const originalClaims = options.originalClaims;
    const candidateClaims = version.claims ?? [];
    const originalDag = rebuildPatentClaimDependencyGraph(originalClaims, options.patentId, 'original');
    const candidateDag = rebuildPatentClaimDependencyGraph(candidateClaims, options.patentId, 'candidate');
    const graphIssues = (graph: PatentClaimDependencyGraph): void => {
      const side = graph.claimSet;
      const upper = side.toUpperCase();
      if (!graph.nodes.length) addIssue(`AMENDMENT_${upper}_CLAIMS_REQUIRED`, `${side}:claims-empty`, `${side === 'original' ? '原' : '候选'}权项集为空；必须使用完整权项集。`);
      for (const id of graph.duplicateClaimIds) addIssue(`AMENDMENT_${upper}_DUPLICATE_CLAIM_ID`, `${side}:duplicate-id:${id}`, '权项 ID 重复，依赖和特征归属不确定。', [id]);
      for (const number of graph.duplicateClaimNumbers) addIssue(`AMENDMENT_${upper}_DUPLICATE_CLAIM_NUMBER`, `${side}:duplicate-number:${number}`, '权项编号重复，引用无法唯一解析。', [number]);
      for (const id of graph.foreignClaimIds) addIssue(`AMENDMENT_${upper}_FOREIGN_CLAIM`, `${side}:foreign:${id}`, '完整权项集包含其他专利的权项。', [id]);
      for (const id of graph.unknownClaimIds) addIssue(`AMENDMENT_${upper}_CLAIM_KIND_UNKNOWN`, `${side}:unknown-kind:${id}`, '权项类型未知；不得猜测独立/从属关系。', [id]);
      for (const failure of graph.missingReferences) {
        addIssue(
          `AMENDMENT_${upper}_DEPENDENCY_UNKNOWN`,
          `${side}:dependency:${failure.claimId}:${failure.reference}:${failure.reason}`,
          failure.reason === 'ambiguous' ? '引用编号对应多项权项，依赖未知。' : '引用编号无法在当前完整权项集中解析，依赖未知。',
          [failure.claimId, failure.reference],
        );
      }
      for (const id of graph.cyclicClaimIds) addIssue(`AMENDMENT_${upper}_DEPENDENCY_CYCLE`, `${side}:cycle:${id}`, '权项依赖存在循环；拓扑顺序和递归影响均失败关闭。', [id]);
    };
    graphIssues(originalDag);
    graphIssues(candidateDag);

    const resolvedClaimSources: PatentSourceIdentity[] = [];
    for (const claim of candidateClaims) {
      const source = claim.source;
      const refs: PatentSourceLocator[] = [{
        sourceId: source?.id ?? '',
        locator: source?.locator ?? '',
        ...(source?.excerpt !== undefined ? { excerpt: source.excerpt } : {}),
      }];
      const resolved = options.resolveSources(refs, `${version.id}:candidate-claim:${claim.id}`);
      if (!resolved.length) {
        addIssue('AMENDMENT_CANDIDATE_CLAIM_SOURCE_REQUIRED', `candidate-source:${claim.id}`,
          '候选完整权项必须绑定已冻结来源及可人工核对 locator；不得只在候选文本中伪造来源。', [claim.id]);
      }
      resolvedClaimSources.push(...resolved);
    }

    const originalFeatures = features(version.id, 'original', originalClaims, originalDag);
    const candidateFeatures = features(version.id, 'candidate', candidateClaims, candidateDag);
    const originalByElement = new Map(originalFeatures.map((feature) => [feature.elementId, feature] as const));
    const candidateByElement = new Map(candidateFeatures.map((feature) => [feature.elementId, feature] as const));
    const evidenceById = new Map(options.evidence.map((item) => [item.id, item] as const));
    for (const id of duplicates(options.evidence.map((item) => item.id))) {
      addIssue('AMENDMENT_EVIDENCE_ID_AMBIGUOUS', `evidence-duplicate:${id}`, '证据/反证 ID 重复，不能唯一挂接修改特征。', [id]);
    }

    const changedOriginal = new Set<string>();
    const changedCandidate = new Set<string>();
    const featureChanges: PatentAmendmentFeatureChangeResult[] = (version.featureChanges ?? []).map((change) => {
      const originalFeature = change.originalElementId ? originalByElement.get(change.originalElementId) : undefined;
      const candidateFeature = change.candidateElementId ? candidateByElement.get(change.candidateElementId) : undefined;
      if (change.originalElementId && !originalFeature) {
        addIssue('AMENDMENT_ORIGINAL_FEATURE_NOT_FOUND', `change:${change.id}:original-feature`,
          '修改记录引用的原特征不在独立重建的原权项集中。', [change.id, change.originalElementId]);
      }
      if (change.candidateElementId && !candidateFeature) {
        addIssue('AMENDMENT_CANDIDATE_FEATURE_NOT_FOUND', `change:${change.id}:candidate-feature`,
          '修改记录引用的候选特征不在该版本独立重建的完整权项集中。', [change.id, change.candidateElementId]);
      }
      const shapeValid = (change.change === 'added' && !change.originalElementId && Boolean(change.candidateElementId))
        || (change.change === 'deleted' && Boolean(change.originalElementId) && !change.candidateElementId)
        || (change.change === 'modified' && Boolean(change.originalElementId) && Boolean(change.candidateElementId));
      if (!shapeValid) {
        addIssue('AMENDMENT_FEATURE_CHANGE_SHAPE_INVALID', `change:${change.id}:shape`,
          '增/删/改必须分别只提供候选特征、只提供原特征、同时提供原与候选特征。', [change.id]);
      }
      if (originalFeature && originalFeature.claimId !== change.claimId
        || candidateFeature && candidateFeature.claimId !== change.claimId) {
        addIssue('AMENDMENT_FEATURE_CHANGE_CLAIM_MISMATCH', `change:${change.id}:claim`,
          '特征修改的 claimId 与原/候选特征所属权项不一致。', [change.id, change.claimId]);
      }
      if (change.originalElementId) {
        if (changedOriginal.has(change.originalElementId)) {
          addIssue('AMENDMENT_ORIGINAL_FEATURE_RECLASSIFIED', `change:${change.id}:original-duplicate`,
            '同一原特征被多条增删改记录重复归类。', [change.id, change.originalElementId]);
        }
        changedOriginal.add(change.originalElementId);
      }
      if (change.candidateElementId) {
        if (changedCandidate.has(change.candidateElementId)) {
          addIssue('AMENDMENT_CANDIDATE_FEATURE_RECLASSIFIED', `change:${change.id}:candidate-duplicate`,
            '同一候选特征被多条增删改记录重复归类。', [change.id, change.candidateElementId]);
        }
        changedCandidate.add(change.candidateElementId);
      }

      const linkedEvidence = (change.evidenceIds ?? []).map((id) => evidenceById.get(id));
      const linkedCounterEvidence = (change.counterEvidenceIds ?? []).map((id) => evidenceById.get(id));
      linkedEvidence.forEach((item, index) => {
        if (!item || item.side !== 'evidence') {
          addIssue('AMENDMENT_CHANGE_EVIDENCE_NOT_FOUND', `change:${change.id}:evidence:${change.evidenceIds[index]}`,
            '修改特征的证据 ID 不存在或证据/反证方向不匹配。', [change.id, change.evidenceIds[index]]);
        }
      });
      linkedCounterEvidence.forEach((item, index) => {
        if (!item || item.side !== 'counter-evidence') {
          addIssue('AMENDMENT_CHANGE_COUNTER_EVIDENCE_NOT_FOUND', `change:${change.id}:counter:${change.counterEvidenceIds[index]}`,
            '修改特征的反证 ID 不存在或证据/反证方向不匹配。', [change.id, change.counterEvidenceIds[index]]);
        }
      });
      if (!(change.evidenceIds?.length || change.counterEvidenceIds?.length)) {
        addIssue('AMENDMENT_CHANGE_EVIDENCE_REQUIRED', `change:${change.id}:evidence-empty`,
          '每项特征增删改必须至少关联一项证据或反证，以保留双方材料对照入口。', [change.id]);
      }

      let basis: PatentAmendmentFeatureChangeResult['basis'];
      let basisCoverage: PatentAmendmentFeatureChangeResult['basisCoverage'] =
        change.change === 'added' || change.change === 'modified' ? 'missing' : 'not-required';
      if (change.basis) {
        const resolvedSources = options.resolveSources(change.basis.sourceRefs ?? [], `${version.id}:${change.id}:basis`);
        basis = {
          ...change.basis,
          sourceRefs: [...(change.basis.sourceRefs ?? [])],
          resolvedSources,
        };
        const requestedLocators = unique((change.basis.sourceRefs ?? []).map(locatorKey));
        const resolvedLocators = unique(resolvedSources.map((source) => `${source.sourceId}\0${source.locator}`));
        const confirmationValid = isEffectiveConfirmation(change.basis.confirmation, options.contentRevision)
          && Boolean(change.basis.confirmation.reviewer?.trim());
        const sourcesValid = requestedLocators.length > 0 && requestedLocators.length === resolvedLocators.length
          && requestedLocators.every((key) => resolvedLocators.includes(key));
        if (change.change === 'added' || change.change === 'modified' || change.basis) {
          if (!confirmationValid) {
            addIssue('AMENDMENT_BASIS_CONFIRMATION_REQUIRED', `change:${change.id}:basis-confirmation`,
              '新增/修改特征依据必须由明确 reviewer 对当前内容修订确认；旧复核不得沿用。', [change.id]);
          }
          if (!sourcesValid) {
            addIssue('AMENDMENT_BASIS_SOURCE_REQUIRED', `change:${change.id}:basis-source`,
              '新增/修改特征必须具有完整、可解析的人工依据 sourceId + locator + 冻结 SHA-256。', [change.id]);
          }
        }
        if ((change.change === 'added' || change.change === 'modified') && confirmationValid && sourcesValid) basisCoverage = 'covered';
      }
      if ((change.change === 'added' || change.change === 'modified') && !change.basis) {
        addIssue('AMENDMENT_BASIS_REQUIRED', `change:${change.id}:basis-empty`,
          '新增/修改特征缺少人工依据定位；不得从原权项或模型文本自动推定依据。', [change.id]);
      }
      return {
        id: change.id,
        claimId: change.claimId,
        change: change.change,
        ...(change.originalElementId !== undefined ? { originalElementId: change.originalElementId } : {}),
        ...(change.candidateElementId !== undefined ? { candidateElementId: change.candidateElementId } : {}),
        ...(change.note !== undefined ? { note: change.note } : {}),
        evidenceIds: [...(change.evidenceIds ?? [])],
        counterEvidenceIds: [...(change.counterEvidenceIds ?? [])],
        ...(originalFeature ? { originalFeature } : {}),
        ...(candidateFeature ? { candidateFeature } : {}),
        ...(basis ? { basis } : {}),
        basisCoverage,
        evidence: linkedEvidence.filter((item): item is PatentEvidenceResult => item?.side === 'evidence'),
        counterEvidence: linkedCounterEvidence.filter((item): item is PatentEvidenceResult => item?.side === 'counter-evidence'),
      };
    });

    const unchangedOriginal = new Set<string>();
    const unchangedCandidate = new Set<string>();
    for (const original of originalFeatures) {
      const candidate = candidateByElement.get(original.elementId);
      if (!candidate || candidate.text !== original.text) continue;
      unchangedOriginal.add(original.elementId);
      unchangedCandidate.add(candidate.elementId);
      if (changedOriginal.has(original.elementId) || changedCandidate.has(candidate.elementId)) {
        addIssue('AMENDMENT_UNCHANGED_FEATURE_RECLASSIFIED', `feature-unchanged:${original.elementId}`,
          '相同位置且原文一致的特征被显式列为增删改；归类冲突，未自动任选。', [original.elementId]);
      }
    }
    for (const original of originalFeatures) {
      if (!unchangedOriginal.has(original.elementId) && !changedOriginal.has(original.elementId)) {
        addIssue('AMENDMENT_ORIGINAL_FEATURE_CLASSIFICATION_REQUIRED', `feature-coverage:original:${original.elementId}`,
          '原权项特征既非逐字未变，也无删除/修改归类；完整特征对照失败关闭。', [original.claimId, original.elementId]);
      }
    }
    for (const candidate of candidateFeatures) {
      if (!unchangedCandidate.has(candidate.elementId) && !changedCandidate.has(candidate.elementId)) {
        addIssue('AMENDMENT_CANDIDATE_FEATURE_CLASSIFICATION_REQUIRED', `feature-coverage:candidate:${candidate.elementId}`,
          '候选权项特征既非逐字未变，也无新增/修改归类；完整特征对照失败关闭。', [candidate.claimId, candidate.elementId]);
      }
    }

    const claimClassifications: PatentAmendmentClaimClassification[] = [];
    const classificationByKey = new Map<string, PatentAmendmentClaimClassification>();
    const candidateClaimIds = new Set(candidateClaims.map((claim) => claim.id));
    const originalClaimIds = new Set(originalClaims.map((claim) => claim.id));
    const classify = (claimSet: PatentAmendmentClaimSet, claim: AmendmentClaim): void => {
      const counterpartExists = claimSet === 'original' ? candidateClaimIds.has(claim.id) : originalClaimIds.has(claim.id);
      const counterpart = claimSet === 'original'
        ? candidateClaims.find((candidate) => candidate.id === claim.id)
        : originalClaims.find((candidate) => candidate.id === claim.id);
      const status: PatentAmendmentClaimStatus = !counterpartExists
        ? claimSet === 'original' ? 'deleted' : 'added'
        : counterpart && claimContent(counterpart) !== claimContent(claim) ? 'modified' : 'unchanged';
      const classification: PatentAmendmentClaimClassification = {
        claimSet,
        claimId: claim.id,
        claimNumber: claim.claimNumber,
        ...(counterpartExists ? { counterpartClaimId: claim.id } : {}),
        status,
        featureChangeIds: featureChanges.filter((change) => change.claimId === claim.id).map((change) => change.id),
      };
      claimClassifications.push(classification);
      classificationByKey.set(`${claimSet}\0${claim.id}`, classification);
    };
    for (const claim of originalClaims) classify('original', claim);
    for (const claim of candidateClaims) classify('candidate', claim);

    const opinionById = new Map(options.responseOpinions.map((opinion) => [opinion.id, opinion] as const));
    for (const id of duplicates(options.responseOpinions.map((opinion) => opinion.id))) {
      addIssue('AMENDMENT_OPINION_ID_AMBIGUOUS', `opinion-duplicate:${id}`, '答复意见 ID 重复，无法完整归类。', [id]);
    }
    const classificationsByOpinion = new Map<string, PatentAmendmentOpinionClassificationResult[]>();
    const classificationKeys = new Set<string>();
    const suppliedOpinionIds = new Set<string>();
    for (const classification of version.opinionClassifications ?? []) {
      const opinion = opinionById.get(classification.opinionId);
      const claimSetClaims = classification.claimSet === 'original' ? originalClaims : candidateClaims;
      const claim = claimSetClaims.find((candidate) => candidate.id === classification.claimId);
      if (!opinion) {
        addIssue('AMENDMENT_OPINION_NOT_FOUND', `opinion:${classification.opinionId}:${classification.claimSet}:${classification.claimId}`,
          '版本意见分类引用了不存在的答复意见；该记录不能成为孤儿意见。', [classification.opinionId]);
        continue;
      }
      suppliedOpinionIds.add(classification.opinionId);
      const key = `${classification.opinionId}\0${classification.claimSet}\0${classification.claimId}`;
      if (classificationKeys.has(key)) {
        addIssue('AMENDMENT_OPINION_CLASSIFICATION_DUPLICATE', `opinion-duplicate:${key}`,
          '同一意见对同一原/候选权项存在重复分类。', [classification.opinionId, classification.claimId]);
      }
      classificationKeys.add(key);
      if (!claim || !['original', 'candidate'].includes(classification.claimSet)) {
        addIssue('AMENDMENT_OPINION_CLAIM_NOT_FOUND', `opinion-claim:${key}`,
          '意见分类引用的原/候选权项不存在或权项集方向无效。', [classification.opinionId, classification.claimId]);
      }
      if (!DISPOSITIONS.includes(classification.disposition) || !classification.rationale?.trim()) {
        addIssue('AMENDMENT_OPINION_DISPOSITION_REQUIRED', `opinion-disposition:${key}`,
          '每项意见—权项分类必须明确 retained/revise-required/withdrawn/not-applicable 并附人工理由。', [classification.opinionId, classification.claimId]);
      }
      const graph = classification.claimSet === 'original' ? originalDag : candidateDag;
      const graphNode = graph.nodes.find((node) => node.claimId === classification.claimId);
      const relatedClaimIds = new Set([classification.claimId, ...(graphNode?.resolvedDependencyClaimIds ?? [])]);
      const relatedChanges = classification.disposition === 'not-applicable' ? []
        : featureChanges.filter((change) => relatedClaimIds.has(change.claimId));
      const result: PatentAmendmentOpinionClassificationResult = {
        ...classification,
        id: `${version.id}:${classification.opinionId}:${classification.claimSet}:${classification.claimId}`,
        ...(claim ? { claimNumber: claim.claimNumber } : {}),
        ...(classificationByKey.has(`${classification.claimSet}\0${classification.claimId}`)
          ? { claimStatus: classificationByKey.get(`${classification.claimSet}\0${classification.claimId}`)!.status } : {}),
        featureChangeIds: relatedChanges.map((change) => change.id),
        evidenceIds: unique(relatedChanges.flatMap((change) => change.evidenceIds)),
        counterEvidenceIds: unique(relatedChanges.flatMap((change) => change.counterEvidenceIds)),
      };
      classificationsByOpinion.set(classification.opinionId, [...(classificationsByOpinion.get(classification.opinionId) ?? []), result]);
    }

    for (const opinion of options.responseOpinions) {
      if (!suppliedOpinionIds.has(opinion.id)) {
        addIssue('AMENDMENT_ORPHAN_RESPONSE_OPINION', `opinion-orphan:${opinion.id}`,
          '答复意见未归入任何原/候选权项，禁止作为无归属意见进入采用版本。', [opinion.id]);
      }
      for (const claimSet of ['original', 'candidate'] as const) {
        const claims = claimSet === 'original' ? originalClaims : candidateClaims;
        const missing = claims.filter((claim) => !classificationKeys.has(`${opinion.id}\0${claimSet}\0${claim.id}`));
        if (missing.length) {
          addIssue('AMENDMENT_OPINION_CLASSIFICATION_INCOMPLETE', `opinion-incomplete:${opinion.id}:${claimSet}`,
            '每项答复意见必须对原权项集和该候选权项集中的每一项权项逐一分类；当前存在未归类项。',
            [opinion.id, ...missing.map((claim) => claim.id)]);
        }
      }
    }

    const responseImpacts: PatentAmendmentResponseImpact[] = options.responseOpinions.map((opinion) => {
      const classifications = classificationsByOpinion.get(opinion.id) ?? [];
      const counts = dispositionCounts();
      for (const classification of classifications) {
        if (DISPOSITIONS.includes(classification.disposition)) counts[classification.disposition] += 1;
      }
      return {
        versionId: version.id,
        opinionId: opinion.id,
        recalculationRevision: options.contentRevision,
        classifications,
        featureChangeIds: unique(classifications.flatMap((classification) => classification.featureChangeIds)),
        evidenceIds: unique(classifications.flatMap((classification) => classification.evidenceIds)),
        counterEvidenceIds: unique(classifications.flatMap((classification) => classification.counterEvidenceIds)),
        dispositionCounts: counts,
      };
    });

    const requiredChangeIds = featureChanges.filter((change) => change.basisCoverage !== 'not-required').map((change) => change.id);
    const coveredChangeIds = featureChanges.filter((change) => change.basisCoverage === 'covered').map((change) => change.id);
    const missingChangeIds = featureChanges.filter((change) => change.basisCoverage === 'missing').map((change) => change.id);
    const resolvedSources = uniqueSources([
      ...resolvedClaimSources,
      ...featureChanges.flatMap((change) => change.basis?.resolvedSources ?? []),
    ]);
    const valid = !issues.slice(issueStart).some((issue) => issue.severity === 'error');
    versions.push({
      id: version.id,
      title: version.title,
      revision: options.contentRevision,
      claims: candidateClaims,
      originalDag,
      candidateDag,
      originalFeatures,
      candidateFeatures,
      featureChanges,
      claimClassifications,
      responseImpacts,
      basisCoverage: { requiredChangeIds, coveredChangeIds, missingChangeIds },
      resolvedSources,
      valid,
    });
  }
  return { versions, issues };
}
