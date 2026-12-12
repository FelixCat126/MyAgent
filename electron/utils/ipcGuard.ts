/**
 * Defensive IPC payload guard for Electron main-process handlers.
 * Prevents accidental oversized strings from freezing the main event loop or exhausting memory.
 */
export function assertBoundedTextPayload(value: unknown, maxBytes: number, channel: string): string {
  if (typeof value !== 'string') {
    throw new Error(`[IPC:${channel}] 文本负载必须是字符串`);
  }
  const byteLength = Buffer.byteLength(value, 'utf8');
  if (byteLength > maxBytes) {
    const limitMb = Math.round((maxBytes / (1024 * 1024)) * 10) / 10;
    throw new Error(`[IPC:${channel}] 负载体积超出上限（${limitMb} MB），已拒绝写入以保护主进程稳定性`);
  }
  return value;
}
