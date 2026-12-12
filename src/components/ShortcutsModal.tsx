import React, { useEffect, useState } from 'react';
import { FiCommand, FiX } from 'react-icons/fi';
import { useModalFocusTrap } from '../hooks/useModalFocusTrap';

const SHORTCUT_ITEMS: ReadonlyArray<{ keys: string; title: string; desc: string }> = [
  { keys: '⌘K / Ctrl+K', title: '全局命令面板', desc: '搜索会话、切换模型、直达四大 2.0 职业包、导出 Markdown、切换主题' },
  { keys: '/', title: '专家斜杠指令', desc: '在输入框开头输入 / 呼出 14 条专利/医学/法律/财税/脱敏快捷指令' },
  { keys: '⌘/ / Ctrl+/', title: '快捷键速查', desc: '随时呼出或关闭本桌面快捷键速查浮窗' },
  { keys: '⌘, / Ctrl+,', title: '打开设置', desc: '配置模型、职业包管理与本地热升级' },
  { keys: 'Enter', title: '发送消息', desc: '发送当前输入内容（Shift + Enter 换行）' },
  { keys: 'Esc', title: '关闭浮层', desc: '关闭命令面板、斜杠指令菜单或当前弹窗' },
];

export const ShortcutsModal: React.FC = () => {
  const [open, setOpen] = useState(false);
  useModalFocusTrap(open);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === '/') {
        e.preventDefault();
        setOpen((v) => !v);
      } else if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    const onOpenEvent = () => setOpen(true);
    window.addEventListener('keydown', onKey);
    window.addEventListener('myagent-open-shortcuts', onOpenEvent);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('myagent-open-shortcuts', onOpenEvent);
    };
  }, []);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center p-4"
      role="dialog"
      aria-label="桌面快捷键速查"
      data-testid="shortcuts-modal"
    >
      <div className="absolute inset-0 bg-stone-900/30 backdrop-blur-[2px] dark:bg-black/50" onClick={() => setOpen(false)} />
      <div className="relative w-full max-w-lg overflow-hidden rounded-2xl border border-stone-300/75 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-stone-200 px-4 py-3 dark:border-slate-700">
          <div className="flex items-center gap-2 text-sm font-semibold text-stone-800 dark:text-slate-100">
            <FiCommand size={15} className="text-primary-600 dark:text-primary-400" />
            <span>MyAgent 桌面快捷键速查</span>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="关闭快捷键速查"
            className="rounded-lg p-1 text-stone-500 hover:bg-stone-100 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            <FiX size={16} />
          </button>
        </div>
        <div className="divide-y divide-stone-200/70 px-4 py-2 dark:divide-slate-800">
          {SHORTCUT_ITEMS.map((item) => (
            <div key={item.keys} className="flex items-center justify-between gap-4 py-2.5">
              <div className="min-w-0">
                <div className="text-xs font-medium text-stone-800 dark:text-slate-100">{item.title}</div>
                <div className="text-[11px] text-stone-500 dark:text-slate-400">{item.desc}</div>
              </div>
              <kbd className="shrink-0 rounded-md border border-stone-300 bg-stone-100 px-2 py-0.5 font-mono text-[11px] font-medium text-stone-700 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200">
                {item.keys}
              </kbd>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
