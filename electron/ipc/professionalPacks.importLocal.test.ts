// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { PROFESSIONAL_PACK_IPC_CHANNELS } from '../../src/features/packs/api';
import type { ProfessionalPackCatalogService } from '../pack-service/catalogService';
import type { ProfessionalPackTaskService } from '../pack-service/taskService';
import { registerProfessionalPacksIpc } from './professionalPacks';

vi.mock('electron', () => ({ ipcMain: {} }));

describe('local professional-pack import IPC', () => {
  it('ignores renderer paths, notifies only after success and unregisters the channel', async () => {
    const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
    const changed = vi.fn();
    const importLocal = vi.fn().mockResolvedValueOnce({ ok: true, canceled: true })
      .mockResolvedValueOnce({ ok: true, state: { packId: 'signed-fixture', status: 'installed', updatedAt: 1 } })
      .mockRejectedValueOnce(new Error('签名验证失败'));
    const unregister = registerProfessionalPacksIpc({
      taskService: {} as ProfessionalPackTaskService, catalogService: {} as ProfessionalPackCatalogService,
      localImportService: { importLocal }, notifyChanged: changed,
      ipc: { handle: (channel, listener) => { handlers.set(channel, listener); }, removeHandler: channel => { handlers.delete(channel); } },
    });
    const handler = handlers.get(PROFESSIONAL_PACK_IPC_CHANNELS.importLocal)!;
    expect(await handler({}, { path: '/renderer-controlled.myagentpack', key: 'untrusted' })).toEqual({ ok: true, canceled: true });
    expect(importLocal.mock.calls[0]).toEqual([]); expect(changed).not.toHaveBeenCalled();
    expect(await handler({})).toMatchObject({ ok: true, state: { status: 'installed' } });
    expect(changed).toHaveBeenCalledTimes(1);
    expect(await handler({})).toEqual({ ok: false, error: '签名验证失败' });
    expect(changed).toHaveBeenCalledTimes(1);
    unregister(); expect(handlers.has(PROFESSIONAL_PACK_IPC_CHANNELS.importLocal)).toBe(false);
  });
});

describe('historical professional-pack details IPC', () => {
  it('passes the exact origin to the catalog projection without substituting active details', async () => {
    const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
    const origin = { packId: 'finance-cn', version: '1.0.0', releaseDigest: 'a'.repeat(64), checkpointVersion: 1 };
    const projected = { origin, manifest: { packId: 'finance-cn', version: '1.0.0' } };
    const details = vi.fn().mockResolvedValue(projected);
    const active = vi.fn();
    const unregister = registerProfessionalPacksIpc({
      taskService: {} as ProfessionalPackTaskService,
      catalogService: { details, active } as unknown as ProfessionalPackCatalogService,
      ipc: { handle: (channel, listener) => { handlers.set(channel, listener); }, removeHandler: channel => { handlers.delete(channel); } },
    });

    const handler = handlers.get(PROFESSIONAL_PACK_IPC_CHANNELS.details)!;
    expect(await handler({}, origin)).toEqual(projected);
    expect(details).toHaveBeenCalledWith(origin);
    expect(active).not.toHaveBeenCalled();
    unregister();
    expect(handlers.has(PROFESSIONAL_PACK_IPC_CHANNELS.details)).toBe(false);
  });
});
