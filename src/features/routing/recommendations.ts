import type { ComparisonRun } from '../compare/types';

export type ComparisonTaskKind = 'chat' | 'code' | 'summarize';

export interface ModelRecommendation {
  modelId: string;
  modelName: string;
  samples: number;
  wins: number;
  winRate: number;
  averageElapsedMs: number;
  averageCost?: number;
  currency?: string;
  reason: string;
}

export function buildModelRecommendations(runs: readonly ComparisonRun[], kind: ComparisonTaskKind): ModelRecommendation[] {
  const relevant = runs.filter((run) => run.status === 'completed' && (run.taskKind ?? 'chat') === kind);
  const scoredRuns = relevant.filter((run) => run.manualBestCandidateId || run.judge?.bestCandidateId);
  const output: ModelRecommendation[] = [];
  const ids = new Set(relevant.flatMap((run) => run.candidates.map((candidate) => candidate.candidate.id)));
  for (const modelId of ids) {
    const candidates = relevant.flatMap((run) => run.candidates.filter((candidate) => candidate.candidate.id === modelId));
    if (!candidates.length) continue;
    const wins = scoredRuns.filter((run) => run.manualBestCandidateId === modelId || (!run.manualBestCandidateId && run.judge?.bestCandidateId === modelId)).length;
    const samples = scoredRuns.length;
    const elapsed = candidates.reduce((sum, candidate) => sum + candidate.elapsedMs, 0) / candidates.length;
    const costs = candidates.filter((candidate) => typeof candidate.estimatedCost === 'number');
    const averageCost = costs.length ? costs.reduce((sum, candidate) => sum + (candidate.estimatedCost ?? 0), 0) / costs.length : undefined;
    const currency = costs[0]?.currency;
    const modelName = candidates[0].candidate.name;
    output.push({
      modelId,
      modelName,
      samples,
      wins,
      winRate: samples ? wins / samples : 0,
      averageElapsedMs: elapsed,
      averageCost,
      currency,
      reason: `${samples} 次已评审对比中胜出 ${wins} 次，平均耗时 ${(elapsed / 1000).toFixed(2)}s${averageCost !== undefined ? `，平均估算费用 ${currency ?? ''} ${averageCost.toFixed(6)}` : ''}`,
    });
  }
  return output.sort((a, b) => b.winRate - a.winRate || b.wins - a.wins || a.averageElapsedMs - b.averageElapsedMs || (a.averageCost ?? Infinity) - (b.averageCost ?? Infinity));
}
