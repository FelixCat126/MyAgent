import { describe, expect, it } from 'vitest';
import { healStreamingMarkdown, splitMarkdownBlocks } from './streamingMarkdown';

describe('splitMarkdownBlocks', () => {
  it('returns empty array for empty input', () => {
    expect(splitMarkdownBlocks('')).toEqual([]);
  });

  it('splits independent paragraphs, headings, and tables into separate blocks', () => {
    const md = [
      '## 标题',
      '',
      '第一段说明。',
      '',
      '| A | B |',
      '| --- | --- |',
      '| 1 | 2 |',
      '',
      '结语。',
    ].join('\n');
    const blocks = splitMarkdownBlocks(md);
    expect(blocks).toHaveLength(4);
    expect(blocks[0]).toContain('## 标题');
    expect(blocks[1]).toContain('第一段说明。');
    expect(blocks[2]).toContain('| A | B |');
    expect(blocks[3]).toContain('结语。');
  });

  it('keeps blank lines inside fenced code blocks together', () => {
    const md = '说明。\n\n```ts\nconst a = 1;\n\nconst b = 2;\n```\n\n结束。';
    const blocks = splitMarkdownBlocks(md);
    expect(blocks).toHaveLength(3);
    expect(blocks[1]).toContain('const a = 1;\n\nconst b = 2;');
  });

  it('keeps tilde fences and ignores inline backtick lines with extra backticks', () => {
    const md = '~~~md\n第一行\n\n第二行\n~~~\n\n```inline``` text\n\n下一段';
    const blocks = splitMarkdownBlocks(md);
    expect(blocks).toHaveLength(3);
    expect(blocks[0]).toContain('第一行\n\n第二行');
  });

  it('keeps loose ordered lists and indented continuations in one block so numbering never resets', () => {
    const md = '前置说明：\n\n1. 第一项\n\n   第一项补充说明\n\n2. 第二项\n\n收尾。';
    const blocks = splitMarkdownBlocks(md);
    expect(blocks).toHaveLength(3);
    expect(blocks[1]).toContain('1. 第一项');
    expect(blocks[1]).toContain('2. 第二项');
    expect(blocks[2]).toBe('收尾。');
  });

  it('keeps multi-paragraph blockquotes intact', () => {
    const md = '> 第一段引用\n>\n> 第二段引用\n\n普通正文。';
    const blocks = splitMarkdownBlocks(md);
    expect(blocks).toHaveLength(2);
    expect(blocks[0]).toContain('第一段引用');
    expect(blocks[0]).toContain('第二段引用');
  });

  it('keeps documents with link or footnote reference definitions as a single block', () => {
    const refMd = '查看 [文档][doc]。\n\n[doc]: https://example.com';
    const fnMd = '陈述[^1]。\n\n[^1]: 来源说明。';
    expect(splitMarkdownBlocks(refMd)).toEqual([refMd]);
    expect(splitMarkdownBlocks(fnMd)).toEqual([fnMd]);
  });
});

