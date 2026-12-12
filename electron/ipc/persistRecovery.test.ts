// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  ipcMain: { handle: vi.fn(), on: vi.fn() },
  app: { getPath: () => os.tmpdir() },
}));

import { recoverFromRollingBackupSync } from './persist';

describe('persist rolling-backup self-healing recovery', () => {
  it('recovers the newest valid JSON generation when primary file is missing or corrupt', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'myagent-persist-rec-'));
    try {
      const target = path.join(tmp, 'persist', 'setting-storage.json');
      const bakRoot = path.join(tmp, 'persist.bak');
      fs.mkdirSync(path.join(bakRoot, 'bak-0'), { recursive: true });
      fs.mkdirSync(path.join(bakRoot, 'bak-1'), { recursive: true });
      fs.writeFileSync(path.join(bakRoot, 'bak-0', 'setting-storage.json'), '{"state":{"theme":"dark"}}');
      fs.writeFileSync(path.join(bakRoot, 'bak-1', 'setting-storage.json'), '{broken json');

      const recovered = recoverFromRollingBackupSync('setting-storage', target, bakRoot);
      expect(recovered).toBe('{"state":{"theme":"dark"}}');
      expect(fs.readFileSync(target, 'utf-8')).toBe('{"state":{"theme":"dark"}}');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
