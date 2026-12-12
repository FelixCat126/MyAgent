import fs from 'node:fs';
import path from 'node:path';

const TEMP_SUFFIXES = ['.pending', '.recovering', '.tmp'];

/**
 * Cleans up orphaned atomic-write temp files left behind after an abrupt power loss or process kill.
 * Only deletes files older than `minAgeMs` (default 5 minutes) to avoid racing active writes.
 */
export function cleanupOrphanedTempFilesSync(dir: string, options: { minAgeMs?: number; nowMs?: number } = {}): string[] {
  const removed: string[] = [];
  if (!dir || !fs.existsSync(dir)) return removed;
  const minAgeMs = options.minAgeMs ?? 5 * 60 * 1000;
  const nowMs = options.nowMs ?? Date.now();
  try {
    for (const name of fs.readdirSync(dir)) {
      if (!TEMP_SUFFIXES.some((s) => name.endsWith(s))) continue;
      const full = path.join(dir, name);
      try {
        const stat = fs.statSync(full);
        if (stat.isFile() && nowMs - stat.mtimeMs >= minAgeMs) {
          fs.unlinkSync(full);
          removed.push(name);
        }
      } catch {
        // Ignore single-file race
      }
    }
  } catch {
    // Ignore unreadable directory
  }
  return removed;
}
