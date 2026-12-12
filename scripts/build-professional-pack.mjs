import fs from 'node:fs/promises';
import { constants as fsConstants } from 'node:fs';
import path from 'node:path';
import { createHash, createPrivateKey, createPublicKey, sign } from 'node:crypto';
import { randomUUID } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build as bundleTypeScript } from 'esbuild';
import { zipSync } from 'fflate';

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const PROFESSIONAL_PACKAGES_ROOT = path.join(REPO_ROOT, 'professional-packages');
export const DEFAULT_RELEASE_ROOT = path.join(REPO_ROOT, 'release-packs');
const SIGNER_PATH = fileURLToPath(import.meta.url);
let contractsPromise;

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

/**
 * Load the host's actual TypeScript validators without starting Electron. Local
 * modules are declarations-only so importing capability ID constants cannot run
 * IPC registration or other host top-level side effects.
 */
export async function loadPackBuildContracts() {
  if (!contractsPromise) {
    contractsPromise = (async () => {
      const result = await bundleTypeScript({
        stdin: {
          contents: `
            export { canonicalJson } from './src/features/entitlement/canonical.ts';
            export { assertProfessionalPackBundleManifest, canonicalProfessionalPackManifest } from './src/features/packs/manifest.ts';
            export { isProfessionalPackId } from './src/features/packs/paths.ts';
            export { PROFESSIONAL_PACK_HOST_API_VERSION } from './src/features/packs/types.ts';
            export { parseRolePackSemver } from './src/features/rolePacks/semver.ts';
            export { PackKeyring, professionalPackReleaseDigest, verifyProfessionalPackEnvelope } from './electron/packs/signature.ts';
            export { verifyProfessionalPackArchive } from './electron/packs/archive.ts';
            export { readPortalBundle } from './electron/pack-portal/bundle.ts';
            export { PACK_CAPABILITY_ADAPTER_IDS } from './electron/pack-capability-adapters/index.ts';
            export { LEGAL_PACK_CAPABILITY_ADAPTER_IDS } from './electron/pack-capability-adapters/legal.ts';
          `,
          resolveDir: REPO_ROOT,
          sourcefile: 'professional-pack-build-contracts.ts',
        },
        bundle: true,
        write: false,
        platform: 'node',
        format: 'esm',
        target: 'node20',
        packages: 'external',
        treeShaking: true,
        plugins: [{
          name: 'myagent-host-declarations-only',
          setup(build) {
            build.onResolve({ filter: /^[^./]/ }, (args) => ({ path: args.path, external: true, sideEffects: false }));
            build.onResolve({ filter: /^\.{1,2}\// }, async (args) => {
              const unresolved = path.resolve(args.resolveDir, args.path);
              const candidates = [unresolved, `${unresolved}.ts`, `${unresolved}.tsx`, path.join(unresolved, 'index.ts')];
              if (/\.[cm]?js$/.test(unresolved)) candidates.push(unresolved.replace(/\.[cm]?js$/, '.ts'));
              for (const candidate of candidates) {
                const stat = await fs.stat(candidate).catch(() => undefined);
                if (stat?.isFile()) return { path: candidate, sideEffects: false };
              }
              return undefined;
            });
          },
        }],
      });
      const source = result.outputFiles[0]?.text;
      if (!source) throw new Error('无法加载职业包宿主校验模块');
      return import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
    })().catch((error) => {
      contractsPromise = undefined;
      throw error;
    });
  }
  return contractsPromise;
}

export async function packManifestValidationOptions(overrides = {}) {
  const contracts = await loadPackBuildContracts();
  const packageJson = JSON.parse(await fs.readFile(path.join(REPO_ROOT, 'package.json'), 'utf8'));
  return {
    hostVersion: overrides.hostVersion ?? packageJson.version,
    hostApiVersion: overrides.hostApiVersion ?? contracts.PROFESSIONAL_PACK_HOST_API_VERSION,
    allowedCapabilityIds: [...new Set([...contracts.PACK_CAPABILITY_ADAPTER_IDS, ...contracts.LEGAL_PACK_CAPABILITY_ADAPTER_IDS])],
    ...overrides,
  };
}

