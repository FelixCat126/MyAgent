import { describe, expect, it } from 'vitest';
import { analyzeKnowledgeAnswer } from './citations';
import type { KnowledgeSource } from './citations';

function source(ref: string, text = `${ref} 来源内容`): KnowledgeSource {
  return { ref, id: `id-${ref}`, path: `/docs/${ref}.md`, text };
}

describe('analyzeKnowledgeAnswer citations', () => {
  it('returns an empty analysis for an empty answer', () => {
    expect(analyzeKnowledgeAnswer('', [])).toEqual({
      citedRefs: [],
      invalidRefs: [],
      uncovered: [],
    });
  });

  it('recognizes single, comma-separated and adjacent citations in first-use order', () => {
    const content = '结论 [K2][K1][K2]，另见 [K3, K1, K3]。';
    const result = analyzeKnowledgeAnswer(content, [source('K1'), source('K2'), source('K3')]);

    expect(result.citedRefs).toEqual(['K2', 'K1', 'K3']);
    expect(result.invalidRefs).toEqual([]);
    expect(result.uncovered).toEqual([]);
  });

  it('accepts only refs from the current sources and de-duplicates forged refs', () => {
    const content = '有效 [K1]，伪造 [K9][K1,K8][K9]。';
    const result = analyzeKnowledgeAnswer(content, [source('K1'), source('K2')]);

    expect(result.citedRefs).toEqual(['K1']);
    expect(result.invalidRefs).toEqual(['K9', 'K8']);
    expect(result.uncovered).toEqual([]);
  });

  it('does not let an invalid ref cover a factual paragraph', () => {
    const content = '没有有效引文的事实。[K9]';
    const result = analyzeKnowledgeAnswer(content, [source('K1')]);

    expect(result.citedRefs).toEqual([]);
    expect(result.invalidRefs).toEqual(['K9']);
    expect(result.uncovered).toEqual([{ start: 0, end: content.length, text: content }]);
  });

  it('does not partially accept malformed groups or non-K references', () => {
    const content = '格式 [K01] [k1] [K1x] [K1 K2] [1] [K1,] [K1,,K2]。';
    const result = analyzeKnowledgeAnswer(content, [source('K1'), source('K2')]);

    expect(result.citedRefs).toEqual([]);
    expect(result.invalidRefs).toEqual(['K01']);
    expect(result.uncovered).toHaveLength(1);
    expect(analyzeKnowledgeAnswer('事实 [S1]。', [source('K1')]).invalidRefs).toEqual([]);
  });

  it('does not report a block containing only malformed markers', () => {
    expect(analyzeKnowledgeAnswer('[K1x] [k1] [1]', [source('K1')])).toEqual({
      citedRefs: [],
      invalidRefs: [],
      uncovered: [],
    });
  });

  it('ignores citation-like text in fenced, indented and inline code', () => {
    const content = [
      '```md',
      '[K8] [K1]',
      '```',
      '',
      '~~~',
      '[K7]',
      '~~~',
      '',
      '    [K6]',
      '',
      '正文 `[K5]`。',
    ].join('\n');
    const result = analyzeKnowledgeAnswer(
      content,
      [source('K1'), source('K5'), source('K6'), source('K7'), source('K8')],
    );

    expect(result.citedRefs).toEqual([]);
    expect(result.invalidRefs).toEqual([]);
    expect(result.uncovered.map((block) => block.text)).toEqual(['正文 `[K5]`。']);
  });

  it('ignores URLs and link destinations while retaining a visible citation label', () => {
    const content =
      '说明 https://example.test/a/[K9]、<https://example.test/[K8]>、`https://example.test/[K7]` 与 [K1](https://example.test/?q=[K6])，另见 [K1](../[K2])。';
    const result = analyzeKnowledgeAnswer(
      content,
      [source('K1'), source('K2'), source('K6'), source('K7'), source('K8'), source('K9')],
    );

    expect(result.citedRefs).toEqual(['K1']);
    expect(result.invalidRefs).toEqual([]);
    expect(result.uncovered).toEqual([]);
  });

  it('ignores escaped opening brackets but accepts an even number of backslashes', () => {
    const escaped = '被转义的 \\[K1] 不是引文。';
    const escapedResult = analyzeKnowledgeAnswer(escaped, [source('K1')]);
    expect(escapedResult.citedRefs).toEqual([]);
    expect(escapedResult.uncovered).toEqual([{ start: 0, end: escaped.length, text: escaped }]);

    const notEscaped = '双反斜杠 \\\\[K1] 后是引文。';
    const result = analyzeKnowledgeAnswer(notEscaped, [source('K1')]);
    expect(result.citedRefs).toEqual(['K1']);
    expect(result.uncovered).toEqual([]);
  });

  it('does not compare source text or claim semantic support', () => {
    const content = '与来源完全不同的陈述。[K1]';
    const result = analyzeKnowledgeAnswer(content, [source('K1', '来源说的是另一件事')]);

    expect(result.citedRefs).toEqual(['K1']);
    expect(result.uncovered).toEqual([]);
  });
});

