import { describe, expect, it } from 'vitest';
import type { RuntimeTask } from '../runtime/api';
import { collectProfessionalBusinessIssues, groupProfessionalBusinessIssues } from './professionalIssues';

function task({
  id,
  parentTaskId,
  revision,
  issues,
  updatedAt,
  status = 'completed',
}: {
  id: string;
  parentTaskId?: string;
  revision: number;
  issues?: Array<Record<string, unknown>>;
  updatedAt: number;
  status?: RuntimeTask['status'];
}): RuntimeTask {
  return {
    id,
    ...(parentTaskId ? { parentTaskId } : {}),
    title: `任务 ${id}`,
    kind: 'professional-pack',
    status,
    origin: { packId: 'finance-cn', version: '1.3.0', releaseDigest: 'a'.repeat(64), checkpointVersion: 1 },
    workspaceId: 'matter-1',
    steps: [],
    createdAt: updatedAt - 1,
    updatedAt,
    result: { schemaVersion: 1, revision, issues, result: { issues } },
    prompt: '不得进入聚合的敏感输入',
  } as RuntimeTask;
}

describe('professional business issue aggregation', () => {
  it('deduplicates inherited issues and supersedes old revisions without reading checkpoints', () => {
    const pending = { id: 'partial', fingerprint: 'f1', severity: 'warning', resolution: 'review', status: 'pending', message: '部分匹配', sourceRefs: [{ sourceId: 'invoice', address: '发票!A2' }] };
    const tasks = [
      task({ id: 'run', revision: 1, issues: [pending], updatedAt: 10 }),
      task({ id: 'review', parentTaskId: 'run', revision: 1, issues: [{ ...pending, status: 'reviewed' }], updatedAt: 20 }),
      task({ id: 'revise', parentTaskId: 'review', revision: 2, issues: [], updatedAt: 30 }),
      task({ id: 'awaiting', revision: 1, issues: [pending], updatedAt: 40, status: 'awaiting_action' }),
    ];
    const items = collectProfessionalBusinessIssues(tasks);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ taskId: 'review', current: false, pending: false });
    expect(items[0].issue.sourceRefs[0]).toEqual({ sourceId: 'invoice', address: '发票!A2' });
    expect(JSON.stringify(items)).not.toContain('敏感输入');
  });

  it('keeps revise-required work pending and groups unknown severity honestly', () => {
    const items = collectProfessionalBusinessIssues([
      task({ id: 'run', revision: 1, updatedAt: 10, issues: [
        { id: 'mapping', resolution: 'revise', status: 'reviewed', message: '映射必须修订' },
        { id: 'warning', resolution: 'review', status: 'pending', severity: 'error', message: '高风险错误' },
      ] }),
    ]);
    expect(items.find((item) => item.issue.id === 'mapping')?.pending).toBe(true);
    const groups = groupProfessionalBusinessIssues(items);
    expect(groups.map((group) => group.key)).toEqual(['revise', 'high']);
    expect(groups[0]?.label).toBe('必须修订');
    expect(groups[1]?.label).toBe('高风险');
  });

  it('keeps different issue fingerprints and latest lineage revision separate', () => {
    const first = { id: 'same', fingerprint: 'old', resolution: 'review', status: 'pending', message: '旧指纹' };
    const second = { id: 'same', fingerprint: 'new', resolution: 'review', status: 'pending', message: '新指纹' };
    const items = collectProfessionalBusinessIssues([
      task({ id: 'run', revision: 1, issues: [first], updatedAt: 10 }),
      task({ id: 'revise', parentTaskId: 'run', revision: 2, issues: [second], updatedAt: 20 }),
    ]);
    expect(items).toHaveLength(2);
    expect(items.find((item) => item.issue.fingerprint === 'old')?.current).toBe(false);
    expect(items.find((item) => item.issue.fingerprint === 'new')).toMatchObject({ current: true, pending: true });
  });
  it('keeps lineage rooted through an interrupted parent without publishing that parent issues', () => {
    const items = collectProfessionalBusinessIssues([
      task({ id: 'run', revision: 1, issues: [{ id: 'old', status: 'pending', message: '旧 revision' }], updatedAt: 10 }),
      task({ id: 'interrupted', parentTaskId: 'run', revision: 2, issues: [{ id: 'sealed', status: 'pending', message: '不得发布' }], updatedAt: 20, status: 'interrupted' }),
      task({ id: 'completed-child', parentTaskId: 'interrupted', revision: 2, issues: [{ id: 'new', status: 'pending', message: '当前 revision' }], updatedAt: 30 }),
    ]);
    expect(items.map((item) => item.issue.id).sort()).toEqual(['new', 'old']);
    expect(items.find((item) => item.issue.id === 'new')).toMatchObject({ current: true, pending: true });
    expect(items.find((item) => item.issue.id === 'old')?.current).toBe(false);
  });
});
