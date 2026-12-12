import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { zipSync } from 'fflate';
import { build } from 'esbuild';
import { canonicalJson } from '../../src/features/entitlement/canonical';
import type { ProfessionalPackBundleManifest, ProfessionalPackOrigin, PackCapabilityGrant } from '../../src/features/packs/types';
import type { RolePackPermission } from '../../src/features/rolePacks/types';
import type { RuntimeTask } from '../../src/features/runtime/api';
import { PackKeyring, ProfessionalPackRepository } from '../packs';
import { CapabilityBroker, HostCapabilityRegistry, mergeCapabilityGrants } from '../pack-host';
import { FileCapabilityGrantStore, ProfessionalPackTaskService } from './index';
import { BrokeredPackCapabilityAdapter, registerPackCapabilityAdapters } from '../pack-capability-adapters';
import { registerLegalPackCapabilityAdapters } from '../pack-capability-adapters/legal';
import { TaskLedger } from '../workbench-runtime/taskStore';

const keys = generateKeyPairSync('ed25519', {
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});
export const testKeyring = new PackKeyring([{ keyId: 'professional-e2e', publicKey: keys.publicKey }]);

export async function createFixtureDir(): Promise<string> {
  return fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-real-packs-')));
}

export async function buildSignedPack(fixture: string, packId: string, entry: string): Promise<{ repository: ProfessionalPackRepository; origin: ProfessionalPackOrigin }> {
  const directory = path.join(process.cwd(), 'professional-packages', packId);
  const manifestFile = packId === 'finance-cn' ? 'pack.json' : 'manifest.json';
  const manifest = JSON.parse(await fs.readFile(path.join(directory, manifestFile), 'utf8')) as ProfessionalPackBundleManifest;
  const engine = await build({
    entryPoints: [path.join(directory, entry)],
    bundle: true,
    format: 'iife',
    platform: 'neutral',
    target: 'es2020',
    write: false,
  });
  const engineBytes = engine.outputFiles[0].contents;
  const entries: Record<string, Uint8Array> = {};
  for (const descriptor of manifest.files) {
    const bytes = descriptor.path.endsWith('.js') ? engineBytes : await fs.readFile(path.join(directory, descriptor.path));
    descriptor.size = bytes.length;
    descriptor.sha256 = createHash('sha256').update(bytes).digest('hex');
    entries[descriptor.path] = bytes;
  }
  const envelope = {
    manifest,
    signature: {
      algorithm: 'Ed25519' as const,
      keyId: 'professional-e2e',
      value: sign(null, Buffer.from(canonicalJson(manifest)), keys.privateKey).toString('base64'),
    },
  };
  const repository = new ProfessionalPackRepository({ root: path.join(fixture, packId, 'repository'), keyring: testKeyring, hostVersion: '1.5.0' });
  await repository.install(envelope, zipSync(entries));
  const origin = (await repository.getState(packId)).active!;
  return { repository, origin };
}

export async function settleTask(ledger: TaskLedger, service: ProfessionalPackTaskService, task: RuntimeTask): Promise<RuntimeTask> {
  let current = ledger.task(task.id);
  for (let index = 0; index < 400; index += 1) {
    if (current.status === 'failed') {
      throw new Error(`${current.steps.at(-1)?.key ?? 'unknown'}: ${current.steps.at(-1)?.error || current.error || '职业包任务失败'}`);
    }
    if (current.status === 'completed') return current;
    if (current.status === 'awaiting_action') {
      const pending = (current.checkpoint as { pendingReview?: { reviewId: string } } | undefined)?.pendingReview;
      if (!pending) throw new Error(current.error || '任务等待人工操作');
      current = await service.confirmReview({ taskId: current.id, reviewId: pending.reviewId, reason: '端到端人工验收' });
      continue;
    }
    await new Promise((resolve) => setTimeout(resolve, 30));
    current = ledger.task(task.id);
  }
  throw new Error(`职业包任务未完成：${current.status} ${current.error ?? ''}`);
}

