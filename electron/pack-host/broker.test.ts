// @vitest-environment node
import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { PackCapabilityCall } from '../../src/features/packs/types';
import { ROLE_PACK_PERMISSIONS, type RolePackPermission } from '../../src/features/rolePacks/types';
import {
  CapabilityBroker,
  createTrustedPackContext,
  HostCapabilityRegistry,
  InMemoryCapabilityGrantStore,
  registerStandardPackHostCapabilities,
  STANDARD_PACK_CAPABILITY_IDS,
  type CapabilityAuditEntry,
  type ChoosePackFilesResult,
  type ReadPackFileResult,
  type TrustedPackContext,
  type WritePackDocumentResult,
} from './index';

const DIGEST_A = 'a'.repeat(64);
const DIGEST_B = 'b'.repeat(64);
const PACK_ID = 'finance-cn';
const SOURCE_BODY = 'SOURCE-SECRET-BODY-7f3b';
const DOCUMENT_BODY = 'DOCUMENT-SECRET-BODY-91d2';

function origin(releaseDigest = DIGEST_A) {
  return { packId: PACK_ID, version: '1.0.0', releaseDigest, checkpointVersion: 1 };
}

function call(capabilityId: string, input: unknown): PackCapabilityCall {
  return { capabilityId, apiVersion: '1.0.0', input };
}

let fixture = '';
let sourceRoot = '';
let outputRoot = '';
let sourcePath = '';
let outsidePath = '';
let entitled = true;
let activeDigest = DIGEST_A;
let grantedPermissions: RolePackPermission[] = [];
let registry: HostCapabilityRegistry;
let grants: InMemoryCapabilityGrantStore;
let broker: CapabilityBroker;
let context: TrustedPackContext;
let audits: CapabilityAuditEntry[];
let entitlementChecks: string[];
let activeReleaseChecks: string[];
let networkExecutions: string[];

beforeEach(async () => {
  // Keep fixtures in the workspace: the host intentionally blocks macOS /var temp paths.
  fixture = await fs.mkdtemp(path.join(process.cwd(), '.pack-host-test-'));
  sourceRoot = path.join(fixture, 'sources');
  outputRoot = path.join(fixture, 'output');
  sourcePath = path.join(sourceRoot, 'selected.txt');
  outsidePath = path.join(fixture, 'outside.txt');
  await fs.mkdir(sourceRoot);
  await fs.mkdir(outputRoot);
  await fs.writeFile(sourcePath, SOURCE_BODY);
  await fs.writeFile(outsidePath, 'OUTSIDE-SECRET');

  entitled = true;
  activeDigest = DIGEST_A;
  grantedPermissions = [...ROLE_PACK_PERMISSIONS];
  audits = [];
  entitlementChecks = [];
  activeReleaseChecks = [];
  networkExecutions = [];

  registry = new HostCapabilityRegistry();
  registerStandardPackHostCapabilities(registry, {
    chooseFiles: async () => ({ canceled: false, paths: [sourcePath] }),
    renderDocument: async ({ content }) => Buffer.from(`rendered:${content}`, 'utf8'),
  });
  registry.register<{ url: string }, { host: string }>({
    capabilityId: 'network.fetch',
    apiVersion: '1.0.0',
    permission: 'network.read',
    validateInput: (value) => {
      if (!value || typeof value !== 'object' || Array.isArray(value)
        || Object.keys(value).some((key) => key !== 'url')
        || typeof (value as { url?: unknown }).url !== 'string') throw new Error('Invalid URL input');
      return { url: (value as { url: string }).url };
    },
    resolveAccess: (input) => ({ kind: 'network', url: input.url }),
    execute: (_input, execution) => {
      if (execution.access.kind !== 'network') throw new Error('Missing network access');
      networkExecutions.push(execution.access.host);
      return { host: execution.access.host };
    },
  });

  grants = new InMemoryCapabilityGrantStore();
  await grants.grant({
    id: 'grant-choose', packId: PACK_ID, releaseDigest: DIGEST_A,
    capabilityId: STANDARD_PACK_CAPABILITY_IDS.chooseFiles, createdAt: 1,
  });
  await grants.grant({
    id: 'grant-read', packId: PACK_ID, releaseDigest: DIGEST_A,
    capabilityId: STANDARD_PACK_CAPABILITY_IDS.readFile, createdAt: 2, sourcePaths: [sourceRoot],
  });
  await grants.grant({
    id: 'grant-document', packId: PACK_ID, releaseDigest: DIGEST_A,
    capabilityId: STANDARD_PACK_CAPABILITY_IDS.writeDocument, createdAt: 3, outputRoot,
  });
  await grants.grant({
    id: 'grant-network', packId: PACK_ID, releaseDigest: DIGEST_A,
    capabilityId: 'network.fetch', createdAt: 4, hosts: ['api.example.com'],
  });

  broker = new CapabilityBroker({
    registry,
    grants,
    checkPackEntitlement: async (packId) => {
      entitlementChecks.push(packId);
      return entitled;
    },
    getActiveRelease: async (packId) => {
      activeReleaseChecks.push(packId);
      return {
        releaseDigest: activeDigest,
        declaredPermissions: [...ROLE_PACK_PERMISSIONS],
        grantedPermissions: [...grantedPermissions],
      };
    },
    audit: (entry) => { audits.push(entry); },
  });
  context = createTrustedPackContext(origin());
});

