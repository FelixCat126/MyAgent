import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { app, ipcMain } from 'electron';
import { builtinRolePackManifests } from '../../src/features/rolePacks/builtins';
import { runRolePackTests } from '../../src/features/rolePacks/evaluator';
import { assertRolePackManifest } from '../../src/features/rolePacks/manifest';
import { authorizeRolePack } from '../../src/features/rolePacks/permissions';
import { checkRolePackCompatibility, compareRolePackVersions } from '../../src/features/rolePacks/semver';
import { isSubscriptionPack, packConfigurationEntitlementCode, registerPackEntitlementCodes, SUBSCRIPTION_PACK_IDS } from '../../src/features/entitlement/packPolicy';
import { assertEntitlementEnabled } from './entitlement';
import {
  ROLE_PACK_REGISTRY_VERSION,
  ROLE_PACKS_IPC_CHANNELS,
  type RolePackErrorCode,
  type RolePackInstallResponse,
  type RolePackManifest,
  type RolePackPermission,
  type RolePackRecord,
  type RolePackRollbackResponse,
  type RolePackSource,
  type RolePackTestResponse,
  type RolePackTestResult,
  type RolePackVersionRecord,
} from '../../src/features/rolePacks/types';

interface InternalVersion {
  manifest: RolePackManifest;
  source: RolePackSource;
  installedAt: number;
  grantedPermissions: RolePackPermission[];
  lastTest?: RolePackTestResult;
}

interface InternalPack {
  id: string;
  activeVersion: string;
  versions: Map<string, InternalVersion>;
  installedAt: number;
  updatedAt: number;
}

interface StoredVersion {
  version: string;
  manifest: RolePackManifest;
  installedAt: number;
  grantedPermissions: RolePackPermission[];
}

interface StoredPack {
  id: string;
  activeVersion: string;
  versions: StoredVersion[];
}

interface RolePackRegistryFile {
  version: typeof ROLE_PACK_REGISTRY_VERSION;
  packs: StoredPack[];
}

export class RolePackServiceError extends Error {
  constructor(message: string, readonly code: RolePackErrorCode) {
    super(message);
    this.name = 'RolePackServiceError';
  }
}

const packs = new Map<string, InternalPack>();
let loadedOnce = false;
let officialProvider: (() => Promise<RolePackRecord[]>) | undefined;
const LEGACY_PROFESSIONAL_PACK_IDS = new Set<string>(['researcher', 'code-reviewer', ...SUBSCRIPTION_PACK_IDS]);

/** Official signed releases remain in their immutable repository; only their active projection is exposed here. */
export function registerOfficialRolePackProvider(provider: () => Promise<RolePackRecord[]>): void {
  officialProvider = provider;
}
let queue: Promise<void> = Promise.resolve();

