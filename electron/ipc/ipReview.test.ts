// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { TaskLedger } from '../workbench-runtime/taskStore';
import type { IpReviewResult, IpReviewRunInput } from '../../src/features/ipCn/api';
import type { PatentClaim } from '../../src/features/ipCn/types';
import { hashFile, listRelativeFiles } from '../ip-delivery/files';

const state = vi.hoisted(() => ({
  fixture: '',
  ledger: undefined as TaskLedger | undefined,
  enabled: true,
  entitlementCalls: [] as string[],
  handlers: new Map<string, (...args: any[]) => any>(),
  executors: new Map<string, (task: any) => Promise<void>>(),
  cancellers: new Map<string, (task: any) => void>(),
}));

vi.mock('electron', () => ({
  app: { getPath: () => state.fixture },
  ipcMain: { handle: (channel: string, handler: (...args: any[]) => any) => state.handlers.set(channel, handler) },
}));
vi.mock('./entitlement', () => ({
  assertEntitlementEnabled: async (code: string) => {
    state.entitlementCalls.push(code);
    if (!state.enabled) throw Object.assign(new Error('知识产权包授权已过期'), { code: 'ENTITLEMENT_REQUIRED' });
  },
}));
vi.mock('../utils/documentText', () => ({ isSensitiveReadPath: () => false }));
vi.mock('../workbench-runtime', () => ({
  getRuntimeLedger: async () => state.ledger,
  notifyRuntimeChanged: () => undefined,
  registerRuntimeTaskExecutor: (kind: string, executor: (task: any) => Promise<void>) => state.executors.set(kind, executor),
  registerRuntimeTaskCanceller: (kind: string, canceller: (task: any) => void) => state.cancellers.set(kind, canceller),
}));

import './ipReview';

