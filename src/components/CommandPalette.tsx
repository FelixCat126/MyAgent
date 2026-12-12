import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FiCommand, FiCopy, FiCornerDownLeft, FiDownload, FiMessageSquare, FiMoon, FiPackage, FiPlus, FiSearch, FiSettings, FiZap } from 'react-icons/fi';
import { useChatStore } from '../store/chatStore';
import { useModelStore } from '../store/modelStore';
import { useConnectionStore } from '../store/connectionStore';
import { useSettingStore } from '../store/settingStore';
import { useI18n } from '../hooks/useI18n';
import { formatConversationMarkdown } from '../features/export/conversationExport';
import { APP_VERSION } from '../constants/appVersion';
import { buildDesktopHealthReportMarkdown } from '../features/diagnostics/healthReport';
import { copyTextSafely } from '../utils/safeClipboard';
import { sanitizeFileBaseName, triggerTextDownload } from '../utils/fileDownload';
import { openPackWorkspace } from '../utils/workspaceNavigation';
import { buildVendorEntries } from './ModelSelector';

/**
 * ⌘K 命令面板：桌面 Agent 全局键盘中枢。
 * - 动作：新对话 / 打开职业包工作区 / 导出当前对话 Markdown / 打开设置
 * - 职业包：四大专业助手 2.0 快捷直达（财税 / 知识产权 / 法律 / 医学循证）
 * - 模型：按厂家分组切换
 * - 会话：切换（含搜索命中）
 */

type Command =
  | { kind: 'session'; id: string; label: string; hint: string }
  | { kind: 'model'; id: string; label: string; hint: string }
  | { kind: 'pack'; id: 'finance-cn' | 'ip-cn' | 'lawyer-cn' | 'medical-research-cn'; label: string; hint: string; keywords: string }
  | { kind: 'action'; id: 'new-chat' | 'open-pack-workspace' | 'export-chat-markdown' | 'copy-last-reply' | 'copy-health-report' | 'toggle-theme' | 'open-shortcuts' | 'open-settings'; label: string; hint: string };

const PACK_COMMANDS: readonly Extract<Command, { kind: 'pack' }>[] = [
  { kind: 'pack', id: 'finance-cn', label: '财税与业财一体化专家 2.0', hint: '企税汇算 · 增值税 · 个税年终奖 · 金税四期 · CFO', keywords: 'finance tax 财税 会计 汇算 增值税 个税 年终奖 金税 杜邦 npv irr' },
  { kind: 'pack', id: 'ip-cn', label: '知识产权全生命周期专家 2.0', hint: '7类申请书 · 权利要求书 · 三步法 · OA · FTO', keywords: 'ip patent trademark 知识产权 专利 发明 实用新型 外观 商标 著作权 权利要求 三步法 oa fto' },
  { kind: 'pack', id: 'lawyer-cn', label: '中国律师全流程专家 2.0', hint: '时效 · LPR利息 · 劳动仲裁 · 合同红线 · 诉讼费', keywords: 'lawyer legal 法律 律师 合同 仲裁 劳动 诉讼 时效 违约金 利息 起诉状' },
  { kind: 'pack', id: 'medical-research-cn', label: '医学循证与全栈生统专家 2.0', hint: '论文精读 · Table 1 · 生存分析 · ROC · Logistic · Meta', keywords: 'medical research 医学 论文 循证 统计 table1 生存 km roc auc logistic meta egger' },
];