afterEach(async () => {
  await fs.rm(fixture, { recursive: true, force: true });
});

describe('professional pack host capability broker', () => {
  it('rejects self-reported identities and top-level origin overrides', async () => {
    const forged = { origin: origin() } as unknown as TrustedPackContext;
    await expect(broker.invoke(forged, call(STANDARD_PACK_CAPABILITY_IDS.readFile, { path: sourcePath })))
      .rejects.toMatchObject({ code: 'UNTRUSTED_ORIGIN' });

    const override = {
      ...call(STANDARD_PACK_CAPABILITY_IDS.readFile, { path: sourcePath }),
      origin: { ...origin(), packId: 'attacker-pack' },
    } as PackCapabilityCall;
    await expect(broker.invoke(context, override)).rejects.toMatchObject({ code: 'ORIGIN_OVERRIDE' });
    expect(entitlementChecks).toHaveLength(0);
  });

  it('rejects a stale active release and never reuses a previous-digest grant', async () => {
    activeDigest = DIGEST_B;
    await expect(broker.invoke(context, call(STANDARD_PACK_CAPABILITY_IDS.readFile, { path: sourcePath })))
      .rejects.toMatchObject({ code: 'ACTIVE_RELEASE_MISMATCH' });

    const nextContext = createTrustedPackContext(origin(DIGEST_B));
    await expect(broker.invoke(nextContext, call(STANDARD_PACK_CAPABILITY_IDS.readFile, { path: sourcePath })))
      .rejects.toMatchObject({ code: 'GRANT_NOT_FOUND' });
  });

  it('authorizes an exact installed historical origin without confusing it with the active release', async () => {
    activeDigest = DIGEST_B;
    const originChecks: string[] = [];
    const exact = new CapabilityBroker({
      registry,
      grants,
      checkPackEntitlement: async () => true,
      getActiveRelease: async () => ({ releaseDigest: activeDigest, declaredPermissions: [...ROLE_PACK_PERMISSIONS], grantedPermissions: [...ROLE_PACK_PERMISSIONS] }),
      getRelease: async (taskOrigin) => {
        originChecks.push(taskOrigin.releaseDigest);
        return { releaseDigest: taskOrigin.releaseDigest, declaredPermissions: [...ROLE_PACK_PERMISSIONS], grantedPermissions: [...ROLE_PACK_PERMISSIONS] };
      },
    });
    const read = await exact.forPack(origin(), ['grant-read']).invoke<ReadPackFileResult>(call(STANDARD_PACK_CAPABILITY_IDS.readFile, {
      path: sourcePath, encoding: 'utf8', maxBytes: 1024,
    }));
    expect(read.data).toBe(SOURCE_BODY);
    expect(originChecks).toEqual([DIGEST_A]);
  });

  it('rejects paths outside source grants and writes outside outputRoot', async () => {
    await expect(broker.invoke(context, call(STANDARD_PACK_CAPABILITY_IDS.readFile, { path: outsidePath })))
      .rejects.toMatchObject({ code: 'PATH_NOT_GRANTED' });
    await expect(broker.invoke(context, call(STANDARD_PACK_CAPABILITY_IDS.writeDocument, {
      path: outsidePath, format: 'md', content: DOCUMENT_BODY,
    }))).rejects.toMatchObject({ code: 'OUTPUT_PATH_DENIED' });
    await expect(broker.invoke(context, call(STANDARD_PACK_CAPABILITY_IDS.writeDocument, {
      path: '../escape.md', format: 'md', content: DOCUMENT_BODY,
    }))).rejects.toMatchObject({ code: 'PATH_TRAVERSAL_DENIED' });
  });

  it('rejects file and directory symlinks even when their targets remain in the grant', async () => {
    const fileLink = path.join(sourceRoot, 'linked.txt');
    const directoryLink = path.join(sourceRoot, 'linked-directory');
    await fs.symlink(sourcePath, fileLink);
    await fs.symlink(sourceRoot, directoryLink);
    await expect(broker.invoke(context, call(STANDARD_PACK_CAPABILITY_IDS.readFile, { path: fileLink })))
      .rejects.toMatchObject({ code: 'PATH_SYMLINK_DENIED' });
    await expect(broker.invoke(context, call(STANDARD_PACK_CAPABILITY_IDS.readFile, {
      path: path.join(directoryLink, 'selected.txt'),
    }))).rejects.toMatchObject({ code: 'PATH_SYMLINK_DENIED' });
  });

  it('requires an exact network host whitelist match', async () => {
    await expect(broker.invoke(context, call('network.fetch', {
      url: 'https://api.example.com.evil.test/data',
    }))).rejects.toMatchObject({ code: 'HOST_NOT_GRANTED' });
    await expect(broker.invoke(context, call('network.fetch', {
      url: 'https://api.example.com:444/data',
    }))).rejects.toMatchObject({ code: 'HOST_NOT_GRANTED' });
    expect(networkExecutions).toHaveLength(0);
  });

  it('denies expired or unpaid pack entitlements before reading active grants', async () => {
    entitled = false;
    await expect(broker.invoke(context, call(STANDARD_PACK_CAPABILITY_IDS.readFile, { path: sourcePath })))
      .rejects.toMatchObject({ code: 'ENTITLEMENT_REQUIRED' });
    expect(activeReleaseChecks).toHaveLength(0);
    expect(audits).toEqual([{
      capabilityId: STANDARD_PACK_CAPABILITY_IDS.readFile,
      releaseDigest: DIGEST_A,
      status: 'denied',
    }]);
  });

  it('requires both declared and explicitly granted role-pack permissions', async () => {
    grantedPermissions = grantedPermissions.filter((permission) => permission !== 'files.read');
    await expect(broker.invoke(context, call(STANDARD_PACK_CAPABILITY_IDS.readFile, { path: sourcePath })))
      .rejects.toMatchObject({ code: 'ROLE_PACK_PERMISSION_DENIED' });
  });

  it('runs file selection, file reading, document output, and allowed network calls', async () => {
    const client = broker.forPack(origin());
    const selection = await client.invoke<ChoosePackFilesResult>(call(
      STANDARD_PACK_CAPABILITY_IDS.chooseFiles,
      { multiple: false, accept: ['txt'] },
    ));
    expect(selection.canceled).toBe(false);
    expect(selection.files[0]).toMatchObject({ path: await fs.realpath(sourcePath), name: 'selected.txt' });

    const read = await client.invoke<ReadPackFileResult>(call(STANDARD_PACK_CAPABILITY_IDS.readFile, {
      path: sourcePath, encoding: 'utf8', maxBytes: 1024,
    }));
    expect(read.data).toBe(SOURCE_BODY);

    const document = await client.invoke<WritePackDocumentResult>(call(
      STANDARD_PACK_CAPABILITY_IDS.writeDocument,
      { path: 'result.md', format: 'md', content: DOCUMENT_BODY },
    ));
    expect(document.bytes).toBeGreaterThan(0);
    expect(await fs.readFile(path.join(outputRoot, 'result.md'), 'utf8')).toBe(DOCUMENT_BODY);

    await expect(client.invoke(call('network.fetch', { url: 'https://api.example.com/data' })))
      .resolves.toEqual({ host: 'api.example.com' });
    expect(networkExecutions).toEqual(['api.example.com']);
    expect(entitlementChecks).toEqual([PACK_ID, PACK_ID, PACK_ID, PACK_ID]);
    expect(activeReleaseChecks).toEqual([PACK_ID, PACK_ID, PACK_ID, PACK_ID]);
    expect(audits.map((entry) => entry.status)).toEqual(['succeeded', 'succeeded', 'succeeded', 'succeeded']);
  });

  it('audits only capability, digest, and result status without sensitive content', async () => {
    await broker.invoke(context, call(STANDARD_PACK_CAPABILITY_IDS.readFile, { path: sourcePath }));
    await expect(broker.invoke(context, call('network.fetch', {
      url: 'https://unauthorized.example/private?q=secret',
    }))).rejects.toMatchObject({ code: 'HOST_NOT_GRANTED' });

    expect(audits).toEqual([
      { capabilityId: STANDARD_PACK_CAPABILITY_IDS.readFile, releaseDigest: DIGEST_A, status: 'succeeded' },
      { capabilityId: 'network.fetch', releaseDigest: DIGEST_A, status: 'denied' },
    ]);
    for (const entry of audits) expect(Object.keys(entry).sort()).toEqual(['capabilityId', 'releaseDigest', 'status']);
    const serialized = JSON.stringify(audits);
    expect(serialized).not.toContain(SOURCE_BODY);
    expect(serialized).not.toContain(sourcePath);
    expect(serialized).not.toContain('unauthorized.example');
    expect(serialized).not.toContain('secret');
  });
});
