import type { EntitlementFeature } from './types';

export const SUBSCRIPTION_PACK_IDS = ['lawyer-cn', 'finance-cn', 'ip-cn', 'medical-research-cn'] as const;
export const BASE_PACK_IDS = ['researcher', 'code-reviewer'] as const;
export type KnownSubscriptionPackId = typeof SUBSCRIPTION_PACK_IDS[number];
/** Keep the built-in names discoverable while allowing signed packs introduced after this app version. */
export type SubscriptionPackId = KnownSubscriptionPackId | (string & {});

const SAFE_PACK_CODE = /^[a-z][a-z0-9._-]{0,63}$/;
const BLOCKED_OBJECT_KEYS = new Set(['__proto__', 'prototype', 'constructor']);
const registeredPackIds = new Set<string>();

export function isSafeEntitlementCode(value: unknown): value is EntitlementFeature {
  return typeof value === 'string' && SAFE_PACK_CODE.test(value) && !BLOCKED_OBJECT_KEYS.has(value);
}

export function assertSafeEntitlementCode(value: unknown): asserts value is EntitlementFeature {
  if (!isSafeEntitlementCode(value)) throw new Error('职业包或授权能力 code 无效');
}

export function isSubscriptionPack(id: string): id is SubscriptionPackId {
  return isSafeEntitlementCode(id) && id !== 'base' && !BASE_PACK_IDS.includes(id as typeof BASE_PACK_IDS[number])
    && (SUBSCRIPTION_PACK_IDS.includes(id as KnownSubscriptionPackId) || registeredPackIds.has(id));
}

/** Base-only built-ins stay free; every other safe pack id has its own signed entitlement. */
export function packEntitlementCode(id: string): EntitlementFeature {
  // The empty id is the legacy "general agent, no pack mounted" sentinel.
  if (!id || id === 'base' || BASE_PACK_IDS.includes(id as typeof BASE_PACK_IDS[number])) return 'base';
  assertSafeEntitlementCode(id);
  return isSubscriptionPack(id) ? id : 'base';
}

export function packConfigurationEntitlementCode(id: string): EntitlementFeature {
  return id === 'lawyer-cn' ? 'legal.pro' : packEntitlementCode(id);
}

export function packDisplayName(id: string): string {
  if (id === 'lawyer-cn') return '法律包';
  if (id === 'finance-cn') return '财税一体包';
  if (id === 'ip-cn') return '知识产权包';
  if (id === 'medical-research-cn') return '医学研究包';
  return '职业能力包';
}

/**
 * Static legacy feature mapping is retained for old lawyer licenses. Other feature ownership is
 * resolved from the verified document by EntitlementService instead of falling back to base.
 */
export function featurePackId(code: EntitlementFeature): SubscriptionPackId | 'base' {
  assertSafeEntitlementCode(code);
  if (code === 'base' || BASE_PACK_IDS.includes(code as typeof BASE_PACK_IDS[number])) return 'base';
  if (code.startsWith('legal.')) return 'lawyer-cn';
  return code;
}

/** Register catalog/installed pack codes for subsequent no-argument store refreshes. */
export function registerPackEntitlementCodes(codes: readonly string[]): EntitlementFeature[] {
  for (const code of codes) {
    if (code === 'base') continue;
    if (!isSafeEntitlementCode(code) || code === 'base' || BASE_PACK_IDS.includes(code as typeof BASE_PACK_IDS[number])) throw new Error(`职业包 code 无效：${String(code)}`);
    registeredPackIds.add(code);
  }
  return packEntitlementCodes();
}

/** Known built-ins plus codes registered by a catalog, installation, or explicit refresh. */
export function packEntitlementCodes(additionalCodes: readonly string[] = []): EntitlementFeature[] {
  const codes = new Set<string>([...SUBSCRIPTION_PACK_IDS, ...registeredPackIds]);
  for (const code of additionalCodes) {
    if (code === 'base') continue;
    if (!isSafeEntitlementCode(code) || code === 'base' || BASE_PACK_IDS.includes(code as typeof BASE_PACK_IDS[number])) throw new Error(`职业包 code 无效：${String(code)}`);
    codes.add(code);
  }
  return [...codes];
}

export function clearRegisteredPackEntitlementCodesForTests(): void {
  registeredPackIds.clear();
}
