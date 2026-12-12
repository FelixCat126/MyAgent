import { isEffectiveConfirmation } from './review';
import type {
  IpQaInput,
  IpQaIssue,
  IpQaReport,
  IpQaWarning,
  IpSourceQuality,
  IpSourceRef,
  IpSourceWarning,
} from './types';

const QUALITY_CAUTION: Record<IpSourceQuality, number> = {
  original: 0,
  'verified-copy': 1,
  manual: 2,
  'unverified-copy': 3,
  ocr: 4,
  unknown: 5,
};

function addSource(target: IpSourceRef[], source: IpSourceRef | undefined): void {
  if (source) target.push(source);
}

/** Collect original source objects from every retained branch, not only successful matches. */
export function collectIpSources(input: IpQaInput): IpSourceRef[] {
  const sources: IpSourceRef[] = [];
  if (input.kind === 'patent') {
    for (const claim of input.result.claims) addSource(sources, claim.source);
    for (const material of input.result.materials) addSource(sources, material.source);
    for (const row of input.result.rows) addSource(sources, row.source);
  } else if (input.kind === 'trademark') {
    for (const sign of [input.result.left, input.result.right]) {
      sources.push(...sign.sources);
      addSource(sources, sign.image?.source);
      for (const item of sign.goods) sources.push(...item.sources);
    }
  } else {
    for (const entry of input.result.entries) sources.push(...entry.event.sources);
  }
  return sources;
}

function mergeSourceWarnings(
  previous: readonly IpSourceWarning[] | undefined,
  next: readonly IpSourceWarning[] | undefined,
): IpSourceWarning[] {
  const result = [...(previous ?? [])];
  for (const warning of next ?? []) {
    if (!result.some((candidate) => candidate.code === warning.code && candidate.message === warning.message)) {
      result.push(warning);
    }
  }
  return result;
}

function mergeSources(sources: readonly IpSourceRef[]): IpSourceRef[] {
  const byId = new Map<string, IpSourceRef>();
  for (const source of sources) {
    const existing = byId.get(source.id);
    if (!existing) {
      byId.set(source.id, { ...source, warnings: [...(source.warnings ?? [])] });
      continue;
    }
    const warnings = mergeSourceWarnings(existing.warnings, source.warnings);
    if (existing.quality !== source.quality) {
      const message = `同一来源标识存在不同质量标记：${existing.quality} / ${source.quality}；采用较谨慎标记。`;
      if (!warnings.some((warning) => warning.code === 'source-quality' && warning.message === message)) {
        warnings.push({ code: 'source-quality', message });
      }
    }
    byId.set(source.id, {
      ...existing,
      quality: QUALITY_CAUTION[existing.quality] >= QUALITY_CAUTION[source.quality] ? existing.quality : source.quality,
      ocr: Boolean(existing.ocr || source.ocr),
      truncated: Boolean(existing.truncated || source.truncated),
      warnings,
    });
  }
  return [...byId.values()].sort((left, right) => left.id.localeCompare(right.id));
}

function sourceWarnings(sources: readonly IpSourceRef[]): IpQaWarning[] {
  const warnings: IpQaWarning[] = [];
  for (const source of sources) {
    const explicit = [...(source.warnings ?? [])];
    if ((source.ocr || source.quality === 'ocr')
      && !explicit.some((warning) => warning.code === 'ocr')) {
      explicit.push({ code: 'ocr', message: '来源包含 OCR 文本，需对照原始材料复核。' });
    }
    if (source.truncated && !explicit.some((warning) => warning.code === 'truncation')) {
      explicit.push({ code: 'truncation', message: '来源被标记为截断，未定位或未知结果可能受完整性限制。' });
    }
    if ((source.quality === 'unknown' || source.quality === 'unverified-copy')
      && !explicit.some((warning) => warning.code === 'source-quality')) {
      explicit.push({ code: 'source-quality', message: `来源质量为 ${source.quality}，需复核来源可靠性。` });
    }
    for (const warning of explicit) {
      if (warnings.some((candidate) => candidate.sourceId === source.id
        && candidate.code === warning.code && candidate.message === warning.message)) continue;
      warnings.push({
        id: `source-warning:${source.id}:${warning.code}:${warnings.length}`,
        code: warning.code,
        message: warning.message,
        sourceId: source.id,
      });
    }
  }
  return warnings;
}

function uniqueIssues(issues: readonly IpQaIssue[]): IpQaIssue[] {
  return issues.filter((item, index) => issues.findIndex((candidate) =>
    candidate.id === item.id && candidate.code === item.code && candidate.message === item.message) === index);
}

function pendingReviewCount(input: IpQaInput): number {
  if (input.kind === 'patent') {
    const rows = input.result.rows.filter((row) => row.review.status === 'pending').length;
    const selected = input.result.claims.find((claim) => claim.id === input.result.selectedClaimId);
    const selectionPending = !selected || !isEffectiveConfirmation(selected.confirmation, selected.revision) ? 1 : 0;
    return rows + selectionPending;
  }
  if (input.kind === 'trademark') {
    return [input.result.left, input.result.right].filter((sign) => sign.review?.status === 'pending').length;
  }
  return input.result.entries.filter((entry) => entry.event.review?.status === 'pending').length;
}

export function runIpQa(input: IpQaInput): IpQaReport {
  const sources = mergeSources(collectIpSources(input));
  const issues = [...input.result.issues];
  if (input.kind === 'patent') {
    for (const row of input.result.rows) {
      if (row.status === 'unlocated') {
        issues.push({
          id: `unlocated:${row.id}`,
          code: 'ELEMENT_UNLOCATED',
          severity: 'info',
          message: '该候选要素未在此材料中定位；未定位不等于未具备该特征。',
          relatedIds: [row.element.id, row.materialId],
        });
      }
    }
  } else if (input.kind === 'work') {
    if (input.result.earliest.status === 'ambiguous') {
      issues.push({
        id: 'earliest-source-assertion-ambiguous',
        code: 'EARLIEST_SOURCE_ASSERTION_AMBIGUOUS',
        severity: 'warning',
        message: '多个有来源主张在各自日期精度下都可能最早，未自动任选其一。',
        relatedIds: input.result.earliest.candidates.map((candidate) => candidate.eventId),
      });
    } else if (input.result.earliest.status === 'no-sourced-date') {
      issues.push({
        id: 'earliest-source-assertion-unavailable',
        code: 'NO_SOURCED_ORDERABLE_ASSERTION',
        severity: 'info',
        message: '没有可排序的有来源日期主张；这不否定任何未提供来源或日期未知的事件。',
      });
    }
  }
  return {
    kind: input.kind,
    issues: uniqueIssues(issues),
    warnings: sourceWarnings(sources),
    sources,
    pendingReviewCount: pendingReviewCount(input),
    disclaimer: '确定性来源核查结果，仅供人工复核，不构成法律意见。',
  };
}

export const runIpCnQa = runIpQa;
