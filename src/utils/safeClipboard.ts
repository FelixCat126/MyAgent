/**
 * Unified desktop clipboard copy helper: prefers Electron native IPC clipboard,
 * gracefully falls back to Web Clipboard API, never throws unhandled rejections.
 */
export async function copyTextSafely(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (typeof window !== 'undefined' && typeof window.electron?.setClipboardText === 'function') {
      await window.electron.setClipboardText(text);
      return true;
    }
  } catch {
    // fall through to Web Clipboard API
  }
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.clipboard?.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // clipboard unavailable
  }
  return false;
}
