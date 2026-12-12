import type {
  ProfessionalPackDeliveryClassification,
  ProfessionalPackOfficialSourceSnapshot,
  ProfessionalPackPublishedArtifact,
  ProfessionalPackPublication,
  ProfessionalPackRuleBasis,
  ProfessionalPackRuleSet,
} from './types';

const SHA256 = /^[a-f0-9]{64}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function isProfessionalPackPublishedArtifact(value: unknown): value is ProfessionalPackPublishedArtifact {
  if (!isRecord(value)) return false;
  return ['workbook', 'explanation', 'run', 'manifest', 'archive', 'document', 'other'].includes(String(value.kind))
    && typeof value.name === 'string' && Boolean(value.name)
    && typeof value.path === 'string' && Boolean(value.path)
    && typeof value.type === 'string' && Boolean(value.type)
    && Number.isSafeInteger(value.size) && Number(value.size) >= 0
    && typeof value.sha256 === 'string' && SHA256.test(value.sha256);
}

export function hasProfessionalPackArtifactMetadata(value: unknown): boolean {
  if (!isRecord(value)) return false;
  const metadata = { ...value, kind: value.kind ?? 'other' };
  const withoutHash = Object.fromEntries(Object.entries(metadata).filter(([key]) => key !== 'sha256'));
  if (!isProfessionalPackPublishedArtifact({ ...withoutHash, sha256: '0'.repeat(64) })) return false;
  return value.sha256 === undefined || (typeof value.sha256 === 'string' && SHA256.test(value.sha256));
}

const CLASSIFICATION_FIELDS = ['mode', 'testDraft', 'readyForFinalDelivery', 'ruleBasis'] as const;
const LEGACY_REASON = 'Legacy archive omitted delivery classification; failed closed to a non-production test draft.';

