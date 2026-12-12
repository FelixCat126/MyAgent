import { ipcMain, app } from 'electron';
import fs from 'fs';
import path from 'path';
import { unlink, readdir } from 'fs/promises';
import {
  protectPersistJsonText,
  revealPersistJsonText,
  revealPersistParsed,
} from '../utils/securePersist';
import {
  CHAT_PERSIST_NAME,
  isChatSplitWrite,
  readChatAssembledSync,
  removeChatStorageSync,
  writeChatFullTextSync,
  writeChatSplitSync,
} from './chatPersist';
import { removeAllVectorIndexes } from '../utils/vectorIndexPersistence';

/**
 * 含敏感字段（API Key 等）的 persist 仓库：落盘前逐字段加密，读取时还原。
 * 仅小体量配置仓库启用；chat-storage 等大文件不做变换以避免流式期间的解析开销。
 */
const SECURE_PERSIST_NAMES = new Set([
  'model-storage',
  'web-search-storage',
  'knowledge-storage',
  'setting-storage',
  'connection-storage',
  'project-storage',
  'memory-storage',
  'global-memory-storage',
  'workflow-storage',
]);

function persistDir(): string {
  return path.join(app.getPath('userData'), 'persist');
}

function filePath(name: string): string {
  if (!/^[a-z0-9._-]+$/i.test(name)) {
    throw new Error('Invalid persist name');
  }
  return path.join(persistDir(), `${name}.json`);
}

function readFileSyncOrNull(f: string): string | null {
  try {
    if (!fs.existsSync(f)) return null;
    return fs.readFileSync(f, 'utf-8');
  } catch {
    return null;
  }
}

/** 无法解析的仓库移到旁路副本后按「无存档」处理，避免渲染端用默认值覆盖掉唯一的原文件。 */
function quarantineCorruptFile(name: string, f: string): void {
  try {
    fs.renameSync(f, path.join(persistDir(), `${name}.corrupt-${Date.now()}.json`));
    console.error('[persist] 仓库文件损坏，已隔离:', name);
  } catch (err) {
    console.error('[persist] 隔离损坏仓库失败:', name, err);
  }
}

/**
 * 当主仓库文件损坏被隔离后，按修改时间倒序扫描 persist.bak/bak-0..2 尝试自动自愈恢复。
 * 只有通过 JSON.parse 校验的合法备份才会被恢复到主路径，避免坏备份二次污染。
 */
export function recoverFromRollingBackupSync(name: string, targetFile: string, bakRoot: string): string | null {
  try {
    if (!fs.existsSync(bakRoot)) return null;
    const candidates: Array<{ file: string; mtimeMs: number }> = [];
    for (let i = 0; i < BACKUP_GENERATIONS; i += 1) {
      const f = path.join(bakRoot, `bak-${i}`, `${name}.json`);
      if (fs.existsSync(f)) {
        candidates.push({ file: f, mtimeMs: fs.statSync(f).mtimeMs });
      }
    }
    candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
    for (const c of candidates) {
      try {
        const text = fs.readFileSync(c.file, 'utf-8');
        JSON.parse(text);
        fs.mkdirSync(path.dirname(targetFile), { recursive: true });
        const tmp = `${targetFile}.recovering`;
        fs.writeFileSync(tmp, text, { encoding: 'utf-8', mode: 0o600 });
        fs.renameSync(tmp, targetFile);
        console.warn(`[persist] 已从滚动备份自动自愈恢复仓库 ${name}: ${c.file}`);
        return text;
      } catch {
        // try older generation
      }
    }
  } catch (err) {
    console.error('[persist] 滚动备份自愈失败:', name, err);
  }
  return null;
}

function readPersistTextSync(name: string): string | null {
  if (name === CHAT_PERSIST_NAME) return readChatAssembledSync(persistDir());
  const f = filePath(name);
  const raw = readFileSyncOrNull(f);
  if (raw == null) return null;
  let validRaw = raw;
  try {
    JSON.parse(validRaw);
  } catch {
    quarantineCorruptFile(name, f);
    const bakRoot = path.join(app.getPath('userData'), 'persist.bak');
    const recovered = recoverFromRollingBackupSync(name, f, bakRoot);
    if (recovered == null) return null;
    validRaw = recovered;
  }
  return SECURE_PERSIST_NAMES.has(name) ? revealPersistJsonText(validRaw) : validRaw;
}

function writePersistTextSync(name: string, value: string): void {
  const f = filePath(name);
  if (name === CHAT_PERSIST_NAME) {
    writeChatFullTextSync(persistDir(), value);
    return;
  }
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const temporary = `${f}.pending`;
  const text = SECURE_PERSIST_NAMES.has(name) ? protectPersistJsonText(value) : value;
  try {
    fs.writeFileSync(temporary, text, { encoding: 'utf-8', mode: 0o600 });
    fs.renameSync(temporary, f);
  } finally {
    try { fs.unlinkSync(temporary); } catch { /* successful rename or no temporary file */ }
  }
}

/** All IPC writes complete atomically in the main event loop; there are no outstanding writes. */
export async function flushPersistWrites(): Promise<void> {}