export async function findProfessionalPackManifest(packDirectory) {
  const found = [];
  for (const fileName of ['pack.json', 'manifest.json']) {
    const manifestPath = path.join(packDirectory, fileName);
    const stat = await fs.lstat(manifestPath).catch((error) => {
      if (error.code === 'ENOENT') return undefined;
      throw error;
    });
    if (!stat) continue;
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`职业包 Manifest 必须是普通文件：${manifestPath}`);
    found.push({ fileName, manifestPath });
  }
  if (found.length > 1) throw new Error(`职业包目录只能包含 pack.json 或 manifest.json 之一：${packDirectory}`);
  return found[0];
}

export async function readProfessionalPackManifest(packDirectory) {
  const found = await findProfessionalPackManifest(packDirectory);
  if (!found) throw new Error(`职业包缺少 pack.json 或 manifest.json：${packDirectory}`);
  let manifest;
  try {
    manifest = JSON.parse(await fs.readFile(found.manifestPath, 'utf8'));
  } catch (error) {
    throw new Error(`职业包 Manifest 无法读取：${found.manifestPath}：${error instanceof Error ? error.message : String(error)}`);
  }
  return { ...found, manifest };
}

/** Discovery is for inspection/tour selection only; batch publishing never calls it. */
export async function discoverProfessionalPackSources(packagesRoot = PROFESSIONAL_PACKAGES_ROOT) {
  const root = path.isAbsolute(packagesRoot) ? packagesRoot : path.resolve(REPO_ROOT, packagesRoot);
  const entries = await fs.readdir(root, { withFileTypes: true });
  const discovered = [];
  for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
    if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
    const directory = path.join(root, entry.name);
    if (!await findProfessionalPackManifest(directory)) continue;
    const source = await readProfessionalPackManifest(directory);
    discovered.push({ packId: entry.name, directory, ...source });
  }
  return discovered;
}

export async function resolveProfessionalPackDirectory(packId, packagesRoot = PROFESSIONAL_PACKAGES_ROOT) {
  const { isProfessionalPackId } = await loadPackBuildContracts();
  if (!isProfessionalPackId(packId)) throw new Error(`职业包 ID 无效：${String(packId)}`);
  const root = path.isAbsolute(packagesRoot) ? path.resolve(packagesRoot) : path.resolve(REPO_ROOT, packagesRoot);
  const directory = path.resolve(root, packId);
  if (path.dirname(directory) !== root) throw new Error(`职业包选择必须位于 ${root}`);
  return directory;
}

function assertPackDirectoryIdentity(packDirectory, manifest) {
  const directoryName = path.basename(path.resolve(packDirectory));
  if (manifest?.packId !== directoryName) {
    throw new Error(`职业包 packId 必须与目录名一致：目录 ${directoryName}，Manifest ${String(manifest?.packId)}`);
  }
}

async function readDeclaredRegularFile(packDirectory, descriptor) {
  const segments = descriptor.path.split('/');
  let current = path.resolve(packDirectory);
  for (let index = 0; index < segments.length; index += 1) {
    current = path.join(current, segments[index]);
    const stat = await fs.lstat(current);
    if (stat.isSymbolicLink()) throw new Error(`职业包文件不得经过符号链接：${descriptor.path}`);
    if (index < segments.length - 1 && !stat.isDirectory()) throw new Error(`职业包文件父路径不是目录：${descriptor.path}`);
    if (index === segments.length - 1 && !stat.isFile()) throw new Error(`职业包声明项不是普通文件：${descriptor.path}`);
  }
  const handle = await fs.open(current, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0));
  try {
    const before = await handle.stat();
    const bytes = await handle.readFile();
    const after = await handle.stat();
    if (!before.isFile() || bytes.length !== before.size || after.size !== before.size || after.mtimeMs !== before.mtimeMs) {
      throw new Error(`职业包文件在校验期间发生变化：${descriptor.path}`);
    }
    return bytes;
  } finally {
    await handle.close();
  }
}

