/** @vitest-environment jsdom */
import { describe, expect, it } from 'vitest';
import { act, fireEvent, render } from '@testing-library/react';
import React from 'react';
import { vi } from 'vitest';
import MarkdownContent from './MarkdownContent';
import MessageItem, { AssistantReasoningCollapsible } from './MessageItem';
import { MessageStream } from './ChatWindow/MessageStream';
import type { Message } from '../types';

describe('MarkdownContent streaming layout', () => {
  it('renders completed blocks and heals the active streaming tail block cleanly', () => {
    const partialBold = [
      '## 核心结论',
      '',
      '这是一段包含 **重点内容** 和 `npm run build` 的说明，还有 **正在输入的加粗',
    ].join('\n');
    const boldView = render(<MarkdownContent text={partialBold} streaming copyCodeLabel="复制" />);
    expect(boldView.container.querySelector('h2')?.textContent).toBe('核心结论');
    expect([...boldView.container.querySelectorAll('strong')].map((el) => el.textContent)).toEqual([
      '重点内容',
      '正在输入的加粗',
    ]);
    // Inline code must stay an inline <code> pill, NOT a fenced block box with a copy header.
    const inlineCode = boldView.container.querySelector('code');
    expect(inlineCode?.textContent).toBe('npm run build');
    expect(boldView.container.querySelector('pre')).toBeNull();
    expect(boldView.container.textContent).not.toContain('**');

    const partialTable = '| 项目 | 金额 |\n|---';
    expect(render(<MarkdownContent text={partialTable} streaming />).container.querySelector('table')).not.toBeNull();

    const partialLink = '参考 [官方文档](https://example.com/guide';
    const linkView = render(<MarkdownContent text={partialLink} streaming />);
    expect(linkView.container.textContent).toContain('参考 官方文档');
    expect(linkView.container.textContent).not.toContain('https://example.com/guide');

    const partialCode = '```ts\nconst value = 42;';
    const codeView = render(<MarkdownContent text={partialCode} streaming copyCodeLabel="复制" />);
    expect(codeView.container.querySelector('pre code.language-ts')?.textContent).toContain('const value = 42;');
    expect(codeView.container.textContent).toContain('ts · 1 行');
  });

  it('produces identical DOM structure for completed content with streaming on or off', () => {
    const full = [
      '## 摘要',
      '',
      '包含 **加粗**、`code` 和 [链接](https://example.com)。',
      '',
      '1. 第一步',
      '',
      '2. 第二步',
      '',
      '| 列1 | 列2 |',
      '| --- | --- |',
      '| a | b |',
      '',
      '```js',
      'console.log(1);',
      '```',
    ].join('\n');

    const normalizeHtml = (html: string) => html.replace(/>\s+</g, '><');
    const streamingRoot = render(<MarkdownContent text={full} streaming />).container.firstElementChild!;
    const finalRoot = render(<MarkdownContent text={full} />).container.firstElementChild!;
    expect(streamingRoot.classList.contains('myagent-md-streaming')).toBe(true);
    expect(finalRoot.classList.contains('myagent-md-streaming')).toBe(false);
    expect(normalizeHtml(streamingRoot.innerHTML)).toBe(normalizeHtml(finalRoot.innerHTML));
  });
});

describe('MessageItem live streaming formatting', () => {
  it('renders formatted Markdown during streaming and hides partial generate_image JSON', () => {
    const msg: Message = {
      id: 'stream-1',
      role: 'assistant',
      content: '## 阶段性回答\n\n正在输出 **关键结论**\n\n```json\n{"myagent_tool":"generate_image"',
      timestamp: Date.now(),
      model: 'test-model',
    };

    const { container } = render(
      <MessageItem
        message={msg}
        conversationStreaming
        streamingAssistantId="stream-1"
      />,
    );

    expect(container.querySelector('h2')?.textContent).toBe('阶段性回答');
    expect(container.querySelector('strong')?.textContent).toBe('关键结论');
    expect(container.textContent).not.toContain('**');
    expect(container.textContent).not.toContain('generate_image');
    expect(container.textContent).not.toContain('```json');
  });
});

