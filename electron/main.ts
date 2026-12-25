import './utils/userDataPath';
import { rootLogger } from './utils/logger';
import { bootstrapLogging } from './utils/loggerBootstrap';
import { createProcessErrorHandlers } from './utils/processErrorHandlers';
import { writeLogLine } from './utils/logFile';
bootstrapLogging(app.getVersion());
/** 须尽早注册：若置于其它 ipc 之后，同目录其它模块在 import 阶段抛错会导致本段 handler 未执行 */
import './ipc/knowledge';
import {
  app,
  BrowserWindow,
  clipboard,
  globalShortcut,
  ipcMain,
  protocol,
  session,
  shell,
  systemPreferences,
} from 'electron';
import path from 'path';
import os from 'os';
import fsSync from 'fs';
import { fileURLToPath, pathToFileURL } from 'url';
import fs from 'fs/promises';

const processErrorHandlers = createProcessErrorHandlers(writeLogLine);
process.on('uncaughtException', processErrorHandlers.onUncaughtException);
process.on('unhandledRejection', processErrorHandlers.onUnhandledRejection);

import './ipc/model';
import './ipc/model-service';
import { registerQuickWindow, shutdownQuickWindow } from './quick-window';
import { registerRuntimeIpc, bootstrapRuntime, shutdownRuntime } from './workbench-runtime';
import { createShutdownBarrier } from './utils/shutdownBarrier';
import { registerAgentProtectedPaths } from './utils/agentPathScope';
import { RendererCrashRecoveryPolicy } from './utils/windowResilience';
import { cleanupOrphanedTempFilesSync } from './utils/diskSpaceGuard';
registerRuntimeIpc();
import './ipc/model-stream';
import './ipc/export';
import './ipc/file';
import './ipc/documents';
import './ipc/diagnostics';
import './ipc/workflows';
import './ipc/investigation';
import './ipc/dataAnalysis';
import './ipc/automation';
import './ipc/meeting';
import './ipc/customTools';
import './ipc/teams';
import './ipc/evaluation';
import './ipc/research';
import './ipc/semanticDiff';
import './ipc/redline';
import './ipc/runbook';
import './ipc/reportStudio';
import './ipc/evidenceRepository';
import './ipc/runbookPlugins';
import './ipc/semanticReview';
import './ipc/matterSecurity';
import './ipc/rolePacks';
import './ipc/entitlement';
import { bootstrapProfessionalPackHost, scheduleProfessionalPackUpdates } from './professionalPackHost';
import { shutdownImageGeneration } from './ipc/image-gen';
import './ipc/video-gen';
import './ipc/web-search';
import { readPersistParsedSync, startupBackupPersist } from './ipc/persist';
import './ipc/media-library';
import './ipc/speech-transcribe';
import './ipc/volc-stream-asr';
import './ipc/agent-local';
import './ipc/agent-web';
/** 应用启动器：模块内通过副作用注册 `launch-app` / `get-installed-apps` 两个 IPC 通道，
 *  渲染端（ChatWindow → window.electron.launchApp）依赖之；必须在 createWindow 之前完成注册 */
import './utils/app-launcher';
import { registerNotificationIpc, attachNotificationMainWindow } from './ipc/app-notification';
registerNotificationIpc();
import { registerAuthoritativeResearchIpc } from './ipc/authoritativeResearch';
registerAuthoritativeResearchIpc();
import { registerPackRichArtifactsIpc } from './ipc/packRichArtifacts';
registerPackRichArtifactsIpc();
import { registerRulepackOverlayIpc } from './ipc/rulepackOverlayIpc';
registerRulepackOverlayIpc();
import { registerPackLineageIpc } from './ipc/packLineageIpc';
registerPackLineageIpc();
import {
  attachRemoteGatewayMainWindow,
  bootstrapRemoteGatewayFromDisk,
} from './ipc/remote-gateway';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/** 含加密密钥 / 令牌 / 日志的应用私有数据：本机文件 Agent 不可读（上传、文档版本等目录仍可访问） */
registerAgentProtectedPaths(
  ['persist', 'runtime', 'logs', 'remote-gateway.json'].map((name) => path.join(app.getPath('userData'), name))
);

