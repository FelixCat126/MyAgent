import React, { useState, useEffect, useLayoutEffect, useCallback } from 'react';
import { APP_VERSION } from './constants/appVersion';
import { useChatStore } from './store/chatStore';
import { useModelStore } from './store/modelStore';
import { useSettingStore } from './store/settingStore';
import ChatWindow from './components/ChatWindow';
import SessionList from './components/SessionList';
import OnboardingSteps from './components/OnboardingSteps';
import ErrorToast from './components/ErrorToast';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import { CommandPalette } from './components/CommandPalette';
import { NetworkStatusBanner } from './components/NetworkStatusBanner';
import { ShortcutsModal } from './components/ShortcutsModal';
import { UndoBanner, UNDO_DELETE_WINDOW_MS, type UndoBannerState } from './components/UndoBanner';
import ConfirmDialog from './components/ConfirmDialog';
import ImageLibraryDrawer from './components/ImageLibraryDrawer';
import GazeIndicator from './components/GazeIndicator';
import { FiSettings, FiPlus, FiMoon, FiSun, FiMessageSquare, FiX, FiMonitor, FiClock, FiBriefcase, FiCheckSquare } from 'react-icons/fi';
import { useResolvedTheme } from './hooks/useResolvedTheme';
import { useI18n } from './hooks/useI18n';
import { useGestureControl } from './hooks/useGestureControl';
import { useFaceTracking } from './hooks/useFaceTracking';
import { useMainWindowFocused } from './hooks/useMainWindowFocused';
import { useParticleStore } from './store/particleStore';
import type { AppTheme } from './store/settingStore';
import { flushZustandFilePersist } from './utils/zustandFileStorage';
import { installGestureScrollMomentum } from './utils/gestureScrollMomentum';
import { getGestureUiPhase, setGestureUiPhase } from './utils/gestureUiContext';
import { ImageLibraryContext } from './context/ImageLibraryContext';
import { FOOTER_H_PX, SIDEBAR_W_PX, TITLEBAR_H_PX } from './constants/layout';
import RuntimePanel, { type RuntimePanelTab } from './features/runtime/RuntimePanel';
import McpApprovalPrompt, { type PendingMcpApproval } from './features/runtime/McpApprovalPrompt';
import { DocumentWorkbenchPanel } from './features/documents/DocumentWorkbenchPanel';
import { installRuntimeDispatchBridge } from './features/personal/runtimeDispatcher';
import { installModelConnectionMigration } from './features/connections/modelConnectionMigration';
import { useMatterStore } from './features/matters/store';
import { ProtectedMatterGate } from './features/matterSecurity/ProtectedMatterGate';
import { startGlobalMemoryRuntime } from './features/memory/globalMemoryRuntime';

const SettingsPanel = React.lazy(() => import('./components/SettingsPanel'));
const MatterWorkbench = React.lazy(() => import('./features/matters/MatterWorkbench'));
const ProfessionalPackWorkspaceDialog = React.lazy(() => import('./features/packWorkspace/ProfessionalPackWorkspaceDialog'));

const TITLEBAR_H = TITLEBAR_H_PX;
/** 底部输入区：输入条（内含模型）+ 发送，单行紧凑高度 */
const FOOTER_H = FOOTER_H_PX;

/** Electron 窗口拖拽区样式：React.CSSProperties 未收录 WebkitAppRegion，显式扩展替代 as any */
type AppRegionStyle = React.CSSProperties & { WebkitAppRegion?: 'drag' | 'no-drag' };

const AppMatterGuard: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const matterId = useMatterStore((state) => state.activeMatterId);
  return matterId ? <ProtectedMatterGate matterId={matterId}>{children}</ProtectedMatterGate> : <>{children}</>;
};

