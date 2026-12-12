export interface RetryBackoffOptions {
  maxAttempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  jitterRatio?: number;
  signal?: AbortSignal;
  shouldRetry?: (error: unknown, attempt: number) => boolean;
  sleep?: (ms: number) => Promise<void>;
}

export function isRetryableNetworkError(error: unknown): boolean {
  if (!error) return false;
  const err = error as { name?: string; status?: number; code?: string; message?: string };
  if (err.name === 'AbortError') return false;
  if (typeof err.status === 'number') {
    return err.status === 408 || err.status === 429 || (err.status >= 500 && err.status <= 599);
  }
  const msg = `${err.code ?? ''} ${err.message ?? ''}`.toLowerCase();
  return /econnreset|etimedout|eai_again|enotfound|network|socket\s+hang\s+up|fetch\s+failed|rate\s+limit|429|502|503|504/.test(msg);
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function retryWithBackoff<T>(
  fn: (attempt: number) => Promise<T>,
  options: RetryBackoffOptions = {},
): Promise<T> {
  const maxAttempts = Math.max(1, options.maxAttempts ?? 3);
  const baseDelayMs = Math.max(10, options.baseDelayMs ?? 300);
  const maxDelayMs = Math.max(baseDelayMs, options.maxDelayMs ?? 8_000);
  const jitterRatio = Math.min(0.5, Math.max(0, options.jitterRatio ?? 0.2));
  const shouldRetry = options.shouldRetry ?? isRetryableNetworkError;
  const sleep = options.sleep ?? defaultSleep;

  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    if (options.signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    try {
      return await fn(attempt);
    } catch (error) {
      lastError = error;
      if (attempt >= maxAttempts || options.signal?.aborted || !shouldRetry(error, attempt)) {
        throw error;
      }
      const rawDelay = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1));
      const jitter = rawDelay * jitterRatio * (Math.random() * 2 - 1);
      await sleep(Math.max(0, Math.round(rawDelay + jitter)));
    }
  }
  throw lastError;
}
