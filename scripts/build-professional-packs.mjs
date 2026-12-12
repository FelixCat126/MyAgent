import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  DEFAULT_RELEASE_ROOT,
  PROFESSIONAL_PACKAGES_ROOT,
  REPO_ROOT,
  resolveProfessionalPackDirectory,
} from './build-professional-pack.mjs';

const execFileAsync = promisify(execFile);
const SCRIPT_PATH = fileURLToPath(import.meta.url);
const SINGLE_PACK_SIGNER = path.join(REPO_ROOT, 'scripts', 'build-professional-pack.mjs');
const npmCommand = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const errorMessage = (error) => error instanceof Error ? error.message : String(error);

export function parseBatchPackArguments(argv) {
  const packIds = [];
  let overwrite = false;
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--overwrite') overwrite = true;
    else if (argument === '--pack') {
      const selected = argv[++index];
      if (!selected) throw new Error('--pack 后必须提供职业包 ID');
      packIds.push(selected);
    } else if (argument.startsWith('--pack=')) packIds.push(argument.slice('--pack='.length));
    else if (argument === '--all') throw new Error('批量发布不允许 --all；请逐个明确选择职业包 ID');
    else if (argument.startsWith('-')) throw new Error(`未知参数：${argument}`);
    else packIds.push(argument);
  }
  if (!packIds.length || packIds.some((packId) => !packId)) {
    throw new Error('Usage: build-professional-packs.mjs [--overwrite] <packId> [packId ...]\n只发布显式选择的包，不扫描或自动发布目录内容');
  }
  if (new Set(packIds).size !== packIds.length) throw new Error('批量职业包选择不得包含重复 ID');
  return { packIds, overwrite };
}

export async function runProfessionalPackCheck(packDirectory) {
  return execFileAsync(npmCommand, ['--prefix', packDirectory, 'run', 'check'], {
    cwd: REPO_ROOT,
    env: process.env,
    maxBuffer: 8 * 1024 * 1024,
  });
}

export async function signProfessionalPackForBatch(packDirectory, { overwrite = false, packId, releaseRoot } = {}) {
  const args = [SINGLE_PACK_SIGNER, ...(overwrite ? ['--overwrite'] : []), packDirectory];
  const { stdout } = await execFileAsync(process.execPath, args, {
    cwd: REPO_ROOT,
    env: releaseRoot ? { ...process.env, MYAGENT_PACK_RELEASE_ROOT: releaseRoot } : process.env,
    maxBuffer: 8 * 1024 * 1024,
  });
  const signed = JSON.parse(stdout);
  if (signed.packId !== packId) throw new Error(`签名器返回了错误包身份：${signed.packId}，预期 ${packId}`);
  const catalogItem = JSON.parse(await fs.readFile(signed.catalogPath, 'utf8'));
  if (catalogItem.packId !== packId || catalogItem.latest?.packId !== packId
    || catalogItem.latest?.version !== signed.version || catalogItem.latest?.releaseId !== signed.releaseId) {
    throw new Error(`${packId} 的签名结果与 per-release catalog 不一致`);
  }
  return { ...signed, catalogItem };
}

async function readBatchCatalog(releaseRoot) {
  const catalogPath = path.join(releaseRoot, 'catalog.json');
  let parsed;
  try {
    parsed = JSON.parse(await fs.readFile(catalogPath, 'utf8'));
  } catch (error) {
    if (error && typeof error === 'object' && error.code === 'ENOENT') return { packs: [] };
    throw error;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || !Array.isArray(parsed.packs)
    || parsed.packs.some((item) => !item || typeof item !== 'object' || Array.isArray(item)
      || typeof item.packId !== 'string' || !item.packId)) {
    throw new Error('已有汇总 catalog 格式无效；拒绝丢弃或合并未知内容');
  }
  return parsed;
}

async function writeBatchCatalog(releaseRoot, catalog) {
  await fs.mkdir(releaseRoot, { recursive: true });
  const catalogPath = path.join(releaseRoot, 'catalog.json');
  const temporary = path.join(releaseRoot, `.catalog-${process.pid}-${randomUUID()}.tmp`);
  try {
    await fs.writeFile(temporary, `${JSON.stringify(catalog, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
    await fs.rename(temporary, catalogPath);
  } finally {
    await fs.rm(temporary, { force: true });
  }
  return catalogPath;
}

/**
 * Explicit orchestration only. This function never discovers pack directories;
 * a failed check/sign step is isolated to that selected pack.
 */
export async function orchestrateProfessionalPacks({
  packIds,
  packagesRoot = PROFESSIONAL_PACKAGES_ROOT,
  releaseRoot = DEFAULT_RELEASE_ROOT,
  overwrite = false,
  runCheck = runProfessionalPackCheck,
  signPack = signProfessionalPackForBatch,
  now = () => new Date(),
} = {}) {
  if (!Array.isArray(packIds) || !packIds.length) throw new Error('必须显式选择至少一个职业包');
  if (new Set(packIds).size !== packIds.length) throw new Error('批量职业包选择不得包含重复 ID');
  const resolvedReleaseRoot = path.isAbsolute(releaseRoot) ? releaseRoot : path.resolve(REPO_ROOT, releaseRoot);
  const results = [];
  const catalogItems = [];
  for (const packId of packIds) {
    const result = { packId, check: 'pending', sign: 'pending', status: 'pending' };
    results.push(result);
    let directory;
    try {
      directory = await resolveProfessionalPackDirectory(packId, packagesRoot);
      result.directory = directory;
      await runCheck(directory, { packId });
      result.check = 'passed';
    } catch (error) {
      result.check = 'failed';
      result.sign = 'skipped';
      result.status = 'failed';
      result.error = errorMessage(error);
      continue;
    }
    try {
      const signed = await signPack(directory, { packId, overwrite, releaseRoot: resolvedReleaseRoot });
      result.sign = 'signed';
      result.status = 'signed';
      result.version = signed.version;
      result.releaseId = signed.releaseId;
      result.outputPath = signed.outputPath;
      result.catalogPath = signed.catalogPath;
      result.archiveSha256 = signed.archiveSha256;
      catalogItems.push(signed.catalogItem);
    } catch (error) {
      result.sign = 'failed';
      result.status = 'failed';
      result.error = errorMessage(error);
    }
  }
  const generatedAt = now().toISOString();
  let catalog = { generatedAt, packs: catalogItems };
  let catalogPath;
  if (catalogItems.length) {
    const previous = await readBatchCatalog(resolvedReleaseRoot);
    const merged = new Map(previous.packs.map((item) => [item.packId, item]));
    // Only an actual successful signing result replaces its packId. Failed and
    // unselected entries remain exactly as they were in the total catalog.
    for (const item of catalogItems) merged.set(item.packId, item);
    catalog = { ...previous, generatedAt, packs: [...merged.values()] };
    catalogPath = await writeBatchCatalog(resolvedReleaseRoot, catalog);
  }
  return { ok: results.every((result) => result.status === 'signed'), results, catalog, catalogPath };
}

const isMain = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === pathToFileURL(SCRIPT_PATH).href;
if (isMain) {
  const args = parseBatchPackArguments(process.argv.slice(2));
  const summary = await orchestrateProfessionalPacks(args);
  console.log(JSON.stringify(summary, null, 2));
  if (!summary.ok) process.exitCode = 1;
}
