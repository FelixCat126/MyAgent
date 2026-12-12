import { clipboard, dialog, ipcMain } from 'electron';
import fs from 'fs/promises';
import path from 'path';
import { expandUserPath } from '../utils/expandUserPath';
import { buildSessionExportZip, type ExportResult } from '../utils/sessionExport';
import { readChatAssembledSync } from './chatPersist';
import { isSensitiveReadPath, readTextFileDecoded } from '../utils/documentText';
import { assertBoundedTextPayload } from '../utils/ipcGuard';
import { sanitizeExportFilename } from '../utils/safeFilename';
import { safeBaseName } from './documents';
import type { ChatSession } from '../../src/types';
import type { RuntimeTask } from '../../src/features/runtime/api';
import { getRuntimeLedger, notifyRuntimeChanged, registerRuntimeTaskCanceller, registerRuntimeTaskExecutor } from '../workbench-runtime';

const TEXT_LIMIT = 800_000;

function saveFiltersForFileName(fileName: string): { name: string; extensions: string[] }[] {
  const ext = path.extname(fileName).replace(/^\./, '').toLowerCase();
  if (ext === 'docx') return [{ name: 'Word', extensions: ['docx'] }, { name: '所有文件', extensions: ['*'] }];
  if (ext === 'md' || ext === 'markdown') return [{ name: 'Markdown', extensions: ['md', 'markdown'] }, { name: '所有文件', extensions: ['*'] }];
  if (ext === 'txt') return [{ name: '纯文本', extensions: ['txt'] }, { name: '所有文件', extensions: ['*'] }];
  if (ext === 'xlsx') return [{ name: 'Excel', extensions: ['xlsx'] }, { name: '所有文件', extensions: ['*'] }];
  if (ext === 'pdf') return [{ name: 'PDF', extensions: ['pdf'] }, { name: '所有文件', extensions: ['*'] }];
  if (ext === 'png') return [{ name: 'PNG', extensions: ['png'] }, { name: '所有文件', extensions: ['*'] }];
  if (ext === 'jpg' || ext === 'jpeg') return [{ name: 'JPEG', extensions: ['jpg', 'jpeg'] }, { name: '所有文件', extensions: ['*'] }];
  return [{ name: '所有文件', extensions: ['*'] }];
}

ipcMain.handle(
  'save-text-file',
  async (
    _e,
    arg: { defaultName: string; content: string; filters?: { name: string; extensions: string[] }[] }
  ) => {
    const safeDefault = sanitizeExportFilename(arg.defaultName || 'myagent-export.md');
    const safeContent = assertBoundedTextPayload(arg.content ?? '', 50 * 1024 * 1024, 'save-text-file');
    const { canceled, filePath } = await dialog.showSaveDialog({
      defaultPath: safeDefault,
      filters:
        arg.filters ||
        [
          { name: 'Markdown', extensions: ['md'] },
          { name: 'HTML', extensions: ['html', 'htm'] },
          { name: 'JSON', extensions: ['json'] },
          { name: '纯文本', extensions: ['txt'] },
        ],
    });
    if (canceled || !filePath) {
      return { ok: false as const };
    }
    await fs.writeFile(filePath, safeContent, 'utf8');
    return { ok: true as const, path: filePath };
  }
);

ipcMain.handle(
  'save-local-file-copy',
  async (_e, arg: { sourcePath: string; defaultFileName: string }) => {
    const raw = String(arg?.sourcePath || '').trim();
    if (!raw) return { ok: false as const, error: '路径为空' as const };
    const src = path.resolve(expandUserPath(raw));
    try {
      await fs.stat(src);
    } catch {
      return { ok: false as const, error: '源文件不存在' as const };
    }
    const base = path.basename(String(arg.defaultFileName || '').trim()) || path.basename(src);
    const { canceled, filePath } = await dialog.showSaveDialog({
      defaultPath: base,
      filters: saveFiltersForFileName(base),
    });
    if (canceled || !filePath) {
      return { ok: false as const, canceled: true as const };
    }
    const dst = path.resolve(filePath);
    await fs.copyFile(src, dst);
    return { ok: true as const, path: dst };
  }
);

