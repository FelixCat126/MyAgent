import type { PackCapabilityCall, PackCapabilityGrant, ProfessionalPackOrigin } from '../../src/features/packs/types';
import { authorizeRolePack } from '../../src/features/rolePacks/permissions';
import { CapabilityBrokerError, type CapabilityErrorCode } from './errors';
import { mergeCapabilityGrants } from './grants';
import {
  resolveGrantedNetworkUrl,
  resolveGrantedOutputPath,
  resolveGrantedReadPath,
} from './pathPolicy';
import type { HostCapabilityRegistry } from './registry';
import {
  createTrustedPackContext,
  readTrustedOrigin,
  type TrustedPackContext,
} from './trustedContext';
import type {
  ActivePackRelease,
  CapabilityAccessRequest,
  CapabilityAuditEntry,
  CapabilityGrantStore,
  PackCapabilityClient,
  ResolvedCapabilityAccess,
} from './types';

export interface CapabilityBrokerOptions {
  registry: HostCapabilityRegistry;
  grants: CapabilityGrantStore;
  /** Called on every invocation; false includes expired, unpaid, or revoked entitlements. */
  checkPackEntitlement(packId: string): Promise<boolean>;
  /** Legacy active-release reader for direct host callers. */
  getActiveRelease(packId: string): Promise<ActivePackRelease | undefined>;
  /** Exact task-origin reader; professional tasks use this to resume an installed historical release. */
  getRelease?(origin: ProfessionalPackOrigin): Promise<ActivePackRelease | undefined>;
  audit?(entry: CapabilityAuditEntry): void | Promise<void>;
  /** Additional host-owned deny rules. Capability input cannot change this list. */
  deniedPaths?: readonly string[];
}

function isPlainDataRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value) as object | null;
  if (prototype !== Object.prototype && prototype !== null) return false;
  if (Object.getOwnPropertySymbols(value).length) return false;
  return Object.getOwnPropertyNames(value).every((key) => {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    return Boolean(descriptor && 'value' in descriptor);
  });
}

function parseCall(call: PackCapabilityCall): PackCapabilityCall {
  if (!isPlainDataRecord(call)) throw new CapabilityBrokerError('INVALID_CALL', 'The capability call must be a plain data object');
  if (Object.prototype.hasOwnProperty.call(call, 'origin')
    || Object.prototype.hasOwnProperty.call(call, 'packId')
    || Object.prototype.hasOwnProperty.call(call, 'releaseDigest')) {
    throw new CapabilityBrokerError('ORIGIN_OVERRIDE', 'Capability calls cannot supply or override a pack origin');
  }
  const keys = Object.keys(call);
  if (keys.some((key) => !['capabilityId', 'apiVersion', 'input'].includes(key))
    || typeof call.capabilityId !== 'string' || typeof call.apiVersion !== 'string'
    || !Object.prototype.hasOwnProperty.call(call, 'input')) {
    throw new CapabilityBrokerError('INVALID_CALL', 'The capability call shape is invalid');
  }
  return { capabilityId: call.capabilityId, apiVersion: call.apiVersion, input: call.input };
}

function contextGrant(grant: PackCapabilityGrant): PackCapabilityGrant {
  return Object.freeze({
    ...grant,
    ...(grant.sourcePaths ? { sourcePaths: Object.freeze([...grant.sourcePaths]) as unknown as string[] } : {}),
    ...(grant.hosts ? { hosts: Object.freeze([...grant.hosts]) as unknown as string[] } : {}),
  });
}

export class CapabilityBroker {
  private readonly deniedPaths: readonly string[];

  constructor(private readonly options: CapabilityBrokerOptions) {
    this.deniedPaths = Object.freeze([...(options.deniedPaths ?? [])]);
  }

  createContext(origin: ProfessionalPackOrigin): TrustedPackContext {
    return createTrustedPackContext(origin);
  }

  forPack(origin: ProfessionalPackOrigin, grantIds?: readonly string[]): PackCapabilityClient {
    const context = this.createContext(origin);
    const selected = grantIds === undefined ? undefined : Object.freeze([...new Set(grantIds)]);
    return Object.freeze({
      invoke: <Output = unknown>(call: PackCapabilityCall): Promise<Output> => this.invoke<Output>(context, call, selected),
    });
  }

  private async audit(entry: CapabilityAuditEntry): Promise<void> {
    try {
      await this.options.audit?.(Object.freeze({ ...entry }));
    } catch {
      // Audit sinks never receive content and must not turn a security decision into an allow.
    }
  }

  private async resolveAccess(
    request: CapabilityAccessRequest,
    grant: PackCapabilityGrant,
  ): Promise<ResolvedCapabilityAccess> {
    switch (request.kind) {
      case 'none':
        return { kind: 'none' };
      case 'file.read':
        return resolveGrantedReadPath(request.path, grant.sourcePaths, this.deniedPaths);
      case 'file.write':
        return resolveGrantedOutputPath(request.path, grant.outputRoot, this.deniedPaths);
      case 'network':
        return resolveGrantedNetworkUrl(request.url, grant.hosts);
      default:
        throw new CapabilityBrokerError('INVALID_ACCESS', 'The capability requested an unknown access kind');
    }
  }

