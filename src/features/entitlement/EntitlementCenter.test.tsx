import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EntitlementCenter } from './EntitlementCenter';
import { useEntitlementStore } from './store';
import { useChatStore } from '../../store/chatStore';
import { useLawyerPreferenceStore } from './lawyerPreference';
import { useProfessionalPreferenceStore } from './professionalPreference';
import type { PackCatalogItem, PackInstallState, PackInstallStatus, ProfessionalPackOrigin } from '../packs/types';

function origin(packId: string, version = '1.0.0'): ProfessionalPackOrigin {
  return { packId, version, releaseDigest: 'a'.repeat(64), checkpointVersion: 1 };
}

function catalogPack(packId: string, name: string): PackCatalogItem {
  return {
    packId,
    name,
    description: `${name}的独立签名职业包`,
    publisherId: 'myagent-official',
    latest: { packId, version: '2.0.0', releaseId: `${packId}-2.0.0` },
    archiveSha256: 'b'.repeat(64),
    archiveBytes: 1024,
    publishedAt: '2026-11-01T00:00:00.000Z',
  } as unknown as PackCatalogItem;
}

function installState(packId: string, status: PackInstallStatus, active = false): PackInstallState {
  return { packId, status, pinned: false, updatedAt: 1, ...(active ? { active: origin(packId) } : {}) };
}

function mockCatalog(packs: PackCatalogItem[]): void {
  vi.spyOn(window.electron, 'professionalPackCatalog').mockResolvedValue({
    ok: true,
    catalog: { generatedAt: '2026-11-02T00:00:00.000Z', packs },
  });
}

function mockStates(states: PackInstallState[]): void {
  vi.spyOn(window.electron, 'professionalPackStates').mockResolvedValue({ ok: true, states });
}

function mockBaseRole(): void {
  vi.spyOn(window.electron, 'rolePacksList').mockResolvedValue([
    { id: 'researcher', activeVersion: '1.0.0', manifest: { name: '证据型研究员', description: '研究' } },
  ] as never);
}

function mockOnlineLawyer(lastOnlineValidatedAt = 100): void {
  vi.spyOn(window.electron, 'entitlementMode').mockResolvedValue({ mode: 'subscription', serviceConfigured: true });
  vi.spyOn(window.electron, 'entitlementGetMany').mockResolvedValue([
    { mode: 'subscription', code: 'lawyer-cn', status: 'active', active: true, plan: 'monthly', message: '授权有效', lastValidatedAt: 1, lastOnlineValidatedAt },
    { mode: 'subscription', code: 'finance-cn', status: 'active', active: true, message: '有效', lastValidatedAt: 1 },
    { mode: 'subscription', code: 'ip-cn', status: 'active', active: true, message: '有效', lastValidatedAt: 1 },
  ]);
}

beforeEach(async () => {
  useChatStore.setState({ sessions: [], currentSessionId: null, activeLeafId: null });
  useLawyerPreferenceStore.setState({ autoEnabled: false });
  useProfessionalPreferenceStore.setState({ enabledByPack: {} });
  await useEntitlementStore.getState().refresh();
  mockCatalog([]);
  mockStates([]);
  vi.spyOn(window.electron, 'rolePacksList').mockResolvedValue([]);
});
afterEach(() => { vi.restoreAllMocks(); });

