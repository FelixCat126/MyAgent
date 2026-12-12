// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { unzipSync } from 'fflate';
import { TaskLedger } from '../workbench-runtime/taskStore';
import { legalIntakeDemoDocuments } from '../../src/features/legalIntake/fixtures';
import type { LegalIntakeRequest } from '../../src/features/legalIntake/types';

const state = vi.hoisted(() => ({ fixture: '', selected: [] as string[], ledger: undefined as TaskLedger | undefined, handlers: new Map<string, (...args: any[]) => any>(), executor: undefined as ((task: any) => Promise<void>) | undefined }));
vi.mock('electron', () => ({
  app: { getPath: () => state.fixture, isPackaged: false },
  dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: state.selected }) },
  ipcMain: { handle: (channel: string, handler: (...args: any[]) => any) => state.handlers.set(channel, handler) },
}));
vi.mock('../workbench-runtime', () => ({
  getRuntimeLedger: async () => state.ledger,
  notifyRuntimeChanged: () => undefined,
  registerRuntimeTaskExecutor: (_kind: string, executor: (task: any) => Promise<void>) => { state.executor = executor; },
  registerRuntimeTaskCanceller: () => undefined,
}));
vi.mock('./researchBrowser', () => ({ ResearchBrowserSession: class { async capture() { throw new Error('not used'); } async close() {} } }));
vi.mock('./legalPro', () => ({ verifyAuthorityOnline: async (authority: unknown) => authority }));
import './legalIntake';

beforeEach(async () => {
  state.fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-legal-intake-'));
  state.ledger = new TaskLedger(path.join(state.fixture, 'runtime.json'));
  await state.ledger.load();
  process.env.MYAGENT_TEST_MODE = '1';
});
afterEach(async () => {
  delete process.env.MYAGENT_TEST_MODE;
  await state.ledger?.save();
  await fs.rm(state.fixture, { recursive: true, force: true });
});

async function request(): Promise<LegalIntakeRequest> {
  const [contract, invoice] = legalIntakeDemoDocuments();
  const contractPath = path.join(state.fixture, 'contract.txt');
  const invoicePath = path.join(state.fixture, 'invoice.txt');
  await fs.writeFile(contractPath, contract.text);
  await fs.writeFile(invoicePath, invoice.text);
  return {
    sessionId: 'session', userMessageId: 'message', text: '整理这些材料', matterName: '设备采购质量争议',
    files: [
      { name: '设备采购合同.txt', path: contractPath, type: 'text/plain', size: contract.text.length },
      { name: '维修发票.txt', path: invoicePath, type: 'text/plain', size: invoice.text.length },
    ],
    urls: [], outputDirectory: path.join(state.fixture, 'output'),
  };
}