ipcMain.handle('import-text-file', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog({
    properties: ['openFile'],
    filters: [
      { name: '文本/Markdown', extensions: ['txt', 'md', 'markdown'] },
      { name: '所有文件', extensions: ['*'] },
    ],
  });
  if (canceled || !filePaths[0]) {
    return { ok: false as const };
  }
  const p = filePaths[0];
  const st = await fs.stat(p);
  if (st.size > TEXT_LIMIT) {
    return { ok: false as const, error: `文件过大（>${TEXT_LIMIT} 字节）` };
  }
  const text = await readTextFileDecoded(p);
  return { ok: true as const, text, name: path.basename(p) };
});

/** 将工作区相对路径或绝对路径读为 UTF-8 文本（用于本地知识） */
ipcMain.handle('read-text-file-absolute', async (_e, filePath: string) => {
  const p = String(filePath || '').trim();
  if (!p) {
    return { ok: false as const, error: '路径为空' };
  }
  const resolved = path.resolve(p);
  if (isSensitiveReadPath(resolved)) {
    return { ok: false as const, error: '该路径属于系统或凭据目录，已拒绝读取' };
  }
  try {
    const st = await fs.stat(resolved);
    if (st.size > TEXT_LIMIT) {
      return { ok: false as const, error: `文件过大（>${TEXT_LIMIT} 字节）` };
    }
    const text = await readTextFileDecoded(resolved);
    return { ok: true as const, path: resolved, text };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { ok: false as const, error: msg };
  }
});

ipcMain.handle('get-clipboard-text', async () => {
  return clipboard.readText();
});

ipcMain.handle('set-clipboard-text', async (_e, t: string) => {
  clipboard.writeText(String(t));
  return true;
});

/** 尝试从工作区根目录读取轻量知识文件（存在则注入为 system，顺序：MYAGENT_KNOWLEDGE.md → knowledge.md → README.md） */
ipcMain.handle(
  'read-workspace-hint',
  async (_e, arg: { root: string; maxChars: number }) => {
    const rawRoot = String(arg?.root || '').trim();
    if (!rawRoot) return { ok: false as const };
    const root = path.resolve(expandUserPath(rawRoot));
    if (isSensitiveReadPath(root)) return { ok: false as const };
    const max = Math.min(200_000, Math.max(500, arg?.maxChars ?? 12_000));
    for (const name of ['MYAGENT_KNOWLEDGE.md', 'knowledge.md', 'README.md']) {
      const p = path.join(root, name);
      try {
        const st = await fs.stat(p);
        if (st.size > TEXT_LIMIT) continue;
        if (isSensitiveReadPath(p)) continue;
        const text = (await readTextFileDecoded(p)).slice(0, max);
        return { ok: true as const, fileName: name, text };
      } catch {
        /* 尝试下一个 */
      }
    }
    return { ok: false as const };
  }
);

interface SessionExportCheckpoint {
  version: 1;
  session: ChatSession;
  outputPath: string;
  result?: ExportResult;
}
const sessionExportControllers = new Map<string, AbortController>();

async function executeSessionExportTask(task: RuntimeTask): Promise<ExportResult> {
  const ledger = await getRuntimeLedger();
  const checkpoint = task.checkpoint as unknown as SessionExportCheckpoint;
  if (!checkpoint || checkpoint.version !== 1 || !checkpoint.session || !checkpoint.outputPath) throw new Error('会话导出检查点不完整');
  const controller = new AbortController();
  sessionExportControllers.set(task.id, controller);
  try {
    if (controller.signal.aborted || ledger.task(task.id).status === 'cancelled') throw new Error('会话导出已取消');
    if (checkpoint.result) {
      await ledger.finish(task.id, { ...checkpoint.result, localPath: checkpoint.result.zipPath });
      notifyRuntimeChanged();
      return checkpoint.result;
    }
    await ledger.step({ taskId: task.id, key: 'zip', title: '冻结会话并生成 ZIP', status: 'running' });
    const result = await buildSessionExportZip(checkpoint.session, checkpoint.outputPath, controller.signal);
    if (!result.ok) throw new Error(result.error);
    checkpoint.result = result;
    await ledger.checkpoint(task.id, { ...checkpoint });
    await ledger.step({ taskId: task.id, key: 'zip', title: '冻结会话并生成 ZIP', status: 'completed', result: { entries: result.entries.length, warnings: result.warnings } });
    await ledger.finish(task.id, { ...result, localPath: result.zipPath, files: [{ path: result.zipPath, name: path.basename(result.zipPath) }] });
    notifyRuntimeChanged();
    return result;
  } catch (error) {
    if (controller.signal.aborted) await ledger.cancel(task.id);
    else await ledger.finish(task.id, undefined, error instanceof Error ? error.message : String(error));
    notifyRuntimeChanged();
    throw error;
  } finally {
    sessionExportControllers.delete(task.id);
  }
}
registerRuntimeTaskExecutor('session-export', async (task) => { await executeSessionExportTask(task); });
registerRuntimeTaskCanceller('session-export', (task) => { sessionExportControllers.get(task.id)?.abort(new Error('会话导出已取消')); });