describe('EntitlementCenter', () => {
  it('does not render a stray lawyer-only license panel when no professional pack is present', async () => {
    mockBaseRole();
    render(<EntitlementCenter />);
    const baseCard = await screen.findByTestId('pack-catalog-researcher');
    expect(baseCard).toHaveTextContent('基础版包含');
    expect(within(baseCard).queryByRole('button', { name: /订阅与许可证/ })).not.toBeInTheDocument();
    expect(screen.queryByTestId('pack-subscription-panel-lawyer-cn')).not.toBeInTheDocument();
    expect(screen.getByText(/各职业包的订阅授权、安装版本与启用开关完全独立管理/)).toBeInTheDocument();
  });

  it('gives each professional pack its own independent subscription and license lifecycle inside its card', async () => {
    vi.spyOn(window.electron, 'entitlementMode').mockResolvedValue({ mode: 'subscription', serviceConfigured: true });
    vi.spyOn(window.electron, 'entitlementGetMany').mockResolvedValue([
      { mode: 'subscription', code: 'lawyer-cn', status: 'active', active: true, plan: 'monthly', message: '律师订阅有效', lastValidatedAt: 1 },
      { mode: 'subscription', code: 'finance-cn', status: 'missing', active: false, message: '尚未激活有效订阅', lastValidatedAt: 1 },
      { mode: 'subscription', code: 'ip-cn', status: 'expired', active: false, message: '知识产权核查包订阅已到期', lastValidatedAt: 1 },
    ]);
    mockCatalog([
      catalogPack('lawyer-cn', '律师工作包'),
      catalogPack('finance-cn', '财务审计包'),
      catalogPack('ip-cn', '知识产权包'),
    ]);
    mockStates([
      installState('lawyer-cn', 'installed', true),
      installState('finance-cn', 'not-installed'),
      installState('ip-cn', 'installed', true),
    ]);

    render(<EntitlementCenter />);
    const lawyerCard = await screen.findByTestId('pack-catalog-lawyer-cn');
    const financeCard = screen.getByTestId('pack-catalog-finance-cn');
    const ipCard = screen.getByTestId('pack-catalog-ip-cn');

    // Unsubscribed / expired packs automatically show their own independent onboarding guidance inline
    const financeSub = await within(financeCard).findByTestId('pack-subscription-panel-finance-cn');
    expect(financeSub).toHaveTextContent('开通引导 · 财务审计包');
    expect(financeSub).toHaveTextContent('未订阅');
    expect(within(financeSub).getByRole('button', { name: '前往订阅' })).toBeInTheDocument();

    const ipSub = within(ipCard).getByTestId('pack-subscription-panel-ip-cn');
    expect(ipSub).toHaveTextContent('开通引导 · 知识产权包');
    expect(ipSub).toHaveTextContent('需续期或重新激活');
    expect(within(ipSub).getByRole('button', { name: '立即续期' })).toBeInTheDocument();

    // Active subscribed pack stays compact until its own card button is clicked
    expect(within(lawyerCard).queryByTestId('pack-subscription-panel-lawyer-cn')).not.toBeInTheDocument();
    fireEvent.click(within(lawyerCard).getByRole('button', { name: '订阅与许可证管理' }));
    const lawyerSub = within(lawyerCard).getByTestId('pack-subscription-panel-lawyer-cn');
    expect(lawyerSub).toHaveTextContent('独立订阅状态 · 律师工作包');
    expect(lawyerSub).toHaveTextContent('按月订阅');
    // No misleading per-pack "使用统计" button inside pack subscription panels
    expect(within(lawyerSub).queryByRole('button', { name: '使用统计' })).not.toBeInTheDocument();
  });

  it('refreshes an installed lawyer pack and reflects its selection switch inside its own panel without selecting a conversation', async () => {
    const listeners: Array<() => void> = [];
    vi.spyOn(window.electron, 'onProfessionalPackChanged').mockImplementation((callback) => { listeners.push(callback); return () => {}; });
    const list = vi.spyOn(window.electron, 'rolePacksList').mockResolvedValue([]);
    mockCatalog([catalogPack('lawyer-cn', '中国律师专业工作包')]);
    mockStates([installState('lawyer-cn', 'not-installed')]);
    const id = useChatStore.getState().createSession();
    render(<EntitlementCenter />);

    const lawyerCard = await screen.findByTestId('pack-catalog-lawyer-cn');
    fireEvent.click(within(lawyerCard).getByRole('button', { name: '订阅与许可证管理' }));
    await waitFor(() => expect(within(lawyerCard).getByTestId('pack-subscription-panel-lawyer-cn')).toHaveTextContent('本机安装：尚未安装'));

    list.mockResolvedValue([{ id: 'lawyer-cn', source: 'official', activeVersion: '2.0.0', manifest: { name: '中国律师专业工作包', description: '律师工作' } }] as never);
    mockStates([installState('lawyer-cn', 'installed', true)]);
    await act(async () => { for (const fn of listeners) fn(); });

    const toggle = await screen.findByLabelText('允许新选择中国律师专业工作包');
    await waitFor(() => expect(toggle).toBeEnabled());
    expect(toggle).not.toBeChecked();
    expect(within(lawyerCard).getByTestId('pack-subscription-panel-lawyer-cn')).toHaveTextContent('已暂停新选择');
    fireEvent.click(toggle);
    expect(useLawyerPreferenceStore.getState().autoEnabled).toBe(true);
    expect(within(lawyerCard).getByTestId('pack-subscription-panel-lawyer-cn')).toHaveTextContent('已开通并允许新选择');
    expect(useChatStore.getState().sessions.find((session) => session.id === id)?.rolePackIds ?? []).toEqual([]);
  });

  it('activates a license strictly inside that pack card without leaking state to other packs or selecting a role', async () => {
    vi.spyOn(window.electron, 'entitlementGetMany').mockResolvedValue([
      { mode: 'subscription', code: 'lawyer-cn', status: 'active', active: true, message: '有效', lastValidatedAt: 1 },
      { mode: 'subscription', code: 'finance-cn', status: 'missing', active: false, message: '尚未激活有效订阅', lastValidatedAt: 1 },
    ]);
    mockCatalog([catalogPack('finance-cn', '财务审计包'), catalogPack('lawyer-cn', '律师工作包')]);
    mockStates([installState('finance-cn', 'not-installed'), installState('lawyer-cn', 'installed', true)]);
    const activate = vi.spyOn(window.electron, 'entitlementActivate').mockResolvedValue({
      mode: 'subscription', code: 'finance-cn', status: 'active', active: true, plan: 'monthly', message: '有效', lastValidatedAt: 1,
    });
    useProfessionalPreferenceStore.setState({ enabledByPack: { 'finance-cn': false } });

    render(<EntitlementCenter />);
    const financeCard = await screen.findByTestId('pack-catalog-finance-cn');
    const financeSub = await within(financeCard).findByTestId('pack-subscription-panel-finance-cn');
    fireEvent.click(within(financeSub).getByRole('button', { name: '导入许可证' }));
    fireEvent.change(within(financeSub).getByLabelText('财务审计包许可证或激活码'), { target: { value: '{"license":true}' } });
    fireEvent.click(within(financeSub).getByRole('button', { name: '验证并启用' }));

    await waitFor(() => expect(activate).toHaveBeenCalledWith('{"license":true}', 'finance-cn'));
    expect(useProfessionalPreferenceStore.getState().enabledByPack['finance-cn']).toBe(false);
    expect(await within(financeSub).findByRole('status')).toHaveTextContent('已保留暂停新选择偏好');
    expect(useChatStore.getState().currentSessionId).toBeNull();
  });

  it('exposes global model & Token metrics clearly at the catalog header instead of inside individual pack panels', async () => {
    const dispatch = vi.spyOn(window, 'dispatchEvent');
    render(<EntitlementCenter />);
    const metricsButton = await screen.findByRole('button', { name: '全局模型与 Token 计量' });
    fireEvent.click(metricsButton);
    expect(dispatch.mock.calls.some(([event]) => (event as CustomEvent).type === 'myagent-open-metrics')).toBe(true);
  });

  it('does not report online verification success when a failed refresh reuses a valid local snapshot', async () => {
    mockOnlineLawyer();
    mockCatalog([catalogPack('lawyer-cn', '律师工作包')]);
    mockStates([installState('lawyer-cn', 'installed', true)]);
    vi.spyOn(window.electron, 'entitlementRefresh').mockResolvedValue({
      mode: 'subscription', code: 'lawyer-cn', status: 'active', active: true,
      message: '授权服务网络超时', lastValidatedAt: 2, lastOnlineValidatedAt: 100,
    });
    render(<EntitlementCenter />);
    const lawyerCard = await screen.findByTestId('pack-catalog-lawyer-cn');
    fireEvent.click(within(lawyerCard).getByRole('button', { name: '订阅与许可证管理' }));
    const panel = within(lawyerCard).getByTestId('pack-subscription-panel-lawyer-cn');
    await waitFor(() => expect(panel).toHaveTextContent('授权状态：授权有效'));
    fireEvent.click(within(panel).getByRole('button', { name: '在线核验' }));
    expect(await within(panel).findByRole('alert')).toHaveTextContent('在线核验未完成：授权服务网络超时');
    expect(within(panel).queryByText(/已完成在线核验/)).not.toBeInTheDocument();
  });

  it('confirms a newly validated renewal without overwriting an explicit paused preference', async () => {
    mockOnlineLawyer();
    mockCatalog([catalogPack('lawyer-cn', '律师工作包')]);
    mockStates([installState('lawyer-cn', 'installed', true)]);
    useLawyerPreferenceStore.setState({ autoEnabled: false });
    vi.spyOn(window.electron, 'entitlementRefresh').mockResolvedValue({
      mode: 'subscription', code: 'lawyer-cn', status: 'active', active: true,
      message: '授权有效', lastValidatedAt: 2, lastOnlineValidatedAt: 200,
    });
    render(<EntitlementCenter />);
    const lawyerCard = await screen.findByTestId('pack-catalog-lawyer-cn');
    fireEvent.click(within(lawyerCard).getByRole('button', { name: '订阅与许可证管理' }));
    const panel = within(lawyerCard).getByTestId('pack-subscription-panel-lawyer-cn');
    await waitFor(() => expect(panel).toHaveTextContent('授权状态：授权有效'));
    fireEvent.click(within(panel).getByRole('button', { name: '在线核验' }));
    expect(await within(panel).findByRole('status')).toHaveTextContent('已完成在线核验：授权有效');
    expect(useLawyerPreferenceStore.getState().autoEnabled).toBe(false);
  });

  it('controls base-role availability without selecting a role for the current conversation', async () => {
    mockBaseRole();
    const sessionId = useChatStore.getState().createSession();
    render(<EntitlementCenter />);
    const toggle = await screen.findByLabelText('允许新选择证据型研究员');
    fireEvent.click(toggle);
    await waitFor(() => expect(useProfessionalPreferenceStore.getState().enabledByPack.researcher).toBe(false));
    expect(useChatStore.getState().sessions.find((session) => session.id === sessionId)?.rolePackIds ?? []).toEqual([]);
  });
});
