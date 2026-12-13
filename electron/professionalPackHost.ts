import { app, BrowserWindow, dialog } from 'electron';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { PROFESSIONAL_PACK_IPC_CHANNELS } from '../src/features/packs/api';
import { registerPackEntitlementCodes, SUBSCRIPTION_PACK_IDS } from '../src/features/entitlement/packPolicy';
import { compareRolePackVersions } from '../src/features/rolePacks/semver';
import type { PackCatalogResponse, ProfessionalPackBundleManifest } from '../src/features/packs/types';
import { assertEntitlementEnabled, entitlementDeviceId, entitlementLicenseId } from './ipc/entitlement';
import { ProfessionalPackRepository } from './packs';
import { professionalPackReleaseDigest } from './packs/signature';
import { PackPortalManager, readPortalBundle } from './pack-portal';
import { CapabilityBroker, HostCapabilityRegistry, mergeCapabilityGrants } from './pack-host';
import { BrokeredPackCapabilityAdapter, PACK_CAPABILITY_ADAPTER_IDS, registerPackCapabilityAdapters } from './pack-capability-adapters';
import { LEGAL_PACK_CAPABILITY_ADAPTER_IDS, registerLegalPackCapabilityAdapters } from './pack-capability-adapters/legal';
import {
  createProfessionalPackEntitlementChecker,
  FileCapabilityGrantStore,
  ProfessionalPackSourceService,
  ProfessionalPackWorkbookDiscoveryService,
  ProfessionalPackDraftService,
  ProfessionalPackTaskService,
  registerProfessionalPackTaskService,
} from './pack-service';
import { ProfessionalPackCatalogService } from './pack-service/catalogService';
import { ProfessionalPackLocalImportService } from './pack-service/localImport';
import { getCachedPackFeedUrl, readPackFeedUrl, savePackFeedUrl } from './pack-service/feedConfig';
import { loadProfessionalPackKeyring } from './pack-service/localKeyring';
import { registerProfessionalPacksIpc } from './ipc/professionalPacks';
import { registerOfficialRolePackProvider } from './ipc/rolePacks';
import { getRuntimeLedger, notifyRuntimeChanged, registerRuntimeTaskCanceller, registerRuntimeTaskExecutor } from './workbench-runtime';

let hostPromise: Promise<void> | undefined;
let portalManager: PackPortalManager | undefined;
let autoUpdateStarted = false;

function packsRoot(): string { return path.join(app.getPath('userData'), 'MyAgent', 'Packs'); }
function outputRootFor(packId: string, releaseDigest: string): string {
  const documents = fsSync.realpathSync(app.getPath('documents'));
  return path.join(documents, 'MyAgent', 'ProfessionalPacks', packId, releaseDigest);
}

function downloadHosts(): string[] {
  const hosts = (process.env.MYAGENT_PACK_DOWNLOAD_HOSTS ?? '').split(',').map((host) => host.trim()).filter(Boolean);
  if (process.env.MYAGENT_ENTITLEMENT_SERVICE_URL) hosts.push(new URL(process.env.MYAGENT_ENTITLEMENT_SERVICE_URL).hostname);
  const feedUrl = getCachedPackFeedUrl();
  if (feedUrl) hosts.push(new URL(feedUrl).hostname);
  return [...new Set(hosts)];
}

function dynamicPackFeedReaders(): Pick<ConstructorParameters<typeof PackPortalManager>[0], 'catalogReader' | 'ticketReader'> {
  return {
    catalogReader: async () => {
      const baseUrl = await readPackFeedUrl();
      if (!baseUrl) return { generatedAt: new Date().toISOString(), packs: [], source: 'local' };
      const response = await fetch(`${baseUrl}/catalog.json`);
      if (!response.ok) throw new Error(`职业包在线目录请求失败（HTTP ${response.status}）`);
      const parsed = await response.json() as PackCatalogResponse;
      return { ...parsed, source: 'remote' };
    },
    ticketReader: async (packId, releaseId) => {
      const baseUrl = await readPackFeedUrl();
      if (!baseUrl) throw new Error('尚未配置职业包在线更新源地址');
      const response = await fetch(`${baseUrl}/catalog.json`);
      if (!response.ok) throw new Error(`职业包在线目录请求失败（HTTP ${response.status}）`);
      const catalog = await response.json() as PackCatalogResponse;
      const item = catalog.packs.find((entry) => entry.packId === packId);
      if (!item || (releaseId && item.latest.releaseId !== releaseId)) {
        throw new Error(`在线目录中未找到 ${packId} (${releaseId})`);
      }
      return {
        packId,
        releaseId: item.latest.releaseId,
        version: item.latest.version,
        downloadUrl: `${baseUrl}/${packId}/${item.latest.version}.myagentpack`,
        archiveSha256: item.archiveSha256,
        archiveBytes: item.archiveBytes,
        expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
      };
    },
  };
}

