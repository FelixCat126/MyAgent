import { isEffectiveConfirmation, pendingReview } from './review';
import type {
  ClaimCandidateBoundary,
  ClaimChartRow,
  ClaimComparisonMaterial,
  ClaimElement,
  ClaimSegmentationResult,
  IpQaIssue,
  ManualClaimLocation,
  PatentClaim,
  PatentClaimChartInput,
  PatentClaimChartResult,
} from './types';

interface DelimiterFrame {
  close: string;
}

interface NormalizedToken {
  value: string;
  start: number;
  end: number;
}

interface NormalizedWithMap {
  value: string;
  starts: number[];
  ends: number[];
}

const OPEN_TO_CLOSE: Readonly<Record<string, string>> = {
  '(': ')',
  '（': '）',
  '[': ']',
  '【': '】',
  '{': '}',
  '｛': '｝',
  '<': '>',
  '〈': '〉',
  '《': '》',
  '“': '”',
  '‘': '’',
  '「': '」',
  '『': '』',
};

const CJK = /[\u3400-\u9fff\uf900-\ufaff]/u;

function issue(
  id: string,
  code: string,
  severity: IpQaIssue['severity'],
  message: string,
  relatedIds: readonly string[] = [],
): IpQaIssue {
  return { id, code, severity, message, ...(relatedIds.length ? { relatedIds } : {}) };
}

function hasLater(text: string, character: string, offset: number): boolean {
  return text.indexOf(character, offset + 1) >= 0;
}

/**
 * Split only at top-level semicolons. Bracketed, quoted and angle-parameter
 * semicolons remain in their candidate. No linguistic feature inference occurs.
 */
export function segmentPatentClaim(claim: PatentClaim): ClaimSegmentationResult {
  const text = claim.text;
  const stack: DelimiterFrame[] = [];
  const boundaries: ClaimCandidateBoundary[] = [];
  const candidates: ClaimElement[] = [];
  let candidateStart = 0;

  const pushCandidate = (rawStart: number, rawEnd: number): void => {
    let start = rawStart;
    let end = rawEnd;
    while (start < end && /\s/u.test(text[start])) start += 1;
    while (end > start && /\s/u.test(text[end - 1])) end -= 1;
    if (start === end) return;
    const index = candidates.length;
    candidates.push({
      id: `${claim.id}:element:${index}`,
      claimId: claim.id,
      claimNumber: claim.claimNumber,
      index,
      text: text.slice(start, end),
      start,
      end,
      source: claim.source,
    });
  };

  for (let offset = 0; offset < text.length; offset += 1) {
    const character = text[offset];
    const top = stack[stack.length - 1];

    if ((character === '"' || character === "'")) {
      if (top?.close === character) stack.pop();
      else if (hasLater(text, character, offset)) stack.push({ close: character });
      continue;
    }
    if (top?.close === character) {
      stack.pop();
      continue;
    }
    const close = OPEN_TO_CLOSE[character];
    if (close !== undefined) {
      const spacedComparison = character === '<'
        && /\s/u.test(text[offset - 1] ?? '')
        && /\s/u.test(text[offset + 1] ?? '');
      // An unmatched opener or a spaced comparison operator is literal text.
      if (!spacedComparison && hasLater(text, close, offset)) stack.push({ close });
      continue;
    }
    if ((character === ';' || character === '；') && stack.length === 0) {
      boundaries.push({ delimiter: character, offset });
      pushCandidate(candidateStart, offset);
      candidateStart = offset + 1;
    }
  }
  pushCandidate(candidateStart, text.length);

  return {
    patentId: claim.patentId,
    claimId: claim.id,
    originalText: text,
    candidates,
    boundaries,
    references: [...(claim.references ?? [])],
  };
}

export function segmentClaimCandidates(claim: PatentClaim): ClaimElement[] {
  return segmentPatentClaim(claim).candidates;
}

export interface PatentClaimReferenceResolution {
  claimId: string;
  resolved: PatentClaim[];
  missingClaimNumbers: string[];
  crossPatentClaimNumbers: string[];
}

/** Resolve explicit claim-number references without copying referenced text into candidates. */
export function resolvePatentClaimReferences(
  claim: PatentClaim,
  claims: readonly PatentClaim[],
): PatentClaimReferenceResolution {
  const resolved: PatentClaim[] = [];
  const missingClaimNumbers: string[] = [];
  const crossPatentClaimNumbers: string[] = [];
  const seen = new Set<string>();
  for (const number of claim.references ?? []) {
    const samePatent = claims.filter((candidate) =>
      candidate.patentId === claim.patentId && candidate.claimNumber === number);
    if (samePatent.length === 0) {
      if (claims.some((candidate) => candidate.claimNumber === number)) crossPatentClaimNumbers.push(number);
      else missingClaimNumbers.push(number);
    }
    for (const target of samePatent) {
      if (!seen.has(target.id)) {
        seen.add(target.id);
        resolved.push(target);
      }
    }
  }
  return { claimId: claim.id, resolved, missingClaimNumbers, crossPatentClaimNumbers };
}

