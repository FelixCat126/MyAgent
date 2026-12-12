import { constants as fsConstants } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { canonicalJson } from '../../src/features/entitlement/canonical';
import { compareRolePackVersions, parseRolePackSemver } from '../../src/features/rolePacks/semver';
import { professionalPackLimits, type ProfessionalPackLimits } from '../../src/features/packs/limits';
import { isProfessionalPackId, isSha256 } from '../../src/features/packs/paths';
import type { PackManifestValidationOptions } from '../../src/features/packs/manifest';
import type { PackInstallState, PackInstallStatus, ProfessionalPackOrigin } from '../../src/features/packs/types';
import { verifyProfessionalPackArchive, type VerifiedProfessionalPackFile } from './archive';
import {
  professionalPackReleaseDigest,
  verifyProfessionalPackEnvelope,
  type PackKeyring,
  type VerifiedProfessionalPackEnvelope,
} from './signature';

const STATE_KEYS = ['packId', 'status', 'active', 'available', 'pinned', 'progress', 'error', 'updatedAt'];
const ORIGIN_KEYS = ['packId', 'version', 'releaseDigest', 'checkpointVersion'];
const STATUSES = new Set<PackInstallStatus>(['not-installed', 'checking', 'available', 'downloading', 'verifying', 'staging', 'activating', 'installed', 'update-available', 'awaiting-permission', 'failed', 'disabled', 'revoked']);
const INTERNAL_FILES = ['envelope.json', 'ready.json'];

export interface ProfessionalPackRepositoryOptions extends PackManifestValidationOptions {
  root: string;
  keyring: PackKeyring;
  now?: () => number;
}

export interface PackInstallationOptions {
  /** Defaults to true. False publishes an immutable release without moving active.json. */
  activate?: boolean;
  /** Explicit operator override; pinning is retained afterwards. */
  ignorePin?: boolean;
  /** Normal downgrades should use rollback(); this is an explicit administrative override. */
  allowDowngrade?: boolean;
}

/** Public, non-authoritative install progress. Active releases and pinning remain repository-owned. */
export interface PackRepositoryStateTransition {
  status: PackInstallStatus;
  available?: ProfessionalPackOrigin;
  progress?: number;
  error?: string;
}

export interface LoadedProfessionalPack extends VerifiedProfessionalPackEnvelope {
  origin: ProfessionalPackOrigin;
  directory: string;
  files: VerifiedProfessionalPackFile[];
}

interface ReadyFile {
  schemaVersion: 1;
  releaseId: string;
  origin: ProfessionalPackOrigin;
}

interface ExpectedRelease {
  packId: string;
  version: string;
  releaseDigest: string;
  checkpointVersion?: number;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function exactKeys(value: Record<string, unknown>, allowed: readonly string[], at: string): void {
  const unknown = Object.keys(value).filter((key) => !allowed.includes(key));
  if (unknown.length) throw new Error(`${at} contains unknown fields: ${unknown.join(', ')}`);
}

function parseOrigin(input: unknown, packId: string, at: string): ProfessionalPackOrigin {
  if (!isRecord(input)) throw new Error(`${at} must be an object`);
  exactKeys(input, ORIGIN_KEYS, at);
  if (input.packId !== packId || typeof input.version !== 'string' || input.version.length > 64 || !parseRolePackSemver(input.version) || !isSha256(input.releaseDigest)
    || !Number.isSafeInteger(input.checkpointVersion) || Number(input.checkpointVersion) < 1) {
    throw new Error(`${at} is invalid`);
  }
  return clone(input) as unknown as ProfessionalPackOrigin;
}

function emptyState(packId: string, now: number): PackInstallState {
  return { packId, status: 'not-installed', pinned: false, updatedAt: now };
}

function parseState(input: unknown, packId: string): PackInstallState {
  if (!isRecord(input)) throw new Error(`Invalid active.json for ${packId}`);
  exactKeys(input, STATE_KEYS, 'active.json');
  if (input.packId !== packId || typeof input.status !== 'string' || !STATUSES.has(input.status as PackInstallStatus)
    || typeof input.updatedAt !== 'number' || !Number.isFinite(input.updatedAt) || input.updatedAt < 0) {
    throw new Error(`Invalid active.json state for ${packId}`);
  }
  if (input.pinned !== undefined && typeof input.pinned !== 'boolean') throw new Error(`Invalid pinned state for ${packId}`);
  if (input.progress !== undefined && (typeof input.progress !== 'number' || !Number.isFinite(input.progress) || input.progress < 0 || input.progress > 100)) throw new Error(`Invalid progress state for ${packId}`);
  if (input.error !== undefined && (typeof input.error !== 'string' || input.error.length > 4096)) throw new Error(`Invalid error state for ${packId}`);
  const state = clone(input) as unknown as PackInstallState;
  if (input.active !== undefined) state.active = parseOrigin(input.active, packId, 'active.json.active');
  if (input.available !== undefined) state.available = parseOrigin(input.available, packId, 'active.json.available');
  return state;
}

function errorMessage(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).slice(0, 4096);
}

