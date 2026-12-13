import { canonicalJson } from '../../src/features/entitlement/canonical';
import { assertProfessionalPackBundleManifest } from '../../src/features/packs/manifest';
import { isSha256 } from '../../src/features/packs/paths';
import { assertEntitlementEnabled, entitlementCatalog, entitlementDeviceId, entitlementDownloadTicket } from '../ipc/entitlement';
import type {
  PackCatalogItem,
  PackCatalogResponse,
  PackDownloadTicket,
  PackInstallState,
  ProfessionalPackBundleManifest,
  ProfessionalPackOrigin,
} from '../../src/features/packs/types';
import { compareRolePackVersions, parseRolePackSemver } from '../../src/features/rolePacks/semver';
import type { LoadedProfessionalPack, ProfessionalPackRepository } from '../packs/repository';
import { professionalPackReleaseDigest } from '../packs/signature';
import { readPortalBundle } from './bundle';
import { downloadArchive, normalizeAllowedDownloadHosts } from './download';
import { packPermissionExpansion } from './permissions';

export type PackPortalCatalogReader = (hostVersion: string, hostApiVersion: string) => Promise<PackCatalogResponse>;
export type PackPortalEntitlementAssertion = (packId: string) => Promise<void>;
export type PackPortalTicketReader = (
  packId: string,
  releaseId: string,
  licenseId: string,
  deviceId: string,
) => Promise<PackDownloadTicket>;
type Credential = string | (() => string | Promise<string>);

export interface PackPortalManagerOptions {
  repository: ProfessionalPackRepository;
  hostVersion: string;
  hostApiVersion?: string;
  allowedDownloadHosts: readonly string[] | (() => readonly string[]);
  fetchImpl?: typeof fetch;
  now?: () => number;
  downloadTimeoutMs?: number;
  /** Optional dependency injection; defaults use the existing entitlement IPC service functions. */
  assertEntitlementEnabled?: PackPortalEntitlementAssertion;
  catalogReader?: PackPortalCatalogReader;
  ticketReader?: PackPortalTicketReader;
  /** Required only by the default ticket reader. Custom readers may ignore these values. */
  licenseId?: Credential;
  deviceId?: Credential;
}

interface SelectedRelease {
  item: PackCatalogItem;
  manifest: ProfessionalPackBundleManifest;
  origin: ProfessionalPackOrigin;
}

interface UpdateEvaluation {
  state: PackInstallState;
  selected: SelectedRelease;
  active: LoadedProfessionalPack;
  shouldInstall: boolean;
  ignorePin: boolean;
}

interface InFlightOperation {
  key: string;
  promise: Promise<PackInstallState>;
}

function errorMessage(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).slice(0, 4096);
}