function serialized<T>(operation: () => Promise<T>): Promise<T> {
  const result = queue.then(operation, operation);
  queue = result.then(() => undefined, () => undefined);
  return result;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function registryPath(): string {
  return path.join(app.getPath('userData'), 'role-packs.json');
}

function activeVersion(pack: InternalPack): InternalVersion {
  const active = pack.versions.get(pack.activeVersion);
  if (!active) throw new RolePackServiceError(`角色包 ${pack.id} 的激活版本不存在`, 'ROLE_PACK_VERSION_NOT_FOUND');
  return active;
}

function sortedVersions(pack: InternalPack): InternalVersion[] {
  return [...pack.versions.values()].sort((a, b) => compareRolePackVersions(b.manifest.version, a.manifest.version));
}

function publicVersion(pack: InternalPack, version: InternalVersion): RolePackVersionRecord {
  return clone({
    version: version.manifest.version,
    manifest: version.manifest,
    source: version.source,
    installedAt: version.installedAt,
    grantedPermissions: version.grantedPermissions,
    active: pack.activeVersion === version.manifest.version,
    ...(version.lastTest ? { lastTest: version.lastTest } : {}),
  });
}

function publicPack(pack: InternalPack): RolePackRecord {
  const active = activeVersion(pack);
  return clone({
    id: pack.id,
    activeVersion: pack.activeVersion,
    manifest: active.manifest,
    source: active.source,
    versionCount: pack.versions.size,
    installedAt: pack.installedAt,
    updatedAt: pack.updatedAt,
    grantedPermissions: active.grantedPermissions,
    ...(active.lastTest ? { lastTest: active.lastTest } : {}),
  });
}

function requirePack(id: unknown): InternalPack {
  const pack = packs.get(typeof id === 'string' ? id : '');
  if (!pack) throw new RolePackServiceError(`角色包不存在：${String(id ?? '')}`, 'ROLE_PACK_NOT_FOUND');
  return pack;
}

function requireVersion(pack: InternalPack, version: unknown): InternalVersion {
  const record = pack.versions.get(typeof version === 'string' ? version : '');
  if (!record) throw new RolePackServiceError(`角色包 ${pack.id} 的版本不存在：${String(version ?? '')}`, 'ROLE_PACK_VERSION_NOT_FOUND');
  return record;
}

function addBuiltin(manifest: RolePackManifest): void {
  const existing = packs.get(manifest.id);
  const versions: InternalPack['versions'] = existing?.versions ?? new Map();
  versions.set(manifest.version, { manifest, source: 'builtin', installedAt: 0, grantedPermissions: [] });
  const activeVersion = !existing || compareRolePackVersions(manifest.version, existing.activeVersion) > 0 ? manifest.version : existing.activeVersion;
  packs.set(manifest.id, {
    id: manifest.id,
    activeVersion,
    versions,
    installedAt: existing?.installedAt ?? 0,
    updatedAt: existing?.updatedAt ?? 0,
  });
}

async function ensureLoaded(): Promise<void> {
  if (loadedOnce) return;
  for (const manifest of builtinRolePackManifests()) addBuiltin(assertRolePackManifest(manifest));
  try {
    const raw = JSON.parse(await fs.readFile(registryPath(), 'utf8')) as Partial<RolePackRegistryFile>;
    if (raw.version !== ROLE_PACK_REGISTRY_VERSION || !Array.isArray(raw.packs)) throw new Error('unsupported role pack registry');
    for (const stored of raw.packs) {
      if (!isRecord(stored) || typeof stored.id !== 'string' || !Array.isArray(stored.versions)) continue;
      const existing = packs.get(stored.id);
      const merged: InternalPack = existing ?? { id: stored.id, activeVersion: '', versions: new Map(), installedAt: Date.now(), updatedAt: Date.now() };
      for (const version of stored.versions) {
        try {
          if (!isRecord(version) || version.manifest?.id !== stored.id || version.version !== version.manifest?.version) continue;
          const manifest = assertRolePackManifest(version.manifest);
          if (merged.versions.get(manifest.version)?.source === 'builtin') continue;
          const requestedGrants = Array.isArray(version.grantedPermissions) ? version.grantedPermissions : [];
          const authorization = authorizeRolePack(manifest, { grantedPermissions: requestedGrants });
          if (!authorization.allowed || new Set(requestedGrants).size !== requestedGrants.length) continue;
          merged.versions.set(manifest.version, {
            manifest,
            source: 'installed',
            installedAt: typeof version.installedAt === 'number' && Number.isFinite(version.installedAt) ? version.installedAt : Date.now(),
            grantedPermissions: [...requestedGrants],
          });
        } catch { /* Ignore an invalid stored version without sacrificing other packs. */ }
      }
      if (!merged.versions.size) continue;
      if (typeof stored.activeVersion === 'string' && merged.versions.has(stored.activeVersion)) merged.activeVersion = stored.activeVersion;
      if (!merged.activeVersion || !merged.versions.has(merged.activeVersion)) merged.activeVersion = sortedVersions(merged)[0].manifest.version;
      const installedTimes = [...merged.versions.values()].filter((version) => version.source === 'installed').map((version) => version.installedAt);
      if (installedTimes.length) {
        merged.installedAt = Math.min(...installedTimes);
        merged.updatedAt = Math.max(...installedTimes);
      }
      packs.set(merged.id, merged);
    }
  } catch { /* First run or an unreadable registry: built-ins remain usable. */ }
  loadedOnce = true;
}

async function persist(): Promise<void> {
  const file = registryPath();
  const storedPacks: StoredPack[] = [];
  for (const pack of packs.values()) {
    const versions = sortedVersions(pack).filter((version) => version.source === 'installed').map((version) => ({
      version: version.manifest.version,
      manifest: version.manifest,
      installedAt: version.installedAt,
      grantedPermissions: version.grantedPermissions,
    }));
    const builtinDefault = pack.versions.size === 1 && sortedVersions(pack)[0].source === 'builtin' && pack.activeVersion === sortedVersions(pack)[0].manifest.version;
    if (!versions.length && builtinDefault) continue;
    storedPacks.push({ id: pack.id, activeVersion: pack.activeVersion, versions });
  }
  const document: RolePackRegistryFile = { version: ROLE_PACK_REGISTRY_VERSION, packs: storedPacks };
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(temporary, JSON.stringify(document, null, 2), { mode: 0o600 });
    await fs.rename(temporary, file);
  } finally {
    await fs.unlink(temporary).catch(() => undefined);
  }
}

