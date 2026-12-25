export type EntitlementMode = 'community' | 'subscription';
export type SubscriptionPlan = 'monthly' | 'yearly' | 'perpetual' | 'trial';
export type KnownEntitlementFeature = 'base' | 'lawyer-cn' | 'finance-cn' | 'ip-cn' | 'medical-research-cn' | 'legal.intake' | 'legal.pleading' | 'legal.case-law' | 'legal.pro';
/** Signed licenses may introduce new safe pack/feature codes without an application update. */
export type EntitlementFeature = KnownEntitlementFeature | (string & {});
export type EntitlementStatus = 'community' | 'active' | 'grace' | 'offline-valid' | 'expiring-soon' | 'expired' | 'revoked' | 'missing' | 'invalid' | 'unavailable';

export interface LicensePublicKeyEntry {
  keyId: string;
  publicKey: string;
}

export interface AuthSessionTokens {
  accessToken: string;
  refreshToken: string;
  expiresAt: string;
  user?: {
    userId?: string;
    email?: string;
    phone?: string;
  };
}

export interface SubscriptionPlanOffer {
  planCode: string;
  name: string;
  packCodes: string[];
  billingCycle: SubscriptionPlan;
  priceCents: number;
  currency: string;
  seatLimit: number;
  trialDays?: number;
}

export interface SubscriptionOrder {
  orderId: string;
  planCode: string;
  status: 'pending' | 'paid' | 'failed' | 'expired' | 'cancelled';
  amountCents: number;
  currency: string;
  payUrl?: string;
  qrCode?: string;
  expiresAt?: string;
}

export interface RegisteredDevice {
  deviceId: string;
  platform: string;
  appVersion?: string;
  lastSeenAt: string;
  current?: boolean;
  unboundAt?: string;
}

export interface RulepackCatalogItem {
  packId: string;
  ruleSetId: string;
  policyVersion: string;
  effectiveFrom: string;
  effectiveTo?: string;
  payloadSha256: string;
  keyId: string;
}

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
  entitlementSetServerConfig?(arg: { serviceUrl: string; portalUrl?: string }): Promise<{ ok: true; serviceUrl: string }>;
  entitlementAuthSendOtp?(arg: { destination: string; channel: 'email' | 'sms' }): Promise<{ ok: boolean; retryAfterSeconds: number }>;
  entitlementAuthVerifyOtp?(arg: { destination: string; code: string }): Promise<{ ok: true; user?: AuthSessionTokens['user']; expiresAt: string }>;
  entitlementAuthLogout?(): Promise<{ ok: true }>;
  entitlementPlans?(): Promise<SubscriptionPlanOffer[]>;
  entitlementOrderCreate?(arg: { planCode: string; provider: 'wechat' | 'alipay' | 'stripe'; idempotencyKey: string }): Promise<SubscriptionOrder>;
  entitlementOrderGet?(orderId: string): Promise<SubscriptionOrder>;
  entitlementDevicesList?(): Promise<{ seatLimit: number; devices: RegisteredDevice[] }>;
  entitlementDeviceUnbind?(deviceId: string): Promise<{ ok: boolean }>;
  legalPackUpdate(): Promise<{ ok: boolean; updated: boolean; version?: string; message: string }>;
}
