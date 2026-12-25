import { app, ipcMain } from 'electron';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

export interface PersistedPackLineageRecord {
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

const MAX_LINEAGE_RECORDS = 200;

function lineageFilePath(): string {
  return path.join(app.getPath('userData'), 'pack-lineage.json');
}

async function readAllLineage(): Promise<PersistedPackLineageRecord[]> {
  try {
    const raw = await fs.readFile(lineageFilePath(), 'utf8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is PersistedPackLineageRecord =>
      Boolean(item && typeof item === 'object' && typeof item.scopeKey === 'string' && typeof item.packId === 'string' && typeof item.taskId === 'string'),
    );
  } catch {
    return [];
  }
}

async function writeAllLineage(records: PersistedPackLineageRecord[]): Promise<void> {
  const filePath = lineageFilePath();
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const trimmed = records
    .slice()
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_LINEAGE_RECORDS);
  const tmpPath = `${filePath}.${randomUUID().slice(0, 8)}.tmp`;
  await fs.writeFile(tmpPath, `${JSON.stringify(trimmed, null, 2)}\n`, 'utf8');
  await fs.rename(tmpPath, filePath);
}

export async function listPersistedPackLineage(scopeKey?: string): Promise<PersistedPackLineageRecord[]> {
  const all = await readAllLineage();
  const filtered = scopeKey ? all.filter((r) => r.scopeKey === scopeKey) : all;
  return filtered.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function upsertPersistedPackLineage(record: PersistedPackLineageRecord): Promise<PersistedPackLineageRecord> {
  const all = await readAllLineage();
  const next = all.filter((item) => !(item.scopeKey === record.scopeKey && item.packId === record.packId && item.revision === record.revision));
  next.unshift(record);
  await writeAllLineage(next);
  return record;
}

export function registerPackLineageIpc(): void {
  ipcMain.handle('pack-lineage:list', async (_e, scopeKey?: string) =>
    listPersistedPackLineage(typeof scopeKey === 'string' && scopeKey.trim() ? scopeKey.trim() : undefined),
  );
  ipcMain.handle('pack-lineage:record', async (_e, record: PersistedPackLineageRecord) => {
    if (!record || typeof record.scopeKey !== 'string' || typeof record.packId !== 'string' || typeof record.taskId !== 'string') {
      return { ok: false, error: '无效的职业包血缘记录' };
    }
    await upsertPersistedPackLineage(record);
    return { ok: true };
  });
}
