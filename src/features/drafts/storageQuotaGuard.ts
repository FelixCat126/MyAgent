const DEFAULT_SOFT_QUOTA_BYTES = 4 * 1024 * 1024; // 4 MiB conservative threshold for 5 MiB browser localStorage

export interface StorageUsageSnapshot {
  totalBytes: number;
  keyCount: number;
  nearQuota: boolean;
  utilizationPct: number;
}

export function estimateLocalStorageUsage(softQuotaBytes = DEFAULT_SOFT_QUOTA_BYTES): StorageUsageSnapshot {
  try {
    const ls = globalThis.localStorage;
    if (!ls) return { totalBytes: 0, keyCount: 0, nearQuota: false, utilizationPct: 0 };
    let totalBytes = 0;
    for (let i = 0; i < ls.length; i += 1) {
      const k = ls.key(i);
      if (!k) continue;
      const v = ls.getItem(k) ?? '';
      // UTF-16 code units in Web Storage ≈ 2 bytes per char
      totalBytes += (k.length + v.length) * 2;
    }
    const utilizationPct = Math.round((totalBytes / Math.max(1, softQuotaBytes)) * 1000) / 10;
    return {
      totalBytes,
      keyCount: ls.length,
      nearQuota: totalBytes >= softQuotaBytes * 0.8,
      utilizationPct,
    };
  } catch {
    return { totalBytes: 0, keyCount: 0, nearQuota: false, utilizationPct: 0 };
  }
}

/**
 * Safely prunes non-essential cache keys (prefixed with `myagent:cache:` or `myagent:session-drafts:`)
 * when storage approaches quota, without touching user settings or credentials.
 */
export function pruneSafeCacheKeysIfNearQuota(softQuotaBytes = DEFAULT_SOFT_QUOTA_BYTES): string[] {
  const removed: string[] = [];
  const snap = estimateLocalStorageUsage(softQuotaBytes);
  if (!snap.nearQuota) return removed;
  try {
    const ls = globalThis.localStorage;
    if (!ls) return removed;
    const keys: string[] = [];
    for (let i = 0; i < ls.length; i += 1) {
      const k = ls.key(i);
      if (k && (k.startsWith('myagent:cache:') || k.startsWith('myagent:session-drafts:'))) {
        keys.push(k);
      }
    }
    for (const k of keys) {
      ls.removeItem(k);
      removed.push(k);
      if (!estimateLocalStorageUsage(softQuotaBytes).nearQuota) break;
    }
  } catch {
    // ignore
  }
  return removed;
}
