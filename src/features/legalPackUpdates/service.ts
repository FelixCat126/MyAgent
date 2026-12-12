import { createPublicKey, verify as verifySignature, createHash, type KeyObject } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { canonicalJson } from '../entitlement/canonical';
import { assertRolePackManifest } from '../rolePacks/manifest';
import { compareRolePackVersions } from '../rolePacks/semver';
import type { LegalPackBundle } from './types';

export interface LegalPackUpdateOptions {
  root: string;
  publicKey: string | KeyObject;
  keyId: string;
  installManifest: (manifest: LegalPackBundle['manifest'], activate: boolean) => Promise<unknown>;
  currentVersion: () => Promise<string>;
}

export class LegalPackUpdateService {
  constructor(private readonly options: LegalPackUpdateOptions) {}

  verifyBundle(input: unknown): LegalPackBundle {
    const bundle = input as LegalPackBundle;
    if (!bundle || bundle.schemaVersion !== 1 || bundle.packId !== 'lawyer-cn' || bundle.apiVersion !== '1.0.0') throw new Error('律师包结构或 API 版本无效');
    if (bundle.manifest?.id !== bundle.packId || bundle.manifest.version !== bundle.version) throw new Error('律师包清单版本与发布版本不一致');
    assertRolePackManifest(bundle.manifest);
    if (!Array.isArray(bundle.resources)) throw new Error('律师包资源列表无效');
    let total = 0;
    for (const resource of bundle.resources) {
      const normalized = path.posix.normalize(resource.path.replace(/\\/g, '/'));
      if (!/^(legal-forms|legal-case-law)\/[a-zA-Z0-9._/-]+$/.test(normalized) || normalized.includes('..') || path.posix.isAbsolute(normalized)) throw new Error('律师包资源路径无效');
      const bytes = Buffer.from(resource.contentBase64, 'base64');
      total += bytes.byteLength;
      if (bytes.byteLength > 2_000_000 || total > 10_000_000) throw new Error('律师包资源超过大小限制');
      if (createHash('sha256').update(bytes).digest('hex') !== resource.sha256) throw new Error(`资源哈希不匹配：${normalized}`);
    }
    if (bundle.signature?.algorithm !== 'Ed25519' || bundle.signature.keyId !== this.options.keyId || !bundle.signature.value) throw new Error('律师包签名算法或密钥标识无效');
    const publicKey = typeof this.options.publicKey === 'string' ? createPublicKey(this.options.publicKey) : this.options.publicKey;
    const { signature, ...payload } = bundle;
    if (!verifySignature(null, Buffer.from(canonicalJson(payload)), publicKey, Buffer.from(signature.value, 'base64'))) throw new Error('律师包签名校验失败');
    return bundle;
  }

  async apply(input: unknown): Promise<{ version: string; updated: boolean }> {
    const bundle = this.verifyBundle(input);
    const current = await this.options.currentVersion();
    if (compareRolePackVersions(bundle.version, current) <= 0) return { version: current, updated: false };
    await this.options.installManifest(bundle.manifest, true);
    const versionRoot = path.join(this.options.root, bundle.version);
    const temporary = `${versionRoot}.tmp-${Date.now()}`;
    await fs.mkdir(temporary, { recursive: true });
    try {
      for (const resource of bundle.resources) {
        const destination = path.join(temporary, resource.path);
        await fs.mkdir(path.dirname(destination), { recursive: true });
        await fs.writeFile(destination, Buffer.from(resource.contentBase64, 'base64'), { mode: 0o600 });
      }
      await fs.rm(versionRoot, { recursive: true, force: true });
      await fs.rename(temporary, versionRoot);
      await fs.writeFile(path.join(this.options.root, 'active.json'), JSON.stringify({ version: bundle.version, root: versionRoot }), { mode: 0o600 });
      return { version: bundle.version, updated: true };
    } finally { await fs.rm(temporary, { recursive: true, force: true }); }
  }
}
