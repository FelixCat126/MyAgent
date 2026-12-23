import { describe, expect, it } from 'vitest';
import { formatElapsedDuration } from './formatDuration';

describe('formatElapsedDuration', () => {
  it('formats seconds with clean spacing and clamps negative values to zero', () => {
    expect(formatElapsedDuration(-500, 'zh')).toBe('0 秒');
    expect(formatElapsedDuration(0, 'zh')).toBe('0 秒');
    expect(formatElapsedDuration(999, 'zh')).toBe('0 秒');
    expect(formatElapsedDuration(5_400, 'zh')).toBe('5 秒');
    expect(formatElapsedDuration(59_000, 'zh')).toBe('59 秒');
  });

  it('carries cleanly into minutes, hours, and days in Chinese', () => {
    expect(formatElapsedDuration(60_000, 'zh')).toBe('1 分');
    expect(formatElapsedDuration(65_000, 'zh')).toBe('1 分 5 秒');
    expect(formatElapsedDuration(3_600_000, 'zh')).toBe('1 小时');
    expect(formatElapsedDuration(3_612_000, 'zh')).toBe('1 小时 12 秒');
    expect(formatElapsedDuration(3_661_000, 'zh')).toBe('1 小时 1 分 1 秒');
    expect(formatElapsedDuration(86_400_000, 'zh')).toBe('1 天');
    expect(formatElapsedDuration(90_061_000, 'zh')).toBe('1 天 1 小时 1 分 1 秒');
    expect(formatElapsedDuration(172_805_000, 'zh')).toBe('2 天 5 秒');
  });

  it('formats compact English units cleanly', () => {
    expect(formatElapsedDuration(0, 'en')).toBe('0s');
    expect(formatElapsedDuration(65_000, 'en')).toBe('1m 5s');
    expect(formatElapsedDuration(90_061_000, 'en')).toBe('1d 1h 1m 1s');
  });
});
