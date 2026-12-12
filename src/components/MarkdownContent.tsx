import React, { type ReactNode, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { Components } from 'react-markdown';
import { copyTextSafely } from '../utils/safeClipboard';

interface MarkdownContentProps {
  text: string;
  className?: string;
  /** 代码块右上角「一键复制」按钮文案 */
  copyCodeLabel?: string;
}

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
  inline?: boolean;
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
}) => {
  const mdComponents: Partial<Components> = {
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
    /** 默认 </pre><code> 中我们渲染含 div 的 fenced 组件，去掉 pre 壳避免 pre>div */
    pre({ children }: { children?: ReactNode }) {
      return <>{children}</>;
    },
    code({ inline, className: cn, children }: CodeProps) {
      if (inline) {
        return (
          <code
            className={`rounded bg-stone-200/90 px-1 py-px font-mono text-[90%] dark:bg-slate-700 dark:text-slate-100 ${cn ?? ''}`}
          >
            {children}
          </code>
        );
      }
      const raw = stringifyChildren(children).replace(/\n$/, '');
      return <FencedCodeBlock className={cn} rawText={raw} copyLabel={copyCodeLabel} children={children} />;
    },
  };

  return (
    <div className={`myagent-md text-sm leading-relaxed ${className}`}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={mdComponents}>
        {normalizeMarkdownForBlockFence(text)}
      </ReactMarkdown>
    </div>
  );
});

export default MarkdownContent;
