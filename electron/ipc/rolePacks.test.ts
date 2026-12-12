// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { TEST_RESEARCHER_ROLE_PACK as RESEARCHER_ROLE_PACK } from '../../src/features/rolePacks/testFixtures';
import { ROLE_PACKS_IPC_CHANNELS, type RolePackManifest } from '../../src/features/rolePacks/types';

const state = vi.hoisted(() => ({ userData: '', handlers: new Map<string, (...args: any[]) => any>() }));
vi.mock('electron', () => ({
  app: { getPath: () => state.userData },
  ipcMain: { handle: (channel: string, handler: (...args: any[]) => any) => state.handlers.set(channel, handler) },
}));
import { installRolePack, registerOfficialRolePackProvider } from './rolePacks';
import { isSubscriptionPack } from '../../src/features/entitlement/packPolicy';

function manifest(version: string): RolePackManifest {
  return { ...JSON.parse(JSON.stringify(RESEARCHER_ROLE_PACK)) as RolePackManifest, id: 'versioned-researcher', version };
}

const invoke = (channel: string, arg?: unknown) => state.handlers.get(channel)!({}, arg);

beforeAll(async () => {
  state.userData = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-role-packs-'));
});

afterAll(async () => {
  await fs.rm(state.userData, { recursive: true, force: true });
});

