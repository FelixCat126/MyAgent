// @vitest-environment node
import { generateKeyPairSync, sign } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  isOverlayEffectiveAt,
  rulepackPayloadDigest,
  rulepackSigningMessage,
  verifySignedRulepackOverlay,
  type SignedRulepackOverlayEnvelope,
} from './rulepackOverlay';

describe('verifySignedRulepackOverlay (Ed25519 micro-rulepack hot updates)', () => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();

  function signOverlay(payload: Record<string, unknown>): SignedRulepackOverlayEnvelope {
    const unsigned = {
      schemaVersion: 1 as const,
      packId: 'finance-cn',
      ruleSetId: 'CN-TAX-POLICY-2026',
      policyVersion: '2026.2',
      effectiveFrom: '2026-07-01',
      effectiveTo: '2027-12-31',
      keyId: 'test-rule-key',
      payloadSha256: rulepackPayloadDigest(payload),
      payload,
    };
    const signatureBase64 = sign(null, rulepackSigningMessage(unsigned), privateKey).toString('base64');
    return { ...unsigned, signatureBase64 };
  }

  it('accepts a valid Ed25519-signed micro-rulepack JSON overlay', () => {
    const env = signOverlay({ cit: { standardRate: '0.25' } });
    const res = verifySignedRulepackOverlay(env, [{ keyId: 'test-rule-key', publicKeyPem }]);
    expect(res.ok).toBe(true);
  });

  it('rejects tampered payload, forged signature, and unknown keyId', () => {
    const env = signOverlay({ cit: { standardRate: '0.25' } });
    expect(verifySignedRulepackOverlay({ ...env, payload: { cit: { standardRate: '0.15' } } }, [{ keyId: 'test-rule-key', publicKeyPem }]).ok).toBe(false);
    expect(verifySignedRulepackOverlay({ ...env, signatureBase64: Buffer.from('forged').toString('base64') }, [{ keyId: 'test-rule-key', publicKeyPem }]).ok).toBe(false);
    expect(verifySignedRulepackOverlay(env, []).ok).toBe(false);
  });

  it('rejects prototype pollution, mismatched ruleSetId, invalid date ranges, and evaluates effective windows', () => {
    const polluted = JSON.parse('{"__proto__":{"polluted":true}}') as Record<string, unknown>;
    expect(verifySignedRulepackOverlay(signOverlay(polluted), [{ keyId: 'test-rule-key', publicKeyPem }]).ok).toBe(false);
    const badRule = { ...signOverlay({}), ruleSetId: 'WRONG-SET' };
    expect(verifySignedRulepackOverlay(badRule, [{ keyId: 'test-rule-key', publicKeyPem }]).ok).toBe(false);
    const badDates = { ...signOverlay({}), effectiveFrom: '2026-12-01', effectiveTo: '2026-01-01' };
    expect(verifySignedRulepackOverlay(badDates, [{ keyId: 'test-rule-key', publicKeyPem }]).ok).toBe(false);

    expect(isOverlayEffectiveAt({ effectiveFrom: '2026-07-01', effectiveTo: '2026-12-31' }, Date.parse('2026-08-01T00:00:00Z'))).toBe(true);
    expect(isOverlayEffectiveAt({ effectiveFrom: '2026-07-01', effectiveTo: '2026-12-31' }, Date.parse('2026-06-01T00:00:00Z'))).toBe(false);
    expect(isOverlayEffectiveAt({ effectiveFrom: '2026-07-01', effectiveTo: '2026-12-31' }, Date.parse('2027-01-01T00:00:00Z'))).toBe(false);
  });
});