function notifyPackChanged(): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(PROFESSIONAL_PACK_IPC_CHANNELS.changed);
  }
}

function bundledPacksDirectory(): string | undefined {
  const candidates = [
    ...(process.resourcesPath ? [path.join(process.resourcesPath, 'bundled-packs')] : []),
    path.join(app.getAppPath(), 'resources', 'bundled-packs'),
  ];
  return candidates.find((dir) => fsSync.existsSync(dir));
}

const RETIRED_OFFICIAL_PACK_IDS = [
  'audit-assurance-cn',
  'bid-cn',
  'compliance-cn',
  'construction-cost-cn',
  'customs-trade-cn',
  'forensic-accounting-cn',
  'hr-payroll-cn',
  'insurance-claims-cn',
  'tax-cn',
] as const;

export async function seedBundledProfessionalPacks(
  repository: ProfessionalPackRepository,
  bundledDir = bundledPacksDirectory(),
): Promise<string[]> {
  for (const retiredId of RETIRED_OFFICIAL_PACK_IDS) {
    await fs.rm(path.join(repository.root, retiredId), { recursive: true, force: true }).catch(() => undefined);
  }
  if (!bundledDir) return [];
  let entries: string[];
  try {
    entries = (await fs.readdir(bundledDir)).filter((name) => name.endsWith('.myagentpack')).sort();
  } catch {
    return [];
  }
  const seeded: string[] = [];
  for (const fileName of entries) {
    try {
      const bytes = await fs.readFile(path.join(bundledDir, fileName));
      const { envelope, archive } = readPortalBundle(bytes);
      const manifest = (envelope as { manifest?: ProfessionalPackBundleManifest } | null)?.manifest;
      if (!manifest?.packId || !manifest.version) continue;
      const packId = manifest.packId;
      const digest = professionalPackReleaseDigest(manifest);
      const current = await repository.getState(packId);
      let activeHealthy = Boolean(current.active);
      if (current.active) {
        try {
          await repository.readActive(packId);
        } catch {
          activeHealthy = false;
        }
      }
      const needsInstall = !current.active || !activeHealthy || (!current.pinned && (
        compareRolePackVersions(manifest.version, current.active.version) > 0
        || (manifest.version === current.active.version && current.active.releaseDigest !== digest)
      ));
      if (needsInstall) {
        const previousVersion = current.active?.version ?? 'none';
        await repository.install(envelope, archive, !activeHealthy ? { ignorePin: true, allowDowngrade: true } : undefined);
        console.info(`[ProfessionalPacks] Seeded ${packId}: ${previousVersion} -> ${manifest.version}`);
      }
      await repository.pruneInactiveUnverifiableReleases(packId);
      seeded.push(packId);
    } catch (error) {
      console.error(`[ProfessionalPacks] Failed to seed bundled pack ${fileName}:`, error);
    }
  }
  if (seeded.length) registerPackEntitlementCodes(seeded);
  return seeded;
}

async function readBundledCatalog(bundledDir = bundledPacksDirectory()): Promise<PackCatalogResponse | undefined> {
  if (!bundledDir) return undefined;
  try {
    const parsed = JSON.parse(await fs.readFile(path.join(bundledDir, 'catalog.json'), 'utf8')) as PackCatalogResponse;
    if (parsed && Array.isArray(parsed.packs)) return { ...parsed, source: 'local' };
  } catch {
    return undefined;
  }
  return undefined;
}