describe('analyzeKnowledgeAnswer Markdown coverage', () => {
  it('checks headings, lists, tables and paragraphs as source-text blocks', () => {
    const content = [
      '# 产品于 2024 年发布',
      '',
      '普通事实没有引文。',
      '',
      '- 列表事实甲',
      '- 列表事实乙',
      '',
      '| 指标 | 值 |',
      '| --- | --- |',
      '| 用户数 | 100 |',
      '',
      '# 已覆盖标题 [K1]',
      '',
      '已覆盖正文。[K1]',
      '',
      '- 已覆盖列表 [K1]',
      '',
      '| 指标 | 值 |',
      '| --- | --- |',
      '| 增长率 | 10% [K1] |',
    ].join('\n');
    const result = analyzeKnowledgeAnswer(content, [source('K1')]);

    expect(result.uncovered.map((block) => block.text)).toEqual([
      '# 产品于 2024 年发布',
      '普通事实没有引文。',
      '- 列表事实甲\n- 列表事实乙',
      '| 指标 | 值 |\n| --- | --- |\n| 用户数 | 100 |',
    ]);
    for (const block of result.uncovered) {
      expect(content.slice(block.start, block.end)).toBe(block.text);
      expect(block.end).toBeGreaterThan(block.start);
    }
  });

  it('excludes courtesy, directories, quotations, code and structural headings', () => {
    const content = [
      '# 目录',
      '',
      '- [第一部分](#第一部分)',
      '- [第二部分](#第二部分)',
      '',
      '# 结论',
      '',
      '好的，以下是答案。',
      '',
      '希望这些内容对你有帮助！',
      '',
      '> 引用块中的事实，不需要覆盖标记。',
      '',
      '```text',
      '代码块事实 [K9]',
      '```',
      '',
      '`const answer = 42`',
      '',
      '---',
    ].join('\n');

    expect(analyzeKnowledgeAnswer(content, [])).toEqual({
      citedRefs: [],
      invalidRefs: [],
      uncovered: [],
    });
  });

  it('also excludes a plain numbered list immediately following a directory heading', () => {
    const content = '# 目录\n\n1. 产品背景\n2. 发布结论\n\n# 产品于 2024 年发布';
    const result = analyzeKnowledgeAnswer(content, []);

    expect(result.uncovered).toEqual([
      { start: content.indexOf('# 产品于'), end: content.length, text: '# 产品于 2024 年发布' },
    ]);
  });

  it('does not treat an empty table as a factual claim', () => {
    const content = '| 名称 | 值 |\n| --- | --- |';
    expect(analyzeKnowledgeAnswer(content, []).uncovered).toEqual([]);
  });

  it('still reports factual content that starts with a courtesy phrase', () => {
    const content = '好的，产品于 2024 年发布。';
    expect(analyzeKnowledgeAnswer(content, []).uncovered).toEqual([
      { start: 0, end: content.length, text: content },
    ]);
  });

  it('keeps citation results but suppresses uncovered blocks for partial answers', () => {
    const content = '流式事实尚未完成。\n\n另一个事实 [K1] 与 [K9]。';
    const complete = analyzeKnowledgeAnswer(content, [source('K1')]);
    const partial = analyzeKnowledgeAnswer(content, [source('K1')], { partial: true });

    expect(complete.uncovered.map((block) => block.text)).toEqual(['流式事实尚未完成。']);
    expect(partial).toEqual({ citedRefs: ['K1'], invalidRefs: ['K9'], uncovered: [] });
  });

  it('preserves exact UTF-16 offsets and text with CRLF and emoji', () => {
    const content = '# 发布事实 🚀\r\n\r\n段落事实。\r\n\r\n已覆盖。[K1]';
    const result = analyzeKnowledgeAnswer(content, [source('K1')]);

    expect(result.uncovered).toHaveLength(2);
    expect(result.uncovered.map((block) => block.text)).toEqual(['# 发布事实 🚀', '段落事实。']);
    for (const block of result.uncovered) {
      expect(content.slice(block.start, block.end)).toBe(block.text);
    }
  });

  it('records a forged marker without inventing factual prose', () => {
    expect(analyzeKnowledgeAnswer('[K9]', [])).toEqual({
      citedRefs: [],
      invalidRefs: ['K9'],
      uncovered: [],
    });
  });
});
