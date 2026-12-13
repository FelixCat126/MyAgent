import { constants as fsConstants } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { registerPackEntitlementCodes } from '../../src/features/entitlement/packPolicy';
import { compareRolePackVersions } from '../../src/features/rolePacks/semver';
import { PROFESSIONAL_PACK_LIMITS, professionalPackLimits } from '../../src/features/packs/limits';
import type { PackManifestValidationOptions } from '../../src/features/packs/manifest';
import type { PackLocalImportResult } from '../../src/features/packs/api';
import type { PackInstallState, ProfessionalPackBundleManifest } from '../../src/features/packs/types';
import { readPortalBundle } from '../pack-portal/bundle';
import { packPermissionExpansion, type PackPermissionExpansion } from '../pack-portal/permissions';
import { verifyProfessionalPackArchive, verifyProfessionalPackEnvelope, type PackKeyring, type ProfessionalPackRepository } from '../packs';

export const MAX_LOCAL_PACK_BYTES = PROFESSIONAL_PACK_LIMITS.maxArchiveBytes + PROFESSIONAL_PACK_LIMITS.maxEnvelopeBytes + 64 * 1024;

export interface LocalPackImportProposal {
  packId: string;
  name: string;
  version: string;
  signingKeyId: string;
  currentVersion?: string;
  permissions: string[];
  capabilities: string[];
  hosts: string[];
  expansion?: PackPermissionExpansion;
}

type ImportSuccess = Exclude<PackLocalImportResult, { ok: false }>;
interface LocalImportOptions {
  repository: Pick<ProfessionalPackRepository, 'getState' | 'readActive' | 'install'>;
  keyring: PackKeyring;
  validationOptions: PackManifestValidationOptions;
  chooseFile: () => Promise<{ canceled: boolean; filePath?: string }>;
  confirm: (proposal: LocalPackImportProposal) => Promise<boolean>;
  checkEntitlement: (packId: string) => Promise<void>;
  /** Tests/hosts may lower the hard transport bound, never raise it. */
  maxBytes?: number;
}

/** Bound allocations even if a selected file grows while it is being read. */
export async function readLocalPackFile(filePath: string, maxBytes = MAX_LOCAL_PACK_BYTES): Promise<Buffer> {
  if (!path.isAbsolute(filePath) || path.extname(filePath).toLowerCase() !== '.myagentpack') throw new Error('请选择本机 .myagentpack 职业包文件');
  const maximum = Math.min(MAX_LOCAL_PACK_BYTES, maxBytes);
  if (!Number.isSafeInteger(maximum) || maximum <= 0) throw new Error('职业包文件大小限制无效');
  const handle = await fs.open(filePath, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW | fsConstants.O_NONBLOCK);
  try {
    const before = await handle.stat();
    if (!before.isFile()) throw new Error('职业包来源必须是普通文件');
    if (before.size <= 0 || before.size > maximum) throw new Error(`职业包文件为空或超过 ${Math.ceil(maximum / 1024 / 1024)} MB 大小限制`);
    const bytes = Buffer.alloc(before.size);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await handle.read(bytes, offset, Math.min(1024 * 1024, bytes.length - offset), offset);
      if (!bytesRead) throw new Error('读取职业包时文件内容发生变化，请重新选择');
      offset += bytesRead;
    }
    const extra = await handle.read(Buffer.alloc(1), 0, 1, offset);
    const after = await handle.stat();
    if (extra.bytesRead || after.size !== before.size || after.mtimeMs !== before.mtimeMs || after.ctimeMs !== before.ctimeMs) {
      throw new Error('验证职业包时文件发生变化，请重新选择');
    }
    return bytes;
  } finally { await handle.close(); }
}

function assertInstallPolicy(state: PackInstallState, manifest: ProfessionalPackBundleManifest, digest: string): void {
  if (state.status === 'revoked' || state.status === 'disabled') throw new Error(`职业包 ${state.packId} 已${state.status === 'revoked' ? '撤回' : '停用'}，不能通过本地导入重新启用`);
  const changed = !state.active || state.active.version !== manifest.version || state.active.releaseDigest !== digest;
  if (state.pinned && changed) throw new Error('职业包已锁定版本，请先解除锁定后再导入新版本');
  if (state.active && compareRolePackVersions(manifest.version, state.active.version) < 0) throw new Error('不能通过本地导入隐式降级职业包，请使用已安装版本回滚');
}

/** Main-owned file selection; untrusted renderer arguments never enter this service. */
export class ProfessionalPackLocalImportService {
  private pending: Promise<ImportSuccess> | undefined;
  constructor(private readonly options: LocalImportOptions) {}

  importLocal(droppedFilePath?: string): Promise<ImportSuccess> {
    if (!this.pending) this.pending = this.performImport(droppedFilePath).finally(() => { this.pending = undefined; });
    return this.pending;
  }

  private async performImport(droppedFilePath?: string): Promise<ImportSuccess> {
    let filePath = typeof droppedFilePath === 'string' && droppedFilePath.trim() ? droppedFilePath.trim() : undefined;
    if (!filePath) {
      const selected = await this.options.chooseFile();
      if (selected.canceled || !selected.filePath) return { ok: true, canceled: true };
      filePath = selected.filePath;
    }
    const bytes = await readLocalPackFile(filePath, this.options.maxBytes);
    const bundle = readPortalBundle(bytes);
    // No repository write or entitlement registration may precede trusted identity.
    const verified = verifyProfessionalPackEnvelope(bundle.envelope, this.options.keyring, this.options.validationOptions);
    const manifest = verified.manifest;
    registerPackEntitlementCodes([manifest.packId]);
    await this.options.checkEntitlement(manifest.packId);
    verifyProfessionalPackArchive(manifest, bundle.archive, professionalPackLimits(this.options.validationOptions.limits));
    const previous = await this.options.repository.getState(manifest.packId);
    assertInstallPolicy(previous, manifest, verified.releaseDigest);
    const active = await this.options.repository.readActive(manifest.packId);
    const proposal: LocalPackImportProposal = {
      packId: manifest.packId, name: manifest.rolePack.name, version: manifest.version,
      signingKeyId: verified.envelope.signature.keyId,
      ...(previous.active ? { currentVersion: previous.active.version } : {}),
      permissions: [...manifest.rolePack.permissions],
      capabilities: manifest.capabilities.map(capability => `${capability.id} (${capability.permission})`),
      hosts: [...new Set(manifest.capabilities.flatMap(capability => capability.hosts ?? []))],
      ...(active ? { expansion: packPermissionExpansion(active.manifest, manifest) } : {}),
    };
    if (!await this.options.confirm(proposal)) return { ok: true, canceled: true };
    // Confirmation may remain open while another operation changes local policy.
    const current = await this.options.repository.getState(manifest.packId);
    assertInstallPolicy(current, manifest, verified.releaseDigest);
    if (JSON.stringify(current.active ?? null) !== JSON.stringify(previous.active ?? null) || current.pinned !== previous.pinned) {
      throw new Error('职业包安装状态已变化，请重新导入并确认');
    }
    await this.options.checkEntitlement(manifest.packId);
    // Install re-verifies the same in-memory envelope/archive and enforces the
    // repository's pin/downgrade checks; no administrative override is passed.
    const state = await this.options.repository.install(bundle.envelope, bundle.archive);
    return { ok: true, state };
  }
}
