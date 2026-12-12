import path from 'node:path';
import type { PackCapabilityGrant } from '../../src/features/packs/types';
import { isProfessionalPackId, isSha256 } from '../../src/features/packs/paths';
import { isStableCapabilityId } from './registry';
import type { CapabilityGrantStore } from './types';

function cloneGrant(grant: PackCapabilityGrant): PackCapabilityGrant {
  return {
    id: grant.id,
    packId: grant.packId,
    releaseDigest: grant.releaseDigest,
    capabilityId: grant.capabilityId,
    createdAt: grant.createdAt,
    ...(grant.sourcePaths ? { sourcePaths: [...grant.sourcePaths] } : {}),
    ...(grant.outputRoot ? { outputRoot: grant.outputRoot } : {}),
    ...(grant.hosts ? { hosts: [...grant.hosts] } : {}),
  };
}

function frozenGrant(grant: PackCapabilityGrant): PackCapabilityGrant {
  if (grant.sourcePaths) Object.freeze(grant.sourcePaths);
  if (grant.hosts) Object.freeze(grant.hosts);
  return Object.freeze(grant);
}

function validStrings(values: unknown, allowRelative: boolean): values is string[] {
  return Array.isArray(values) && values.length > 0
    && values.every((value) => typeof value === 'string' && value.length > 0 && value.trim() === value
      && (allowRelative || path.isAbsolute(value)))
    && new Set(values).size === values.length;
}

function validateGrant(grant: PackCapabilityGrant): void {
  if (!grant || typeof grant.id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(grant.id)) {
    throw new Error('Grant id is invalid');
  }
  if (!isProfessionalPackId(grant.packId) || !isSha256(grant.releaseDigest)
    || !isStableCapabilityId(grant.capabilityId)) {
    throw new Error('Grant pack, release, or capability binding is invalid');
  }
  if (!Number.isSafeInteger(grant.createdAt) || grant.createdAt < 0) {
    throw new Error('Grant creation time is invalid');
  }
  if (grant.sourcePaths !== undefined && !validStrings(grant.sourcePaths, false)) {
    throw new Error('Grant sourcePaths must be unique absolute paths');
  }
  if (grant.outputRoot !== undefined
    && (typeof grant.outputRoot !== 'string' || !grant.outputRoot || grant.outputRoot.trim() !== grant.outputRoot
      || !path.isAbsolute(grant.outputRoot))) {
    throw new Error('Grant outputRoot must be an absolute path');
  }
  if (grant.hosts !== undefined && (!validStrings(grant.hosts, true)
    || grant.hosts.some((host) => host.includes('*') || /[\\/?#@\s]/.test(host)))) {
    throw new Error('Grant hosts must be unique exact host names');
  }
}

/** Merge only host-resolved grants with the same exact pack/release/capability binding. */
export function mergeCapabilityGrants(grants: readonly PackCapabilityGrant[]): PackCapabilityGrant {
  const [first, ...rest] = grants;
  if (!first) throw new Error('No capability grants to merge');
  if (rest.some((grant) => grant.packId !== first.packId || grant.releaseDigest !== first.releaseDigest
    || grant.capabilityId !== first.capabilityId)) {
    throw new Error('Cannot merge grants with different pack, release, or capability bindings');
  }
  if (new Set(grants.map((grant) => grant.id)).size !== grants.length) throw new Error('Cannot merge duplicate grant IDs');
  const outputRoots = [...new Set(grants.flatMap((grant) => grant.outputRoot ? [grant.outputRoot] : []))];
  if (outputRoots.length > 1) throw new Error('Cannot merge grants with different output roots');
  const sourcePaths = [...new Set(grants.flatMap((grant) => grant.sourcePaths ?? []))].sort();
  const hosts = [...new Set(grants.flatMap((grant) => grant.hosts ?? []))].sort();
  return {
    id: grants.map((grant) => grant.id).sort().join('+'),
    packId: first.packId,
    releaseDigest: first.releaseDigest,
    capabilityId: first.capabilityId,
    createdAt: Math.max(...grants.map((grant) => grant.createdAt)),
    ...(sourcePaths.length ? { sourcePaths } : {}),
    ...(outputRoots[0] ? { outputRoot: outputRoots[0] } : {}),
    ...(hosts.length ? { hosts } : {}),
  };
}

/** Process-local grants. A persistent implementation must retain the same exact binding semantics. */
export class InMemoryCapabilityGrantStore implements CapabilityGrantStore {
  private readonly grants = new Map<string, PackCapabilityGrant>();

  async grant(input: PackCapabilityGrant): Promise<PackCapabilityGrant> {
    validateGrant(input);
    const previous = this.grants.get(input.id);
    if (previous && (previous.packId !== input.packId || previous.releaseDigest !== input.releaseDigest
      || previous.capabilityId !== input.capabilityId)) {
      throw new Error('A grant id cannot be rebound to another principal');
    }
    const stored = frozenGrant(cloneGrant(input));
    this.grants.set(stored.id, stored);
    return cloneGrant(stored);
  }

  async findGrant(
    packId: string,
    releaseDigest: string,
    capabilityId: string,
  ): Promise<PackCapabilityGrant | undefined> {
    const matches = [...this.grants.values()].filter((grant) => grant.packId === packId
      && grant.releaseDigest === releaseDigest && grant.capabilityId === capabilityId);
    if (matches.length > 1) throw new Error('Multiple grants match; an explicit task grant selection is required');
    return matches[0] ? cloneGrant(matches[0]) : undefined;
  }

  async revoke(id: string): Promise<boolean> {
    return this.grants.delete(id);
  }

  async list(): Promise<PackCapabilityGrant[]> {
    return [...this.grants.values()].map(cloneGrant);
  }
}

export { InMemoryCapabilityGrantStore as MemoryCapabilityGrantStore };
