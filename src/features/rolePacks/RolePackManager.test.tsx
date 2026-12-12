import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useEntitlementStore } from '../entitlement/store';
import { useProfessionalPreferenceStore } from '../entitlement/professionalPreference';
import { RolePackManager } from './RolePackManager';
import { TEST_RESEARCHER_ROLE_PACK as RESEARCHER_ROLE_PACK } from './testFixtures';
import { runRolePackTests } from './evaluator';
import type { RolePackManifest, RolePackRecord, RolePackSource, RolePackVersionRecord, RolePacksAPI } from './types';

function manifest(id = 'review-helper', version = '2.0.0'): RolePackManifest {
  return {
    ...JSON.parse(JSON.stringify(RESEARCHER_ROLE_PACK)) as RolePackManifest,
    id,
    version,
    name: id === 'review-helper' ? '声明式复核助手' : '财务审计与对账',
    description: '只包含声明式能力、来源约束和可复核工作流。',
  };
}

function fixture(options: { id?: string; source?: RolePackSource } = {}): { api: RolePacksAPI; currentManifest: RolePackManifest } {
  const id = options.id ?? 'review-helper';
  const source = options.source ?? 'installed';
  let activeVersion = '2.0.0';
  const oldManifest = manifest(id, '1.0.0');
  const newManifest = manifest(id);
  const pack = (): RolePackRecord => {
    const activeManifest = activeVersion === '2.0.0' ? newManifest : oldManifest;
    return {
      id, activeVersion, manifest: activeManifest, source, versionCount: 2,
      installedAt: 1, updatedAt: 2, grantedPermissions: [],
    };
  };
  const versions = (): RolePackVersionRecord[] => [newManifest, oldManifest].map((item, index) => ({
    version: item.version, manifest: item, source, installedAt: index, grantedPermissions: [], active: item.version === activeVersion,
  }));
  return {
    currentManifest: newManifest,
    api: {
      rolePacksList: vi.fn(async () => [pack()]),
      rolePacksListVersions: vi.fn(async () => versions()),
      rolePacksTest: vi.fn(async () => ({ ok: true as const, result: runRolePackTests(newManifest, 10) })),
      rolePacksRollback: vi.fn(async ({ version }) => { activeVersion = version; return { ok: true as const, pack: pack() }; }),
      rolePacksInstall: vi.fn(async (input) => ({ ok: true as const, pack: { ...pack(), manifest: 'manifest' in input ? input.manifest : input } })),
    },
  };
}

beforeEach(async () => {
  useProfessionalPreferenceStore.setState({ enabledByPack: { 'review-helper': false } });
  await useEntitlementStore.getState().refresh();
});