async function exists(target: string): Promise<boolean> {
  try { await fs.lstat(target); return true; }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  }
}

async function readRegularFile(filePath: string, maximumBytes: number): Promise<Buffer> {
  const handle = await fs.open(filePath, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW);
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > maximumBytes) throw new Error(`Not a regular file or file exceeds limit: ${filePath}`);
    const data = await handle.readFile();
    const after = await handle.stat();
    if (data.length !== stat.size || after.size !== stat.size || after.mtimeMs !== stat.mtimeMs) throw new Error(`File changed while being verified: ${filePath}`);
    return data;
  } finally {
    await handle.close();
  }
}

async function writeExclusive(filePath: string, data: Uint8Array | string): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 });
  const handle = await fs.open(filePath, 'wx', 0o600);
  try {
    await handle.writeFile(data);
    await handle.sync();
  } finally {
    await handle.close();
  }
}

async function assertDirectory(directory: string): Promise<void> {
  const stat = await fs.lstat(directory);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error(`Pack repository path is not a real directory: ${directory}`);
}

export class ProfessionalPackRepository {
  readonly root: string;
  private readonly keyring: PackKeyring;
  private readonly limits: ProfessionalPackLimits;
  private readonly validationOptions: PackManifestValidationOptions;
  private readonly now: () => number;
  private readonly queues = new Map<string, Promise<void>>();

  constructor(options: ProfessionalPackRepositoryOptions) {
    this.root = path.resolve(options.root);
    this.keyring = options.keyring;
    this.limits = professionalPackLimits(options.limits);
    this.validationOptions = {
      ...(options.hostVersion !== undefined ? { hostVersion: options.hostVersion } : {}),
      ...(options.hostApiVersion !== undefined ? { hostApiVersion: options.hostApiVersion } : {}),
      limits: this.limits,
      ...(options.allowedCapabilityIds !== undefined ? { allowedCapabilityIds: [...options.allowedCapabilityIds] } : {}),
      ...(options.allowedCapabilityHosts !== undefined ? { allowedCapabilityHosts: [...options.allowedCapabilityHosts] } : {}),
    };
    this.now = options.now ?? Date.now;
  }

  private packRoot(packId: string): string {
    if (!isProfessionalPackId(packId)) throw new Error(`Invalid professional pack ID: ${packId}`);
    return path.join(this.root, packId);
  }

  private statePath(packId: string): string {
    return path.join(this.packRoot(packId), 'active.json');
  }

  private releaseDirectory(origin: ExpectedRelease): string {
    if (!isProfessionalPackId(origin.packId) || origin.version.length > 64 || !parseRolePackSemver(origin.version) || !isSha256(origin.releaseDigest)) throw new Error('Invalid release directory identity');
    return path.join(this.packRoot(origin.packId), origin.version, origin.releaseDigest);
  }

