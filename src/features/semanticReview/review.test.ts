import { describe, expect, it } from 'vitest';
import type { SemanticDiffResult, SemanticDocument } from '../semanticDiff/types';
import { createHybridSemanticReview, decideSemanticReviewSuggestion, parseSemanticReviewModelOutput, semanticDiffSnapshot, verifySemanticReviewCandidates } from './review';
import { semanticReviewAuditToMarkdown } from './audit';
import type { HybridSemanticInput, SemanticReviewCandidate } from './types';

export function semanticReviewFixture(): HybridSemanticInput {
  const left: SemanticDocument = { path: '/tmp/old.md', segments: [{ id: 'old-1', text: '第一条 甲方应支付人民币一千元。', line: 1 }] };
  const right: SemanticDocument = { path: '/tmp/new.md', segments: [{ id: 'new-1', text: '第一条 甲方应支付人民币1000元。', line: 1 }] };
  const change = {
    id: 'change-1', clauseId: 'clause-1', category: 'amount' as const, changeType: 'modified' as const, field: 'payment',
    left: { value: '一千元', anchor: { side: 'left' as const, path: left.path, line: 1, excerpt: left.segments[0].text } },
    right: { value: '1000元', anchor: { side: 'right' as const, path: right.path, line: 1, excerpt: right.segments[0].text } },
    normalizedLeft: '1000', normalizedRight: '1000', currencyLeft: 'CNY', currencyRight: 'CNY',
  };
  const diff: SemanticDiffResult = {
    leftPath: left.path, rightPath: right.path,
    clauses: [{ id: 'clause-1', changeType: 'modified', left: { text: left.segments[0].text, anchor: change.left.anchor }, right: { text: right.segments[0].text, anchor: change.right.anchor }, changes: [change] }],
    changes: [change], tables: [], files: [], issues: [], warnings: [], incomplete: false,
    summary: { clausesAdded: 0, clausesDeleted: 0, clausesModified: 1, semanticChanges: 1, tableCellChanges: 0, fileChanges: 0, errors: 0, reviews: 0, warnings: 0 },
    disclaimer: '本结果由确定性规则生成，仅供复核，不构成法律意见；未识别不等于不存在问题。',
  };
  return { left, right, diff };
}

export function validCandidate(): SemanticReviewCandidate {
  return {
    kind: 'amount-basis', title: '核对金额表达', rationale: '中文大写与数字表达可能同义。', clauseId: 'clause-1', changeId: 'change-1', source: 'model',
    citations: [{ side: 'left', excerpt: '人民币一千元', path: '/tmp/old.md' }, { side: 'right', excerpt: '人民币1000元', path: '/tmp/new.md' }],
  };
}

describe('verifiable hybrid semantic review', () => {
  it('drops dangling ids, wrong-side and fabricated excerpts without changing valid evidence', () => {
    const input = semanticReviewFixture();
    const result = verifySemanticReviewCandidates(input, [
      validCandidate(),
      { ...validCandidate(), clauseId: 'invented' },
      { ...validCandidate(), changeId: 'invented' },
      { ...validCandidate(), citations: [{ side: 'left', excerpt: '人民币1000元' }] },
      { ...validCandidate(), rationale: '另一条部分有效的建议。', citations: [{ side: 'right', excerpt: '不存在的原文' }, { side: 'left', excerpt: '甲方应支付' }] },
    ]);
    expect(result.suggestions).toHaveLength(2);
    expect(result.droppedSuggestions).toBe(3);
    expect(result.droppedCitations).toBe(2);
    expect(result.suggestions[0].citations.map((item) => item.excerpt)).toEqual(['人民币一千元', '人民币1000元']);
  });

  it('forces every suggestion to pending and only records explicit human decisions', () => {
    const input = semanticReviewFixture();
    const snapshot = semanticDiffSnapshot(input.diff);
    const review = createHybridSemanticReview(input, [{ ...validCandidate(), status: 'accepted' } as SemanticReviewCandidate], { id: 'review-1', now: 10 });
    expect(review.suggestions.length).toBeGreaterThan(0);
    expect(review.suggestions.every((suggestion) => suggestion.status === 'pending' && !suggestion.reviewedAt)).toBe(true);
    const id = review.suggestions[0].id;
    const accepted = decideSemanticReviewSuggestion(review, { suggestionId: id, status: 'accepted', note: '已核对' }, 20);
    const rejected = decideSemanticReviewSuggestion(accepted, { suggestionId: id, status: 'rejected' }, 30);
    expect(review.suggestions[0].status).toBe('pending');
    expect(accepted.suggestions[0]).toMatchObject({ status: 'accepted', reviewedAt: 20, note: '已核对' });
    expect(rejected.suggestions[0]).toMatchObject({ status: 'rejected', reviewedAt: 30 });
    expect(semanticDiffSnapshot(input.diff)).toBe(snapshot);
    expect(semanticReviewAuditToMarkdown(rejected)).toContain('不会自动修改 SemanticDiffResult');
    expect(rejected.audit.map((event) => event.action)).toEqual(['created', 'accepted', 'rejected']);
  });

  it('parses fenced model JSON and marks candidates as model sourced', () => {
    const candidates = parseSemanticReviewModelOutput(`\`\`\`json\n{"suggestions":[${JSON.stringify(validCandidate())}]}\n\`\`\``);
    expect(candidates).toHaveLength(1);
    expect(candidates[0].source).toBe('model');
  });
});
