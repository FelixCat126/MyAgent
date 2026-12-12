import type { ProfessionalPackOrigin } from '../../src/features/packs/types';
import { isProfessionalPackId, isSha256 } from '../../src/features/packs/paths';
import { CapabilityBrokerError } from './errors';

export interface TrustedPackContext {
  readonly origin: Readonly<ProfessionalPackOrigin>;
}

const trustedContexts = new WeakMap<object, Readonly<ProfessionalPackOrigin>>();

/**
 * Called by the embedding host only after installation/signature verification.
 * WeakMap membership, rather than a caller-visible brand, makes plain objects
 * with self-reported origins unusable as principals.
 */
export function createTrustedPackContext(origin: ProfessionalPackOrigin): TrustedPackContext {
  if (!origin || !isProfessionalPackId(origin.packId) || !isSha256(origin.releaseDigest)
    || typeof origin.version !== 'string' || !origin.version.trim()
    || !Number.isSafeInteger(origin.checkpointVersion) || origin.checkpointVersion < 1) {
    throw new CapabilityBrokerError('UNTRUSTED_ORIGIN', 'The host supplied an invalid pack origin');
  }
  const trustedOrigin = Object.freeze({
    packId: origin.packId,
    version: origin.version,
    releaseDigest: origin.releaseDigest,
    checkpointVersion: origin.checkpointVersion,
  });
  const context = Object.freeze({ origin: trustedOrigin });
  trustedContexts.set(context, trustedOrigin);
  return context;
}

export function readTrustedOrigin(context: TrustedPackContext): Readonly<ProfessionalPackOrigin> {
  if (!context || typeof context !== 'object') {
    throw new CapabilityBrokerError('UNTRUSTED_ORIGIN', 'A host-constructed trusted pack context is required');
  }
  const origin = trustedContexts.get(context);
  if (!origin) {
    throw new CapabilityBrokerError('UNTRUSTED_ORIGIN', 'Self-reported pack origins are not trusted');
  }
  return origin;
}
