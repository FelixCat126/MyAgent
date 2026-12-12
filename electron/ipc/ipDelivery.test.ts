// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import { PDFDocument, PDFDict, PDFName, StandardFonts } from 'pdf-lib';
import { unzipSync } from 'fflate';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { TaskLedger } from '../workbench-runtime/taskStore';
import type { IpDeliveryResult, IpReviewResult, IpReviewRunInput } from '../../src/features/ipCn/api';
import type { PatentClaim, TrademarkSign } from '../../src/features/ipCn/types';
import { hashFile, listRelativeFiles, sha256 } from '../ip-delivery/files';
import { verifyIpDeliveryArchive } from '../ip-delivery/archive';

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
    if (!state.enabled) throw Object.assign(new Error('知识产权包欠费'), { code: 'ENTITLEMENT_REQUIRED' });
  },
}));
vi.mock('../utils/documentText', () => ({ isSensitiveReadPath: () => false }));
vi.mock('../utils/documentBuffer', () => ({
  documentBuffer: async () => {
    const pdf = await PDFDocument.create();
    const page = pdf.addPage([595.28, 841.89]);
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    page.drawText('IP source review - deterministic reading copy', { x: 36, y: 790, size: 12, font });
    return pdf.save();
  },
}));
vi.mock('../workbench-runtime', () => ({
  getRuntimeLedger: async () => state.ledger,
  notifyRuntimeChanged: () => undefined,
  registerRuntimeTaskExecutor: (kind: string, executor: (task: any) => Promise<void>) => state.executors.set(kind, executor),
  registerRuntimeTaskCanceller: (kind: string, canceller: (task: any) => void) => state.cancellers.set(kind, canceller),
}));

import { ipReviewRevise, ipReviewRun } from './ipReview';
import { ipDeliveryRun } from './ipDelivery';