/** Full source validation shared by the signer and the signed-tour fixture builder. */
export async function validateProfessionalPackSource(packDirectory, options = {}) {
  const directory = path.isAbsolute(packDirectory) ? path.resolve(packDirectory) : path.resolve(REPO_ROOT, packDirectory);
  const source = await readProfessionalPackManifest(directory);
  assertPackDirectoryIdentity(directory, source.manifest);
  const contracts = await loadPackBuildContracts();
  const validationOptions = await packManifestValidationOptions(options);
  const manifest = contracts.assertProfessionalPackBundleManifest(source.manifest, validationOptions);
  const entries = {};
  for (const descriptor of manifest.files) {
    const bytes = await readDeclaredRegularFile(directory, descriptor);
    if (descriptor.size !== bytes.length || descriptor.sha256 !== sha256(bytes)) {
      throw new Error(`职业包文件大小或哈希不匹配：${descriptor.path}`);
    }
    entries[descriptor.path] = bytes;
  }
  return { ...source, directory, manifest, entries, validationOptions };
}

/**
 * Commit archive and per-release catalog as a pair. Default link-based commit
 * never replaces an existing same-version artifact, including race cases.
 */
export async function writeProfessionalPackRelease({ outputDirectory, version, archive, catalogItem, overwrite = false }) {
  await fs.mkdir(outputDirectory, { recursive: true });
  const archivePath = path.join(outputDirectory, `${version}.myagentpack`);
  const catalogPath = path.join(outputDirectory, `${version}.catalog.json`);
  if (!overwrite) {
    for (const target of [archivePath, catalogPath]) {
      if (await fs.lstat(target).catch((error) => error.code === 'ENOENT' ? undefined : Promise.reject(error))) {
        const error = new Error(`同版本职业包产物已存在，默认拒绝覆盖：${target}`);
        error.code = 'EEXIST';
        throw error;
      }
    }
  }
  const token = `${process.pid}-${randomUUID()}`;
  const temporaryArchive = path.join(outputDirectory, `.${version}.${token}.pack.tmp`);
  const temporaryCatalog = path.join(outputDirectory, `.${version}.${token}.catalog.tmp`);
  let archiveCommitted = false;
  let catalogCommitted = false;
  try {
    await fs.writeFile(temporaryArchive, archive, { flag: 'wx', mode: 0o600 });
    await fs.writeFile(temporaryCatalog, `${JSON.stringify(catalogItem, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
    if (overwrite) {
      await fs.rename(temporaryArchive, archivePath);
      archiveCommitted = true;
      await fs.rename(temporaryCatalog, catalogPath);
      catalogCommitted = true;
    } else {
      await fs.link(temporaryArchive, archivePath);
      archiveCommitted = true;
      await fs.link(temporaryCatalog, catalogPath);
      catalogCommitted = true;
    }
    return { archivePath, catalogPath };
  } catch (error) {
    if (!overwrite && archiveCommitted && !catalogCommitted) await fs.unlink(archivePath).catch(() => undefined);
    if (error.code === 'EEXIST') {
      throw new Error(`同版本职业包产物已存在，默认拒绝覆盖：${archivePath} 或 ${catalogPath}`, { cause: error });
    }
    throw error;
  } finally {
    await fs.rm(temporaryArchive, { force: true });
    await fs.rm(temporaryCatalog, { force: true });
  }
}

export async function buildProfessionalPack({
  packDirectory,
  privateKeyPath = process.env.MYAGENT_PACK_SIGNING_PRIVATE_KEY_PATH,
  keyId = process.env.MYAGENT_PACK_KEY_ID || 'myagent-pack-2026',
  releaseRoot = process.env.MYAGENT_PACK_RELEASE_ROOT || DEFAULT_RELEASE_ROOT,
  overwrite = false,
  now = () => new Date(),
} = {}) {
  if (!packDirectory) throw new Error('Usage: build-professional-pack.mjs [--overwrite] <pack-directory>');
  if (!privateKeyPath) throw new Error('请通过 MYAGENT_PACK_SIGNING_PRIVATE_KEY_PATH 提供外部 Ed25519 私钥路径');
  const directory = path.isAbsolute(packDirectory) ? path.resolve(packDirectory) : path.resolve(REPO_ROOT, packDirectory);
  const prepared = await validateProfessionalPackSource(directory);
  const { manifest, entries, validationOptions } = prepared;
  const contracts = await loadPackBuildContracts();
  const resolvedPrivateKeyPath = path.isAbsolute(privateKeyPath) ? privateKeyPath : path.resolve(REPO_ROOT, privateKeyPath);
  const keyRelativeToPack = path.relative(directory, resolvedPrivateKeyPath);
  if (keyRelativeToPack === '' || (!keyRelativeToPack.startsWith('..') && !path.isAbsolute(keyRelativeToPack))) {
    throw new Error('签名私钥必须位于职业包目录之外');
  }
  const privateKey = createPrivateKey(await fs.readFile(resolvedPrivateKeyPath, 'utf8'));
  if (privateKey.asymmetricKeyType !== 'ed25519') throw new Error('职业包签名私钥必须是 Ed25519');

  const canonicalManifest = contracts.canonicalProfessionalPackManifest(manifest);
  const canonical = JSON.parse(canonicalManifest);
  const inner = zipSync(entries, { level: 6 });
  contracts.verifyProfessionalPackArchive(canonical, inner);
  const envelope = {
    manifest: canonical,
    signature: {
      algorithm: 'Ed25519',
      keyId,
      value: sign(null, Buffer.from(canonicalManifest), privateKey).toString('base64'),
    },
  };
  contracts.verifyProfessionalPackEnvelope(envelope, new contracts.PackKeyring([{ keyId, publicKey: createPublicKey(privateKey).export({ type: 'spki', format: 'pem' }) }]), validationOptions);
  const outer = zipSync({ 'envelope.json': Buffer.from(JSON.stringify(envelope)), 'pack.zip': inner }, { level: 0 });
  contracts.readPortalBundle(outer);
  const outputDirectory = path.join(path.isAbsolute(releaseRoot) ? releaseRoot : path.resolve(REPO_ROOT, releaseRoot), manifest.packId);
  const releaseDigest = contracts.professionalPackReleaseDigest(canonical);
  const catalogItem = {
    packId: manifest.packId,
    name: manifest.rolePack.name,
    description: manifest.rolePack.description,
    publisherId: manifest.publisherId,
    latest: canonical,
    archiveSha256: sha256(outer),
    archiveBytes: outer.length,
    publishedAt: now().toISOString(),
  };
  const { archivePath, catalogPath } = await writeProfessionalPackRelease({
    outputDirectory, version: manifest.version, archive: outer, catalogItem, overwrite,
  });
  return {
    packId: manifest.packId,
    version: manifest.version,
    releaseId: manifest.releaseId,
    outputPath: archivePath,
    catalogPath,
    archiveSha256: catalogItem.archiveSha256,
    archiveBytes: catalogItem.archiveBytes,
    releaseDigest,
  };
}

export function parseSinglePackArguments(argv) {
  let overwrite = false;
  const positional = [];
  for (const argument of argv) {
    if (argument === '--overwrite') overwrite = true;
    else if (argument.startsWith('-')) throw new Error(`未知参数：${argument}`);
    else positional.push(argument);
  }
  if (positional.length !== 1) throw new Error('Usage: build-professional-pack.mjs [--overwrite] <pack-directory>');
  return { packDirectory: positional[0], overwrite };
}

const isMain = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === pathToFileURL(SIGNER_PATH).href;
if (isMain) {
  const args = parseSinglePackArguments(process.argv.slice(2));
  const result = await buildProfessionalPack(args);
  console.log(JSON.stringify(result, null, 2));
}