export const CommandPalette: React.FC = () => {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const sessions = useChatStore((s) => s.sessions);
  const currentSessionId = useChatStore((s) => s.currentSessionId);
  const switchSession = useChatStore((s) => s.switchSession);
  const createSession = useChatStore((s) => s.createSession);
  const models = useModelStore((s) => s.models);
  const activeModelId = useModelStore((s) => s.activeModelId);
  const setActiveModel = useModelStore((s) => s.setActiveModel);
  const connections = useConnectionStore((s) => s.connections);
  const theme = useSettingStore((s) => s.theme);
  const setTheme = useSettingStore((s) => s.setTheme);

  /** 全局快捷键 ⌘K / Ctrl+K */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((v) => {
          if (!v) {
            setQuery('');
            setCursor(0);
          }
          return !v;
        });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (open) requestAnimationFrame(() => inputRef.current?.focus());
  }, [open]);

  const chatModels = useMemo(() => models.filter((m) => m.isChatModel !== false), [models]);
  const vendors = useMemo(
    () => buildVendorEntries(chatModels, connections, (k) => t(k)),
    [chatModels, connections, t]
  );

  const commands = useMemo<Command[]>(() => {
    const out: Command[] = [
      { kind: 'action', id: 'new-chat', label: t('palette.newChat'), hint: t('palette.newChatHint') },
      { kind: 'action', id: 'open-pack-workspace', label: '打开职业包工作区', hint: '财税 / 知产 / 法律 / 医学 2.0' },
      { kind: 'action', id: 'export-chat-markdown', label: '导出当前对话为 Markdown', hint: '.md 归档下载' },
      { kind: 'action', id: 'copy-last-reply', label: '复制最新一条助手回复', hint: '写入剪贴板' },
      { kind: 'action', id: 'copy-health-report', label: '复制环境运行体检报告', hint: '无隐私 Markdown 诊断' },
      { kind: 'action', id: 'toggle-theme', label: '切换深色 / 浅色外观', hint: `当前：${theme}` },
      { kind: 'action', id: 'open-shortcuts', label: '查看桌面快捷键速查', hint: '⌘/' },
      { kind: 'action', id: 'open-settings', label: t('palette.openSettings'), hint: '⌘,' },
      ...PACK_COMMANDS,
    ];
    for (const m of chatModels) {
      const v = vendors.find((x) => x.models.some((mm) => mm.id === m.id));
      out.push({
        kind: 'model',
        id: m.id,
        label: m.name,
        hint: v?.label ?? '',
      });
    }
    for (const s of sessions.slice(0, 30)) {
      const last = s.messages[s.messages.length - 1]?.content?.slice(0, 40) ?? '';
      out.push({ kind: 'session', id: s.id, label: s.title || t('session.newTitle'), hint: last });
    }
    return out;
  }, [chatModels, vendors, sessions, t]);

  const q = query.trim().toLowerCase();
  const filtered = useMemo(() => {
    if (!q) {
      /** 默认序：核心动作 → 四大职业包 → 当前模型 → 最近 6 个会话 */
      return [
        ...commands.filter((c) => c.kind === 'action'),
        ...commands.filter((c) => c.kind === 'pack'),
        ...commands.filter((c) => c.kind === 'model' && c.id === activeModelId),
        ...commands.filter((c) => c.kind === 'session').slice(0, 6),
      ].slice(0, 16);
    }
    return commands
      .filter((c) => (
        c.label.toLowerCase().includes(q)
        || c.hint.toLowerCase().includes(q)
        || (c.kind === 'pack' && c.keywords.toLowerCase().includes(q))
      ))
      .slice(0, 20);
  }, [commands, q, activeModelId]);

  useEffect(() => setCursor(0), [query]);

  /** 光标滚动跟随 */
  useEffect(() => {
    listRef.current?.querySelector(`[data-idx="${cursor}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [cursor]);

  if (!open) return null;

  type ActionId = Extract<Command, { kind: 'action' }>['id'];

  const actionHandlers: Record<ActionId, () => void> = {
    'new-chat': () => {
      const id = createSession();
      switchSession(id);
    },
    'open-pack-workspace': () => openPackWorkspace(),
    'export-chat-markdown': () => {
      const active = sessions.find((s) => s.id === currentSessionId) ?? sessions[0];
      if (!active) return;
      triggerTextDownload(`${sanitizeFileBaseName(active.title, 'myagent-chat')}.md`, formatConversationMarkdown(active));
    },
    'copy-last-reply': () => {
      const active = sessions.find((s) => s.id === currentSessionId) ?? sessions[0];
      const lastAssistant = active?.messages.slice().reverse().find((m) => m.role === 'assistant');
      if (lastAssistant?.content) void copyTextSafely(lastAssistant.content);
    },
    'copy-health-report': () => {
      const report = buildDesktopHealthReportMarkdown({
        appVersion: APP_VERSION,
        sessionCount: sessions.length,
        modelCount: chatModels.length,
        activeModelId,
      });
      void copyTextSafely(report);
    },
    'toggle-theme': () => setTheme(theme === 'dark' ? 'light' : 'dark'),
    'open-shortcuts': () => window.dispatchEvent(new CustomEvent('myagent-open-shortcuts')),
    'open-settings': () => window.dispatchEvent(new CustomEvent('myagent-open-settings')),
  };

  const run = (cmd: Command) => {
    setOpen(false);
    setQuery('');
    if (cmd.kind === 'session') switchSession(cmd.id);
    else if (cmd.kind === 'model') setActiveModel(cmd.id);
    else if (cmd.kind === 'pack') openPackWorkspace(cmd.id);
    else actionHandlers[cmd.id]();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setCursor((c) => Math.min(c + 1, filtered.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setCursor((c) => Math.max(c - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const cmd = filtered[cursor];
      if (cmd) run(cmd);
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  const iconFor = (c: Command) =>
    c.kind === 'session' ? <FiMessageSquare size={13} /> :
    c.kind === 'model' ? <FiZap size={13} /> :
    c.kind === 'pack' ? <FiPackage size={13} /> :
    c.id === 'new-chat' ? <FiPlus size={13} /> :
    c.id === 'open-pack-workspace' ? <FiPackage size={13} /> :
    c.id === 'export-chat-markdown' ? <FiDownload size={13} /> :
    c.id === 'copy-last-reply' ? <FiCopy size={13} /> :
    c.id === 'copy-health-report' ? <FiCopy size={13} /> :
    c.id === 'toggle-theme' ? <FiMoon size={13} /> :
    c.id === 'open-shortcuts' ? <FiCommand size={13} /> : <FiSettings size={13} />;

  const kindLabel = (c: Command) =>
    c.kind === 'session' ? t('palette.kindSession') :
    c.kind === 'model' ? t('palette.kindModel') :
    c.kind === 'pack' ? '职业包' : t('palette.kindAction');

  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center pt-[14vh]" role="dialog" aria-label={t('palette.title')}>
      <div className="absolute inset-0 bg-stone-900/25 backdrop-blur-[2px] dark:bg-black/45" onClick={() => setOpen(false)} />
      <div className="relative flex max-h-[min(26rem,60vh)] w-[min(34rem,calc(100vw-3rem))] flex-col overflow-hidden rounded-2xl border border-stone-300/70 bg-white shadow-2xl dark:border-slate-600/60 dark:bg-slate-900">
        <div className="flex shrink-0 items-center gap-2 border-b border-stone-200 px-3.5 py-3 dark:border-slate-700">
          <FiSearch size={14} className="shrink-0 text-stone-400 dark:text-slate-500" aria-hidden />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder={t('palette.searchPh')}
            className="min-w-0 flex-1 bg-transparent text-sm text-stone-800 placeholder-stone-400 focus:outline-none dark:text-slate-100 dark:placeholder-slate-500"
          />
          <kbd className="shrink-0 rounded border border-stone-300 px-1.5 py-0.5 text-[9px] text-stone-400 dark:border-slate-600 dark:text-slate-500">esc</kbd>
        </div>
        <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto py-1">
          {filtered.length === 0 ? (
            <p className="px-4 py-6 text-center text-xs text-stone-500 dark:text-slate-500">{t('palette.noMatch')}</p>
          ) : (
            filtered.map((c, i) => {
                return (
                <button
                  key={`${c.kind}-${c.id}`}
                  data-idx={i}
                  type="button"
                  onMouseEnter={() => setCursor(i)}
                  onClick={() => run(c)}
                  className={`flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs transition-colors ${
                    i === cursor
                      ? 'bg-primary-500/10 text-primary-700 dark:text-primary-300'
                      : 'text-stone-700 hover:bg-stone-100 dark:text-slate-200 dark:hover:bg-slate-800'
                  }`}
                >
                  <span className={i === cursor ? 'text-primary-500' : 'text-stone-400 dark:text-slate-500'}>{iconFor(c)}</span>
                  <span className="min-w-0 flex-1 truncate font-medium">{c.label}</span>
                  <span className="min-w-0 max-w-[10rem] shrink-0 truncate text-[10px] text-stone-400 dark:text-slate-500">{c.hint}</span>
                  <span className="shrink-0 rounded bg-stone-100 px-1.5 py-0.5 text-[9px] text-stone-500 dark:bg-slate-800 dark:text-slate-400">{kindLabel(c)}</span>
                  {i === cursor && <FiCornerDownLeft size={11} className="shrink-0 text-primary-400" aria-hidden />}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