describe('AssistantReasoningCollapsible', () => {
  const dict: Record<string, string> = {
    'chat.reasoningSection': '思考过程',
    'chat.reasoningStreaming': '思考中…',
    'chat.thinkingElapsed': '思考耗时 {time}',
    'chat.totalElapsed': '共用时 {time}',
    'chat.reasoningExpand': '展开',
    'chat.reasoningCollapse': '收起',
    'message.copyCodeBlock': '复制',
  };
  const t = (key: string, params?: Record<string, string | number>) => {
    let text = dict[key] ?? key;
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        text = text.replace(`{${k}}`, String(v));
      }
    }
    return text;
  };

  it('shows borderless shimmer "思考中" with 3 dots and live elapsed time while thinking, then hides timer on answer', () => {
    vi.useFakeTimers();
    const start = new Date('2026-12-23T12:00:00Z').getTime();
    vi.setSystemTime(start);
    try {
      const view = render(
        <AssistantReasoningCollapsible
          reasoning="内部推理 **第一步** 分析问题"
          isThoughtStreaming
          hasAnswerContent={false}
          startedAt={start}
          t={t}
        />,
      );
      const status = view.getByTestId('reasoning-status');
      expect(status.querySelector('.myagent-thinking-shimmer')?.textContent).toBe('思考中');
      expect(status.querySelectorAll('.myagent-thinking-dot')).toHaveLength(3);
      expect(status.className).not.toContain('border');
      expect(view.getByTestId('thinking-elapsed').textContent).toBe('思考耗时 0 秒');
      expect(view.queryByTestId('reasoning-body')).toBeNull();
      expect(view.queryByTestId('reasoning-toggle')).toBeNull();
      expect(view.container.textContent).not.toContain('第一步');

      act(() => {
        vi.advanceTimersByTime(65_000);
      });
      expect(view.getByTestId('thinking-elapsed').textContent).toBe('思考耗时 1 分 5 秒');

      // Once answer starts streaming, thinking elapsed hides and status stays quietly collapsed.
      view.rerender(
        <AssistantReasoningCollapsible
          reasoning="内部推理 **第一步** 分析问题"
          isThoughtStreaming
          hasAnswerContent
          startedAt={start}
          t={t}
        />,
      );
      expect(view.getByTestId('reasoning-status').textContent).toBe('思考过程');
      expect(view.queryByTestId('thinking-elapsed')).toBeNull();
      expect(view.queryByTestId('reasoning-body')).toBeNull();
      expect(view.queryByTestId('reasoning-toggle')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('defaults to collapsed after completion with total elapsed time and renders Markdown when expanded', () => {
    const view = render(
      <AssistantReasoningCollapsible
        reasoning={'**关键判断**：\n\n1. 先校验输入 `config.json`\n2. 再给出结论'}
        isThoughtStreaming={false}
        hasAnswerContent
        totalElapsedMs={90_061_000}
        t={t}
      />,
    );
    const toggle = view.getByTestId('reasoning-toggle');
    expect(toggle.textContent).toContain('思考过程');
    expect(toggle.textContent).toContain('展开');
    expect(view.getByTestId('reply-total-elapsed').textContent).toBe('共用时 1 天 1 小时 1 分 1 秒');
    expect(view.queryByTestId('reasoning-body')).toBeNull();

    fireEvent.click(toggle);
    const body = view.getByTestId('reasoning-body');
    expect(body.querySelector('strong')?.textContent).toBe('关键判断');
    expect(body.querySelector('code')?.textContent).toBe('config.json');
    expect(body.querySelector('pre')).toBeNull();
    expect(toggle.textContent).toContain('收起');
  });

  it('shows total elapsed time once in MessageItem footer for non-reasoning replies and avoids duplication', () => {
    const plainMsg: Message = {
      id: 'm-plain',
      role: 'assistant',
      content: '已完成回答。',
      timestamp: Date.now(),
      model: 'test-model',
      meta: { elapsedMs: 12_400 },
    };
    const plainView = render(<MessageItem message={plainMsg} />);
    expect(plainView.getAllByTestId('reply-total-elapsed')).toHaveLength(1);
    expect(plainView.getByTestId('reply-total-elapsed').textContent).toContain('共用时 12 秒');
    plainView.unmount();

    const reasonedMsg: Message = {
      ...plainMsg,
      id: 'm-reasoned',
      reasoning: '思考内容',
      meta: { elapsedMs: 75_000 },
    };
    const reasonedView = render(<MessageItem message={reasonedMsg} />);
    expect(reasonedView.getAllByTestId('reply-total-elapsed')).toHaveLength(1);
    expect(reasonedView.getByTestId('reply-total-elapsed').textContent).toBe('共用时 1 分 15 秒');
  });
});

describe('MessageStream immediate thinking indicator', () => {
  it('shows the same shimmer "思考中" with 3 bouncing dots immediately on submit', () => {
    const view = render(
      <MessageStream
        scrollContainerRef={React.createRef<HTMLDivElement>()}
        messages={[]}
        allMessages={[]}
        isStreaming
        streamingTargetAssistantId={null}
        selectionMode={false}
        selectedMessageIds={new Set()}
        onToggleSelect={() => {}}
        onStartSelect={() => {}}
        onEdit={() => {}}
        editingMessageId={null}
        onSubmitEdit={() => {}}
        onCancelEdit={() => {}}
        branchPrevLabel="prev"
        branchNextLabel="next"
        regenerateLabel="retry"
        imageGenProgress={null}
        conversationGallery={[]}
        onOpenConversationGallery={() => {}}
        showTypingDots
        isCompressingCurrent={false}
        footerH={0}
        attachmentStripH={0}
        attachmentsLength={0}
        emptyLabel="empty"
        newConversationDividerLabel="divider"
        compressingLabel="compressing"
      />,
    );
    const placeholder = view.getByTestId('stream-thinking-placeholder');
    expect(placeholder.querySelector('.myagent-thinking-shimmer')?.textContent).toBe('思考中');
    expect(placeholder.querySelectorAll('.myagent-thinking-dot')).toHaveLength(3);
  });
});
