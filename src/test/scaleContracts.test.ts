// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { compareSemanticDocuments } from '../features/semanticDiff/engine';
import type { SemanticDocument } from '../features/semanticDiff/types';

function largeDocument(path: string, amount: string): SemanticDocument {
  return {
    path,
    segments: Array.from({ length: 150 }, (_, index) => [
      { text: `第${index + 1}条 付款与交付`, line: index * 2 + 1 },
      { text: `甲方应在${index + 1}日内支付${amount}并交付设备。`, line: index * 2 + 2 },
    ]).flat(),
  };
}

describe('large document quality baseline', () => {
  it('compares 300 structured clauses within the baseline budget and preserves anchors', () => {
    const startedAt = Date.now();
    const result = compareSemanticDocuments(largeDocument('/tmp/large-old.md', '100元'), largeDocument('/tmp/large-new.md', '120元'));
    expect(result.clauses.length).toBe(150);
    expect(result.changes.length).toBeGreaterThan(100);
    expect(result.changes[0].left?.anchor.line).toBeGreaterThan(0);
    expect(Date.now() - startedAt).toBeLessThan(10_000);
  });
});