  private async serialized<T>(packId: string, operation: () => Promise<T>): Promise<T> {
    if (!isProfessionalPackId(packId)) throw new Error(`Invalid professional pack ID: ${packId}`);
    const previous = this.queues.get(packId) ?? Promise.resolve();
    const result = previous.then(operation, operation);
    const queued = result.then(() => undefined, () => undefined);
    this.queues.set(packId, queued);
    try { return await result; }
    finally { if (this.queues.get(packId) === queued) this.queues.delete(packId); }
  }

  private async readState(packId: string): Promise<PackInstallState> {
    const file = this.statePath(packId);
    if (!await exists(file)) return emptyState(packId, this.now());
    const data = await readRegularFile(file, 128 * 1024);
    try { return parseState(JSON.parse(data.toString('utf8')), packId); }
    catch (error) { throw new Error(`Cannot read pack state ${packId}: ${errorMessage(error)}`); }
  }

  /** Atomic rename is the commit point for both activation and persisted install state. */
  private async writeState(state: PackInstallState): Promise<PackInstallState> {
    const file = this.statePath(state.packId);
    const root = this.packRoot(state.packId);
    await fs.mkdir(root, { recursive: true, mode: 0o700 });
    await assertDirectory(root);
    const temporary = path.join(root, `.active-${randomUUID()}.tmp`);
    let handle: fs.FileHandle | undefined;
    try {
      handle = await fs.open(temporary, 'wx', 0o600);
      await handle.writeFile(JSON.stringify(state, null, 2));
      await handle.sync();
      await handle.close();
      handle = undefined;
      await fs.rename(temporary, file);
      return clone(state);
    } finally {
      if (handle) await handle.close().catch(() => undefined);
      await fs.unlink(temporary).catch(() => undefined);
    }
  }

  private async transition(current: PackInstallState, patch: Partial<PackInstallState>): Promise<PackInstallState> {
    const next: PackInstallState = {
      ...current,
      ...patch,
      packId: current.packId,
      updatedAt: this.now(),
    };
    return this.writeState(next);
  }

  private async fail(current: PackInstallState, error: unknown): Promise<void> {
    const failed: PackInstallState = {
      ...current,
      status: 'failed',
      progress: undefined,
      error: errorMessage(error),
      updatedAt: this.now(),
    };
    // A state-write failure must not hide the verification/filesystem failure.
    await this.writeState(failed).catch(() => undefined);
  }

  async install(
    envelopeInput: unknown,
    archive: Uint8Array,
    options: PackInstallationOptions = {},
  ): Promise<PackInstallState> {
    const candidateId = isRecord(envelopeInput) && isRecord(envelopeInput.manifest) ? envelopeInput.manifest.packId : undefined;
    if (!isProfessionalPackId(candidateId)) throw new Error('Cannot install a bundle without a valid manifest.packId');
    const packId = candidateId;
    return this.serialized(packId, async () => {
      let current = await this.readState(packId);
      try {
        current = await this.transition(current, { status: 'verifying', progress: 10, error: undefined, available: undefined });
        const verified = verifyProfessionalPackEnvelope(envelopeInput, this.keyring, this.validationOptions);
        const verifiedArchive = verifyProfessionalPackArchive(verified.manifest, archive, this.limits);
        const origin: ProfessionalPackOrigin = {
          packId,
          version: verified.manifest.version,
          releaseDigest: verified.releaseDigest,
          checkpointVersion: 1,
        };
        const activate = options.activate !== false;
        const changed = !current.active || current.active.version !== origin.version || current.active.releaseDigest !== origin.releaseDigest;
        if (activate && current.pinned && changed && !options.ignorePin) throw new Error(`Pack ${packId} is pinned; unpin or explicitly override before changing its active release`);
        if (activate && current.active && compareRolePackVersions(origin.version, current.active.version) < 0 && !options.allowDowngrade) {
          throw new Error(`Refusing implicit downgrade of ${packId}; use rollback() for an audited whole-pack rollback`);
        }
        current = await this.transition(current, { status: 'staging', progress: 50, available: origin });
        await this.stageAndPublish(verified, verifiedArchive.files, origin);
        if (activate) current = await this.transition(current, { status: 'activating', progress: 80 });
        const installed = await this.transition(current, {
          status: 'installed',
          progress: 100,
          error: undefined,
          available: origin,
          ...(activate ? { active: origin } : {}),
        });
        return installed;
      } catch (error) {
        await this.fail(current, error);
        throw error;
      }
    });
  }