const App: React.FC = () => {
  const { createSession, currentSessionId, sessions } = useChatStore();
  const { initializeDefaultModels } = useModelStore();
  const theme = useSettingStore((s) => s.theme);
  const setTheme = useSettingStore((s) => s.setTheme);
  const locale = useSettingStore((s) => s.locale);
  const activeMatterId = useMatterStore((state) => state.activeMatterId) ?? undefined;
  const setLocale = useSettingStore((s) => s.setLocale);
  const { t } = useI18n();
  const resolved = useResolvedTheme();
  const gestureControlEnabled = useSettingStore((s) => s.gestureControlEnabled);
  const windowFocused = useMainWindowFocused();
  /** 手势/视觉开启即占用摄像头；面部追踪复用同一路 video 流做眨眼检测 */
  const gesture = useGestureControl(gestureControlEnabled);
  useFaceTracking(gestureControlEnabled, gesture.videoElement);
  const [showSettings, setShowSettings] = useState(false);
  const [showTaskCenter, setShowTaskCenter] = useState(false);
  const [showMatters, setShowMatters] = useState(false);
  const [taskCenterInitialTab, setTaskCenterInitialTab] = useState<RuntimePanelTab>('tasks');
  const [reviewFocus, setReviewFocus] = useState<{ taskId: string; reviewId: string } | null>(null);
  const [packWorkspace, setPackWorkspace] = useState<{ packId: string; taskId?: string } | null>(null);
  const [settingsSection, setSettingsSection] = useState('');
  const [mcpApprovals, setMcpApprovals] = useState<PendingMcpApproval[]>([]);
  const taskCenterLabel = locale === 'en' ? 'Task center' : '任务中心';

  useEffect(() => startGlobalMemoryRuntime(), []);

  useEffect(() => installRuntimeDispatchBridge((task) => {
    if (!useChatStore.getState().currentSessionId && task.kind === 'agent') {
      useChatStore.getState().createSession(null, task.workspaceId ?? null);
    }
  }), []);

  /** Agent 请求外部写操作时在主界面直接给出批准入口；结果返回或主进程不再挂起时移除 */
  useEffect(() => {
    const remove = (id: string) => setMcpApprovals((list) => list.filter((item) => item.id !== id));
    const onNeeded = (event: Event) => {
      const detail = (event as CustomEvent<PendingMcpApproval>).detail;
      if (!detail?.id) return;
      setMcpApprovals((list) => (list.some((item) => item.id === detail.id) ? list : [...list, detail]));
      void window.electron.runtimeGetState?.().then((snapshot) => {
        const name = snapshot.connections.find((c) => c.id === detail.connectionId)?.name;
        if (name) setMcpApprovals((list) => list.map((item) => (item.id === detail.id ? { ...item, connectionName: name } : item)));
      }).catch(() => undefined);
    };
    window.addEventListener('myagent-runtime-approval-needed', onNeeded);
    const offResult = window.electron.onRuntimeMcpResult?.((event) => remove(event.approvalId)) ?? (() => {});
    const offChanged = window.electron.onRuntimeChanged?.((snapshot) => {
      const pending = new Set((snapshot.pendingMcpCalls ?? []).map((call) => call.id));
      setMcpApprovals((list) => (list.some((item) => !pending.has(item.id)) ? list.filter((item) => pending.has(item.id)) : list));
    }) ?? (() => {});
    return () => {
      window.removeEventListener('myagent-runtime-approval-needed', onNeeded);
      offResult();
      offChanged();
    };
  }, []);

  useEffect(() => {
    if (!showTaskCenter) return;
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setShowTaskCenter(false); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [showTaskCenter]);

  useEffect(() => {
    if (showSettings) {
      setGestureUiPhase('settings-drawer');
      return;
    }
    if (getGestureUiPhase() === 'settings-drawer') {
      setGestureUiPhase('idle');
    }
  }, [showSettings]);

  useEffect(() => {
    const open = () => setShowSettings(true);
    window.addEventListener('myagent-open-settings', open);
    return () => window.removeEventListener('myagent-open-settings', open);
  }, []);

  /** 系统通知点击 → 跳转到对应会话（聚焦主窗口后主进程推送） */
  useEffect(() => {
    const api = typeof window !== 'undefined' ? window.electron : undefined;
    if (!api?.onNotificationNavigate) return;
    const off = api.onNotificationNavigate(({ sessionId }) => {
      if (!sessionId) return;
      useChatStore.getState().switchSession(sessionId);
      setShowSettings(false);
    });
    return off;
  }, []);

  const { label: gestureStatusLabel, tone: gestureStatusTone } = (() => {
    switch (gesture.status.kind) {
      case 'loading-model':
        return { label: t('gesture.status.loadingModel'), tone: 'pending' as const };
      case 'requesting-camera':
        return { label: t('gesture.status.requestingCamera'), tone: 'pending' as const };
      case 'ready':
        return { label: t('gesture.status.ready'), tone: 'ready' as const };
      case 'model-missing':
        return { label: t('gesture.status.modelMissing'), tone: 'error' as const };
      case 'permission-denied':
        return { label: t('gesture.status.permissionDenied'), tone: 'error' as const };
      case 'error':
        return {
          label: `${t('gesture.status.error')}: ${gesture.status.message?.slice(0, 60) ?? ''}`,
          tone: 'error' as const,
        };
      default:
        return { label: t('gesture.status.loadingModel'), tone: 'warn' as const };
    }
  })();
  const [imageLibraryOpen, setImageLibraryOpen] = useState(false);
  const openImageLibrary = useCallback(() => setImageLibraryOpen(true), []);

  useLayoutEffect(() => {
    document.body.classList.toggle('dark', resolved === 'dark');
  }, [resolved]);

  useEffect(() => {
    initializeDefaultModels();
  }, [initializeDefaultModels]);

  useEffect(() => installModelConnectionMigration(), []);

  useEffect(() => {
    if (!showSettings) return;
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setShowSettings(false); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [showSettings]);

  /**
   * 手势业务：握拳→张掌打开图库，张掌→握拳关闭图库。
   */
  useEffect(() => {
    if (!gestureControlEnabled) return;
    const onAction = (e: Event) => {
      const detail = (e as CustomEvent<{ kind: string }>).detail;
      if (!detail) return;
      switch (detail.kind) {
        case 'open-image-library':
          setImageLibraryOpen(true);
          break;
        case 'close-image-library':
          setImageLibraryOpen(false);
          break;
        default:
          break;
      }
    };
    window.addEventListener('myagent-gesture-action', onAction as EventListener);
    return () => window.removeEventListener('myagent-gesture-action', onAction as EventListener);
  }, [gestureControlEnabled]);

  /**
   * 双眨眼 → 切换设置抽屉。
   */
  useEffect(() => {
    if (!gestureControlEnabled) return;
    const onDoubleBlink = () => {
      /** 窗口未聚焦时（用户在别的应用里）眨眼不应切换设置面板 */
      if (!document.hasFocus()) return;
      setShowSettings((v) => !v);
    };
    window.addEventListener('myagent-double-blink', onDoubleBlink as EventListener);
    return () =>
      window.removeEventListener('myagent-double-blink', onDoubleBlink as EventListener);
  }, [gestureControlEnabled]);

  /**
   * 单眨眼 → 在食指光标位置模拟点击。
   */
  useEffect(() => {
    if (!gestureControlEnabled) return;
    const onGazeClick = (e: Event) => {
      if (!windowFocused) return;
      const detail = (e as CustomEvent<{ x: number; y: number } | null>).detail;
      const pos = detail ?? useParticleStore.getState().gazeScreenPos;
      if (!pos || !window.electron?.simulateGazeClick) return;
      void window.electron.simulateGazeClick(pos.x, pos.y);
    };
    window.addEventListener('myagent-gaze-click', onGazeClick as EventListener);
    return () => window.removeEventListener('myagent-gaze-click', onGazeClick as EventListener);
  }, [gestureControlEnabled, windowFocused]);

  /**
   * 张掌上下划 → 跟手 + 惯性滚动（聊天 / 图库 / 设置抽屉）。
   */
  useEffect(() => {
    if (!gestureControlEnabled) return;
    return installGestureScrollMomentum();
  }, [gestureControlEnabled]);

  useEffect(() => {
    const win = window as Window & {
      __MYAGENT_FLUSH_PERSIST__?: () => Promise<void>;
    };
    win.__MYAGENT_FLUSH_PERSIST__ = () => flushZustandFilePersist();
    const flush = () => {
      void flushZustandFilePersist();
    };
    window.addEventListener('beforeunload', flush);
    return () => {
      flush();
      delete win.__MYAGENT_FLUSH_PERSIST__;
      window.removeEventListener('beforeunload', flush);
    };
  }, []);

  const handleNewChat = () => {
    createSession(null, useMatterStore.getState().activeMatterId);
  };

  const cycleTheme = () => {
    const next: AppTheme = theme === 'system' ? 'light' : theme === 'light' ? 'dark' : 'system';
    setTheme(next);
  };

  const themeIcon =
    theme === 'system' ? <FiMonitor size={18} /> : theme === 'light' ? <FiSun size={18} /> : <FiMoon size={18} />;
  const themeTitle = `${t('app.theme.cycle')}: ${
    theme === 'system' ? t('app.theme.system') : theme === 'light' ? t('app.theme.light') : t('app.theme.dark')
  }`;

  const [undoDelete, setUndoDelete] = useState<UndoBannerState | null>(null);
  /** 会话删除时由 SessionList 通过 window 事件上报快照 */
  useEffect(() => {
    const onDelete = (e: Event) => {
      const detail = (e as CustomEvent<{ snapshotId: string; title: string; snapshot: import('./types').ChatSession }>).detail;
      if (!detail?.snapshotId) return;
      (window as { electron?: { log?: (p: unknown) => void } }).electron?.log?.({ level: 'info', msg: 'undo.received', fields: { snapshotId: detail.snapshotId } });
      const expiresAt = Date.now() + UNDO_DELETE_WINDOW_MS;
      setUndoDelete({ snapshotId: detail.snapshotId, title: detail.title, snapshot: detail.snapshot, expiresAt });
      window.setTimeout(() => {
        setUndoDelete((current) =>
          current?.snapshotId === detail.snapshotId && current.expiresAt === expiresAt ? null : current
        );
      }, UNDO_DELETE_WINDOW_MS);
    };
    window.addEventListener('myagent-session-deleted', onDelete);
    return () => window.removeEventListener('myagent-session-deleted', onDelete);
  }, []);

  useEffect(() => {
    const openDiagnostics = () => {
      setShowSettings(false);
      setTaskCenterInitialTab('diagnostics');
      setShowTaskCenter(true);
    };
    window.addEventListener('myagent-open-diagnostics', openDiagnostics);
    return () => window.removeEventListener('myagent-open-diagnostics', openDiagnostics);
  }, []);

  useEffect(() => {
    const openMetrics = () => {
      setShowSettings(false);
      setShowMatters(false);
      setTaskCenterInitialTab('metrics');
      setShowTaskCenter(true);
    };
    window.addEventListener('myagent-open-metrics', openMetrics);
    return () => window.removeEventListener('myagent-open-metrics', openMetrics);
  }, []);

  useEffect(() => {
    const openReview = (event: Event) => {
      const detail = (event as CustomEvent<{ taskId?: string; reviewId?: string }>).detail;
      setReviewFocus(detail?.taskId && detail.reviewId ? { taskId: detail.taskId, reviewId: detail.reviewId } : null);
      setShowSettings(false);
      setShowMatters(false);
      setTaskCenterInitialTab('review');
      setShowTaskCenter(true);
    };
    window.addEventListener('myagent-open-review', openReview);
    return () => window.removeEventListener('myagent-open-review', openReview);
  }, []);

  useEffect(() => {
    const openRolePacks = () => {
      setShowTaskCenter(false);
      setShowMatters(false);
      setPackWorkspace(null);
      setSettingsSection('lawyer');
      setShowSettings(true);
    };
    window.addEventListener('myagent-open-role-packs', openRolePacks);
    return () => window.removeEventListener('myagent-open-role-packs', openRolePacks);
  }, []);

  useEffect(() => {
    const listener = async (event: Event) => {
      const detail = (event as CustomEvent<{ tab?: string; packId?: string; taskId?: string }>).detail;
      const tab = detail?.tab;
      if (tab === 'entitlement') {
        setShowTaskCenter(false);
        setShowMatters(false);
        setPackWorkspace(null);
        setSettingsSection('lawyer');
        setShowSettings(true);
        return;
      }
      if (tab !== 'signed-pack') return;
      const rolePackIds = sessions.find((session) => session.id === currentSessionId)?.rolePackIds ?? [];
      let packId = detail?.packId?.trim() || rolePackIds[0] || '';
      const requestedTaskId = detail?.taskId?.trim() || '';
      let taskId = requestedTaskId;
      const selected = Boolean(packId && rolePackIds.includes(packId));
      if (requestedTaskId || !selected) {
        try {
          const snapshot = await window.electron.runtimeGetState();
          const task = requestedTaskId
            ? snapshot.tasks.find((item) => item.id === requestedTaskId && item.kind === 'professional-pack' && (!packId || item.origin?.packId === packId))
            : [...snapshot.tasks].sort((left, right) => right.updatedAt - left.updatedAt).find((item) => item.kind === 'professional-pack' && item.origin?.packId === packId);
          if (!task) return;
          packId = task.origin?.packId ?? packId;
          taskId = task.id;
        } catch {
          return;
        }
      }
      if (!packId) return;
      setShowSettings(false);
      setShowTaskCenter(false);
      setShowMatters(false);
      setPackWorkspace({ packId, ...(taskId ? { taskId } : {}) });
    };
    window.addEventListener('myagent-open-agent-tab', listener);
    return () => window.removeEventListener('myagent-open-agent-tab', listener);
  }, [currentSessionId, sessions]);

  useEffect(() => {
    const openMatters = () => {
      setShowSettings(false);
      setShowTaskCenter(false);
      setShowMatters(true);
    };
    window.addEventListener('myagent-open-matters', openMatters);
    return () => window.removeEventListener('myagent-open-matters', openMatters);
  }, []);

  return (
    <AppMatterGuard>
    <ImageLibraryContext.Provider value={{ openImageLibrary }}>
    <div
      className="h-screen w-screen overflow-hidden"
      style={{
        display: 'grid',
        gridTemplateRows: `${TITLEBAR_H}px 1fr ${FOOTER_H}px`,
        gridTemplateColumns: '256px 1fr',
        color: resolved === 'dark' ? undefined : '#3d3a36',
        backgroundColor: resolved === 'dark' ? '#18181c' : 'var(--shell-bg)',
      }}
    >
      {/* 行1左：红绿灯拖拽区 */}
      <div
        className="border-b border-stone-600/38 dark:border-white/10"
        style={{
          background: resolved === 'dark' ? '#1e1e24' : 'var(--shell-chrome)',
          backdropFilter: 'blur(20px)',
          WebkitAppRegion: 'drag',
        } as AppRegionStyle}
      />

      {/* 行1右：顶部横线，完全相同颜色贯穿；手势/视觉识别开启后在右侧嵌入识别状态 */}
      <div
        data-testid="app-titlebar-actions"
        className="relative flex items-center justify-end gap-3 border-b border-stone-600/38 px-4 dark:border-white/10"
        style={{
          background: resolved === 'dark' ? '#1e1e24' : 'var(--shell-chrome)',
          backdropFilter: 'blur(20px)',
          WebkitAppRegion: 'drag',
        } as AppRegionStyle}
      >
        {gestureControlEnabled ? (
          <div
            className={
              'flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium whitespace-nowrap ' +
              (resolved === 'dark'
                ? 'bg-white/10 text-slate-200'
                : 'bg-stone-500/15 text-stone-700')
            }
            style={{ WebkitAppRegion: 'no-drag' } as AppRegionStyle}
            title={gestureStatusLabel}
          >
            <span className="relative inline-flex h-2 w-2 items-center justify-center">
              <span
                className={
                  'absolute inset-0 rounded-full ' +
                  (gestureStatusTone === 'ready'
                    ? 'bg-emerald-400/55 animate-ping'
                    : gestureStatusTone === 'pending'
                      ? 'bg-amber-400/55 animate-ping'
                      : 'bg-transparent')
                }
              />
              <span
                className={
                  'relative h-1.5 w-1.5 rounded-full ' +
                  (gestureStatusTone === 'ready'
                    ? 'bg-emerald-500'
                    : gestureStatusTone === 'pending'
                      ? 'bg-amber-500'
                      : gestureStatusTone === 'warn'
                        ? 'bg-zinc-400'
                        : 'bg-rose-500')
                }
              />
            </span>
            <span className="truncate">{gestureStatusLabel}</span>
          </div>
        ) : null}
        {undoDelete ? <UndoBanner undo={undoDelete} onDismiss={() => setUndoDelete(null)} /> : null}
        <button
          type="button"
          aria-label={locale === 'en' ? 'Review center' : '复核中心'}
          title={locale === 'en' ? 'Review center' : '复核中心'}
          aria-haspopup="dialog"
          onClick={() => { setShowSettings(false); setShowMatters(false); setTaskCenterInitialTab('review'); setShowTaskCenter(true); }}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-stone-600 transition-colors hover:bg-stone-400/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 dark:text-slate-300 dark:hover:bg-white/10"
          style={{ WebkitAppRegion: 'no-drag' } as AppRegionStyle}
        ><FiCheckSquare size={17} aria-hidden="true" /></button>
        <button
          type="button"
          aria-label={locale === 'en' ? 'Cases and projects' : '案件与项目'}
          title={locale === 'en' ? 'Cases and projects' : '案件与项目'}
          aria-haspopup="dialog"
          aria-expanded={showMatters}
          onClick={() => { setShowSettings(false); setShowTaskCenter(false); setShowMatters(true); }}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-stone-600 transition-colors hover:bg-stone-400/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 dark:text-slate-300 dark:hover:bg-white/10"
          style={{ WebkitAppRegion: 'no-drag' } as AppRegionStyle}
        ><FiBriefcase size={17} aria-hidden="true" /></button>
        <button
          type="button"
          data-testid="task-center-entry"
          aria-label={taskCenterLabel}
          title={taskCenterLabel}
          aria-haspopup="dialog"
          aria-expanded={showTaskCenter}
          onClick={() => { setShowSettings(false); setTaskCenterInitialTab('tasks'); setShowTaskCenter(true); }}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-stone-600 transition-colors hover:bg-stone-400/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 dark:text-slate-300 dark:hover:bg-white/10"
          style={{ WebkitAppRegion: 'no-drag' } as AppRegionStyle}
        ><FiClock size={18} aria-hidden="true" /></button>
        <span
          className="shrink-0 rounded bg-stone-200/70 px-1.5 py-0.5 text-[10px] font-normal text-stone-500 dark:bg-slate-700/60 dark:text-slate-400"
          style={{ WebkitAppRegion: 'no-drag' } as AppRegionStyle}
        >v{APP_VERSION}</span>
      </div>

      {/* 行2左：会话列表 */}
      <div
        className="border-r border-stone-600/38 dark:border-white/10 overflow-hidden flex flex-col"
        style={{ background: resolved === 'dark' ? '#1c1c22' : 'var(--shell-chrome)' }}
      >
        <AppErrorBoundary scopeName="会话列表">
          <SessionList />
        </AppErrorBoundary>
      </div>

      {/* 行2右：对话窗口 — flex col, overflow hidden, ChatWindow fills it */}
      <div
        className="relative flex min-h-0 flex-col overflow-hidden"
        style={{ background: resolved === 'dark' ? '#18181c' : 'var(--shell-chat)' }}
      >
        <NetworkStatusBanner />
        {currentSessionId ? (
          <AppErrorBoundary scopeName="对话工作区">
            <ChatWindow footerH={FOOTER_H} />
          </AppErrorBoundary>
        ) : (
          <div className="flex flex-1 items-center justify-center text-stone-500 dark:text-slate-500">
            <div
              className="rounded-3xl border border-stone-600/38 p-10 text-center shadow-xl transition-all hover:scale-105 dark:border-white/10"
              style={{ background: resolved === 'dark' ? 'rgba(30,30,36,0.8)' : 'var(--shell-elevated)', backdropFilter: 'blur(20px)' }}
            >
              <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-primary-400 to-teal-500 shadow-lg shadow-primary-500/30">
                <FiMessageSquare className="text-white" size={28} />
              </div>
              <h2 className="mb-2 font-display text-2xl font-semibold text-stone-800 dark:text-white">{t('app.brand')}</h2>
              <p className="text-sm text-stone-600 dark:text-slate-400">{t('app.emptyHint')}</p>
            </div>
          </div>
        )}
        <CommandPalette />
        <ShortcutsModal />
        <ImageLibraryDrawer
          open={imageLibraryOpen}
          sessions={sessions}
          onClose={() => setImageLibraryOpen(false)}
        />
      </div>

      {/* 行3左：底部操作栏 */}
      <div
        className="flex items-center justify-between gap-1.5 overflow-hidden border-t border-r border-stone-600/38 px-3 dark:border-white/10"
        style={{ background: resolved === 'dark' ? '#1c1c22' : 'var(--shell-chrome)' }}
      >
        <button
          onClick={handleNewChat}
          title={t('app.newChat')}
          aria-label={t('app.newChat')}
          className="flex min-w-0 items-center gap-2 rounded-xl bg-gradient-to-r from-primary-500 to-teal-500 px-3 py-2 text-sm font-medium text-white shadow-md shadow-primary-500/20 transition-all hover:from-primary-600 hover:to-teal-600"
        >
          <FiPlus size={18} className="shrink-0" />
          <span className="whitespace-nowrap">{t('app.newChat')}</span>
        </button>
        <div className="ml-auto flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            onClick={() => setLocale(locale === 'zh' ? 'en' : 'zh')}
            className="flex h-9 min-w-[2.25rem] items-center justify-center rounded-lg p-2 text-sm font-medium text-stone-600 transition-colors hover:bg-stone-400/20 dark:text-slate-300 dark:hover:bg-white/10"
            title={t('app.lang.cycle')}
          >
            {locale === 'zh' ? 'EN' : '中'}
          </button>
          <button
            type="button"
            onClick={cycleTheme}
            className="flex h-9 w-9 items-center justify-center rounded-lg p-2 text-stone-600 transition-colors hover:bg-stone-400/20 dark:text-slate-400 dark:hover:bg-white/10"
            title={themeTitle}
          >
            {themeIcon}
          </button>
          <button
            type="button"
            onClick={() => setShowSettings(!showSettings)}
            className="flex h-9 w-9 items-center justify-center rounded-lg p-2 text-stone-600 transition-colors hover:bg-stone-400/20 dark:text-slate-400 dark:hover:bg-white/10"
            title={t('app.settings')}
          >
            <FiSettings size={18} />
          </button>
        </div>
      </div>

      {/* 行3右：由 ChatWindow 的 fixed footer 占据（此格仅撑起 grid 行高） */}
      <div style={{ background: resolved === 'dark' ? '#18181c' : 'var(--shell-chat)' }} />

      {/* 设置抽屉遮罩：淡入淡出，点击关闭 */}
      <div
        className={`fixed z-40 bg-stone-900/15 transition-opacity duration-300 ease-in-out dark:bg-black/35 ${
          showSettings ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'
        }`}
        style={{ top: TITLEBAR_H, bottom: FOOTER_H, left: SIDEBAR_W_PX, right: 0 }}
        aria-hidden={!showSettings}
        onClick={() => setShowSettings(false)}
      />

      <div
        className={`fixed right-0 z-50 flex w-[520px] max-w-[100vw] min-h-0 flex-col border-l border-stone-600/38 bg-[var(--shell-settings)] shadow-[-8px_0_32px_-12px_rgba(0,0,0,0.18)] transition-transform duration-300 ease-in-out will-change-transform dark:border-white/10 dark:bg-[rgba(28,28,34,0.97)] ${
          showSettings ? 'translate-x-0' : 'pointer-events-none translate-x-full'
        }`}
        data-gesture-drawer="settings"
        data-gesture-drawer-open={showSettings ? 'true' : 'false'}
        style={{
          top: TITLEBAR_H,
          bottom: FOOTER_H,
          backdropFilter: 'blur(24px)',
        }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-drawer-title"
        aria-hidden={!showSettings}
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-stone-400/20 px-5 py-3 dark:border-white/10">
          <h2 id="settings-drawer-title" className="text-sm font-semibold text-stone-800 dark:text-white">
            {t('app.settings')}
          </h2>
          <button
            type="button"
            onClick={() => setShowSettings(false)}
            className="rounded-lg p-2 text-stone-500 transition-colors hover:bg-stone-400/20 hover:text-stone-800 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
            title={t('app.close')}
            aria-label={t('app.close')}
          >
            <FiX size={18} />
          </button>
        </div>
        <div className="flex min-h-0 flex-1 flex-col">
          {showSettings ? <React.Suspense fallback={<div className="p-5 text-xs text-stone-500 dark:text-slate-400">Loading…</div>}><SettingsPanel openSection={settingsSection} /></React.Suspense> : null}
        </div>
      </div>
      {packWorkspace ? <React.Suspense fallback={null}><ProfessionalPackWorkspaceDialog packId={packWorkspace.packId} taskId={packWorkspace.taskId} workspaceId={activeMatterId} onClose={() => setPackWorkspace(null)} /></React.Suspense> : null}

      <OnboardingSteps />
      <McpApprovalPrompt approvals={mcpApprovals} locale={locale} onSettled={(id) => setMcpApprovals((list) => list.filter((item) => item.id !== id))} />
      {showTaskCenter && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-5 backdrop-blur-sm" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowTaskCenter(false); }}>
        <div role="dialog" aria-modal="true" aria-label={taskCenterLabel} className="flex h-[min(760px,88vh)] w-[min(820px,94vw)] min-h-0 flex-col overflow-hidden rounded-2xl border border-stone-300 bg-stone-50 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
          <div className="flex shrink-0 justify-end border-b border-stone-200 p-2 dark:border-slate-700"><button type="button" aria-label={locale === 'en' ? 'Close' : '关闭'} onClick={() => setShowTaskCenter(false)} className="rounded-lg p-2 text-stone-500 hover:bg-stone-200 dark:text-slate-400 dark:hover:bg-slate-800"><FiX /></button></div><div className="min-h-0 flex-1 overflow-y-auto p-5"><RuntimePanel initialTab={taskCenterInitialTab} reviewFocus={reviewFocus} /></div>
        </div>
      </div>}
      {showMatters ? <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-5 backdrop-blur-sm" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowMatters(false); }}>
        <div role="dialog" aria-modal="true" aria-label={locale === 'en' ? 'Cases and projects' : '案件与项目'} className="flex h-[min(820px,90vh)] w-[min(1180px,96vw)] min-h-0 flex-col overflow-hidden rounded-2xl border border-stone-300 bg-stone-50 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
          <div className="flex shrink-0 justify-end border-b border-stone-200 p-2 dark:border-slate-700"><button type="button" aria-label={locale === 'en' ? 'Close' : '关闭'} onClick={() => setShowMatters(false)} className="rounded-lg p-2 text-stone-500 hover:bg-stone-200 dark:text-slate-400 dark:hover:bg-slate-800"><FiX /></button></div>
          <div className="min-h-0 flex-1 overflow-y-auto p-5"><React.Suspense fallback={<p className="text-xs text-stone-500 dark:text-slate-400">Loading…</p>}><MatterWorkbench initialView="home" onOpenSession={() => setShowMatters(false)} /></React.Suspense></div>
        </div>
      </div> : null}
      <DocumentWorkbenchPanel />
      <GazeIndicator
        visible={gestureControlEnabled && gesture.cameraActive}
        windowFocused={windowFocused}
        themeMode={resolved}
      />
      <ErrorToast />
      <ConfirmDialog />
    </div>
    </ImageLibraryContext.Provider>
    </AppMatterGuard>
  );
};

export default App;
