import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RolePackSelector } from './RolePackSelector';
import { useChatStore } from '../store/chatStore';
import { useEntitlementStore } from '../features/entitlement/store';
import { useLawyerPreferenceStore } from '../features/entitlement/lawyerPreference';
import { useProfessionalPreferenceStore } from '../features/entitlement/professionalPreference';
import { clearRegisteredPackEntitlementCodesForTests } from '../features/entitlement/packPolicy';

beforeEach(async () => {
  clearRegisteredPackEntitlementCodesForTests();
  useEntitlementStore.setState({ snapshot: undefined, snapshots: {}, mode: 'community', serviceConfigured: false, loaded: false });
  useLawyerPreferenceStore.setState({ autoEnabled: false });
  useProfessionalPreferenceStore.setState({ enabledByPack: {} });
  await useEntitlementStore.getState().refresh();
  useChatStore.setState({ sessions: [], currentSessionId: null, activeLeafId: null, loadingSessionIds: new Set(), compressingSessionIds: new Set() });
  vi.spyOn(window.electron, 'rolePacksList').mockResolvedValue([
    { id: 'lawyer-cn', activeVersion: '1.0.0', manifest: { name: '律师', description: '法律工作' } },
    { id: 'researcher', activeVersion: '1.0.0', manifest: { name: '研究员', description: '证据研究' } },
  ] as never);
});

afterEach(() => { vi.restoreAllMocks(); clearRegisteredPackEntitlementCodesForTests(); });

