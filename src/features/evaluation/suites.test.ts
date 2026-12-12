import { describe, expect, it } from 'vitest';
import { FIXED_EVALUATION_SUITES } from './suites';
import { toEvaluationHistory, type EvaluationRunResult } from './types';

describe('fixed evaluation suites and regression history', () => {
  it('provides runnable chat, code, summarization, legal and data suites', () => {
    expect(Object.keys(FIXED_EVALUATION_SUITES)).toEqual(['chat', 'code', 'summarize', 'legal', 'data']);
    for (const [kind, cases] of Object.entries(FIXED_EVALUATION_SUITES)) {
      expect(cases.length).toBeGreaterThanOrEqual(3);
      expect(new Set(cases.map((item) => item.id)).size).toBe(cases.length);
      for (const testCase of cases) {
        expect(testCase.kind).toBe(kind);
        expect(testCase.prompt.trim()).not.toBe('');
        expect(Object.keys(testCase.expected).length).toBeGreaterThan(0);
      }
    }
  });

  it('keeps compact metric history without retaining full model answers', () => {
    const result: EvaluationRunResult = {
      id: 'run-1', createdAt: 1, suiteKind: 'legal', cases: [{ id: 'c', kind: 'legal', prompt: 'p', expected: { exact: 'ok' } }],
      candidates: [{ modelId: 'm', modelName: 'model', passRate: 1, averageLatencyMs: 20, totalTokens: 10, cases: [{ caseId: 'c', status: 'pass', content: 'sensitive full answer', elapsedMs: 20 }] }],
    };
    const history = toEvaluationHistory(result, 'legal');
    expect(history.candidates[0].passRate).toBe(1);
    expect(history.candidates[0]).not.toHaveProperty('cases');
    expect(JSON.stringify(history)).not.toContain('sensitive full answer');
  });
});
