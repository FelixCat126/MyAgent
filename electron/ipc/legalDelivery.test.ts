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
import { hashFileSha256 } from '../legal-delivery/archive';

const state = vi.hoisted(() => ({ fixture: '', ledger: undefined as TaskLedger | undefined, handlers: new Map<string, (...args: any[]) => any>() }));
vi.mock('electron', () => ({ app: { getPath: () => state.fixture }, ipcMain: { handle: (channel: string, handler: (...args: any[]) => any) => state.handlers.set(channel, handler) } }));
vi.mock('./entitlement', () => ({ assertEntitlementEnabled: async () => undefined }));
vi.mock('./legalIntake', () => ({ matterMarkdown: () => '# 案件阅读底稿' }));
vi.mock('../utils/documentBuffer', () => ({
  safeBaseName: (value: string) => value.replace(/[\\/:"*?<>|]/g, '_').slice(0, 80),
  documentBuffer: async () => {
    const document = await PDFDocument.create();
    document.addPage([300, 400]);
    return document.save();
  },
}));
vi.mock('../workbench-runtime', () => ({ getRuntimeLedger: async () => state.ledger, notifyRuntimeChanged: () => undefined, registerRuntimeTaskExecutor: () => undefined, registerRuntimeTaskCanceller: () => undefined }));
import './legalDelivery';

beforeEach(async () => {
  state.fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-legal-delivery-ipc-'));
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
  const sources = legalIntakeDemoDocuments();
  for (const source of sources) {
    const sourcePath = path.join(state.fixture, source.name);
    if (path.extname(sourcePath).toLowerCase() === '.png') await fs.writeFile(sourcePath, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'));
    else await fs.writeFile(sourcePath, source.text);
    source.path = sourcePath;
  }
  const extraPdf = path.join(state.fixture, 'extra.pdf');
  const pdf = await PDFDocument.create(); pdf.addPage([320, 240]); await fs.writeFile(extraPdf, await pdf.save());
  sources.push({ id: 'source-pdf', name: '补充材料.pdf', kind: 'other-document', path: extraPdf, mime: 'application/pdf', size: (await fs.stat(extraPdf)).size, sha256: 'extra', text: '补充材料', extractionKind: 'pdf', truncated: false, warnings: [] });
  const matter = synthesizeMatter(sources);
  const artifactPath = path.join(outputDirectory, '案件材料整理底稿.docx');
  await fs.writeFile(artifactPath, 'original-work-product');
  const result: LegalIntakeResult = { matter, pleading: fillElementPleading(matter), artifacts: [{ name: '案件材料整理底稿.docx', path: artifactPath, type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', size: 22 }], summary: '', lineageId: 'source-task', revision: 1 };
  result.sourceFingerprint = fingerprintLegalIntakeResult(result);
  const checkpoint: LegalIntakeCheckpoint = { version: 1, request: { sessionId: 's', userMessageId: 'm', text: '', files: [], urls: [], outputDirectory }, outputDirectory, documents: sources, artifacts: result.artifacts, lineageId: 'source-task', revision: 1 };
  const task = { id: 'source-task', title: '案件', kind: 'legal-intake' as const, status: 'completed' as const, workspaceId: 'matter-1', steps: [], createdAt: 1, updatedAt: 1, checkpoint: checkpoint as any, result };
  state.ledger!.state.tasks.push(task);
  const hearingPath = path.join(outputDirectory, '开庭策略.docx');
  await fs.writeFile(hearingPath, 'hearing-work-product');
  state.ledger!.state.tasks.push({ id: 'hearing-task', title: '开庭准备', kind: 'legal-hearing' as const, status: 'completed' as const, workspaceId: 'matter-1', parentTaskId: task.id, steps: [], createdAt: 2, updatedAt: 2, result: { sourceTaskId: task.id, sourceFingerprint: result.sourceFingerprint, files: [{ name: '开庭策略.docx', path: hearingPath, type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', size: 20 }] } });
  await state.ledger!.save();
  return { task, result, artifactPath };
}

describe('legal delivery IPC', () => {
  it('builds an immutable real ZIP, manifest and bookmarked PDF from one frozen revision', async () => {
    const { task, result, artifactPath } = await sourceTask();
    const oldArtifact = await fs.readFile(artifactPath);
    const started = await state.handlers.get('legal-delivery:run')!({}, { taskId: task.id });
    expect(started).toMatchObject({ ok: true });
    let delivery: any;
    for (let index = 0; index < 200; index += 1) {
      delivery = state.ledger!.state.tasks.find((item) => item.id === started.taskId);
      if (delivery && ['completed', 'failed'].includes(delivery.status)) break;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    expect(delivery?.status, delivery?.error).toBe('completed');
    const record = delivery.result.record;
    const entries = unzipSync(await fs.readFile(record.archive.path));
    expect(entries['manifest.json']).toBeDefined();
    expect(entries['04-汇编/案件材料汇编.pdf']).toBeDefined();
    expect(entries['03-阅读版/案件工作底稿（阅读版）.pdf']).toBeDefined();
    expect(entries['01-材料/04-补充材料.pdf']).toBeDefined();
    const manifest = JSON.parse(new TextDecoder().decode(entries['manifest.json']));
    expect(manifest.sourceFingerprint).toBe(result.sourceFingerprint);
    expect(manifest.hearingTaskId).toBe('hearing-task');
    expect(entries['05-开庭准备/开庭策略.docx']).toBeDefined();
    const assembly = await PDFDocument.load(entries['04-汇编/案件材料汇编.pdf']);
    expect(assembly.getPageCount()).toBe(3);
    expect(assembly.catalog.lookupMaybe((await import('pdf-lib')).PDFName.of('Outlines'), (await import('pdf-lib')).PDFDict)).toBeDefined();
    for (const artifact of manifest.artifacts) expect((await hashFileSha256(artifact.path)).sha256).toBe(artifact.sha256);
    expect(await fs.readFile(artifactPath)).toEqual(oldArtifact);
    expect((state.ledger!.task(task.id).result as LegalIntakeResult).deliveries).toHaveLength(1);
    const repeated = await state.handlers.get('legal-delivery:run')!({}, { taskId: task.id });
    expect(repeated).toEqual({ ok: true, taskId: started.taskId });
    expect(state.ledger!.state.tasks.filter((item) => item.kind === 'legal-delivery')).toHaveLength(1);
  }, 30_000);
});