let mainWindow: BrowserWindow | null = null;

/**
 * Chromium NetworkService 会把部分系统/代理层 TLS reset 直接写 stderr，
 * 典型为 ssl_client_socket_impl.cc + net_error -100。它通常不是业务异常，
 * 且会在 dev 终端刷屏；保留应用自己的 console.warn/error 即可。
 */
if (process.env.MYAGENT_CHROMIUM_VERBOSE_LOGS !== '1') {
  app.commandLine.appendSwitch('log-level', '3');
  app.commandLine.appendSwitch('disable-logging');
}

const PRIMARY_INSTANCE = app.requestSingleInstanceLock();

if (!PRIMARY_INSTANCE) {
  app.quit();
}

function focusMainWindowOrCreate(): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
    return;
  }
  const fallback = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed());
  if (fallback) {
    if (fallback.isMinimized()) fallback.restore();
    fallback.show();
    fallback.focus();
    return;
  }
  createWindow();
}

/** 主窗口初始/最小尺寸 */
const MAIN_WINDOW_SIZE = { width: 1400, height: 900, minWidth: 1000 } as const;

const MAIN_INDEX_URL = pathToFileURL(path.join(__dirname, '../dist/index.html')).href;

/** 应用自身页面（dev 服务器同源 / 打包后的 dist/index.html）；preload 暴露的 window.electron 只应落在这些页面上 */
function isAppPageUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (process.env.VITE_DEV_SERVER_URL) return u.origin === new URL(process.env.VITE_DEV_SERVER_URL).origin;
    u.hash = '';
    u.search = '';
    return u.href === MAIN_INDEX_URL;
  } catch {
    return false;
  }
}

/** 外链仅交给系统浏览器 / 邮件客户端打开 */
function openExternalSafe(raw: string): void {
  try {
    const u = new URL(raw);
    if (u.protocol === 'http:' || u.protocol === 'https:' || u.protocol === 'mailto:') {
      void shell.openExternal(u.href).catch(() => undefined);
    }
  } catch {
    /* ignore invalid url */
  }
}

function createWindow() {
  const iconPath = path.join(__dirname, '../resources/icon.png');
  const icon = fsSync.existsSync(iconPath) ? iconPath : undefined;
  const headlessTest = process.env.MYAGENT_TEST_MODE === '1' && process.env.MYAGENT_UI_TESTS_VISIBLE !== '1';
  if (headlessTest && process.platform === 'darwin') app.dock.hide();

  mainWindow = new BrowserWindow({
    width: MAIN_WINDOW_SIZE.width,
    height: MAIN_WINDOW_SIZE.height,
    minWidth: MAIN_WINDOW_SIZE.minWidth,
    ...(icon ? { icon } : {}),
    ...(headlessTest ? { skipTaskbar: true } : {}),
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    title: 'MyAgent - AI助手',
    webPreferences: {
      /**
       * 页面与 preload 分处不同上下文，页面只能通过 contextBridge 暴露的 window.electron 访问主进程。
       * sandbox 关闭是因为 preload 需要 require 同目录的子模块（preload-runtime.cjs 等）。
       */
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webviewTag: true,
      /** 先于页面脚本执行：修补 ipcRenderer + 通过 contextBridge 暴露 window.electron（见 preload.cjs） */
      preload: path.join(__dirname, 'preload.cjs'),
    },
    show: false,
  });

  /** 主窗口只承载应用页面：站外链接一律改由系统浏览器打开，避免外部页面拿到 window.electron */
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    openExternalSafe(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (isAppPageUrl(url)) return;
    event.preventDefault();
    openExternalSafe(url);
  });
  /** 内嵌浏览器 webview：剥离 preload / Node，强制隔离 + 沙箱，仅允许 http(s) 与 about:blank */
  mainWindow.webContents.on('will-attach-webview', (event, webPreferences, params) => {
    delete (webPreferences as { preload?: string }).preload;
    webPreferences.nodeIntegration = false;
    webPreferences.nodeIntegrationInSubFrames = false;
    webPreferences.contextIsolation = true;
    webPreferences.sandbox = true;
    webPreferences.webSecurity = true;
    if (!/^(https?:|about:blank$)/i.test(String(params.src || 'about:blank'))) event.preventDefault();
  });

  /** 避免出现长时间白屏错觉；内容就绪后再显式展示。测试默认保持后台，不激活或抢占焦点。 */
  mainWindow.once('ready-to-show', () => {
    if (headlessTest) {
      mainWindow?.webContents.send('window-focus-changed', false);
      return;
    }
    mainWindow?.show();
    mainWindow?.focus();
    mainWindow?.webContents.send('window-focus-changed', true);
  });

  mainWindow.on('focus', () => {
    mainWindow?.webContents.send('window-focus-changed', true);
  });
  mainWindow.on('blur', () => {
    mainWindow?.webContents.send('window-focus-changed', false);
  });
  mainWindow.on('show', () => {
    if (mainWindow?.isFocused()) {
      mainWindow.webContents.send('window-focus-changed', true);
    }
  });

  if (process.env.VITE_DEV_SERVER_URL && process.env.MYAGENT_OPEN_DEVTOOLS === '1') {
    mainWindow.webContents.once('did-finish-load', () => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.openDevTools();
    });
  }

  if (process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  /** 渲染进程脚本异常时兜底记录，便于排查分发版问题（无敏感内容） */
  mainWindow.webContents.on('preload-error', (_e, pathPreload, error) => {
    console.warn('[MyAgent] preload error', pathPreload, error);
  });
}

