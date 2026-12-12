import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProfessionalPackRendererAPI } from '../packs/api';
import type {
  PackCatalogItem,
  PackCatalogResponse,
  PackInstallState,
  PackInstallStatus,
  ProfessionalPackOrigin,
} from '../packs/types';
import type { EntitlementSnapshot } from '../entitlement/types';
import { clearRegisteredPackEntitlementCodesForTests, isSubscriptionPack } from '../entitlement/packPolicy';
import { useEntitlementStore, type ProfessionalPackSnapshots } from '../entitlement/store';
import { useChatStore } from '../../store/chatStore';
import { PackCatalogCenter } from './PackCatalogCenter';

function api(): ProfessionalPackRendererAPI {
  return window.electron as unknown as ProfessionalPackRendererAPI;
}

function origin(packId: string, version = '1.0.0'): ProfessionalPackOrigin {
  return { packId, version, releaseDigest: 'a'.repeat(64), checkpointVersion: 1 };
}

function pack(packId: string, name: string, version = '2.0.0'): PackCatalogItem {
  return {
    packId,
    name,
    description: `${name}的安全能力说明`,
    publisherId: 'myagent-official',
    latest: {
      packId,
      version,
      releaseId: `${packId}-release-${version}`,
      rolePack: { name: '不应展示的 Manifest 名称' },
      workspace: { views: [{ label: '不应展示的执行节点' }] },
    },
    archiveSha256: 'b'.repeat(64),
    archiveBytes: 1024,
    publishedAt: '2026-11-01T00:00:00.000Z',
  } as unknown as PackCatalogItem;
}

function catalog(packs: PackCatalogItem[]): PackCatalogResponse {
  return { generatedAt: '2026-11-02T00:00:00.000Z', packs };
}

function state(packId: string, status: PackInstallStatus, patch: Partial<PackInstallState> = {}): PackInstallState {
  return { packId, status, pinned: false, updatedAt: 1, ...patch };
}

function snapshot(code: string, active = true): EntitlementSnapshot {
  return {
    mode: 'subscription',
    code,
    status: active ? 'active' : 'missing',
    active,
    message: active ? '订阅有效' : '尚未激活有效订阅',
    lastValidatedAt: 1,
  };
}

function snapshots(...entries: Array<readonly [string, boolean]>): ProfessionalPackSnapshots {
  return Object.fromEntries(entries.map(([code, active]) => [code, snapshot(code, active)]));
}

function mockCatalog(packs: PackCatalogItem[]): ReturnType<typeof vi.spyOn> {
  return vi.spyOn(api(), 'professionalPackCatalog').mockResolvedValue({ ok: true, catalog: catalog(packs) });
}

function mockStates(states: PackInstallState[]): ReturnType<typeof vi.spyOn> {
  return vi.spyOn(api(), 'professionalPackStates').mockResolvedValue({ ok: true, states });
}

