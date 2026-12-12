// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { parseDuckDuckGoResults } from './researchSearch';

describe('structured research search', () => {
  it('parses result titles, decoded URLs, snippets and deduplicates pages', () => {
    const html = `
      <a class="result-link" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.test%2Fa%3Futm_source%3Dddg">Alpha &amp; Beta</a>
      <td class="result-snippet">官方 &quot;规范&quot; 摘要</td>
      <a class="result-link" href="https://example.test/a">重复结果</a>
      <a class="result-link" href="/next">下一页</a>
      <a class="result-link" href="https://example.test/b">第二个来源</a>`;
    const results = parseDuckDuckGoResults(html);
    expect(results).toHaveLength(2);
    expect(results[0]).toMatchObject({ title: 'Alpha & Beta', url: 'https://example.test/a', snippet: '官方 "规范" 摘要', origin: 'search' });
    expect(results[1].url).toBe('https://example.test/b');
  });
});