export async function createPackService(fixture: string, packId: string, sourcePaths: string[] = []) {
  const entry = ['finance-cn', 'ip-cn'].includes(packId) ? 'engine.ts' : 'src/engine.ts';
  const built = await buildSignedPack(fixture, packId, entry);
  const outputRoot = path.join(fixture, packId, 'output');
  await fs.mkdir(outputRoot, { recursive: true });
  const ledger = new TaskLedger(path.join(fixture, packId, 'runtime.json'));
  await ledger.load();
  const grants = new FileCapabilityGrantStore(path.join(fixture, packId, 'grants.json'));
  const registry = new HostCapabilityRegistry();
  const readReleaseFile = async (origin: ProfessionalPackOrigin, resourcePath: string) => {
    const releases = await built.repository.listReleases(origin.packId);
    const release = releases.find((candidate) => candidate.origin.releaseDigest === origin.releaseDigest);
    const file = release?.files.find((candidate) => candidate.path === resourcePath);
    if (!file) throw new Error(`缺少资源 ${resourcePath}`);
    return file.data;
  };
  registerPackCapabilityAdapters(registry, {
    readReleaseFile,
    getSourceGrant: async (origin, capabilityId, grantIds) => {
      const selected = (await grants.list()).filter((grant) => grant.packId === origin.packId
        && grant.releaseDigest === origin.releaseDigest && grant.capabilityId === capabilityId
        && grant.sourcePaths && (!grantIds || grantIds.includes(grant.id)));
      if (grantIds?.length && !selected.length) return undefined;
      return selected.length ? mergeCapabilityGrants(selected) : undefined;
    },
  });
  registerLegalPackCapabilityAdapters(registry, {
    readReleaseFile,
    fetchImpl: async (url) => ({ ok: false, status: 503, url: String(url), arrayBuffer: async () => new ArrayBuffer(0) }) as Response,
  });
  const broker = new CapabilityBroker({
    registry,
    grants,
    checkPackEntitlement: async () => true,
    getActiveRelease: async (id) => {
      const active = await built.repository.readActive(id);
      if (!active) return undefined;
      const currentGrants = (await grants.list()).filter((grant) => grant.packId === id && grant.releaseDigest === active.origin.releaseDigest);
      const grantedPermissions = [...new Set(
        currentGrants.map((grant) => registry.list().find((capability) => capability.capabilityId === grant.capabilityId)?.permission).filter(Boolean),
      )] as RolePackPermission[];
      return { releaseDigest: active.origin.releaseDigest, declaredPermissions: active.manifest.rolePack.permissions, grantedPermissions };
    },
  });
  const service = new ProfessionalPackTaskService({
    ledger,
    repository: built.repository,
    checkEntitlement: async () => undefined,
    capabilityBroker: new BrokeredPackCapabilityAdapter(broker),
    capabilityGrants: grants,
    prepareHostGrants: async (origin) => {
      const active = await built.repository.readActive(origin.packId);
      for (const capability of active?.manifest.capabilities ?? []) {
        if (!['files.write', 'documents.write', 'network.read', 'tools.invoke'].includes(capability.permission)) continue;
        const grant: PackCapabilityGrant = {
          id: `host-${capability.id}`,
          packId: origin.packId,
          releaseDigest: origin.releaseDigest,
          capabilityId: capability.id,
          createdAt: 1,
          outputRoot,
          hosts: ['flk.npc.gov.cn', 'court.gov.cn', 'www.court.gov.cn'],
        };
        await grants.grant(grant);
      }
    },
  });
  const grantSources = async (capabilityId: string) => {
    await grants.grant({ id: `selected-${capabilityId}`, packId, releaseDigest: built.origin.releaseDigest, capabilityId, createdAt: 1, sourcePaths, outputRoot });
  };
  return { ...built, service, ledger, grants, broker, outputRoot, grantSources };
}

export async function writeTable(fixture: string, name: string, rows: unknown[][]): Promise<string> {
  const target = path.join(fixture, name);
  const workbook = new ExcelJS.Workbook();
  workbook.addWorksheet('台账').addRows(rows);
  await workbook.xlsx.writeFile(target);
  return target;
}
