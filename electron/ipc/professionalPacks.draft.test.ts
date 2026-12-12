// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { PROFESSIONAL_PACK_IPC_CHANNELS } from '../../src/features/packs/api';
import { registerProfessionalPacksIpc } from './professionalPacks';

const origin = { packId: 'math-pack', version: '1.0.0', releaseDigest: 'a'.repeat(64), checkpointVersion: 1 };
const key = { packId: 'math-pack', origin, workspaceId: 'workspace-1', taskScope: 'new', viewId: 'main' };
const payload = { input: { title: '草稿' }, jsonDrafts: { audit: '{"x":' } };

function setup() {
  const listeners = new Map<string, (...args: unknown[]) => unknown>();
  const ipc = {
    handle: vi.fn((channel: string, listener: (...args: unknown[]) => unknown) => { listeners.set(channel, listener); }),
    removeHandler: vi.fn((channel: string) => { listeners.delete(channel); }),
  };
  const draftService = {
    get: vi.fn(async () => ({ key, payload, updatedAt: 1 })),
    saveDraft: vi.fn(async () => ({ updatedAt: 2 })),
    clear: vi.fn(async () => undefined),
  };
  const catalogService = {
    catalog: vi.fn(), listStates: vi.fn(), active: vi.fn(), details: vi.fn(), install: vi.fn(), update: vi.fn(), approveExpandedUpdate: vi.fn(), rollback: vi.fn(), setPinned: vi.fn(),
  };
  const notifyChanged = vi.fn();
  const unregister = registerProfessionalPacksIpc({ taskService: {} as never, catalogService: catalogService as never, draftService: draftService as never, ipc, notifyChanged });
  return { listeners, draftService, notifyChanged, unregister };
}

describe('professional pack draft IPC', () => {
  it('gets, saves and clears encrypted view drafts without broadcasting pack changes', async () => {
    const { listeners, draftService, notifyChanged, unregister } = setup();
    const restored = await listeners.get(PROFESSIONAL_PACK_IPC_CHANNELS.draftGet)!({}, key);
    expect(restored).toMatchObject({ key, payload });
    const saved = await listeners.get(PROFESSIONAL_PACK_IPC_CHANNELS.draftSave)!({}, { ...key, payload });
    expect(saved).toEqual({ ok: true, updatedAt: 2 });
    const cleared = await listeners.get(PROFESSIONAL_PACK_IPC_CHANNELS.draftClear)!({}, key);
    expect(cleared).toEqual({ ok: true });
    expect(draftService.saveDraft).toHaveBeenCalledWith({ ...key, payload });
    expect(draftService.clear).toHaveBeenCalledWith(key);
    expect(notifyChanged).not.toHaveBeenCalled();
    unregister();
    expect(listeners.size).toBe(0);
  });

  it('normalizes draft save failures and rejects missing service', async () => {
    const { listeners, draftService } = setup();
    draftService.saveDraft = vi.fn().mockRejectedValue(new Error('weak encryption'));
    expect(await listeners.get(PROFESSIONAL_PACK_IPC_CHANNELS.draftSave)!({}, { ...key, payload })).toMatchObject({ ok: false });
    const without = registerProfessionalPacksIpc({ taskService: {} as never, catalogService: {} as never, ipc: { handle: vi.fn(), removeHandler: vi.fn() } });
    expect(await listeners.get(PROFESSIONAL_PACK_IPC_CHANNELS.draftSave)!({}, { ...key, payload })).toMatchObject({ ok: false });
    without();
  });
});