function isCjk(value: string | undefined): boolean {
  return value !== undefined && CJK.test(value);
}

/** Explicit NFKC + whitespace normalization, with a map back to original UTF-16 offsets. */
function normalizeWithMap(text: string): NormalizedWithMap {
  const tokens: NormalizedToken[] = [];
  let originalOffset = 0;
  for (const character of text) {
    const originalEnd = originalOffset + character.length;
    for (const normalizedCharacter of character.normalize('NFKC')) {
      tokens.push({ value: normalizedCharacter, start: originalOffset, end: originalEnd });
    }
    originalOffset = originalEnd;
  }

  const compact: NormalizedToken[] = [];
  for (let index = 0; index < tokens.length;) {
    if (!/^\s+$/u.test(tokens[index].value)) {
      compact.push(tokens[index]);
      index += 1;
      continue;
    }
    let end = index + 1;
    while (end < tokens.length && /^\s+$/u.test(tokens[end].value)) end += 1;
    const previous = compact[compact.length - 1]?.value;
    const next = tokens[end]?.value;
    if (previous !== undefined && next !== undefined && !(isCjk(previous) && isCjk(next))) {
      compact.push({ value: ' ', start: tokens[index].start, end: tokens[end - 1].end });
    }
    index = end;
  }

  const starts: number[] = [];
  const ends: number[] = [];
  let value = '';
  for (const token of compact) {
    value += token.value;
    for (let offset = 0; offset < token.value.length; offset += 1) {
      starts.push(token.start);
      ends.push(token.end);
    }
  }
  return { value, starts, ends };
}

export function normalizeClaimTextForComparison(text: string): string {
  return normalizeWithMap(text).value;
}

interface MaterialLocation {
  basis: 'verbatim' | 'normalized-verbatim';
  excerpt: string;
}

function locateVerbatim(element: ClaimElement, material: ClaimComparisonMaterial): MaterialLocation | undefined {
  const offset = material.text.indexOf(element.text);
  if (offset < 0 || element.text.length === 0) return undefined;
  return {
    basis: 'verbatim',
    excerpt: material.text.slice(offset, offset + element.text.length),
  };
}

function locateNormalized(
  element: ClaimElement,
  material: ClaimComparisonMaterial,
): MaterialLocation | undefined {
  const needle = normalizeWithMap(element.text).value;
  if (!needle) return undefined;
  const haystack = normalizeWithMap(material.text);
  const offset = haystack.value.indexOf(needle);
  if (offset < 0) return undefined;
  const endOffset = offset + needle.length - 1;
  return {
    basis: 'normalized-verbatim',
    excerpt: material.text.slice(haystack.starts[offset], haystack.ends[endOffset]),
  };
}

function findManualLocation(
  element: ClaimElement,
  material: ClaimComparisonMaterial,
  claim: PatentClaim,
  locations: readonly ManualClaimLocation[],
  issues: IpQaIssue[],
): ManualClaimLocation | undefined {
  const matches = locations.filter((location) =>
    location.elementId === element.id && location.materialId === material.id);
  if (matches.length > 1) {
    issues.push(issue(
      `manual-location-ambiguous:${element.id}:${material.id}`,
      'MANUAL_LOCATION_AMBIGUOUS',
      'warning',
      '同一候选要素和材料存在多个人工定位；未自动选用。',
      [element.id, material.id],
    ));
    return undefined;
  }
  const location = matches[0];
  if (!location) return undefined;
  if (location.claimRevision !== claim.revision || location.materialRevision !== material.revision
    || !isEffectiveConfirmation(location.confirmation, claim.revision)) {
    issues.push(issue(
      `manual-location-stale:${element.id}:${material.id}`,
      'MANUAL_LOCATION_NOT_CONFIRMED_FOR_REVISION',
      'warning',
      '人工定位未对当前权利要求及材料修订完成确认，未作为人工定位采用。',
      [element.id, material.id],
    ));
    return undefined;
  }
  return location;
}

