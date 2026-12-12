import React, { useEffect, useState } from 'react';
import { FiRotateCcw } from 'react-icons/fi';
import { useChatStore } from '../store/chatStore';
import { useI18n } from '../hooks/useI18n';
import type { ChatSession } from '../types';

/**
 * 撤销横幅：放在顶栏右侧 no-drag 操作区内（在 titlebar 的 drag 区之外，
 * 因此可点击）。紧凑胶囊样式，与顶栏其它按钮一致。
 */
export const UNDO_DELETE_WINDOW_MS = 15_000;

export interface UndoBannerState {
  snapshotId: string;
  title: string;
  snapshot: ChatSession;
  expiresAt: number;
}

export const UndoBanner: React.FC<{
  undo: UndoBannerState | null;
  onDismiss: () => void;
}> = ({ undo, onDismiss }) => {
  const { t } = useI18n();
  const expiresAt = undo?.expiresAt;
  const [remainingSeconds, setRemainingSeconds] = useState(() =>
    expiresAt ? Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000)) : 0
  );

  useEffect(() => {
    if (!expiresAt) return;
    const updateCountdown = () => {
      setRemainingSeconds(Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000)));
    };
    updateCountdown();
    const timer = window.setInterval(updateCountdown, 250);
    return () => window.clearInterval(timer);
  }, [expiresAt]);

  useEffect(() => {
    if (!undo) return;
    const onCaptureClick = (ev: MouseEvent) => {
      const target = ev.target as HTMLElement | null;
      if (!target) return;
      const btn = target.closest('[data-undo-delete]');
      if (!btn) return;
      ev.preventDefault();
      ev.stopPropagation();
      useChatStore.setState((st) => ({
        sessions: [undo.snapshot, ...st.sessions],
        currentSessionId: undo.snapshot.id,
      }));
      onDismiss();
    };
    document.addEventListener('click', onCaptureClick, true);
    return () => document.removeEventListener('click', onCaptureClick, true);
  }, [undo, onDismiss]);

  if (!undo) return null;
  return (
    <div
      className="flex shrink-0 items-center gap-1.5 rounded-full border border-primary-400/45 bg-primary-500/10 px-2 py-0.5 text-[11px] font-medium text-primary-700 dark:border-primary-400/40 dark:bg-primary-400/15 dark:text-primary-200"
      style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
      role="status"
    >
      <span className="max-w-[7rem] truncate">{t('sessionList.deletedUndoable')}</span>
      <span
        className="min-w-[2.5rem] rounded-md bg-primary-500/15 px-1 py-0.5 text-center font-semibold tabular-nums dark:bg-primary-400/20"
        role="timer"
        aria-live="off"
        aria-label={t('sessionList.undoCountdownLabel', { seconds: remainingSeconds })}
        data-testid="undo-countdown"
      >
        {t('sessionList.undoCountdown', { seconds: remainingSeconds })}
      </span>
      <button
        type="button"
        data-undo-delete={undo.snapshotId}
        className="inline-flex cursor-pointer items-center gap-1 rounded-md bg-primary-500 px-2 py-0.5 text-[11px] font-semibold text-white transition-colors hover:bg-primary-600 active:bg-primary-700"
        onClick={() => {
          useChatStore.setState((st) => ({
            sessions: [undo.snapshot, ...st.sessions],
            currentSessionId: undo.snapshot.id,
          }));
          onDismiss();
        }}
      >
        <FiRotateCcw size={11} aria-hidden />
        {t('common.undo')}
      </button>
      <button
        type="button"
        className="cursor-pointer rounded p-0.5 text-primary-500/80 transition-colors hover:bg-primary-500/20 hover:text-primary-700 dark:text-primary-300 dark:hover:bg-primary-400/20"
        onClick={onDismiss}
        aria-label={t('common.cancel')}
      >
        ✕
      </button>
    </div>
  );
};