/** Explicit composition root for signed packs; no pack engine or UI is imported by the application bundle. */
export async function bootstrapProfessionalPackHost(): Promise<void> {
  if (hostPromise) return hostPromise;
  hostPromise = (async () => {
    const keyring = await loadProfessionalPackKeyring(app.getAppPath());
    const validationOptions = {
      hostVersion: app.getVersion(), hostApiVersion: '1.0.0', allowedCapabilityIds: [...PACK_CAPABILITY_ADAPTER_IDS, ...LEGAL_PACK_CAPABILITY_ADAPTER_IDS],
    };
    const repository = new ProfessionalPackRepository({
      root: packsRoot(), keyring, ...validationOptions,
    });
    await seedBundledProfessionalPacks(repository);
    await readPackFeedUrl();
    const portal = new PackPortalManager({
      repository, hostVersion: app.getVersion(), hostApiVersion: '1.0.0', allowedDownloadHosts: downloadHosts,
      licenseId: entitlementLicenseId, deviceId: entitlementDeviceId,
      ...(process.env.MYAGENT_ENTITLEMENT_SERVICE_URL ? {} : dynamicPackFeedReaders()),
    });
    portalManager = portal;
    const allowedOfficialPackIds = new Set<string>(SUBSCRIPTION_PACK_IDS);
    registerOfficialRolePackProvider(async () => {
      const states = await repository.listStates();
      const records = await Promise.all(states.filter((state) => allowedOfficialPackIds.has(state.packId) && state.active && state.status !== 'revoked' && state.status !== 'disabled').map(async (state) => {
        try {
          const active = await repository.readActive(state.packId);
          if (!active) return undefined;
          const versions = await repository.listReleases(state.packId).catch(() => [active]);
          return {
            id: state.packId, activeVersion: active.manifest.version, manifest: active.manifest.rolePack,
            source: 'official' as const, versionCount: Math.max(1, versions.length), installedAt: state.updatedAt,
            updatedAt: state.updatedAt, grantedPermissions: [],
          };
        } catch (error) {
          console.error(`[ProfessionalPacks] Skipping unreadable official pack ${state.packId}:`, error);
          return undefined;
        }
      }));
      return records.filter((record) => record !== undefined);
    });
    const catalog = new ProfessionalPackCatalogService(repository, {
      catalog: async () => {
        const result = await portal.catalog();
        if (result.source === 'local' && result.packs.length === 0) {
          const bundled = await readBundledCatalog();
          if (bundled) {
            registerPackEntitlementCodes(bundled.packs.map((item) => item.packId));
            return bundled;
          }
        }
        registerPackEntitlementCodes(result.packs.map((item) => item.packId));
        return result;
      },
      install: (packId, releaseId) => portal.install(packId, releaseId),
      update: (packId, releaseId) => portal.update(packId, releaseId),
      approveExpandedUpdate: (packId, releaseId) => portal.approveExpandedUpdate(packId, releaseId),
    });
    const grants = new FileCapabilityGrantStore(path.join(packsRoot(), 'capability-grants.json'));
    const registry = new HostCapabilityRegistry();
    const readReleaseFile = async (origin: Parameters<typeof repository.readInstalledRelease>[0], resourcePath: string): Promise<Uint8Array> => {
      const release = await repository.readInstalledRelease(origin);
      const file = release?.files.find((candidate) => candidate.path === resourcePath);
      if (!file) throw new Error(`职业包 ${origin.packId}@${origin.version} 缺少已验证资源 ${resourcePath}`);
      return file.data;
    };
    registerPackCapabilityAdapters(registry, {
      readReleaseFile,
      getSourceGrant: async (origin, capabilityId, grantIds) => {
        const selected = (await grants.list()).filter((grant) => grant.packId === origin.packId
          && grant.releaseDigest === origin.releaseDigest && grant.capabilityId === capabilityId
          && grant.sourcePaths && (!grantIds || grantIds.includes(grant.id)));
        if (grantIds?.length && !selected.length) return undefined;
        return selected.length ? mergeCapabilityGrants(selected) : undefined;
      },
    });
    registerLegalPackCapabilityAdapters(registry, { readReleaseFile });
    const entitlement = createProfessionalPackEntitlementChecker(assertEntitlementEnabled);
    const broker = new CapabilityBroker({
      registry, grants,
      checkPackEntitlement: async (packId) => { try { await entitlement(packId); return true; } catch { return false; } },
      getActiveRelease: async (packId) => {
        const active = await repository.readUsableActive(packId);
        if (!active) return undefined;
        const grantsForRelease = (await grants.list()).filter((grant) => grant.packId === packId && grant.releaseDigest === active.origin.releaseDigest);
        const permissions = new Set(grantsForRelease.map((grant) => registry.list().find((capability) => capability.capabilityId === grant.capabilityId)?.permission).filter((permission) => permission !== undefined));
        return { releaseDigest: active.origin.releaseDigest, declaredPermissions: active.manifest.rolePack.permissions, grantedPermissions: [...permissions] };
      },
      getRelease: async (origin) => {
        const installed = await repository.readInstalledRelease(origin);
        if (!installed) return undefined;
        const grantsForRelease = (await grants.list()).filter((grant) => grant.packId === origin.packId && grant.releaseDigest === origin.releaseDigest);
        const permissions = new Set(grantsForRelease.map((grant) => registry.list().find((capability) => capability.capabilityId === grant.capabilityId)?.permission).filter((permission) => permission !== undefined));
        return { releaseDigest: installed.origin.releaseDigest, declaredPermissions: installed.manifest.rolePack.permissions, grantedPermissions: [...permissions] };
      },
    });
    const tasks = new ProfessionalPackTaskService({
      ledger: await getRuntimeLedger(), repository, checkEntitlement: entitlement,
      capabilityBroker: new BrokeredPackCapabilityAdapter(broker), capabilityGrants: grants,
      prepareHostGrants: async (origin) => {
        const installed = await repository.readInstalledRelease(origin);
        if (!installed) throw new Error('任务固定的职业包版本不再可用，不能继承宿主授权');
        await fs.mkdir(outputRootFor(origin.packId, origin.releaseDigest), { recursive: true, mode: 0o700 });
        for (const capability of installed.manifest.capabilities) {
          if (!['files.write', 'documents.write', 'network.read', 'tools.invoke'].includes(capability.permission)) continue;
          if (capability.permission === 'network.read' && !capability.hosts?.length) continue;
          await grants.grant({
            id: `host-${createHash('sha256').update(`${origin.packId}:${origin.releaseDigest}:${capability.id}`).digest('hex').slice(0, 32)}`,
            packId: origin.packId, releaseDigest: origin.releaseDigest, capabilityId: capability.id, createdAt: Date.now(),
            ...(capability.permission === 'network.read' ? { hosts: [...(capability.hosts ?? [])] } : { outputRoot: outputRootFor(origin.packId, origin.releaseDigest) }),
          });
        }
      },
    });
    registerProfessionalPackTaskService(tasks, {
      registerExecutor: registerRuntimeTaskExecutor, registerCanceller: registerRuntimeTaskCanceller, notifyChanged: notifyRuntimeChanged,
    });
    const draftService = new ProfessionalPackDraftService(path.join(packsRoot(), 'encrypted-drafts.json'), {
      validateContext: (key, options) => tasks.validateDraftContext(key, options),
    });
    const sources = new ProfessionalPackSourceService({
      repository, checkEntitlement: entitlement, grants, outputRootFor,
      chooseFiles: async ({ packId, accept, multiple, controlId }) => {
        if (process.env.MYAGENT_TEST_MODE === '1' && process.env.MYAGENT_PROFESSIONAL_PACK_TEST_SOURCES) {
          const allowed = new Set(accept.map((extension) => extension.toLowerCase()));
          if (!multiple && controlId && process.env.MYAGENT_PROFESSIONAL_PACK_TEST_SINGLE_SOURCES_BY_CONTROL) {
            const configured = JSON.parse(process.env.MYAGENT_PROFESSIONAL_PACK_TEST_SINGLE_SOURCES_BY_CONTROL) as Record<string, string>;
            const selectedPath = configured[`${packId}:${controlId}`];
            if (selectedPath) {
              const filtered = [selectedPath].filter((filePath) => allowed.has(filePath.split('.').at(-1)?.toLowerCase() ?? ''));
              return { canceled: filtered.length === 0, paths: filtered };
            }
          }
          if (!multiple && process.env.MYAGENT_PROFESSIONAL_PACK_TEST_SINGLE_SOURCES_BY_PACK) {
            const configured = JSON.parse(process.env.MYAGENT_PROFESSIONAL_PACK_TEST_SINGLE_SOURCES_BY_PACK) as Record<string, string>;
            const selectedPath = configured[packId];
            const paths = selectedPath ? [selectedPath] : [];
            const filtered = paths.filter((filePath) => allowed.has(filePath.split('.').at(-1)?.toLowerCase() ?? ''));
            return { canceled: filtered.length === 0, paths: filtered };
          }
          const scoped = process.env.MYAGENT_PROFESSIONAL_PACK_TEST_SOURCES_BY_PACK;
          const configured = JSON.parse(scoped ?? process.env.MYAGENT_PROFESSIONAL_PACK_TEST_SOURCES) as string[] | Record<string, string[]>;
          const paths = Array.isArray(configured) ? configured : configured[packId] ?? [];
          const filtered = paths.filter((filePath) => allowed.has(filePath.split('.').at(-1)?.toLowerCase() ?? ''));
          return { canceled: false, paths: filtered };
        }
        const selected = await dialog.showOpenDialog({
          properties: multiple ? ['openFile', 'multiSelections'] : ['openFile'],
          filters: [{ name: '职业包来源文件', extensions: [...accept] }],
        });
        return { canceled: selected.canceled, paths: selected.filePaths };
      },
    });
    const workbookDiscovery = new ProfessionalPackWorkbookDiscoveryService({
      repository, checkEntitlement: entitlement, capabilityBroker: new BrokeredPackCapabilityAdapter(broker), capabilityGrants: grants,
    });
    const localImport = new ProfessionalPackLocalImportService({
      repository, keyring, validationOptions, checkEntitlement: assertEntitlementEnabled,
      chooseFile: async () => {
        if (process.env.MYAGENT_TEST_MODE === '1' && process.env.MYAGENT_PACK_TEST_IMPORT_FILE) {
          return { canceled: false, filePath: process.env.MYAGENT_PACK_TEST_IMPORT_FILE };
        }
        const selected = await dialog.showOpenDialog({
          title: '导入已签名职业包', properties: ['openFile'],
          filters: [{ name: 'MyAgent 职业包', extensions: ['myagentpack'] }],
        });
        return { canceled: selected.canceled, filePath: selected.filePaths[0] };
      },
      confirm: async proposal => {
        if (process.env.MYAGENT_TEST_MODE === '1' && process.env.MYAGENT_PACK_TEST_IMPORT_CONFIRM === '1') return true;
        const result = await dialog.showMessageBox({
          type: 'question', title: '确认安装职业包',
          message: `安装 ${proposal.name} v${proposal.version}？`,
          detail: [
            `职业包：${proposal.packId}`,
            `签名密钥：${proposal.signingKeyId}${proposal.signingKeyId === 'myagent-community-development-2026' ? '（开发签名）' : ''}`,
            ...(proposal.currentVersion ? [`本机当前版本：${proposal.currentVersion}`] : []),
            `声明权限：${proposal.permissions.join('、') || '无'}`,
            `宿主能力：${proposal.capabilities.join('、') || '无'}`,
            `联网域名：${proposal.hosts.join('、') || '无'}`,
            ...(proposal.expansion?.expanded ? [
              `本次新增权限：${proposal.expansion.permissions.join('、') || '无'}`,
              `本次新增能力：${proposal.expansion.capabilities.join('、') || '无'}`,
              `本次新增联网范围：${proposal.expansion.hosts.join('、') || '无'}`,
            ] : []),
            '本操作只安装职业包，不会选择或修改当前对话。',
          ].join('\n'),
          buttons: ['安装', '取消'], defaultId: 1, cancelId: 1, noLink: true,
        });
        return result.response === 0;
      },
    });
    registerProfessionalPacksIpc({
      taskService: tasks, catalogService: catalog, sourceService: sources, workbookDiscoveryService: workbookDiscovery, localImportService: localImport,
      feedConfigService: { getFeedUrl: readPackFeedUrl, setFeedUrl: savePackFeedUrl },
      draftService,
      notifyChanged: () => { notifyPackChanged(); notifyRuntimeChanged(); },
    });
    notifyPackChanged();
  })();
  try { await hostPromise; } catch (error) { hostPromise = undefined; throw error; }
}

export function scheduleProfessionalPackUpdates(): void {
  if (autoUpdateStarted || !process.env.MYAGENT_ENTITLEMENT_SERVICE_URL) return;
  autoUpdateStarted = true;
  const timer = setTimeout(() => {
    void bootstrapProfessionalPackHost().then(() => portalManager?.startAutoUpdate(6 * 60 * 60 * 1000)).catch(() => undefined);
  }, 3000);
  timer.unref();
}
