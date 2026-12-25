import { app, ipcMain } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import { LegalPackUpdateService } from '../../src/features/legalPackUpdates/service';
import { legalPackResourcePath } from '../../src/features/legalPackUpdates/resource';
import { installRolePack, listRolePacks } from './rolePacks';
import { assertEntitlementEnabled } from './entitlement';

let service: LegalPackUpdateService | undefined;

function updateRoot(): string {
  return path.join(app.getPath('userData'), 'MyAgent', 'LegalPackUpdates');
}

async function getService(): Promise<LegalPackUpdateService> {
  if (service) return service;
  let publicKey = process.env.MYAGENT_LEGAL_PACK_PUBLIC_KEY || process.env.MYAGENT_ENTITLEMENT_PUBLIC_KEY || '';
  const publicKeyPath = process.env.MYAGENT_LEGAL_PACK_PUBLIC_KEY_PATH || process.env.MYAGENT_ENTITLEMENT_PUBLIC_KEY_PATH;
  if (publicKeyPath) publicKey = await fs.readFile(publicKeyPath, 'utf8');
  if (!publicKey.trim()) throw new Error('静默更新未配置律师包签名公钥');
  service = new LegalPackUpdateService({
    root: updateRoot(),
    publicKey: publicKey.replace(/\\n/g, '\n'),
    keyId: process.env.MYAGENT_ENTITLEMENT_KEY_ID || 'myagent-license-2026',
    currentVersion: async () => (await listRolePacks()).find((pack) => pack.id === 'lawyer-cn')?.activeVersion ?? '0.0.0',
    installManifest: async (manifest, activate) => installRolePack({ manifest, activate, grantedPermissions: [] }, { officialSigned: true }),
  });
  return service;
}

export async function legalPackResource(relative: string): Promise<string | undefined> {
  return legalPackResourcePath(updateRoot(), relative);
}

/**
 * @deprecated Legacy single-pack (lawyer-cn) silent updater.
 * New online upgrades and micro-rulepack hot updates must use PackPortalManager + rulepackOverlayIpc.
 */
export async function checkForLegalPackUpdates(): Promise<{ ok: boolean; version?: string; updated: boolean; message: string }> {
  try {
    const url = process.env.MYAGENT_LEGAL_PACK_UPDATE_URL;
    if (!url) return { ok: true, updated: false, message: '未配置静默更新地址，继续使用当前律师包' };
    await assertEntitlementEnabled('legal.pro');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    try {
      const response = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
      const text = await response.text();
      if (text.length > 4_000_000) throw new Error('律师包更新描述超过 4 MB');
      if (!response.ok) throw new Error(`律师包更新服务返回 HTTP ${response.status}`);
      const result = await (await getService()).apply(JSON.parse(text));
      return { ok: true, updated: result.updated, version: result.version, message: result.updated ? `律师包已静默更新到 ${result.version}` : `当前已是最新版本 ${result.version}` };
    } finally { clearTimeout(timer); }
  } catch (error) { return { ok: false, updated: false, message: error instanceof Error ? error.message : String(error) }; }
}

export function scheduleLegalPackUpdates(): void {
  if (!process.env.MYAGENT_LEGAL_PACK_UPDATE_URL) return;
  const timer = setTimeout(() => { void checkForLegalPackUpdates(); }, 3000);
  timer.unref();
}

ipcMain.handle('legal-pack:update', async () => checkForLegalPackUpdates());
