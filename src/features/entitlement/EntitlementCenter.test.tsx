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
  it('does not call an uninstalled community lawyer pack usable', async () => {
    render(<EntitlementCenter />);
    const panel = await screen.findByTestId('lawyer-subscription-panel');
    await waitFor(() => expect(panel).toHaveTextContent('本机安装：尚未安装'));
    expect(panel).toHaveTextContent('授权有效');
    expect(panel).toHaveTextContent('请先在职业包目录中安装独立职业包');
    expect(panel).not.toHaveTextContent('当前律师包可用');
    expect(panel).not.toHaveTextContent('已安装，可从对话输入框');
  });

  it('refreshes an installed lawyer pack and exposes its selection switch without selecting a conversation', async () => {
    let changed: (() => void) | undefined;
    vi.spyOn(window.electron, 'onProfessionalPackChanged').mockImplementation((callback) => { changed = callback; return () => {}; });
    const list = vi.spyOn(window.electron, 'rolePacksList').mockResolvedValue([]);
    const id = useChatStore.getState().createSession();
    render(<EntitlementCenter />);
    await waitFor(() => expect(screen.getByTestId('lawyer-subscription-panel')).toHaveTextContent('本机安装：尚未安装'));
    list.mockResolvedValue([{ id: 'lawyer-cn', source: 'official', activeVersion: '1.8.0', manifest: { name: '中国律师专业工作包', description: '律师工作' } }] as never);
    await act(async () => { changed?.(); });
    const toggle = await screen.findByLabelText('允许新选择中国律师专业工作包');
    expect(toggle).toBeEnabled();
    expect(toggle).not.toBeChecked();
    expect(screen.getByTestId('lawyer-subscription-panel')).toHaveTextContent('已暂停新选择');
    fireEvent.click(toggle);
    expect(useLawyerPreferenceStore.getState().autoEnabled).toBe(true);
    expect(screen.getByTestId('lawyer-subscription-panel')).toHaveTextContent('已安装并允许新选择');
    expect(useChatStore.getState().sessions.find((session) => session.id === id)?.rolePackIds ?? []).toEqual([]);
  });
  it('uses the portal catalog for professional packs while retaining the general base', async () => {
    mockBaseRole();
    render(<EntitlementCenter />);
    const baseCard = await screen.findByTestId('pack-catalog-researcher');
    expect(baseCard).toHaveTextContent('基础版包含');
    expect(within(baseCard).queryByRole('button', { name: '管理订阅' })).not.toBeInTheDocument();
    expect(within(baseCard).queryByRole('button', { name: '固定版本' })).not.toBeInTheDocument();
    expect(screen.getByTestId('pack-catalog-center')).toBeInTheDocument();
    expect(screen.queryByTestId('professional-pack-lawyer-cn')).not.toBeInTheDocument();
    expect(screen.getByText(/通用基础版始终可用/)).toBeInTheDocument();
    fireEvent.click(screen.getByText('导入许可证'));
    expect(screen.getByTestId('lawyer-subscription-panel')).toHaveTextContent('社区版包含');
  });

  it('merges installed role records and catalog status into one card per pack', async () => {
    mockCatalog([catalogPack('lawyer-cn', '律师工作包'), catalogPack('finance-cn', '财务审计包'), catalogPack('ip-cn', '知识产权包')]);
    mockStates([
      installState('lawyer-cn', 'installed', true),
      installState('finance-cn', 'not-installed'),
      installState('ip-cn', 'update-available', true),
    ]);
    vi.spyOn(window.electron, 'rolePacksList').mockResolvedValue([
      { id: 'lawyer-cn', source: 'official', activeVersion: '1.0.0', manifest: { name: '律师工作包', description: '律师工作' } },
      { id: 'finance-cn', source: 'official', activeVersion: '1.0.0', manifest: { name: '财务审计包', description: '财务审计' } },
      { id: 'ip-cn', source: 'official', activeVersion: '1.0.0', manifest: { name: '知识产权包', description: '知识产权核查' } },
    ] as never);
    vi.spyOn(window.electron, 'entitlementGetMany').mockResolvedValue([
      { mode: 'subscription', code: 'lawyer-cn', status: 'active', active: true, message: '律师订阅有效', lastValidatedAt: 1 },
      { mode: 'subscription', code: 'finance-cn', status: 'missing', active: false, message: '尚未激活有效订阅', lastValidatedAt: 1 },
      { mode: 'subscription', code: 'ip-cn', status: 'active', active: true, message: '知识产权订阅有效', lastValidatedAt: 1 },
    ]);

    render(<EntitlementCenter />);
    const lawyer = await screen.findByTestId('pack-catalog-lawyer-cn');
    const finance = screen.getByTestId('pack-catalog-finance-cn');
    const ip = screen.getByTestId('pack-catalog-ip-cn');
    await waitFor(() => expect(within(finance).getByRole('button', { name: '授权有效后安装' })).toBeDisabled());
    expect(screen.getAllByTestId('pack-catalog-lawyer-cn')).toHaveLength(1);
    expect(screen.getAllByTestId('pack-catalog-finance-cn')).toHaveLength(1);
    expect(screen.getAllByTestId('pack-catalog-ip-cn')).toHaveLength(1);
    expect(lawyer).toHaveTextContent('已安装，已暂停新选择');
    expect(finance).toHaveTextContent('尚未安装，不能用于新选择');
    expect(within(ip).getByRole('button', { name: '更新' })).toBeEnabled();
    expect(screen.queryByTestId('professional-pack-lawyer-cn')).not.toBeInTheDocument();
  });

  it('switches subscription management from a catalog card without selecting a conversation role', async () => {
    vi.spyOn(window.electron, 'entitlementGetMany').mockResolvedValue([
      { mode: 'subscription', code: 'lawyer-cn', status: 'active', active: true, message: '有效', lastValidatedAt: 1 },
      { mode: 'subscription', code: 'finance-cn', status: 'missing', active: false, message: '尚未激活有效订阅', lastValidatedAt: 1 },
      { mode: 'subscription', code: 'ip-cn', status: 'active', active: true, message: '有效', lastValidatedAt: 1 },
    ]);
    mockCatalog([catalogPack('finance-cn', '财务审计包')]);
    mockStates([installState('finance-cn', 'not-installed')]);
    const activate = vi.spyOn(window.electron, 'entitlementActivate').mockResolvedValue({ mode: 'subscription', code: 'finance-cn', status: 'active', active: true, plan: 'monthly', message: '有效', lastValidatedAt: 1 });
    useProfessionalPreferenceStore.setState({ enabledByPack: { 'finance-cn': false } });
    render(<EntitlementCenter />);
    const finance = await screen.findByTestId('pack-catalog-finance-cn');
    fireEvent.click(within(finance).getByRole('button', { name: '管理订阅' }));
    expect(screen.getByTestId('lawyer-subscription-panel')).toHaveAttribute('data-pack-id', 'finance-cn');
    fireEvent.click(screen.getByRole('button', { name: '导入许可证' }));
    fireEvent.change(screen.getByLabelText('许可证或激活码'), { target: { value: '{"license":true}' } });
    fireEvent.click(screen.getByRole('button', { name: '验证并启用' }));
    await waitFor(() => expect(activate).toHaveBeenCalledWith('{"license":true}', 'finance-cn'));
    expect(useProfessionalPreferenceStore.getState().enabledByPack['finance-cn']).toBe(false);
    expect(await screen.findByRole('status')).toHaveTextContent('已保留暂停新选择偏好');
    expect(useChatStore.getState().currentSessionId).toBeNull();
  });

  it('distinguishes expired and never-activated subscriptions while retaining installed versions', async () => {
    vi.spyOn(window.electron, 'entitlementGetMany').mockResolvedValue([
      { mode: 'subscription', code: 'lawyer-cn', status: 'active', active: true, message: '有效', lastValidatedAt: 1 },
      { mode: 'subscription', code: 'finance-cn', status: 'expired', active: false, message: '财务审计与对账包订阅已到期', lastValidatedAt: 1 },
      { mode: 'subscription', code: 'ip-cn', status: 'missing', active: false, message: '知识产权核查包尚未激活有效订阅', lastValidatedAt: 1 },
    ]);
    mockCatalog([catalogPack('finance-cn', '财务审计包'), catalogPack('ip-cn', '知识产权包')]);
    mockStates([installState('finance-cn', 'installed', true), installState('ip-cn', 'installed', true)]);
    render(<EntitlementCenter />);
    const finance = await screen.findByTestId('pack-catalog-finance-cn');
    const ip = screen.getByTestId('pack-catalog-ip-cn');
    await waitFor(() => expect(finance).toHaveTextContent('财务审计与对账包订阅已到期'));
    expect(finance).toHaveTextContent('本机版本与历史记录仍保留');
    expect(finance).toHaveAttribute('data-entitlement', 'expired');
    expect(ip).toHaveTextContent('知识产权核查包尚未激活有效订阅');
    expect(ip).toHaveTextContent('本机版本与历史记录仍保留');
    expect(ip).toHaveAttribute('data-entitlement', 'missing');
  });

  it('prioritizes current plan and usage while keeping license entry secondary', async () => {
    const dispatch = vi.spyOn(window, 'dispatchEvent');
    render(<EntitlementCenter />);
    const panel = await screen.findByTestId('lawyer-subscription-panel');
    expect(panel).toHaveTextContent('当前套餐');
    expect(panel).toHaveTextContent('使用统计');
    expect(screen.queryByLabelText('许可证或激活码')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '使用统计' }));
    expect(dispatch.mock.calls.some(([event]) => (event as CustomEvent).type === 'myagent-open-metrics')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: '导入许可证' }));
    expect(screen.getByLabelText('许可证或激活码')).toBeInTheDocument();
  });

  it('does not report online verification success when a failed refresh reuses a valid local snapshot', async () => {
    mockOnlineLawyer();
    vi.spyOn(window.electron, 'entitlementRefresh').mockResolvedValue({
      mode: 'subscription', code: 'lawyer-cn', status: 'active', active: true,
      message: '授权服务网络超时', lastValidatedAt: 2, lastOnlineValidatedAt: 100,
    });
    render(<EntitlementCenter />);
    const panel = await screen.findByTestId('lawyer-subscription-panel');
    await waitFor(() => expect(panel).toHaveTextContent('授权状态：授权有效'));
    fireEvent.click(screen.getByRole('button', { name: '在线核验' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('在线核验未完成：授权服务网络超时');
    expect(screen.queryByText(/已完成在线核验/)).not.toBeInTheDocument();
  });

  it('confirms a newly validated renewal without overwriting an explicit paused preference', async () => {
    mockOnlineLawyer();
    useLawyerPreferenceStore.setState({ autoEnabled: false });
    vi.spyOn(window.electron, 'entitlementRefresh').mockResolvedValue({
      mode: 'subscription', code: 'lawyer-cn', status: 'active', active: true,
      message: '授权有效', lastValidatedAt: 2, lastOnlineValidatedAt: 200,
    });
    render(<EntitlementCenter />);
    const panel = await screen.findByTestId('lawyer-subscription-panel');
    await waitFor(() => expect(panel).toHaveTextContent('授权状态：授权有效'));
    fireEvent.click(screen.getByRole('button', { name: '在线核验' }));
    expect(await screen.findByRole('status')).toHaveTextContent('已完成在线核验：授权有效');
    expect(useLawyerPreferenceStore.getState().autoEnabled).toBe(false);
  });

  it('keeps history and the general base available after expiration', async () => {
    vi.spyOn(window.electron, 'entitlementGet').mockResolvedValue({ mode: 'subscription', code: 'lawyer-cn', status: 'expired', active: false, message: '律师包订阅已到期', lastValidatedAt: Date.now() });
    vi.spyOn(window.electron, 'entitlementMode').mockResolvedValue({ mode: 'subscription', serviceConfigured: false });
    vi.spyOn(window.electron, 'entitlementGetMany').mockResolvedValue([
      { mode: 'subscription', code: 'lawyer-cn', status: 'expired', active: false, message: '律师包订阅已到期', lastValidatedAt: 1 },
      { mode: 'subscription', code: 'finance-cn', status: 'active', active: true, message: '有效', lastValidatedAt: 1 },
      { mode: 'subscription', code: 'ip-cn', status: 'active', active: true, message: '有效', lastValidatedAt: 1 },
    ]);
    render(<EntitlementCenter />);
    await waitFor(() => expect(within(screen.getByTestId('lawyer-subscription-panel')).getByText('律师包订阅已到期')).toBeInTheDocument());
    expect(screen.getByText(/历史会话、案件材料、已生成文书和通用对话始终可查看/)).toBeInTheDocument();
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
