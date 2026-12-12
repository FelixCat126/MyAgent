// @vitest-environment node
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  PackExecutionDeclaration,
  PackExecutionStep,
  PackValueExpression,
  ProfessionalPackBundleManifest,
  ProfessionalPackOrigin,
} from '../../src/features/packs/types';
import type { JsonObject, RuntimeTask } from '../../src/features/runtime/api';
import { professionalPackReleaseDigest } from '../packs/signature';
import { TaskLedger } from '../workbench-runtime/taskStore';
import { initialPackExecutionCheckpoint } from './checkpoint';
import { PackExecutionExecutor } from './executor';
import { resolvePackExpression } from './expressions';
import {
  PackExecutionError,
  type PackCapabilityBroker,
  type PackExecutionCheckpoint,
  type PackExecutionResult,
  type PackQuickJSExecutor,
} from './types';

let temporaryRoot = '';
let ledger: TaskLedger;

beforeEach(async () => {
  temporaryRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-pack-execution-'));
  ledger = new TaskLedger(path.join(temporaryRoot, 'runtime.json'));
  await ledger.load();
});

afterEach(async () => {
  await fs.rm(temporaryRoot, { recursive: true, force: true });
});

function bundle(
  steps: PackExecutionStep[],
  capabilities: string[] = [],
  declarationFields: Partial<Pick<PackExecutionDeclaration, 'operation' | 'purpose' | 'deliveryScope'>> = {},
): { manifest: ProfessionalPackBundleManifest; declaration: PackExecutionDeclaration; origin: ProfessionalPackOrigin } {
  const declaration: PackExecutionDeclaration = { id: 'main', operation: 'run', ...declarationFields, steps };
  const manifest = {
    packId: 'finance-test',
    version: '1.0.0',
    executions: [declaration],
    capabilities: capabilities.map((id) => ({ id, apiVersion: '1.0.0', permission: 'files.read' })),
    runtime: { kind: 'quickjs', apiVersion: '1.0.0', entry: 'verified.js', memoryBytes: 8_000_000, timeoutMs: 100, maxOutputBytes: 10_000 },
  } as unknown as ProfessionalPackBundleManifest;
  return {
    manifest,
    declaration,
    origin: { packId: manifest.packId, version: manifest.version, releaseDigest: professionalPackReleaseDigest(manifest), checkpointVersion: 1 },
  };
}

async function createTask(origin: ProfessionalPackOrigin): Promise<RuntimeTask> {
  return ledger.create({ title: '职业包执行测试', kind: 'professional-pack', origin });
}

function engine(id: string, outputKey: string, input: PackValueExpression, requiresReview?: boolean): PackExecutionStep {
  return { id, title: id, kind: 'engine', input, outputKey, ...(requiresReview === undefined ? {} : { requiresReview }) };
}

function capability(id: string, outputKey: string, input: PackValueExpression, requiresReview?: boolean): PackExecutionStep {
  return {
    id,
    title: id,
    kind: 'capability',
    capabilityId: 'documents.read',
    input,
    outputKey,
    ...(requiresReview === undefined ? {} : { requiresReview }),
  };
}

function review(id: string, outputKey: string, input: PackValueExpression): PackExecutionStep {
  return { id, title: id, kind: 'review', input, outputKey };
}

function requestFor(
  task: RuntimeTask,
  fixture: ReturnType<typeof bundle>,
  input: unknown = {},
) {
  return { task, manifest: fixture.manifest, declaration: fixture.declaration, code: 'verified source only', input };
}

function resultOf(task: RuntimeTask): PackExecutionResult {
  return task.result as PackExecutionResult;
}

function checkpointOf(task: RuntimeTask): PackExecutionCheckpoint {
  return task.checkpoint as unknown as PackExecutionCheckpoint;
}

