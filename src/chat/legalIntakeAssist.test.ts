import { beforeEach, describe, expect, it, vi } from 'vitest';
import { runLegalIntakeReply, shouldRunLegalIntake } from './legalIntakeAssist';
import { useChatStore } from '../store/chatStore';
import type { ChatSession } from '../types/session';
import type { Message } from '../types/message';
import { legalIntakeDemoDocuments } from '../features/legalIntake/fixtures';
import { synthesizeMatter } from '../features/legalIntake/matterSynthesis';
import { fillElementPleading } from '../features/legalPleading/fillPleading';
import { useEntitlementStore } from '../features/entitlement/store';

const user: Message = { id: 'user', role: 'user', content: '请整理材料', files: [{ name: '合同.txt', path: '/tmp/合同.txt', type: 'text/plain', size: 100 }], timestamp: 1, model: 'model' };
const session = (rolePackIds: string[] = ['lawyer-cn']): ChatSession => ({ id: 'session', title: '新对话', messages: [user], createdAt: 1, updatedAt: 1, rolePackIds });

describe('legalIntakeAssist', () => {
  beforeEach(async () => { await useEntitlementStore.getState().refresh(); useChatStore.setState({ sessions: [session()], currentSessionId: 'session', loadingSessionIds: new Set(['session']) }); });

  it('does not trigger for a general conversation', async () => {
    useChatStore.setState({ sessions: [session([])], currentSessionId: 'session', loadingSessionIds: new Set(['session']) });
    expect(shouldRunLegalIntake(session([]), user)).toBe(false);
    expect(await runLegalIntakeReply('session', user)).toBe(false);
  });

  it('runs the durable legal task and attaches real artifacts instead of calling a model', async () => {
    const matter = synthesizeMatter(legalIntakeDemoDocuments());
    const result = { matter, pleading: fillElementPleading(matter), artifacts: [{ name: '起诉状.docx', path: '/tmp/起诉状.docx', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', size: 1000 }], summary: '受理完成' };
    vi.spyOn(window.electron, 'legalIntakeRun').mockResolvedValue({ ok: true, taskId: 'legal-task' });
    vi.spyOn(window.electron, 'runtimeGetState').mockResolvedValue({ tasks: [{ id: 'legal-task', title: '受理', kind: 'legal-intake', status: 'completed', steps: [], result, createdAt: 1, updatedAt: 2 }], schedules: [], connections: [] });
    expect(await runLegalIntakeReply('session', user)).toBe(true);
    const messages = useChatStore.getState().sessions[0].messages;
    expect(messages.at(-1)?.files).toEqual(result.artifacts);
    expect(messages.at(-1)?.meta?.legalIntake?.status).toBe('completed');
    expect(messages.at(-1)?.meta?.legalIntake?.result?.matter.sources.every((source) => source.text === '')).toBe(true);
    expect(messages.at(-1)?.content).toContain('受理完成');
    expect(useChatStore.getState().loadingSessionIds.has('session')).toBe(false);
  });
});
