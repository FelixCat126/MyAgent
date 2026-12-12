/**
 * 系统通知：后台长任务（视频/生图）完成或失败时由渲染端触发。
 * 点击通知 → 主进程聚焦主窗口，并通过 webContents 推送事件让渲染端跳转到对应会话。
 * macOS 首次使用需在系统设置授权通知；未授权时静默降级（渲染端仍有消息内提示）。
 */
import { ipcMain, Notification, type BrowserWindow } from 'electron';

/** 与 remote-gateway 同款注入：main.ts 创建窗口后挂 getter */
let getMainWindow: () => BrowserWindow | null = () => null;

export function attachNotificationMainWindow(getter: () => BrowserWindow | null): void {
  getMainWindow = getter;
}

export function registerNotificationIpc(): void {
  ipcMain.handle(
    'app:notify',
    (
      _e,
      arg: { title: string; body?: string; sessionId?: string }
    ): { ok: boolean; unsupported?: boolean } => {
      try {
        if (!Notification.isSupported()) return { ok: false, unsupported: true };
        const n = new Notification({
          title: String(arg?.title || 'MyAgent'),
          body: String(arg?.body || ''),
        });
        n.on('click', () => {
          const win = getMainWindow();
          if (win && !win.isDestroyed()) {
            if (win.isMinimized()) win.restore();
            win.focus();
            if (arg?.sessionId) {
              win.webContents.send('notification-navigate', { sessionId: arg.sessionId });
            }
          }
        });
        n.show();
        return { ok: true };
      } catch {
        return { ok: false };
      }
    }
  );
}
