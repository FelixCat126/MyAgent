/**
 * Persistent Matter/session-scoped lineage tracker for multi-turn iterative
 * QuickJS runs (`run #1 -> run #2 -> ...`), linking parentTaskId, revision,
 * active rulepack overlay version, and previousFingerprint. Persists across app
 * restarts via trusted Electron IPC when available, with pure in-memory fallback
 * for headless unit tests.
 */

export interface PackLineageRecord {
  scopeKey: string;
  packId: string;
  revision: number;
  taskId: string;
  executionId: string;
  fingerprint?: string;
  parentTaskId?: string;
  previousFingerprint?: string;
  overlayPolicyVersion?: string;
  updatedAt: number;
}

const lineageMap = new Map<string, PackLineageRecord>();
const hydratedScopes = new Set<string>();

function mapKey(scopeKey: string, packId: string): string {
  return `${scopeKey}::${packId}`;
}

export async function hydratePackLineage(scopeKey: string): Promise<PackLineageRecord[]> {
  if (typeof window === 'undefined' || !window.electron?.packLineageList) {
    return listPackLineageForScope(scopeKey);
  }
  try {
    const records = await window.electron.packLineageList(scopeKey);
    hydratedScopes.add(scopeKey);
    for (const rec of records) {
      const k = mapKey(rec.scopeKey, rec.packId);
      const existing = lineageMap.get(k);
      if (!existing || rec.updatedAt >= existing.updatedAt) {
        lineageMap.set(k, rec);
      }
    }
    return listPackLineageForScope(scopeKey);
  } catch {
    return listPackLineageForScope(scopeKey);
  }
}

export function getPackLineage(scopeKey: string, packId: string): PackLineageRecord | undefined {
  return lineageMap.get(mapKey(scopeKey, packId));
}

export function recordPackLineage(opts: {
  scopeKey: string;
  packId: string;
  taskId: string;
  executionId: string;
  fingerprint?: string;
  overlayPolicyVersion?: string;
  nowMs?: number;
}): PackLineageRecord {
  const key = mapKey(opts.scopeKey, opts.packId);
  const previous = lineageMap.get(key);
  const next: PackLineageRecord = {
    scopeKey: opts.scopeKey,
    packId: opts.packId,
    revision: previous ? previous.revision + 1 : 1,
    taskId: opts.taskId,
    executionId: opts.executionId,
    ...(opts.fingerprint ? { fingerprint: opts.fingerprint } : {}),
    ...(previous ? { parentTaskId: previous.taskId } : {}),
    ...(previous?.fingerprint ? { previousFingerprint: previous.fingerprint } : {}),
    ...(opts.overlayPolicyVersion ? { overlayPolicyVersion: opts.overlayPolicyVersion } : {}),
    updatedAt: opts.nowMs ?? Date.now(),
  };
  lineageMap.set(key, next);
  if (typeof window !== 'undefined' && window.electron?.packLineageRecord) {
    void window.electron.packLineageRecord(next).catch(() => undefined);
  }
  return next;
}

export function listPackLineageForScope(scopeKey: string): PackLineageRecord[] {
  const prefix = `${scopeKey}::`;
  const out: PackLineageRecord[] = [];
  for (const [k, rec] of lineageMap.entries()) {
    if (k.startsWith(prefix)) out.push(rec);
  }
  return out.sort((a, b) => b.updatedAt - a.updatedAt);
}

export function clearPackLineageForTests(): void {
  lineageMap.clear();
  hydratedScopes.clear();
}