describe('rolePacks main-process registry and IPC', () => {
  it('does not list retired code-reviewer or researcher built-ins by default', async () => {
    const listed = await invoke(ROLE_PACKS_IPC_CHANNELS.list);
    expect(listed.map((pack: RolePackManifest) => pack.id)).toEqual([]);
  });

  it('installs declarative JSON with permissions denied by default', async () => {
    const response = await invoke(ROLE_PACKS_IPC_CHANNELS.install, manifest('1.1.0'));
    expect(response).toMatchObject({ ok: true, pack: { id: 'versioned-researcher', activeVersion: '1.1.0', versionCount: 1, grantedPermissions: [] } });
    expect(response.pack.manifest.permissions).toContain('network.read');
    const denied = await invoke(ROLE_PACKS_IPC_CHANNELS.install, { manifest: manifest('1.2.0'), grantedPermissions: ['files.read'] });
    expect(denied).toMatchObject({ ok: false, code: 'ROLE_PACK_PERMISSION_DENIED' });
    expect(await invoke(ROLE_PACKS_IPC_CHANNELS.listVersions, { id: 'versioned-researcher' })).toHaveLength(1);
  });

  it('retains existing versions, tests a selected version, and rolls back activation only', async () => {
    const selfGranted = await invoke(ROLE_PACKS_IPC_CHANNELS.install, { manifest: manifest('1.2.0'), grantedPermissions: ['network.read'] });
    expect(selfGranted).toMatchObject({ ok: false, code: 'ROLE_PACK_PERMISSION_DENIED' });
    const v2 = await installRolePack({ manifest: manifest('1.2.0'), grantedPermissions: ['network.read'] }, { hostGranted: true });
    expect(v2).toMatchObject({ activeVersion: '1.2.0', versionCount: 2, grantedPermissions: ['network.read'] });
    const before = await invoke(ROLE_PACKS_IPC_CHANNELS.listVersions, { id: 'versioned-researcher' });
    expect(before.map((version: { version: string }) => version.version)).toEqual(['1.2.0', '1.1.0']);
    expect(before.find((version: { version: string }) => version.version === '1.1.0').grantedPermissions).toEqual([]);

    const tested = await invoke(ROLE_PACKS_IPC_CHANNELS.test, { id: 'versioned-researcher', version: '1.1.0' });
    expect(tested).toMatchObject({ ok: true, result: { version: '1.1.0', passed: true, total: 2 } });
    const rolledBack = await invoke(ROLE_PACKS_IPC_CHANNELS.rollback, { id: 'versioned-researcher', version: '1.1.0' });
    expect(rolledBack).toMatchObject({ ok: true, pack: { activeVersion: '1.1.0', versionCount: 2, grantedPermissions: [] } });
    const after = await invoke(ROLE_PACKS_IPC_CHANNELS.listVersions, { id: 'versioned-researcher' });
    expect(after).toHaveLength(2);
    expect(after.filter((version: { active: boolean }) => version.active).map((version: { version: string }) => version.version)).toEqual(['1.1.0']);
    for (const previous of before) {
      expect(after.find((version: { version: string }) => version.version === previous.version).manifest).toEqual(previous.manifest);
    }
    const persisted = JSON.parse(await fs.readFile(path.join(state.userData, 'role-packs.json'), 'utf8'));
    const stored = persisted.packs.find((pack: { id: string }) => pack.id === 'versioned-researcher');
    expect(stored.activeVersion).toBe('1.1.0');
    expect(stored.versions.map((version: { version: string }) => version.version).sort()).toEqual(['1.1.0', '1.2.0']);
  });

  it('rejects unsigned renderer replacement of an official professional pack', async () => {
    const replacement = { ...manifest('99.0.0'), id: 'finance-cn' };
    expect(await invoke(ROLE_PACKS_IPC_CHANNELS.install, replacement)).toMatchObject({ ok: false, code: 'ROLE_PACK_MANIFEST_INVALID' });
    expect((await invoke(ROLE_PACKS_IPC_CHANNELS.list)).some((pack: { id: string }) => pack.id === 'finance-cn')).toBe(false);
  });

  it('registers dynamic signed pack identities offline and rejects their unsigned replacement', async () => {
    const officialManifest = { ...manifest('1.0.0'), id: 'tax-review-cn' };
    registerOfficialRolePackProvider(async () => [{
      id: 'tax-review-cn', activeVersion: '1.0.0', manifest: officialManifest, source: 'official',
      versionCount: 1, installedAt: 1, updatedAt: 1, grantedPermissions: [],
    }]);
    try {
      const listed = await invoke(ROLE_PACKS_IPC_CHANNELS.list);
      expect(listed.find((pack: { id: string }) => pack.id === 'tax-review-cn')?.source).toBe('official');
      expect(isSubscriptionPack('tax-review-cn')).toBe(true);
      expect(await invoke(ROLE_PACKS_IPC_CHANNELS.test, { id: 'tax-review-cn' })).toMatchObject({ ok: true, result: { rolePackId: 'tax-review-cn', version: '1.0.0', passed: true } });
      expect(await invoke(ROLE_PACKS_IPC_CHANNELS.install, { ...officialManifest, version: '99.0.0' })).toMatchObject({ ok: false, code: 'ROLE_PACK_MANIFEST_INVALID' });
    } finally {
      registerOfficialRolePackProvider(async () => []);
    }
  });

  it('rejects incompatible, executable, duplicate-content and unknown-version requests', async () => {
    const incompatible = manifest('2.0.0');
    incompatible.apiVersion = '2.0.0';
    expect(await invoke(ROLE_PACKS_IPC_CHANNELS.install, incompatible)).toMatchObject({ ok: false, code: 'ROLE_PACK_API_INCOMPATIBLE' });
    expect(await invoke(ROLE_PACKS_IPC_CHANNELS.install, { ...manifest('1.3.0'), code: 'process.exit(1)' })).toMatchObject({ ok: false, code: 'ROLE_PACK_MANIFEST_INVALID' });
    const changed = manifest('1.2.0');
    changed.description = '试图覆盖已安装版本';
    expect(await invoke(ROLE_PACKS_IPC_CHANNELS.install, changed)).toMatchObject({ ok: false, code: 'ROLE_PACK_VERSION_EXISTS' });
    expect(await invoke(ROLE_PACKS_IPC_CHANNELS.rollback, { id: 'versioned-researcher', version: '9.9.9' })).toMatchObject({ ok: false, code: 'ROLE_PACK_VERSION_NOT_FOUND' });
    expect((await invoke(ROLE_PACKS_IPC_CHANNELS.listVersions, { id: 'versioned-researcher' }))).toHaveLength(2);
  });
});
