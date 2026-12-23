import React, { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { Components } from 'react-markdown';
import { copyTextSafely } from '../utils/safeClipboard';
import { healStreamingMarkdown, splitMarkdownBlocks } from '../utils/streamingMarkdown';

interface MarkdownContentProps {
  text: string;
  className?: string;
  /** 代码块右上角「一键复制」按钮文案 */
  copyCodeLabel?: string;
  /** 流式输出中：启用分块缓存 + 未闭合语法自动补全，避免格式闪烁与重复全量解析 */
  streaming?: boolean;
}

const STREAM_THROTTLE_MIN_TAIL_CHARS = 1200;
const STREAM_THROTTLE_MS = 48;

/**
 * Leading+trailing throttle used only when the active streaming tail block is very large
 * (e.g. a long code block), so normal prose stays instantaneous while giant blocks never jank.
 */
function useThrottledStreamingTail(value: string, enabled: boolean): string {
  const [displayed, setDisplayed] = useState(value);
  const lastEmitRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!enabled || value.length <= STREAM_THROTTLE_MIN_TAIL_CHARS) {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      lastEmitRef.current = Date.now();
      setDisplayed(value);
      return;
    }

    const elapsed = Date.now() - lastEmitRef.current;
    if (elapsed >= STREAM_THROTTLE_MS) {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      lastEmitRef.current = Date.now();
      setDisplayed(value);
      return;
    }

    if (timerRef.current !== null) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      lastEmitRef.current = Date.now();
      setDisplayed(value);
    }, STREAM_THROTTLE_MS - elapsed);
  }, [value, enabled]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current);
    };
  }, []);

  if (!enabled || value.length <= STREAM_THROTTLE_MIN_TAIL_CHARS) return value;
  return displayed;
}

const REMARK_PLUGINS = [remarkGfm];

const MarkdownBlock = React.memo(
  ({ text, components }: { text: string; components: Partial<Components> }) => (
    <ReactMarkdown remarkPlugins={REMARK_PLUGINS} components={components}>
      {text}
    </ReactMarkdown>
  ),
);

function stringifyChildren(node: ReactNode): string {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(stringifyChildren).join('');
  if (React.isValidElement<{ children?: ReactNode }>(node))
    return stringifyChildren(node.props.children);
  return '';
}

/**
 * 模型偶发把围栏粘在 *…* / 单独 * 行前，GFM 会解析成 code∈em∈p，使自定义围栏含 div/pre 触发 DOM 嵌套告警。
 */
function normalizeMarkdownForBlockFence(md: string): string {
  let s = md.replace(/\r\n/g, '\n');
  s = s.replace(/^(\s*)\*{1,2}\s*(```+)/gm, '$1$2');
  s = s.replace(/^(\s*)\*\s*\n(?=\s*```+)/gm, '$1');
  s = s.replace(/\*\s*\n(```[\s\S]*?```)\s*\*/g, '$1');
  return s;
}

/** 整块 fenced 代码的头部工具条 + 一键复制（必须独立组件后才能使用 hooks） */
function FencedCodeBlock(props: {
  className?: string;
  rawText: string;
  copyLabel: string;
  children?: ReactNode;
}) {
  const [copied, setCopied] = useState(false);
  const lang = /\blanguage-([^\s]+)\b/i.exec(String(props.className || ''))?.[1] ?? '';
  const lineCount = props.rawText ? props.rawText.split('\n').length : 0;
  return (
    <div className="group/code relative my-2 overflow-hidden rounded-lg border border-stone-300/65 bg-codeLight shadow-sm dark:border-slate-600/60 dark:bg-slate-900/95">
      <div className="flex items-center justify-between gap-2 border-b border-stone-300/55 bg-stone-200/85 px-2 py-1 text-[11px] text-stone-600 dark:border-slate-600/50 dark:bg-slate-800/90 dark:text-slate-400">
        <span className="font-mono tabular-nums opacity-85">
          {lang || 'text'}{lineCount > 0 ? ` · ${lineCount} 行` : ''}
        </span>
        <button
          type="button"
          onClick={async () => {
            if (await copyTextSafely(props.rawText)) {
              setCopied(true);
              setTimeout(() => setCopied(false), 1600);
            }
          }}
          className="rounded px-2 py-0.5 font-medium text-primary-700 transition-colors hover:bg-white/65 dark:text-primary-300 dark:hover:bg-slate-700/85"
          title={props.copyLabel}
        >
          {copied ? '√' : props.copyLabel}
        </button>
      </div>
      <pre className="m-0 max-h-[min(70vh,520px)] overflow-auto px-3 py-2 font-mono text-[13px] leading-relaxed text-stone-900 dark:text-slate-100">
        <code className={props.className}>{props.children}</code>
      </pre>
    </div>
  );
}

/** 只允许外部打开 http / https / mailto；其余协议（javascript:、file: 等）降级为纯文本 */
export function safeExternalHref(href: string | undefined): string | null {
  const v = String(href || '').trim();
  return /^(https?:|mailto:)/i.test(v) ? v : null;
}

/** 远程图片不自动加载（防止提示注入借图片 URL 外泄会话内容），点击后才请求 */
export function isAutoLoadImageSrc(src: string | undefined): boolean {
  return /^(data:image\/|local-file:|blob:)/i.test(String(src || '').trim());
}