  async installPack(envelope: unknown, archive: Uint8Array, options: PackInstallationOptions = {}): Promise<PackInstallState> {
    return this.install(envelope, archive, options);
  }

  private async stageAndPublish(
    verified: VerifiedProfessionalPackEnvelope,
    files: readonly VerifiedProfessionalPackFile[],
    origin: ProfessionalPackOrigin,
  ): Promise<void> {
    const final = this.releaseDirectory(origin);
    if (await exists(final)) {
      await this.loadRelease(final, origin);
      return;
    }
    const stagingRoot = path.join(this.root, '.staging');
    await fs.mkdir(stagingRoot, { recursive: true, mode: 0o700 });
    await assertDirectory(stagingRoot);
    const staging = await fs.mkdtemp(path.join(stagingRoot, `${origin.packId}-`));
    let ownedFinal = false;
    try {
      for (const file of files) await writeExclusive(path.join(staging, file.path), file.data);
      await writeExclusive(path.join(staging, 'envelope.json'), canonicalJson(verified.envelope));
      const ready: ReadyFile = { schemaVersion: 1, releaseId: verified.manifest.releaseId, origin };
      await writeExclusive(path.join(staging, 'ready.json'), canonicalJson(ready));
      await fs.mkdir(path.dirname(final), { recursive: true, mode: 0o700 });
      await assertDirectory(path.dirname(final));
      try {
        await fs.mkdir(final, { recursive: false, mode: 0o700 });
        ownedFinal = true;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
        await this.loadRelease(final, origin);
        return;
      }
      const ordered = [...files.map((file) => file.path), 'envelope.json', 'ready.json'];
      for (const relative of ordered) {
        const destination = path.join(final, relative);
        await fs.mkdir(path.dirname(destination), { recursive: true, mode: 0o700 });
        await fs.link(path.join(staging, relative), destination);
      }
      // A complete immutable generation is verified before it can become active.
      await this.loadRelease(final, origin);
    } catch (error) {
      if (ownedFinal) await fs.rm(final, { recursive: true, force: true }).catch(() => undefined);
      throw error;
    } finally {
      await fs.rm(staging, { recursive: true, force: true });
    }
  }

  private async listDiskFiles(directory: string, expected: ReadonlySet<string>): Promise<string[]> {
    const output: string[] = [];
    const walk = async (current: string, prefix: string): Promise<void> => {
      const entries = await fs.readdir(current, { withFileTypes: true });
      entries.sort((left, right) => left.name.localeCompare(right.name));
      for (const entry of entries) {
        const relative = `${prefix}${entry.name}`;
        const absolute = path.join(current, entry.name);
        if (entry.isSymbolicLink()) throw new Error(`Installed pack contains a symbolic link: ${relative}`);
        if (entry.isDirectory()) {
          const prefixWithSlash = `${relative}/`;
          if (![...expected].some((file) => file.startsWith(prefixWithSlash))) throw new Error(`Installed pack contains an undeclared directory: ${relative}`);
          await walk(absolute, prefixWithSlash);
        } else if (entry.isFile()) output.push(relative);
        else throw new Error(`Installed pack contains a non-regular object: ${relative}`);
      }
    };
    await walk(directory, '');
    return output;
  }