describe('RolePackManager', () => {
  it('shows declarative details and permissions, controls availability, tests and rolls back', async () => {
    const { api } = fixture();
    const view = render(<RolePackManager activeIds={[]} api={api} />);

    expect(await screen.findByText('review-helper@2.0.0')).toBeInTheDocument();
    expect(screen.getByText(/只包含声明式能力/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '声明式复核助手：设为可选' }));
    expect(useProfessionalPreferenceStore.getState().enabledByPack['review-helper']).toBe(true);
    fireEvent.click(screen.getByText('高级：能力、权限与版本'));
    expect(screen.getByText('来源约束研究')).toBeInTheDocument();
    expect(screen.getByText(/已声明：network.read, tools.invoke/)).toBeInTheDocument();
    expect(screen.getByText('默认拒绝；已授权：无')).toBeInTheDocument();
    expect(screen.getByLabelText('review-helper 回滚版本').querySelectorAll('option')).toHaveLength(2);

    fireEvent.click(screen.getByRole('button', { name: '运行当前版本测试' }));
    await waitFor(() => expect(api.rolePacksTest).toHaveBeenCalledWith({ id: 'review-helper' }));
    expect(await screen.findByTestId('role-pack-tests-review-helper')).toHaveTextContent('测试结果：2/2 通过 · 2.0.0');
    expect(screen.getByText('标准原始资料可定位')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('review-helper 回滚版本'), { target: { value: '1.0.0' } });
    fireEvent.click(screen.getByRole('button', { name: 'review-helper 回滚到此版本' }));
    await waitFor(() => expect(api.rolePacksRollback).toHaveBeenCalledWith({ id: 'review-helper', version: '1.0.0' }));
    expect(await screen.findByText('review-helper@1.0.0')).toBeInTheDocument();
    expect(screen.getByLabelText('review-helper 回滚版本').querySelectorAll('option')).toHaveLength(2);

    view.rerender(<RolePackManager activeIds={['review-helper']} api={api} />);
    fireEvent.click(screen.getByRole('button', { name: '声明式复核助手：设为不可选' }));
    expect(useProfessionalPreferenceStore.getState().enabledByPack['review-helper']).toBe(false);
  });

  it('routes official signed packs to complete release management instead of manifest-only rollback', async () => {
    const { api } = fixture({ id: 'finance-cn', source: 'official' });
    vi.mocked(api.rolePacksListVersions).mockRejectedValue(new Error('角色包不存在：finance-cn'));
    const dispatch = vi.spyOn(window, 'dispatchEvent');
    render(<RolePackManager activeIds={[]} api={api} />);

    expect(await screen.findByText('finance-cn@2.0.0')).toBeInTheDocument();
    expect(screen.getByText(/完整签名发布代际管理/)).toBeInTheDocument();
    expect(screen.queryByText('高级：能力、权限与版本')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '管理版本与更新' }));
    expect(dispatch.mock.calls.some(([event]) => (event as CustomEvent).type === 'myagent-open-agent-tab'
      && (event as CustomEvent).detail?.tab === 'entitlement')).toBe(true);
    expect(api.rolePacksListVersions).not.toHaveBeenCalled();
    expect(api.rolePacksTest).not.toHaveBeenCalled();
    expect(api.rolePacksRollback).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('loads legacy versions alongside official releases without querying the legacy registry for signed packs', async () => {
    useProfessionalPreferenceStore.setState({ enabledByPack: { 'review-helper': true } });
    const legacy = fixture();
    const official = fixture({ id: 'finance-cn', source: 'official' });
    vi.mocked(legacy.api.rolePacksList).mockResolvedValue([
      ...(await official.api.rolePacksList()),
      ...(await legacy.api.rolePacksList()),
    ]);
    const listVersions = legacy.api.rolePacksListVersions;
    vi.mocked(listVersions).mockImplementation(async ({ id }) => {
      if (id === 'finance-cn') throw new Error('角色包不存在：finance-cn');
      return [{ version: legacy.currentManifest.version, manifest: legacy.currentManifest, source: 'installed', installedAt: 1, grantedPermissions: [], active: true }];
    });

    render(<RolePackManager activeIds={[]} api={legacy.api} />);

    expect(await screen.findByText('finance-cn@2.0.0')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText('review-helper 回滚版本').querySelectorAll('option')).toHaveLength(1));
    expect(listVersions).toHaveBeenCalledTimes(1);
    expect(listVersions).toHaveBeenCalledWith({ id: 'review-helper' });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('locks configuration and selection for an unsubscribed professional pack', async () => {
    const missingSnapshot = { mode: 'subscription' as const, code: 'finance-cn' as const, status: 'missing' as const, active: false, message: '尚未激活有效订阅', lastValidatedAt: 1 };
    useEntitlementStore.setState({ loaded: true, mode: 'subscription', snapshot: missingSnapshot, snapshots: { 'finance-cn': missingSnapshot } });
    const { api } = fixture({ id: 'finance-cn', source: 'official' });
    render(<RolePackManager activeIds={[]} api={api} />);
    expect(await screen.findByText(/未订阅 · 尚未激活有效订阅/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '财务审计与对账：设为不可选' })).toBeEnabled();
    expect(screen.queryByText('高级：能力、权限与版本')).not.toBeInTheDocument();
    expect(screen.getByText('未订阅，不能配置或选择此职业包；历史版本和已有会话仍保留。')).toBeInTheDocument();
  });

  it('installs declarative JSON without implicitly granting its declared permissions', async () => {
    const { api, currentManifest } = fixture();
    render(<RolePackManager activeIds={['review-helper']} api={api} />);
    expect(await screen.findByText('review-helper@2.0.0')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('角色包 Manifest JSON'), { target: { value: JSON.stringify(currentManifest) } });
    fireEvent.click(screen.getByRole('button', { name: '校验并安装' }));
    await waitFor(() => expect(api.rolePacksInstall).toHaveBeenCalledWith(currentManifest));
    expect(api.rolePacksInstall).not.toHaveBeenCalledWith(expect.objectContaining({ grantedPermissions: expect.any(Array) }));
  });
});
