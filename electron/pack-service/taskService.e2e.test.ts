// @vitest-environment node
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { zipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { canonicalJson } from '../../src/features/entitlement/canonical';
import type { ProfessionalPackRunInput } from '../../src/features/packs/api';
import type {
  PackExecutionStep,
  PackExecutionDeclaration,
  ProfessionalPackBundleManifest,
  ProfessionalPackEnvelope,
} from '../../src/features/packs/types';
import { TEST_RESEARCHER_ROLE_PACK as RESEARCHER_ROLE_PACK } from '../../src/features/rolePacks/testFixtures';
import type { RolePackManifest } from '../../src/features/rolePacks/types';
import type { RuntimeTask } from '../../src/features/runtime/api';
import {
  PackExecutionExecutor,
  type PackCapabilityBroker,
  type PackExecutionCheckpoint,
  type PackExecutionResult,
  type PackQuickJSExecutor,
} from '../pack-execution';
import {
  CapabilityBroker,
  HostCapabilityRegistry,
} from '../pack-host';
import { executePackEngine } from '../pack-runtime';
import { PackKeyring, ProfessionalPackRepository } from '../packs';
import { TaskLedger } from '../workbench-runtime/taskStore';
import { CapabilityBrokerExecutionAdapter } from './capabilities';
import { FileCapabilityGrantStore } from './grants';
import { deliveryOnlyStepIds, ProfessionalPackTaskService } from './taskService';

const generated = generateKeyPairSync('ed25519', {
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});
const keyring = new PackKeyring([{ keyId: 'pack-service-test', publicKey: generated.publicKey }]);
const ENGINE_ENTRY = 'runtime/index.js';

interface SignedFixture {
  envelope: ProfessionalPackEnvelope;
  archive: Uint8Array;
  manifest: ProfessionalPackBundleManifest;
}

function engine(id: string, outputKey: string, input: PackExecutionStep['input'], requiresReview?: boolean): PackExecutionStep {
  return {
    id,
    title: id,
    kind: 'engine',
    operation: 'run',
    input,
    outputKey,
    ...(requiresReview === undefined ? {} : { requiresReview }),
  };
}

function capability(id: string, outputKey: string, input: PackExecutionStep['input']): PackExecutionStep {
  return { id, title: id, kind: 'capability', capabilityId: 'math.double', input, outputKey };
}

function signedPack(
  steps: PackExecutionStep[],
  version = '1.0.0',
  capabilities = true,
  sensitive = false,
  execution: Partial<Pick<PackExecutionDeclaration, 'operation' | 'purpose' | 'deliveryScope'>> = {},
): SignedFixture {
  const rolePack = structuredClone(RESEARCHER_ROLE_PACK) as RolePackManifest;
  rolePack.id = 'math-pack';
  rolePack.version = version;
  rolePack.permissions = [...new Set([...rolePack.permissions, 'files.read' as const])];
  const code = `
    globalThis.run = (input) => {
      if (input && typeof input === 'object' && !Array.isArray(input)) {
        return {
          output: {
            total: Number(input.a || 0) + Number(input.b || 0),
            text: String(input.text || '').toUpperCase(),
            stage: 'first',
            version: ${JSON.stringify(version)},
          },
          checkpoint: { cursor: 'engine-checkpoint' },
        };
      }
      return { output: { echoed: input } };
    };
  `;
  const data = Buffer.from(code, 'utf8');
  const manifest: ProfessionalPackBundleManifest = {
    schemaVersion: 1,
    packId: 'math-pack',
    version,
    releaseId: `math-pack-${version}`,
    publisherId: 'myagent-official',
    minHostVersion: '1.0.0',
    hostApiVersion: '1.0.0',
    rolePack,
    runtime: {
      kind: 'quickjs',
      apiVersion: '1.0.0',
      entry: ENGINE_ENTRY,
      memoryBytes: 8 * 1024 * 1024,
      timeoutMs: 1_000,
      maxOutputBytes: 64 * 1024,
    },
    workspace: {
      schemaVersion: 1,
      views: [{ id: 'main', label: '数学输入', controls: [{ kind: 'text', id: 'text', label: '文本', path: 'text' }] }],
      actions: [{ id: 'run-math', label: '运行数学包', operation: execution.operation ?? 'run', viewId: 'main' }],
    },
    executions: [{ id: 'main', operation: execution.operation ?? 'run', ...execution, steps }],
    capabilities: capabilities ? [{ id: 'math.double', apiVersion: '1.0.0', permission: 'files.read' }] : [],
    ...(sensitive ? { privacy: { classification: 'sensitive' as const } } : {}),
    files: [{ path: ENGINE_ENTRY, size: data.length, sha256: createHash('sha256').update(data).digest('hex') }],
  };
  const envelope: ProfessionalPackEnvelope = {
    manifest,
    signature: {
      algorithm: 'Ed25519',
      keyId: 'pack-service-test',
      value: sign(null, Buffer.from(canonicalJson(manifest)), generated.privateKey).toString('base64'),
    },
  };
  return { manifest, envelope, archive: zipSync({ [ENGINE_ENTRY]: data }) };
}

function runInput(requestId: string, grantIds?: string[]): ProfessionalPackRunInput {
  return {
    requestId,
    packId: 'math-pack',
    executionId: 'main',
    operation: 'run',
    input: { a: 4, b: 5, text: 'signed' },
    workspaceId: 'workspace-one',
    workflowId: 'research-to-report',
    actionId: 'run-math',
    ...(grantIds ? { grantIds } : {}),
  } as ProfessionalPackRunInput;
}

async function waitStatus(ledger: TaskLedger, taskId: string, statuses: RuntimeTask['status'][]): Promise<RuntimeTask> {
  await vi.waitFor(() => {
    if (ledger.task(taskId).status === 'failed' && !statuses.includes('failed')) throw new Error(ledger.task(taskId).error || '任务失败');
    if (!statuses.includes(ledger.task(taskId).status)) throw new Error(`等待任务状态：${statuses.join(',')}`);
  }, { timeout: 8_000, interval: 20 });
  return ledger.task(taskId);
}

let root = '';
let ledgerFile = '';
let grantFile = '';

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-pack-service-e2e-'));
  ledgerFile = path.join(root, 'runtime.json');
  grantFile = path.join(root, 'grants.json');
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

async function installedRepository(fixture: SignedFixture): Promise<ProfessionalPackRepository> {
  const repository = new ProfessionalPackRepository({ root: path.join(root, 'packs'), keyring, hostVersion: '1.4.0' });
  await repository.install(fixture.envelope, fixture.archive);
  return repository;
}

function entitlementChecker(state: { entitled: boolean; calls: string[] }) {
  return async (packId: string): Promise<void> => {
    state.calls.push(packId);
    if (!state.entitled) throw Object.assign(new Error('数学职业包订阅已欠费'), { code: 'ENTITLEMENT_REQUIRED' });
  };
}

function realCapability(options: {
  repository: ProfessionalPackRepository;
  grants: FileCapabilityGrantStore;
  entitled: () => Promise<void>;
  onExecute?: () => void;
}): PackCapabilityBroker {
  const registry = new HostCapabilityRegistry();
  registry.register<number, { value: number }>({
    capabilityId: 'math.double',
    apiVersion: '1.0.0',
    permission: 'files.read',
    validateInput: (input) => {
      if (typeof input !== 'number' || !Number.isFinite(input)) throw new Error('number required');
      return input;
    },
    execute: (input) => {
      options.onExecute?.();
      return { value: input * 2 };
    },
  });
  const broker = new CapabilityBroker({
    registry,
    grants: options.grants,
    checkPackEntitlement: async () => {
      try { await options.entitled(); return true; }
      catch { return false; }
    },
    getActiveRelease: async (packId) => {
      const active = await options.repository.readActive(packId);
      return active ? {
        releaseDigest: active.origin.releaseDigest,
        declaredPermissions: active.manifest.rolePack.permissions,
        grantedPermissions: active.manifest.rolePack.permissions,
      } : undefined;
    },
  });
  return new CapabilityBrokerExecutionAdapter(broker);
}

describe('ProfessionalPackTaskService signed-pack end to end', () => {
  it('validates draft contexts without creating tasks or bypassing origin, parent and entitlement checks', async () => {
    const fixture = signedPack([engine('prepare', 'prepared', { kind: 'reference', source: 'input', path: '$' })]);
    const repository = await installedRepository(fixture);
    const origin = (await repository.getState('math-pack')).active!;
    const ledger = new TaskLedger(ledgerFile);
    await ledger.load();
    const grants = new FileCapabilityGrantStore(grantFile);
    const entitlement = { entitled: true, calls: [] as string[] };
    const service = new ProfessionalPackTaskService({
      ledger, repository, checkEntitlement: entitlementChecker(entitlement),
      capabilityBroker: { execute: vi.fn() }, capabilityGrants: grants,
    });
    const key = { packId: 'math-pack', origin, workspaceId: 'workspace-one', taskScope: 'new', viewId: 'main' };
    await expect(service.validateDraftContext(key, { requireEntitlement: true })).resolves.toBeUndefined();
    await expect(service.validateDraftContext({ ...key, viewId: 'missing-view' }, { requireEntitlement: true })).rejects.toMatchObject({ code: 'EXECUTION_NOT_ALLOWED' });
    await expect(service.validateDraftContext({ ...key, origin: { ...origin, releaseDigest: 'b'.repeat(64) } }, { requireEntitlement: true })).rejects.toMatchObject({ code: 'ACTIVE_RELEASE_MISMATCH' });
    expect(ledger.state.tasks).toHaveLength(0);

    const parent = await service.createTask({ ...runInput('draft-parent-task'), expectedOrigin: origin });
    const parentKey = { ...key, taskScope: parent.id };
    await expect(service.validateDraftContext(parentKey, { requireEntitlement: true })).resolves.toBeUndefined();
    await expect(service.validateDraftContext({ ...parentKey, workspaceId: 'workspace-two' }, { requireEntitlement: true })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(ledger.state.tasks).toHaveLength(1);

    entitlement.entitled = false;
    await expect(service.validateDraftContext(key, { requireEntitlement: true })).rejects.toMatchObject({ code: 'ENTITLEMENT_REQUIRED' });
    await expect(service.validateDraftContext(key, { requireEntitlement: false })).resolves.toBeUndefined();
    expect(ledger.state.tasks).toHaveLength(1);
  });

  it('derives delivery purpose and scope from the signed declaration and rejects input overrides on create and resume', async () => {
    const fixture = signedPack([
      engine('prepare', 'prepared', { kind: 'reference', source: 'input', path: '$' }),
    ], '1.0.0', false, false, { operation: 'deliver', purpose: 'delivery', deliveryScope: 'sensitive' });
    const repository = await installedRepository(fixture);
    const origin = (await repository.getState('math-pack')).active!;
    const grants = new FileCapabilityGrantStore(grantFile);
    const ledger = new TaskLedger(ledgerFile);
    await ledger.load();
    const entitlement = { entitled: true, calls: [] as string[] };
    const service = new ProfessionalPackTaskService({
      ledger, repository, checkEntitlement: entitlementChecker(entitlement),
      capabilityBroker: { execute: vi.fn() }, capabilityGrants: grants,
    });
    const request = {
      ...runInput('request-sensitive-delivery'), operation: 'deliver' as const,
      input: { scope: 'redacted-summary' }, expectedOrigin: origin,
    };
    await expect(service.createTask(request)).rejects.toMatchObject({ code: 'EXECUTION_NOT_ALLOWED' });
    expect(ledger.state.tasks).toHaveLength(0);

    const acceptedInput = { ...request, input: { delivery: { scope: 'sensitive-detail' } } };
    const created = await service.createTask(acceptedInput);
    const metadata = JSON.parse(created.prompt!.slice(created.prompt!.indexOf('{')));
    expect(metadata).toMatchObject({ executionPurpose: 'delivery', deliveryScope: 'sensitive' });
    expect((await service.createTask(acceptedInput)).id).toBe(created.id);
    expect((await service.executeTask(created)).status).toBe('completed');
    expect((await service.resume(created.id)).status).toBe('completed');
  });

  it('runs verified QuickJS code and an injected real CapabilityBroker, then binds review confirmation to its fingerprint', async () => {
    const fixture = signedPack([
      engine('prepare', 'prepared', { kind: 'reference', source: 'input', path: '$' }),
      capability('double', 'doubled', { kind: 'step', stepId: 'prepare', path: 'total' }),
      engine('review', 'approval', { kind: 'step', stepId: 'double', path: 'value' }, true),
    ]);
    const repository = await installedRepository(fixture);
    const origin = (await repository.getState('math-pack')).active!;
    const grants = new FileCapabilityGrantStore(grantFile);
    await grants.grant({ id: 'grant-math', packId: 'math-pack', releaseDigest: origin.releaseDigest, capabilityId: 'math.double', createdAt: 1 });
    const ledger = new TaskLedger(ledgerFile);
    await ledger.load();
    const entitlement = { entitled: true, calls: [] as string[] };
    const capabilityBroker = realCapability({
      repository,
      grants,
      entitled: () => entitlementChecker(entitlement)('math-pack'),
    });
    const service = new ProfessionalPackTaskService({
      ledger,
      repository,
      checkEntitlement: entitlementChecker(entitlement),
      capabilityBroker,
      capabilityGrants: grants,
      createReviewId: () => 'review-signed-pack',
    });

    const started = await service.run({ ...runInput('request-run', ['grant-math']), expectedOrigin: origin });
    const waiting = await waitStatus(ledger, started.id, ['awaiting_action']);
    if (!waiting.checkpoint) throw new Error(waiting.error || '等待审核时缺少检查点');
    const pending = (waiting.checkpoint as unknown as PackExecutionCheckpoint).pendingReview!;
    expect(pending).toMatchObject({ reviewId: 'review-signed-pack', stepId: 'review', fingerprint: expect.stringMatching(/^[a-f0-9]{64}$/) });
    expect(waiting.result).toBeUndefined();
    await expect(service.createTask({
      ...runInput('request-parent-still-waiting'), operation: 'deliver', parentTaskId: waiting.id, expectedOrigin: origin,
    })).rejects.toMatchObject({ code: 'PARENT_TASK_NOT_READY' });
    expect(ledger.state.tasks.filter((task) => task.parentTaskId === waiting.id)).toHaveLength(0);

    await expect(service.confirmReview({
      taskId: started.id,
      reviewId: pending.reviewId,
      stepId: pending.stepId,
      fingerprint: '0'.repeat(64),
      reason: '错误指纹不能通过',
    })).rejects.toMatchObject({ code: 'REVIEW_CONFIRMATION_INVALID' });

    // Existing renderer contract only supplies reviewId/reason; the service resolves the persisted fingerprint.
    const completed = await service.confirmReview({ taskId: started.id, reviewId: pending.reviewId, reason: '人工确认计算结果' });
    const result = completed.result as PackExecutionResult;
    expect(completed.status).toBe('completed');
    expect(result.outputs).toEqual({
      prepared: { total: 9, text: 'SIGNED', stage: 'first', version: '1.0.0' },
      doubled: { value: 18 },
      approval: { echoed: 18, approved: true, decision: 'approve', reason: '人工确认计算结果' },
    });
    expect(result.origin).toEqual(origin);

    const duplicate = await service.run({ ...runInput('request-run', ['grant-math']), expectedOrigin: origin });
    expect(duplicate.id).toBe(started.id);
    expect(duplicate.status).toBe('completed');
    await expect(service.run({ ...runInput('request-run', ['grant-math']), input: { a: 1 } }))
      .rejects.toMatchObject({ code: 'REQUEST_CONFLICT' });
  });

  it('rejects a concurrent same-request different-fingerprint create instead of rebinding the winner', async () => {
    const fixture = signedPack([engine('prepare', 'prepared', { kind: 'reference', source: 'input', path: '$' })], '1.0.0', false);
    const repository = await installedRepository(fixture);
    const ledger = new TaskLedger(ledgerFile);
    await ledger.load();
    const grants = new FileCapabilityGrantStore(grantFile);
    let releaseEntitlement!: () => void;
    const gate = new Promise<void>((resolve) => { releaseEntitlement = resolve; });
    const service = new ProfessionalPackTaskService({
      ledger,
      repository,
      checkEntitlement: async () => gate,
      capabilityBroker: { execute: vi.fn<PackCapabilityBroker['execute']>() },
      capabilityGrants: grants,
    });

    const first = service.createTask({ ...runInput('request-concurrent'), input: { a: 1 } });
    const second = service.createTask({ ...runInput('request-concurrent'), input: { a: 2 } });
    releaseEntitlement();
    const results = await Promise.allSettled([first, second]);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find((result): result is PromiseRejectedResult => result.status === 'rejected');
    expect(rejected?.reason).toMatchObject({ code: 'REQUEST_CONFLICT' });
    expect(ledger.state.tasks).toHaveLength(1);
  });

  it('keeps an older selected source grant after A/B replacement and rejects missing or wrong task grant IDs', async () => {
    const fixture = signedPack([
      engine('prepare', 'prepared', { kind: 'reference', source: 'input', path: '$' }),
      capability('double', 'doubled', { kind: 'step', stepId: 'prepare', path: 'total' }),
    ]);
    const repository = await installedRepository(fixture);
    const origin = (await repository.getState('math-pack')).active!;
    const ledger = new TaskLedger(ledgerFile);
    await ledger.load();
    const grants = new FileCapabilityGrantStore(grantFile);
    for (const id of ['grant-A', 'grant-B']) {
      await grants.grant({
        id, packId: 'math-pack', releaseDigest: origin.releaseDigest, capabilityId: 'math.double', createdAt: 1,
        sourcePaths: [path.join(root, `${id}.xlsx`)], outputRoot: root,
      });
    }
    const entitlement = { entitled: true, calls: [] as string[] };
    const service = new ProfessionalPackTaskService({
      ledger, repository, checkEntitlement: entitlementChecker(entitlement),
      capabilityBroker: realCapability({ repository, grants, entitled: () => entitlementChecker(entitlement)('math-pack') }),
      capabilityGrants: grants,
    });

    const allowed = await service.createTask({ ...runInput('request-grant-A', ['grant-A']), expectedOrigin: origin });
    await expect(service.resume(allowed.id)).resolves.toMatchObject({ status: 'completed' });
    for (const [requestId, grantIds] of [['request-grant-missing', undefined], ['request-grant-wrong', ['grant-unknown']]] as const) {
      const task = await service.createTask({ ...runInput(requestId, grantIds as string[] | undefined), expectedOrigin: origin });
      await expect(service.resume(task.id)).rejects.toMatchObject({ code: 'STEP_FAILED', message: expect.stringContaining('grantIds') });
    }
  });

  it('recovers a durable prefix with a reloaded ledger and persistent grants, without repeating the engine step', async () => {
    const fixture = signedPack([
      engine('prepare', 'prepared', { kind: 'reference', source: 'input', path: '$' }),
      capability('double', 'doubled', { kind: 'step', stepId: 'prepare', path: 'total' }),
    ]);
    const repository = await installedRepository(fixture);
    const origin = (await repository.getState('math-pack')).active!;
    const grants = new FileCapabilityGrantStore(grantFile);
    await grants.grant({ id: 'grant-recovery', packId: 'math-pack', releaseDigest: origin.releaseDigest, capabilityId: 'math.double', createdAt: 1 });
    const entitlement = { entitled: true, calls: [] as string[] };
    let crashCapability = true;
    const quickJS = vi.fn<PackQuickJSExecutor>((request) => executePackEngine(request));
    const firstLedger = new TaskLedger(ledgerFile);
    await firstLedger.load();
    const firstService = new ProfessionalPackTaskService({
      ledger: firstLedger,
      repository,
      checkEntitlement: entitlementChecker(entitlement),
      capabilityBroker: realCapability({
        repository,
        grants,
        entitled: () => entitlementChecker(entitlement)('math-pack'),
        onExecute: () => { if (crashCapability) throw new Error('simulated host crash'); },
      }),
      capabilityGrants: grants,
      quickJSExecutor: quickJS,
    });
    const started = await firstService.run(runInput('request-recovery', ['grant-recovery']));
    await waitStatus(firstLedger, started.id, ['failed']);
    expect((firstLedger.task(started.id).checkpoint as unknown as PackExecutionCheckpoint).completedStepIds).toEqual(['prepare']);
    expect(quickJS).toHaveBeenCalledTimes(1);

    crashCapability = false;
    const recoveredLedger = new TaskLedger(ledgerFile);
    await recoveredLedger.load();
    const reloadedGrants = new FileCapabilityGrantStore(grantFile);
    expect((await reloadedGrants.list()).map((grant) => grant.id)).toEqual(['grant-recovery']);
    const recoveredService = new ProfessionalPackTaskService({
      ledger: recoveredLedger,
      repository,
      checkEntitlement: entitlementChecker(entitlement),
      capabilityBroker: realCapability({
        repository,
        grants: reloadedGrants,
        entitled: () => entitlementChecker(entitlement)('math-pack'),
      }),
      capabilityGrants: reloadedGrants,
      quickJSExecutor: quickJS,
    });
    const completed = await recoveredService.resume(started.id);
    expect(completed.status).toBe('completed');
    expect((completed.result as PackExecutionResult).outputs.doubled).toEqual({ value: 18 });
    expect(quickJS).toHaveBeenCalledTimes(1);
  });

  it('cancels an in-flight injected capability and does not restart it for a duplicate requestId', async () => {
    const fixture = signedPack([
      engine('prepare', 'prepared', { kind: 'reference', source: 'input', path: '$' }),
      capability('wait', 'waiting', { kind: 'step', stepId: 'prepare', path: 'total' }),
    ]);
    const repository = await installedRepository(fixture);
    const ledger = new TaskLedger(ledgerFile);
    await ledger.load();
    const entitlement = { entitled: true, calls: [] as string[] };
    const calls: string[] = [];
    const capabilityBroker: PackCapabilityBroker = {
      execute: ({ idempotencyKey, signal }) => {
        calls.push(idempotencyKey);
        return new Promise((_, reject) => {
          const abort = () => reject(Object.assign(new Error('已取消'), { code: 'ABORTED' }));
          if (signal.aborted) abort();
          else signal.addEventListener('abort', abort, { once: true });
        });
      },
    };
    const service = new ProfessionalPackTaskService({
      ledger,
      repository,
      checkEntitlement: entitlementChecker(entitlement),
      capabilityBroker,
    });
    const started = await service.run(runInput('request-cancel'));
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    await service.cancel(started.id);
    const cancelled = await waitStatus(ledger, started.id, ['cancelled']);
    expect((cancelled.checkpoint as unknown as PackExecutionCheckpoint).completedStepIds).toEqual(['prepare']);

    const repeated = await service.run(runInput('request-cancel'));
    expect(repeated.status).toBe('cancelled');
    expect(calls).toHaveLength(1);
  });

  it('stops for unpaid entitlement and resumes only after an explicit manual call', async () => {
    const fixture = signedPack([
      engine('prepare', 'prepared', { kind: 'reference', source: 'input', path: '$' }),
    ], '1.0.0', false);
    const repository = await installedRepository(fixture);
    const ledger = new TaskLedger(ledgerFile);
    await ledger.load();
    const entitlement = { entitled: true, calls: [] as string[] };
    const quickJS = vi.fn<PackQuickJSExecutor>((request) => executePackEngine(request));
    const service = new ProfessionalPackTaskService({
      ledger,
      repository,
      checkEntitlement: entitlementChecker(entitlement),
      capabilityBroker: { execute: vi.fn() },
      quickJSExecutor: quickJS,
    });
    const queued = await service.createTask(runInput('request-unpaid'));
    entitlement.entitled = false;
    const started = await service.resume(queued.id);
    const waiting = await waitStatus(ledger, started.id, ['awaiting_action']);
    expect(waiting.error).toContain('欠费');
    expect(quickJS).not.toHaveBeenCalled();

    const duplicate = await service.run(runInput('request-unpaid'));
    expect(duplicate.status).toBe('awaiting_action');
    expect(quickJS).not.toHaveBeenCalled();
    entitlement.entitled = true;
    const completed = await service.resume(started.id);
    expect(completed.status).toBe('completed');
    expect(quickJS).toHaveBeenCalledTimes(1);

    entitlement.entitled = false;
    await expect(service.createTask(runInput('request-unpaid-at-create'))).rejects.toMatchObject({ code: 'ENTITLEMENT_REQUIRED' });
    expect(ledger.state.tasks.some((task) => task.idempotencyKey?.includes('request-unpaid-at-create'))).toBe(false);
  });

  it('rejects invalid declarations and new work on old origins while resuming an installed original release', async () => {
    const v1 = signedPack([engine('prepare', 'prepared', { kind: 'reference', source: 'input', path: '$' })], '1.0.0', false);
    const repository = await installedRepository(v1);
    const ledger = new TaskLedger(ledgerFile);
    await ledger.load();
    const entitlement = { entitled: true, calls: [] as string[] };
    const quickJS = vi.fn<PackQuickJSExecutor>((request) => executePackEngine(request));
    const service = new ProfessionalPackTaskService({
      ledger,
      repository,
      checkEntitlement: entitlementChecker(entitlement),
      capabilityBroker: { execute: vi.fn() },
      quickJSExecutor: quickJS,
      prepareHostGrants: async (origin) => {
        const installed = await repository.readInstalledRelease(origin);
        if (!installed) throw new Error('任务 origin 不可执行');
      },
    });
    await expect(service.createTask({ ...runInput('bad-execution'), executionId: 'missing' })).rejects.toMatchObject({ code: 'EXECUTION_NOT_ALLOWED' });
    await expect(service.createTask({ ...runInput('bad-operation'), operation: 'deliver' })).rejects.toMatchObject({ code: 'EXECUTION_NOT_ALLOWED' });
    await expect(service.createTask({ ...runInput('bad-workflow'), workflowId: 'missing-workflow' } as ProfessionalPackRunInput)).rejects.toMatchObject({ code: 'EXECUTION_NOT_ALLOWED' });

    const v1Origin = (await repository.getState('math-pack')).active!;
    const queued = await service.createTask({ ...runInput('request-version'), expectedOrigin: v1Origin });
    const v2 = signedPack([engine('prepare', 'prepared', { kind: 'reference', source: 'input', path: '$' })], '2.0.0', false);
    await repository.install(v2.envelope, v2.archive);
    await expect(service.createTask({ ...runInput('request-old-origin-new-work'), expectedOrigin: v1Origin })).rejects.toMatchObject({ code: 'ACTIVE_RELEASE_MISMATCH' });
    const resumed = await service.resume(queued.id);
    expect(resumed.status).toBe('completed');
    expect(quickJS).toHaveBeenCalledTimes(1);
    expect(ledger.task(queued.id).origin).toEqual(v1Origin);
    const child = await service.createTask({ ...runInput('request-child-original'), parentTaskId: queued.id, expectedOrigin: v1Origin });
    expect(child.origin).toEqual(v1Origin);

    await repository.transitionState('math-pack', { status: 'revoked', error: '发布签名已撤回' });
    await expect(service.createTask(runInput('request-revoked'))).rejects.toMatchObject({ code: 'ACTIVE_RELEASE_MISMATCH' });
    expect(quickJS).toHaveBeenCalledTimes(1);
    expect(ledger.task(queued.id).origin).toEqual(v1Origin);
  });

  it('marks tasks sensitive only from the verified manifest privacy declaration', async () => {
    const fixture = signedPack([engine('prepare', 'prepared', { kind: 'reference', source: 'input', path: '$' })], '1.0.0', false, true);
    const repository = await installedRepository(fixture);
    const ledger = new TaskLedger(ledgerFile);
    await ledger.load();
    const entitlement = { entitled: true, calls: [] as string[] };
    const service = new ProfessionalPackTaskService({
      ledger, repository, checkEntitlement: entitlementChecker(entitlement), capabilityBroker: { execute: vi.fn() },
    });
    const started = await service.run(runInput('request-sensitive'));
    await waitStatus(ledger, started.id, ['completed']);
    expect(ledger.task(started.id).sensitive).toBe(true);
  });

  it('registers real runtime executor/canceller functions for main-owned wiring', async () => {
    const fixture = signedPack([engine('prepare', 'prepared', { kind: 'reference', source: 'input', path: '$' })], '1.0.0', false);
    const repository = await installedRepository(fixture);
    const ledger = new TaskLedger(ledgerFile);
    await ledger.load();
    const entitlement = { entitled: true, calls: [] as string[] };
    const service = new ProfessionalPackTaskService({
      ledger,
      repository,
      checkEntitlement: entitlementChecker(entitlement),
      capabilityBroker: { execute: vi.fn() },
    });
    const task = await service.createTask(runInput('request-registration'));
    await ledger.start(task.id);
    const registration = (await import('./taskService')).registerProfessionalPackTaskService;
    let executor: ((task: RuntimeTask) => Promise<void>) | undefined;
    let canceller: ((task: RuntimeTask) => void) | undefined;
    registration(service, {
      registerExecutor: (kind, callback) => { expect(kind).toBe('professional-pack'); executor = callback; },
      registerCanceller: (kind, callback) => { expect(kind).toBe('professional-pack'); canceller = callback; },
    });
    expect(executor).toBeTypeOf('function');
    expect(canceller).toBeTypeOf('function');
    await executor!(ledger.task(task.id));
    expect(ledger.task(task.id).status).toBe('completed');
    canceller!(ledger.task(task.id));
  });

  it('identifies delivery-only intermediates from the signed manifest without dropping shared source steps', () => {
    const input = { kind: 'reference', source: 'input', path: '$' } as const;
    const manifest = { executions: [
      { id: 'run', operation: 'run', steps: [engine('source', 'source', input)] },
      { id: 'review', operation: 'review', steps: [engine('source', 'source', input)] },
      { id: 'deliver', operation: 'deliver', steps: [engine('deliver-render', 'render', input), engine('deliver-publish', 'publish', input)] },
    ] } as unknown as ProfessionalPackBundleManifest;
    expect([...deliveryOnlyStepIds(manifest)].sort()).toEqual(['deliver-publish', 'deliver-render']);
  });
});

// Keep this import-checked: the production executor remains the interpreter used by the service.
expect(PackExecutionExecutor).toBeTypeOf('function');