function MarkdownImage({ src, alt }: { src?: string; alt?: string }) {
  const [load, setLoad] = useState(false);
  const url = String(src || '').trim();
  if (isAutoLoadImageSrc(url) || (load && /^https?:/i.test(url))) {
    return <img src={url} alt={alt ?? ''} className="max-w-full rounded" />;
  }
  if (!/^https?:/i.test(url)) return <span>{alt ?? ''}</span>;
  let host = url;
  try {
    host = new URL(url).host;
  } catch {
    /* 保留原文 */
  }
  return (
    <button
      type="button"
      onClick={() => setLoad(true)}
      className="rounded border border-dashed border-stone-400 px-2 py-0.5 text-xs text-stone-600 hover:bg-stone-100 dark:border-slate-500 dark:text-slate-300 dark:hover:bg-slate-800"
      title={url}
    >
      🖼 {alt || 'image'} · {host}
    </button>
  );
}

/** GFM 表格包装器：支持横向滚动 + 一键复制为 TSV（可直接粘贴至 Excel） */
function CopyableMarkdownTable({ children }: { children?: ReactNode }) {
  const tableRef = useRef<HTMLTableElement | null>(null);
  const [copied, setCopied] = useState(false);

  const copyAsTsv = async () => {
    const el = tableRef.current;
    if (!el) return;
    const rows = Array.from(el.querySelectorAll('tr')).map((tr) =>
      Array.from(tr.querySelectorAll('th,td'))
        .map((cell) => (cell.textContent ?? '').replace(/\s+/g, ' ').trim())
        .join('\t'),
    );
    const tsv = rows.join('\n');
    if (await copyTextSafely(tsv)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    }
  };

  return (
    <div className="group/table relative my-2.5 overflow-x-auto rounded-lg border border-stone-300/60 dark:border-slate-700/70">
      <div className="flex items-center justify-end border-b border-stone-200/70 bg-stone-100/75 px-2 py-1 dark:border-slate-700/60 dark:bg-slate-800/60">
        <button
          type="button"
          onClick={copyAsTsv}
          data-testid="copy-table-excel"
          className="rounded px-2 py-0.5 text-[11px] font-medium text-primary-700 transition-colors hover:bg-white/80 dark:text-primary-300 dark:hover:bg-slate-700"
          title="复制为制表符分隔格式，可直接粘贴到 Excel / WPS"
        >
          {copied ? '已复制表格 ✓' : '复制表格 (Excel)'}
        </button>
      </div>
      <table ref={tableRef} className="w-full border-collapse text-xs">
        {children}
      </table>
    </div>
  );
}

type CodeProps = {
  className?: string;
  children?: ReactNode;
};

/**
 * 助手消息正文：GFM 表格、列表等； fenced 代码块带复制按钮
 * memo 化：text 不变时跳过 Markdown 重解析（流式更新只影响最后一条消息）
 */
const MarkdownContent: React.FC<MarkdownContentProps> = React.memo(({
  text,
  className = '',
  copyCodeLabel = '复制',
  streaming = false,
}) => {
  const mdComponents = useMemo<Partial<Components>>(() => ({
    /** paragraph 改用 div：允许与块级自定义组件共存且不触发 validateDOMNesting */
    p: ({ children }) => <div className="myagent-md-p">{children}</div>,
    /** 新窗口打开交给主进程 setWindowOpenHandler 转系统浏览器，避免主窗口被导航到外站 */
    a: ({ href, children }) => {
      const safe = safeExternalHref(href);
      return safe ? (
        <a href={safe} target="_blank" rel="noopener noreferrer">
          {children}
        </a>
      ) : (
        <span>{children}</span>
      );
    },
    img: ({ src, alt }) => <MarkdownImage src={typeof src === 'string' ? src : undefined} alt={alt} />,
    table: ({ children }) => <CopyableMarkdownTable>{children}</CopyableMarkdownTable>,
    /** react-markdown v10 已移除 code 的 inline prop：块级代码一定经由 pre 包裹，行内代码直接走 code */
    pre({ children }: { children?: ReactNode }) {
      const codeEl = React.isValidElement<{ className?: string; children?: ReactNode }>(children)
        ? children
        : null;
      const codeClassName = codeEl?.props?.className;
      const codeContent = codeEl?.props?.children ?? children;
      const raw = stringifyChildren(codeContent).replace(/\n$/, '');
      return (
        <FencedCodeBlock className={codeClassName} rawText={raw} copyLabel={copyCodeLabel}>
          {codeContent}
        </FencedCodeBlock>
      );
    },
    code({ className: cn, children }: CodeProps) {
      return (
        <code
          className={`rounded bg-stone-200/90 px-1 py-px font-mono text-[90%] dark:bg-slate-700 dark:text-slate-100 ${cn ?? ''}`}
        >
          {children}
        </code>
      );
    },
  }), [copyCodeLabel]);

  const normalized = useMemo(() => normalizeMarkdownForBlockFence(text), [text]);
  const blocks = useMemo(
    () => (streaming ? splitMarkdownBlocks(normalized) : [normalized]),
    [normalized, streaming],
  );
  const rawTail = blocks.length > 0 ? blocks[blocks.length - 1] : '';
  const throttledTail = useThrottledStreamingTail(rawTail, streaming);
  const renderedTail = useMemo(
    () => (streaming ? healStreamingMarkdown(throttledTail) : throttledTail),
    [streaming, throttledTail],
  );

  return (
    <div
      className={`myagent-md ${streaming ? 'myagent-md-streaming ' : ''}${className || 'text-sm leading-relaxed'}`}
    >
      {streaming && blocks.length > 1
        ? blocks
            .slice(0, -1)
            .map((block, index) => (
              <MarkdownBlock key={index} text={block} components={mdComponents} />
            ))
        : null}
      {renderedTail ? (
        <MarkdownBlock
          key={streaming ? blocks.length - 1 : 0}
          text={renderedTail}
          components={mdComponents}
        />
      ) : null}
    </div>
  );
});

export default MarkdownContent;
