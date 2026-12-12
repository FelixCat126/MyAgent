import React from 'react';
import type { DesktopSlashCommand } from '../../features/slashCommands/registry';

export interface SlashCommandMenuProps {
  items: DesktopSlashCommand[];
  activeIndex: number;
  onSelect: (cmd: DesktopSlashCommand) => void;
  onHover: (index: number) => void;
}

export const SlashCommandMenu: React.FC<SlashCommandMenuProps> = ({
  items,
  activeIndex,
  onSelect,
  onHover,
}) => {
  if (items.length === 0) return null;

  return (
    <div
      role="listbox"
      aria-label="快捷斜杠指令"
      data-testid="slash-command-menu"
      className="absolute bottom-full left-6 right-6 z-40 mb-2 max-h-72 overflow-y-auto rounded-2xl border border-stone-300/80 bg-white/95 p-1.5 shadow-[0_14px_38px_rgba(15,23,42,0.18)] backdrop-blur-xl dark:border-slate-700 dark:bg-slate-900/95"
    >
      <div className="flex items-center justify-between px-2.5 py-1 text-[11px] font-medium text-stone-500 dark:text-slate-400">
        <span>快捷专家指令（↑↓ 选择 · Enter / Tab 应用 · Esc 关闭）</span>
        <span>{items.length} 项</span>
      </div>
      {items.map((cmd, idx) => {
        const selected = idx === activeIndex;
        return (
          <button
            key={cmd.id}
            type="button"
            role="option"
            aria-selected={selected}
            onMouseEnter={() => onHover(idx)}
            onMouseDown={(e) => {
              e.preventDefault();
              onSelect(cmd);
            }}
            className={`flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors ${
              selected
                ? 'bg-primary-500/12 text-stone-900 dark:bg-primary-400/15 dark:text-slate-100'
                : 'text-stone-700 hover:bg-stone-100 dark:text-slate-300 dark:hover:bg-slate-800/80'
            }`}
          >
            <span className="shrink-0 rounded-md bg-stone-200/80 px-1.5 py-0.5 font-mono text-xs font-semibold text-primary-700 dark:bg-slate-800 dark:text-primary-300">
              {cmd.trigger}
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-medium">{cmd.label}</div>
              <div className="truncate text-[11px] text-stone-500 dark:text-slate-400">{cmd.description}</div>
            </div>
            <span className="shrink-0 rounded-full border border-stone-300/70 px-2 py-0.5 text-[10px] text-stone-500 dark:border-slate-700 dark:text-slate-400">
              {cmd.category}
            </span>
          </button>
        );
      })}
    </div>
  );
};
