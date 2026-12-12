import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runProfessionalPackIntakeReply } from './professionalPackAssist';
import { useChatStore } from '../store/chatStore';
import type { Message } from '../types';
import type { ProfessionalPackActiveDetails } from '../features/packs/api';
import type { RuntimeSnapshot, RuntimeTask, TaskStatus } from '../features/runtime/api';
import financeManifest from '../../professional-packages/finance-cn/pack.json';

const source = { name: 'ledger.xlsx', path: '/fixture/ledger.xlsx', type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', size: 128 };
const output = { name: 'report.docx', path: '/fixture/report.docx', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', size: 256 };

function publicationResult(extra: Record<string, unknown> = {}) {
  const classification = {
    mode: 'draft', testDraft: true, readyForFinalDelivery: false,
    ruleBasis: { kind: 'legacy-unclassified', reason: 'Host test receipt.' },
  };
  return {
    ...extra,
    outputs: {
      published: {
        published: true, externalSubmission: false, generationId: 'generation-one',
        directory: '/fixture', classification, artifacts: [{ ...output, kind: 'document', sha256: 'a'.repeat(64) }],
      },
    },
  };
}

function activeDetails(): ProfessionalPackActiveDetails {
  return {
    origin: { packId: 'finance-cn', version: '1.0.0', releaseDigest: 'a'.repeat(64), checkpointVersion: 1 },
    manifest: {
      rolePack: { name: '财务审计包' },
      workspace: { chat: { executionId: 'reconcile', actionId: 'intake', attachments: true, urls: false } },
    },
  } as unknown as ProfessionalPackActiveDetails;
}

function task(status: TaskStatus, result?: unknown): RuntimeTask {
  return { id: 'task-1', title: '材料处理', kind: 'professional-pack', status, result, steps: [], createdAt: 1, updatedAt: 2 };
}

function snapshot(value: RuntimeTask): RuntimeSnapshot {
  return { tasks: [value], schedules: [], connections: [] };
}

function conversation(): { sessionId: string; message: Message } {
  const sessionId = useChatStore.getState().createSession();
  useChatStore.getState().setSessionRolePacks(sessionId, ['finance-cn']);
  return {
    sessionId,
    message: { id: 'user-1', role: 'user', content: '请核对这份流水', timestamp: 1, model: '', files: [source] },
  };
}

beforeEach(() => {
  useChatStore.setState({ sessions: [], currentSessionId: null, activeLeafId: null });
  vi.spyOn(window.electron, 'professionalPackActive').mockResolvedValue(activeDetails());
  vi.spyOn(window.electron, 'professionalPackGrantSources').mockResolvedValue({ files: [source], grantIds: ['grant-1'] });
  vi.spyOn(window.electron, 'professionalPackRun').mockResolvedValue({ ok: true, taskId: 'task-1' });
});

afterEach(() => { vi.restoreAllMocks(); });

describe('professional pack chat intake', () => {
  it('reads the current snapshot after subscribing when the task completed before the first event', async () => {
    const unsubscribe = vi.fn();
    vi.spyOn(window.electron, 'onRuntimeChanged').mockReturnValue(unsubscribe);
    vi.spyOn(window.electron, 'runtimeGetState').mockResolvedValue(snapshot(task('completed', publicationResult())));
    const { sessionId, message } = conversation();

    await expect(runProfessionalPackIntakeReply(sessionId, message)).resolves.toBe(true);

    const assistant = useChatStore.getState().sessions[0].messages.find((item) => item.id === 'user-1-professional-pack');
    expect(assistant?.content).toContain('已完成材料处理');
    expect(assistant?.files).toEqual([output]);
    expect(assistant?.meta?.professionalPack).toMatchObject({ packId: 'finance-cn', taskId: 'task-1', status: 'completed' });
    expect(window.electron.runtimeGetState).toHaveBeenCalledTimes(1);
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('keeps listening after the initial running snapshot and applies a later completion event', async () => {
    let emit: ((value: RuntimeSnapshot) => void) | undefined;
    const unsubscribe = vi.fn();
    vi.spyOn(window.electron, 'onRuntimeChanged').mockImplementation((callback) => { emit = callback; return unsubscribe; });
    vi.spyOn(window.electron, 'runtimeGetState').mockResolvedValue(snapshot(task('running')));
    const { sessionId, message } = conversation();

    await runProfessionalPackIntakeReply(sessionId, message);
    expect(useChatStore.getState().sessions[0].messages.find((item) => item.id === 'user-1-professional-pack')?.meta?.professionalPack).toMatchObject({ status: 'running' });
    expect(unsubscribe).not.toHaveBeenCalled();

    emit?.(snapshot(task('completed', publicationResult())));
    const assistant = useChatStore.getState().sessions[0].messages.find((item) => item.id === 'user-1-professional-pack');
    expect(assistant?.content).toContain('已完成材料处理');
    expect(assistant?.files).toEqual([output]);
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('does not misreport a started task as failed when only the snapshot read fails', async () => {
    const unsubscribe = vi.fn();
    vi.spyOn(window.electron, 'onRuntimeChanged').mockReturnValue(unsubscribe);
    vi.spyOn(window.electron, 'runtimeGetState').mockRejectedValue(new Error('snapshot unavailable'));
    const { sessionId, message } = conversation();

    await runProfessionalPackIntakeReply(sessionId, message);
    const assistant = useChatStore.getState().sessions[0].messages.find((item) => item.id === 'user-1-professional-pack');
    expect(assistant?.meta?.professionalPack).toMatchObject({ taskId: 'task-1', status: 'running' });
    expect(assistant?.meta?.taskError).toBeUndefined();
    expect(unsubscribe).not.toHaveBeenCalled();
  });

  it('projects running steps and keeps applying updates after a failed task is retried', async () => {
    let emit: ((value: RuntimeSnapshot) => void) | undefined;
    const unsubscribe = vi.fn();
    vi.spyOn(window.electron, 'onRuntimeChanged').mockImplementation((callback) => { emit = callback; return unsubscribe; });
    const running = { ...task('running'), steps: [{ key: 'read', title: '读取真实材料', status: 'running' as const, updatedAt: 2 }] };
    vi.spyOn(window.electron, 'runtimeGetState').mockResolvedValue(snapshot(running));
    const { sessionId, message } = conversation();

    await runProfessionalPackIntakeReply(sessionId, message);
    let assistant = useChatStore.getState().sessions[0].messages.find((item) => item.id === 'user-1-professional-pack');
    expect(assistant?.meta?.professionalPack).toMatchObject({ status: 'running', currentStep: '读取真实材料' });

    emit?.(snapshot({ ...task('failed'), error: '暂时失败' }));
    assistant = useChatStore.getState().sessions[0].messages.find((item) => item.id === 'user-1-professional-pack');
    expect(assistant?.meta?.professionalPack).toMatchObject({ status: 'failed' });
    expect(assistant?.meta?.taskError).toBe('暂时失败');
    expect(unsubscribe).not.toHaveBeenCalled();

    emit?.(snapshot({ ...running, error: undefined }));
    emit?.(snapshot(task('completed', publicationResult())));
    assistant = useChatStore.getState().sessions[0].messages.find((item) => item.id === 'user-1-professional-pack');
    expect(assistant?.meta?.professionalPack).toMatchObject({ status: 'completed' });
    expect(assistant?.meta?.taskError).toBeUndefined();
    expect(assistant?.files).toEqual([output]);
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('does not expose pending review or sensitive raw results as chat delivery', async () => {
    let emit: ((value: RuntimeSnapshot) => void) | undefined;
    vi.spyOn(window.electron, 'onRuntimeChanged').mockImplementation((callback) => { emit = callback; return vi.fn(); });
    const waiting = {
      ...task('awaiting_action', { files: [output] }),
      checkpoint: {
        pendingReview: {
          reviewId: 'review-1', stepId: 'approve', fingerprint: 'a'.repeat(64),
          stepOutput: { output: { secret: 'pending-review-secret', files: [{ ...output, path: '/fixture/proposed.docx' }] } },
        },
      },
    };
    vi.spyOn(window.electron, 'runtimeGetState').mockResolvedValue(snapshot(waiting));
    const { sessionId, message } = conversation();

    await runProfessionalPackIntakeReply(sessionId, message);
    let assistant = useChatStore.getState().sessions[0].messages.find((item) => item.id === 'user-1-professional-pack');
    expect(assistant?.meta?.professionalPack).toMatchObject({ status: 'awaiting_action' });
    expect(assistant?.files).toBeUndefined();
    expect(assistant?.content).toContain('尚未作为正式成果交付');
    expect(JSON.stringify(assistant)).not.toContain('pending-review-secret');

    emit?.(snapshot(task('completed', publicationResult({ sensitiveText: 'sensitive-result-body' }))));
    assistant = useChatStore.getState().sessions[0].messages.find((item) => item.id === 'user-1-professional-pack');
    expect(assistant?.files).toEqual([output]);
    expect(JSON.stringify(assistant)).not.toContain('sensitive-result-body');
  });

  it('does not expose publication-shaped results from a failed task', async () => {
    vi.spyOn(window.electron, 'onRuntimeChanged').mockReturnValue(vi.fn());
    vi.spyOn(window.electron, 'runtimeGetState').mockResolvedValue(snapshot({ ...task('failed', publicationResult()), error: '发布失败' }));
    const { sessionId, message } = conversation();

    await runProfessionalPackIntakeReply(sessionId, message);

    const assistant = useChatStore.getState().sessions[0].messages.find((item) => item.id === 'user-1-professional-pack');
    expect(assistant?.meta?.professionalPack).toMatchObject({ status: 'failed' });
    expect(assistant?.content).toBe('发布失败');
    expect(assistant?.files).toBeUndefined();
  });

  it('ignores a stale snapshot after completion emitted during subscription installation', async () => {
    const unsubscribe = vi.fn();
    vi.spyOn(window.electron, 'onRuntimeChanged').mockImplementation((callback) => {
      callback(snapshot(task('completed', publicationResult())));
      return unsubscribe;
    });
    vi.spyOn(window.electron, 'runtimeGetState').mockResolvedValue(snapshot(task('running')));
    const { sessionId, message } = conversation();

    await runProfessionalPackIntakeReply(sessionId, message);

    const assistant = useChatStore.getState().sessions[0].messages.find((item) => item.id === 'user-1-professional-pack');
    expect(assistant?.meta?.professionalPack).toMatchObject({ status: 'completed' });
    expect(assistant?.content).toContain('已完成材料处理');
    expect(assistant?.files).toEqual([output]);
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('does not start an incomplete finance/tax task from generic chat attachments', async () => {
    const sessionId = useChatStore.getState().createSession();
    useChatStore.getState().setSessionRolePacks(sessionId, ['finance-cn']);
    vi.spyOn(window.electron, 'professionalPackActive').mockResolvedValue({
      origin: { packId: 'finance-cn', version: financeManifest.version, releaseDigest: 'a'.repeat(64), checkpointVersion: 1 },
      manifest: financeManifest,
    } as unknown as ProfessionalPackActiveDetails);
    const run = vi.spyOn(window.electron, 'professionalPackRun');
    const message: Message = { id: 'tax-user', role: 'user', content: '请计算税务', timestamp: 1, model: '', files: [source] };

    await expect(runProfessionalPackIntakeReply(sessionId, message)).resolves.toBe(false);
    expect(run).not.toHaveBeenCalled();
    expect(useChatStore.getState().sessions[0].messages.some((item) => item.id === 'tax-user-professional-pack')).toBe(false);
  });
});