describe('RolePackSelector', () => {
  it('uses capability cards to mount only the current conversation and restores general agent', async () => {
    useLawyerPreferenceStore.setState({ autoEnabled: true });
    const sessionId = useChatStore.getState().createSession();
    render(<RolePackSelector sessionId={sessionId} />);
    expect(screen.getByLabelText('对话角色包')).toHaveTextContent('通用');
    fireEvent.click(await screen.findByLabelText('对话角色包'));
    const lawyer = await screen.findByTestId('role-option-lawyer-cn');
    expect(lawyer).toHaveTextContent('社区版包含');
    expect(screen.getByTestId('role-option-researcher')).toHaveTextContent('基础版包含');
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    fireEvent.click(lawyer);
    await waitFor(() => expect(useChatStore.getState().sessions[0].rolePackIds).toEqual(['lawyer-cn']));
    expect(screen.getByLabelText('对话角色包')).toHaveTextContent('律师');
    expect(screen.getByLabelText('对话角色包')).not.toHaveTextContent('中国律师工作助手');
    expect(screen.getByTestId('lawyer-entitlement-badge')).toHaveAttribute('aria-label', '社区版包含');
    expect(screen.getByTestId('lawyer-entitlement-badge')).toHaveTextContent('');
    fireEvent.click(screen.getByLabelText('对话角色包'));
    fireEvent.click(await screen.findByTestId('role-option-general'));
    await waitFor(() => expect(useChatStore.getState().sessions[0].rolePackIds).toEqual([]));
  });

  it('locks an unsubscribed pack in the card selector without deleting session history', async () => {
    useLawyerPreferenceStore.setState({ autoEnabled: true });
    vi.spyOn(window.electron, 'entitlementGet').mockResolvedValue({ mode: 'subscription', code: 'lawyer-cn', status: 'missing', active: false, message: '尚未激活有效订阅', lastValidatedAt: Date.now() });
    vi.spyOn(window.electron, 'entitlementMode').mockResolvedValue({ mode: 'subscription', serviceConfigured: false });
    vi.spyOn(window.electron, 'entitlementGetMany').mockResolvedValue([
      { mode: 'subscription', code: 'lawyer-cn', status: 'missing', active: false, message: '尚未激活有效订阅', lastValidatedAt: 1 },
      { mode: 'subscription', code: 'finance-cn', status: 'active', active: true, message: '有效', lastValidatedAt: 1 },
      { mode: 'subscription', code: 'ip-cn', status: 'active', active: true, message: '有效', lastValidatedAt: 1 },
    ]);
    const sessionId = useChatStore.getState().createSession();
    render(<RolePackSelector sessionId={sessionId} />);
    fireEvent.click(await screen.findByLabelText('对话角色包'));
    const lawyer = await screen.findByTestId('role-option-lawyer-cn');
    await waitFor(() => expect(lawyer).toBeDisabled());
    expect(lawyer).toHaveTextContent('未订阅');
    fireEvent.click(lawyer);
    expect(useChatStore.getState().sessions[0].rolePackIds ?? []).toEqual([]);
    expect(screen.getByTestId('role-option-general')).toBeEnabled();
    expect(screen.getByTestId('role-option-researcher')).toBeEnabled();
  });

  it('distinguishes disabled availability from an unsubscribed pack', async () => {
    const sessionId = useChatStore.getState().createSession();
    render(<RolePackSelector sessionId={sessionId} />);
    fireEvent.click(await screen.findByLabelText('对话角色包'));
    const lawyer = await screen.findByTestId('role-option-lawyer-cn');
    expect(lawyer).toBeDisabled();
    expect(lawyer).toHaveTextContent('未启用');
    expect(lawyer).not.toHaveTextContent('未订阅');
    expect(useChatStore.getState().sessions[0].rolePackIds ?? []).toEqual([]);
  });

  it('locks each subscription pack from its own snapshot', async () => {
    vi.spyOn(window.electron, 'entitlementGetMany').mockResolvedValue([
      { mode: 'subscription', code: 'lawyer-cn', status: 'active', active: true, message: '有效', lastValidatedAt: 1 },
      { mode: 'subscription', code: 'finance-cn', status: 'missing', active: false, message: '未订阅', lastValidatedAt: 1 },
      { mode: 'subscription', code: 'ip-cn', status: 'active', active: true, message: '有效', lastValidatedAt: 1 },
    ]);
    vi.spyOn(window.electron, 'rolePacksList').mockResolvedValue([
      { id: 'finance-cn', activeVersion: '1.0.0', manifest: { name: '财务审计与对账', description: '精确对账' } },
      { id: 'ip-cn', activeVersion: '1.0.0', manifest: { name: '知识产权核查', description: '材料对照' } },
    ] as never);
    const sessionId = useChatStore.getState().createSession();
    render(<RolePackSelector sessionId={sessionId} />);
    fireEvent.click(await screen.findByLabelText('对话角色包'));
    expect(await screen.findByTestId('role-option-finance-cn')).toBeDisabled();
    expect(screen.getByTestId('role-option-ip-cn')).toBeEnabled();
    fireEvent.click(screen.getByTestId('role-option-ip-cn'));
    await waitFor(() => expect(useChatStore.getState().sessions[0].rolePackIds).toEqual(['ip-cn']));
  });

  it('registers official dynamic packs and fetches their snapshots without changing custom role behavior', async () => {
    const getMany = vi.spyOn(window.electron, 'entitlementGetMany').mockImplementation(async (codes) => codes.map((code) => ({
      mode: 'community' as const, code, status: 'community' as const, active: true, message: '社区模式', lastValidatedAt: 1,
    })));
    vi.spyOn(window.electron, 'rolePacksList').mockResolvedValue([
      { id: 'tax-review-cn', activeVersion: '1.0.0', source: 'official', manifest: { name: '税务复核', description: '独立税务核查' } },
      { id: 'legacy-custom', activeVersion: '1.0.0', source: 'installed', manifest: { name: '自定义角色', description: '普通自定义提示词' } },
    ] as never);
    const sessionId = useChatStore.getState().createSession();

    render(<RolePackSelector sessionId={sessionId} />);
    fireEvent.click(await screen.findByLabelText('对话角色包'));

    const dynamic = await screen.findByTestId('role-option-tax-review-cn');
    await waitFor(() => expect(dynamic).toBeEnabled());
    expect(dynamic).toHaveTextContent('社区版包含');
    expect(dynamic).not.toHaveTextContent('基础版包含');
    expect(useEntitlementStore.getState().snapshots['tax-review-cn']?.active).toBe(true);
    expect(getMany.mock.calls.some(([codes]) => codes.includes('tax-review-cn'))).toBe(true);
    expect(getMany.mock.calls.every(([codes]) => !codes.includes('legacy-custom'))).toBe(true);
    expect(screen.getByTestId('role-option-legacy-custom')).toHaveTextContent('基础版包含');
    expect(screen.getByTestId('role-option-legacy-custom')).toBeEnabled();
  });

  it('allows lawyer selection after enablement without automatically mounting it', async () => {
    useLawyerPreferenceStore.setState({ autoEnabled: true });
    const sessionId = useChatStore.getState().createSession();
    render(<RolePackSelector sessionId={sessionId} />);
    expect(useChatStore.getState().sessions[0].rolePackIds ?? []).toEqual([]);
    fireEvent.click(await screen.findByLabelText('对话角色包'));
    const lawyer = await screen.findByTestId('role-option-lawyer-cn');
    expect(lawyer).toBeEnabled();
    fireEvent.click(lawyer);
    await waitFor(() => expect(useChatStore.getState().sessions[0].rolePackIds).toEqual(['lawyer-cn']));
  });

  it('opens only the selected professional task workspace without a generic Agent entry', async () => {
    useLawyerPreferenceStore.setState({ autoEnabled: true });
    const sessionId = useChatStore.getState().createSession();
    useChatStore.getState().setSessionRolePacks(sessionId, ['lawyer-cn']);
    const listener = vi.fn();
    window.addEventListener('myagent-open-agent-tab', listener);
    render(<RolePackSelector sessionId={sessionId} />);
    fireEvent.click(await screen.findByLabelText('对话角色包'));
    expect(screen.queryByRole('button', { name: '管理职业能力' })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: '打开当前职业任务' }));
    expect(listener.mock.calls.some(([event]) => (event as CustomEvent).detail?.tab === 'signed-pack' && (event as CustomEvent).detail?.packId === 'lawyer-cn')).toBe(true);
    window.removeEventListener('myagent-open-agent-tab', listener);
  });
});
