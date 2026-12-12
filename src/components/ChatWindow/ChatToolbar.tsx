import React from 'react';
import { FiCheckSquare, FiColumns, FiDownload, FiGlobe, FiPackage, FiTrash2, FiX } from 'react-icons/fi';
import { openPackWorkspace } from '../../utils/workspaceNavigation';
import { IosSwitch } from '../IosSwitch';

export interface ChatToolbarProps {
  /** 当前会话是否存在（用于决定是否显示整个工具条） */
  visible: boolean;
  webEffective: boolean;
  onWebChange: (v: boolean) => void;
  webSwitchLabel: string;
  webLabel: string;
  selectionMode: boolean;
  selectedCount: number;
  isCurrentSessionLoading: boolean;
  messagesEmpty: boolean;
  onDeleteSelected: () => void;
  onCancelSelection: () => void;
  onStartSelection: () => void;
  onExport: (kind: 'md' | 'html' | 'zip') => void;
  onCompare: () => void;
  compareLabel: string;
  selectedCountLabel: string;
  deleteSelectedLabel: string;
  cancelSelectLabel: string;
  selectMessagesLabel: string;
  exportMdTitle: string;
  exportHtmlTitle: string;
  exportZipTitle: string;
}

/**
 * 顶部工具条：联网切换、多选、导出。
 * 该组件只做渲染 + 回调暴露，不调 store / 不调 i18n（除 props 传入的 label 外）。
 */
export const ChatToolbar: React.FC<ChatToolbarProps> = (p) => {
  if (!p.visible) return null;

  const btn =
    'inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2 py-1 text-xs';

  return (
    <div className="flex min-w-0 shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-stone-600/20 bg-stone-100/50 px-6 py-2.5 dark:border-white/10 dark:bg-slate-900/40">
      <div className="flex shrink-0 items-center gap-2.5 whitespace-nowrap text-xs text-stone-600 dark:text-slate-400">
        <div className="flex items-center gap-1.5">
          <FiGlobe size={14} className="shrink-0" aria-hidden />
          <span className="whitespace-nowrap">{p.webLabel}</span>
        </div>
        <IosSwitch
          checked={p.webEffective}
          aria-label={p.webSwitchLabel}
          onChange={(v) => p.onWebChange(v)}
        />
      </div>
      <div className="ml-auto flex min-w-0 shrink-0 flex-wrap items-center gap-1">
        <button
          type="button"
          onClick={() => openPackWorkspace()}
          className={`${btn} text-stone-700 hover:bg-stone-200/80 dark:text-slate-200 dark:hover:bg-slate-800`}
          title="打开已选职业包专业工作区"
          data-testid="toolbar-open-pack-workspace"
        >
          <FiPackage size={14} className="shrink-0" /> 工作区
        </button>
        <button
          type="button"
          onClick={p.onCompare}
          className={`${btn} text-primary-700 hover:bg-primary-100/70 dark:text-primary-300 dark:hover:bg-primary-950/40`}
          title={p.compareLabel}
        >
          <FiColumns size={14} className="shrink-0" /> {p.compareLabel}
        </button>
        {p.selectionMode ? (
          <>
            <span className="mr-1 shrink-0 whitespace-nowrap text-xs text-stone-500 dark:text-slate-400">
              {p.selectedCountLabel}
            </span>
            <button
              type="button"
              onClick={p.onDeleteSelected}
              disabled={p.selectedCount === 0 || p.isCurrentSessionLoading}
              className={`${btn} text-red-600 hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-45 dark:text-red-300 dark:hover:bg-red-950/45`}
              title={p.deleteSelectedLabel}
            >
              <FiTrash2 size={14} className="shrink-0" /> {p.deleteSelectedLabel}
            </button>
            <button
              type="button"
              onClick={p.onCancelSelection}
              className={`${btn} text-stone-600 hover:bg-stone-200/80 dark:text-slate-300 dark:hover:bg-slate-800`}
              title={p.cancelSelectLabel}
            >
              <FiX size={14} className="shrink-0" /> {p.cancelSelectLabel}
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={p.onStartSelection}
            disabled={p.messagesEmpty || p.isCurrentSessionLoading}
            className={`${btn} text-stone-600 hover:bg-stone-200/80 disabled:cursor-not-allowed disabled:opacity-45 dark:text-slate-300 dark:hover:bg-slate-800`}
            title={p.selectMessagesLabel}
          >
            <FiCheckSquare size={14} className="shrink-0" /> {p.selectMessagesLabel}
          </button>
        )}
        <button
          type="button"
          onClick={() => p.onExport('md')}
          className={`${btn} text-stone-600 hover:bg-stone-200/80 dark:text-slate-300 dark:hover:bg-slate-800`}
          title={p.exportMdTitle}
        >
          <FiDownload size={14} className="shrink-0" /> MD
        </button>
        <button
          type="button"
          onClick={() => p.onExport('html')}
          className={`${btn} text-stone-600 hover:bg-stone-200/80 dark:text-slate-300 dark:hover:bg-slate-800`}
          title={p.exportHtmlTitle}
        >
          <FiDownload size={14} className="shrink-0" /> HTML
        </button>
        <button
          type="button"
          onClick={() => p.onExport('zip')}
          className={`${btn} text-stone-600 hover:bg-stone-200/80 dark:text-slate-300 dark:hover:bg-slate-800`}
          title={p.exportZipTitle}
        >
          <FiDownload size={14} className="shrink-0" /> ZIP
        </button>
      </div>
    </div>
  );
};