/**
 * 一次性读取 MediaPipe 模型字节流交给渲染端。
 *  Tasks Vision 直接支持 modelAssetBuffer (Uint8Array)，避免渲染端 fetch
 *  自定义协议带来的 cross-scheme / CORS / fetch API 兼容性问题。
 *  打包后通过 extraResources 落到 `Contents/Resources/models/`，开发态从仓库 resources/ 读取。
 */
async function readMediapipeModel(fileName: string) {
  const candidates: string[] = [];
  if (process.resourcesPath) {
    candidates.push(path.join(process.resourcesPath, `models/${fileName}`));
  }
  candidates.push(path.join(__dirname, `../resources/models/${fileName}`));
  candidates.push(path.join(app.getAppPath(), `resources/models/${fileName}`));
  for (const p of candidates) {
    try {
      const buf = await fs.readFile(p);
      /** IPC 序列化对 Buffer 友好（v8 序列化为 Uint8Array），渲染端可直接拿到 .buffer */
      return { ok: true as const, data: new Uint8Array(buf), path: p };
    } catch {
      /* try next */
    }
  }
  return { ok: false as const, error: `${fileName} not found` };
}

ipcMain.handle('get-gesture-model-data', async () => {
  const r = await readMediapipeModel('gesture_recognizer.task');
  if (!r.ok) rootLogger.warn('get-gesture-model-data failed', { error: r.error });
  return r;
});
ipcMain.handle('get-face-model-data', async () => {
  const r = await readMediapipeModel('face_landmarker.task');
  if (!r.ok) rootLogger.warn('get-face-model-data failed', { error: r.error });
  return r;
});

/**
 * macOS TCC 摄像头授权。
 * 真正访问摄像头的是 Electron/MyAgent，不是 ZCode。
 * 仅尝试弹窗；不因 status≠granted 而失败（开发态 getUserMedia 常仍可用）。
 * 需要把 Electron 登记进系统列表时，请在系统「终端」运行：npm run grant:camera
 */