/** Build a source-location chart for exactly one explicitly selected and confirmed independent claim. */
export function buildPatentClaimChart(input: PatentClaimChartInput): PatentClaimChartResult {
  const issues: IpQaIssue[] = [];
  const normalization = input.normalization ?? 'none';
  const base = {
    kind: 'patent' as const,
    patentId: input.patentId,
    claims: input.claims,
    materials: input.materials,
    ...(input.selectedClaimId ? { selectedClaimId: input.selectedClaimId } : {}),
    normalization,
    disclaimer: '仅生成候选分段和来源定位；未定位不等于未具备该特征。' as const,
  };
  if (input.claims.length === 0) {
    issues.push(issue('claims-empty', 'PATENT_CLAIMS_REQUIRED', 'error', '未提供权利要求。'));
    return { ...base, rows: [], issues };
  }
  const foreignClaims = input.claims.filter((claim) => claim.patentId !== input.patentId);
  if (foreignClaims.length) {
    issues.push(issue(
      'claims-single-patent',
      'SINGLE_PATENT_REQUIRED',
      'error',
      '一次对照只能包含同一件专利的权利要求。',
      foreignClaims.map((claim) => claim.id),
    ));
    return { ...base, rows: [], issues };
  }
  const claimIds = new Set<string>();
  const duplicateIds = input.claims.filter((claim) => {
    if (claimIds.has(claim.id)) return true;
    claimIds.add(claim.id);
    return false;
  });
  if (duplicateIds.length) {
    issues.push(issue(
      'claims-duplicate-id',
      'DUPLICATE_CLAIM_ID',
      'error',
      '权利要求标识重复，未生成对照表。',
      duplicateIds.map((claim) => claim.id),
    ));
    return { ...base, rows: [], issues };
  }

  const independent = input.claims.filter((claim) => claim.kind === 'independent');
  if (!input.selectedClaimId) {
    const multiple = independent.length > 1;
    issues.push(issue(
      'claim-selection-required',
      multiple ? 'MULTIPLE_INDEPENDENT_CLAIMS_REQUIRE_SELECTION' : 'CLAIM_SELECTION_REQUIRED',
      'error',
      multiple ? '存在多项独立权利要求；不得自动选择，请由用户明确选择并确认一项。' : '请由用户明确选择并确认一项独立权利要求。',
      independent.map((claim) => claim.id),
    ));
    return { ...base, rows: [], issues };
  }

  const selected = input.claims.find((claim) => claim.id === input.selectedClaimId);
  if (!selected) {
    issues.push(issue('claim-selection-missing', 'SELECTED_CLAIM_NOT_FOUND', 'error', '所选权利要求不存在。', [input.selectedClaimId]));
    return { ...base, rows: [], issues };
  }
  if (selected.kind !== 'independent') {
    issues.push(issue('claim-not-independent', 'INDEPENDENT_CLAIM_REQUIRED', 'error', '对照对象必须是用户确认的一项独立权利要求。', [selected.id]));
    return { ...base, rows: [], issues };
  }
  if (!isEffectiveConfirmation(selected.confirmation, selected.revision)) {
    issues.push(issue(
      'claim-confirmation-required',
      'CLAIM_CONFIRMATION_REQUIRED_FOR_REVISION',
      'error',
      '所选独立权利要求未对当前修订完成用户确认。',
      [selected.id],
    ));
    return { ...base, rows: [], issues };
  }
  if (input.materials.length === 0) {
    issues.push(issue('materials-empty', 'COMPARISON_MATERIAL_REQUIRED', 'error', '未提供对照材料。', [selected.id]));
  }
  const materialIds = new Set<string>();
  for (const material of input.materials) {
    if (materialIds.has(material.id)) {
      issues.push(issue(
        `material-duplicate:${material.id}`,
        'DUPLICATE_MATERIAL_ID',
        'error',
        '对照材料标识重复；相关行未生成。',
        [material.id],
      ));
    }
    materialIds.add(material.id);
  }

  const segmentation = segmentPatentClaim(selected);
  if (segmentation.candidates.length === 0) {
    issues.push(issue('claim-candidates-empty', 'NO_CLAIM_CANDIDATES', 'warning', '完整权利要求文本中没有可生成的非空候选分段。', [selected.id]));
  }
  const rows: ClaimChartRow[] = [];
  for (const element of segmentation.candidates) {
    for (const material of input.materials) {
      if (input.materials.filter((candidate) => candidate.id === material.id).length > 1) continue;
      const rowId = `${element.id}:${material.id}`;
      const manual = findManualLocation(element, material, selected, input.manualLocations ?? [], issues);
      if (manual) {
        rows.push({
          id: rowId,
          element,
          materialId: material.id,
          status: 'located',
          basis: 'manual',
          materialExcerpt: manual.excerpt,
          source: manual.source,
          review: manual.confirmation,
        });
        continue;
      }
      const located = locateVerbatim(element, material)
        ?? (normalization === 'nfkc-whitespace' ? locateNormalized(element, material) : undefined);
      rows.push(located ? {
        id: rowId,
        element,
        materialId: material.id,
        status: 'located',
        basis: located.basis,
        materialExcerpt: located.excerpt,
        source: material.source,
        review: pendingReview(selected.revision),
      } : {
        id: rowId,
        element,
        materialId: material.id,
        status: 'unlocated',
        review: pendingReview(selected.revision),
        note: '未定位不等于未具备该特征。',
      });
    }
  }
  return { ...base, segmentation, rows, issues };
}

export const createClaimChart = buildPatentClaimChart;
export const buildClaimChart = buildPatentClaimChart;
