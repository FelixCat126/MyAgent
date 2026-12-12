import path from 'node:path';

const RESERVED_WIN_NAMES = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/**
 * Sanitizes an untrusted filename for safe local saving on macOS/Windows/Linux.
 * Prevents path traversal, strips control/null bytes, handles Windows reserved names,
 * and caps basename length while preserving the file extension.
 */
export function sanitizeExportFilename(rawName: string, fallbackBase = 'myagent-export', maxLength = 120): string {
  const baseOnly = path.basename(String(rawName ?? '').replace(/\\/g, '/'));
  const cleaned = baseOnly
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[<>:"/\\|?*]/g, '_')
    .replace(/\.{2,}/g, '.')
    .replace(/^[\s.]+|[\s.]+$/g, '');

  if (!cleaned) return fallbackBase;

  const ext = path.extname(cleaned);
  let stem = ext ? cleaned.slice(0, -ext.length) : cleaned;
  if (!stem || RESERVED_WIN_NAMES.test(stem)) {
    stem = `${fallbackBase}_${stem || 'file'}`;
  }

  const maxStemLen = Math.max(8, maxLength - ext.length);
  if (stem.length > maxStemLen) {
    stem = stem.slice(0, maxStemLen);
  }
  return `${stem}${ext}`;
}
