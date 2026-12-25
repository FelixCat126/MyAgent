import { createHash, createPublicKey, verify as verifyEd25519, type KeyObject } from 'node:crypto';
import { canonicalJson } from '../../src/features/entitlement/canonical';
import {
  assertProfessionalPackEnvelope,
  canonicalProfessionalPackManifest,
  type PackManifestValidationOptions,
} from '../../src/features/packs/manifest';
import { PROFESSIONAL_PACK_PUBLISHER_ID, type ProfessionalPackBundleManifest, type ProfessionalPackEnvelope, type PackSignature } from '../../src/features/packs/types';

export type PackPublicKeyInput = string | KeyObject;

export interface PackKeyringEntry {
  keyId: string;
  publicKey: PackPublicKeyInput;
  publisherId?: string;
}

export interface VerifiedProfessionalPackContent {
  manifest: ProfessionalPackBundleManifest;
  releaseDigest: string;
}

export interface VerifiedProfessionalPackEnvelope extends VerifiedProfessionalPackContent {
  envelope: ProfessionalPackEnvelope;
  content: VerifiedProfessionalPackContent;
}

interface NormalizedKey {
  key: KeyObject;
  publisherId: string;
}

function normalizePublicKey(input: PackPublicKeyInput): KeyObject {
  let key: KeyObject;
  try { key = typeof input === 'string' ? createPublicKey(input) : createPublicKey(input); }
  catch { throw new Error('Invalid Ed25519 pack public key'); }
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('Pack keyring accepts only Ed25519 public keys');
  if (key.type !== 'public') throw new Error('Pack keyring accepts public keys only');
  return key;
}

function decodeEd25519Signature(value: string): Buffer {
  let signatureBytes: Buffer;
  try { signatureBytes = Buffer.from(value, 'base64'); }
  catch { throw new Error('Pack signature is not valid base64'); }
  if (signatureBytes.length !== 64 || signatureBytes.toString('base64') !== value) {
    throw new Error('Pack signature must be canonical base64 Ed25519');
  }
  return signatureBytes;
}

/** Explicit key IDs prevent an otherwise valid signature from crossing trust domains. */
export class PackKeyring {
  private readonly keys = new Map<string, NormalizedKey>();

  constructor(entries: readonly PackKeyringEntry[] | Record<string, PackPublicKeyInput> = []) {
    if (Array.isArray(entries)) {
      for (const entry of entries) this.add(entry.keyId, entry.publicKey, entry.publisherId);
    } else {
      for (const [keyId, publicKey] of Object.entries(entries)) this.add(keyId, publicKey);
    }
  }

  add(keyId: string, publicKey: PackPublicKeyInput, publisherId: string = PROFESSIONAL_PACK_PUBLISHER_ID): this {
    if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(keyId)) throw new Error('Invalid pack key ID');
    if (publisherId !== PROFESSIONAL_PACK_PUBLISHER_ID) throw new Error('Unsupported pack publisher ID');
    if (this.keys.has(keyId)) throw new Error(`Duplicate pack key ID: ${keyId}`);
    this.keys.set(keyId, { key: normalizePublicKey(publicKey), publisherId });
    return this;
  }

  has(keyId: string): boolean {
    return this.keys.has(keyId);
  }

  verify(manifest: ProfessionalPackBundleManifest, signature: PackSignature): boolean {
    const selected = this.keys.get(signature.keyId);
    if (!selected || selected.publisherId !== manifest.publisherId) throw new Error(`Unknown or untrusted pack signing key: ${signature.keyId}`);
    if (signature.algorithm !== 'Ed25519') throw new Error('Pack signature algorithm must be Ed25519');
    return verifyEd25519(
      null,
      Buffer.from(canonicalProfessionalPackManifest(manifest), 'utf8'),
      selected.key,
      decodeEd25519Signature(signature.value),
    );
  }

  verifyDetached(keyId: string, message: Buffer, signatureBase64: string): boolean {
    const selected = this.keys.get(keyId);
    if (!selected) throw new Error(`未知微规则包签名密钥：${keyId}`);
    return verifyEd25519(null, message, selected.key, decodeEd25519Signature(signatureBase64));
  }
}

export function professionalPackReleaseDigest(manifest: ProfessionalPackBundleManifest): string {
  return createHash('sha256').update(canonicalJson(manifest), 'utf8').digest('hex');
}

export function verifyProfessionalPackEnvelope(
  input: unknown,
  keyring: PackKeyring,
  options: PackManifestValidationOptions = {},
): VerifiedProfessionalPackEnvelope {
  const envelope = assertProfessionalPackEnvelope(input, options);
  if (!keyring.verify(envelope.manifest, envelope.signature)) throw new Error('Professional pack Ed25519 signature verification failed');
  const releaseDigest = professionalPackReleaseDigest(envelope.manifest);
  const manifest = JSON.parse(canonicalJson(envelope.manifest)) as ProfessionalPackBundleManifest;
  const content = { manifest, releaseDigest };
  return { envelope, manifest, releaseDigest, content };
}

export const verifyProfessionalPackBundle = verifyProfessionalPackEnvelope;
export const packReleaseDigest = professionalPackReleaseDigest;
export { PackKeyring as Ed25519PackKeyring };
