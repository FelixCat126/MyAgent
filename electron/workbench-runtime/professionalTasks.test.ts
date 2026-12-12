// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const state = vi.hoisted(() => ({
  fixture: '',
  handlers: new Map<string, (...args: any[]) => any>(),
}));

vi.mock('electron', () => ({
  app: {
    getPath: (name: string) => name === 'documents' ? path.join(state.fixture, 'documents') : state.fixture,
    getVersion: () => '1.4.0',
  },
  ipcMain: { handle: (channel: string, handler: (...args: any[]) => any) => state.handlers.set(channel, handler), on: () => undefined },
  BrowserWindow: { getAllWindows: () => [] },
  Notification: { isSupported: () => false },
  dialog: {},
  safeStorage: { isEncryptionAvailable: () => false },
}));

import { getRuntimeLedger, registerRuntimeIpc, shutdownRuntime } from './index';

describe('professional task recovery without an installed executor', () => {
  it('keeps the exact release and waits for installation instead of dispatching to general chat', async () => {
    state.fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-professional-runtime-'));
    try {
      registerRuntimeIpc();
      const origin = { packId: 'finance-cn', version: '1.0.0', releaseDigest: 'b'.repeat(64), checkpointVersion: 1 };
      await expect(state.handlers.get('runtime-create-task')!({}, { title: '伪造职业任务', kind: 'professional-pack', origin })).rejects.toThrow('签名职业包服务');
      const ledger = await getRuntimeLedger();
      const task = await ledger.create({ title: '历史财务任务', kind: 'professional-pack', origin, checkpoint: { completed: ['sources'] } });
      await state.handlers.get('runtime-start-task')!({}, task.id);
      let current;
      for (let index = 0; index < 50; index += 1) {
        current = (await state.handlers.get('runtime-get-state')!()).tasks.find((item: { id: string }) => item.id === task.id);
        if (current.status === 'awaiting_action') break;
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      expect(current).toMatchObject({ kind: 'professional-pack', status: 'awaiting_action', origin, checkpoint: { completed: ['sources'] } });
      expect(current.error).toContain('finance-cn@1.0.0');
      expect(current.error).toContain('未删除');
      await expect(state.handlers.get('runtime-complete-task')!({}, { id: task.id, result: { published: true } })).rejects.toThrow('专用职业包 API');
      await expect(state.handlers.get('runtime-record-step')!({}, { taskId: task.id, key: 'forged', title: '伪造步骤', status: 'completed' })).rejects.toThrow('专用职业包 API');
      await expect(state.handlers.get('runtime-save-checkpoint')!({}, { id: task.id, checkpoint: { pendingReview: null } })).rejects.toThrow('专用职业包 API');
      await expect(state.handlers.get('runtime-claim-task')!({}, task.id)).rejects.toThrow('专用职业包 API');
      current = (await state.handlers.get('runtime-get-state')!()).tasks.find((item: { id: string }) => item.id === task.id);
      expect(current).toMatchObject({ status: 'awaiting_action', checkpoint: { completed: ['sources'] } });
      expect(current.result).toBeUndefined();
      await shutdownRuntime();
    } finally {
      await fs.rm(state.fixture, { recursive: true, force: true });
    }
  });
});
