import { describe, expect, it } from 'vitest';
import { clusterEvaluationFailures, evaluateAnswer } from './types';

describe('evaluation answer checks', () => {
  it('validates exact content, citations and JSON structure', () => {
    expect(evaluateAnswer('测试通过', { exact: '测试通过' }).pass).toBe(true);
    expect(evaluateAnswer('事实 [K1]', { requiredRefs: ['K1'] }).pass).toBe(true);
    expect(evaluateAnswer('事实 [K9]', { requiredRefs: ['K1'] })).toMatchObject({ pass: false, failureKind: 'citation' });
    expect(evaluateAnswer('{"ok":true}', { json: true }).pass).toBe(true);
    expect(evaluateAnswer('not json', { json: true })).toMatchObject({ pass: false, failureKind: 'json' });
  });

  it('clusters failures without hiding errors', () => {
    expect(clusterEvaluationFailures([
      { caseId: 'a', status: 'fail', content: '', elapsedMs: 1, failureKind: 'json' },
      { caseId: 'b', status: 'error', content: '', elapsedMs: 1, failureKind: 'error' },
    ])).toEqual({ json: 1, error: 1 });
  });
});