/**
 * 导出会话为 zip：用户选保存路径；我们读 chatStore 当前会话或传入 sid
 * 再去磁盘拉完整 session（不走 IPC → 走 chatStore 持久化文件 → 拿到原始 messages 树）
 */
ipcMain.handle(
  'session:export',
  async (
    _e,
    arg: {
      sessionId: string;
      defaultName?: string;
      /** 优先使用渲染进程内存快照，避免读磁盘未刷盘的旧会话 */
      session?: {
        id: string;
        title: string;
        createdAt: number;
        updatedAt: number;
        messages: unknown[];
        activeLeafId?: string | null;
      };
    }
  ): Promise<ExportResult | { ok: false; error: string; canceled?: boolean }> => {
    if (!arg?.sessionId) {
      return { ok: false, error: 'sessionId required' };
    }
    let session;
    if (arg.session && arg.session.id === arg.sessionId && Array.isArray(arg.session.messages)) {
      session = {
        id: arg.session.id,
        title: arg.session.title,
        createdAt: arg.session.createdAt,
        updatedAt: arg.session.updatedAt,
        messages: arg.session.messages as never,
        activeLeafId: arg.session.activeLeafId,
      };
    } else {
      const persistDir = path.join((await import('electron')).app.getPath('userData'), 'persist');
      try {
        const raw = readChatAssembledSync(persistDir);
        if (raw == null) throw new Error('chat storage not found');
        const parsed = JSON.parse(raw) as {
          state?: {
            sessions?: Array<{
              id: string;
              title: string;
              createdAt: number;
              updatedAt: number;
              messages: unknown[];
              activeLeafId?: string | null;
            }>;
          };
        };
        const found = parsed?.state?.sessions?.find((s) => s.id === arg.sessionId);
        if (!found) return { ok: false, error: 'session not found' };
        session = {
          id: found.id,
          title: found.title,
          createdAt: found.createdAt,
          updatedAt: found.updatedAt,
          messages: found.messages as never,
          activeLeafId: found.activeLeafId,
        };
      } catch (e) {
        return { ok: false, error: `加载会话失败：${e instanceof Error ? e.message : String(e)}` };
      }
    }
    const safeName = safeBaseName(arg.defaultName || session.title || 'session');
    const { canceled, filePath } = await dialog.showSaveDialog({
      defaultPath: `${safeName}.zip`,
      filters: [
        { name: 'Zip', extensions: ['zip'] },
        { name: '所有文件', extensions: ['*'] },
      ],
    });
    if (canceled || !filePath) {
      return { ok: false, error: 'canceled', canceled: true };
    }
    const ledger = await getRuntimeLedger();
    const checkpoint: SessionExportCheckpoint = { version: 1, session: session as ChatSession, outputPath: filePath };
    const task = await ledger.create({ title: `导出会话：${session.title || safeName}`, kind: 'session-export', checkpoint: { ...checkpoint } });
    await ledger.start(task.id);
    notifyRuntimeChanged();
    try {
      return await executeSessionExportTask(task);
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  }
);

console.log('✅ 导出/剪贴板 IPC 已注册');