function parseInstall(input: unknown): { rawManifest: unknown; activate: boolean; grantedPermissions: RolePackPermission[] } {
  let parsed = input;
  if (typeof input === 'string') {
    try { parsed = JSON.parse(input) as unknown; }
    catch { throw new RolePackServiceError('安装输入必须是有效 JSON', 'ROLE_PACK_MANIFEST_INVALID'); }
  }
  if (isRecord(parsed) && Object.prototype.hasOwnProperty.call(parsed, 'manifest')) {
    const unknown = Object.keys(parsed).filter((key) => !['manifest', 'activate', 'grantedPermissions'].includes(key));
    if (unknown.length) throw new RolePackServiceError(`安装请求含未知字段：${unknown.join(', ')}`, 'ROLE_PACK_MANIFEST_INVALID');
    if (parsed.activate !== undefined && typeof parsed.activate !== 'boolean') throw new RolePackServiceError('activate 必须是布尔值', 'ROLE_PACK_MANIFEST_INVALID');
    if (parsed.grantedPermissions !== undefined && !Array.isArray(parsed.grantedPermissions)) throw new RolePackServiceError('grantedPermissions 必须是数组', 'ROLE_PACK_MANIFEST_INVALID');
    return {
      rawManifest: parsed.manifest,
      activate: parsed.activate !== false,
      grantedPermissions: (parsed.grantedPermissions ?? []) as RolePackPermission[],
    };
  }
  return { rawManifest: parsed, activate: true, grantedPermissions: [] };
}

function sameManifest(left: RolePackManifest, right: RolePackManifest): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

export async function listRolePacks(): Promise<RolePackRecord[]> {
  return serialized(async () => {
    await ensureLoaded();
    // Retire the old manifest-only professional registrations from new-work selection without deleting their on-disk history.
    const combined = new Map([...packs.values()].filter((pack) => !LEGACY_PROFESSIONAL_PACK_IDS.has(pack.id)).map((pack) => [pack.id, publicPack(pack)]));
    if (officialProvider) {
      const officialRecords = await officialProvider();
      registerPackEntitlementCodes(officialRecords.map((record) => record.id));
      for (const record of officialRecords) combined.set(record.id, clone(record));
    }
    return [...combined.values()].sort((a, b) => a.id.localeCompare(b.id));
  });
}

export async function installRolePack(input: unknown, options: { officialSigned?: boolean; hostGranted?: boolean } = {}): Promise<RolePackRecord> {
  return serialized(async () => {
    await ensureLoaded();
    const { rawManifest, activate, grantedPermissions } = parseInstall(input);
    if (isRecord(rawManifest)) {
      const compatibility = checkRolePackCompatibility(rawManifest);
      if (!compatibility.compatible) throw new RolePackServiceError(compatibility.reason!, 'ROLE_PACK_API_INCOMPATIBLE');
    }
    let manifest: RolePackManifest;
    try { manifest = assertRolePackManifest(rawManifest); }
    catch (error) { throw new RolePackServiceError(error instanceof Error ? error.message : String(error), 'ROLE_PACK_MANIFEST_INVALID'); }
    if (isSubscriptionPack(manifest.id) && !options.officialSigned) {
      throw new RolePackServiceError('正式职业包只能通过官方签名发布链安装', 'ROLE_PACK_MANIFEST_INVALID');
    }
    if (grantedPermissions.length && !options.hostGranted) {
      throw new RolePackServiceError('权限必须由宿主单独授予，不能随安装请求自行授权', 'ROLE_PACK_PERMISSION_DENIED');
    }
    await assertEntitlementEnabled(packConfigurationEntitlementCode(manifest.id));
    if (JSON.stringify(manifest).length > 2_000_000) throw new RolePackServiceError('角色包 manifest 超过 2 MB 限制', 'ROLE_PACK_MANIFEST_INVALID');
    if (new Set(grantedPermissions).size !== grantedPermissions.length) throw new RolePackServiceError('grantedPermissions 不能重复', 'ROLE_PACK_MANIFEST_INVALID');
    const authorization = authorizeRolePack(manifest, { grantedPermissions });
    if (!authorization.allowed) throw new RolePackServiceError(authorization.message, authorization.code);

    const now = Date.now();
    const existingPack = packs.get(manifest.id);
    const existingVersion = existingPack?.versions.get(manifest.version);
    if (existingVersion) {
      if (!sameManifest(existingVersion.manifest, manifest)) throw new RolePackServiceError(`${manifest.id}@${manifest.version} 已存在，版本内容不可覆盖`, 'ROLE_PACK_VERSION_EXISTS');
      if (JSON.stringify(existingVersion.grantedPermissions) !== JSON.stringify(grantedPermissions) && grantedPermissions.length) {
        throw new RolePackServiceError('同版本权限不能通过重复安装修改', 'ROLE_PACK_VERSION_EXISTS');
      }
      if (activate && existingPack) existingPack.activeVersion = manifest.version;
      if (existingPack) existingPack.updatedAt = now;
      await persist();
      return publicPack(existingPack!);
    }

    const version: InternalVersion = { manifest, source: 'installed', installedAt: now, grantedPermissions: [...grantedPermissions] };
    if (existingPack) {
      existingPack.versions.set(manifest.version, version);
      if (activate) existingPack.activeVersion = manifest.version;
      existingPack.updatedAt = now;
      await persist();
      return publicPack(existingPack);
    }
    const pack: InternalPack = {
      id: manifest.id,
      activeVersion: manifest.version,
      versions: new Map([[manifest.version, version]]),
      installedAt: now,
      updatedAt: now,
    };
    packs.set(pack.id, pack);
    await persist();
    return publicPack(pack);
  });
}

