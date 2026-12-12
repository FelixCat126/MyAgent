import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { HybridSemanticReviewPanel } from './HybridSemanticReviewPanel';
import type { HybridSemanticInput, HybridSemanticReview, SemanticReviewAPI } from './types';

const input = {
  left: { path: '/tmp/old.md', segments: [{ text: '甲方应付款。' }] },
  right: { path: '/tmp/new.md', segments: [{ text: '甲方须付款。' }] },
  diff: { leftPath: '/tmp/old.md', rightPath: '/tmp/new.md', clauses: [], changes: [] },
} as HybridSemanticInput;

function review(): HybridSemanticReview {
  return {
    version: 1, id: 'review-1', createdAt: 1, leftPath: '/tmp/old.md', rightPath: '/tmp/new.md', droppedSuggestions: 0, droppedCitations: 0, warnings: [], audit: [{ at: 1, action: 'created' }],
    suggestions: [{ id: 'suggestion-1', kind: 'paraphrase', title: '应与须', rationale: '请人工核对强度。', clauseId: 'clause-1', changeId: 'change-1', source: 'model', status: 'pending', note: '', citations: [{ side: 'left', excerpt: '甲方应付款。' }] }],
  };
}

describe('HybridSemanticReviewPanel', () => {
  it('runs, displays pending evidence, records accept/reject and exports audit', async () => {
    let current = review();
    const api: SemanticReviewAPI = {
      semanticReviewRun: vi.fn(async () => { current = review(); return { ok: true as const, review: current }; }),
      semanticReviewGet: vi.fn(async () => ({ ok: true as const, review: current })),
      semanticReviewDecide: vi.fn(async ({ suggestionId, status }) => {
        current = { ...current, suggestions: current.suggestions.map((item) => item.id === suggestionId ? { ...item, status, reviewedAt: 2 } : item) };
        return { ok: true as const, review: current };
      }),
      semanticReviewExport: vi.fn(async () => ({ ok: true as const, path: '/tmp/audit.md' })),
    };
    render(<HybridSemanticReviewPanel input={input} api={api} />);
    fireEvent.click(screen.getByRole('button', { name: '运行语义复核' }));
    expect(await screen.findByText('应与须')).toBeInTheDocument();
    expect(screen.getByTestId('status-suggestion-1')).toHaveTextContent('pending');
    expect(screen.getByText('甲方应付款。')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '接受建议 suggestion-1' }));
    await waitFor(() => expect(screen.getByTestId('status-suggestion-1')).toHaveTextContent('accepted'));
    fireEvent.click(screen.getByRole('button', { name: '拒绝建议 suggestion-1' }));
    await waitFor(() => expect(screen.getByTestId('status-suggestion-1')).toHaveTextContent('rejected'));
    fireEvent.click(screen.getByRole('button', { name: '导出审计' }));
    await waitFor(() => expect(api.semanticReviewExport).toHaveBeenCalledWith({ reviewId: 'review-1', format: 'md' }));
    expect(api.semanticReviewRun).toHaveBeenCalledWith(input);
  });
});