async function waitForTask(id: string): Promise<any> {
  for (let index = 0; index < 300; index += 1) {
    const task = state.ledger!.task(id);
    if (['completed', 'failed', 'cancelled', 'awaiting_action'].includes(task.status)) return task;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('task timeout');
}

async function sourceFile(name: string, content: string): Promise<string> {
  const filePath = path.join(state.fixture, name);
  await fs.writeFile(filePath, content);
  return filePath;
}

async function patentInput(): Promise<IpReviewRunInput> {
  const patentPath = await sourceFile('claims.txt', '一种装置；包括处理器。');
  const materialPath = await sourceFile('comparison.txt', '一种装置；包括存储器。');
  const claim: PatentClaim = {
    id: 'claim-1',
    patentId: 'CN-TEST',
    claimNumber: '1',
    text: '一种装置；包括处理器。',
    kind: 'independent',
    source: { id: 'patent-source', quality: 'original', locator: '权利要求1' },
    revision: 1,
    confirmation: { status: 'confirmed', subjectRevision: 1, reviewer: 'tester', decidedAt: '2026-01-01T00:00:00Z' },
  };
  return {
    title: '专利材料核查',
    kind: 'patent',
    outputDirectory: path.join(state.fixture, 'output'),
    sources: [
      { sourceId: 'patent-source', path: patentPath, mimeType: 'text/plain' },
      {
        sourceId: 'scan-source',
        path: materialPath,
        name: '对照扫描件.txt',
        mimeType: 'text/plain',
        ocr: true,
        truncated: true,
        warnings: [{ code: 'other', message: '扫描边缘缺失' }],
      },
    ],
    input: {
      patentId: 'CN-TEST',
      claims: [claim],
      selectedClaimId: claim.id,
      materials: [{
        id: 'material-1',
        text: '一种装置；包括存储器。',
        source: { id: 'scan-source', quality: 'ocr', ocr: true, truncated: true, locator: '第1页' },
        revision: 1,
      }],
    },
  };
}

describe('ipReview persistent IPC', () => {
  beforeEach(async () => {
    state.fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-ip-review-'));
    state.ledger = new TaskLedger(path.join(state.fixture, 'runtime.json'));
    await state.ledger.load();
    state.enabled = true;
    state.entitlementCalls = [];
  });

  afterEach(async () => {
    await fs.rm(state.fixture, { recursive: true, force: true });
  });

  it('freezes real sources, preserves warnings and is idempotent', async () => {
    const input = await patentInput();
    const started = await import('./ipReview').then((module) => module.ipReviewRun(input));
    const task = await waitForTask(started.taskId);
    expect(task.status, task.error).toBe('completed');
    const result = task.result as IpReviewResult;
    expect(result.kind).toBe('patent');
    expect(result.sources).toHaveLength(2);
    expect(result.sources.every((source) => /^[a-f0-9]{64}$/.test(source.sha256))).toBe(true);
    expect(result.qa.warnings.map((warning) => warning.code)).toEqual(expect.arrayContaining(['ocr', 'truncation', 'other']));
    expect(result.qa.issues.some((issue) => issue.message.includes('未定位不等于未具备'))).toBe(true);
    const reviewJson = JSON.parse(await fs.readFile(result.reviewJson.path, 'utf8'));
    expect(reviewJson.sources).toHaveLength(2);
    expect(reviewJson.sources.every((source: any) => source.path.startsWith(result.directory) && source.sha256)).toBe(true);
    expect(reviewJson.result.rows).toHaveLength(2);
    expect(reviewJson.disclaimer).not.toContain('构成侵权');
    expect(state.entitlementCalls).toContain('ip-cn');

    const originalBytes = await fs.readFile(input.sources[0].path);
    const repeated = await import('./ipReview').then((module) => module.ipReviewRun(input));
    expect(repeated).toEqual(started);
    expect(state.ledger!.state.tasks.filter((task) => task.kind === 'ip-review')).toHaveLength(1);
    expect(await fs.readFile(input.sources[0].path)).toEqual(originalBytes);
  }, 30_000);

  it('rejects an expired entitlement before creating a task or output', async () => {
    state.enabled = false;
    const input = await patentInput();
    const response = await import('./ipReview').then((module) => module.ipReviewRun(input).then(
      () => ({ ok: true }),
      (error) => ({ ok: false, error: (error as Error).message }),
    ));
    expect(response).toMatchObject({ ok: false, error: expect.stringContaining('授权') });
    expect(state.ledger!.state.tasks).toHaveLength(0);
    await expect(fs.stat(input.outputDirectory!)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(state.entitlementCalls).toEqual(['ip-cn']);
  });

  it('resumes a cancelled run from hash-verified material checkpoints', async () => {
    const input = await patentInput();
    const ledger = state.ledger!;
    const originalCheckpoint = ledger.checkpoint.bind(ledger);
    let aborted = false;
    vi.spyOn(ledger, 'checkpoint').mockImplementation(async (taskId, checkpoint) => {
      const result = await originalCheckpoint(taskId, checkpoint);
      const materials = (checkpoint as any).materials;
      if (!aborted && materials?.length === 1 && !(checkpoint as any).completedResult) {
        aborted = true;
        const task = ledger.task(taskId);
        state.cancellers.get('ip-review')!(task);
      }
      return result;
    });

    // Abort through the same canceller registered with the runtime.
    const started = await import('./ipReview').then((module) => module.ipReviewRun(input));
    const cancelled = await waitForTask(started.taskId);
    expect(cancelled.status, cancelled.error).toBe('cancelled');
    expect(aborted).toBe(true);
    const checkpoint = ledger.task(started.taskId).checkpoint as any;
    expect(checkpoint.materials.length).toBeGreaterThanOrEqual(1);
    const running = await ledger.start(started.taskId, true);
    await state.executors.get('ip-review')!(running);
    expect(ledger.task(started.taskId).status).toBe('completed');
    const result = ledger.task(started.taskId).result as IpReviewResult;
    expect(result.sources).toHaveLength(2);
    for (const source of result.sources) expect((await hashFile(source.path)).sha256).toBe(source.sha256);
  }, 30_000);

  it('creates a new revision generation without changing old files', async () => {
    const input = await patentInput();
    const first = await import('./ipReview').then((module) => module.ipReviewRun(input));
    const firstTask = await waitForTask(first.taskId);
    const oldResult = firstTask.result as IpReviewResult;
    const oldHashes = new Map<string, string>();
    for (const relative of await listRelativeFiles(oldResult.directory)) oldHashes.set(relative, (await hashFile(path.join(oldResult.directory, relative))).sha256);

    const revised = structuredClone(input);
    if (revised.kind !== 'patent') throw new Error('patent fixture expected');
    revised.input.claims[0].confirmation = { status: 'confirmed', subjectRevision: 1, reviewer: 'second-review' };
    const second = await import('./ipReview').then((module) => module.ipReviewRevise({ taskId: first.taskId, input: revised, expectedRevision: 1 }));
    expect(second.taskId).not.toBe(first.taskId);
    const secondTask = await waitForTask(second.taskId);
    expect(secondTask.status, secondTask.error).toBe('completed');
    const newResult = secondTask.result as IpReviewResult;
    expect(newResult).toMatchObject({ revision: 2, lineageId: oldResult.lineageId });
    expect(newResult.directory).not.toBe(oldResult.directory);
    for (const [relative, digest] of oldHashes) expect((await hashFile(path.join(oldResult.directory, relative))).sha256).toBe(digest);
  }, 30_000);
});
