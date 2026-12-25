import { createHash, verify } from 'node:crypto';

export interface SignedRulepackOverlayEnvelope {
  schemaVersion: 1;
  packId: string;
  ruleSetId: string;
  policyVersion: string;
  effectiveFrom: string;
  effectiveTo?: string;
  keyId: string;
  payloadSha256: string;
  signatureBase64: string;
  payload: Record<string, unknown>;
}

export interface RulepackKeyEntry {
  keyId: string;
  publicKeyPem: string;
}

export interface RulepackDetachedVerifier {
  verifyDetached(keyId: string, message: Buffer, signatureBase64: string): boolean;
}

export const MAX_RULEPACK_OVERLAY_BYTES = 512 * 1024;
export const ALLOWED_OVERLAY_RULESETS = new Map<string, string>([
  ['finance-cn', 'CN-TAX-POLICY-2026'],
  ['ip-cn', 'CN-IP-STANDARDS-2026'],
  ['lawyer-cn', 'CN-LEGAL-STANDARDS-2026'],
  ['medical-research-cn', 'MED-REPORTING-CHECKLISTS-2026'],
]);
const SAFE_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;
const ISO_DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const UNSAFE_JSON_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function hasUnsafeJsonKey(value: unknown, depth = 0): boolean {
  if (depth > 20 || value === null || typeof value !== 'object') return false;
  if (Array.isArray(value)) return value.some((item) => hasUnsafeJsonKey(item, depth + 1));
  const rec = value as Record<string, unknown>;
  for (const key of Object.keys(rec)) {
    if (UNSAFE_JSON_KEYS.has(key)) return true;
    if (hasUnsafeJsonKey(rec[key], depth + 1)) return true;
  }
  return false;
}

export function isOverlayEffectiveAt(
  envelope: Pick<SignedRulepackOverlayEnvelope, 'effectiveFrom' | 'effectiveTo'>,
  nowMs: number = Date.now(),
): boolean {
  if (!ISO_DAY_RE.test(String(envelope.effectiveFrom ?? ''))) return false;
  const fromMs = Date.parse(`${envelope.effectiveFrom}T00:00:00Z`);
  if (!Number.isFinite(fromMs) || fromMs > nowMs) return false;
  if (envelope.effectiveTo !== undefined) {
    if (!ISO_DAY_RE.test(String(envelope.effectiveTo))) return false;
    const toMs = Date.parse(`${envelope.effectiveTo}T23:59:59.999Z`);
    if (!Number.isFinite(toMs) || toMs < nowMs) return false;
  }
  return true;
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const rec = value as Record<string, unknown>;
  return `{${Object.keys(rec).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(rec[k])}`).join(',')}}`;
}

export function rulepackPayloadDigest(payload: Record<string, unknown>): string {
  return createHash('sha256').update(canonicalJson(payload), 'utf8').digest('hex');
}

export function rulepackSigningMessage(envelope: Omit<SignedRulepackOverlayEnvelope, 'signatureBase64'>): Buffer {
  return Buffer.from(
    canonicalJson({
      schemaVersion: envelope.schemaVersion,
      packId: envelope.packId,
      ruleSetId: envelope.ruleSetId,
      policyVersion: envelope.policyVersion,
      effectiveFrom: envelope.effectiveFrom,
      ...(envelope.effectiveTo ? { effectiveTo: envelope.effectiveTo } : {}),
      keyId: envelope.keyId,
      payloadSha256: envelope.payloadSha256,
    }),
    'utf8',
  );
}

/**
 * Verifies a standalone Ed25519-signed micro-rulepack JSON overlay so monthly tax,
 * LPR, Nice classification, or reporting-guideline updates can ship safely without
 * rebuilding the host app or the QuickJS engine bundle.
 */
export function verifySignedRulepackOverlay(
  envelope: SignedRulepackOverlayEnvelope,
  keyring: ReadonlyArray<RulepackKeyEntry> | RulepackDetachedVerifier,
): { ok: true; payloadSha256: string } | { ok: false; error: string } {
  if (!envelope || envelope.schemaVersion !== 1 || !envelope.packId || !envelope.ruleSetId || !envelope.policyVersion) {
    return { ok: false, error: '微规则包信封缺少必填元信息' };
  }
  if (!SAFE_ID_RE.test(envelope.packId) || !SAFE_ID_RE.test(envelope.ruleSetId)) {
    return { ok: false, error: '微规则包 packId 或 ruleSetId 格式无效' };
  }
  const expectedRuleSet = ALLOWED_OVERLAY_RULESETS.get(envelope.packId);
  if (!expectedRuleSet || envelope.ruleSetId !== expectedRuleSet) {
    return { ok: false, error: `微规则包 ${envelope.packId} 不允许覆盖规则集 ${envelope.ruleSetId}` };
  }
  if (!ISO_DAY_RE.test(String(envelope.effectiveFrom ?? ''))) {
    return { ok: false, error: '微规则包 effectiveFrom 必须为 YYYY-MM-DD' };
  }
  if (envelope.effectiveTo !== undefined && (!ISO_DAY_RE.test(String(envelope.effectiveTo)) || envelope.effectiveTo < envelope.effectiveFrom)) {
    return { ok: false, error: '微规则包 effectiveTo 无效或早于 effectiveFrom' };
  }
  if (!envelope.payload || typeof envelope.payload !== 'object' || Array.isArray(envelope.payload)) {
    return { ok: false, error: '微规则包 payload 必须是对象' };
  }
  if (hasUnsafeJsonKey(envelope.payload)) {
    return { ok: false, error: '微规则包 payload 含非法原型污染键名' };
  }
  if (Buffer.byteLength(canonicalJson(envelope.payload), 'utf8') > MAX_RULEPACK_OVERLAY_BYTES) {
    return { ok: false, error: '微规则包 payload 超过 512 KiB 安全上限' };
  }
  const actualDigest = rulepackPayloadDigest(envelope.payload);
  if (actualDigest !== envelope.payloadSha256) {
    return { ok: false, error: '微规则包 payload SHA-256 校验失败' };
  }
  if (typeof envelope.signatureBase64 !== 'string' || !envelope.signatureBase64) {
    return { ok: false, error: '微规则包缺少 Ed25519 签名' };
  }
  try {
    if (!Array.isArray(keyring)) {
      const ok = (keyring as RulepackDetachedVerifier).verifyDetached(
        envelope.keyId,
        rulepackSigningMessage(envelope),
        envelope.signatureBase64,
      );
      return ok ? { ok: true, payloadSha256: actualDigest } : { ok: false, error: '微规则包 Ed25519 验签失败' };
    }
    const key = keyring.find((k) => k.keyId === envelope.keyId);
    if (!key) return { ok: false, error: `未知微规则包签名密钥：${envelope.keyId}` };
    const signatureBytes = Buffer.from(envelope.signatureBase64, 'base64');
    if (signatureBytes.length !== 64 || signatureBytes.toString('base64') !== envelope.signatureBase64) {
      return { ok: false, error: '微规则包 Ed25519 签名格式无效' };
    }
    const ok = verify(
      null,
      rulepackSigningMessage(envelope),
      key.publicKeyPem,
      signatureBytes,
    );
    return ok ? { ok: true, payloadSha256: actualDigest } : { ok: false, error: '微规则包 Ed25519 验签失败' };
  } catch (error) {
    return { ok: false, error: `微规则包验签异常：${error instanceof Error ? error.message : String(error)}` };
  }
}
