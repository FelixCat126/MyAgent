import { describe, expect, it } from 'vitest';
import type { ComparisonRun } from '../compare/types';
import { buildModelRecommendations } from './recommendations';

const candidate = (id: string, elapsedMs: number, estimatedCost?: number) => ({
  candidate: { id, name: id.toUpperCase(), pricing: { currency: 'USD' } },
  status: 'success' as const,
  content: id,
  elapsedMs,
  estimatedCost,
  currency: estimatedCost === undefined ? undefined : 'USD',
});
const run = (id: string, best: string, taskKind: 'chat' | 'code' = 'chat'): ComparisonRun => ({
  id,
  status: 'completed',
  taskKind,
  startedAt: 1,
  completedAt: 2,
  elapsedMs: 1,
  messages: [],
  manualBestCandidateId: best,
  candidates: [candidate('a', 1000, 0.1), candidate('b', 2000, 0.2)],
});

describe('routing recommendations', () => {
  it('aggregates review outcomes with explainable metrics and filters task kind', () => {
    const recommendations = buildModelRecommendations([run('1', 'a'), run('2', 'b'), run('3', 'b'), run('4', 'a', 'code')], 'chat');
    expect(recommendations[0]).toMatchObject({ modelId: 'b', samples: 3, wins: 2 });
    expect(recommendations[0].winRate).toBeCloseTo(2 / 3);
    expect(recommendations[0].averageElapsedMs).toBe(2000);
    expect(recommendations[0].reason).toContain('3 次');
    expect(buildModelRecommendations([run('1', 'a', 'code')], 'code')[0].samples).toBe(1);
  });

  it('uses judge best only when no manual best exists', () => {
    const input = run('1', 'a');
    input.manualBestCandidateId = undefined;
    input.judge = { modelId: 'j', modelName: 'judge', status: 'completed', content: '', bestCandidateId: 'b' };
    expect(buildModelRecommendations([input], 'chat')[0].modelId).toBe('b');
  });
});
