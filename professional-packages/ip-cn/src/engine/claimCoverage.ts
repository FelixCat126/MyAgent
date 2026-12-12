import type { ClaimChartRow, IpQaIssue, PatentClaim } from './types';

export interface ClaimDependencySummary {
  claimId: string;
  claimNumber: string;
  kind: 'independent' | 'dependent' | 'multiple-dependent';
  references: string[];
  hasMultipleDependentParent: boolean;
  hasMissingReference: boolean;
  hasCycle: boolean;
}

export interface ClaimCoverageSummary {
  claimId: string;
  claimNumber: string;
  totalElements: number;
  locatedElements: number;
  unlocatedElements: number;
  coverageRatio: number;
  screeningBand: 'all-located' | 'partially-located' | 'none-located';
}

export interface PatentPortfolioDiagnostics {
  dependencies: ClaimDependencySummary[];
  coverage: ClaimCoverageSummary[];
  issues: IpQaIssue[];
}

function numericClaimOrder(value: string): number | undefined {
  const n = Number.parseInt(value.trim(), 10);
  return Number.isInteger(n) && String(n) === value.trim() ? n : undefined;
}

export function analyzePatentClaimDependencies(claims: readonly PatentClaim[]): {
  dependencies: ClaimDependencySummary[];
  issues: IpQaIssue[];
} {
  const byNumber = new Map<string, PatentClaim>();
  for (const claim of claims) byNumber.set(claim.claimNumber.trim(), claim);

  const dependsMap = new Map<string, string[]>();
  const isMultipleDep = new Set<string>();
  for (const claim of claims) {
    const key = claim.claimNumber.trim();
    const refs = [...new Set((claim.references ?? []).map((r) => r.trim()).filter(Boolean))].sort();
    dependsMap.set(key, refs);
    if (refs.length > 1) isMultipleDep.add(key);
  }

  const detectCycle = (start: string): boolean => {
    const visited = new Set<string>();
    const stack = [...(dependsMap.get(start) ?? [])];
    while (stack.length > 0) {
      const current = stack.pop()!;
      if (current === start) return true;
      if (visited.has(current)) continue;
      visited.add(current);
      for (const next of dependsMap.get(current) ?? []) stack.push(next);
    }
    return false;
  };

  const dependencies: ClaimDependencySummary[] = [];
  const issues: IpQaIssue[] = [];

  for (const claim of claims) {
    const key = claim.claimNumber.trim();
    const currentNum = numericClaimOrder(key);
    const refs = dependsMap.get(key) ?? [];
    const kind: ClaimDependencySummary['kind'] =
      refs.length === 0 ? 'independent' : refs.length === 1 ? 'dependent' : 'multiple-dependent';
    const hasMissingReference = refs.some((ref) => {
      if (!byNumber.has(ref)) return true;
      const refNum = numericClaimOrder(ref);
      return currentNum !== undefined && refNum !== undefined && refNum >= currentNum;
    });
    const hasMultipleDependentParent = kind === 'multiple-dependent' && refs.some((ref) => isMultipleDep.has(ref));
    const hasCycle = detectCycle(key);

    dependencies.push({
      claimId: claim.id,
      claimNumber: key,
      kind,
      references: refs,
      hasMultipleDependentParent,
      hasMissingReference,
      hasCycle,
    });

    if (hasMultipleDependentParent) {
      issues.push({
        id: `claim-multi-on-multi:${claim.id}`,
        code: 'MULTIPLE_DEPENDENT_ON_MULTIPLE',
        severity: 'warning',
        message: `多项从属权利要求 ${key} 引用了另一多项从属权利要求，需复核是否符合专利法实施细则第22条形式要求。`,
        relatedIds: [claim.id],
      });
    }
    if (hasMissingReference) {
      issues.push({
        id: `claim-broken-ref:${claim.id}`,
        code: 'CLAIM_REFERENCE_INVALID',
        severity: 'error',
        message: `权利要求 ${key} 存在缺失或非在先权利要求引用（${refs.join(', ')}）。`,
        relatedIds: [claim.id],
      });
    }
    if (hasCycle) {
      issues.push({
        id: `claim-cycle:${claim.id}`,
        code: 'CLAIM_DEPENDENCY_CYCLE',
        severity: 'error',
        message: `权利要求 ${key} 存在循环引用链。`,
        relatedIds: [claim.id],
      });
    }
  }

  return { dependencies, issues };
}

export function summarizeClaimCoverage(
  claims: readonly PatentClaim[],
  rows: readonly ClaimChartRow[],
): ClaimCoverageSummary[] {
  const byClaim = new Map<string, ClaimChartRow[]>();
  for (const row of rows) {
    const list = byClaim.get(row.element.claimId) ?? [];
    list.push(row);
    byClaim.set(row.element.claimId, list);
  }

  return claims.map((claim) => {
    const claimRows = byClaim.get(claim.id) ?? [];
    const total = claimRows.length;
    const located = claimRows.filter((row) => row.status === 'located').length;
    const unlocated = total - located;
    const ratio = total > 0 ? Math.round((located / total) * 10000) / 10000 : 0;
    const screeningBand: ClaimCoverageSummary['screeningBand'] =
      total > 0 && located === total ? 'all-located' : located > 0 ? 'partially-located' : 'none-located';
    return {
      claimId: claim.id,
      claimNumber: claim.claimNumber,
      totalElements: total,
      locatedElements: located,
      unlocatedElements: unlocated,
      coverageRatio: ratio,
      screeningBand,
    };
  });
}

export function buildPatentPortfolioDiagnostics(
  claims: readonly PatentClaim[],
  rows: readonly ClaimChartRow[],
): PatentPortfolioDiagnostics {
  const { dependencies, issues } = analyzePatentClaimDependencies(claims);
  const coverage = summarizeClaimCoverage(claims, rows);
  return { dependencies, coverage, issues };
}