  private async loadRelease(directory: string, expected: ExpectedRelease): Promise<LoadedProfessionalPack> {
    await assertDirectory(this.packRoot(expected.packId));
    await assertDirectory(path.join(this.packRoot(expected.packId), expected.version));
    await assertDirectory(directory);
    const envelopeBytes = await readRegularFile(path.join(directory, 'envelope.json'), this.limits.maxEnvelopeBytes);
    let rawEnvelope: unknown;
    try { rawEnvelope = JSON.parse(envelopeBytes.toString('utf8')); }
    catch { throw new Error('Installed pack envelope.json is not valid JSON'); }
    const verified = verifyProfessionalPackEnvelope(rawEnvelope, this.keyring, this.validationOptions);
    const actualDigest = professionalPackReleaseDigest(verified.manifest);
    if (verified.manifest.packId !== expected.packId || verified.manifest.version !== expected.version || actualDigest !== expected.releaseDigest) {
      throw new Error('Installed release directory identity does not match its signed manifest');
    }
    const readyBytes = await readRegularFile(path.join(directory, 'ready.json'), 64 * 1024);
    let rawReady: unknown;
    try { rawReady = JSON.parse(readyBytes.toString('utf8')); }
    catch { throw new Error('Installed pack ready.json is not valid JSON'); }
    if (!isRecord(rawReady)) throw new Error('Installed pack ready.json must be an object');
    exactKeys(rawReady, ['schemaVersion', 'releaseId', 'origin'], 'ready.json');
    if (rawReady.schemaVersion !== 1 || rawReady.releaseId !== verified.manifest.releaseId) throw new Error('Installed pack ready marker is invalid');
    const origin = parseOrigin(rawReady.origin, expected.packId, 'ready.json.origin');
    if (origin.version !== expected.version || origin.releaseDigest !== actualDigest
      || (expected.checkpointVersion !== undefined && origin.checkpointVersion !== expected.checkpointVersion)) {
      throw new Error('Installed pack ready marker does not match the requested release');
    }
    const expectedPaths = new Set([...verified.manifest.files.map((file) => file.path), ...INTERNAL_FILES]);
    const diskFiles = await this.listDiskFiles(directory, expectedPaths);
    if (diskFiles.length !== expectedPaths.size || diskFiles.some((file) => !expectedPaths.has(file))) {
      throw new Error('Installed pack contains missing or undeclared files');
    }
    const files: VerifiedProfessionalPackFile[] = [];
    for (const descriptor of verified.manifest.files) {
      const data = await readRegularFile(path.join(directory, descriptor.path), this.limits.maxFileBytes);
      const actualHash = createHash('sha256').update(data).digest('hex');
      if (data.length !== descriptor.size || actualHash !== descriptor.sha256) throw new Error(`Installed pack key file failed SHA-256/size verification: ${descriptor.path}`);
      files.push({ ...descriptor, data });
    }
    return { ...verified, origin, directory, files };
  }

  async getState(packId: string): Promise<PackInstallState> {
    return this.serialized(packId, () => this.readState(packId));
  }

  async getInstallState(packId: string): Promise<PackInstallState> {
    return this.getState(packId);
  }

  /** Serializes portal progress with install/rollback without exposing active-release mutation. */
  async transitionState(packId: string, patch: PackRepositoryStateTransition): Promise<PackInstallState> {
    if (!isRecord(patch)) throw new Error('Pack state transition must be an object');
    exactKeys(patch, ['status', 'available', 'progress', 'error'], 'pack state transition');
    if (typeof patch.status !== 'string' || !STATUSES.has(patch.status)) throw new Error(`Invalid pack status: ${String(patch.status)}`);
    if (patch.progress !== undefined && (!Number.isFinite(patch.progress) || patch.progress < 0 || patch.progress > 100)) throw new Error('Invalid pack progress');
    if (patch.error !== undefined && (typeof patch.error !== 'string' || patch.error.length > 4096)) throw new Error('Invalid pack error');
    return this.serialized(packId, async () => {
      const current = await this.readState(packId);
      const available = patch.available === undefined ? undefined : parseOrigin(patch.available, packId, 'pack state transition.available');
      return this.transition(current, {
        status: patch.status,
        ...(Object.prototype.hasOwnProperty.call(patch, 'available') ? { available } : {}),
        ...(Object.prototype.hasOwnProperty.call(patch, 'progress') ? { progress: patch.progress } : {}),
        ...(Object.prototype.hasOwnProperty.call(patch, 'error') ? { error: patch.error } : {}),
      });
    });
  }

