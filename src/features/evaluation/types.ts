import type { ModelConfig, TokenUsage } from '../../types';
import type { RouteKind } from '../../agent/modelRouting';

export interface EvaluationCase {
  id: string;
  kind: RouteKind | 'legal' | 'data';
  prompt: string;
  expected: {
    contains?: string[];
    notContains?: string[];
    requiredRefs?: string[];
    json?: boolean;
    exact?: string;
  };
}

export interface EvaluationCaseResult {
  caseId: string;
  status: 'pass' | 'fail' | 'error';
  content: string;
  error?: string;
  elapsedMs: number;
  usage?: TokenUsage;
  estimatedCost?: number;
  currency?: string;
  failureKind?: 'content' | 'citation' | 'json' | 'exact' | 'error';
}

export interface EvaluationCandidateResult {
  modelId: string;
  modelName: string;
  cases: EvaluationCaseResult[];
  passRate: number;
  averageLatencyMs: number;
  totalCost?: number;
  currency?: string;
  totalTokens?: number;
}

export interface EvaluationRunResult {
  id: string;
  createdAt: number;
  suiteKind?: import('./suites').EvaluationSuiteKind;
  cases: EvaluationCase[];
  candidates: EvaluationCandidateResult[];
}

export interface EvaluationHistoryEntry {
  id: string;
  createdAt: number;
  suiteKind: import('./suites').EvaluationSuiteKind;
  caseCount: number;
  candidates: Array<Omit<EvaluationCandidateResult, 'cases'>>;
}

export function toEvaluationHistory(result: EvaluationRunResult, suiteKind: EvaluationHistoryEntry['suiteKind']): EvaluationHistoryEntry {
  return {
    id: result.id, createdAt: result.createdAt, suiteKind, caseCount: result.cases.length,
    candidates: result.candidates.map(({ cases: _cases, ...candidate }) => candidate),
  };
}

export function evaluateAnswer(content: string, expected: EvaluationCase['expected']): { pass: boolean; failureKind?: EvaluationCaseResult['failureKind'] } {
  const trimmed = content.trim();
  if (expected.exact !== undefined && trimmed !== expected.exact.trim()) return { pass: false, failureKind: 'exact' };
  if (expected.contains?.some((text) => !trimmed.includes(text))) return { pass: false, failureKind: 'content' };
  if (expected.notContains?.some((text) => trimmed.includes(text))) return { pass: false, failureKind: 'content' };
  if (expected.requiredRefs?.some((ref) => !new RegExp(`\\b${ref}\\b`).test(trimmed))) return { pass: false, failureKind: 'citation' };
  if (expected.json) {
    try {
      const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1];
      const source = (fenced ?? trimmed).trim();
      const start = source.indexOf('{');
      const end = source.lastIndexOf('}');
      if (start < 0 || end <= start) return { pass: false, failureKind: 'json' };
      const parsed = JSON.parse(source.slice(start, end + 1));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { pass: false, failureKind: 'json' };
    } catch {
      return { pass: false, failureKind: 'json' };
    }
  }
  return { pass: true };
}

export function aggregateEvaluationCandidate(model: ModelConfig, cases: EvaluationCaseResult[]): EvaluationCandidateResult {
  const passed = cases.filter((item) => item.status === 'pass').length;
  const totalCost = cases.reduce((sum, item) => sum + (item.estimatedCost ?? 0), 0);
  const currency = cases.find((item) => item.currency)?.currency;
  const totalTokens = cases.reduce((sum, item) => sum + (item.usage?.totalTokens ?? 0), 0);
  return {
    modelId: model.id,
    modelName: model.name,
    cases,
    passRate: cases.length ? passed / cases.length : 0,
    averageLatencyMs: cases.length ? cases.reduce((sum, item) => sum + item.elapsedMs, 0) / cases.length : 0,
    ...(cases.some((item) => item.estimatedCost !== undefined) ? { totalCost, currency } : {}),
    totalTokens,
  };
}

export function clusterEvaluationFailures(results: EvaluationCaseResult[]): Record<string, number> {
  return results.filter((item) => item.status !== 'pass').reduce<Record<string, number>>((clusters, item) => {
    const kind = item.failureKind ?? 'error';
    clusters[kind] = (clusters[kind] ?? 0) + 1;
    return clusters;
  }, {});
}