export async function listRolePackVersions(id: string): Promise<RolePackVersionRecord[]> {
  return serialized(async () => {
    await ensureLoaded();
    const pack = requirePack(id);
    return sortedVersions(pack).map((version) => publicVersion(pack, version));
  });
}

export async function testRolePack(id: string, version?: string): Promise<RolePackTestResult> {
  await assertEntitlementEnabled(packConfigurationEntitlementCode(id));
  return serialized(async () => {
    await ensureLoaded();
    if (officialProvider) {
      const official = (await officialProvider()).find((record) => record.id === id && (!version || record.activeVersion === version));
      if (official) return clone(runRolePackTests(official.manifest));
    }
    const pack = requirePack(id);
    const selected = version ? requireVersion(pack, version) : activeVersion(pack);
    // Eval checks are pure data transformations. They receive no host tools or permissions.
    const result = runRolePackTests(selected.manifest);
    selected.lastTest = result;
    pack.updatedAt = Date.now();
    return clone(result);
  });
}

export async function rollbackRolePack(id: string, version: string): Promise<RolePackRecord> {
  await assertEntitlementEnabled(packConfigurationEntitlementCode(id));
  return serialized(async () => {
    await ensureLoaded();
    const pack = requirePack(id);
    requireVersion(pack, version);
    // Rollback deliberately changes only activation, never manifest content or retained versions.
    pack.activeVersion = version;
    pack.updatedAt = Date.now();
    await persist();
    return publicPack(pack);
  });
}

function failure(error: unknown): { ok: false; error: string; code?: RolePackErrorCode } {
  return {
    ok: false,
    error: error instanceof Error ? error.message : String(error),
    ...(error instanceof RolePackServiceError ? { code: error.code } : {}),
  };
}

ipcMain.handle(ROLE_PACKS_IPC_CHANNELS.list, async (): Promise<RolePackRecord[]> => listRolePacks());
ipcMain.handle(ROLE_PACKS_IPC_CHANNELS.install, async (_event, input: unknown): Promise<RolePackInstallResponse> => {
  try { return { ok: true, pack: await installRolePack(input) }; } catch (error) { return failure(error); }
});
ipcMain.handle(ROLE_PACKS_IPC_CHANNELS.listVersions, async (_event, arg: { id: string }): Promise<RolePackVersionRecord[]> => listRolePackVersions(arg?.id));
ipcMain.handle(ROLE_PACKS_IPC_CHANNELS.test, async (_event, arg: { id: string; version?: string }): Promise<RolePackTestResponse> => {
  try { return { ok: true, result: await testRolePack(arg?.id, arg?.version) }; } catch (error) { return failure(error); }
});
ipcMain.handle(ROLE_PACKS_IPC_CHANNELS.rollback, async (_event, arg: { id: string; version: string }): Promise<RolePackRollbackResponse> => {
  try { return { ok: true, pack: await rollbackRolePack(arg?.id, arg?.version) }; } catch (error) { return failure(error); }
});