  /** Every active read reverifies signature, release identity, all declared hashes and the file set. */
  async readActive(packId: string): Promise<LoadedProfessionalPack | undefined> {
    return this.serialized(packId, async () => {
      const state = await this.readState(packId);
      if (!state.active) return undefined;
      return this.loadRelease(this.releaseDirectory(state.active), state.active);
    });
  }

  /** New work fails closed for disabled/revoked releases; management reads may still inspect them. */
  async readUsableActive(packId: string): Promise<LoadedProfessionalPack | undefined> {
    return this.serialized(packId, async () => {
      const state = await this.readState(packId);
      if (state.status === 'revoked' || state.status === 'disabled') throw new Error(`职业包 ${packId} 当前${state.status === 'revoked' ? '已撤回' : '已停用'}，不能用于新工作`);
      if (!state.active) return undefined;
      return this.loadRelease(this.releaseDirectory(state.active), state.active);
    });
  }

  /** Existing tasks may resume their exact installed origin after another release becomes active. */
  async readInstalledRelease(origin: ProfessionalPackOrigin): Promise<LoadedProfessionalPack | undefined> {
    const expected = parseOrigin(origin, origin.packId, 'task origin');
    return this.serialized(expected.packId, async () => {
      const state = await this.readState(expected.packId);
      if (state.status === 'revoked' || state.status === 'disabled') throw new Error(`职业包 ${expected.packId} 当前${state.status === 'revoked' ? '已撤回' : '已停用'}，不能恢复任务`);
      return this.loadRelease(this.releaseDirectory(expected), expected);
    });
  }

  /** History may remain readable after revocation; this projection never grants execution or capabilities. */
  async readInstalledReleaseForDisplay(origin: ProfessionalPackOrigin): Promise<LoadedProfessionalPack | undefined> {
    const expected = parseOrigin(origin, origin.packId, 'task origin');
    return this.serialized(expected.packId, () => this.loadRelease(this.releaseDirectory(expected), expected));
  }

  async getActive(packId: string): Promise<LoadedProfessionalPack | undefined> {
    return this.readActive(packId);
  }

  private async listReleasesUnlocked(packId: string): Promise<LoadedProfessionalPack[]> {
    const root = this.packRoot(packId);
    if (!await exists(root)) return [];
    await assertDirectory(root);
    const state = await this.readState(packId);
    const activeOrigin = state.active;
    const output: LoadedProfessionalPack[] = [];
    for (const versionEntry of await fs.readdir(root, { withFileTypes: true })) {
      if (versionEntry.name === 'active.json' || versionEntry.name.startsWith('.active-')) continue;
      const versionRoot = path.join(root, versionEntry.name);
      if (!versionEntry.isDirectory() || versionEntry.isSymbolicLink() || versionEntry.name.length > 64 || !parseRolePackSemver(versionEntry.name)) throw new Error(`Invalid pack version directory: ${versionEntry.name}`);
      for (const digestEntry of await fs.readdir(versionRoot, { withFileTypes: true })) {
        if (!digestEntry.isDirectory() || digestEntry.isSymbolicLink() || !isSha256(digestEntry.name)) throw new Error(`Invalid pack digest directory: ${digestEntry.name}`);
        const expected = { packId, version: versionEntry.name, releaseDigest: digestEntry.name };
        const releaseDir = path.join(versionRoot, digestEntry.name);
        const isActive = Boolean(activeOrigin && activeOrigin.version === expected.version && activeOrigin.releaseDigest === expected.releaseDigest);
        if (isActive) {
          output.push(await this.loadRelease(releaseDir, expected));
        } else {
          try {
            output.push(await this.loadRelease(releaseDir, expected));
          } catch {
            // Historical inactive releases signed by rotated keys or superseded contracts must not break active listing.
          }
        }
      }
    }
    output.sort((left, right) => compareRolePackVersions(right.manifest.version, left.manifest.version) || left.releaseDigest.localeCompare(right.releaseDigest));
    return output;
  }