describe('PackExecutionExecutor', () => {
  it('executes sequentially and resolves only literal, input/checkpoint paths, and prior step outputs', async () => {
    const fixture = bundle([
      engine('first', 'firstOutput', { kind: 'reference', source: 'input', path: '$.amounts[0]' }),
      capability('second', 'secondOutput', { kind: 'step', stepId: 'first', path: 'total' }),
      engine('third', 'thirdOutput', { kind: 'reference', source: 'checkpoint', path: 'stepOutputs.first.checkpoint.cursor' }),
      engine('literal', 'literalOutput', { kind: 'literal', value: 'globalThis.process.exit()' }),
    ], ['documents.read']);
    const task = await createTask(fixture.origin);
    const events: string[] = [];
    const quickJSExecutor = vi.fn<PackQuickJSExecutor>(async ({ invocation }) => {
      events.push(`engine:${String(invocation.input)}`);
      if (typeof invocation.input === 'number') {
        return { output: { total: invocation.input * 2 }, checkpoint: { cursor: 'cursor-1' }, warnings: ['kept'] };
      }
      if (invocation.input === 'cursor-1') return { output: { cursor: invocation.input } };
      return { output: { literal: invocation.input } };
    });
    const broker = vi.fn<PackCapabilityBroker['execute']>(async ({ call, idempotencyKey }) => {
      events.push(`capability:${String(call.input)}`);
      expect(idempotencyKey).toBe(`professional-pack:${task.id}:main:second`);
      return { seen: call.input };
    });
    const checkpointSpy = vi.spyOn(ledger, 'checkpoint');
    const executor = new PackExecutionExecutor({ ledger, quickJSExecutor, capabilityBroker: { execute: broker } });

    const completed = await executor.execute(requestFor(task, fixture, { amounts: [6, 99] }));

    expect(events).toEqual(['engine:6', 'capability:12', 'engine:cursor-1', 'engine:globalThis.process.exit()']);
    expect(completed.status).toBe('completed');
    expect(resultOf(completed)).toEqual({
      schemaVersion: 1,
      executionId: task.id,
      origin: fixture.origin,
      outputs: {
        firstOutput: { total: 12 },
        secondOutput: { seen: 12 },
        thirdOutput: { cursor: 'cursor-1' },
        literalOutput: { literal: 'globalThis.process.exit()' },
      },
    });
    expect(checkpointOf(completed).completedStepIds).toEqual(['first', 'second', 'third', 'literal']);
    expect(checkpointOf(completed).stepOutputs.first).toEqual({
      output: { total: 12 }, checkpoint: { cursor: 'cursor-1' }, warnings: ['kept'],
    });
    expect(checkpointSpy).toHaveBeenCalledTimes(4);
    for (const call of checkpointSpy.mock.calls) {
      expect(call[1]).toEqual(expect.objectContaining({
        schemaVersion: 1,
        executionId: task.id,
        origin: fixture.origin,
        pendingReview: null,
      }));
    }

    await expect(executor.execute(requestFor(task, fixture, { amounts: [6, 99] }))).resolves.toMatchObject({ status: 'completed' });
    expect(quickJSExecutor).toHaveBeenCalledTimes(3);
    expect(broker).toHaveBeenCalledTimes(1);
  });

  it('passes signed purpose and delivery scope only through the trusted capability invocation', async () => {
    const fixture = bundle([
      capability('deliver', 'delivery', { kind: 'literal', value: { generationId: 'generation-scope' } }),
    ], ['documents.read'], { operation: 'deliver', purpose: 'delivery', deliveryScope: 'sensitive' });
    const task = await createTask(fixture.origin);
    const broker = vi.fn<PackCapabilityBroker['execute']>(async ({ call }) => ({ echoed: call.input }));
    const executor = new PackExecutionExecutor({
      ledger, quickJSExecutor: vi.fn<PackQuickJSExecutor>(), capabilityBroker: { execute: broker },
    });
    expect((await executor.execute(requestFor(task, fixture))).status).toBe('completed');
    expect(broker).toHaveBeenCalledWith(expect.objectContaining({
      declarationId: 'main', executionPurpose: 'delivery', deliveryScope: 'sensitive', operation: 'deliver',
    }));
    expect(broker.mock.calls[0][0].call.input).toEqual({ generationId: 'generation-scope' });
  });

  it('rejects forward references and unknown expression kinds without evaluating text', async () => {
    const forward = bundle([
      engine('self', 'self', { kind: 'step', stepId: 'self', path: '' }),
    ]);
    const task = await createTask(forward.origin);
    const quickJSExecutor = vi.fn<PackQuickJSExecutor>();
    const executor = new PackExecutionExecutor({
      ledger,
      quickJSExecutor,
      capabilityBroker: { execute: vi.fn<PackCapabilityBroker['execute']>() },
    });
    await expect(executor.execute(requestFor(task, forward))).rejects.toMatchObject({ code: 'INVALID_DECLARATION' });
    expect(quickJSExecutor).not.toHaveBeenCalled();

    const checkpoint = initialPackExecutionCheckpoint(task.id, forward.origin);
    expect(() => resolvePackExpression(
      { kind: 'eval', code: 'process.exit()' } as unknown as PackValueExpression,
      { input: {}, checkpoint, steps: forward.declaration.steps, currentStepId: 'self' },
    )).toThrow(PackExecutionError);
    expect(() => resolvePackExpression(
      { kind: 'reference', source: 'input', path: '$.__proto__.polluted' },
      { input: {}, checkpoint, steps: forward.declaration.steps, currentStepId: 'self' },
    )).toThrow(PackExecutionError);
  });

  it('rejects tampered task and checkpoint origins before invoking injected services', async () => {
    const fixture = bundle([engine('one', 'one', { kind: 'literal', value: 1 })]);
    const quickJSExecutor = vi.fn<PackQuickJSExecutor>(async () => ({ output: 1 }));
    const executor = new PackExecutionExecutor({
      ledger,
      quickJSExecutor,
      capabilityBroker: { execute: vi.fn<PackCapabilityBroker['execute']>() },
    });
    const wrongDigest = fixture.origin.releaseDigest.startsWith('0') ? '1'.repeat(64) : '0'.repeat(64);

    const taskOrigin = await createTask(fixture.origin);
    ledger.task(taskOrigin.id).origin = { ...fixture.origin, releaseDigest: wrongDigest };
    await expect(executor.execute(requestFor(taskOrigin, fixture))).rejects.toMatchObject({ code: 'INVALID_ORIGIN' });

    const checkpointOrigin = await createTask(fixture.origin);
    const saved = initialPackExecutionCheckpoint(checkpointOrigin.id, fixture.origin);
    saved.origin.releaseDigest = wrongDigest;
    ledger.task(checkpointOrigin.id).checkpoint = saved as unknown as JsonObject;
    const before = structuredClone(ledger.task(checkpointOrigin.id).checkpoint);
    await expect(executor.execute(requestFor(checkpointOrigin, fixture))).rejects.toMatchObject({ code: 'INVALID_ORIGIN' });
    expect(ledger.task(checkpointOrigin.id).checkpoint).toEqual(before);
    expect(quickJSExecutor).not.toHaveBeenCalled();
  });

  it('cancels an in-flight broker call and retains the last committed checkpoint', async () => {
    const fixture = bundle([
      engine('prepare', 'prepared', { kind: 'literal', value: 3 }),
      capability('remote', 'remote', { kind: 'step', stepId: 'prepare', path: 'value' }),
    ], ['documents.read']);
    const task = await createTask(fixture.origin);
    const quickJSExecutor = vi.fn<PackQuickJSExecutor>(async () => ({ output: { value: 3 } }));
    const broker = vi.fn<PackCapabilityBroker['execute']>(({ signal }) => new Promise((_, reject) => {
      const aborted = () => reject(Object.assign(new Error('aborted'), { code: 'ABORTED' }));
      if (signal.aborted) aborted();
      else signal.addEventListener('abort', aborted, { once: true });
    }));
    const executor = new PackExecutionExecutor({ ledger, quickJSExecutor, capabilityBroker: { execute: broker } });
    const running = executor.execute(requestFor(task, fixture));
    await vi.waitFor(() => expect(broker).toHaveBeenCalledTimes(1));

    await executor.cancel(task.id);
    const cancelled = await running;

    expect(cancelled.status).toBe('cancelled');
    expect(checkpointOf(cancelled).completedStepIds).toEqual(['prepare']);
    expect(checkpointOf(cancelled).stepOutputs.remote).toBeUndefined();
    expect(broker).toHaveBeenCalledTimes(1);
  });

  it('waits for billing action, then resumes without repeating completed capabilities or changing idempotency keys', async () => {
    const fixture = bundle([
      capability('local', 'local', { kind: 'literal', value: 'source' }),
      capability('paid', 'paid', { kind: 'step', stepId: 'local', path: 'value' }),
    ], ['documents.read']);
    const task = await createTask(fixture.origin);
    let entitled = false;
    const broker = vi.fn<PackCapabilityBroker['execute']>(async ({ stepId, call }) => {
      if (stepId === 'paid' && !entitled) throw Object.assign(new Error('订阅已欠费'), { code: 'ENTITLEMENT_REQUIRED' });
      return { value: stepId === 'local' ? 'ready' : `paid:${String(call.input)}` };
    });
    const executor = new PackExecutionExecutor({
      ledger,
      quickJSExecutor: vi.fn<PackQuickJSExecutor>(),
      capabilityBroker: { execute: broker },
    });

    const waiting = await executor.execute(requestFor(task, fixture));
    expect(waiting.status).toBe('awaiting_action');
    expect(waiting.error).toContain('欠费');
    expect(checkpointOf(waiting).completedStepIds).toEqual(['local']);

    entitled = true;
    const completed = await executor.execute(requestFor(task, fixture));
    expect(completed.status).toBe('completed');
    expect(resultOf(completed).outputs).toEqual({ local: { value: 'ready' }, paid: { value: 'paid:ready' } });
    expect(broker.mock.calls.filter(([invocation]) => invocation.stepId === 'local')).toHaveLength(1);
    const paidCalls = broker.mock.calls.filter(([invocation]) => invocation.stepId === 'paid');
    expect(paidCalls).toHaveLength(2);
    expect(paidCalls[0][0].idempotencyKey).toBe(paidCalls[1][0].idempotencyKey);
  });

  it('requires host confirmation bound to reviewId, step, and fingerprint', async () => {
    const fixture = bundle([
      engine('draft', 'draft', { kind: 'literal', value: 7 }),
      review('approval', 'approval', { kind: 'step', stepId: 'draft', path: '' }),
      capability('deliver', 'delivery', { kind: 'step', stepId: 'approval', path: 'input.total' }),
    ], ['documents.read']);
    const task = await createTask(fixture.origin);
    const quickJSExecutor = vi.fn<PackQuickJSExecutor>(async () => ({ output: { total: 7 } }));
    const broker = vi.fn<PackCapabilityBroker['execute']>(async ({ call }) => ({ delivered: call.input }));
    const executor = new PackExecutionExecutor({
      ledger,
      quickJSExecutor,
      capabilityBroker: { execute: broker },
      createReviewId: () => 'review-fixed-id',
    });

    const waiting = await executor.execute(requestFor(task, fixture));
    const pending = checkpointOf(waiting).pendingReview!;
    expect(waiting.status).toBe('awaiting_action');
    expect(pending).toMatchObject({ reviewId: 'review-fixed-id', stepId: 'approval' });
    expect(checkpointOf(waiting).completedStepIds).toEqual(['draft']);
    expect(broker).not.toHaveBeenCalled();

    const rejected = await executor.confirmReview(requestFor(task, fixture), {
      reviewId: pending.reviewId,
      stepId: pending.stepId,
      fingerprint: '0'.repeat(64),
    });
    expect(rejected.status).toBe('awaiting_action');
    expect(checkpointOf(rejected).pendingReview).toEqual(pending);
    expect(broker).not.toHaveBeenCalled();

    const completed = await executor.confirmReview(requestFor(task, fixture), pending);
    expect(completed.status).toBe('completed');
    expect(resultOf(completed).outputs).toEqual({
      draft: { total: 7 },
      approval: { approved: true, input: { total: 7 } },
      delivery: { delivered: 7 },
    });
    expect(checkpointOf(completed).pendingReview).toBeNull();
    expect(JSON.stringify(resultOf(completed))).not.toContain(pending.reviewId);
    expect(quickJSExecutor).toHaveBeenCalledTimes(1);
    expect(broker).toHaveBeenCalledTimes(1);
  });

  it('continues when confirmation arrives after review persistence but before the prior run cleanup', async () => {
    const fixture = bundle([
      review('approval', 'approval', { kind: 'literal', value: { total: 7 } }),
      capability('deliver', 'delivery', { kind: 'step', stepId: 'approval', path: 'input.total' }),
    ], ['documents.read']);
    const task = await createTask(fixture.origin);
    const broker = vi.fn<PackCapabilityBroker['execute']>(async ({ call }) => ({ delivered: call.input }));
    const executor = new PackExecutionExecutor({
      ledger,
      quickJSExecutor: vi.fn<PackQuickJSExecutor>(),
      capabilityBroker: { execute: broker },
      createReviewId: () => 'review-cleanup-race',
    });
    let confirmation: Promise<RuntimeTask> | undefined;
    const awaitAction = ledger.awaitAction.bind(ledger);
    vi.spyOn(ledger, 'awaitAction').mockImplementation(async (id) => {
      const waiting = await awaitAction(id);
      if (!confirmation) confirmation = executor.confirmReview(requestFor(task, fixture), checkpointOf(waiting).pendingReview!);
      return waiting;
    });

    const waiting = await executor.execute(requestFor(task, fixture));
    expect(waiting.status).toBe('awaiting_action');
    const completed = await confirmation!;
    expect(completed.status).toBe('completed');
    expect(resultOf(completed).outputs).toEqual({
      approval: { approved: true, input: { total: 7 } },
      delivery: { delivered: 7 },
    });
    expect(broker).toHaveBeenCalledTimes(1);
  });

  it('persists domain rejection, reviewer, reason and subject revision in the review output', async () => {
    const fixture = bundle([
      review('approval', 'approval', { kind: 'literal', value: { total: 7 } }),
    ]);
    const task = await createTask(fixture.origin);
    const executor = new PackExecutionExecutor({
      ledger,
      quickJSExecutor: vi.fn<PackQuickJSExecutor>(),
      capabilityBroker: { execute: vi.fn<PackCapabilityBroker['execute']>() },
      createReviewId: () => 'review-domain-reject',
    });
    const waiting = await executor.execute(requestFor(task, fixture));
    const pending = checkpointOf(waiting).pendingReview!;
    const completed = await executor.confirmReview(requestFor(task, fixture), {
      ...pending,
      decision: 'reject', reason: '缺少来源，不能交付', reviewer: '复核人 A', subjectId: 'claim-1', subjectRevision: 3,
    });
    expect(completed.status).toBe('completed');
    expect(resultOf(completed).outputs.approval).toMatchObject({
      approved: false, decision: 'reject', reason: '缺少来源，不能交付',
      reviewer: '复核人 A', subjectId: 'claim-1', subjectRevision: 3,
      input: { total: 7 },
    });
  });

  it('stops a rejected delivery before any later capability or publication', async () => {
    const fixture = bundle([
      review('delivery-approval', 'approval', { kind: 'literal', value: { generationId: 'generation-1' } }),
      capability('publish-artifacts', 'publication', { kind: 'literal', value: { staging: 'delivery' } }),
    ], ['documents.read']);
    fixture.declaration.operation = 'deliver';
    fixture.origin.releaseDigest = professionalPackReleaseDigest(fixture.manifest);
    const task = await createTask(fixture.origin);
    const broker = vi.fn<PackCapabilityBroker['execute']>();
    const executor = new PackExecutionExecutor({
      ledger,
      quickJSExecutor: vi.fn<PackQuickJSExecutor>(),
      capabilityBroker: { execute: broker },
      createReviewId: () => 'review-delivery-reject',
    });

    const waiting = await executor.execute(requestFor(task, fixture));
    const pending = checkpointOf(waiting).pendingReview!;
    const rejected = await executor.confirmReview(requestFor(task, fixture), {
      ...pending, decision: 'reject', reason: '当前材料不足以交付', reviewer: 'local-user',
    });

    expect(rejected.status).toBe('failed');
    expect(rejected.error).toContain('人工驳回交付');
    expect(rejected.result).toBeUndefined();
    expect(checkpointOf(rejected).completedStepIds).toEqual(['delivery-approval']);
    expect(checkpointOf(rejected).stepOutputs['delivery-approval'].output).toMatchObject({ approved: false, decision: 'reject' });
    expect(checkpointOf(rejected).terminalDeliveryRejection).toEqual({ reviewId: pending.reviewId, stepId: pending.stepId });
    expect(broker).not.toHaveBeenCalled();

    await expect(executor.execute(requestFor(rejected, fixture))).resolves.toMatchObject({ status: 'failed', error: expect.stringContaining('人工驳回交付') });
    const recovered = await ledger.create({ title: '重启后的驳回交付', kind: 'professional-pack', origin: fixture.origin });
    await ledger.start(recovered.id);
    await ledger.checkpoint(recovered.id, { ...rejected.checkpoint!, executionId: recovered.id });
    await expect(executor.execute(requestFor(recovered, fixture))).resolves.toMatchObject({ status: 'failed', error: expect.stringContaining('人工驳回交付') });
    expect(ledger.task(recovered.id).steps.every((step) => step.status !== 'completed' || step.key === 'delivery-approval')).toBe(true);
    expect(broker).not.toHaveBeenCalled();
  });

  it('persists a requiresReview capability result without re-executing its side effect on confirmation', async () => {
    const fixture = bundle([
      capability('export', 'exported', { kind: 'literal', value: 'document' }, true),
    ], ['documents.read']);
    const task = await createTask(fixture.origin);
    const broker = vi.fn<PackCapabilityBroker['execute']>(async () => ({ path: 'stable-result' }));
    const executor = new PackExecutionExecutor({
      ledger,
      quickJSExecutor: vi.fn<PackQuickJSExecutor>(),
      capabilityBroker: { execute: broker },
      createReviewId: () => 'review-export',
    });

    const waiting = await executor.execute(requestFor(task, fixture));
    const pending = checkpointOf(waiting).pendingReview!;
    expect(checkpointOf(waiting).completedStepIds).toEqual([]);
    expect(pending.stepOutput.output).toEqual({ path: 'stable-result' });

    const completed = await executor.confirmReview(requestFor(task, fixture), pending);
    expect(completed.status).toBe('completed');
    expect(resultOf(completed).outputs).toEqual({ exported: { path: 'stable-result' } });
    expect(broker).toHaveBeenCalledTimes(1);
  });

  it('recovers from the durable prefix, preserves the old checkpoint on failure, and keeps results stable', async () => {
    const fixture = bundle([
      engine('first', 'first', { kind: 'literal', value: 'start' }),
      engine('second', 'second', { kind: 'step', stepId: 'first', path: 'stage' }),
    ]);
    const task = await createTask(fixture.origin);
    let failSecond = true;
    const quickJSExecutor = vi.fn<PackQuickJSExecutor>(async ({ invocation }) => {
      if (invocation.input === 'start') return { output: { stage: 'first' } };
      if (failSecond) throw new Error('simulated process failure');
      return { output: { stage: 'second' } };
    });
    const firstExecutor = new PackExecutionExecutor({
      ledger,
      quickJSExecutor,
      capabilityBroker: { execute: vi.fn<PackCapabilityBroker['execute']>() },
    });

    await expect(firstExecutor.execute(requestFor(task, fixture))).rejects.toMatchObject({ code: 'STEP_FAILED' });
    const oldCheckpoint = structuredClone(ledger.task(task.id).checkpoint);
    expect(checkpointOf(ledger.task(task.id)).completedStepIds).toEqual(['first']);
    expect(checkpointOf(ledger.task(task.id)).stepOutputs.second).toBeUndefined();

    const recoveredLedger = new TaskLedger(path.join(temporaryRoot, 'runtime.json'));
    await recoveredLedger.load();
    failSecond = false;
    const recoveredExecutor = new PackExecutionExecutor({
      ledger: recoveredLedger,
      quickJSExecutor,
      capabilityBroker: { execute: vi.fn<PackCapabilityBroker['execute']>() },
    });
    const recoveredTask = recoveredLedger.task(task.id);
    const completed = await recoveredExecutor.execute(requestFor(recoveredTask, fixture));

    expect(completed.status).toBe('completed');
    expect(oldCheckpoint).toMatchObject({ completedStepIds: ['first'] });
    expect(resultOf(completed).outputs).toEqual({ first: { stage: 'first' }, second: { stage: 'second' } });
    expect(quickJSExecutor.mock.calls.filter(([invocation]) => invocation.invocation.input === 'start')).toHaveLength(1);
    const firstResult = structuredClone(resultOf(completed));
    const repeated = await recoveredExecutor.execute(requestFor(recoveredTask, fixture));
    expect(resultOf(repeated)).toEqual(firstResult);
    expect(quickJSExecutor).toHaveBeenCalledTimes(3);
  });
});