function owns(value: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function nonempty(value: unknown): value is string {
  return typeof value === 'string' && Boolean(value.trim());
}

function isResourceRelativePath(value: unknown): value is string {
  return nonempty(value) && value === value.trim() && !value.includes('\\') && !value.includes('\0')
    && !value.startsWith('/') && !/^[A-Za-z]:/.test(value)
    && !value.split('/').some((segment) => !segment || segment === '.' || segment === '..');
}

/** Only these explicitly declared bases may accompany a final delivery. */
export function isProfessionalPackRuleBasis(value: unknown): value is ProfessionalPackRuleBasis {
  if (!isRecord(value)) return false;
  if (value.kind === 'rule-free-deterministic') return nonempty(value.reason);
  if (value.kind === 'no-cross-border-rule-required') {
    return typeof value.asOf === 'string' && isCivilDate(value.asOf) && nonempty(value.reason);
  }
  if (value.kind !== 'signed-rule-resources' || typeof value.asOf !== 'string' || !isCivilDate(value.asOf)
    || !Array.isArray(value.resources) || value.resources.length === 0) return false;
  return value.resources.every((resource) => isRecord(resource)
    && nonempty(resource.ruleSetId) && resource.ruleSetId.trim() === resource.ruleSetId
    && isResourceRelativePath(resource.relativePath)
    && typeof resource.sha256 === 'string' && SHA256.test(resource.sha256));
}

function normalizeClassification(value: ProfessionalPackDeliveryClassification): ProfessionalPackDeliveryClassification {
  const basis = value.ruleBasis;
  return {
    mode: value.mode,
    testDraft: value.testDraft,
    readyForFinalDelivery: value.readyForFinalDelivery,
    ruleBasis: basis.kind === 'signed-rule-resources'
      ? {
        kind: basis.kind,
        asOf: basis.asOf,
        resources: basis.resources.map((resource) => ({
          ruleSetId: resource.ruleSetId,
          relativePath: resource.relativePath,
          sha256: resource.sha256,
        })),
      }
      : basis.kind === 'no-cross-border-rule-required'
        ? { kind: basis.kind, asOf: basis.asOf, reason: basis.reason }
        : { kind: basis.kind, reason: basis.reason },
  };
}

export function isProfessionalPackDeliveryClassification(value: unknown): value is ProfessionalPackDeliveryClassification {
  if (!isRecord(value) || (value.mode !== 'draft' && value.mode !== 'final')
    || typeof value.testDraft !== 'boolean' || typeof value.readyForFinalDelivery !== 'boolean') return false;
  const basis = value.ruleBasis;
  if (isRecord(basis) && basis.kind === 'legacy-unclassified') {
    return value.mode === 'draft' && value.testDraft === true && value.readyForFinalDelivery === false
      && nonempty(basis.reason);
  }
  if (!isProfessionalPackRuleBasis(basis)) return false;
  // An explicit final is valid only in its production-ready form; the host never downgrades it.
  return value.mode !== 'final' || (value.testDraft === false && value.readyForFinalDelivery === true);
}

export function hasProfessionalPackDeliveryClassificationMetadata(value: unknown): boolean {
  return isRecord(value) && (owns(value, 'classification') || CLASSIFICATION_FIELDS.some((field) => owns(value, field)));
}

/**
 * Accepts either a classification itself or manifest/receipt metadata containing
 * `classification` plus optional mirrored scalar fields. Absence alone is legacy;
 * any present but malformed declaration is rejected rather than reinterpreted.
 */
export function resolveProfessionalPackDeliveryClassification(value: unknown): ProfessionalPackDeliveryClassification {
  if (value === undefined) {
    return {
      mode: 'draft', testDraft: true, readyForFinalDelivery: false,
      ruleBasis: { kind: 'legacy-unclassified', reason: LEGACY_REASON },
    };
  }
  if (!isRecord(value)) throw new Error('交付分类必须是对象');
  if (!hasProfessionalPackDeliveryClassificationMetadata(value)) {
    return resolveProfessionalPackDeliveryClassification(undefined);
  }
  const nested = owns(value, 'classification');
  const candidate = nested ? value.classification : {
    mode: value.mode,
    testDraft: value.testDraft,
    readyForFinalDelivery: value.readyForFinalDelivery,
    ruleBasis: value.ruleBasis,
  };
  if (!isProfessionalPackDeliveryClassification(candidate)) {
    throw new Error('交付分类无效；显式 final 必须 testDraft=false、readyForFinalDelivery=true 且具有有效 ruleBasis');
  }
  const classification = normalizeClassification(candidate);
  if (nested) {
    for (const field of ['mode', 'testDraft', 'readyForFinalDelivery'] as const) {
      if (owns(value, field) && value[field] !== classification[field]) {
        throw new Error(`交付分类 ${field} 与嵌套 classification 不一致`);
      }
    }
    if (owns(value, 'ruleBasis')) {
      const mirrored = {
        mode: classification.mode,
        testDraft: classification.testDraft,
        readyForFinalDelivery: classification.readyForFinalDelivery,
        ruleBasis: value.ruleBasis,
      };
      if (!isProfessionalPackDeliveryClassification(mirrored)
        || JSON.stringify(normalizeClassification(mirrored).ruleBasis) !== JSON.stringify(classification.ruleBasis)) {
        throw new Error('交付分类 ruleBasis 与嵌套 classification 不一致');
      }
    }
  }
  return classification;
}

const BLOCKED_FINAL_REVIEW_STATUSES = new Set(['pending', 'rejected', 'revise-required', 'revision-required']);
const FINAL_REVIEW_COUNT_FIELDS = ['pendingCount', 'rejectedCount', 'reviseRequiredCount'] as const;

function normalizedReviewStatus(value: unknown): string | undefined {
  return typeof value === 'string' ? value.trim().toLowerCase().replace(/[\s_]+/g, '-') : undefined;
}

function assertNoBlockedReviewStatus(value: unknown, label: string): void {
  const status = normalizedReviewStatus(value);
  if (status && BLOCKED_FINAL_REVIEW_STATUSES.has(status)) {
    throw new Error(`最终交付存在未闭合的复核状态：${label}=${status}`);
  }
}

function assertFinalReviewSummary(value: unknown, label: string): void {
  if (!isRecord(value)) throw new Error(`${label} 必须是对象`);
  assertNoBlockedReviewStatus(value.status, `${label}.status`);
  assertNoBlockedReviewStatus(value.reviewStatus, `${label}.reviewStatus`);
  if (owns(value, 'readyForFinalDelivery')) {
    if (typeof value.readyForFinalDelivery !== 'boolean') throw new Error(`${label}.readyForFinalDelivery 必须是布尔值`);
    if (!value.readyForFinalDelivery) throw new Error(`最终交付分类与 ${label}.readyForFinalDelivery 矛盾`);
  }
  for (const field of FINAL_REVIEW_COUNT_FIELDS) {
    if (!owns(value, field)) continue;
    if (!Number.isSafeInteger(value[field]) || Number(value[field]) < 0) {
      throw new Error(`${label}.${field} 必须是非负整数`);
    }
    if (Number(value[field]) > 0) throw new Error(`最终交付存在未闭合的复核状态：${label}.${field}=${String(value[field])}`);
  }
}

/**
 * Explicit review metadata is authoritative for a final. Missing metadata is
 * not turned into a new business rule, but every declared blocker or readiness
 * contradiction fails closed before archive/publication output is created.
 */
export function assertProfessionalPackFinalReview(
  classification: ProfessionalPackDeliveryClassification,
  value: unknown,
): void {
  if (classification.mode !== 'final' || !isRecord(value)) return;
  for (const field of ['review', 'reviewSummary'] as const) {
    if (owns(value, field)) assertFinalReviewSummary(value[field], field);
  }
  if (!owns(value, 'issues')) return;
  if (!Array.isArray(value.issues)) throw new Error('最终交付 issues 必须是数组');
  for (const [index, issue] of value.issues.entries()) {
    if (!isRecord(issue)) throw new Error(`最终交付 issues[${index}] 必须是对象`);
    assertNoBlockedReviewStatus(issue.status, `issues[${index}].status`);
    const resolution = normalizedReviewStatus(issue.resolution);
    if (resolution === 'revise' || resolution === 'revise-required' || resolution === 'revision-required') {
      throw new Error(`最终交付存在必须修订的问题：issues[${index}]`);
    }
  }
}

export function isProfessionalPackPublication(value: unknown): value is ProfessionalPackPublication {
  if (!isRecord(value) || value.published !== true || value.externalSubmission !== false
    || typeof value.generationId !== 'string' || !value.generationId
    || typeof value.lineageId !== 'string' || !value.lineageId
    || !Number.isSafeInteger(value.revision) || Number(value.revision) < 1 || !Array.isArray(value.artifacts)) {
    return false;
  }
  return value.artifacts.length > 0 && value.artifacts.every(isProfessionalPackPublishedArtifact);
}

/** Production rules require both an official review and a non-test rule source. */
function isCivilDate(value: string): boolean {
  if (!DATE.test(value)) return false;
  const parsed = Date.parse(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === value;
}

const EXPLICIT_TEST_RULE_MARKER = /(?:STRUCTURAL[-_ ]?TEST|TEST[-_ ]?ONLY|SYNTHETIC[-_ ]?TEST|NOT[-_ ]?OFFICIAL)/i;

/** Explicit test labels fail closed even when legacy fixtures claim production booleans. */
export function hasExplicitTestRuleMarker(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return ['ruleSetId', 'version', 'jurisdiction', 'issuer', 'source'].some((key) => {
    const field = value[key];
    return typeof field === 'string' && EXPLICIT_TEST_RULE_MARKER.test(field);
  });
}

export function isProductionRuleSet(value: unknown): value is ProfessionalPackRuleSet {
  if (!isRecord(value) || hasExplicitTestRuleMarker(value)) return false;
  const effectiveFrom = value.effectiveFrom;
  const effectiveTo = value.effectiveTo;
  if (typeof effectiveFrom !== 'string' || !isCivilDate(effectiveFrom)) return false;
  if (effectiveTo !== undefined && effectiveTo !== null
    && (typeof effectiveTo !== 'string' || !isCivilDate(effectiveTo))) return false;
  if (typeof effectiveTo === 'string' && effectiveFrom > effectiveTo) return false;
  return typeof value.ruleSetId === 'string' && Boolean(value.ruleSetId)
    && typeof value.version === 'string' && Boolean(value.version)
    && typeof value.jurisdiction === 'string' && Boolean(value.jurisdiction)
    && typeof value.issuer === 'string' && Boolean(value.issuer)
    && typeof value.source === 'string' && Boolean(value.source)
    && typeof value.retrievedAt === 'string' && Boolean(value.retrievedAt)
    && value.reviewStatus === 'verified'
    && value.synthetic === false
    && value.testOnly === false
    && typeof value.hash === 'string' && SHA256.test(value.hash);
}

/** Uses only the caller-supplied civil date; the host clock never selects a rule. */
export function assertRuleSetEffectiveAt(ruleSet: ProfessionalPackRuleSet, asOf: string): void {
  if (!isCivilDate(asOf)) throw new Error('生产规则 asOf 必须是有效的 YYYY-MM-DD 日期');
  if (!isCivilDate(ruleSet.effectiveFrom)
    || (ruleSet.effectiveTo !== undefined && ruleSet.effectiveTo !== null && !isCivilDate(ruleSet.effectiveTo))
    || (ruleSet.effectiveTo !== undefined && ruleSet.effectiveTo !== null && ruleSet.effectiveFrom > ruleSet.effectiveTo)) {
    throw new Error('生产规则有效期无效');
  }
  if (asOf < ruleSet.effectiveFrom) throw new Error(`生产规则在 asOf=${asOf} 尚未生效`);
  if (ruleSet.effectiveTo && asOf > ruleSet.effectiveTo) throw new Error(`生产规则在 asOf=${asOf} 已失效`);
}

export function isVerifiedOfficialSnapshot(value: unknown): value is ProfessionalPackOfficialSourceSnapshot {
  if (!isRecord(value)) return false;
  return typeof value.source === 'string' && Boolean(value.source)
    && typeof value.finalUrl === 'string' && Boolean(value.finalUrl)
    && typeof value.capturedAt === 'string' && Boolean(value.capturedAt)
    && typeof value.contentHash === 'string' && SHA256.test(value.contentHash)
    && value.status === 'verified';
}