async function waitForTask(id: string): Promise<any> {
  for (let index = 0; index < 400; index += 1) {
    const task = state.ledger!.task(id);
    if (['completed', 'failed', 'cancelled', 'awaiting_action'].includes(task.status)) return task;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('task timeout');
}

async function runReview(input: IpReviewRunInput): Promise<{ id: string; result: IpReviewResult }> {
  const started = await ipReviewRun(input);
  const task = await waitForTask(started.taskId);
  expect(task.status, task.error).toBe('completed');
  return { id: task.id, result: task.result as IpReviewResult };
}

async function runDelivery(taskId: string): Promise<{ id: string; result: IpDeliveryResult }> {
  const started = await ipDeliveryRun({ taskId });
  const task = await waitForTask(started.taskId);
  expect(task.status, task.error).toBe('completed');
  return { id: task.id, result: task.result as IpDeliveryResult };
}

async function file(name: string, bytes: Uint8Array | string): Promise<string> {
  const target = path.join(state.fixture, name);
  await fs.writeFile(target, bytes);
  return target;
}

async function patentInput(): Promise<IpReviewRunInput> {
  const claimPath = await file('patent.txt', '一种装置；包括处理器；包括存储器。');
  const materialPath = await file('material.txt', '一种装置；包括处理器。');
  const claim: PatentClaim = {
    id: 'claim-delivery', patentId: 'CN-DELIVERY', claimNumber: '1', kind: 'independent', revision: 1,
    text: '一种装置；包括处理器；包括存储器。',
    source: { id: 'claim-source', quality: 'original', locator: '权利要求1' },
    confirmation: { status: 'confirmed', subjectRevision: 1, reviewer: 'human', decidedAt: '2026-01-01T00:00:00Z' },
  };
  return {
    title: '专利对照交付', kind: 'patent', outputDirectory: path.join(state.fixture, 'review-output'),
    sources: [{ sourceId: 'claim-source', path: claimPath }, { sourceId: 'material-source', path: materialPath, ocr: true }],
    input: {
      patentId: 'CN-DELIVERY', claims: [claim], selectedClaimId: claim.id,
      materials: [{ id: 'material', text: '一种装置；包括处理器。', revision: 1, source: { id: 'material-source', quality: 'ocr', ocr: true } }],
    },
  };
}

function trademarkSign(id: string, sourceId: string, imagePath: string, imageSha: string, text: string, goodsId: string): TrademarkSign {
  return {
    id, text, revision: 1,
    sources: [{ id: sourceId, quality: 'original', locator: `${id}-注册材料` }],
    image: {
      uri: `file://${imagePath}`, mimeType: path.extname(imagePath).toLowerCase() === '.png' ? 'image/png' : 'image/jpeg',
      width: 1, height: 1, byteLength: 1, sha256: imageSha,
      source: { id: sourceId, quality: 'original', locator: `${id}-图样` },
    },
    goods: [{ id: goodsId, description: '计算机软件', classNumber: 9, classificationVersion: 'NCL-12-2026', sources: [{ id: sourceId, quality: 'original', locator: `${id}-商品` }] }],
  };
}

describe('ipDelivery real files', () => {
  beforeEach(async () => {
    state.fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-ip-delivery-'));
    state.ledger = new TaskLedger(path.join(state.fixture, 'runtime.json'));
    await state.ledger.load();
    state.enabled = true;
    state.entitlementCalls = [];
  });

  afterEach(async () => {
    await fs.rm(state.fixture, { recursive: true, force: true, maxRetries: 5, retryDelay: 20 });
  });

  it('embeds actual PNG/JPEG in DOCX and PDF and seals every ZIP entry in manifest', async () => {
    const canvas = createCanvas(48, 32);
    const context = canvas.getContext('2d');
    context.fillStyle = '#c026d3'; context.fillRect(0, 0, 48, 32);
    context.fillStyle = '#ffffff'; context.fillRect(8, 8, 32, 16);
    const png = canvas.toBuffer('image/png');
    context.fillStyle = '#0f766e'; context.fillRect(0, 0, 48, 32);
    const jpeg = canvas.toBuffer('image/jpeg');
    const leftPath = await file('left.png', png);
    const rightPath = await file('right.jpg', jpeg);
    const input: IpReviewRunInput = {
      title: '商标材料对比', kind: 'trademark', outputDirectory: path.join(state.fixture, 'trademark-review'),
      sources: [{ sourceId: 'left-image', path: leftPath }, { sourceId: 'right-image', path: rightPath }],
      input: {
        left: trademarkSign('left', 'left-image', leftPath, sha256(png), 'ＡＢＣ', 'goods-left'),
        right: trademarkSign('right', 'right-image', rightPath, sha256(jpeg), 'abc', 'goods-right'),
      },
    };
    const review = await runReview(input);
    expect(review.result.result.kind).toBe('trademark');
    if (review.result.result.kind === 'trademark') {
      expect(review.result.result.left.image).toMatchObject({ width: 48, height: 32, byteLength: png.length, sha256: sha256(png) });
      expect(review.result.result.right.image).toMatchObject({ mimeType: 'image/jpeg', sha256: sha256(jpeg) });
    }
    const delivery = await runDelivery(review.id);
    const { record, manifest } = delivery.result;

    const docxEntries = unzipSync(await fs.readFile(record.docx.path));
    const media = Object.entries(docxEntries).filter(([name]) => name.startsWith('word/media/') && !name.endsWith('/'));
    expect(media).toHaveLength(2);
    expect(new Set(media.map(([, bytes]) => sha256(bytes)))).toEqual(new Set([sha256(png), sha256(jpeg)]));
    const documentXml = new TextDecoder().decode(docxEntries['word/document.xml']);
    expect(documentXml).toContain('商标材料对比表');
    expect(documentXml).toContain('NCL-12-2026');

    const pdf = await PDFDocument.load(await fs.readFile(record.pdf.path));
    expect(pdf.getPageCount()).toBeGreaterThanOrEqual(2);
    const resources = pdf.getPage(pdf.getPageCount() - 1).node.lookup(PDFName.of('Resources'), PDFDict);
    const xobjects = resources.lookup(PDFName.of('XObject'), PDFDict);
    expect(xobjects.entries().length).toBe(2);
    const readable = await getDocument({ data: new Uint8Array(await fs.readFile(record.pdf.path)), disableWorker: true, standardFontDataUrl: path.join(process.cwd(), 'node_modules', 'pdfjs-dist', 'standard_fonts') + path.sep } as Parameters<typeof getDocument>[0]).promise;
    const pageTexts: string[] = [];
    for (let pageNumber = 1; pageNumber <= readable.numPages; pageNumber += 1) {
      const content = await (await readable.getPage(pageNumber)).getTextContent();
      pageTexts.push(content.items.map((item) => 'str' in item ? item.str : '').join(' '));
    }
    await readable.destroy();
    expect(pageTexts[0]).toContain(`1 / ${readable.numPages}`);
    expect(pageTexts.at(-1)).toContain('Trademark image appendix');
    expect(pageTexts.at(-1)).toContain('Left image');
    expect(pageTexts.at(-1)).toContain('Right image');
    expect(pageTexts.at(-1)).toContain(`${readable.numPages} / ${readable.numPages}`);

    const zipBytes = await fs.readFile(record.archive.path);
    expect(verifyIpDeliveryArchive(zipBytes).generationId).toBe(record.generationId);
    const entries = unzipSync(zipBytes);
    for (const artifact of manifest.artifacts) {
      expect(sha256(entries[artifact.relativePath])).toBe(artifact.sha256);
      expect(entries[artifact.relativePath].length).toBe(artifact.size);
    }
    const json = JSON.parse(await fs.readFile(record.json.path, 'utf8'));
    expect(json.sources.map((source: any) => source.sha256)).toEqual(expect.arrayContaining([sha256(png), sha256(jpeg)]));
    expect(json.sources.every((source: any) => source.path.startsWith(record.directory))).toBe(true);
    expect(json.result.goodsRows[0]).toMatchObject({ classificationVersion: 'NCL-12-2026' });

    const repeated = await ipDeliveryRun({ taskId: review.id });
    expect(repeated).toEqual({ ok: true, taskId: delivery.id });
    expect(state.ledger!.state.tasks.filter((task) => task.kind === 'ip-delivery')).toHaveLength(1);
  }, 30_000);

  it('creates a sectioned landscape patent chart and preserves the old delivery on revision', async () => {
    const input = await patentInput();
    const firstReview = await runReview(input);
    const firstDelivery = await runDelivery(firstReview.id);
    const oldDirectory = firstDelivery.result.record.directory;
    const oldHashes = new Map<string, string>();
    for (const relative of await listRelativeFiles(oldDirectory)) oldHashes.set(relative, (await hashFile(path.join(oldDirectory, relative))).sha256);
    const docx = unzipSync(await fs.readFile(firstDelivery.result.record.docx.path));
    const xml = new TextDecoder().decode(docx['word/document.xml']);
    expect(xml).toContain('候选要素 3');
    expect(xml).toContain('w:orient="landscape"');
    expect(xml).toContain('未定位不等于未具备该特征');
    expect((await PDFDocument.load(await fs.readFile(firstDelivery.result.record.pdf.path))).getPageCount()).toBeGreaterThan(0);
    const json = JSON.parse(await fs.readFile(firstDelivery.result.record.json.path, 'utf8'));
    expect(json.qa.warnings.some((warning: any) => warning.code === 'ocr')).toBe(true);

    const revised = structuredClone(input);
    if (revised.kind !== 'patent') throw new Error('patent fixture expected');
    revised.input.claims[0].text = '一种装置；包括处理器；包括人工确认的新模块。';
    revised.input.claims[0].revision = 2;
    revised.input.claims[0].confirmation = { status: 'confirmed', subjectRevision: 2, reviewer: 'human-2', decidedAt: '2026-02-01T00:00:00Z' };
    const secondStarted = await ipReviewRevise({ taskId: firstReview.id, input: revised, expectedRevision: 1 });
    const secondTask = await waitForTask(secondStarted.taskId);
    expect(secondTask.status, secondTask.error).toBe('completed');
    const secondDelivery = await runDelivery(secondTask.id);
    expect(secondDelivery.result.record.revision).toBe(2);
    expect(secondDelivery.result.record.directory).not.toBe(oldDirectory);
    for (const [relative, digest] of oldHashes) expect((await hashFile(path.join(oldDirectory, relative))).sha256).toBe(digest);
  }, 30_000);

  it('delivers a work timeline without filling unknown timezone or making ownership conclusions', async () => {
    const sourcePath = await file('work-evidence.txt', '创作记录与发布时间');
    const input: IpReviewRunInput = {
      title: '作品时间线', kind: 'work', outputDirectory: path.join(state.fixture, 'work-review'),
      sources: [{ sourceId: 'work-source', path: sourcePath, truncated: true }],
      input: {
        events: [
          { id: 'created', workId: 'work-1', kind: 'creation-claim', occurredAt: '2020', sources: [{ id: 'work-source', quality: 'original', locator: '创作页' }], revision: 1 },
          { id: 'published', workId: 'work-1', kind: 'publication', occurredAt: '2020-06-01T12:00:00', sources: [{ id: 'work-source', quality: 'verified-copy', locator: '发布页' }], revision: 1 },
        ],
        options: { workId: 'work-1' },
      },
    };
    const review = await runReview(input);
    const delivery = await runDelivery(review.id);
    const json = JSON.parse(await fs.readFile(delivery.result.record.json.path, 'utf8'));
    const published = json.result.entries.find((entry: any) => entry.event.id === 'published');
    expect(published.occurredAt.date).toMatchObject({ kind: 'unknown', reason: 'missing-timezone' });
    expect(published.occurredAt.orderable).toBe(false);
    expect(json.disclaimer).toContain('未定位不等于未具备');
    expect(json.result.earliest.status).toBe('answered');
    expect(json.qa.warnings.some((warning: any) => warning.code === 'truncation')).toBe(true);
    const docx = unzipSync(await fs.readFile(delivery.result.record.docx.path));
    expect(new TextDecoder().decode(docx['word/document.xml'])).toContain('非权属结论');
    expect((await PDFDocument.load(await fs.readFile(delivery.result.record.pdf.path))).getPageCount()).toBeGreaterThan(0);
  }, 30_000);

  it('resumes delivery after cancellation without replacing the rendered DOCX', async () => {
    const review = await runReview(await patentInput());
    const ledger = state.ledger!;
    const originalCheckpoint = ledger.checkpoint.bind(ledger);
    let aborted = false;
    vi.spyOn(ledger, 'checkpoint').mockImplementation(async (taskId, checkpoint) => {
      const result = await originalCheckpoint(taskId, checkpoint);
      const rendered = (checkpoint as any).renderedArtifacts;
      if (!aborted && rendered?.length === 1 && rendered[0].endsWith('.docx')) {
        aborted = true;
        state.cancellers.get('ip-delivery')!(ledger.task(taskId));
      }
      return result;
    });
    const started = await ipDeliveryRun({ taskId: review.id });
    const cancelled = await waitForTask(started.taskId);
    expect(cancelled.status, cancelled.error).toBe('cancelled');
    const checkpoint = cancelled.checkpoint as any;
    const docxName = checkpoint.renderedArtifacts[0];
    const stagedDocx = path.join(checkpoint.stagingDirectory, docxName);
    const before = await hashFile(stagedDocx);
    const running = await ledger.start(started.taskId, true);
    await state.executors.get('ip-delivery')!(running);
    expect(ledger.task(started.taskId).status).toBe('completed');
    const result = ledger.task(started.taskId).result as IpDeliveryResult;
    expect(result.record.docx.sha256).toBe(before.sha256);
    expect((await PDFDocument.load(await fs.readFile(result.record.pdf.path))).getPageCount()).toBeGreaterThan(0);
    expect(verifyIpDeliveryArchive(await fs.readFile(result.record.archive.path)).revision).toBe(1);
  }, 30_000);

  it('does not create a delivery task or files when entitlement is expired', async () => {
    const review = await runReview(await patentInput());
    state.enabled = false;
    await expect(ipDeliveryRun({ taskId: review.id })).rejects.toThrow('欠费');
    expect(state.ledger!.state.tasks.filter((task) => task.kind === 'ip-delivery')).toHaveLength(0);
    expect(state.entitlementCalls.at(-1)).toBe('ip-cn');
    await expect(fs.stat(path.join(review.result.directory, 'deliveries'))).rejects.toMatchObject({ code: 'ENOENT' });
  });
});
