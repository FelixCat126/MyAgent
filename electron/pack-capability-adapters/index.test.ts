// @vitest-environment node
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { createCanvas } from '@napi-rs/canvas';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { unzipSync } from 'fflate';
import type { ProfessionalPackOrigin } from '../../src/features/packs/types';
import type { RolePackPermission } from '../../src/features/rolePacks/types';
import { CapabilityBroker, HostCapabilityRegistry, InMemoryCapabilityGrantStore } from '../pack-host';
import type { PackCapabilityInvocation } from '../pack-execution';
import { BrokeredPackCapabilityAdapter, PACK_CAPABILITY_ADAPTER_IDS, registerPackCapabilityAdapters } from './index';

const documentBufferMock = vi.hoisted(() => vi.fn());
vi.mock('../utils/documentBuffer', () => ({
  documentBuffer: documentBufferMock,
}));

let fixture = '';
let output = '';
const origin: ProfessionalPackOrigin = { packId: 'adapter-test', version: '1.0.0', releaseDigest: 'a'.repeat(64), checkpointVersion: 1 };
let broker: BrokeredPackCapabilityAdapter;
let grants: InMemoryCapabilityGrantStore;
const verifiedResources = new Map<string, Uint8Array>();

function resourceKey(resourceOrigin: ProfessionalPackOrigin, relativePath: string): string {
  return JSON.stringify([resourceOrigin.packId, resourceOrigin.version, resourceOrigin.releaseDigest, relativePath]);
}

async function hostPdfBuffer(): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595.28, 841.89]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  page.drawText('Real host-rendered source report', { x: 36, y: 780, size: 14, font });
  return Buffer.from(await pdf.save());
}

beforeEach(async () => {
  verifiedResources.clear();
  documentBufferMock.mockReset();
  documentBufferMock.mockImplementation(hostPdfBuffer);
  fixture = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-pack-adapters-')));
  output = path.join(fixture, 'output');
  await fs.mkdir(output, { recursive: true });
  const registry = new HostCapabilityRegistry();
  grants = new InMemoryCapabilityGrantStore();
  registerPackCapabilityAdapters(registry, {
    readReleaseFile: async (resourceOrigin, relativePath) => {
      const resource = verifiedResources.get(resourceKey(resourceOrigin, relativePath));
      if (!resource) throw new Error('undeclared resource or release');
      return resource;
    },
    getSourceGrant: (sourceOrigin, capabilityId) => grants.findGrant(sourceOrigin.packId, sourceOrigin.releaseDigest, capabilityId),
  });
  for (const capabilityId of PACK_CAPABILITY_ADAPTER_IDS) {
    await grants.grant({ id: `grant-${capabilityId}`, packId: origin.packId, releaseDigest: origin.releaseDigest, capabilityId, createdAt: 1, outputRoot: output });
  }
  const activePermissions: RolePackPermission[] = ['files.read', 'files.write', 'documents.write', 'tools.invoke'];
  broker = new BrokeredPackCapabilityAdapter(new CapabilityBroker({
    registry, grants,
    checkPackEntitlement: async () => true,
    getActiveRelease: async () => ({ releaseDigest: origin.releaseDigest, declaredPermissions: activePermissions, grantedPermissions: activePermissions }),
  }));
});

afterEach(async () => { await fs.rm(fixture, { recursive: true, force: true }); });

function invoke(
  capabilityId: string,
  input: unknown,
  stepOutputs: PackCapabilityInvocation['stepOutputs'] = {},
  signal = new AbortController().signal,
  executionId = 'execution-one',
  binding: Partial<Pick<PackCapabilityInvocation, 'declarationId' | 'executionPurpose' | 'deliveryScope' | 'operation' | 'engineCheckpoint'>> & { origin?: ProfessionalPackOrigin } = {},
) {
  return broker.execute({
    origin: binding.origin ?? origin, executionId, declarationId: binding.declarationId ?? 'declaration', stepId: capabilityId, operation: binding.operation ?? 'run',
    ...(binding.executionPurpose ? { executionPurpose: binding.executionPurpose } : {}),
    ...(binding.deliveryScope ? { deliveryScope: binding.deliveryScope } : {}),
    ...(binding.engineCheckpoint !== undefined ? { engineCheckpoint: binding.engineCheckpoint } : {}),
    call: { capabilityId, apiVersion: '1.0.0', input }, idempotencyKey: `test:${capabilityId}`, stepOutputs, signal,
  }) as Promise<any>;
}

const RULE_FREE_BASIS = {
  kind: 'rule-free-deterministic',
  reason: 'Deterministic source reconciliation with no external rule dependency.',
} as const;

function ruleFreeFinal() {
  return { mode: 'final', testDraft: false, readyForFinalDelivery: true, ruleBasis: RULE_FREE_BASIS } as const;
}

function signedFinal(resources: Array<{ ruleSetId: string; relativePath: string; sha256: string }>, asOf = '2026-06-15') {
  return {
    mode: 'final', testDraft: false, readyForFinalDelivery: true,
    ruleBasis: { kind: 'signed-rule-resources', asOf, resources },
  } as const;
}

async function archiveFor(generationId: string, metadata: Record<string, unknown> = {}) {
  return invoke('archive.create', {
    name: `${generationId}.zip`,
    entries: [{ kind: 'inline-json', name: 'run.json', content: { schemaVersion: 1, generationId } }],
    manifest: { name: 'manifest.json', content: { schemaVersion: 1, generationId, ...metadata } },
  }, {}, new AbortController().signal, `execution-${generationId}`);
}