describe('legalIntake IPC and durable execution', () => {
  it('ingests real files, creates the official complaint and is idempotent', async () => {
    const input = await request();
    const started = await state.handlers.get('legal-intake:run')!({}, input);
    expect(started).toMatchObject({ ok: true });
    let task: any;
    for (let index = 0; index < 200; index += 1) {
      task = state.ledger!.state.tasks.find((item) => item.id === started.taskId);
      if (task && ['completed', 'failed'].includes(task.status)) break;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    expect(task?.status, task?.error).toBe('completed');
    expect(task?.result?.artifacts).toHaveLength(7);
    expect(task?.result?.pleading?.claimedAmount).toBe('5000.00');
    const complaint = task.result.artifacts.find((file: any) => file.name.includes('起诉状'));
    const entries = unzipSync(await fs.readFile(complaint.path));
    const xml = new TextDecoder().decode(entries['word/document.xml']);
    expect(xml).toContain('远山制造有限公司');
    expect(xml).toContain('5000.00');
    expect(xml).not.toContain('民事答辩状');
    expect(xml).not.toContain('[[');
    expect(task.steps.map((step: any) => step.key)).toEqual(expect.arrayContaining(['ingest-file-1', 'ingest-file-2', 'synthesize', 'pleading', 'case-law', 'export']));
    const repeated = await state.handlers.get('legal-intake:run')!({}, input);
    expect(repeated).toEqual({ ok: true, taskId: started.taskId });
    expect(state.ledger!.state.tasks).toHaveLength(1);
  }, 30_000);

  it('keeps partial batch failures reviewable and creates an immutable linked revision', async () => {
    const input = await request();
    input.files.push({ name: '缺失材料.pdf', path: path.join(state.fixture, 'missing.pdf'), type: 'application/pdf', size: 10 });
    const started = await state.handlers.get('legal-intake:run')!({}, input);
    let original: any;
    for (let index = 0; index < 200; index += 1) {
      original = state.ledger!.state.tasks.find((item) => item.id === started.taskId);
      if (original && ['completed', 'failed'].includes(original.status)) break;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    expect(original?.status, original?.error).toBe('completed');
    expect(original?.result?.rejectedSources).toHaveLength(1);
    const originalComplaint = original.result.artifacts.find((file: any) => file.name.includes('起诉状'));
    const oldBytes = await fs.readFile(originalComplaint.path);
    const invoice = original.result.matter.sources.find((source: any) => source.kind === 'invoice');
    const revised = await state.handlers.get('legal-intake:revise')!({}, { taskId: original.id, overrides: [{ documentId: invoice.id, fieldId: 'invoice-total', value: '6000', reason: '律师对照票据原件确认' }] });
    expect(revised).toMatchObject({ ok: true });
    let revision: any;
    for (let index = 0; index < 200; index += 1) {
      revision = state.ledger!.state.tasks.find((item) => item.id === revised.taskId);
      if (revision && ['completed', 'failed'].includes(revision.status)) break;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    expect(revision?.status, revision?.error).toBe('completed');
    expect(revision?.parentTaskId).toBe(original.id);
    expect(revision?.result).toMatchObject({ revision: 2, lineageId: original.id });
    expect(revision?.result?.pleading?.claimedAmount).toBe('6000.00');
    expect(original?.result?.pleading?.claimedAmount).toBe('5000.00');
    expect(await fs.readFile(originalComplaint.path)).toEqual(oldBytes);
    const newComplaint = revision.result.artifacts.find((file: any) => file.name.includes('起诉状'));
    const xml = new TextDecoder().decode(unzipSync(await fs.readFile(newComplaint.path))['word/document.xml']);
    expect(xml).toContain('6000.00');
    expect(revision?.result?.sourceFingerprint).not.toBe(original?.result?.sourceFingerprint);
  }, 30_000);

  it('expands a selected directory deterministically while skipping unsupported files and symlinks', async () => {
    const directory = path.join(state.fixture, 'inbox');
    await fs.mkdir(path.join(directory, 'nested'), { recursive: true });
    await fs.writeFile(path.join(directory, 'b.pdf'), 'pdf');
    await fs.writeFile(path.join(directory, 'nested', 'a.md'), '# contract');
    await fs.writeFile(path.join(directory, 'ignore.exe'), 'not-material');
    await fs.symlink(path.join(directory, 'b.pdf'), path.join(directory, 'linked.pdf'));
    state.selected = [directory];
    const response = await state.handlers.get('legal-intake:choose-materials')!({}, { directory: true });
    expect(response.ok).toBe(true);
    expect(response.files.map((file: any) => file.name)).toEqual(['b.pdf', 'a.md']);
    expect(response.files.every((file: any) => !file.path.includes('linked.pdf') && !file.path.includes('ignore.exe'))).toBe(true);
  });

  it('rejects an empty intake without creating a task', async () => {
    const response = await state.handlers.get('legal-intake:run')!({}, { sessionId: 's', userMessageId: 'm', text: '', files: [], urls: [] });
    expect(response.ok).toBe(false);
    expect(state.ledger!.state.tasks).toHaveLength(0);
  });
});
