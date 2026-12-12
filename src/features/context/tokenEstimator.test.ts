import { describe, expect, it } from 'vitest';
import { estimateTokens, formatBytesCompact } from './tokenEstimator';

describe('CJK+Latin token estimator & compact byte formatter', () => {
  it('estimates Chinese text realistically (~0.72 tok/char) and English text (~0.28 tok/char)', () => {
    expect(estimateTokens('')).toBe(0);
    expect(estimateTokens('发明专利权利要求书起草')).toBe(8);
    expect(estimateTokens('Hello world desktop agent')).toBe(7);
  });

  it('formats bytes into B / KB / MB cleanly', () => {
    expect(formatBytesCompact(512)).toBe('512 B');
    expect(formatBytesCompact(1536)).toBe('1.5 KB');
    expect(formatBytesCompact(2.5 * 1024 * 1024)).toBe('2.5 MB');
  });
});
