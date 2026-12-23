/**
 * 助手思考过程的折叠面板。
 *
 * - 流式思考阶段：无边框、无底色标签，文字与三点顺延扫过同一道柔和光影，并在后方实时显示「思考耗时 x秒」。
 * - 正文开始输出后：静默切换为简洁收起文字「思考过程」，不再显示思考耗时。
 * - 整条回复完成后：默认收起，显示「思考过程 · 展开 · 共用时 x秒」；展开后以 Markdown 美化渲染思考内容。
 */

import React, { useEffect, useRef, useState } from 'react';
import { FiChevronDown, FiChevronRight } from 'react-icons/fi';
import MarkdownContent from '../MarkdownContent';
import { formatElapsedDuration } from '../../utils/formatDuration';
import type { Locale } from '../../i18n/types';

export interface AssistantReasoningCollapsibleProps {
  reasoning: string;
  isThoughtStreaming: boolean;
  /** 正文是否已开始输出（用于区分「思考中」与「正文输出中等待收尾」） */
  hasAnswerContent?: boolean;
  /** 本轮思考起点时间戳（ms）；缺省时按挂载时刻计 */
  startedAt?: number;
  /** 回复完成后的总耗时（ms），用于展示「共用时 x秒」 */
  totalElapsedMs?: number;
  locale?: Locale;
  t: (key: string, params?: Record<string, string | number>) => string;
}

function useElapsedWholeSeconds(startedAt: number | undefined, active: boolean): number {
  const fallbackStartRef = useRef<number>(startedAt ?? Date.now());
  const origin = startedAt ?? fallbackStartRef.current;
  const [seconds, setSeconds] = useState(() => Math.max(0, Math.floor((Date.now() - origin) / 1000)));

  useEffect(() => {
    if (!active) return;
    const sync = () => {
      const next = Math.max(0, Math.floor((Date.now() - origin) / 1000));
      setSeconds((prev) => (prev === next ? prev : next));
    };
    sync();
    const timer = window.setInterval(sync, 500);
    return () => window.clearInterval(timer);
  }, [origin, active]);

  return seconds;
}

/** 共享的「思考中」流光 + 三点跳动一体指示器，附带实时思考耗时 */
export const ThinkingIndicator: React.FC<{
  label: string;
  startedAt?: number;
  elapsedText?: (formatted: string) => string;
  locale?: Locale;
  className?: string;
}> = ({ label, startedAt, elapsedText, locale = 'zh', className = '' }) => {
  const cleanLabel = label.replace(/[…\.]+$/u, '');
  const seconds = useElapsedWholeSeconds(startedAt, true);
  const formatted = formatElapsedDuration(seconds * 1000, locale);
  const suffix = elapsedText ? elapsedText(formatted) : locale === 'en' ? formatted : `思考耗时 ${formatted}`;
  return (
    <div
      data-testid="reasoning-status"
      role="status"
      aria-live="polite"
      className={`inline-flex items-baseline text-[13px] font-medium leading-relaxed select-none ${className}`}
    >
      <span className="myagent-thinking-shimmer">{cleanLabel}</span>
      <span className="ml-0.5 inline-flex items-baseline" aria-hidden>
        <span className="myagent-thinking-dot myagent-thinking-dot-1">·</span>
        <span className="myagent-thinking-dot myagent-thinking-dot-2">·</span>
        <span className="myagent-thinking-dot myagent-thinking-dot-3">·</span>
      </span>
      <span
        data-testid="thinking-elapsed"
        className="ml-2 text-[11px] font-normal tabular-nums text-stone-500/85 dark:text-slate-400/85"
      >
        {suffix}
      </span>
    </div>
  );
};

export const AssistantReasoningCollapsible: React.FC<AssistantReasoningCollapsibleProps> = (props) => {
  const {
    reasoning,
    isThoughtStreaming,
    hasAnswerContent = false,
    startedAt,
    totalElapsedMs,
    locale = 'zh',
    t,
  } = props;
  const [expanded, setExpanded] = useState(false);

  // 流式阶段始终保持收起，完成后也默认收起等待用户主动展开。
  useEffect(() => {
    if (isThoughtStreaming) setExpanded(false);
  }, [isThoughtStreaming]);

  const showBody = !isThoughtStreaming && expanded;

  const handleToggle = () => {
    if (isThoughtStreaming) return;
    setExpanded((v) => !v);
  };

  if (isThoughtStreaming) {
    if (!hasAnswerContent) {
      return (
        <ThinkingIndicator
          label={t('chat.reasoningStreaming')}
          startedAt={startedAt}
          locale={locale}
          elapsedText={(time) => t('chat.thinkingElapsed', { time })}
          className="mb-1"
        />
      );
    }
    return (
      <div
        data-testid="reasoning-status"
        role="status"
        aria-live="polite"
        className="mb-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-stone-500/90 dark:text-slate-400"
      >
        <span>{t('chat.reasoningSection')}</span>
      </div>
    );
  }

  const totalLabel =
    typeof totalElapsedMs === 'number' && Number.isFinite(totalElapsedMs)
      ? t('chat.totalElapsed', { time: formatElapsedDuration(totalElapsedMs, locale) })
      : '';

  return (
    <div className="mb-2 text-stone-700 dark:text-slate-300">
      <div className="inline-flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={handleToggle}
          data-testid="reasoning-toggle"
          className="-ml-1.5 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-left text-[11px] font-medium text-stone-500 transition-colors hover:bg-stone-200/60 hover:text-stone-800 dark:text-slate-400 dark:hover:bg-slate-700/60 dark:hover:text-slate-100"
          aria-expanded={showBody}
        >
          {showBody ? (
            <FiChevronDown size={13} className="shrink-0 opacity-80" aria-hidden />
          ) : (
            <FiChevronRight size={13} className="shrink-0 opacity-80" aria-hidden />
          )}
          <span>{t('chat.reasoningSection')}</span>
          <span className="text-[10px] font-normal opacity-75">
            · {showBody ? t('chat.reasoningCollapse') : t('chat.reasoningExpand')}
          </span>
        </button>
        {totalLabel ? (
          <span
            data-testid="reply-total-elapsed"
            className="text-[11px] font-normal tabular-nums text-stone-400 dark:text-slate-500"
          >
            {totalLabel}
          </span>
        ) : null}
      </div>
      {showBody ? (
        <div
          data-testid="reasoning-body"
          className="mt-1.5 max-h-[min(36vh,280px)] overflow-y-auto overflow-x-hidden rounded-xl border border-stone-200/80 border-l-2 border-l-primary-500/50 bg-stone-200/35 px-3.5 py-2.5 dark:border-slate-700/60 dark:border-l-primary-400/45 dark:bg-slate-900/55"
        >
          <MarkdownContent
            text={reasoning}
            className="text-[12.5px] leading-relaxed text-stone-600 dark:text-slate-300"
            copyCodeLabel={t('message.copyCodeBlock')}
          />
        </div>
      ) : null}
    </div>
  );
};

export default AssistantReasoningCollapsible;
