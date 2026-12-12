import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RuntimeTask } from '../runtime/api';
import type { SemanticDiffResult } from '../semanticDiff/types';
import { useEvidenceStore } from '../evidenceGraph/store';
import { PackRevisionComparison } from './PackRevisionComparison';
import type { ProfessionalPackTimelineNode } from './professionalPackTaskProjection';

const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);
const classification = { mode: 'draft', testDraft: true, readyForFinalDelivery: false, ruleBasis: { kind: 'legacy-unclassified', reason: 'Test.' } } as const;

function task(id: string, sha256: string): RuntimeTask {
  return {
    id, title: id, kind: 'professional-pack', status: 'completed',
    origin: { packId: 'finance-cn', version: '1.3.0', releaseDigest: HASH_A, checkpointVersion: 1 },
    steps: [], createdAt: 1, updatedAt: 2,
    result: {
      schemaVersion: 1, revision: id === 'old' ? 1 : 2,
      issues: [{ id: 'same', fingerprint: id, status: 'pending', message: `${id} 异常` }],
      result: {},
      outputs: {
        published: {
          published: true, externalSubmission: false, generationId: `generation-${id}`, revision: id === 'old' ? 1 : 2,
          classification, mode: classification.mode, testDraft: classification.testDraft,
          readyForFinalDelivery: classification.readyForFinalDelivery, ruleBasis: classification.ruleBasis,
          artifacts: [{ kind: 'workbook', name: 'result.xlsx', path: `/managed/${id}/result.xlsx`, type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', size: 10, sha256 }],
        },
      },
    },
  } as RuntimeTask;
}

function node(id: string, sha256: string): ProfessionalPackTimelineNode {
  const value = task(id, sha256);
  return { task: value, taskId: id, operation: 'deliver', executionId: 'finance-deliver', preflight: false, revision: id === 'old' ? 1 : 2, status: 'completed' };
}

const semanticResult = {
  incomplete: false,
  leftPath: '/managed/old/result.xlsx', rightPath: '/managed/new/result.xlsx',
  summary: { clausesAdded: 0, clausesDeleted: 0, clausesModified: 0, semanticChanges: 0, tableCellChanges: 0, errors: 0, reviews: 0, warnings: 0 },
  changes: [], issues: [], clauses: [], tables: [], files: [], warnings: [],
} as SemanticDiffResult;

describe('PackRevisionComparison', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useEvidenceStore.setState({ bundles: [], activeMatterId: undefined });
  });

  it('compares real publication paths on demand without registering another evidence bundle', async () => {
    const compare = vi.spyOn(window.electron, 'semanticDiffCompare').mockResolvedValue({ ok: true, result: semanticResult });
    render(<PackRevisionComparison nodes={[node('old', HASH_A), node('new', HASH_B)]} />);
    expect(screen.getByText('new 异常')).toBeInTheDocument();
    expect(screen.queryByTestId('semantic-diff-result-view')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '语义比较 workbook|result.xlsx' }));
    await waitFor(() => expect(compare).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      leftPath: '/managed/old/result.xlsx', rightPath: '/managed/new/result.xlsx',
    })));
    expect(await screen.findByTestId('semantic-diff-result-view')).toBeInTheDocument();
    expect(useEvidenceStore.getState().bundles).toEqual([]);
  });
});
