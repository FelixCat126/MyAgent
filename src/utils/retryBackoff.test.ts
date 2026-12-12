import { describe, expect, it, vi } from 'vitest';
import { isRetryableNetworkError, retryWithBackoff } from './retryBackoff';
import { copyTextSafely } from './safeClipboard';

describe('R3-R4: retryWithBackoff & safeClipboard', () => {
  it('retries transient 503 errors with exponential backoff and succeeds', async () => {
    let calls = 0;
    const delays: number[] = [];
    const result = await retryWithBackoff(
      async () => {
        calls += 1;
        if (calls < 3) throw Object.assign(new Error('Service Unavailable'), { status: 503 });
        return 'ok';
      },
      { maxAttempts: 4, baseDelayMs: 100, jitterRatio: 0, sleep: async (ms) => { delays.push(ms); } },
    );
    expect(result).toBe('ok');
    expect(calls).toBe(3);
    expect(delays).toEqual([100, 200]);
  });

  it('does not retry non-retryable 400 errors or AbortError', async () => {
    expect(isRetryableNetworkError({ status: 400 })).toBe(false);
    expect(isRetryableNetworkError({ status: 429 })).toBe(true);
    expect(isRetryableNetworkError(new DOMException('Aborted', 'AbortError'))).toBe(false);
    const fn = vi.fn().mockRejectedValue({ status: 401, message: 'Unauthorized' });
    await expect(retryWithBackoff(fn, { maxAttempts: 3, sleep: async () => undefined })).rejects.toMatchObject({ status: 401 });
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('copyTextSafely returns false on empty string and uses navigator.clipboard fallback cleanly when electron IPC throws', async () => {
    expect(await copyTextSafely('')).toBe(false);
    const prevElectron = (window as unknown as { electron?: unknown }).electron;
    (window as unknown as { electron?: unknown }).electron = {
      setClipboardText: vi.fn().mockRejectedValue(new Error('IPC unavailable')),
    };
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    try {
      expect(await copyTextSafely('hello')).toBe(true);
      expect(writeText).toHaveBeenCalledWith('hello');
    } finally {
      (window as unknown as { electron?: unknown }).electron = prevElectron;
    }
  });
});
