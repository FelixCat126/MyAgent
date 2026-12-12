import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hasLegalPleadingIntent, runLegalPleadingReply, shouldRunLegalPleading } from './legalPleadingAssist';
import { useChatStore } from '../store/chatStore';
import { useEntitlementStore } from '../features/entitlement/store';
import type { Message } from '../types';
import type { ChatSession } from '../types/session';
import type { LegalIntakeResult } from '../features/legalIntake/types';
import type { ProfessionalPackActiveDetails, ProfessionalPackRunInput } from '../features/packs/api';
import type { RuntimeSnapshot, RuntimeTask, TaskStatus } from '../features/runtime/api';

const source = { name: 'contract.pdf', path: '/fixture/contract.pdf', type: 'application/pdf', size: 128 };
const output = { name: '官方要素式起诉状草稿.docx', path: '/fixture/pleading.docx', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', size: 256 };

function publicationResult() {
  return {
    outputs: {
      published: {
        published: true,
        externalSubmission: false,
        generationId: 'pleading-user-1',
        directory: '/fixture',
        classification: {
          mode: 'draft', testDraft: true, readyForFinalDelivery: false,
          ruleBasis: { kind: 'legacy-unclassified', reason: 'Host test receipt.' },
        },
        artifacts: [{ ...output, kind: 'document', sha256: 'a'.repeat(64) }],
      },
    },
  };
}

function activeDetails(): ProfessionalPackActiveDetails {
  return {
    origin: { packId: 'lawyer-cn', version: '1.13.0', releaseDigest: 'a'.repeat(64), checkpointVersion: 1 },
    manifest: {
      rolePack: { name: '中国律师工作助手' },
      workspace: { chat: { executionId: 'intake.synthesize', actionId: 'intake.synthesize', attachments: true, urls: true } },
    },
  } as unknown as ProfessionalPackActiveDetails;
}

function legalResult(revision: number, lineageId = `lineage-v${revision}`): LegalIntakeResult {
  return {
    matter: { id: `matter-${lineageId}`, title: '已结构化案件' },
    revision,
    lineageId,
    sourceFingerprint: `source-fingerprint-${lineageId}`,
    summary: '受理完成',
    artifacts: [],
  } as unknown as LegalIntakeResult;
}

function intakeTask(id: string, revision: number, workspaceId = 'workspace-a', patch: Partial<RuntimeTask> = {}): RuntimeTask {
  return {
    id,
    title: '案件受理',
    kind: revision > 1 ? 'legal-intake-revision' : 'legal-intake',
    status: 'completed',
    workspaceId,
    result: legalResult(revision),
    steps: [],
    createdAt: revision,
    updatedAt: revision,
    ...patch,
  };
}

function professionalTask(status: TaskStatus, result?: unknown, id = 'task-1'): RuntimeTask {
  return { id, title: '生成起诉状', kind: 'professional-pack', status, result, steps: [], createdAt: 10, updatedAt: 20 };
}

function snapshot(...tasks: RuntimeTask[]): RuntimeSnapshot {
  return { tasks, schedules: [], connections: [] };
}

function conversation(content = '请生成要素式起诉状', id = 'user-1', workspaceId = 'workspace-a') {
  const sessionId = useChatStore.getState().createSession(null, workspaceId);
  useChatStore.getState().setSessionRolePacks(sessionId, ['lawyer-cn']);
  useChatStore.getState().setLoadingSession(sessionId);
  const message: Message = { id, role: 'user', content, timestamp: 1, model: 'model' };
  useChatStore.getState().addMessage(sessionId, message);
  return { sessionId, message };
}

function assistant(sessionId: string, messageId: string): Message | undefined {
  return useChatStore.getState().sessions.find((item) => item.id === sessionId)?.messages
    .find((item) => item.id === `${messageId}-legal-pleading`);
}

beforeEach(async () => {
  useChatStore.setState({ sessions: [], currentSessionId: null, activeLeafId: null, loadingSessionIds: new Set<string>() });
  await useEntitlementStore.getState().refresh();
  vi.spyOn(window.electron, 'professionalPackActive').mockResolvedValue(activeDetails());
  vi.spyOn(window.electron, 'professionalPackGrantSources').mockResolvedValue({ files: [], grantIds: [] });
  vi.spyOn(window.electron, 'professionalPackRun').mockResolvedValue({ ok: true, taskId: 'task-1' });
});

afterEach(() => { vi.restoreAllMocks(); });

describe('legalPleadingAssist', () => {
  it('does not intercept non-target messages, attachments, URLs, or an unselected/unentitled lawyer pack', async () => {
    const general = conversation('请分析本案争议焦点', 'general');
    const getState = vi.spyOn(window.electron, 'runtimeGetState');
    await expect(runLegalPleadingReply(general.sessionId, general.message)).resolves.toBe(false);
    expect(getState).not.toHaveBeenCalled();
    expect(useChatStore.getState().isLoadingSession(general.sessionId)).toBe(true);

    const withFile = conversation('请生成起诉状', 'with-file');
    withFile.message.files = [source];
    await expect(runLegalPleadingReply(withFile.sessionId, withFile.message)).resolves.toBe(false);
    const withUrl = conversation('请输出起诉状 https://example.com/material', 'with-url');
    await expect(runLegalPleadingReply(withUrl.sessionId, withUrl.message)).resolves.toBe(false);
    expect(getState).not.toHaveBeenCalled();

    const session = useChatStore.getState().sessions[0] as ChatSession;
    expect(shouldRunLegalPleading({ ...session, rolePackIds: [] }, { ...general.message, content: '生成起诉状' })).toBe(false);
    useEntitlementStore.setState({ loaded: false });
    expect(shouldRunLegalPleading(session, { ...general.message, content: '生成起诉状' })).toBe(false);
    expect(hasLegalPleadingIntent('请解释起诉状的结构')).toBe(false);
    expect(hasLegalPleadingIntent('什么是要素式起诉状')).toBe(false);
    expect(hasLegalPleadingIntent('不要生成起诉状')).toBe(false);
    expect(hasLegalPleadingIntent('不要生成要素式起诉状')).toBe(false);
    expect(getState).not.toHaveBeenCalled();
    expect(window.electron.professionalPackRun).not.toHaveBeenCalled();
  });

  it('returns a clear no-matter reply without inventing a pleading or starting a task', async () => {
    const otherWorkspace = intakeTask('other-matter', 8, 'workspace-b');
    vi.spyOn(window.electron, 'runtimeGetState').mockResolvedValue(snapshot(otherWorkspace));
    const { sessionId, message } = conversation();

    await expect(runLegalPleadingReply(sessionId, message)).resolves.toBe(true);

    expect(assistant(sessionId, message.id)?.content).toContain('先完成案件受理/结构化信息');
    expect(assistant(sessionId, message.id)?.content).toContain('不会根据自由叙述伪造文书');
    expect(assistant(sessionId, message.id)?.files).toBeUndefined();
    expect(window.electron.professionalPackRun).not.toHaveBeenCalled();
    expect(window.electron.professionalPackGrantSources).not.toHaveBeenCalled();
    expect(useChatStore.getState().isLoadingSession(sessionId)).toBe(false);
  });

  it('runs pleading.fill without a source grant and downloads only host-published artifacts', async () => {
    const current = intakeTask('intake-v3', 3);
    const unsubscribe = vi.fn();
    vi.spyOn(window.electron, 'onRuntimeChanged').mockReturnValue(unsubscribe);
    vi.spyOn(window.electron, 'runtimeGetState')
      .mockResolvedValueOnce(snapshot(current))
      .mockResolvedValueOnce(snapshot(professionalTask('completed', publicationResult())));
    const { sessionId, message } = conversation('请输出本案起诉状', 'user/1 unsafe');

    await expect(runLegalPleadingReply(sessionId, message)).resolves.toBe(true);

    const request = vi.mocked(window.electron.professionalPackRun).mock.calls[0][0] as ProfessionalPackRunInput;
    expect(request).toMatchObject({
      requestId: 'chat-pleading-user-1-unsafe',
      packId: 'lawyer-cn',
      executionId: 'pleading.fill',
      actionId: 'pleading.fill',
      operation: 'deliver',
      workspaceId: 'workspace-a',
      expectedOrigin: activeDetails().origin,
    });
    expect(request.grantIds).toBeUndefined();
    expect(request.input).toEqual({
      requestId: 'chat-pleading-user-1-unsafe',
      operation: 'deliver',
      revision: 3,
      lineageId: 'lineage-v3',
      expectedSourceFingerprint: 'source-fingerprint-lineage-v3',
      generationId: 'pleading-user-1-unsafe',
      result: current.result,
      fieldOverrides: [],
    });
    expect(window.electron.professionalPackGrantSources).not.toHaveBeenCalled();
    const reply = assistant(sessionId, message.id);
    expect(reply?.files).toEqual([output]);
    expect(reply?.content).toContain('官方要素式起诉状草稿');
    expect(reply?.content).toContain('需律师复核');
    expect(reply?.content).toContain('未递交');
    expect(reply?.meta?.professionalPack).toMatchObject({ packId: 'lawyer-cn', taskId: 'task-1', status: 'completed' });
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('selects the highest revision, then latest update, only from the same workspace', async () => {
    const olderRevision = intakeTask('v1', 1, 'workspace-a', { updatedAt: 999 });
    const sameRevisionOlder = intakeTask('v2-old', 2, 'workspace-a', {
      updatedAt: 100,
      result: legalResult(2, 'lineage-v2-old'),
    });
    const selected = intakeTask('v2-new', 2, 'workspace-a', {
      updatedAt: 200,
      result: legalResult(2, 'lineage-v2-new'),
    });
    const otherWorkspace = intakeTask('other-workspace', 99, 'workspace-b', { updatedAt: 1000 });
    const running = intakeTask('running', 100, 'workspace-a', { status: 'running', updatedAt: 1001 });
    const missingFingerprint = intakeTask('missing-fingerprint', 101, 'workspace-a', {
      updatedAt: 1002,
      result: { ...legalResult(101), sourceFingerprint: undefined },
    });
    const wrongKind = { ...intakeTask('wrong-kind', 102), kind: 'legal-delivery' as const, updatedAt: 1003 };
    vi.spyOn(window.electron, 'runtimeGetState')
      .mockResolvedValueOnce(snapshot(olderRevision, sameRevisionOlder, selected, otherWorkspace, running, missingFingerprint, wrongKind))
      .mockResolvedValueOnce(snapshot(professionalTask('running')));
    const { sessionId, message } = conversation();

    await runLegalPleadingReply(sessionId, message);

    const request = vi.mocked(window.electron.professionalPackRun).mock.calls[0][0] as ProfessionalPackRunInput;
    expect(request.input).toMatchObject({
      revision: 2,
      lineageId: 'lineage-v2-new',
      expectedSourceFingerprint: 'source-fingerprint-lineage-v2-new',
      result: selected.result,
    });
  });

  it('never downloads from failed results or stale events for another task', async () => {
    let emit: ((value: RuntimeSnapshot) => void) | undefined;
    const unsubscribe = vi.fn();
    vi.spyOn(window.electron, 'onRuntimeChanged').mockImplementation((callback) => { emit = callback; return unsubscribe; });
    vi.spyOn(window.electron, 'runtimeGetState')
      .mockResolvedValueOnce(snapshot(intakeTask('intake-v1', 1)))
      .mockResolvedValueOnce(snapshot(professionalTask('failed', { ...publicationResult(), files: [output] })));
    const { sessionId, message } = conversation();

    await runLegalPleadingReply(sessionId, message);
    expect(assistant(sessionId, message.id)?.meta?.professionalPack?.status).toBe('failed');
    expect(assistant(sessionId, message.id)?.files).toBeUndefined();

    emit?.(snapshot(professionalTask('completed', publicationResult(), 'stale-task')));
    expect(assistant(sessionId, message.id)?.meta?.professionalPack?.status).toBe('failed');
    expect(assistant(sessionId, message.id)?.files).toBeUndefined();
    expect(unsubscribe).not.toHaveBeenCalled();
  });

  it('handles a synchronous completion event during subscription and ignores the later stale running snapshot', async () => {
    const unsubscribe = vi.fn();
    vi.spyOn(window.electron, 'onRuntimeChanged').mockImplementation((callback) => {
      callback(snapshot(professionalTask('completed', publicationResult())));
      return unsubscribe;
    });
    vi.spyOn(window.electron, 'runtimeGetState')
      .mockResolvedValueOnce(snapshot(intakeTask('intake-v1', 1)))
      .mockResolvedValueOnce(snapshot(professionalTask('running')));
    const { sessionId, message } = conversation();

    await runLegalPleadingReply(sessionId, message);

    expect(assistant(sessionId, message.id)?.meta?.professionalPack?.status).toBe('completed');
    expect(assistant(sessionId, message.id)?.files).toEqual([output]);
    expect(assistant(sessionId, message.id)?.content).toContain('未递交');
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });
});