ipcMain.handle('ensure-camera-access', async () => {
  const targetApp = app.isPackaged ? 'MyAgent' : 'Electron';
  if (process.platform !== 'darwin') {
    return { ok: true as const, status: 'granted' as const, openedSettings: false, targetApp };
  }
  try {
    let status = systemPreferences.getMediaAccessStatus('camera');
    if (status === 'granted') {
      return { ok: true as const, status, openedSettings: false, targetApp };
    }
    const granted = await systemPreferences.askForMediaAccess('camera');
    status = systemPreferences.getMediaAccessStatus('camera');
    if (granted || status === 'granted') {
      return { ok: true as const, status: 'granted' as const, openedSettings: false, targetApp };
    }
    /** 不自动乱开设置页（列表里可能暂时没有 Electron）；由 grant:camera / 设置按钮处理 */
    return { ok: false as const, status, openedSettings: false, targetApp };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    rootLogger.warn('ensure-camera-access failed', { error: msg });
    return {
      ok: false as const,
      status: 'unknown' as const,
      openedSettings: false,
      targetApp,
      error: msg,
    };
  }
});

/** 仅打开 macOS「隐私 → 摄像头」设置页（开发态勾选 Electron，勿找 ZCode） */
ipcMain.handle('open-camera-privacy-settings', async () => {
  const targetApp = app.isPackaged ? 'MyAgent' : 'Electron';
  if (process.platform !== 'darwin') {
    return { ok: false as const, targetApp, error: 'only-macos' };
  }
  try {
    await shell.openExternal(
      'x-apple.systempreferences:com.apple.preference.security?Privacy_Camera',
    );
    return { ok: true as const, targetApp };
  } catch (e) {
    return {
      ok: false as const,
      targetApp,
      error: e instanceof Error ? e.message : String(e),
    };
  }
});

function parseGazeCoords(x: unknown, y: unknown): { ix: number; iy: number } | null {
  const ix = Math.round(Number(x));
  const iy = Math.round(Number(y));
  if (!Number.isFinite(ix) || !Number.isFinite(iy)) return null;
  return { ix, iy };
}

/** 将虚拟指针移到视口坐标，Chromium 会据此更新 :hover / mouseenter 等命中态 */
function sendGazePointerMove(win: BrowserWindow, ix: number, iy: number) {
  win.webContents.sendInputEvent({ type: 'mouseMove', x: ix, y: iy });
}

type GazeIpcResult = { ok: true } | { ok: false; error: string };

/** gaze IPC 统一前置：窗口校验 → 聚焦校验 → 坐标解析 → 错误包装（三个 handler 共用） */
async function withGazeCoords(
  x: number,
  y: number,
  fn: (win: BrowserWindow, ix: number, iy: number) => void | Promise<void>
): Promise<GazeIpcResult> {
  try {
    const win = mainWindow;
    if (!win || win.isDestroyed()) return { ok: false as const, error: 'no-window' };
    if (!win.isFocused()) return { ok: false as const, error: 'window-unfocused' };
    const coords = parseGazeCoords(x, y);
    if (!coords) return { ok: false as const, error: 'invalid-coords' };
    await fn(win, coords.ix, coords.iy);
    return { ok: true as const };
  } catch (e) {
    return { ok: false as const, error: (e as Error)?.message || String(e) };
  }
}

/** 视线跟随：持续同步指针位置以触发 hover（仅当主窗口已聚焦时由渲染端调用，避免抢其它应用焦点） */
ipcMain.handle('simulate-gaze-move', async (_evt, x: number, y: number) =>
  withGazeCoords(x, y, (win, ix, iy) => {
    sendGazePointerMove(win, ix, iy);
  })
);

/** 视线单眨：在渲染端给出的视口坐标处模拟左键点击（仅作用于本窗口 webContents） */
ipcMain.handle('simulate-gaze-click', async (_evt, x: number, y: number) =>
  withGazeCoords(x, y, (win, ix, iy) => {
    sendGazePointerMove(win, ix, iy);
    win.webContents.sendInputEvent({ type: 'mouseDown', x: ix, y: iy, button: 'left', clickCount: 1 });
    win.webContents.sendInputEvent({ type: 'mouseUp', x: ix, y: iy, button: 'left', clickCount: 1 });
  })
);