function addProductionResource(
  relativePath: string,
  overrides: Record<string, unknown> = {},
  resourceOrigin: ProfessionalPackOrigin = origin,
) {
  const ruleSet = {
    ruleSetId: 'tax-v1', version: '1.0.0', jurisdiction: 'CN',
    effectiveFrom: '2026-01-01', effectiveTo: '2026-12-31',
    issuer: 'official-source', source: 'https://example.invalid/official',
    retrievedAt: '2026-01-01T00:00:00Z', reviewStatus: 'verified',
    synthetic: false, testOnly: false, hash: 'a'.repeat(64),
    ...overrides,
  };
  const bytes = Buffer.from(JSON.stringify(ruleSet), 'utf8');
  verifiedResources.set(resourceKey(resourceOrigin, relativePath), bytes);
  return {
    ruleSetId: String(ruleSet.ruleSetId), relativePath,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
}

async function expectNoPublication(generationId: string) {
  await expect(fs.lstat(path.join(output, 'published', generationId))).rejects.toMatchObject({ code: 'ENOENT' });
}

describe('real professional pack capability adapters', () => {
  it('freezes authorized tables and publishes string-money XLSX, DOCX and ZIP without overwrite', async () => {
    const sourcePath = path.join(fixture, 'invoice.xlsx');
    const book = new ExcelJS.Workbook();
    book.addWorksheet('台账').addRows([['号码', '金额'], ['INV-1', '100.00']]);
    await book.xlsx.writeFile(sourcePath);
    await grants.grant({ id: 'grant-source.read', packId: origin.packId, releaseDigest: origin.releaseDigest, capabilityId: 'source.read', createdAt: 2, sourcePaths: [sourcePath], outputRoot: output });
    const input = { requestId: 'request-one', sources: [{ id: 'invoice', path: sourcePath, name: 'invoice.xlsx', sheet: '台账', range: 'A1:B2' }] };
    const frozen = await invoke('source.read', input);
    expect(frozen.sources[0].provenance.sha256).toMatch(/^[a-f0-9]{64}$/);
    const preview = await invoke('table.preview', frozen);
    expect(preview.sources[0].table.rows).toHaveLength(2);

    const document = await invoke('document.create', { name: '说明.docx', content: { format: 'markdown', text: '# 对账说明\n\n金额 100.00' } });
    const workbook = await invoke('workbook.create', { name: '结果.xlsx', sheets: [{ name: '汇总', columns: ['金额'], rows: [['100.00']], stringAmountColumns: [0] }] });
    expect(document.artifact.type).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    expect(workbook.artifact.type).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    const archive = await invoke('archive.create', {
      name: '交付.zip', entries: [
        { kind: 'artifact-step', stepId: 'document', name: '说明.docx' },
        { kind: 'artifact-step', stepId: 'workbook', name: '结果.xlsx' },
        { kind: 'inline-json', name: 'run.json', content: { ok: true } },
      ], manifest: { name: 'manifest.json', content: { generationId: 'generation-one' } },
    }, {
      document: { output: document }, workbook: { output: workbook },
    });
    const published = await invoke('publish.artifacts', archive, {}, new AbortController().signal, 'execution-generation-one');
    expect(published.published).toBe(true);
    expect(published.generationId).toBe('generation-one');
    expect(published.directory).toBe(path.join(output, 'published', 'generation-one'));
    expect(published).toMatchObject({
      mode: 'draft', testDraft: true, readyForFinalDelivery: false,
      classification: {
        mode: 'draft', testDraft: true, readyForFinalDelivery: false,
        ruleBasis: { kind: 'legacy-unclassified', reason: expect.stringMatching(/\S/) },
      },
    });
    const resultBook = new ExcelJS.Workbook();
    await resultBook.xlsx.readFile(published.artifacts.find((item: any) => item.path.endsWith('结果.xlsx')).path);
    expect(resultBook.getWorksheet('汇总')!.getCell('A2').value).toBe('100.00');
    const docx = unzipSync(await fs.readFile(published.artifacts.find((item: any) => item.path.endsWith('说明.docx')).path));
    expect(new TextDecoder().decode(docx['word/document.xml'])).toContain('对账说明');
    const zip = unzipSync(await fs.readFile(published.archive.path));
    expect(Object.keys(zip)).toEqual(expect.arrayContaining(['说明.docx', '结果.xlsx', 'run.json', 'manifest.json']));
    const persistedManifest = JSON.parse(new TextDecoder().decode(zip['manifest.json']));
    expect(persistedManifest).toMatchObject({
      mode: 'draft', testDraft: true, readyForFinalDelivery: false,
      classification: { mode: 'draft', testDraft: true, readyForFinalDelivery: false },
      ruleBasis: { kind: 'legacy-unclassified' },
    });
    const firstHash = published.archive.sha256;
    const repeatedWorkbook = await invoke('workbook.create', { name: '结果.xlsx', sheets: [{ name: '汇总', columns: ['金额'], rows: [['100.00']], stringAmountColumns: [0] }] });
    expect(repeatedWorkbook.artifact.sha256).toBe(workbook.artifact.sha256);
    const repeated = await invoke('publish.artifacts', archive, {}, new AbortController().signal, 'execution-generation-one');
    expect(repeated.archive.sha256).toBe(firstHash);
    expect(repeated).toMatchObject({
      mode: 'draft', testDraft: true, readyForFinalDelivery: false,
      publicationContext: {
        origin, taskId: 'execution-generation-one', executionId: 'declaration', generationId: 'generation-one',
        scope: 'legacy-unclassified', planDigest: expect.stringMatching(/^[a-f0-9]{64}$/), artifacts: published.artifacts,
      },
    });
    expect(repeated.publicationContext.planDigest).toBe(published.publicationContext.planDigest);
    const changedPlan = structuredClone(archive);
  changedPlan.manifest.changed = true;
  await expect(invoke('publish.artifacts', changedPlan, {}, new AbortController().signal, 'execution-generation-one'))
    .rejects.toMatchObject({ cause: expect.objectContaining({ message: expect.stringMatching(/已绑定其他任务/) }) });
  await expect(invoke('workbook.create', { name: '结果.xlsx', sheets: [] })).rejects.toThrow();
  });

  it('discovers only sheet/header proposals and binds confirmed mappings to the discovered bytes', async () => {
    const sourcePath = path.join(fixture, 'close.xlsx');
    const book = new ExcelJS.Workbook();
    book.addWorksheet('科目').addRows([
      ['科目编码', '科目名称', '科目类别', '余额方向', '辅助核算'],
      ['1001', '库存现金', '资产', '借', '现金'],
    ]);
    const vouchers = book.addWorksheet('凭证');
    vouchers.addRow(['2026 年 1 月']);
    vouchers.addRow(['凭证号', '行号', '日期', '科目编码', '借方金额', '贷方金额', '过账证据']);
    vouchers.addRow(['V-1', '1', '2026-01-01', '1001', '100.00', '0.00', 'POST-1']);
    book.addWorksheet('空白');
    await book.xlsx.writeFile(sourcePath);
    await grants.grant({ id: 'grant-workbook.discover', packId: origin.packId, releaseDigest: origin.releaseDigest, capabilityId: 'workbook.discover', createdAt: 2, sourcePaths: [sourcePath], outputRoot: output });
    await grants.grant({ id: 'grant-source.read', packId: origin.packId, releaseDigest: origin.releaseDigest, capabilityId: 'source.read', createdAt: 2, sourcePaths: [sourcePath], outputRoot: output });

    const discovered = await invoke('workbook.discover', {
      requestId: 'discovery-one', sources: [{ id: 'close-book', path: sourcePath }],
    });
    expect(discovered.files).toHaveLength(1);
    expect(discovered.files[0]).toMatchObject({ id: 'close-book', path: sourcePath, name: 'close.xlsx', sha256: expect.stringMatching(/^[a-f0-9]{64}$/) });
    expect(discovered.files[0].sheets).toEqual([
      { name: '科目', range: 'A1:E2', headerRow: 1, headers: ['科目编码', '科目名称', '科目类别', '余额方向', '辅助核算'] },
      { name: '凭证', range: 'A2:G3', headerRow: 2, headers: ['凭证号', '行号', '日期', '科目编码', '借方金额', '贷方金额', '过账证据'] },
      { name: '空白', range: 'A1:A1', headerRow: 0, headers: [] },
    ]);
    expect(JSON.stringify(discovered)).not.toContain('INV-SECRET');
    expect(JSON.stringify(discovered)).not.toContain('POST-1');

    const confirmation = {
      requestId: 'confirmed-one',
      sources: [{
        id: 'accounts', path: sourcePath, sheet: '科目', range: 'A1:E2',
        discoverySha256: discovered.files[0].sha256, discoverySize: discovered.files[0].size,
      }],
    };
    const frozen = await invoke('source.read', confirmation);
    expect(frozen.sources[0].provenance.sha256).toBe(discovered.files[0].sha256);
    await expect(invoke('source.read', {
      ...confirmation,
      sources: [{ ...confirmation.sources[0], discoverySha256: '0'.repeat(64) }],
    })).rejects.toMatchObject({ cause: expect.objectContaining({ message: expect.stringMatching(/已变化.*重新发现/) }) });
    await expect(invoke('source.read', {
      ...confirmation,
      sources: [{ ...confirmation.sources[0], discoverySize: discovered.files[0].size + 1 }],
    })).rejects.toMatchObject({ cause: expect.objectContaining({ message: expect.stringMatching(/已变化.*重新发现/) }) });
  });

  it('rejects merging different artifacts into an existing generation while preserving the original bytes', async () => {
    const generationId = 'collision-generation';
    const first = await archiveFor(generationId);
    const published = await invoke('publish.artifacts', first, {}, new AbortController().signal, `execution-${generationId}`);
    expect(published.published).toBe(true);

    const changed = await invoke('archive.create', {
      name: `${generationId}.zip`,
      entries: [{ kind: 'inline-json', name: 'run.json', content: { schemaVersion: 1, generationId, changed: true } }],
      manifest: { name: 'manifest.json', content: { schemaVersion: 1, generationId } },
    }, {}, new AbortController().signal, 'execution-collision-second');
    await expect(invoke('publish.artifacts', changed, {}, new AbortController().signal, 'execution-collision-second')).rejects.toMatchObject({
      code: 'CAPABILITY_EXECUTION_FAILED',
      cause: expect.objectContaining({ message: expect.stringMatching(/已绑定其他任务|different published generation/) }),
    });
    const original = JSON.parse(await fs.readFile(path.join(published.directory, 'run.json'), 'utf8'));
    expect(original).toEqual({ schemaVersion: 1, generationId });
    expect(original).not.toHaveProperty('changed');
    await expect(invoke('publish.artifacts', first, {}, new AbortController().signal, `execution-${generationId}`)).resolves.toMatchObject({
      published: true, generationId, archive: { sha256: published.archive.sha256 },
    });
  });

  it('binds generation replay to the exact task, signed execution, scope and plan', async () => {
    const generationId = 'strict-binding-generation';
    const taskId = `execution-${generationId}`;
    const archive = await archiveFor(generationId);
    const binding = { declarationId: 'deliver-current', executionPurpose: 'delivery', deliveryScope: 'ordinary' } as const;
    const first = await invoke('publish.artifacts', archive, {}, new AbortController().signal, taskId, binding);
    expect(first.publicationContext).toMatchObject({
      taskId, executionId: 'deliver-current', generationId, purpose: 'delivery', scope: 'ordinary',
      planDigest: expect.stringMatching(/^[a-f0-9]{64}$/), artifacts: first.artifacts,
    });
    await expect(invoke('publish.artifacts', archive, {}, new AbortController().signal, taskId, binding)).resolves.toMatchObject({
      published: true, archive: { sha256: first.archive.sha256 },
    });
    await expect(invoke('publish.artifacts', archive, {}, new AbortController().signal, 'another-task', binding)).rejects.toMatchObject({
      cause: expect.objectContaining({ message: expect.stringMatching(/已绑定其他任务/) }),
    });
    await expect(invoke('publish.artifacts', archive, {}, new AbortController().signal, taskId, {
      ...binding, deliveryScope: 'sensitive',
    })).rejects.toMatchObject({ cause: expect.objectContaining({ message: expect.stringMatching(/已绑定其他任务/) }) });
    const changedPlan = structuredClone(archive);
    changedPlan.manifest.generationMarker = 'different-plan';
    await expect(invoke('publish.artifacts', changedPlan, {}, new AbortController().signal, taskId, binding)).rejects.toMatchObject({
      cause: expect.objectContaining({ message: expect.stringMatching(/已绑定其他任务/) }),
    });
    expect(JSON.parse(await fs.readFile(path.join(first.directory, 'run.json'), 'utf8'))).toEqual({ schemaVersion: 1, generationId });
  });

  it('publishes explicit rule-free finals and preserves non-test draft classification', async () => {
    const finalClassification = ruleFreeFinal();
    const finalArchive = await archiveFor('rule-free-final', { classification: finalClassification });
    const finalPublished = await invoke('publish.artifacts', finalArchive);
    expect(finalPublished).toMatchObject({
      published: true, mode: 'final', testDraft: false, readyForFinalDelivery: true,
      ruleBasis: RULE_FREE_BASIS, classification: finalClassification,
    });
    const finalZip = unzipSync(await fs.readFile(finalPublished.archive.path));
    const finalManifest = JSON.parse(new TextDecoder().decode(finalZip['manifest.json']));
    expect(finalManifest).toMatchObject({
      mode: 'final', testDraft: false, readyForFinalDelivery: true,
      ruleBasis: RULE_FREE_BASIS, classification: finalClassification,
    });

    const draftClassification = { ...finalClassification, mode: 'draft', readyForFinalDelivery: false } as const;
    const draftArchive = await archiveFor('rule-free-draft', { classification: draftClassification });
    const draftPublished = await invoke('publish.artifacts', draftArchive);
    expect(draftPublished).toMatchObject({
      mode: 'draft', testDraft: false, readyForFinalDelivery: false,
      classification: draftClassification,
    });
  });

  it('limits the no-cross-border final basis to the compliance pack origin', async () => {
    const classification = {
      mode: 'final', testDraft: false, readyForFinalDelivery: true,
      ruleBasis: { kind: 'no-cross-border-rule-required', asOf: '2026-06-15', reason: 'No active cross-border route.' },
    } as const;
    const input = {
      name: 'no-route.zip', entries: [{ kind: 'inline-json', name: 'run.json', content: { schemaVersion: 1 } }],
      manifest: { name: 'manifest.json', content: { generationId: 'no-route-final', classification } },
    };
    const foreignArchive = await invoke('archive.create', input);
    await expect(invoke('publish.artifacts', foreignArchive)).rejects.toMatchObject({
      cause: expect.objectContaining({ message: expect.stringMatching(/只允许用于合规包/) }),
    });
    await expectNoPublication('no-route-final');

    const complianceOrigin: ProfessionalPackOrigin = { ...origin, packId: 'compliance-cn' };
    for (const capabilityId of ['archive.create', 'publish.artifacts']) {
      await grants.grant({
        id: `grant-compliance-${capabilityId}`, packId: complianceOrigin.packId, releaseDigest: complianceOrigin.releaseDigest,
        capabilityId, createdAt: 2, outputRoot: output,
      });
    }
    const archive = await invoke('archive.create', input, {}, new AbortController().signal, 'execution-compliance-no-route', { origin: complianceOrigin });
    const published = await invoke('publish.artifacts', archive, {}, new AbortController().signal, 'execution-compliance-no-route', { origin: complianceOrigin });
    expect(published).toMatchObject({ published: true, mode: 'final', classification });
  });

  it('verifies every signed production rule resource for a valid final publication', async () => {
    const first = addProductionResource('rules/first.json', { ruleSetId: 'rule-one' });
    const second = addProductionResource('rules/second.json', { ruleSetId: 'rule-two' });
    const classification = signedFinal([first, second]);
    const archived = await archiveFor('signed-resource-final', { classification });
    const published = await invoke('publish.artifacts', archived);
    expect(published).toMatchObject({
      published: true, mode: 'final', testDraft: false, readyForFinalDelivery: true,
      classification,
    });
    expect(published.ruleBasis).toEqual(classification.ruleBasis);
    expect(published.artifacts.every((artifact: any) => artifact.kind && artifact.sha256)).toBe(true);
  });

  it('allows explicit structural rules only for TEST-ONLY drafts and rejects forged production labels', async () => {
    const testDescriptor = addProductionResource('rules/structural-draft.json', {
      ruleSetId: 'STRUCTURAL-TEST-DRAFT', issuer: 'STRUCTURAL-TEST-NOT-OFFICIAL', testOnly: true, synthetic: true,
    });
    const testBasis = { kind: 'signed-rule-resources', asOf: '2026-06-15', resources: [testDescriptor] };
    const draftRead = await invoke('pack.resource.read', {
      mode: 'draft', delivery: { mode: 'draft' }, ruleResourceBasis: testBasis,
    });
    expect(draftRead.resourceDisposition).toBe('test-only');
    expect(draftRead.resource.content.ruleSetId).toBe('STRUCTURAL-TEST-DRAFT');
    await expect(invoke('pack.resource.read', {
      mode: 'final', delivery: { mode: 'final' }, ruleResourceBasis: testBasis,
    })).rejects.toMatchObject({ cause: expect.objectContaining({ message: expect.stringMatching(/生产执行/) }) });

    const draftClassification = {
      mode: 'draft', testDraft: false, readyForFinalDelivery: false,
      ruleBasis: testBasis,
    };
    const archiveInput = {
      name: 'ordinary-looking.zip', entries: [{ kind: 'inline-json', name: 'run.json', content: { ok: true } }],
      manifest: { name: 'manifest.json', content: { generationId: 'structural-draft', classification: draftClassification } },
    };
    const testSteps = { 'read-rule': { output: { resourceDisposition: 'test-only' } } };
    await expect(invoke('archive.create', archiveInput, testSteps)).rejects.toMatchObject({
      cause: expect.objectContaining({ message: expect.stringMatching(/testDraft=true/) }),
    });
    const testDraft = await invoke('archive.create', {
      ...archiveInput, name: 'TEST-ONLY-structural-draft.zip',
      manifest: {
        name: 'manifest.json', content: {
          generationId: 'structural-draft',
          classification: { ...draftClassification, testDraft: true },
        },
      },
    }, testSteps);
    expect(testDraft.classification).toMatchObject({ mode: 'draft', testDraft: true });

    const forgedDescriptor = addProductionResource('rules/forged-structural.json', {
      ruleSetId: 'STRUCTURAL-TEST-FORGED', issuer: 'STRUCTURAL-TEST-NOT-OFFICIAL',
      synthetic: false, testOnly: false,
    });
    const forgedFinal = await archiveFor('forged-structural-final', {
      classification: signedFinal([forgedDescriptor]),
    });
    await expect(invoke('publish.artifacts', forgedFinal)).rejects.toMatchObject({
      cause: expect.objectContaining({ message: expect.stringMatching(/生产规则/) }),
    });
    await expectNoPublication('forged-structural-final');
  });

  it('rejects unready, test, malformed and resource-less explicit finals without downgrading them', async () => {
    const cases: Array<[string, Record<string, unknown>]> = [
      ['unready-final', { classification: { ...ruleFreeFinal(), readyForFinalDelivery: false } }],
      ['test-draft-final', { classification: { ...ruleFreeFinal(), testDraft: true } }],
      ['missing-rule-basis-final', { mode: 'final', testDraft: false, readyForFinalDelivery: true, reviewStatus: 'verified' }],
      ['missing-resources-final', { classification: signedFinal([]) }],
      ['missing-asof-final', { classification: signedFinal([{ ruleSetId: 'tax-v1', relativePath: 'rules/tax.json', sha256: 'a'.repeat(64) }], '') }],
      ['malformed-mode', { mode: 'production', testDraft: false, readyForFinalDelivery: true, ruleBasis: RULE_FREE_BASIS }],
    ];
    for (const [generationId, metadata] of cases) {
      await expect(archiveFor(generationId, metadata)).rejects.toThrow();
      await expectNoPublication(generationId);
    }

    const legacy = await archiveFor('legacy-explicit-final');
    legacy.mode = 'final';
    await expect(invoke('publish.artifacts', legacy)).rejects.toMatchObject({
      cause: expect.objectContaining({ message: expect.stringMatching(/不一致|分类/) }),
    });
    await expectNoPublication('legacy-explicit-final');
  });

  it('fails closed for explicit final review blockers before archive or publish creates output', async () => {
    const blocked: Array<[string, Record<string, unknown>]> = [
      ['pending-review', { review: { status: 'pending', readyForFinalDelivery: true } }],
      ['pending-count', { reviewSummary: { readyForFinalDelivery: true, pendingCount: 1 } }],
      ['rejected-count', { reviewSummary: { readyForFinalDelivery: true, rejectedCount: 1 } }],
      ['revise-count', { reviewSummary: { readyForFinalDelivery: true, reviseRequiredCount: 1 } }],
      ['pending-issue', { issues: [{ status: 'pending', resolution: 'review' }] }],
      ['rejected-issue', { issues: [{ status: 'rejected', resolution: 'review' }] }],
      ['revise-issue', { issues: [{ status: 'revise-required' }] }],
      ['revise-resolution', { issues: [{ status: 'reviewed', resolution: 'revise' }] }],
      ['readiness-contradiction', { review: { readyForFinalDelivery: false } }],
    ];
    for (const [name, reviewMetadata] of blocked) {
      const generationId = `blocked-final-${name}`;
      await expect(archiveFor(generationId, { classification: ruleFreeFinal(), ...reviewMetadata })).rejects.toMatchObject({
        cause: expect.objectContaining({ message: expect.stringMatching(/复核|修订|矛盾/) }),
      });
      await expect(fs.lstat(path.join(output, 'requests', `execution-${generationId}`))).rejects.toMatchObject({ code: 'ENOENT' });
      await expectNoPublication(generationId);
    }

    const valid = await archiveFor('reviewed-final', {
      classification: ruleFreeFinal(),
      review: { readyForFinalDelivery: true, pendingCount: 0, rejectedCount: 0, reviseRequiredCount: 0 },
      issues: [{ status: 'reviewed', resolution: 'review' }],
    });
    await expect(invoke('publish.artifacts', valid)).resolves.toMatchObject({ published: true, mode: 'final' });

    const outerContradiction = await archiveFor('outer-review-contradiction', { classification: ruleFreeFinal() });
    outerContradiction.reviewSummary = { readyForFinalDelivery: false };
    await expect(invoke('publish.artifacts', outerContradiction)).rejects.toMatchObject({
      cause: expect.objectContaining({ message: expect.stringMatching(/矛盾/) }),
    });
    await expectNoPublication('outer-review-contradiction');

    const manifestContradiction = await archiveFor('manifest-review-contradiction', { classification: ruleFreeFinal() });
    manifestContradiction.manifest.issues = [{ status: 'pending' }];
    await expect(invoke('publish.artifacts', manifestContradiction)).rejects.toMatchObject({
      cause: expect.objectContaining({ message: expect.stringMatching(/复核/) }),
    });
    await expectNoPublication('manifest-review-contradiction');

    const draft = await archiveFor('pending-draft', {
      classification: { ...ruleFreeFinal(), mode: 'draft', readyForFinalDelivery: false },
      reviewSummary: { readyForFinalDelivery: false, pendingCount: 1 },
      issues: [{ status: 'pending', resolution: 'review' }],
    });
    await expect(invoke('publish.artifacts', draft)).resolves.toMatchObject({ published: true, mode: 'draft' });
  });

  it('rejects synthetic, test-only, pending and ineffective signed rules before creating output', async () => {
    const cases: Array<[string, Record<string, unknown>]> = [
      ['synthetic-rule-final', { synthetic: true }],
      ['test-only-rule-final', { testOnly: true }],
      ['pending-rule-final', { reviewStatus: 'pending' }],
      ['ineffective-rule-final', { effectiveFrom: '2027-01-01', effectiveTo: '2027-12-31' }],
    ];
    for (const [generationId, overrides] of cases) {
      const resource = addProductionResource(`rules/${generationId}.json`, overrides);
      const archived = await archiveFor(generationId, { classification: signedFinal([resource]) });
      await expect(invoke('publish.artifacts', archived)).rejects.toThrow();
      await expectNoPublication(generationId);
    }
  });

  it('rejects missing, wrong-hash and wrong-origin rule resources before creating output', async () => {
    const missingDescriptor = { ruleSetId: 'tax-v1', relativePath: 'rules/missing-final.json', sha256: 'a'.repeat(64) };
    const missingArchive = await archiveFor('missing-resource-final', { classification: signedFinal([missingDescriptor]) });
    await expect(invoke('publish.artifacts', missingArchive)).rejects.toThrow();
    await expectNoPublication('missing-resource-final');

    const wrongHash = addProductionResource('rules/wrong-hash-final.json');
    wrongHash.sha256 = '0'.repeat(64);
    const wrongHashArchive = await archiveFor('wrong-hash-final', { classification: signedFinal([wrongHash]) });
    await expect(invoke('publish.artifacts', wrongHashArchive)).rejects.toMatchObject({
      cause: expect.objectContaining({ message: expect.stringMatching(/SHA-256/) }),
    });
    await expectNoPublication('wrong-hash-final');

    const wrongOrigin = addProductionResource(
      'rules/wrong-origin-final.json', {},
      { ...origin, releaseDigest: 'b'.repeat(64) },
    );
    const wrongOriginArchive = await archiveFor('wrong-origin-final', { classification: signedFinal([wrongOrigin]) });
    await expect(invoke('publish.artifacts', wrongOriginArchive)).rejects.toMatchObject({
      cause: expect.objectContaining({ message: expect.stringMatching(/undeclared resource or release/) }),
    });
    await expectNoPublication('wrong-origin-final');
  });

  it('sizes workbook columns from content and paginates wide sheets without microscopic print scaling', async () => {
    const columns = Array.from({ length: 16 }, (_, index) => `字段${index + 1}`);
    const rows = [columns.map((_, index) => index === 15 ? `source=${'x'.repeat(120)}` : '123.00')];
    const rendered = await invoke('workbook.create', { name: '宽表.xlsx', sheets: [{ name: '宽表', columns, rows, stringAmountColumns: columns.map((_, index) => index) }] });
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(rendered.artifact.path);
    const sheet = workbook.getWorksheet('宽表')!;
    expect(sheet.getCell('P2').value).toBe(rows[0]![15]);
    expect(sheet.getCell('P2').type).toBe(ExcelJS.ValueType.String);
    expect(sheet.getColumn(16).width).toBe(42);
    expect(sheet.pageSetup.fitToWidth).toBeGreaterThan(1);
    expect(sheet.pageSetup.printTitlesColumn).toBe('A:A');
    expect(sheet.pageSetup.printTitlesRow).toBe('1:1');
    expect(sheet.pageSetup.horizontalCentered).toBe(true);
  });

  it('reads only declared resources from the exact verified origin and preserves the envelope', async () => {
    const relativePath = 'rules/tax-v1.json';
    const ruleSet = { ruleSetId: 'tax-v1', version: '1.0.0', rates: [{ name: 'standard', value: '0.13' }] };
    verifiedResources.set(resourceKey(origin, relativePath), Buffer.from(JSON.stringify(ruleSet), 'utf8'));
    const result = await invoke('pack.resource.read', {
      requestId: 'request-one', ruleSetId: 'tax-v1', relativePath, existing: { retained: true },
    });
    expect(result.existing).toEqual({ retained: true });
    expect(result.resource).toMatchObject({
      ruleSetId: 'tax-v1', relativePath, size: Buffer.byteLength(JSON.stringify(ruleSet)), content: ruleSet,
    });
    expect(result.resource.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(result.resource).not.toHaveProperty('path');
    expect(PACK_CAPABILITY_ADAPTER_IDS).toContain('pack.resource.read');

    await expect(invoke('pack.resource.read', { ruleSetId: 'tax-v1', relativePath: 'rules/missing.json' })).rejects.toThrow();
    await expect(invoke('pack.resource.read', { ruleSetId: 'tax-v1', relativePath: '../outside.json' })).rejects.toThrow();
    await expect(invoke('pack.resource.read', { ruleSetId: 'other-rules', relativePath })).rejects.toThrow();
    verifiedResources.set(resourceKey(origin, 'rules/anonymous.json'), Buffer.from('{"version":"1.0.0"}'));
    await expect(invoke('pack.resource.read', { ruleSetId: 'tax-v1', relativePath: 'rules/anonymous.json' })).rejects.toThrow();

    verifiedResources.set(resourceKey(origin, 'rules/large.json'), Buffer.alloc(1024 * 1024 + 1, 120));
    await expect(invoke('pack.resource.read', { ruleSetId: 'tax-v1', relativePath: 'rules/large.json' })).rejects.toThrow();
    await expect(broker.execute({
      origin: { ...origin, version: '2.0.0', releaseDigest: 'c'.repeat(64) },
      executionId: 'execution-one', declarationId: 'declaration', stepId: 'pack.resource.read', operation: 'run',
      call: { capabilityId: 'pack.resource.read', apiVersion: '1.0.0', input: { ruleSetId: 'tax-v1', relativePath } },
      idempotencyKey: 'test:cross-version', stepOutputs: {}, signal: new AbortController().signal,
    })).rejects.toMatchObject({ code: 'ACTIVE_RELEASE_MISMATCH' });
  });

  it('enforces verified non-test production rules at an explicit effective date', async () => {
    const relativePath = 'rules/production.json';
    const ruleSet = {
      ruleSetId: 'tax-v1', version: '1.0.0', jurisdiction: 'CN',
      effectiveFrom: '2026-01-01', effectiveTo: '2026-12-31',
      issuer: 'official-source', source: 'https://example.invalid/official',
      retrievedAt: '2026-01-01T00:00:00Z', reviewStatus: 'verified',
      synthetic: false, testOnly: false, hash: 'a'.repeat(64), rates: [],
    };
    const writeRule = (overrides: Record<string, unknown> = {}) => {
      verifiedResources.set(resourceKey(origin, relativePath), Buffer.from(JSON.stringify({ ...ruleSet, ...overrides }), 'utf8'));
    };
    const read = (asOf = '2026-06-15') => invoke('pack.resource.read', {
      requestId: 'request-production', ruleSetId: 'tax-v1', relativePath, production: true, asOf,
    });
    const failureContaining = (message: string) => ({
      code: 'CAPABILITY_EXECUTION_FAILED',
      cause: expect.objectContaining({ message: expect.stringContaining(message) }),
    });

    writeRule();
    const result = await read();
    expect(result.resource.content).toMatchObject({ reviewStatus: 'verified', synthetic: false, testOnly: false });
    expect((await read('2026-01-01')).resource.content.ruleSetId).toBe('tax-v1');
    expect((await read('2026-12-31')).resource.content.ruleSetId).toBe('tax-v1');
    await expect(invoke('pack.resource.read', {
      ruleSetId: 'tax-v1', relativePath, production: true,
    })).rejects.toMatchObject(failureContaining('asOf'));
    await expect(read('2026-02-31')).rejects.toMatchObject(failureContaining('asOf'));
    await expect(read('2025-12-31')).rejects.toMatchObject(failureContaining('尚未生效'));
    await expect(read('2027-01-01')).rejects.toMatchObject(failureContaining('已失效'));

    for (const overrides of [
      { synthetic: true }, { testOnly: true }, { reviewStatus: 'pending' },
      { effectiveFrom: '2026-02-31' }, { effectiveTo: '2026-02-30' },
      { effectiveFrom: '2026-02-01', effectiveTo: '2026-01-31' },
    ]) {
      writeRule(overrides);
      await expect(read()).rejects.toThrow();
    }
    writeRule();
    await expect(invoke('pack.resource.read', {
      ruleSetId: 'tax-v1', relativePath, production: 'true', asOf: '2026-06-15',
    })).rejects.toMatchObject(failureContaining('布尔值'));
  });

  it('reads one nested aggregate basis while preserving the entire delivery request and skipping basis-free I/O', async () => {
    const descriptor = addProductionResource('rules/aggregate.json', {
      ruleSetId: 'aggregate-v1',
      payload: { schemaVersion: 1, socialRate: '0.10' },
    });
    const basis = { kind: 'signed-rule-resources', asOf: '2026-06-15', resources: [descriptor] };
    const result = await invoke('pack.resource.read', {
      generationId: 'aggregate-generation', expectedRevision: 3, marker: { retained: true }, ruleResourceBasis: basis,
    });
    expect(result).toMatchObject({ generationId: 'aggregate-generation', expectedRevision: 3, marker: { retained: true } });
    expect(result.resource).toMatchObject({
      ruleSetId: 'aggregate-v1', relativePath: 'rules/aggregate.json', sha256: descriptor.sha256,
      content: { payload: { schemaVersion: 1, socialRate: '0.10' } },
    });
    expect(result.ruleResourceBasis).toEqual(basis);

    for (const draftBasis of [
      { kind: 'legacy-unclassified', reason: 'draft only' },
      { kind: 'rule-free-deterministic', reason: 'deterministic local rule' },
    ]) {
      const draft = await invoke('pack.resource.read', { generationId: 'basis-free-draft', ruleResourceBasis: draftBasis });
      expect(draft).toEqual({ generationId: 'basis-free-draft', ruleResourceBasis: draftBasis });
      expect(draft).not.toHaveProperty('resource');
    }
    const noBasis = await invoke('pack.resource.read', { generationId: 'no-basis-draft' });
    expect(noBasis).toEqual({ generationId: 'no-basis-draft' });
    expect(noBasis).not.toHaveProperty('resource');
  });

  it('does not require a release reader for a basis-free draft', async () => {
    const registry = new HostCapabilityRegistry();
    registerPackCapabilityAdapters(registry);
    const activePermissions: RolePackPermission[] = ['files.read', 'files.write', 'documents.write', 'tools.invoke'];
    const withoutReader = new BrokeredPackCapabilityAdapter(new CapabilityBroker({
      registry, grants,
      checkPackEntitlement: async () => true,
      getActiveRelease: async () => ({ releaseDigest: origin.releaseDigest, declaredPermissions: activePermissions, grantedPermissions: activePermissions }),
    }));
    const result = await withoutReader.execute({
      origin, executionId: 'no-reader-draft', declarationId: 'declaration', stepId: 'pack.resource.read', operation: 'run',
      call: { capabilityId: 'pack.resource.read', apiVersion: '1.0.0', input: { generationId: 'no-reader-draft' } },
      idempotencyKey: 'test:no-reader', stepOutputs: {}, signal: new AbortController().signal,
    });
    expect(result).toEqual({ generationId: 'no-reader-draft' });
    expect(result).not.toHaveProperty('resource');
  });

  it('rejects multiple aggregate descriptors, mixed selectors and a wrong expected hash before delivery', async () => {
    const first = addProductionResource('rules/aggregate-first.json', { ruleSetId: 'aggregate-first' });
    const second = addProductionResource('rules/aggregate-second.json', { ruleSetId: 'aggregate-second' });
    await expect(invoke('pack.resource.read', {
      ruleResourceBasis: { kind: 'signed-rule-resources', asOf: '2026-06-15', resources: [first, second] },
    })).rejects.toMatchObject({
      cause: expect.objectContaining({ message: expect.stringMatching(/恰好一个聚合签名资源/) }),
    });
    await expect(invoke('pack.resource.read', {
      ruleSetId: first.ruleSetId, relativePath: first.relativePath,
      ruleResourceBasis: { kind: 'signed-rule-resources', asOf: '2026-06-15', resources: [first] },
    })).rejects.toMatchObject({
      cause: expect.objectContaining({ message: expect.stringMatching(/不得混用/) }),
    });
    first.sha256 = '0'.repeat(64);
    await expect(invoke('pack.resource.read', {
      ruleResourceBasis: { kind: 'signed-rule-resources', asOf: '2026-06-15', resources: [first] },
    })).rejects.toMatchObject({
      cause: expect.objectContaining({ message: expect.stringMatching(/SHA-256/) }),
    });
  });

  it('creates a real generic PDF, includes it in an idempotent ZIP and honors cancellation', async () => {
    const plan = { name: '复核说明.pdf', format: 'pdf', content: { format: 'markdown', text: '# 通用复核说明\n\n真实 PDF。' } };
    const rendered = await invoke('document.create', plan);
    const pdfBytes = await fs.readFile(rendered.artifact.path);
    expect(pdfBytes.subarray(0, 5).toString()).toBe('%PDF-');
    expect((await PDFDocument.load(pdfBytes)).getPageCount()).toBe(1);
    expect(documentBufferMock).toHaveBeenCalledWith({
      format: 'pdf', content: plan.content.text, defaultBaseName: '复核说明.pdf',
    }, expect.any(AbortSignal));
    expect((await invoke('document.create', plan)).artifact.sha256).toBe(rendered.artifact.sha256);
    await expect(invoke('document.create', {
      ...plan, content: { format: 'markdown', text: '# 不同内容' },
    })).rejects.toMatchObject({ code: 'CAPABILITY_EXECUTION_FAILED' });
    expect(await fs.readFile(rendered.artifact.path)).toEqual(pdfBytes);

    const archivePlan = {
      name: '通用成果.zip',
      entries: [
        { kind: 'artifact-step', stepId: 'render-pdf', name: '复核说明.pdf' },
        { kind: 'inline-json', name: 'trace.json', content: { ok: true } },
        { kind: 'inline-json', name: 'manifest.json', content: { schemaVersion: 1, planned: true } },
      ],
    };
    const steps = { 'render-pdf': { output: rendered } };
    const archived = await invoke('archive.create', archivePlan, steps);
    const entries = unzipSync(await fs.readFile(archived.archive.path));
    expect(Object.keys(entries).some((name) => name.includes('idempotency'))).toBe(false);
    expect(Buffer.from(entries['复核说明.pdf'])).toEqual(pdfBytes);
    const manifest = JSON.parse(new TextDecoder().decode(entries['manifest.json']));
    expect(manifest.planned).toBe(true);
    expect(manifest.artifacts.find((item: any) => item.name === '复核说明.pdf').sha256).toBe(rendered.artifact.sha256);
    expect(manifest.artifacts[0]).not.toHaveProperty('path');
    expect((await invoke('archive.create', archivePlan, steps)).archive.sha256).toBe(archived.archive.sha256);

    const controller = new AbortController();
    documentBufferMock.mockImplementationOnce(async () => {
      const bytes = await hostPdfBuffer();
      controller.abort();
      return bytes;
    });
    await expect(invoke('document.create', {
      name: 'cancelled.pdf', format: 'pdf', content: { format: 'markdown', text: '# cancel' },
    }, {}, controller.signal)).rejects.toMatchObject({ code: 'ABORTED' });
    await expect(fs.lstat(path.join(output, 'requests', 'execution-one', 'artifacts', 'cancelled.pdf'))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('keeps idempotent ZIP bytes stable across wall-clock entry creation times', async () => {
    vi.useFakeTimers();
    try {
      const plan = {
        name: 'clock-stable.zip',
        entries: [{ kind: 'inline-json', name: 'run.json', content: { stable: true } }],
        manifest: { name: 'manifest.json', content: { schemaVersion: 1, generationId: 'clock-stable' } },
      };
      vi.setSystemTime(new Date('2026-01-01T00:00:01Z'));
      const first = await invoke('archive.create', plan);
      vi.setSystemTime(new Date('2026-01-01T00:00:09Z'));
      const second = await invoke('archive.create', plan);
      expect(second.archive.sha256).toBe(first.archive.sha256);
      expect(await fs.readFile(second.archive.path)).toEqual(await fs.readFile(first.archive.path));
    } finally {
      vi.useRealTimers();
    }
  });

  it('archives only host-frozen granted sources and records provenance without snapshot paths', async () => {
    const sourcePath = path.join(fixture, 'source.txt');
    await fs.writeFile(sourcePath, 'authorized frozen source');
    await grants.grant({
      id: 'grant-source.read', packId: origin.packId, releaseDigest: origin.releaseDigest,
      capabilityId: 'source.read', createdAt: 2, sourcePaths: [sourcePath], outputRoot: output,
    });
    const frozen = await invoke('source.read', {
      requestId: 'request-one', sources: [{ id: 'source-one', path: sourcePath, name: 'source.txt' }],
    });
    const archivePlan = {
      name: 'frozen-delivery.zip',
      entries: [{ kind: 'frozen-source', stepId: 'read-sources', sourceId: 'source-one', name: 'sources/source.txt' }],
      manifest: { name: 'manifest.json', content: { schemaVersion: 1, retained: true } },
    };
    const steps = { 'read-sources': { output: frozen } };
    const archived = await invoke('archive.create', archivePlan, steps);
    const entries = unzipSync(await fs.readFile(archived.archive.path));
    expect(new TextDecoder().decode(entries['sources/source.txt'])).toBe('authorized frozen source');
    const manifest = JSON.parse(new TextDecoder().decode(entries['manifest.json']));
    expect(manifest.retained).toBe(true);
    expect(manifest.frozenSources).toHaveLength(1);
    expect(manifest.frozenSources[0]).toMatchObject({
      sourceId: 'source-one', originalPath: sourcePath, archivePath: 'sources/source.txt',
      sha256: frozen.sources[0].provenance.sha256,
    });
    expect(manifest.frozenSources[0]).not.toHaveProperty('snapshotPath');
    expect(manifest.artifacts[0]).not.toHaveProperty('path');
    expect((await invoke('archive.create', archivePlan, steps)).archive.sha256).toBe(archived.archive.sha256);
    const published = await invoke('publish.artifacts', archived);
    expect(published.artifacts.map((artifact: any) => artifact.name).sort()).toEqual([
      'frozen-delivery.zip', 'manifest.json', 'sources/source.txt',
    ]);
    expect(published.artifacts.find((artifact: any) => artifact.name === 'sources/source.txt')).toMatchObject({
      path: path.join(published.directory, 'sources', 'source.txt'),
      kind: 'other',
    });
  });

  it('reuses only verified unchanged snapshots during revision reads and refuses forged lineage', async () => {
    const sourcePath = path.join(fixture, 'revision-source.txt');
    await fs.writeFile(sourcePath, 'original frozen bytes', 'utf8');
    await grants.grant({
      id: 'grant-source.read', packId: origin.packId, releaseDigest: origin.releaseDigest,
      capabilityId: 'source.read', createdAt: 2, sourcePaths: [sourcePath], outputRoot: output,
    });
    const first = await invoke('source.read', {
      requestId: 'revision-source-r1', operation: 'run', sources: [{ id: 'source-one', path: sourcePath, name: 'source.txt' }],
    });
    const inherited = { project: { sources: first.sources } };
    const unchanged = await invoke('source.read', {
      requestId: 'revision-source-r2', operation: 'revise', sources: [{ id: 'source-one', path: sourcePath, name: 'source.txt' }],
    }, {}, new AbortController().signal, 'execution-revision-unchanged', { operation: 'revise', engineCheckpoint: inherited });
    expect(unchanged.sources[0].provenance).toEqual(first.sources[0].provenance);

    await fs.writeFile(sourcePath, 'corrected frozen bytes with new length', 'utf8');
    const changed = await invoke('source.read', {
      requestId: 'revision-source-r3', operation: 'revise', sources: [{ id: 'source-one', path: sourcePath, name: 'source.txt' }],
    }, {}, new AbortController().signal, 'execution-revision-changed', { operation: 'revise', engineCheckpoint: inherited });
    expect(changed.sources[0].provenance.sha256).not.toBe(first.sources[0].provenance.sha256);
    expect(changed.sources[0].provenance.snapshotPath).not.toBe(first.sources[0].provenance.snapshotPath);
    expect(await fs.readFile(first.sources[0].provenance.snapshotPath, 'utf8')).toBe('original frozen bytes');
    expect(await fs.readFile(changed.sources[0].provenance.snapshotPath, 'utf8')).toBe('corrected frozen bytes with new length');

    const forged = structuredClone(inherited);
    await fs.writeFile(sourcePath, 'original frozen bytes', 'utf8');
    forged.project.sources[0].provenance.snapshotPath = path.join(fixture, 'outside-snapshot.txt');
    await fs.writeFile(forged.project.sources[0].provenance.snapshotPath, 'original frozen bytes', 'utf8');
    await expect(invoke('source.read', {
      requestId: 'revision-source-forged', operation: 'revise', sources: [{ id: 'source-one', path: sourcePath, name: 'source.txt' }],
    }, {}, new AbortController().signal, 'execution-revision-forged', { operation: 'revise', engineCheckpoint: forged }))
      .rejects.toMatchObject({ code: 'CAPABILITY_EXECUTION_FAILED' });
  });

  it('rejects a frozen snapshot whose bytes or declared hash changed before table preview', async () => {
    const sourcePath = path.join(fixture, 'snapshot-source.xlsx');
    const workbook = new ExcelJS.Workbook();
    workbook.addWorksheet('台账').addRows([['号码', '金额'], ['INV-1', '100.00']]);
    await workbook.xlsx.writeFile(sourcePath);
    await grants.grant({
      id: 'grant-source.read', packId: origin.packId, releaseDigest: origin.releaseDigest,
      capabilityId: 'source.read', createdAt: 2, sourcePaths: [sourcePath], outputRoot: output,
    });
    const frozen = await invoke('source.read', { requestId: 'snapshot-integrity', sources: [{ id: 'source', path: sourcePath, sheet: '台账', range: 'A1:B2' }] });
    const snapshotPath = frozen.sources[0].provenance.snapshotPath;
    const replaced = new ExcelJS.Workbook();
    replaced.addWorksheet('台账').addRows([['号码', '金额'], ['INV-REPLACED', '999.99']]);
    await replaced.xlsx.writeFile(snapshotPath);
    const replacedError = await invoke('table.preview', frozen).catch((error) => error);
    expect(replacedError.cause?.message).toContain('冻结哈希不一致');

    frozen.sources[0].provenance.sha256 = '0'.repeat(64);
    const forgedError = await invoke('table.preview', frozen).catch((error) => error);
    expect(forgedError.cause?.message).toContain('冻结哈希不一致');
  });

  it('rejects forged or unauthorized frozen-source entries instead of reading external paths', async () => {
    const allowedPath = path.join(fixture, 'allowed.txt');
    const outsidePath = path.join(fixture, 'outside.txt');
    const forgedSnapshot = path.join(output, 'forged.txt');
    await fs.writeFile(allowedPath, 'allowed');
    await fs.writeFile(outsidePath, 'outside-secret');
    await fs.writeFile(forgedSnapshot, 'outside-secret');
    await grants.grant({
      id: 'grant-source.read', packId: origin.packId, releaseDigest: origin.releaseDigest,
      capabilityId: 'source.read', createdAt: 2, sourcePaths: [allowedPath], outputRoot: output,
    });
    const forged = {
      sources: [{
        id: 'outside', path: outsidePath, name: 'outside.txt',
        provenance: { originalPath: outsidePath, snapshotPath: forgedSnapshot, size: 14, sha256: '0'.repeat(64) },
      }],
    };
    const plan = {
      name: 'must-not-exist.zip',
      entries: [{ kind: 'frozen-source', stepId: 'forged', sourceId: 'outside', name: 'sources/outside.txt', path: outsidePath }],
      manifest: { name: 'manifest.json', content: { schemaVersion: 1 } },
    };
    await expect(invoke('archive.create', plan, { forged: { output: forged } })).rejects.toThrow();
    await expect(fs.lstat(path.join(output, 'requests', 'execution-one', 'delivery', 'must-not-exist.zip'))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('uses real PNG/JPEG bytes in IP DOCX/PDF and seals source materials in ZIP', async () => {
    const canvas = createCanvas(48, 32);
    const context = canvas.getContext('2d');
    context.fillStyle = '#155e75'; context.fillRect(0, 0, 48, 32);
    const pngPath = path.join(fixture, 'left.png');
    const jpgPath = path.join(fixture, 'right.jpg');
    await fs.writeFile(pngPath, canvas.toBuffer('image/png'));
    context.fillStyle = '#0f766e'; context.fillRect(0, 0, 48, 32);
    await fs.writeFile(jpgPath, canvas.toBuffer('image/jpeg'));
    await grants.grant({ id: 'grant-host.material.freeze', packId: origin.packId, releaseDigest: origin.releaseDigest, capabilityId: 'host.material.freeze', createdAt: 2, sourcePaths: [pngPath, jpgPath], outputRoot: output });
    const source = (sourceId: string) => ({ id: sourceId, quality: 'original' });
    const frozen = await invoke('host.material.freeze', {
      engineRequest: { kind: 'trademark', input: { left: { image: { source: source('left') } }, right: { image: { source: source('right') } } } },
      sources: [{ sourceId: 'left', path: pngPath }, { sourceId: 'right', path: jpgPath }],
    });
    const enriched = await invoke('host.image.metadata', frozen);
    expect(enriched.engineRequest.input.left.image).toMatchObject({ width: 48, height: 32, mimeType: 'image/png' });
    expect(enriched.engineRequest.input.right.image.mimeType).toBe('image/jpeg');
    const model = {
      kind: 'trademark', revision: 1, imageSourceIds: ['left', 'right'], disclaimer: '不构成法律结论',
      qa: { warnings: [], issues: [] }, report: { content: '# 商标材料对比\n\n仅呈现来源与真实图样。' },
      artifacts: [
        { id: 'review-json', kind: 'json', relativePath: 'review.json', model: { ok: true } },
        { id: 'report-markdown', kind: 'markdown', relativePath: 'report.md', model: '# 商标材料对比' },
        { id: 'report-docx', kind: 'docx', relativePath: 'report.docx' },
        { id: 'report-pdf', kind: 'pdf', relativePath: 'report.pdf' },
      ],
    };
    const rendered = await invoke('host.document.render', model, { freeze: { output: frozen } });
    const archived = await invoke('host.archive.create', rendered);
    const published = await invoke('host.output.publish', archived);
    const docx = unzipSync(await fs.readFile(published.artifacts.find((item: any) => item.path.endsWith('report.docx')).path));
    expect(Object.keys(docx).filter((name) => name.startsWith('word/media/') && !name.endsWith('/'))).toHaveLength(2);
    const pdf = await PDFDocument.load(await fs.readFile(published.artifacts.find((item: any) => item.path.endsWith('report.pdf')).path));
    expect(pdf.getPageCount()).toBeGreaterThanOrEqual(2);
    const zip = unzipSync(await fs.readFile(published.archive.path));
    expect(Object.keys(zip)).toEqual(expect.arrayContaining(['manifest.json', 'review.json', 'report.md', 'report.docx', 'report.pdf', 'materials/001-left.png', 'materials/002-right.jpg']));
    expect(published).toMatchObject({ mode: 'draft', testDraft: true, readyForFinalDelivery: false });
    const ipManifest = JSON.parse(new TextDecoder().decode(zip['manifest.json']));
    expect(ipManifest).toMatchObject({
      mode: 'draft', testDraft: true, readyForFinalDelivery: false,
      classification: { mode: 'draft', testDraft: true, readyForFinalDelivery: false },
    });
  });
  it('freezes authorized text sources referenced by a work evidence event', async () => {
    const sourcePath = path.join(fixture, 'work-source.txt');
    await fs.writeFile(sourcePath, 'TEST-ONLY work evidence');
    await grants.grant({ id: 'grant-host.material.freeze', packId: origin.packId, releaseDigest: origin.releaseDigest, capabilityId: 'host.material.freeze', createdAt: 2, sourcePaths: [sourcePath], outputRoot: output });
    try {
      const frozen = await invoke('host.material.freeze', {
        requestId: 'req-work', sources: [{ sourceId: 'WORK-SOURCE', path: sourcePath, name: 'work-source.txt', mimeType: 'text/plain', quality: 'original' }],
        engineRequest: {
          schemaVersion: 1, operation: 'run', kind: 'work',
          input: {
            options: { workId: 'WORK-1' },
            events: [{ id: 'event-1', workId: 'WORK-1', kind: 'creation-claim', occurredAt: '2099', sources: [{ id: 'WORK-SOURCE', quality: 'original' }], revision: 1, review: { status: 'pending', subjectRevision: 1 } }],
            left: { sources: [{ id: '', quality: '' }] },
          },
        },
      });
      expect(frozen.frozenMaterials[0].sha256).toMatch(/^[a-f0-9]{64}$/);
      expect(frozen.engineRequest.input.events[0].sources[0].sha256).toBe(frozen.frozenMaterials[0].sha256);
    } catch (error) {
      const cause = (error as { cause?: unknown }).cause;
      throw cause ?? error;
    }
  });
});