function isExecutionLatched(state: PackInstallState): boolean {
  return state.status === 'revoked' || state.status === 'disabled';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

async function credential(value: Credential | undefined): Promise<string | undefined> {
  return typeof value === 'function' ? value() : value;
}

/** Portal transport and update policy; IPC registration intentionally lives elsewhere. */
export class PackPortalManager {
  private readonly repository: ProfessionalPackRepository;
  private readonly hostVersion: string;
  private readonly hostApiVersion: string;
  private readonly allowedDownloadHostsSource: readonly string[] | (() => readonly string[]);
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;
  private readonly downloadTimeoutMs: number | undefined;
  private readonly inFlight = new Map<string, InFlightOperation>();
  private autoUpdateTimer: ReturnType<typeof setInterval> | undefined;
  private autoUpdateInFlight: Promise<PackInstallState[]> | undefined;

  constructor(private readonly options: PackPortalManagerOptions) {
    this.repository = options.repository;
    this.hostVersion = options.hostVersion;
    this.hostApiVersion = options.hostApiVersion ?? '1.0.0';
    this.allowedDownloadHostsSource = options.allowedDownloadHosts;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.now = options.now ?? Date.now;
    this.downloadTimeoutMs = options.downloadTimeoutMs;
  }

  /** Catalog discovery is public and deliberately performs no entitlement assertion. */
  async catalog(): Promise<PackCatalogResponse> {
    if (this.options.catalogReader) return this.options.catalogReader(this.hostVersion, this.hostApiVersion);
    return entitlementCatalog(this.hostVersion, this.hostApiVersion);
  }

  private async assertEntitlement(packId: string): Promise<void> {
    if (this.options.assertEntitlementEnabled) return this.options.assertEntitlementEnabled(packId);
    return assertEntitlementEnabled(packId);
  }

  private async downloadTicket(packId: string, releaseId: string): Promise<PackDownloadTicket> {
    const licenseId = await credential(this.options.licenseId);
    const deviceId = await credential(this.options.deviceId);
    if (this.options.ticketReader) return this.options.ticketReader(packId, releaseId, licenseId ?? '', deviceId ?? '');
    if (!licenseId?.trim()) throw new Error('A licenseId provider is required to request a pack download ticket');
    const resolvedDeviceId = deviceId ?? await entitlementDeviceId();
    return entitlementDownloadTicket(packId, releaseId, licenseId, resolvedDeviceId);
  }

  private origin(manifest: ProfessionalPackBundleManifest): ProfessionalPackOrigin {
    return {
      packId: manifest.packId,
      version: manifest.version,
      releaseDigest: professionalPackReleaseDigest(manifest),
      checkpointVersion: 1,
    };
  }

  private selectRelease(catalog: PackCatalogResponse, packId: string, releaseId?: string): SelectedRelease {
    const matches = catalog.packs.filter((item) => item.packId === packId);
    if (matches.length !== 1) throw new Error(matches.length ? `Catalog contains duplicate pack entries: ${packId}` : `Pack is not present in the catalog: ${packId}`);
    const item = matches[0];
    const manifest = assertProfessionalPackBundleManifest(item.latest, {
      hostVersion: this.hostVersion,
      hostApiVersion: this.hostApiVersion,
    });
    if (manifest.packId !== packId || item.publisherId !== manifest.publisherId) throw new Error(`Catalog identity mismatch for ${packId}`);
    if (releaseId !== undefined && manifest.releaseId !== releaseId) throw new Error(`Catalog does not offer the requested compatible release: ${packId}@${releaseId}`);
    if (!isSha256(item.archiveSha256) || !Number.isSafeInteger(item.archiveBytes) || item.archiveBytes <= 0) throw new Error(`Catalog archive identity is invalid for ${packId}`);
    if (item.minimumSafeVersion !== undefined && !parseRolePackSemver(item.minimumSafeVersion)) throw new Error(`Catalog minimumSafeVersion is invalid for ${packId}`);
    return { item, manifest, origin: this.origin(manifest) };
  }

  private transition(
    packId: string,
    status: PackInstallState['status'],
    available?: ProfessionalPackOrigin,
    error?: string,
    progress?: number,
  ): Promise<PackInstallState> {
    return this.repository.transitionState(packId, { status, available, error, progress });
  }

  private async failedState(packId: string, error: unknown): Promise<PackInstallState> {
    const message = errorMessage(error);
    let current: PackInstallState;
    try { current = await this.repository.getState(packId); }
    catch {
      // Do not write an unverified failure over a possibly latched state during a transient read failure.
      try { current = await this.repository.getState(packId); }
      catch { return { packId, status: 'failed', pinned: false, error: message, updatedAt: this.now() }; }
    }
    if (isExecutionLatched(current)) return current;
    try { return await this.transition(packId, 'failed', undefined, message); }
    catch { return { ...current, status: 'failed', progress: undefined, error: message, updatedAt: this.now() }; }
  }

  private async recordOperationFailure(packId: string, error: unknown): Promise<void> {
    let current: PackInstallState;
    try { current = await this.repository.getState(packId); }
    catch {
      // Fail closed when the latch cannot be verified; the original portal error is still surfaced.
      return;
    }
    // Revocation/disablement and an outstanding consent request are decisions, not transient download failures.
    if (isExecutionLatched(current) || current.status === 'awaiting-permission') return;
    await this.transition(packId, 'failed', undefined, errorMessage(error)).catch(() => undefined);
  }

  private async evaluateInstalled(state: PackInstallState, selected: SelectedRelease): Promise<UpdateEvaluation> {
    if (isExecutionLatched(state)) throw new Error(`Pack is ${state.status}: ${state.packId}`);
    const activeOrigin = state.active;
    if (!activeOrigin) throw new Error('Updates are available only for installed packs');
    const active = await this.repository.readActive(state.packId);
    if (!active || active.releaseDigest !== activeOrigin.releaseDigest || active.manifest.version !== activeOrigin.version) {
      throw new Error(`Active pack state cannot be verified: ${state.packId}`);
    }
    if (selected.item.revoked) {
      const message = `Pack release is revoked: ${state.packId}`;
      return { state: await this.transition(state.packId, 'revoked', undefined, message), selected, active, shouldInstall: false, ignorePin: false };
    }
    const minimum = selected.item.minimumSafeVersion;
    const activeUnsafe = minimum !== undefined && compareRolePackVersions(active.manifest.version, minimum) < 0;
    const candidateUnsafe = minimum !== undefined && compareRolePackVersions(selected.manifest.version, minimum) < 0;
    const comparison = compareRolePackVersions(selected.manifest.version, active.manifest.version);
    const changed = comparison > 0 || comparison === 0 && selected.origin.releaseDigest !== activeOrigin.releaseDigest;
    if (activeUnsafe && (!changed || candidateUnsafe)) {
      const message = `Active pack ${state.packId}@${active.manifest.version} is below minimumSafeVersion ${minimum} and no safe update is offered`;
      return { state: await this.transition(state.packId, 'revoked', undefined, message), selected, active, shouldInstall: false, ignorePin: false };
    }
    if (!changed) {
      return { state: await this.transition(state.packId, 'installed', activeOrigin, undefined, 100), selected, active, shouldInstall: false, ignorePin: false };
    }
    const expansion = packPermissionExpansion(active.manifest, selected.manifest);
    if (expansion.expanded) {
      return { state: await this.transition(state.packId, 'awaiting-permission', selected.origin), selected, active, shouldInstall: false, ignorePin: false };
    }
    if (state.pinned && !activeUnsafe) {
      return { state: await this.transition(state.packId, 'installed', selected.origin, undefined, 100), selected, active, shouldInstall: false, ignorePin: false };
    }
    return {
      state: await this.transition(state.packId, 'update-available', selected.origin),
      selected,
      active,
      shouldInstall: true,
      // A catalog-declared security floor is the only portal operation that may override pinning.
      ignorePin: state.pinned === true && activeUnsafe,
    };
  }

  private validateTicket(ticket: PackDownloadTicket, selected: SelectedRelease): void {
    if (!isRecord(ticket) || ticket.packId !== selected.manifest.packId || ticket.releaseId !== selected.manifest.releaseId) {
      throw new Error('Download ticket does not match the selected pack/release');
    }
    if (!isSha256(ticket.archiveSha256) || ticket.archiveSha256 !== selected.item.archiveSha256
      || !Number.isSafeInteger(ticket.archiveBytes) || ticket.archiveBytes !== selected.item.archiveBytes) {
      throw new Error('Download ticket archive size/SHA does not match the catalog');
    }
    const expiresAt = Date.parse(ticket.expiresAt);
    if (!Number.isFinite(expiresAt) || expiresAt <= this.now()) throw new Error('Download ticket is expired or invalid');
  }

  private verifyDownloadedEnvelope(input: unknown, selected: SelectedRelease): void {
    if (!isRecord(input) || !isRecord(input.manifest)) throw new Error('Downloaded envelope.json is invalid');
    const manifest = assertProfessionalPackBundleManifest(input.manifest, {
      hostVersion: this.hostVersion,
      hostApiVersion: this.hostApiVersion,
    });
    if (manifest.packId !== selected.manifest.packId || manifest.releaseId !== selected.manifest.releaseId
      || manifest.version !== selected.manifest.version || this.origin(manifest).releaseDigest !== selected.origin.releaseDigest
      || canonicalJson(manifest) !== canonicalJson(selected.manifest)) {
      throw new Error('Downloaded envelope.json does not match the catalog pack/release');
    }
  }

  private async installSelected(selected: SelectedRelease, ignorePin = false): Promise<PackInstallState> {
    const packId = selected.manifest.packId;
    await this.transition(packId, 'downloading', selected.origin, undefined, 5);
    const ticket = await this.downloadTicket(packId, selected.manifest.releaseId);
    this.validateTicket(ticket, selected);
    const downloaded = await downloadArchive({
      downloadUrl: ticket.downloadUrl,
      archiveBytes: ticket.archiveBytes,
      archiveSha256: ticket.archiveSha256,
      allowedDownloadHosts: normalizeAllowedDownloadHosts(
        typeof this.allowedDownloadHostsSource === 'function'
          ? this.allowedDownloadHostsSource()
          : this.allowedDownloadHostsSource,
      ),
      fetchImpl: this.fetchImpl,
      ...(this.downloadTimeoutMs !== undefined ? { timeoutMs: this.downloadTimeoutMs } : {}),
    });
    await this.transition(packId, 'verifying', selected.origin, undefined, 90);
    const bundle = readPortalBundle(downloaded);
    this.verifyDownloadedEnvelope(bundle.envelope, selected);
    return this.repository.install(bundle.envelope, bundle.archive, { ignorePin });
  }

  private exclusive(packId: string, key: string, operation: () => Promise<PackInstallState>): Promise<PackInstallState> {
    const running = this.inFlight.get(packId);
    if (running) {
      if (running.key === key) return running.promise;
      return Promise.reject(new Error(`Another portal operation is already in flight for ${packId}`));
    }
    const result = operation();
    const tracked = result.then(
      (state) => {
        if (this.inFlight.get(packId)?.promise === tracked) this.inFlight.delete(packId);
        return state;
      },
      (error: unknown) => {
        if (this.inFlight.get(packId)?.promise === tracked) this.inFlight.delete(packId);
        throw error;
      },
    );
    this.inFlight.set(packId, { key, promise: tracked });
    return tracked;
  }

  install(packId: string, releaseId?: string): Promise<PackInstallState> {
    return this.exclusive(packId, `install:${releaseId ?? ''}`, async () => {
      // Paid installation must fail closed before catalog discovery, tickets, or network download.
      await this.assertEntitlement(packId);
      try {
        const selected = this.selectRelease(await this.catalog(), packId, releaseId);
        const current = await this.repository.getState(packId);
        if (current.active) {
          const evaluation = await this.evaluateInstalled(current, selected);
          if (evaluation.state.status === 'revoked') throw new Error(evaluation.state.error ?? `Pack is revoked: ${packId}`);
          if (!evaluation.shouldInstall) return evaluation.state;
          return await this.installSelected(selected, evaluation.ignorePin);
        }
        const minimum = selected.item.minimumSafeVersion;
        if (selected.item.revoked || minimum !== undefined && compareRolePackVersions(selected.manifest.version, minimum) < 0) {
          const message = selected.item.revoked ? `Pack release is revoked: ${packId}` : `Pack release is below minimumSafeVersion: ${packId}`;
          await this.transition(packId, 'revoked', undefined, message);
          throw new Error(message);
        }
        return await this.installSelected(selected);
      } catch (error) {
        await this.recordOperationFailure(packId, error);
        throw error;
      }
    });
  }

  /** Checks only states with an active installed release; catalog-only packs are never installed here. */
  async checkUpdates(): Promise<PackInstallState[]> {
    const active = (await this.repository.listStates()).filter((state) => Boolean(state.active));
    const installed = active.filter((state) => !isExecutionLatched(state));
    // Latched states are returned verbatim without catalog, release-directory, or failure transitions.
    if (!installed.length) return active;
    const catalog = await this.catalog();
    const results = await Promise.allSettled(installed.map(async (state) => {
      const selected = this.selectRelease(catalog, state.packId);
      return (await this.evaluateInstalled(state, selected)).state;
    }));
    const checked = new Map<string, PackInstallState>();
    for (let index = 0; index < results.length; index += 1) {
      const result = results[index];
      const state = installed[index];
      checked.set(state.packId, result.status === 'fulfilled'
        ? result.value
        : await this.failedState(state.packId, result.reason));
    }
    return active.map((state) => isExecutionLatched(state) ? state : checked.get(state.packId) ?? state);
  }

  update(packId: string, releaseId?: string): Promise<PackInstallState> {
    return this.exclusive(packId, `update:${releaseId ?? ''}`, async () => {
      const current = await this.repository.getState(packId);
      if (!current.active) throw new Error(`Cannot update a pack that is not installed: ${packId}`);
      try {
        const selected = this.selectRelease(await this.catalog(), packId, releaseId);
        const evaluation = await this.evaluateInstalled(current, selected);
        if (evaluation.state.status === 'revoked') throw new Error(evaluation.state.error ?? `Pack is revoked: ${packId}`);
        if (!evaluation.shouldInstall) return evaluation.state;
        await this.assertEntitlement(packId);
        return await this.installSelected(selected, evaluation.ignorePin);
      } catch (error) {
        await this.recordOperationFailure(packId, error);
        throw error;
      }
    });
  }

  /** The persisted awaiting-permission candidate must still be the exact catalog candidate at approval time. */
  approveExpandedUpdate(packId: string, releaseId?: string): Promise<PackInstallState> {
    return this.exclusive(packId, `approve:${releaseId ?? ''}`, async () => {
      const current = await this.repository.getState(packId);
      if (!current.active) throw new Error(`Cannot approve an update for a pack that is not installed: ${packId}`);
      if (current.status !== 'awaiting-permission' || !current.available) throw new Error(`No expanded update is awaiting approval: ${packId}`);
      await this.assertEntitlement(packId);
      try {
        const selected = this.selectRelease(await this.catalog(), packId, releaseId ?? undefined);
        if (selected.item.revoked) {
          await this.evaluateInstalled(current, selected);
          throw new Error(`Pack release is revoked: ${packId}`);
        }
        if (selected.origin.version !== current.available.version || selected.origin.releaseDigest !== current.available.releaseDigest) {
          throw new Error('The expanded update changed after it was presented; approval is required for the new candidate');
        }
        const active = await this.repository.readActive(packId);
        if (!active || active.releaseDigest !== current.active.releaseDigest || !packPermissionExpansion(active.manifest, selected.manifest).expanded) {
          throw new Error('The approved candidate no longer expands the active pack permissions');
        }
        const minimum = selected.item.minimumSafeVersion;
        if (minimum !== undefined && compareRolePackVersions(selected.manifest.version, minimum) < 0) {
          await this.evaluateInstalled(current, selected);
          throw new Error(`The approved release is now below minimumSafeVersion: ${packId}`);
        }
        const activeUnsafe = minimum !== undefined && compareRolePackVersions(active.manifest.version, minimum) < 0;
        return await this.installSelected(selected, current.pinned === true && activeUnsafe);
      } catch (error) {
        await this.recordOperationFailure(packId, error);
        throw error;
      }
    });
  }

  /** One isolated automatic-update cycle, also exposed for deterministic host scheduling/tests. */
  runAutoUpdate(): Promise<PackInstallState[]> {
    if (this.autoUpdateInFlight) return this.autoUpdateInFlight;
    const operation = (async () => {
      const checked = await this.checkUpdates();
      const candidates = checked.map((state, index) => ({ state, index })).filter(({ state }) => state.status === 'update-available');
      const settled = await Promise.allSettled(candidates.map(({ state }) => this.update(state.packId)));
      const output = [...checked];
      for (let index = 0; index < settled.length; index += 1) {
        const result = settled[index];
        const target = candidates[index].index;
        if (result.status === 'fulfilled') output[target] = result.value;
        else {
          const packId = candidates[index].state.packId;
          await this.recordOperationFailure(packId, result.reason);
          output[target] = await this.repository.getState(packId).catch(() => this.failedState(packId, result.reason));
        }
      }
      return output;
    })();
    const tracked = operation.then(
      (states) => {
        if (this.autoUpdateInFlight === tracked) this.autoUpdateInFlight = undefined;
        return states;
      },
      (error: unknown) => {
        if (this.autoUpdateInFlight === tracked) this.autoUpdateInFlight = undefined;
        throw error;
      },
    );
    this.autoUpdateInFlight = tracked;
    return tracked;
  }

  startAutoUpdate(intervalMs: number): void {
    if (!Number.isSafeInteger(intervalMs) || intervalMs <= 0 || intervalMs > 2_147_483_647) throw new Error('Auto-update interval must be a positive safe timer interval');
    this.stop();
    const run = (): void => { void this.runAutoUpdate().catch(() => undefined); };
    run();
    this.autoUpdateTimer = setInterval(run, intervalMs);
    this.autoUpdateTimer.unref();
  }

  stop(): Promise<void> {
    if (this.autoUpdateTimer) clearInterval(this.autoUpdateTimer);
    this.autoUpdateTimer = undefined;
    // Callers that need a quiescent shutdown can wait for the already-started cycle; no new cycle is scheduled.
    return (this.autoUpdateInFlight ?? Promise.resolve([])).then(() => undefined, () => undefined);
  }
}