/** 剪刀手上下划：在视口坐标处模拟滚轮（仅主窗口聚焦时） */
ipcMain.handle('simulate-gaze-wheel', async (_evt, x: number, y: number, deltaY: number) => {
  const dy = Math.round(Number(deltaY));
  if (!Number.isFinite(dy) || dy === 0) return { ok: false as const, error: 'invalid-delta' };
  return withGazeCoords(x, y, (win, ix, iy) => {
    sendGazePointerMove(win, ix, iy);
    win.webContents.sendInputEvent({
      type: 'mouseWheel',
      x: ix,
      y: iy,
      deltaX: 0,
      deltaY: dy,
      wheelTicksX: 0,
      wheelTicksY: dy > 0 ? 1 : -1,
      accelerationRatioX: 1,
      accelerationRatioY: 1,
      hasPreciseScrollingDeltas: true,
      canScroll: true,
    });
  });
});

/**
 * 手势"双手前推"触发的截图：抓取主窗口当前视区 → PNG → 写入系统剪贴板。
 * 写剪贴板而非保存文件，避免后台目录/权限弹窗；同时和 Cmd+Shift+4 体验对齐。
 * 失败时返回 ok:false 由调用方决定是否提示。
 */
ipcMain.handle('capture-page-to-clipboard', async () => {
  try {
    const target = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0] ?? null;
    if (!target) return { ok: false as const, error: 'no-window' };
    const image = await target.webContents.capturePage();
    clipboard.writeImage(image);
    return { ok: true as const, width: image.getSize().width, height: image.getSize().height };
  } catch (e) {
    return { ok: false as const, error: (e as Error)?.message || String(e) };
  }
});

