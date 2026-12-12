// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { unzipSync } from 'fflate';
import { TaskLedger } from '../workbench-runtime/taskStore';
import { legalIntakeDemoDocuments } from '../../src/features/legalIntake/fixtures';
import { synthesizeMatter } from '../../src/features/legalIntake/matterSynthesis';
import { fillElementPleading } from '../../src/features/legalPleading/fillPleading';
import type { LegalIntakeCheckpoint, LegalIntakeResult } from '../../src/features/legalIntake/types';
import { fingerprintLegalIntakeResult } from '../../src/features/legalDelivery/fingerprint';

const state = vi.hoisted(() => ({ fixture: '', ledger: undefined as TaskLedger | undefined, handlers: new Map<string, (...args: any[]) => any>() }));
vi.mock('electron', () => ({ app: { getPath: () => state.fixture }, ipcMain: { handle: (channel: string, handler: (...args: any[]) => any) => state.handlers.set(channel, handler) } }));
vi.mock('./entitlement', () => ({ assertEntitlementEnabled: async () => undefined }));
vi.mock('../utils/documentBuffer', () => ({
  safeBaseName: (value: string) => value.replace(/[\\/:"*?<>|]/g, '_').slice(0, 80),
  documentBuffer: async () => {
    const document = await PDFDocument.create();
    document.addPage([300, 400]);
    return document.save();
  },
}));
vi.mock('../workbench-runtime', () => ({ getRuntimeLedger: async () => state.ledger, notifyRuntimeChanged: () => undefined, registerRuntimeTaskExecutor: () => undefined, registerRuntimeTaskCanceller: () => undefined }));
import './legalHearing';

beforeEach(async () => {
  state.fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-legal-hearing-'));
  state.ledger = new TaskLedger(path.join(state.fixture, 'runtime.json'));
  await state.ledger.load();
  process.env.MYAGENT_TEST_MODE = '1';
});
afterEach(async () => {
  delete process.env.MYAGENT_TEST_MODE;
  await fs.rm(state.fixture, { recursive: true, force: true });
});

async function sourceTask() {
  const outputDirectory = path.join(state.fixture, 'intake');
  await fs.mkdir(outputDirectory, { recursive: true });
  const matter = synthesizeMatter(legalIntakeDemoDocuments());
  const result: LegalIntakeResult = { matter, pleading: fillElementPleading(matter), artifacts: [], summary: '', lineageId: 'source-task', revision: 1 };
  result.sourceFingerprint = fingerprintLegalIntakeResult(result);
  const checkpoint: LegalIntakeCheckpoint = { version: 1, request: { sessionId: 's', userMessageId: 'm', text: '', files: [], urls: [], outputDirectory }, outputDirectory, documents: matter.sources, artifacts: [], lineageId: 'source-task', revision: 1 };
  const task = { id: 'source-task', title: '案件', kind: 'legal-intake' as const, status: 'completed' as const, workspaceId: 'matter-1', steps: [], createdAt: 1, updatedAt: 1, checkpoint: checkpoint as any, result };
  state.ledger!.state.tasks.push(task);
  await state.ledger!.save();
  return task;
}

describe('legal hearing IPC', () => {
  it('generates immutable hearing strategy and both sourced civil advocacy drafts', async () => {
    const source = await sourceTask();
    const started = await state.handlers.get('legal-hearing:run')!({}, { taskId: source.id });
    expect(started).toMatchObject({ ok: true });
    let hearing: any;
    for (let index = 0; index < 200; index += 1) {
      hearing = state.ledger!.state.tasks.find((item) => item.id === started.taskId);
      if (hearing && ['completed', 'failed'].includes(hearing.status)) break;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    expect(hearing?.status, hearing?.error).toBe('completed');
    expect(hearing?.parentTaskId).toBe(source.id);
    expect(hearing?.result?.sourceFingerprint).toBe(source.result.sourceFingerprint);
    expect(hearing?.result?.files).toHaveLength(5);
    const names = hearing.result.files.map((file: any) => file.name);
    expect(names).toEqual(expect.arrayContaining(['开庭策略.docx', '原告代理词（工作稿）.docx', '被告代理词（工作稿）.docx', '开庭准备（阅读版）.pdf', '开庭准备来源与QA.json']));
    const claimant = hearing.result.files.find((file: any) => file.name === '原告代理词（工作稿）.docx');
    const respondent = hearing.result.files.find((file: any) => file.name === '被告代理词（工作稿）.docx');
    const claimantXml = new TextDecoder().decode(unzipSync(await fs.readFile(claimant.path))['word/document.xml']);
    const respondentXml = new TextDecoder().decode(unzipSync(await fs.readFile(respondent.path))['word/document.xml']);
    expect(claimantXml).toContain('原告方代理词');
    expect(claimantXml).toContain('反证与本方回应');
    expect(respondentXml).toContain('被告方代理词');
    expect(respondentXml).toContain('证明责任');
    expect(`${claimantXml}${respondentXml}`).not.toMatch(/辩护人|辩护律师|刑事辩护词/);
    const sourceJson = JSON.parse(await fs.readFile(hearing.result.files.find((file: any) => file.name === '开庭准备来源与QA.json').path, 'utf8'));
    expect(sourceJson.speeches.map((speech: any) => speech.side)).toEqual(['claimant', 'respondent']);
    expect(sourceJson.documentStatus).toBe('internal-working-draft');
    expect(sourceJson.qa.length).toBeGreaterThan(0);
    const repeated = await state.handlers.get('legal-hearing:run')!({}, { taskId: source.id });
    expect(repeated).toEqual({ ok: true, taskId: started.taskId });
    expect(state.ledger!.state.tasks.filter((task) => task.kind === 'legal-hearing')).toHaveLength(1);
  }, 30_000);
});
