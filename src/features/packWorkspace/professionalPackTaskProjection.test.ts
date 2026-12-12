import { describe, expect, it } from 'vitest';
import type { RuntimeTask } from '../runtime/api';
import {
  compareProfessionalPackTasks,
  professionalPackOperationUnavailableReason,
  professionalPackPublicIssues,
  professionalPackTimeline,
} from './professionalPackTaskProjection';

const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);
const classification = {
  mode: 'draft', testDraft: true, readyForFinalDelivery: false,
  ruleBasis: { kind: 'legacy-unclassified', reason: 'Test classification.' },
} as const;

function task(id: string, patch: Partial<RuntimeTask> = {}): RuntimeTask {
  return {
    id,
    title: `任务 ${id}`,
    kind: 'professional-pack',
    status: 'completed',
    origin: { packId: 'finance-cn', version: '1.3.0', releaseDigest: HASH_A, checkpointVersion: 1 },
    steps: [],
    createdAt: 1,
    updatedAt: 2,
    ...patch,
  } as RuntimeTask;
}

function metadata(operation: string, executionId: string, revision = 1): string {
  return `myagent:professional-pack-task:v1:${JSON.stringify({ operation, executionId, input: { revision } })}`;
}

function receipt(generationId: string, sha256: string, path: string): Record<string, unknown> {
  return {
    published: true,
    externalSubmission: false,
    generationId,
    revision: 2,
    classification,
    mode: classification.mode,
    testDraft: classification.testDraft,
    readyForFinalDelivery: classification.readyForFinalDelivery,
    ruleBasis: classification.ruleBasis,
    artifacts: [{ kind: 'workbook', name: 'result.xlsx', path, type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', size: 10, sha256 }],
  };
}

describe('professional pack workspace public projection', () => {
  it('marks preflight from signed execution metadata and survives lineage cycles', () => {
    const first = task('a', { parentTaskId: 'b', prompt: metadata('run', 'finance-preflight') });
    const second = task('b', { parentTaskId: 'a', prompt: metadata('revise', 'finance-revise', 2) });
    const selected = task('c', { parentTaskId: 'b', prompt: metadata('review', 'finance-review', 2) });
    const nodes = professionalPackTimeline(selected, [first, second, selected]);
    expect(nodes.map((node) => node.taskId)).toEqual(['a', 'b', 'c']);
    expect(nodes[0]).toMatchObject({ preflight: true, operation: 'run', executionId: 'finance-preflight' });
    expect(nodes[2]).toMatchObject({ operation: 'review', revision: 2 });
  });

  it('extracts only public issue fields and ignores pending checkpoint proposals', () => {
    const value = task('issues', {
      result: {
        schemaVersion: 1,
        revision: 2,
        issues: [{ id: 'issue', fingerprint: HASH_A, resolution: 'revise', severity: 'error', message: '公开异常', sourceRefs: [{ sourceId: 'source', address: 'Sheet!A1', path: '/tmp/source.xlsx', secret: 'drop' }] }],
        result: {},
      },
      checkpoint: { pendingReview: { stepOutput: { output: { issues: [{ id: 'secret-proposal' }] } } } },
    });
    expect(professionalPackPublicIssues(value)).toEqual([expect.objectContaining({
      id: 'issue', revision: 2, message: '公开异常',
      sourceRefs: [{ sourceId: 'source', address: 'Sheet!A1', path: '/tmp/source.xlsx' }],
    })]);
    expect(JSON.stringify(professionalPackPublicIssues(value))).not.toContain('secret');
  });

  it('compares public issue fingerprints and real artifact hashes without treating plans as results', () => {
    const before = task('before', {
      result: {
        schemaVersion: 1, revision: 1,
        issues: [{ id: 'same', fingerprint: 'old', status: 'pending', message: '旧异常' }],
        result: {},
        outputs: {
          prepared: { path: 'artifact', artifacts: [{ name: 'planned.xlsx', path: '/tmp/planned.xlsx' }] },
          published: receipt('generation-old', HASH_A, '/managed/old/result.xlsx'),
        },
      },
    });
    const after = task('after', {
      result: {
        schemaVersion: 1, revision: 2,
        issues: [{ id: 'same', fingerprint: 'new', status: 'pending', message: '新异常' }],
        result: {},
        outputs: { published: receipt('generation-new', HASH_B, '/managed/new/result.xlsx') },
      },
    });
    const comparison = compareProfessionalPackTasks(before, after);
    expect(comparison.issues[0]).toMatchObject({ issueId: 'same', change: 'changed' });
    expect(comparison.artifacts).toHaveLength(1);
    expect(comparison.artifacts[0]).toMatchObject({ key: 'workbook|result.xlsx', change: 'changed' });
    expect(comparison.artifacts[0].before).toMatchObject({ generationId: 'generation-old' });
    expect(comparison.artifacts[0].after).toMatchObject({ generationId: 'generation-new' });
    expect(JSON.stringify(comparison)).not.toContain('planned.xlsx');
  });

  it('does not infer artifact deletion from a node without a new publication and shares operation guards', () => {
    const before = task('published', { result: { outputs: { published: receipt('generation-old', HASH_A, '/managed/old/result.xlsx') } } });
    const after = task('reviewed', { result: { outputs: { reviewed: { issues: [] } } } });
    const comparison = compareProfessionalPackTasks(before, after);
    expect(comparison.afterHasPublications).toBe(false);
    expect(comparison.artifacts).toEqual([]);
    expect(professionalPackOperationUnavailableReason(after, 'deliver')).toBeUndefined();
    expect(professionalPackOperationUnavailableReason(task('waiting', { status: 'awaiting_action' }), 'deliver')).toContain('已完成');
    expect(professionalPackOperationUnavailableReason(task('preflight', { prompt: metadata('run', 'finance-preflight') }), 'revise')).toContain('预检');
    expect(professionalPackOperationUnavailableReason(undefined, 'run')).toBeUndefined();
  });
});
