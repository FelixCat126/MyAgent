import { app, ipcMain } from 'electron';
import { constants } from 'node:fs';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { loadProfessionalPackKeyring } from '../pack-service/localKeyring';
import {
  ALLOWED_OVERLAY_RULESETS,
  MAX_RULEPACK_OVERLAY_BYTES,
  isOverlayEffectiveAt,
  verifySignedRulepackOverlay,
  type SignedRulepackOverlayEnvelope,
} from '../packs/rulepackOverlay';

export interface RulepackOverlaySummary {
  packId: string;
  ruleSetId: string;
  policyVersion: string;
  effectiveFrom: string;
  effectiveTo?: string;
  payloadSha256: string;
  keyId: string;
  verified: boolean;
  activeNow: boolean;
}

export interface VerifiedActiveOverlay {
  ruleSetId: string;
  policyVersion: string;
  effectiveFrom: string;
  effectiveTo?: string;
  payloadSha256: string;
  payload: Record<string, unknown>;
}

const SAFE_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;

function overlayDir(): string {
  return path.join(app.getPath('userData'), 'rulepack-overlays');
}

function safeFileName(packId: string, ruleSetId: string): string {
  return `${packId}__${ruleSetId}.json`;
}

async function readRegularFileLimited(filePath: string, maxBytes: number): Promise<string | null> {
  let handle: Awaited<ReturnType<typeof fs.open>>;
  try {
    handle = await fs.open(filePath, constants.O_RDONLY | constants.O_NOFOLLOW);
  } catch {
    return null;
  }
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size === 0 || stat.size > maxBytes) return null;
    const buf = Buffer.alloc(maxBytes + 1);
    let offset = 0;
    while (offset < buf.length) {
      const { bytesRead } = await handle.read(buf, offset, buf.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    if (offset > maxBytes) return null;
    return buf.subarray(0, offset).toString('utf8');
  } finally {
    await handle.close();
  }
}

async function writeAtomicJson(targetPath: string, data: unknown): Promise<void> {
  const dir = path.dirname(targetPath);
  await fs.mkdir(dir, { recursive: true });
  const tmpPath = `${targetPath}.${randomUUID().slice(0, 8)}.tmp`;
  await fs.writeFile(tmpPath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  await fs.rename(tmpPath, targetPath);
}

export async function listRulepackOverlays(nowMs: number = Date.now()): Promise<RulepackOverlaySummary[]> {
  const dir = overlayDir();
  let keyring: Awaited<ReturnType<typeof loadProfessionalPackKeyring>> | null = null;
  try { keyring = await loadProfessionalPackKeyring(app.getAppPath()); } catch { keyring = null; }
  try {
    const names = await fs.readdir(dir);
    const out: RulepackOverlaySummary[] = [];
    for (const name of names) {
      if (!name.endsWith('.json')) continue;
      const text = await readRegularFileLimited(path.join(dir, name), MAX_RULEPACK_OVERLAY_BYTES * 2);
      if (!text) continue;
      try {
        const env = JSON.parse(text) as SignedRulepackOverlayEnvelope;
        const verified = keyring ? verifySignedRulepackOverlay(env, keyring).ok : false;
        out.push({
          packId: env.packId,
          ruleSetId: env.ruleSetId,
          policyVersion: env.policyVersion,
          effectiveFrom: env.effectiveFrom,
          ...(env.effectiveTo ? { effectiveTo: env.effectiveTo } : {}),
          payloadSha256: env.payloadSha256,
          keyId: env.keyId,
          verified,
          activeNow: verified && isOverlayEffectiveAt(env, nowMs),
        });
      } catch { /* skip corrupt entry */ }
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * Defense-in-depth loader invoked solely by the trusted Electron main process
 * before executing a QuickJS pack. Re-verifies Ed25519 signature and effective
 * date window from disk so tampered/expired overlays are never injected.
 */
export async function loadEffectiveRulepackOverlay(
  packId: string,
  nowMs: number = Date.now(),
): Promise<VerifiedActiveOverlay | null> {
  const ruleSetId = ALLOWED_OVERLAY_RULESETS.get(packId);
  if (!ruleSetId) return null;
  const text = await readRegularFileLimited(
    path.join(overlayDir(), safeFileName(packId, ruleSetId)),
    MAX_RULEPACK_OVERLAY_BYTES * 2,
  );
  if (!text) return null;
  try {
    const env = JSON.parse(text) as SignedRulepackOverlayEnvelope;
    if (env.packId !== packId || env.ruleSetId !== ruleSetId) return null;
    const keyring = await loadProfessionalPackKeyring(app.getAppPath());
    const verified = verifySignedRulepackOverlay(env, keyring);
    if (!verified.ok || !isOverlayEffectiveAt(env, nowMs)) return null;
    return {
      ruleSetId: env.ruleSetId,
      policyVersion: env.policyVersion,
      effectiveFrom: env.effectiveFrom,
      ...(env.effectiveTo ? { effectiveTo: env.effectiveTo } : {}),
      payloadSha256: verified.payloadSha256,
      payload: env.payload,
    };
  } catch {
    return null;
  }
}

export async function importRulepackOverlay(envelope: SignedRulepackOverlayEnvelope): Promise<
  { ok: true; ruleSetId: string; policyVersion: string; payloadSha256: string } | { ok: false; error: string }
> {
  if (!envelope || !SAFE_ID_RE.test(envelope.packId ?? '') || !SAFE_ID_RE.test(envelope.ruleSetId ?? '')) {
    return { ok: false, error: '微规则包 packId 或 ruleSetId 格式无效' };
  }
  const serialized = JSON.stringify(envelope);
  if (Buffer.byteLength(serialized, 'utf8') > MAX_RULEPACK_OVERLAY_BYTES * 2) {
    return { ok: false, error: '微规则包文件超过安全大小上限' };
  }
  const keyring = await loadProfessionalPackKeyring(app.getAppPath());
  const verified = verifySignedRulepackOverlay(envelope, keyring);
  if (!verified.ok) return verified;
  await writeAtomicJson(path.join(overlayDir(), safeFileName(envelope.packId, envelope.ruleSetId)), envelope);
  return {
    ok: true,
    ruleSetId: envelope.ruleSetId,
    policyVersion: envelope.policyVersion,
    payloadSha256: verified.payloadSha256,
  };
}

export async function removeRulepackOverlay(packId: string, ruleSetId: string): Promise<{ ok: boolean; error?: string }> {
  if (!SAFE_ID_RE.test(packId) || !SAFE_ID_RE.test(ruleSetId)) {
    return { ok: false, error: 'packId 或 ruleSetId 格式无效' };
  }
  const expected = ALLOWED_OVERLAY_RULESETS.get(packId);
  if (!expected || expected !== ruleSetId) {
    return { ok: false, error: '不支持移除未知规则集' };
  }
  try {
    await fs.unlink(path.join(overlayDir(), safeFileName(packId, ruleSetId)));
    return { ok: true };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { ok: true };
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

export function registerRulepackOverlayIpc(): void {
  ipcMain.handle('rulepack-overlays:list', async () => listRulepackOverlays());
  ipcMain.handle('rulepack-overlays:import', async (_e, env: SignedRulepackOverlayEnvelope) => importRulepackOverlay(env));
  ipcMain.handle('rulepack-overlays:remove', async (_e, arg: { packId: string; ruleSetId: string }) =>
    removeRulepackOverlay(String(arg?.packId ?? ''), String(arg?.ruleSetId ?? '')),
  );
}
