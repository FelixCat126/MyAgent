import { describe, expect, it } from 'vitest';
import { comparisonToJson, comparisonToMarkdown } from './exportComparison';
import type { ComparisonResult } from './types';

function fixture(): ComparisonResult<
  Array<{ role: string; content: string }>,
  { temperature: number; nested: { enabled: boolean } }
> {
  return {
    startedAt: 1000,
    completedAt: 1800,
    elapsedMs: 800,
    messages: [{ role: 'user', content: 'Compare these answers' }],
    payload: { temperature: 0.4, nested: { enabled: true } },
    candidates: [
      {
        candidate: {
          id: 'a',
          name: 'Model A',
          pricing: { currency: 'USD', inputPerMillion: 3, outputPerMillion: 15 },
        },
        status: 'success',
        content: 'Answer A\n```ts\nconst answer = 42;\n```',
        reasoning: 'Reasoning A',
        elapsedMs: 750,
        usage: { inputTokens: 12, outputTokens: 8, totalTokens: 20 },
        estimatedCost: 0.156,
        currency: 'USD',
      },
      {
        candidate: { id: 'b', name: 'Model B' },
        status: 'error',
        content: '',
        error: 'Model B unavailable',
        elapsedMs: 300,
      },
    ],
    manualBestCandidateId: 'a',
    judge: {
      bestCandidateId: 'b',
      content: 'The judge independently prefers B.',
      reasoning: 'Judge reasoning',
      scores: { a: 6, b: 9 },
    },
  };
}

describe('comparison export', () => {
  it('exports the complete comparison as formatted JSON', () => {
    const comparison = fixture();
    const json = comparisonToJson(comparison);
    expect(JSON.parse(json)).toStrictEqual(comparison);
    expect(json).toContain('"manualBestCandidateId": "a"');
    expect(json).toContain('"bestCandidateId": "b"');
    expect(json).toContain('"estimatedCost": 0.156');
  });

  it('exports inputs, every candidate metric/output, and independent selections to Markdown', () => {
    const markdown = comparisonToMarkdown(fixture());

    expect(markdown).toContain('# 多模型对比');
    expect(markdown).toContain('Compare these answers');
    expect(markdown).toContain('"temperature": 0.4');
    expect(markdown).toContain('"nested"');
    expect(markdown).toContain('Model A (a)');
    expect(markdown).toContain('Answer A\n```ts\nconst answer = 42;\n```');
    expect(markdown).toContain('Reasoning A');
    expect(markdown).toContain('"inputTokens": 12');
    expect(markdown).toContain('"inputPerMillion": 3');
    expect(markdown).toContain('| elapsedMs | 750 |');
    expect(markdown).toContain('| estimatedCost | 0.156 |');
    expect(markdown).toContain('| currency | USD |');
    expect(markdown).toContain('Model B unavailable');
    expect(markdown).toContain('## 人工最佳\n\nModel A (a)');
    expect(markdown).toContain('"bestCandidateId": "b"');
    expect(markdown).toContain('"scores"');
  });
});