if (PRIMARY_INSTANCE) {
  app.on('second-instance', () => {
    focusMainWindowOrCreate();
  });

  app.whenReady().then(() => {
    /** 用户资产保护：启动时滚动备份 persist（保留 3 代），重装/清理工具误删后可恢复 */
    startupBackupPersist();
    /** 语音/摄像头：放行 media（否则 getUserMedia / Web Speech 不可用）*/
    /** 仅应用自身页面可用麦克风/摄像头；内嵌浏览器 webview 等外部页面共用 defaultSession，须拒绝 */
    const isTrustedMediaRequester = (wc: Electron.WebContents | null, requestingUrl?: string): boolean =>
      Boolean(wc && !wc.isDestroyed() && wc.getType() === 'window' && isAppPageUrl(requestingUrl || wc.getURL()));
    session.defaultSession.setPermissionRequestHandler((wc, permission, callback, details) => {
      callback(permission === 'media' && isTrustedMediaRequester(wc, details?.requestingUrl));
    });
    /** Electron 较新版本还会走 check；只 request 不 check 时，偶发「已授权仍无帧」*/
    session.defaultSession.setPermissionCheckHandler((wc, permission, requestingOrigin) => {
      if (permission !== 'media' && permission !== 'mediaKeySystem') return false;
      return isTrustedMediaRequester(wc, wc?.getURL() || requestingOrigin);
    });

    if (process.env.MYAGENT_LOG_WEB_REQUESTS === '1') {
      session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
        try {
          const u = new URL(details.url);
          if (u.protocol === 'https:' || u.protocol === 'http:') {
            console.log('[MyAgent webRequest]', details.resourceType, `${u.protocol}//${u.host}${u.pathname}`);
          }
        } catch {
          /* ignore */
        }
        callback({});
      });
    }

    protocol.handle('local-file', async (request) => {
      try {
        /** 与 pathToFileURL 成对解析，避免手写 replace 在编码/Windows 盘符下出错 */
        const asFileUrl = request.url.trim().replace(/^local-file:/i, 'file:');
        const filePath = fileURLToPath(asFileUrl);
        /** 历史会话常指向已清理的临时路径，避免 ENOENT 刷满控制台 */
        if (!fsSync.existsSync(filePath)) {
          return new Response(null, { status: 404 });
        }
        /** 路径白名单：仅放行应用数据/文档/用户内容目录，拒绝任意绝对路径读取（如 /etc、~/.ssh）。
         *  realpath 解析符号链接（macOS /var→/private/var），与 remote-gateway shellServe 同标准 */
        const realTarget = fsSync.realpathSync(filePath);
        const allowedRoots = [
          app.getPath('userData'),
          os.tmpdir(),
          path.join(app.getPath('documents'), 'MyAgent'),
          app.getPath('desktop'),
          app.getPath('downloads'),
          app.getPath('pictures'),
        ].map((r) => {
          try {
            return fsSync.realpathSync(r);
          } catch {
            return path.resolve(r);
          }
        });
        const underRoot = allowedRoots.some(
          (root) => realTarget === root || realTarget.startsWith(root + path.sep)
        );
        if (!underRoot) {
          return new Response(null, { status: 403 });
        }
        const data = await fs.readFile(realTarget);
        const ext = path.extname(filePath);
        const mimeType = {
          '.png': 'image/png',
          '.jpg': 'image/jpeg',
          '.jpeg': 'image/jpeg',
          '.gif': 'image/gif',
          '.webp': 'image/webp',
          '.svg': 'image/svg+xml',
          '.pdf': 'application/pdf',
        }[ext.toLowerCase()] || 'application/octet-stream';

        return new Response(data, {
          headers: { 'Content-Type': mimeType },
        });
      } catch (error: unknown) {
        const er = error as { code?: string };
        if (er?.code !== 'ENOENT') {
          console.error('Error loading local file:', error);
        }
        return new Response(null, { status: 404 });
      }
    });

    createWindow();
    registerQuickWindow({preloadPath:path.join(__dirname,'preload-quick-window.cjs'),getMainWindow:()=>mainWindow,getLocale:()=>((readPersistParsedSync('setting-storage') as {state?:{locale?:string}}|null)?.state?.locale==='en'?'en':'zh')});
    void bootstrapRuntime().catch(error => console.error('[Runtime]', error));
    void bootstrapProfessionalPackHost().catch(error => console.error('[ProfessionalPacks]', error));
    scheduleProfessionalPackUpdates();
    attachNotificationMainWindow(() => mainWindow);
    attachRemoteGatewayMainWindow(() => mainWindow);
    void bootstrapRemoteGatewayFromDisk().catch((err) => {
      console.error('[RemoteGateway] 启动网关失败:', err);
    });

    const pasteHotkey =
      process.platform === 'darwin' ? 'Command+Option+V' : 'CommandOrControl+Shift+V';
    const registered = globalShortcut.register(pasteHotkey, () => {
      const text = clipboard.readText();
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('myagent-clipboard-paste', text);
      }
    });
    if (!registered) {
      console.warn('[MyAgent] 全局快捷键未注册:', pasteHotkey);
    }

    app.on('before-quit', createShutdownBarrier({
      cleanup: async () => {
        const results = await Promise.allSettled([shutdownRuntime(), shutdownImageGeneration()]);
        const errors = results.flatMap(result => result.status === 'rejected' ? [result.reason] : []);
        if (errors.length) throw Object.assign(new Error('Application shutdown failed'), { errors });
      },
      quit: () => app.quit(),
      onError: error => console.error('[Runtime] 退出清理失败:', error),
    }));
    app.on('will-quit', () => {
      shutdownQuickWindow();
      globalShortcut.unregisterAll();
    });

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
      }
    });
  });

  /** 渲染进程崩溃后按滑动窗口限流自动拉起恢复（防止无限重启死循环，持久化不受影响） */
  const crashRecovery = new RendererCrashRecoveryPolicy({ maxRecoveries: 3, windowMs: 60_000 });
  cleanupOrphanedTempFilesSync(path.join(app.getPath('userData'), 'persist'));
  app.on('web-contents-created', (_e, wc) => {
    wc.on('render-process-gone', (_evt, details) => {
      const decision = crashRecovery.evaluate(details.reason);
      if (details.reason !== 'clean-exit') {
        console.error('[MyAgent] render-process-gone:', details.reason, details.exitCode, decision);
      }
      if (decision.shouldRecover) {
        setTimeout(() => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.reload();
          } else {
            createWindow();
          }
        }, 600);
      }
    });
  });
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
