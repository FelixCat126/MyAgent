import { describe, expect, it } from 'vitest';
import type { WebResearchReport } from '../research/types';
import {
  buildMatterTimeline,
  collectMatterArtifacts,
  collectResearchReports,
  filterMatterSessions,
  filterMatterTasks,
  isUnfinishedTask,
  taskFileArtifacts,
  type MatterSession,
  type MatterTask,
} from './selectors';
import type { Matter } from './types';

function session(id: string, workspaceId?: string): MatterSession {
  return { id, title: `会话 ${id}`, workspaceId, messages: [], createdAt: 1, updatedAt: 10 };
}

function task(id: string, patch: Partial<MatterTask> = {}): MatterTask {
  return {
    id,
    title: `任务 ${id}`,
    kind: 'agent',
    status: 'completed',
    steps: [],
    createdAt: 1,
    updatedAt: 20,
    ...patch,
  };
}

const report: WebResearchReport = {
  id: 'report-1',
  goal: 'Alpha',
  createdAt: 30,
  summary: '摘要',
  findings: [],
  sources: [{
    ref: 'W1', requestedUrl: 'https://example.test', url: 'https://example.test', title: '来源', text: '正文', excerpt: '摘录',
    contentHash: 'hash', capturedAt: 31, screenshotPath: '/tmp/source.png', domPath: '/tmp/source.html', textPath: '/tmp/source.txt',
    links: [], depth: 0, origin: 'search', warnings: [],
  }],
  steps: [], warnings: [], incomplete: false, synthesis: 'evidence-only',
};

const matter: Matter = { id: 'matter-a', title: 'A', kind: 'case', description: '', status: 'active', createdAt: 1, updatedAt: 1 };

describe('matter workspace filtering', () => {
  it('matches only direct session.workspaceId and direct/checkpoint task.workspaceId', () => {
    const sessions = [session('direct', 'matter-a'), session('other', 'matter-b'), session('legacy')];
    const tasks = [
      task('direct', { workspaceId: 'matter-a' }),
      task('checkpoint', { checkpoint: { workspaceId: 'matter-a' } }),
      task('other', { workspaceId: 'matter-b', checkpoint: { workspaceId: 'matter-b' } }),
      task('legacy', { projectId: 'matter-a' }),
    ];
    expect(filterMatterSessions(sessions, 'matter-a').map((item) => item.id)).toEqual(['direct']);
    expect(filterMatterTasks(tasks, 'matter-a').map((item) => item.id)).toEqual(['direct', 'checkpoint']);
  });

  it('classifies resumable and active work as unfinished', () => {
    expect(['queued', 'running', 'awaiting_action', 'interrupted'].map((status) => isUnfinishedTask(task(status, { status: status as MatterTask['status'] })))).toEqual([true, true, true, true]);
    expect(isUnfinishedTask(task('done'))).toBe(false);
    expect(isUnfinishedTask(task('failed', { status: 'failed' }))).toBe(false);
  });
});

describe('matter result projections', () => {
  it('reads and deduplicates both result.files and result.artifacts', () => {
    const value = task('files', { result: {
      files: [{ path: '/tmp/a.docx', name: 'A.docx' }, '/tmp/b.txt', { path: 42 }],
      artifacts: [{ path: '/tmp/c.pdf' }, { path: '/tmp/a.docx', name: 'duplicate' }],
      localPath: '/tmp/a.docx',
    } });
    expect(taskFileArtifacts(value).map((item) => item.path)).toEqual(['/tmp/a.docx', '/tmp/b.txt', '/tmp/c.pdf']);
    expect(taskFileArtifacts(value)[0]).toMatchObject({ taskId: 'files', name: 'A.docx' });
    expect(collectMatterArtifacts([value, task('duplicate', { result: { files: ['/tmp/a.docx'] } })])).toHaveLength(3);
  });

  it('collects valid research evidence and builds a reverse-chronological timeline', () => {
    const research = task('research', { kind: 'research', workspaceId: 'matter-a', result: report });
    const invalid = task('invalid', { result: { id: 'bad', sources: null } });
    expect(collectResearchReports([research, invalid])).toHaveLength(1);
    const timeline = buildMatterTimeline({
      matter,
      sessions: filterMatterSessions([session('linked', 'matter-a')], matter.id),
      tasks: [research],
      notes: [{ id: 'note', matterId: matter.id, content: '笔记', createdAt: 40, updatedAt: 40 }],
      todos: [],
    });
    expect(timeline[0]).toMatchObject({ kind: 'note', at: 40 });
    expect(timeline.some((entry) => entry.kind === 'source' && entry.path === '/tmp/source.txt')).toBe(true);
    expect(timeline.some((entry) => entry.kind === 'session')).toBe(true);
  });
});