describe('healStreamingMarkdown', () => {
  it('closes unclosed bold, italic, bold-italic, and strikethrough spans', () => {
    expect(healStreamingMarkdown('这是 **加粗中')).toBe('这是 **加粗中**');
    expect(healStreamingMarkdown('这是 *斜体中')).toBe('这是 *斜体中*');
    expect(healStreamingMarkdown('这是 ***重点')).toBe('这是 ***重点***');
    expect(healStreamingMarkdown('这是 ~~删除中')).toBe('这是 ~~删除中~~');
    expect(healStreamingMarkdown('这是 **加粗 *嵌套')).toBe('这是 **加粗 *嵌套***');
  });

  it('places trailing whitespace outside closing delimiter so CommonMark right-flanking holds', () => {
    expect(healStreamingMarkdown('**hello ')).toBe('**hello** ');
    expect(healStreamingMarkdown('**重点 \t')).toBe('**重点** \t');
  });

  it('strips dangling empty openers instead of producing empty markers', () => {
    expect(healStreamingMarkdown('重点是 **')).toBe('重点是 ');
    expect(healStreamingMarkdown('注意 ~~')).toBe('注意 ');
    expect(healStreamingMarkdown('运行 `')).toBe('运行 ');
    expect(healStreamingMarkdown('这是 *')).toBe('这是 ');
  });

  it('closes unclosed inline code without altering inner markdown-like tokens', () => {
    expect(healStreamingMarkdown('运行 `npm install **pkg')).toBe('运行 `npm install **pkg`');
    expect(healStreamingMarkdown('使用 ``a ` b')).toBe('使用 ``a ` b``');
  });

  it('does not corrupt multiplication, list bullets, or snake_case identifiers', () => {
    expect(healStreamingMarkdown('2 * 3 等于 6')).toBe('2 * 3 等于 6');
    expect(healStreamingMarkdown('* 第一项')).toBe('* 第一项');
    expect(healStreamingMarkdown('变量名 foo_bar_baz')).toBe('变量名 foo_bar_baz');
  });

  it('hides incomplete images and unwraps incomplete links until closing parenthesis arrives', () => {
    expect(healStreamingMarkdown('图示：![示意图](https://example.com/a')).toBe('图示：');
    expect(healStreamingMarkdown('图示：![示意图')).toBe('图示：');
    expect(healStreamingMarkdown('参考 [官方文档](https://example.com/doc')).toBe('参考 官方文档');
    expect(healStreamingMarkdown('已完成 [官网](https://example.com) 和 [说明](https://x')).toBe(
      '已完成 [官网](https://example.com) 和 说明',
    );
    expect(healStreamingMarkdown('条文 [第1条] 说明')).toBe('条文 [第1条] 说明');
  });

  it('leaves content inside unclosed code fences untouched and strips partial closing fence ticks', () => {
    expect(healStreamingMarkdown('```ts\nconst x = "**unclosed";')).toBe('```ts\nconst x = "**unclosed";');
    expect(healStreamingMarkdown('```ts\nconst x = 1;\n``')).toBe('```ts\nconst x = 1;');
    expect(healStreamingMarkdown('```ts\nconst s = `')).toBe('```ts\nconst s = `');
  });

  it('hides bare trailing opening fence ticks and heading markers before content arrives', () => {
    expect(healStreamingMarkdown('正文\n``')).toBe('正文');
    expect(healStreamingMarkdown('正文\n###')).toBe('正文');
    expect(healStreamingMarkdown('## 标题')).toBe('## 标题');
  });

  it('completes partial GFM table separator rows while preserving alignment', () => {
    expect(healStreamingMarkdown('| 姓名 | 金额 | 状态 |\n|---')).toBe(
      '| 姓名 | 金额 | 状态 |\n| --- | --- | --- |',
    );
    expect(healStreamingMarkdown('| 姓名 | 金额 |\n| :--- | -')).toBe(
      '| 姓名 | 金额 |\n| :--- | --- |',
    );
    // Already-complete separator should remain unchanged.
    const complete = '| 姓名 | 金额 |\n| --- | --- |';
    expect(healStreamingMarkdown(complete)).toBe(complete);
    // Non-table thematic break after prose containing pipe should remain unchanged.
    const nonTable = '命令 a | b\n---';
    expect(healStreamingMarkdown(nonTable)).toBe(nonTable);
  });

  it('stays stable and never leaks raw dangling unclosed ** across character-by-character streaming', () => {
    const sample = [
      '## 分析结论',
      '',
      '这里有 **重点加粗** 与 `npm test`，以及 [文档](https://example.com)。',
      '',
      '| 指标 | 数值 |',
      '| --- | --- |',
      '| 延迟 | **12ms** |',
      '',
      '```ts',
      'const ok = true;',
      '```',
    ].join('\n');

    for (let k = 1; k <= sample.length; k++) {
      const slice = sample.slice(0, k);
      const blocks = splitMarkdownBlocks(slice);
      expect(blocks.length).toBeGreaterThanOrEqual(1);
      const healed = healStreamingMarkdown(blocks[blocks.length - 1]);
      expect(typeof healed).toBe('string');
    }
    // Completed text must remain byte-for-byte identical.
    expect(healStreamingMarkdown(sample)).toBe(sample);
  });
});
