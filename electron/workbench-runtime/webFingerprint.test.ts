// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { visibleWebText, webPageFingerprint } from './webFingerprint';

describe('meaningful web change fingerprint', () => {
  it('ignores script, style and comment-only changes', () => {
    const before = '<html><head><style>body{color:red}</style><script>window.v=1</script></head><body><h1>正式公告</h1><p>正文保持不变。</p></body></html>';
    const after = '<html><head><style>body{color:blue}</style><script>window.v=2</script><!-- tracking --></head><body><h1>正式公告</h1><p>正文保持不变。</p></body></html>';
    expect(webPageFingerprint(after)).toBe(webPageFingerprint(before));
    expect(visibleWebText(after)).toBe('正式公告 正文保持不变。');
  });

  it('changes when the visible body changes', () => {
    expect(webPageFingerprint('<p>2026年1月2日交付</p>')).not.toBe(webPageFingerprint('<p>2026年1月3日交付</p>'));
  });
});
