import { describe, expect, it } from 'vitest';
import type { RuntimeTask } from './api';
import { aggregateTaskCosts, canRetryTask, collectTaskAndDescendants, taskArtifacts, taskSubmissionState } from './executionProtocol';

const task = (id: string, patch: Partial<RuntimeTask> = {}): RuntimeTask => ({
  id,
  title: id,
  kind: 'agent',
  status: 'failed',
  steps: [],
  createdAt: 1,
  updatedAt: 2,
  ...patch,
});

describe('execution protocol', () => {
  it('blocks unknown paid submissions but allows ordinary failed tasks to resume', () => {
    expect(canRetryTask(task('a'))).toBe(true);
    expect(canRetryTask(task('b', { checkpoint: { submissionStarted: true } }))).toBe(false);
    expect(taskSubmissionState(task('c', { checkpoint: { submissionStarted: true } }))).toBe('unknown');
  });

  it('collects children recursively without looping', () => {
    const tasks = [task('root'), task('child', { parentTaskId: 'root' }), task('grandchild', { parentTaskId: 'child' }), task('cycle', { parentTaskId: 'cycle' })];
    expect(collectTaskAndDescendants(tasks, 'root').map((item) => item.id)).toEqual(['root', 'child', 'grandchild']);
    expect(collectTaskAndDescendants(tasks, 'cycle').map((item) => item.id)).toEqual(['cycle']);
  });

  it('aggregates costs by currency and normalizes artifacts', () => {
    const tasks = [
      task('a', { status: 'completed', result: { estimatedCost: 0.2, currency: 'USD', localPath: '/tmp/a.docx' } }),
      task('b', { status: 'completed', result: { estimatedCost: 0.3, currency: 'USD', files: [{ path: '/tmp/b.png', name: 'B' }] } }),
      task('c', { result: { estimatedCost: 1, currency: 'CNY' } }),
    ];
    expect(aggregateTaskCosts(tasks)).toEqual({ USD: 0.5, CNY: 1 });
    expect(taskArtifacts(tasks[0])[0].name).toBe('a.docx');
    expect(taskArtifacts(tasks[1])[0].name).toBe('B');
  });

  it('shares nested artifact recognition but excludes unfinished results and pending review proposals', () => {
    const output = { path: '/tmp/report.docx', name: 'report.docx', size: 20, mimeType: 'application/docx' };
    const proposed = { path: '/tmp/proposed.pdf', size: 10 };
    const waiting = task('waiting', {
      status: 'awaiting_action',
      result: { delivery: { artifacts: [output] } },
      checkpoint: { pendingReview: { stepOutput: { output: { files: [proposed] } } } },
    });
    expect(taskArtifacts(waiting)).toEqual([]);

    const completed = task('done', {
      status: 'completed',
      result: { delivery: { artifacts: [output, output] }, pendingReview: { stepOutput: { output: proposed } } },
    });
    expect(taskArtifacts(completed)).toEqual([{ path: output.path, name: output.name, size: 20, type: 'application/docx' }]);
  });
});