  /** Removes inactive historical release directories that fail verification under the current keyring/host contract. */
  async pruneInactiveUnverifiableReleases(packId: string): Promise<number> {
    return this.serialized(packId, async () => {
      const root = this.packRoot(packId);
      if (!await exists(root)) return 0;
      await assertDirectory(root);
      const state = await this.readState(packId);
      const activeOrigin = state.active;
      let removed = 0;
      for (const versionEntry of await fs.readdir(root, { withFileTypes: true })) {
        if (versionEntry.name === 'active.json' || versionEntry.name.startsWith('.active-')) continue;
        if (!versionEntry.isDirectory() || versionEntry.isSymbolicLink() || versionEntry.name.length > 64 || !parseRolePackSemver(versionEntry.name)) continue;
        const versionRoot = path.join(root, versionEntry.name);
        for (const digestEntry of await fs.readdir(versionRoot, { withFileTypes: true })) {
          if (!digestEntry.isDirectory() || digestEntry.isSymbolicLink() || !isSha256(digestEntry.name)) continue;
          const expected = { packId, version: versionEntry.name, releaseDigest: digestEntry.name };
          const isActive = Boolean(activeOrigin && activeOrigin.version === expected.version && activeOrigin.releaseDigest === expected.releaseDigest);
          if (isActive) continue;
          const releaseDir = path.join(versionRoot, digestEntry.name);
          try {
            await this.loadRelease(releaseDir, expected);
          } catch {
            await fs.rm(releaseDir, { recursive: true, force: true }).catch(() => undefined);
            removed += 1;
          }
        }
        const remaining = await fs.readdir(versionRoot).catch(() => ['keep']);
        if (remaining.length === 0) {
          await fs.rm(versionRoot, { recursive: true, force: true }).catch(() => undefined);
        }
      }
      return removed;
    });
  }

  async listReleases(packId: string): Promise<LoadedProfessionalPack[]> {
    return this.serialized(packId, () => this.listReleasesUnlocked(packId));
  }

  async rollback(packId: string, version: string, releaseDigest?: string): Promise<PackInstallState> {
    return this.serialized(packId, async () => {
      let current = await this.readState(packId);
      try {
        const releases = await this.listReleasesUnlocked(packId);
        const candidates = releases.filter((release) => release.manifest.version === version && (!releaseDigest || release.releaseDigest === releaseDigest));
        if (candidates.length !== 1) throw new Error(candidates.length ? 'Rollback version has multiple digests; specify releaseDigest' : `Installed release not found: ${packId}@${version}`);
        const origin = candidates[0].origin;
        current = await this.transition(current, { status: 'activating', progress: 80, error: undefined, available: origin });
        return await this.transition(current, { status: 'installed', progress: 100, active: origin, available: origin, pinned: true });
      } catch (error) {
        await this.fail(current, error);
        throw error;
      }
    });
  }

  async rollbackPack(packId: string, version: string, releaseDigest?: string): Promise<PackInstallState> {
    return this.rollback(packId, version, releaseDigest);
  }

  async setPinned(packId: string, pinned = true): Promise<PackInstallState> {
    return this.serialized(packId, async () => {
      const current = await this.readState(packId);
      return this.transition(current, { pinned });
    });
  }

  async pin(packId: string, pinned = true): Promise<PackInstallState> {
    return this.setPinned(packId, pinned);
  }

  async listStates(): Promise<PackInstallState[]> {
    if (!await exists(this.root)) return [];
    await assertDirectory(this.root);
    const output: PackInstallState[] = [];
    for (const entry of await fs.readdir(this.root, { withFileTypes: true })) {
      if (entry.name === '.staging' || entry.name === 'capability-grants.json' || entry.name === 'encrypted-drafts.json') continue;
      if (!isProfessionalPackId(entry.name)) continue;
      if (!entry.isDirectory() || entry.isSymbolicLink()) throw new Error(`Invalid pack repository entry: ${entry.name}`);
      output.push(await this.getState(entry.name));
    }
    output.sort((left, right) => left.packId.localeCompare(right.packId));
    return output;
  }
}

export { ProfessionalPackRepository as PackRepository };
