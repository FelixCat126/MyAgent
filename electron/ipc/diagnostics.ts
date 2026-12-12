import { app, dialog, ipcMain } from 'electron';
import fs from 'fs/promises';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { createDiagnosticsZip } from '../utils/diagnosticRedaction';
import { readRecentLogs } from '../utils/logFile';

ipcMain.handle('diagnostics:export-support', async (_event, arg: { report?: unknown }) => {
  try {
    const serialized = JSON.stringify(arg?.report ?? {});
    if (Buffer.byteLength(serialized, 'utf8') > 1024 * 1024) throw new Error('诊断报告超过 1 MB，请减少模型诊断项后重试');
    const logs = await readRecentLogs({ maxFiles: 3, maxBytesEach: 512 * 1024 });
    const bundle = createDiagnosticsZip({
      manifest: {
        createdAt: new Date().toISOString(),
        appVersion: app.getVersion(),
        platform: process.platform,
        arch: process.arch,
        electron: process.versions.electron,
        excludes: ['sessions', 'full-config', 'knowledge-index', 'attachments', 'task-content', 'runtime-state'],
      },
      report: arg?.report ?? {},
      logs,
    }, { homeDir: os.homedir(), userDataDir: app.getPath('userData') });
    const { canceled, filePath } = await dialog.showSaveDialog({
      title: '导出脱敏诊断支持包',
      defaultPath: `MyAgent-Diagnostics-${new Date().toISOString().replace(/[:.]/g, '-')}.zip`,
      filters: [{ name: 'ZIP', extensions: ['zip'] }],
    });
    if (canceled || !filePath) return { ok: false as const, canceled: true };
    const temporary = `${filePath}.${randomUUID()}.tmp`;
    try {
      await fs.writeFile(temporary, bundle.bytes, { mode: 0o600 });
      await fs.chmod(temporary, 0o644).catch(() => {});
      await fs.rename(temporary, filePath);
    } finally {
      await fs.unlink(temporary).catch(() => {});
    }
    return {
      ok: true as const,
      path: filePath,
      entries: bundle.entries,
      warnings: bundle.warnings,
      redactions: bundle.stats.total,
    };
  } catch (error) {
    return { ok: false as const, error: error instanceof Error ? error.message : String(error) };
  }
});
