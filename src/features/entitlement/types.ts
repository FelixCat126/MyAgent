export type EntitlementMode = 'community' | 'subscription';
export type SubscriptionPlan = 'monthly' | 'yearly' | 'perpetual' | 'trial';
export type KnownEntitlementFeature = 'base' | 'lawyer-cn' | 'finance-cn' | 'ip-cn' | 'legal.intake' | 'legal.pleading' | 'legal.case-law' | 'legal.pro';
/** Signed licenses may introduce new safe pack/feature codes without an application update. */
export type EntitlementFeature = KnownEntitlementFeature | (string & {});
export type EntitlementStatus = 'community' | 'active' | 'grace' | 'offline-valid' | 'expiring-soon' | 'expired' | 'revoked' | 'missing' | 'invalid' | 'unavailable';

export interface LicenseEntitlement {
  code: EntitlementFeature;
  plan: SubscriptionPlan;
  status: 'active' | 'expired' | 'revoked';
  validFrom: string;
  expiresAt?: string;
  offlineGraceUntil?: string;
  features: EntitlementFeature[];
}

export interface ProductLicenseDocument {
  schemaVersion: 1;
  licenseId: string;
  product: 'myagent';
  customerId: string;
  deviceId: string;
  entitlements: LicenseEntitlement[];
  issuedAt: string;
  serverTime: string;
  nonce: string;
  signature: {
    algorithm: 'Ed25519';
    keyId: string;
    value: string;
  };
}

export interface EntitlementSnapshot {
  mode: EntitlementMode;
  code: EntitlementFeature;
  status: EntitlementStatus;
  active: boolean;
  plan?: SubscriptionPlan;
  expiresAt?: string;
  offlineGraceUntil?: string;
  message: string;
  /** Local read time; this is not evidence of an online check. */
  lastValidatedAt: number;
  /** Last successful activation/online refresh, persisted separately from the signed document. */
  lastOnlineValidatedAt?: number;
}

export interface EntitlementAPI {
  entitlementDeviceId(): Promise<string>;
  entitlementGet(code: EntitlementFeature): Promise<EntitlementSnapshot>;
  entitlementGetMany(codes: EntitlementFeature[]): Promise<EntitlementSnapshot[]>;
  entitlementActivate(document: unknown, targetCode?: EntitlementFeature): Promise<EntitlementSnapshot>;
  entitlementRefresh(targetCode?: EntitlementFeature): Promise<EntitlementSnapshot>;
  entitlementClear(): Promise<{ ok: true }>;
  entitlementAuthorizeRolePack(id: string): Promise<{ ok: boolean; error?: string; snapshot: EntitlementSnapshot }>;
  entitlementPortal(): Promise<{ ok: boolean; url?: string; error?: string }>;
  entitlementMode(): Promise<{ mode: EntitlementMode; serviceConfigured: boolean }>;
  legalPackUpdate(): Promise<{ ok: boolean; updated: boolean; version?: string; message: string }>;
}
