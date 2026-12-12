import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LawyerMatterHome } from './LawyerMatterHome';
import { useMatterStore } from './store';
import { useChatStore } from '../../store/chatStore';
import { useEntitlementStore } from '../entitlement/store';
import { useLawyerPreferenceStore } from '../entitlement/lawyerPreference';
import { legalIntakeDemoDocuments } from '../legalIntake/fixtures';
import { synthesizeMatter } from '../legalIntake/matterSynthesis';
import { fillElementPleading } from '../legalPleading/fillPleading';
import type { RuntimeTask } from '../runtime/api';

beforeEach(() => {
  useMatterStore.setState({ matters: [], notes: [], todos: [], activeMatterId: null });
  useChatStore.setState({ sessions: [], currentSessionId: null, activeLeafId: null, loadingSessionIds: new Set(), compressingSessionIds: new Set() });
  useEntitlementStore.setState({ loaded: true, snapshot: { mode: 'community', code: 'lawyer-cn', status: 'community', active: true, message: '社区模式', lastValidatedAt: 1 } });
  useLawyerPreferenceStore.setState({ autoEnabled: true });
  vi.spyOn(window.electron, 'runtimeGetState').mockResolvedValue({ tasks: [], schedules: [], connections: [] });
  vi.spyOn(window.electron, 'onRuntimeChanged').mockReturnValue(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function legalTask(matterId: string): RuntimeTask {
  const matter = synthesizeMatter(legalIntakeDemoDocuments());
  return { id: 'intake-v1', title: '材料受理', kind: 'legal-intake', status: 'completed', workspaceId: matterId, steps: [], createdAt: 1, updatedAt: 1, result: { matter, pleading: fillElementPleading(matter), artifacts: [{ name: '起诉状.docx', path: '/tmp/起诉状.docx', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', size: 100 }], revision: 1, lineageId: 'intake-v1', sourceFingerprint: 'fp', summary: '' } };
}

describe('LawyerMatterHome', () => {
  it('keeps daily views flat and changes active matter only after an explicit conversation action', async () => {
    const matter = useMatterStore.getState().createMatter({ title: '质量争议', kind: 'case', description: '' });
    const onAdvanced = vi.fn(), onOpenSession = vi.fn();
    render(<LawyerMatterHome onAdvanced={onAdvanced} onOpenSession={onOpenSession} />);
    expect(screen.getByRole('button', { name: '案件', exact: true })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /待办/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /成果/ })).toBeInTheDocument();
    expect(useMatterStore.getState().activeMatterId).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /高级工作台/ }));
    expect(onAdvanced).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /进入案件对话/ }));
    expect(useMatterStore.getState().activeMatterId).toBe(matter.id);
    expect(useChatStore.getState().sessions[0].workspaceId).toBe(matter.id);
    expect(onOpenSession).toHaveBeenCalled();
  });

  it('starts one structured revision and one delivery from the latest intake', async () => {
    const matter = useMatterStore.getState().createMatter({ title: '质量争议', kind: 'case', description: '' });
    const task = legalTask(matter.id);
    vi.spyOn(window.electron, 'runtimeGetState').mockResolvedValue({ tasks: [task], schedules: [], connections: [] });
    const revise = vi.spyOn(window.electron, 'legalIntakeRevise').mockResolvedValue({ ok: true, taskId: 'intake-v2' });
    const delivery = vi.spyOn(window.electron, 'legalDeliveryRun').mockResolvedValue({ ok: true, taskId: 'delivery-v1' });
    const hearing = vi.spyOn(window.electron, 'legalHearingRun').mockResolvedValue({ ok: true, taskId: 'hearing-v1' });
    render(<LawyerMatterHome onAdvanced={() => undefined} />);
    fireEvent.click(await screen.findByText('修订事实并生成更新版本'));
    const input = await screen.findByLabelText('修订后的值');
    fireEvent.change(input, { target: { value: '新买方有限公司' } });
    fireEvent.change(screen.getByLabelText('修订理由'), { target: { value: '依据营业执照复核' } });
    fireEvent.click(screen.getByRole('button', { name: '生成 v2 更新版本' }));
    await waitFor(() => expect(revise).toHaveBeenCalledWith({ taskId: 'intake-v1', overrides: [expect.objectContaining({ fieldId: 'buyer-name', value: '新买方有限公司' })] }));
    fireEvent.click(screen.getByRole('button', { name: '开庭准备' }));
    await waitFor(() => expect(hearing).toHaveBeenCalledWith({ taskId: 'intake-v1' }));
    fireEvent.click(screen.getByRole('button', { name: /成果 1/ }));
    const deliveryButtons = screen.getAllByRole('button', { name: '生成工作包' });
    fireEvent.click(deliveryButtons[deliveryButtons.length - 1]);
    await waitFor(() => expect(delivery).toHaveBeenCalledWith({ taskId: 'intake-v1' }));
    expect(screen.getByText('起诉状.docx')).toBeInTheDocument();
  });

  it('marks a delivery created before hearing preparation as historical', async () => {
    const matter = useMatterStore.getState().createMatter({ title: '质量争议', kind: 'case', description: '' });
    const task = legalTask(matter.id);
    const baseDelivery = { generationId: 'g1', sourceTaskId: task.id, lineageId: task.id, revision: 1, createdAt: 1, sourceFingerprint: 'fp', directory: '/tmp/g1', manifestPath: '/tmp/g1/manifest.json', archive: { name: '旧包.zip', path: '/tmp/g1.zip', type: 'application/zip', size: 1 }, artifactCount: 1 };
    const result = task.result as any;
    result.deliveries = [baseDelivery, { ...baseDelivery, generationId: 'g2', hearingTaskId: 'hearing-v1', createdAt: 2, archive: { name: '新包.zip', path: '/tmp/g2.zip', type: 'application/zip', size: 1 } }];
    const hearing: RuntimeTask = { id: 'hearing-v1', kind: 'legal-hearing', title: '开庭准备', status: 'completed', workspaceId: matter.id, parentTaskId: task.id, steps: [], createdAt: 2, updatedAt: 2, result: { sourceTaskId: task.id, sourceFingerprint: 'fp', files: [] } };
    vi.spyOn(window.electron, 'runtimeGetState').mockResolvedValue({ tasks: [task, hearing], schedules: [], connections: [] });
    render(<LawyerMatterHome onAdvanced={() => undefined} />);
    fireEvent.click(await screen.findByRole('button', { name: /成果 1/ }));
    const cards = await screen.findAllByText('交付工作包 · v1');
    expect(cards[0].closest('article')).toHaveTextContent('当前版本');
    expect(cards[1].closest('article')).toHaveTextContent('历史版本');
  });
});
