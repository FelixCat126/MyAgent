import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { executeProfessionalPackTool } from './professionalPackTool';
import { useMatterStore } from '../../features/matters/store';

beforeEach(() => {
  useMatterStore.setState({ activeMatterId: 'matter-2026-001' });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('executeProfessionalPackTool (Agent -> QuickJS Pack Bridge)', () => {
  it('rejects non-whitelisted pack IDs without calling main process', async () => {
    const activeSpy = vi.spyOn(window.electron, 'professionalPackActive');
    const res = await executeProfessionalPackTool({ packId: 'untrusted-pack', input: {} });
    expect(res.notExecuted).toBe(true);
    expect(res.text).toContain('拒绝 untrusted-pack');
    expect(activeSpy).not.toHaveBeenCalled();
  });

  it('refuses non-run operations (e.g. deliver) and only invokes declared run executions', async () => {
    vi.spyOn(window.electron, 'professionalPackActive').mockResolvedValue({
      origin: { packId: 'ip-cn', version: '2.0.0', releaseDigest: 'a'.repeat(64), checkpointVersion: 1 },
      manifest: {
        rolePack: { name: '知识产权全生命周期专家' },
        executions: [
          { id: 'patent-review', operation: 'run' },
          { id: 'publish-final', operation: 'deliver' },
        ],
      },
    } as never);

    const res = await executeProfessionalPackTool({
      packId: 'ip-cn',
      executionId: 'publish-final',
      input: {},
    });
    expect(res.notExecuted).toBe(true);
    expect(res.text).toContain('可用入口：patent-review');
  });

  it('invokes the signed QuickJS pack with active matterId and returns deterministic structured output', async () => {
    const runSpy = vi.spyOn(window.electron, 'professionalPackRun').mockResolvedValue({ ok: true, taskId: 'task-ip-1' });
    vi.spyOn(window.electron, 'professionalPackActive').mockResolvedValue({
      origin: { packId: 'ip-cn', version: '2.0.0', releaseDigest: 'a'.repeat(64), checkpointVersion: 1 },
      manifest: {
        rolePack: { name: '知识产权全生命周期专家' },
        executions: [{ id: 'patent-review', operation: 'run' }],
      },
    } as never);
    vi.spyOn(window.electron, 'runtimeGetState').mockResolvedValue({
      tasks: [{
        id: 'task-ip-1',
        kind: 'professional-pack',
        title: '专利核查',
        status: 'completed',
        createdAt: 1,
        updatedAt: 2,
        steps: [],
        result: { claimCount: 5, formalIssues: [] },
      }],
      schedules: [],
      connections: [],
    } as never);

    const res = await executeProfessionalPackTool({
      packId: 'ip-cn',
      executionId: 'patent-review',
      input: { title: '液冷板专利' },
    });

    expect(runSpy).toHaveBeenCalledWith(expect.objectContaining({
      packId: 'ip-cn',
      executionId: 'patent-review',
      operation: 'run',
      workspaceId: 'matter-2026-001',
    }));
    const parsed = JSON.parse(res.text) as { deterministic: boolean; version: string; matterId: string; result: { claimCount: number } };
    expect(parsed.deterministic).toBe(true);
    expect(parsed.version).toBe('2.0.0');
    expect(parsed.matterId).toBe('matter-2026-001');
    expect(parsed.result.claimCount).toBe(5);
  });
});