/** 备份保留代数：persist.bak/bak-0..2，启动时轮转 */
const BACKUP_GENERATIONS = 3;

/**
 * 启动时滚动备份：把 persist/*.json 整体拷到 persist.bak/bak-N。
 * - N 循环复用（bak-2 → bak-0），永远保留最近 3 代
 * - 只在存在至少一个合法 JSON 时才轮转，避免用空目录覆盖好备份
 * - 任一文件拷贝失败不阻塞其余文件，也不抛错（备份失败不应阻止应用启动）
 */
export function startupBackupPersist(): void {
  try {
    const dir = persistDir();
    if (!fs.existsSync(dir)) return;
    const bakRoot = path.join(app.getPath('userData'), 'persist.bak');
    fs.mkdirSync(bakRoot, { recursive: true });

    const files = fs.readdirSync(dir).filter((n) => /^[\w.-]+\.json$/i.test(n));
    if (files.length === 0) return;
    const validJson = files.filter((n) => {
      try {
        JSON.parse(fs.readFileSync(path.join(dir, n), 'utf-8'));
        return true;
      } catch {
        return false;
      }
    });
    if (validJson.length === 0) return;

    /** 找下一个要写的代次：优先复用最旧的 bak-N */
    let target = 0;
    let oldestMtime = Infinity;
    for (let i = 0; i < BACKUP_GENERATIONS; i++) {
      const p = path.join(bakRoot, `bak-${i}`);
      if (!fs.existsSync(p)) {
        target = i;
        oldestMtime = -1;
        break;
      }
      const m = fs.statSync(p).mtimeMs;
      if (m < oldestMtime) {
        oldestMtime = m;
        target = i;
      }
    }
    const dest = path.join(bakRoot, `bak-${target}`);
    fs.rmSync(dest, { recursive: true, force: true });
    fs.mkdirSync(dest, { recursive: true });
    for (const n of validJson) {
      try {
        fs.copyFileSync(path.join(dir, n), path.join(dest, n));
      } catch {
        /* 单文件失败跳过 */
      }
    }
  } catch (err) {
    console.error('[persist] 启动备份失败（不影响启动）:', err);
  }
}

/** 主进程可读：供远端网关等在无渲染线程桥接时回填模型列表等 */
export function readPersistParsedSync(name: string): unknown | null {
  try {
    if (typeof name !== 'string' || !/^[a-z0-9._-]+$/i.test(name)) return null;
    const txt = name === CHAT_PERSIST_NAME ? readChatAssembledSync(persistDir()) : readFileSyncOrNull(filePath(name));
    if (!txt) return null;
    const parsed = JSON.parse(txt) as unknown;
    return SECURE_PERSIST_NAMES.has(name) ? revealPersistParsed(parsed) : parsed;
  } catch {
    return null;
  }
}

ipcMain.handle('persist-state-get', async (_e, name: string) => {
  return readPersistTextSync(name);
});

ipcMain.handle('persist-state-set', async (_e, payload: { name: string; value: string }) => {
  const { name, value } = payload;
  writePersistTextSync(name, value);
});

ipcMain.handle('persist-chat-write', async (_e, payload: unknown) => {
  if (!isChatSplitWrite(payload)) throw new Error('Invalid chat persist payload');
  writeChatSplitSync(persistDir(), payload);
});

ipcMain.on('persist-chat-write-sync', (_event, payload: unknown) => {
  try {
    if (isChatSplitWrite(payload)) writeChatSplitSync(persistDir(), payload);
  } catch (err) {
    console.error('[persist-chat-write-sync]', err);
  }
});

ipcMain.handle('persist-state-remove', async (_e, name: string) => {
  if (name === CHAT_PERSIST_NAME) {
    removeChatStorageSync(persistDir());
    return;
  }
  const f = filePath(name);
  try {
    await unlink(f);
  } catch (e: unknown) {
    if ((e as NodeJS.ErrnoException)?.code !== 'ENOENT') throw e;
  }
});

ipcMain.handle('persist-state-clear-all', async () => {
  const dir = persistDir();
  removeChatStorageSync(dir);
  await removeAllVectorIndexes();
  const names = await readdir(dir).catch(() => [] as string[]);
  await Promise.all(
    names
      .filter((n) => n.endsWith('.json'))
      .map((n) => unlink(path.join(dir, n)).catch(() => undefined))
  );
});

/** 引导等极少数字段：启动时同步读，避免首屏闪烁；禁止用于大体量数据 */
ipcMain.on('persist-state-get-sync', (event, name: string) => {
  try {
    if (typeof name !== 'string' || !/^[a-z0-9._-]+$/i.test(name)) {
      event.returnValue = null;
      return;
    }
    event.returnValue = readPersistTextSync(name);
  } catch {
    event.returnValue = null;
  }
});

ipcMain.on('persist-state-set-sync', (_event, name: string, value: string) => {
  try {
    if (typeof name !== 'string' || !/^[a-z0-9._-]+$/i.test(name)) {
      return;
    }
    writePersistTextSync(name, value);
  } catch (err) {
    console.error('[persist-state-set-sync]', err);
  }
});