  async invoke<Output = unknown>(context: TrustedPackContext, call: PackCapabilityCall, grantIds?: readonly string[]): Promise<Output> {
    // No audit identity is inferred from an untrusted object.
    const origin = readTrustedOrigin(context);
    let auditCapabilityId = 'unknown';
    try {
      const parsed = parseCall(call);
      auditCapabilityId = parsed.capabilityId;
      const definition = this.options.registry.get(parsed.capabilityId, parsed.apiVersion);
      if (!definition) {
        const code = this.options.registry.hasCapabilityId(parsed.capabilityId)
          ? 'API_VERSION_MISMATCH'
          : 'UNKNOWN_CAPABILITY';
        throw new CapabilityBrokerError(code, 'The requested capability/API version is not registered');
      }

      let input: unknown;
      try {
        input = definition.validateInput(parsed.input);
      } catch {
        throw new CapabilityBrokerError('INVALID_INPUT', 'The capability input failed host validation');
      }

      let entitled: boolean;
      try {
        entitled = await this.options.checkPackEntitlement(origin.packId);
      } catch {
        throw new CapabilityBrokerError('ENTITLEMENT_CHECK_FAILED', 'Pack entitlement could not be verified');
      }
      if (!entitled) throw new CapabilityBrokerError('ENTITLEMENT_REQUIRED', 'The pack entitlement is not active');

      let active: ActivePackRelease | undefined;
      try {
        active = this.options.getRelease
          ? await this.options.getRelease(origin)
          : await this.options.getActiveRelease(origin.packId);
      } catch {
        throw new CapabilityBrokerError('ACTIVE_RELEASE_UNAVAILABLE', 'The task origin release could not be verified');
      }
      if (!active || active.releaseDigest !== origin.releaseDigest) {
        throw new CapabilityBrokerError('ACTIVE_RELEASE_MISMATCH', 'The invocation is not for the active release digest');
      }
      if (!Array.isArray(active.declaredPermissions) || !Array.isArray(active.grantedPermissions)) {
        throw new CapabilityBrokerError('ACTIVE_RELEASE_UNAVAILABLE', 'The active release permission state is invalid');
      }
      const authorization = authorizeRolePack(
        { permissions: [...active.declaredPermissions] },
        {
          grantedPermissions: active.grantedPermissions,
          requestedPermissions: [definition.permission],
        },
      );
      if (!authorization.allowed) {
        const code: CapabilityErrorCode = authorization.code;
        throw new CapabilityBrokerError(code, authorization.message);
      }

      let grant: PackCapabilityGrant | undefined;
      try {
        const available = (await this.options.grants.list()).filter((candidate) => candidate.packId === origin.packId
          && candidate.releaseDigest === origin.releaseDigest && candidate.capabilityId === definition.capabilityId);
        if (grantIds === undefined && available.length > 1) {
          throw new CapabilityBrokerError('GRANT_NOT_FOUND', 'Multiple grants match; the host must supply exact task grant IDs');
        }
        const selected = grantIds === undefined ? available : available.filter((candidate) => grantIds.includes(candidate.id));
        if (grantIds !== undefined && selected.length !== new Set(grantIds).size) {
          throw new CapabilityBrokerError('GRANT_NOT_FOUND', 'A task grant ID is missing or bound to another pack, release, or capability');
        }
        grant = selected.length ? mergeCapabilityGrants(selected) : undefined;
      } catch (error) {
        if (error instanceof CapabilityBrokerError) throw error;
        throw new CapabilityBrokerError('GRANT_STORE_FAILED', 'The capability grant could not be read');
      }
      if (!grant) throw new CapabilityBrokerError('GRANT_NOT_FOUND', 'No grant matches this pack, release, capability, and task selection');
      if (grant.packId !== origin.packId || grant.releaseDigest !== origin.releaseDigest
        || grant.capabilityId !== definition.capabilityId) {
        throw new CapabilityBrokerError('GRANT_MISMATCH', 'The grant binding does not match the trusted principal');
      }

      let requestedAccess: CapabilityAccessRequest;
      try {
        requestedAccess = definition.resolveAccess
          ? await definition.resolveAccess(input)
          : { kind: 'none' };
      } catch (error) {
        if (error instanceof CapabilityBrokerError) throw error;
        throw new CapabilityBrokerError('INVALID_ACCESS', 'The capability access request is invalid');
      }
      const access = await this.resolveAccess(requestedAccess, grant);

      try {
        const output = await definition.execute(input, {
          origin,
          grant: contextGrant(grant),
          access: Object.freeze({ ...access }),
        });
        await this.audit({ capabilityId: definition.capabilityId, releaseDigest: origin.releaseDigest, status: 'succeeded' });
        return output as Output;
      } catch (error) {
        if (error instanceof CapabilityBrokerError) throw error;
        throw new CapabilityBrokerError('CAPABILITY_EXECUTION_FAILED', 'The host capability execution failed', error);
      }
    } catch (error) {
      const normalized = error instanceof CapabilityBrokerError
        ? error
        : new CapabilityBrokerError('CAPABILITY_EXECUTION_FAILED', 'The host capability invocation failed');
      await this.audit({
        capabilityId: auditCapabilityId,
        releaseDigest: origin.releaseDigest,
        status: normalized.code === 'CAPABILITY_EXECUTION_FAILED' ? 'failed' : 'denied',
      });
      throw normalized;
    }
  }
}
