// @vitest-environment node
import { describe, expect, it, beforeEach, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';

const tmpUserData = fs.mkdtempSync(path.join(os.tmpdir(), 'myagent-bak-test-'));

/** persist.ts import 时注册 IPC handler，mock 掉 electron 与连带模块 */
vi.mock('electron', () => ({
  app: { getPath: (_k: string) => tmpUserData, isReady: () => true },
  ipcMain: { handle: () => {}, on: () => {} },
  BrowserWindow: class {},
}));

vi.mock('../utils/vectorIndexPersistence', () => ({ removeAllVectorIndexes: vi.fn() }));

import { startupBackupPersist } from './persist';

function seedPersist(name: string, content: unknown): void {
  const dir = path.join(tmpUserData, 'persist');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), JSON.stringify(content), 'utf-8');
}

function bakDir(n: number): string {
  return path.join(tmpUserData, 'persist.bak', `bak-${n}`);
}

beforeEach(() => {
  fs.rmSync(path.join(tmpUserData, 'persist'), { recursive: true, force: true });
  fs.rmSync(path.join(tmpUserData, 'persist.bak'), { recursive: true, force: true });
});

describe('startupBackupPersist', () => {
  it('首次调用产生 bak-0 并包含合法 JSON 文件', () => {
    seedPersist('model-storage.json', { state: { models: [] } });
    seedPersist('setting-storage.json', { state: { locale: 'zh' } });
    startupBackupPersist();
    expect(fs.existsSync(path.join(bakDir(0), 'model-storage.json'))).toBe(true);
    expect(fs.existsSync(path.join(bakDir(0), 'setting-storage.json'))).toBe(true);
    /** 无效文件（损坏 JSON）不进入备份 */
    seedPersist('broken.json', 'not-json{');
    expect(fs.existsSync(path.join(bakDir(0), 'broken.json'))).toBe(false);
  });

  it('连续 3 次调用产生 3 代', () => {
    seedPersist('a.json', { v: 1 });
    startupBackupPersist();
    seedPersist('a.json', { v: 2 });
    startupBackupPersist();
    seedPersist('a.json', { v: 3 });
    startupBackupPersist();
    expect(fs.existsSync(bakDir(0))).toBe(true);
    expect(fs.existsSync(bakDir(1))).toBe(true);
    expect(fs.existsSync(bakDir(2))).toBe(true);
  });

  it('第 4 次调用复用最旧代（轮转，总数保持 3）', () => {
    for (let i = 0; i < 4; i++) {
      seedPersist('a.json', { round: i });
      startupBackupPersist();
    }
    const gens = [0, 1, 2].filter((n) => fs.existsSync(bakDir(n)));
    expect(gens).toHaveLength(3);
    /** 某一代的内容应是最新的 round:3 */
    const hasNewest = [0, 1, 2].some((n) => {
      const p = path.join(bakDir(n), 'a.json');
      return fs.existsSync(p) && JSON.parse(fs.readFileSync(p, 'utf-8')).round === 3;
    });
    expect(hasNewest).toBe(true);
  });

  it('persist 目录不存在 / 为空时不创建备份', () => {
    startupBackupPersist();
    expect(fs.existsSync(path.join(tmpUserData, 'persist.bak'))).toBe(false);
  });

  it('全部 JSON 损坏时不轮转（保护已有好备份）', () => {
    seedPersist('a.json', { v: 1 });
    startupBackupPersist();
    const before = fs.statSync(bakDir(0)).mtimeMs;
    /** 清空并只放损坏文件 */
    fs.rmSync(path.join(tmpUserData, 'persist'), { recursive: true, force: true });
    fs.mkdirSync(path.join(tmpUserData, 'persist'), { recursive: true });
    fs.writeFileSync(path.join(tmpUserData, 'persist', 'bad.json'), '{corrupt', 'utf-8');
    startupBackupPersist();
    /** 无合法 JSON → 不新增代，好备份原样保留 */
    expect(fs.existsSync(bakDir(1))).toBe(false);
    expect(fs.statSync(bakDir(0)).mtimeMs).toBe(before);
  });
});