beforeEach(() => {
  useEntitlementStore.setState({ snapshot: undefined, snapshots: {}, loaded: false });
  Object.assign(window.electron, {
    professionalPackCatalog: async () => ({ ok: true, catalog: catalog([]) }),
    professionalPackStates: async () => ({ ok: true, states: [] }),
    professionalPackInstall: async ({ packId }: { packId: string }) => ({ ok: true, state: state(packId, 'installed', { active: origin(packId, '2.0.0') }) }),
    professionalPackUpdate: async ({ packId }: { packId: string }) => ({ ok: true, state: state(packId, 'installed', { active: origin(packId, '2.0.0') }) }),
    professionalPackApproveUpdate: async ({ packId }: { packId: string }) => ({ ok: true, state: state(packId, 'installed', { active: origin(packId, '2.0.0') }) }),
    professionalPackRollback: async ({ packId, version }: { packId: string; version: string }) => ({ ok: true, state: state(packId, 'installed', { active: origin(packId, version) }) }),
    professionalPackSetPinned: async ({ packId, pinned }: { packId: string; pinned: boolean }) => ({ ok: true, state: state(packId, 'installed', { active: origin(packId), pinned }) }),
    onProfessionalPackChanged: () => () => {},
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  clearRegisteredPackEntitlementCodesForTests();
});

describe('PackCatalogCenter', () => {
  it('imports a local signed pack then refreshes local versions without changing the current conversation', async () => {
    vi.spyOn(api(), 'professionalPackCatalog').mockResolvedValue({ ok: true, catalog: { ...catalog([]), source: 'local' } });
    const installed = state('lawyer-cn', 'installed', { active: origin('lawyer-cn', '1.8.0') });
    vi.spyOn(api(), 'professionalPackStates')
      .mockResolvedValueOnce({ ok: true, states: [] })
      .mockResolvedValue({ ok: true, states: [installed] });
    const request = vi.spyOn(api(), 'professionalPackImportLocal').mockResolvedValue({ ok: true, state: installed });
    const id = useChatStore.getState().createSession();
    render(<PackCatalogCenter snapshots={snapshots(['lawyer-cn', true])} />);
    await screen.findByText('本机尚未安装职业能力包');
    fireEvent.click(screen.getByRole('button', { name: '安装本地职业包' }));
    expect(await screen.findByTestId('pack-catalog-lawyer-cn')).toHaveTextContent('当前 v1.8.0');
    expect(request).toHaveBeenCalledWith();
    expect(useChatStore.getState().sessions.find((session) => session.id === id)?.rolePackIds ?? []).toEqual([]);
  });

  it('does not report cancellation as a successful local installation and preserves import errors', async () => {
    vi.spyOn(api(), 'professionalPackCatalog').mockResolvedValue({ ok: true, catalog: { ...catalog([]), source: 'local' } });
    mockStates([]);
    vi.spyOn(api(), 'professionalPackImportLocal')
      .mockResolvedValueOnce({ ok: true, canceled: true })
      .mockResolvedValueOnce({ ok: false, error: '职业包签名不受信任' });
    render(<PackCatalogCenter />);
    await screen.findByText('本机尚未安装职业能力包');
    fireEvent.click(screen.getByRole('button', { name: '安装本地职业包' }));
    await waitFor(() => expect(screen.getByRole('button', { name: '安装本地职业包' })).toBeEnabled());
    expect(screen.queryByText(/职业包已安装/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '安装本地职业包' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('本地职业包安装失败：职业包签名不受信任');
    expect(screen.queryByText(/职业包已安装/)).not.toBeInTheDocument();
  });

  it('shows unconfigured online discovery as local mode and can refresh without an error or install actions', async () => {
    const request = vi.spyOn(api(), 'professionalPackCatalog').mockResolvedValue({
      ok: true, catalog: { ...catalog([]), source: 'local' },
    });
    mockStates([]);

    render(<PackCatalogCenter />);

    expect(await screen.findByText('在线职业包目录尚未开放')).toBeInTheDocument();
    expect(await screen.findByText('本机尚未安装职业能力包')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '重试' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '安装' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '刷新目录' }));
    await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByRole('button', { name: '刷新目录' })).toBeEnabled());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('keeps local versions manageable without offering remote actions when the directory is unconfigured', async () => {
    vi.spyOn(api(), 'professionalPackCatalog').mockResolvedValue({
      ok: true, catalog: { ...catalog([]), source: 'local' },
    });
    mockStates([state('lawyer-cn', 'update-available', { active: origin('lawyer-cn', '1.0.0') })]);
    const pin = vi.spyOn(api(), 'professionalPackSetPinned').mockResolvedValue({
      ok: true, state: state('lawyer-cn', 'installed', { active: origin('lawyer-cn'), pinned: true }),
    });
    const rollback = vi.spyOn(api(), 'professionalPackRollback').mockResolvedValue({
      ok: true, state: state('lawyer-cn', 'installed', { active: origin('lawyer-cn', '0.9.0'), pinned: true }),
    });
    const install = vi.spyOn(api(), 'professionalPackInstall');
    const update = vi.spyOn(api(), 'professionalPackUpdate');

    render(<PackCatalogCenter snapshots={snapshots(['lawyer-cn', true])} />);
    const card = await screen.findByTestId('pack-catalog-lawyer-cn');
    expect(card).toHaveTextContent('本机版本');
    expect(card).toHaveTextContent('当前 v1.0.0');
    expect(within(card).queryByRole('button', { name: '安装' })).not.toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: '更新' })).not.toBeInTheDocument();
    fireEvent.click(within(card).getByText('高级版本管理（固定版本 / 回滚）'));
    fireEvent.click(within(card).getByRole('button', { name: '固定版本' }));
    await waitFor(() => expect(pin).toHaveBeenCalledWith({ packId: 'lawyer-cn', pinned: true }));
    fireEvent.change(within(card).getByLabelText('法律包 回滚版本'), { target: { value: '0.9.0' } });
    fireEvent.click(within(card).getByRole('button', { name: '回滚' }));
    await waitFor(() => expect(rollback).toHaveBeenCalledWith({ packId: 'lawyer-cn', version: '0.9.0' }));
    expect(card).toHaveTextContent('当前 v0.9.0');
    expect(install).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it('preserves a genuine catalog failure and independently shows installed versions', async () => {
    vi.spyOn(api(), 'professionalPackCatalog').mockResolvedValue({ ok: false, error: '目录网络不可用' });
    mockStates([state('finance-cn', 'installed', { active: origin('finance-cn') })]);
    render(<PackCatalogCenter snapshots={snapshots(['finance-cn', true])} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('目录加载失败：目录网络不可用');
    const card = await screen.findByTestId('pack-catalog-finance-cn');
    expect(card).toHaveTextContent('当前 v1.0.0');
    expect(within(card).getByRole('button', { name: '固定版本' })).toBeEnabled();
    expect(screen.queryByText('在线职业包目录尚未开放')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '重试' })).toBeEnabled();
  });

  it('keeps a dynamically installed pack locked until its own entitlement is loaded in local mode', async () => {
    vi.spyOn(api(), 'professionalPackCatalog').mockResolvedValue({
      ok: true, catalog: { ...catalog([]), source: 'local' },
    });
    mockStates([state('tax-review-cn', 'installed', { active: origin('tax-review-cn') })]);
    render(<PackCatalogCenter snapshots={{}} />);
    const card = await screen.findByTestId('pack-catalog-tax-review-cn');
    expect(card).toHaveAttribute('data-entitlement', 'missing');
    expect(card).toHaveTextContent('未订阅');
    expect(card).not.toHaveTextContent('基础版包含');
    expect(card).not.toHaveTextContent('已安装，可在对话中手动选择');
  });

  it('registers a signed catalog pack before immediately loading its own entitlement snapshot', async () => {
    const getMany = vi.spyOn(window.electron, 'entitlementGetMany').mockImplementation(async (codes) => {
      expect(isSubscriptionPack('tax-review-cn')).toBe(true);
      return codes.map((code) => snapshot(code, code === 'tax-review-cn'));
    });
    mockCatalog([pack('tax-review-cn', '税务复核包')]);
    mockStates([state('tax-review-cn', 'not-installed')]);

    render(<PackCatalogCenter />);

    const card = await screen.findByTestId('pack-catalog-tax-review-cn');
    await waitFor(() => expect(card).toHaveAttribute('data-entitlement', 'active'));
    expect(getMany.mock.calls.some(([codes]) => codes.includes('tax-review-cn'))).toBe(true);
    expect(card).not.toHaveTextContent('基础版包含');
    expect(within(card).getByRole('button', { name: '安装' })).toBeEnabled();
  });

  it('does not hide local installation-state failures behind the local mode empty state', async () => {
    vi.spyOn(api(), 'professionalPackCatalog').mockResolvedValue({
      ok: true, catalog: { ...catalog([]), source: 'local' },
    });
    vi.spyOn(api(), 'professionalPackStates').mockResolvedValue({ ok: false, error: '本机状态不可读' });
    render(<PackCatalogCenter />);
    expect(await screen.findByRole('alert')).toHaveTextContent('安装状态读取失败：本机状态不可读');
    expect(screen.queryByText('本机尚未安装职业能力包')).not.toBeInTheDocument();
  });

  it('loads catalog cards with independent subscription, install, download, update and pinned states', async () => {
    mockCatalog([pack('finance-cn', '财务审计包'), pack('lawyer-cn', '律师工作包'), pack('ip-cn', '知识产权包')]);
    mockStates([
      state('finance-cn', 'not-installed'),
      state('lawyer-cn', 'update-available', { active: origin('lawyer-cn'), pinned: true }),
      state('ip-cn', 'downloading', { progress: 42 }),
    ]);

    render(<PackCatalogCenter entitlementSnapshots={snapshots(['finance-cn', true], ['lawyer-cn', false], ['ip-cn', true])} />);

    const finance = await screen.findByTestId('pack-catalog-finance-cn');
    const lawyer = screen.getByTestId('pack-catalog-lawyer-cn');
    const ip = screen.getByTestId('pack-catalog-ip-cn');
    await waitFor(() => expect(finance).toHaveAttribute('data-status', 'not-installed'));
    expect(finance).toHaveTextContent('财务审计包的安全能力说明');
    expect(within(finance).getByTestId('pack-subscription-finance-cn')).toHaveTextContent('授权有效');
    expect(finance).toHaveTextContent('尚未安装，不能用于新选择');
    expect(within(finance).getByRole('button', { name: '安装' })).toBeEnabled();

    expect(lawyer).toHaveAttribute('data-status', 'update-available');
    expect(lawyer).toHaveTextContent('未订阅');
    expect(lawyer).toHaveTextContent('有更新');
    expect(lawyer).toHaveTextContent('固定版本');
    expect(lawyer).toHaveTextContent('不能用于新选择');
    expect(within(lawyer).getByRole('button', { name: '更新' })).toBeDisabled();

    expect(ip).toHaveTextContent('下载中');
    expect(within(ip).getByRole('progressbar', { name: '知识产权包 安装进度' })).toHaveAttribute('value', '42');
    expect(screen.queryByText(/Manifest|执行节点/)).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitemradio')).not.toBeInTheDocument();
    expect(within(finance).getByRole('checkbox', { name: '允许新选择财务审计包' })).toBeDisabled();
  });

  it('retries a failed catalog without hiding the failure or losing the retry action', async () => {
    const request = vi.spyOn(api(), 'professionalPackCatalog')
      .mockRejectedValueOnce(new Error('目录网络不可用'))
      .mockResolvedValueOnce({ ok: true, catalog: catalog([pack('finance-cn', '财务审计包')]) });
    mockStates([]);

    render(<PackCatalogCenter snapshots={snapshots(['finance-cn', true])} />);

    expect(await screen.findByRole('alert')).toHaveTextContent('目录加载失败：目录网络不可用');
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    expect(await screen.findByTestId('pack-catalog-finance-cn')).toHaveTextContent('财务审计包');
    expect(request).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(/目录加载失败/)).not.toBeInTheDocument();
  });

  it('installs an actively subscribed pack from the entitlement store and blocks an unsubscribed pack', async () => {
    const financeSnapshot = snapshot('finance-cn');
    vi.spyOn(window.electron, 'entitlementGetMany').mockImplementation(async (codes) => codes.map((code) => snapshot(code, code === 'finance-cn')));
    vi.spyOn(window.electron, 'entitlementMode').mockResolvedValue({ mode: 'subscription', serviceConfigured: false });
    useEntitlementStore.setState({ loaded: true, snapshots: { 'finance-cn': financeSnapshot } });
    mockCatalog([pack('finance-cn', '财务审计包'), pack('lawyer-cn', '律师工作包')]);
    mockStates([state('finance-cn', 'not-installed'), state('lawyer-cn', 'not-installed')]);
    const install = vi.spyOn(api(), 'professionalPackInstall').mockResolvedValue({
      ok: true,
      state: state('finance-cn', 'installed', { active: origin('finance-cn', '2.0.0') }),
    });

    render(<PackCatalogCenter />);

    const finance = await screen.findByTestId('pack-catalog-finance-cn');
    const lawyer = screen.getByTestId('pack-catalog-lawyer-cn');
    await waitFor(() => expect(within(finance).getByRole('button', { name: '安装' })).toBeEnabled());
    expect(within(lawyer).getByRole('button', { name: '授权有效后安装' })).toBeDisabled();
    fireEvent.click(within(lawyer).getByRole('button', { name: '授权有效后安装' }));
    expect(install).not.toHaveBeenCalled();

    fireEvent.click(within(finance).getByRole('button', { name: '安装' }));
    await waitFor(() => expect(install).toHaveBeenCalledWith({ packId: 'finance-cn', releaseId: 'finance-cn-release-2.0.0' }));
    expect(await within(finance).findByText('已安装')).toBeInTheDocument();
    expect(finance).toHaveTextContent('已安装并允许新选择');
    expect(install).toHaveBeenCalledTimes(1);
  });

  it('updates a pack and explicitly approves an update awaiting permission confirmation', async () => {
    mockCatalog([pack('finance-cn', '财务审计包'), pack('ip-cn', '知识产权包')]);
    mockStates([
      state('finance-cn', 'update-available', { active: origin('finance-cn') }),
      state('ip-cn', 'awaiting-permission', { active: origin('ip-cn'), available: origin('ip-cn', '2.0.0') }),
    ]);
    const update = vi.spyOn(api(), 'professionalPackUpdate').mockResolvedValue({
      ok: true,
      state: state('finance-cn', 'installed', { active: origin('finance-cn', '2.0.0') }),
    });
    const approve = vi.spyOn(api(), 'professionalPackApproveUpdate').mockResolvedValue({
      ok: true,
      state: state('ip-cn', 'installed', { active: origin('ip-cn', '2.0.0') }),
    });

    render(<PackCatalogCenter snapshots={snapshots(['finance-cn', true], ['ip-cn', true])} />);

    const finance = await screen.findByTestId('pack-catalog-finance-cn');
    const ip = screen.getByTestId('pack-catalog-ip-cn');
    expect(ip).toHaveTextContent('更新需要权限确认。确认前不会启用新版本。');
    fireEvent.click(within(finance).getByRole('button', { name: '更新' }));
    fireEvent.click(within(ip).getByRole('button', { name: '确认权限并更新' }));

    await waitFor(() => expect(update).toHaveBeenCalledWith({ packId: 'finance-cn', releaseId: 'finance-cn-release-2.0.0' }));
    await waitFor(() => expect(approve).toHaveBeenCalledWith({ packId: 'ip-cn', releaseId: 'ip-cn-release-2.0.0' }));
    await waitFor(() => expect(finance).toHaveAttribute('data-status', 'installed'));
    await waitFor(() => expect(ip).toHaveAttribute('data-status', 'installed'));
    expect(ip).toHaveTextContent('权限已确认，更新已启用');
  });

  it('isolates one pack failure and leaves another pack installable', async () => {
    mockCatalog([pack('finance-cn', '财务审计包'), pack('ip-cn', '知识产权包')]);
    mockStates([state('finance-cn', 'not-installed'), state('ip-cn', 'not-installed')]);
    const install = vi.spyOn(api(), 'professionalPackInstall').mockImplementation(async ({ packId }) => {
      if (packId === 'finance-cn') return { ok: false, error: '签名校验失败' };
      return { ok: true, state: state(packId, 'installed', { active: origin(packId, '2.0.0') }) };
    });

    render(<PackCatalogCenter snapshots={snapshots(['finance-cn', true], ['ip-cn', true])} />);

    const finance = await screen.findByTestId('pack-catalog-finance-cn');
    const ip = screen.getByTestId('pack-catalog-ip-cn');
    fireEvent.click(within(finance).getByRole('button', { name: '安装' }));
    expect(await within(finance).findByRole('alert')).toHaveTextContent('签名校验失败');
    expect(finance).toHaveAttribute('data-status', 'not-installed');
    expect(within(ip).queryByRole('alert')).not.toBeInTheDocument();
    expect(within(ip).getByRole('button', { name: '安装' })).toBeEnabled();

    fireEvent.click(within(ip).getByRole('button', { name: '安装' }));
    await waitFor(() => expect(ip).toHaveAttribute('data-status', 'installed'));
    expect(install).toHaveBeenCalledTimes(2);
    expect(within(finance).getByRole('button', { name: '安装' })).toBeEnabled();
  });

  it('pins a version and rolls back only to an explicit installed target version', async () => {
    mockCatalog([pack('finance-cn', '财务审计包')]);
    mockStates([state('finance-cn', 'installed', { active: origin('finance-cn', '1.5.0') })]);
    const pin = vi.spyOn(api(), 'professionalPackSetPinned').mockResolvedValue({
      ok: true,
      state: state('finance-cn', 'installed', { active: origin('finance-cn', '1.5.0'), pinned: true }),
    });
    const rollback = vi.spyOn(api(), 'professionalPackRollback').mockResolvedValue({
      ok: true,
      state: state('finance-cn', 'installed', { active: origin('finance-cn', '1.0.0'), pinned: true }),
    });

    render(<PackCatalogCenter snapshots={snapshots(['finance-cn', true])} />);

    const card = await screen.findByTestId('pack-catalog-finance-cn');
    fireEvent.click(within(card).getByRole('button', { name: '固定版本' }));
    await waitFor(() => expect(pin).toHaveBeenCalledWith({ packId: 'finance-cn', pinned: true }));
    expect(await within(card).findByRole('button', { name: '取消固定' })).toBeEnabled();

    fireEvent.click(within(card).getByText('高级版本管理（固定版本 / 回滚）'));
    const target = within(card).getByLabelText('财务审计包 回滚版本');
    expect(within(card).getByRole('button', { name: '回滚' })).toBeDisabled();
    fireEvent.change(target, { target: { value: '1.0.0' } });
    fireEvent.click(within(card).getByRole('button', { name: '回滚' }));
    await waitFor(() => expect(rollback).toHaveBeenCalledWith({ packId: 'finance-cn', version: '1.0.0' }));
    expect(card).toHaveTextContent('已回滚到 1.0.0');
    expect(card).toHaveTextContent('当前 v1.0.0');
    expect(rollback).toHaveBeenCalledTimes(1);
  });

  it('refreshes installation states on professional pack changes and unsubscribes on unmount', async () => {
    const catalogRequest = mockCatalog([pack('finance-cn', '财务审计包')]);
    const statesRequest = vi.spyOn(api(), 'professionalPackStates')
      .mockResolvedValueOnce({ ok: true, states: [state('finance-cn', 'not-installed')] })
      .mockResolvedValueOnce({ ok: true, states: [state('finance-cn', 'downloading', { progress: 65 })] });
    let changed: (() => void) | undefined;
    const unsubscribe = vi.fn();
    vi.spyOn(api(), 'onProfessionalPackChanged').mockImplementation((callback) => {
      changed = callback;
      return unsubscribe;
    });

    const view = render(<PackCatalogCenter snapshots={snapshots(['finance-cn', true])} />);
    const card = await screen.findByTestId('pack-catalog-finance-cn');
    await waitFor(() => expect(card).toHaveAttribute('data-status', 'not-installed'));
    expect(changed).toBeTypeOf('function');

    await act(async () => { changed?.(); });
    await waitFor(() => expect(card).toHaveAttribute('data-status', 'downloading'));
    expect(card).toHaveTextContent('65%');
    expect(statesRequest).toHaveBeenCalledTimes(2);
    expect(catalogRequest).toHaveBeenCalledTimes(2);
    view.unmount();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('never selects or writes rolePackIds in the current conversation', async () => {
    const sessionId = useChatStore.getState().createSession();
    useChatStore.getState().setSessionRolePacks(sessionId, ['researcher']);
    useChatStore.getState().switchSession(sessionId);
    const beforeSessions = useChatStore.getState().sessions;
    const beforeCurrentId = useChatStore.getState().currentSessionId;
    const writeRolePacks = vi.spyOn(useChatStore.getState(), 'setSessionRolePacks');
    mockCatalog([pack('finance-cn', '财务审计包')]);
    mockStates([state('finance-cn', 'not-installed')]);
    vi.spyOn(api(), 'professionalPackInstall').mockResolvedValue({
      ok: true,
      state: state('finance-cn', 'installed', { active: origin('finance-cn', '2.0.0') }),
    });

    render(<PackCatalogCenter snapshots={snapshots(['finance-cn', true])} />);
    const card = await screen.findByTestId('pack-catalog-finance-cn');
    fireEvent.click(within(card).getByRole('button', { name: '安装' }));
    await waitFor(() => expect(card).toHaveAttribute('data-status', 'installed'));
    fireEvent.click(within(card).getByRole('button', { name: '固定版本' }));
    await waitFor(() => expect(within(card).getByRole('button', { name: '取消固定' })).toBeInTheDocument());

    expect(writeRolePacks).not.toHaveBeenCalled();
    expect(useChatStore.getState().currentSessionId).toBe(beforeCurrentId);
    expect(useChatStore.getState().sessions).toBe(beforeSessions);
    expect(useChatStore.getState().sessions.find((session) => session.id === sessionId)?.rolePackIds).toEqual(['researcher']);
  });
});
